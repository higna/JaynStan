import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database/database.service.js';
import { CloudinaryService, type ImageUpload } from '../common/services/cloudinary.service.js';
import { MailService } from '../common/services/mail.service.js';
import type { AuthenticatedUser } from '../auth/provider-categories.js';
import type { CreateInvoiceDto } from './dto/create-invoice.dto.js';
import type { SendInvoiceEmailDto } from './dto/send-invoice-email.dto.js';
import type { UpsertBusinessDto } from './dto/upsert-business.dto.js';
import type { UpsertInvoiceServiceDto } from './dto/upsert-invoice-service.dto.js';
import { InvoiceAccessGateway } from './invoice-access.gateway.js';

type BusinessRow = {
  id: string; user_id: string; business_name: string; logo_url: string | null; contact_email: string | null;
  phone: string | null; address: string | null; currency: string; bank_name: string | null; account_number: string | null; tax_percentage: string;
  show_business_name: boolean; show_logo: boolean; show_watermark: boolean; include_tax: boolean; template: string;
};

type ServiceRow = { id: string; parent_service_id: string | null; section_name: string; name: string; description: string | null; unit_price: string; is_active: boolean; pricing_mode: 'bundle' | 'items' };
type InvoiceRow = {
  id: string; invoice_number: string; client_name: string; client_email: string | null; client_address: string | null;
  issue_date: string; due_date: string | null; currency: string; items: Array<Record<string, unknown>>;
  subtotal: string; tax_percentage: string; tax_amount: string; total: string; notes: string | null;
  payment_method: string | null; payment_details: string | null;
  business_snapshot: Record<string, unknown>; template: string; created_at: Date;
};
type InvoiceItemSnapshot = { name: string; quantity: number; unitPrice: number; lineTotal: number; details?: Array<{ name: string; description: string | null }> };

@Injectable()
export class InvoicesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly cloudinary: CloudinaryService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly invoiceAccessGateway: InvoiceAccessGateway,
  ) {}

  async getWorkspace(user: AuthenticatedUser) {
    const membership = await this.getMembership(user);
    const businessResult = await this.database.query<BusinessRow>(
      'SELECT * FROM invoice_businesses WHERE user_id = $1', [user.id],
    );
    const business = businessResult.rows[0] ? this.presentBusiness(businessResult.rows[0]) : null;
    const services = business ? await this.listServices(business.id) : [];
    const invoices = business ? await this.listInvoices(business.id) : [];
    return { business, services, invoices, membership };
  }

  async saveBusiness(userId: string, input: UpsertBusinessDto) {
    const result = await this.database.query<BusinessRow>(
      `INSERT INTO invoice_businesses
        (id, user_id, business_name, contact_email, phone, address, currency, bank_name, account_number, tax_percentage,
         show_business_name, show_logo, show_watermark, include_tax, template)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (user_id) DO UPDATE SET
         business_name = EXCLUDED.business_name, contact_email = EXCLUDED.contact_email,
         phone = EXCLUDED.phone, address = EXCLUDED.address, currency = EXCLUDED.currency,
         bank_name = EXCLUDED.bank_name, account_number = EXCLUDED.account_number,
         tax_percentage = EXCLUDED.tax_percentage, show_business_name = EXCLUDED.show_business_name,
         show_logo = EXCLUDED.show_logo, show_watermark = EXCLUDED.show_watermark, include_tax = EXCLUDED.include_tax,
         template = EXCLUDED.template, updated_at = now()
       RETURNING *`,
      [randomUUID(), userId, input.businessName.trim(), input.contactEmail?.trim() || null,
        input.phone?.trim() || null, input.address?.trim() || null, (input.currency ?? 'NGN').toUpperCase(),
        input.bankName?.trim() || null, input.accountNumber?.trim() || null, input.taxPercentage ?? 0, input.showBusinessName ?? true, input.showLogo ?? true, input.showWatermark ?? false,
        input.includeTax ?? true, input.template ?? 'classic'],
    );
    return this.presentBusiness(result.rows[0]);
  }

  async uploadLogo(userId: string, file?: ImageUpload) {
    if (!file) throw new BadRequestException('Choose a logo image to upload.');
    if (!file.mimetype.startsWith('image/')) throw new BadRequestException('The business logo must be an image.');
    const business = await this.getBusiness(userId);
    let logoUrl: string;
    try { logoUrl = await this.cloudinary.uploadImage(file, `invoice-businesses/${userId}`); }
    catch { throw new ServiceUnavailableException('Business logo upload is unavailable. Check the Cloudinary configuration and try again.'); }
    await this.database.query('UPDATE invoice_businesses SET logo_url = $2, updated_at = now() WHERE id = $1', [business.id, logoUrl]);
    // Keep prior logo assets: existing invoices may still reference them in their business snapshot.
    return { logoUrl };
  }

  async createService(user: AuthenticatedUser, input: UpsertInvoiceServiceDto) {
    await this.requireAccess(user);
    const business = await this.getBusiness(user.id);
    const pricingMode = input.pricingMode ?? 'bundle';
    this.validateServicePricing(input, pricingMode);
    const id = randomUUID();
    await this.database.transaction(async (client) => {
      await client.query(
        `INSERT INTO invoice_services (id,business_id,section_name,name,description,unit_price,is_active,pricing_mode)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, business.id, input.sectionName?.trim() || 'Services', input.name.trim(), input.description?.trim() || null,
          pricingMode === 'bundle' ? input.unitPrice : 0, input.isActive ?? true, pricingMode],
      );
      for (const item of input.subItems ?? []) await this.insertServiceItem(client, business.id, id, input.sectionName?.trim() || 'Services', item, pricingMode);
    });
    return (await this.listServices(business.id)).find((service) => service.id === id);
  }

  async updateService(user: AuthenticatedUser, serviceId: string, input: UpsertInvoiceServiceDto) {
    await this.requireAccess(user);
    const business = await this.getBusiness(user.id);
    const pricingMode = input.pricingMode ?? 'bundle';
    this.validateServicePricing(input, pricingMode);
    const updated = await this.database.transaction(async (client) => {
      const result = await client.query(
        `UPDATE invoice_services SET section_name=$3,name=$4,description=$5,unit_price=$6,is_active=$7,pricing_mode=$8,updated_at=now()
         WHERE id=$1 AND business_id=$2 AND parent_service_id IS NULL RETURNING id`,
        [serviceId, business.id, input.sectionName?.trim() || 'Services', input.name.trim(), input.description?.trim() || null,
          pricingMode === 'bundle' ? input.unitPrice : 0, input.isActive ?? true, pricingMode],
      );
      if (!result.rowCount) return false;
      await client.query('DELETE FROM invoice_services WHERE parent_service_id=$1', [serviceId]);
      for (const item of input.subItems ?? []) await this.insertServiceItem(client, business.id, serviceId, input.sectionName?.trim() || 'Services', item, pricingMode);
      return true;
    });
    if (!updated) throw new NotFoundException('Rate card service not found.');
    return (await this.listServices(business.id)).find((service) => service.id === serviceId);
  }

  async deleteService(user: AuthenticatedUser, serviceId: string) {
    await this.requireAccess(user);
    const business = await this.getBusiness(user.id);
    const result = await this.database.query(
      'DELETE FROM invoice_services WHERE id=$1 AND business_id=$2', [serviceId, business.id],
    );
    if (!result.rowCount) throw new NotFoundException('Rate card service not found.');
    return { deleted: true };
  }

  async getRateCard(user: AuthenticatedUser) {
    const access = await this.getMembership(user);
    if (!access.canCreate) throw new ForbiddenException('Your invoice trial or membership has ended. Activate a membership to create invoices and rate cards.');
    const business = await this.getBusiness(user.id);
    const services = (await this.listServices(business.id)).filter((service) => service.isActive);
    return { business: this.presentBusiness(business), services };
  }

  async createInvoice(user: AuthenticatedUser, input: CreateInvoiceDto) {
    await this.requireAccess(user);
    if (input.dueDate && input.dueDate < input.issueDate) throw new BadRequestException('The due date must be on or after the issue date.');
    const business = await this.getBusiness(user.id);
    const items: InvoiceItemSnapshot[] = [];
    for (const item of input.items) {
      let name = item.name.trim();
      let unitPrice = item.unitPrice;
      let details: InvoiceItemSnapshot["details"] = item.details?.map((detail) => ({ name: detail.name.trim(), description: detail.description?.trim() || null }));
      if (item.serviceId) {
        const service = await this.database.query<ServiceRow>(
          `SELECT s.id,s.parent_service_id,s.pricing_mode,CASE WHEN s.parent_service_id IS NULL THEN s.name ELSE parent.name || ' — ' || s.name END AS name,s.description,s.unit_price,s.is_active FROM invoice_services s
           LEFT JOIN invoice_services parent ON parent.id=s.parent_service_id
           WHERE s.id=$1 AND s.business_id=$2 AND s.is_active=true
             AND (parent.id IS NULL OR parent.is_active=true)
             AND ((s.parent_service_id IS NULL AND s.pricing_mode='bundle') OR (s.parent_service_id IS NOT NULL AND parent.pricing_mode='items'))`, [item.serviceId, business.id],
        );
        if (!service.rowCount) throw new BadRequestException('One of the selected rate card services is no longer available.');
        name = service.rows[0].name;
        unitPrice = Number(service.rows[0].unit_price);
        if (!service.rows[0].parent_service_id && service.rows[0].pricing_mode === 'bundle') {
          const included = await this.database.query<{ name: string; description: string | null }>(
            'SELECT name,description FROM invoice_services WHERE parent_service_id=$1 AND is_active=true ORDER BY created_at,id', [item.serviceId],
          );
          details = included.rows;
        }
      }
      const lineTotal = Math.round(item.quantity * unitPrice * 100) / 100;
      items.push({ name, quantity: item.quantity, unitPrice, lineTotal, ...(details?.length ? { details } : {}) });
    }
    const subtotal = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const taxPercentage = business.include_tax ? Number(business.tax_percentage) : 0;
    const taxAmount = Math.round(subtotal * taxPercentage) / 100;
    const total = Math.round((subtotal + taxAmount) * 100) / 100;
    const businessSnapshot = {
      businessName: business.business_name, logoUrl: business.logo_url, contactEmail: business.contact_email,
      phone: business.phone, address: business.address, currency: business.currency, showBusinessName: business.show_business_name,
      showLogo: business.show_logo, showWatermark: business.show_watermark,
    };
    const template = input.template ?? business.template;
    this.validatePaymentInstructions(input.paymentMethod, input.paymentDetails);

    return this.database.transaction(async (client) => {
      const sequenceResult = await client.query<{ invoice_sequence: number }>(
        'UPDATE invoice_businesses SET invoice_sequence=invoice_sequence+1 WHERE id=$1 RETURNING invoice_sequence', [business.id],
      );
      const invoiceNumber = `INV-${input.issueDate.slice(0, 4)}-${String(sequenceResult.rows[0].invoice_sequence).padStart(4, '0')}`;
      const saved = await client.query<InvoiceRow>(
        `INSERT INTO invoices
          (id,business_id,invoice_number,client_name,client_email,client_address,issue_date,due_date,currency,items,
           subtotal,tax_percentage,tax_amount,total,notes,payment_method,payment_details,business_snapshot,template)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19)
         RETURNING id,invoice_number,client_name,client_email,client_address,issue_date::text AS issue_date,due_date::text AS due_date,currency,items,
           subtotal,tax_percentage,tax_amount,total,notes,payment_method,payment_details,business_snapshot,template,created_at`,
        [randomUUID(), business.id, invoiceNumber, input.clientName.trim(), input.clientEmail?.trim() || null,
          input.clientAddress?.trim() || null, input.issueDate, input.dueDate ?? null, business.currency,
          JSON.stringify(items), subtotal, taxPercentage, taxAmount, total, input.notes?.trim() || null,
          input.paymentMethod || null, input.paymentDetails?.trim() || null, JSON.stringify(businessSnapshot), template],
      );
      return this.presentInvoice(saved.rows[0]);
    });
  }

  async updateInvoice(user: AuthenticatedUser, invoiceId: string, input: CreateInvoiceDto) {
    await this.requireAccess(user);
    if (input.dueDate && input.dueDate < input.issueDate) throw new BadRequestException('The due date must be on or after the issue date.');
    const business = await this.getBusiness(user.id);
    this.validatePaymentInstructions(input.paymentMethod, input.paymentDetails);
    const existing = await this.database.query('SELECT id FROM invoices WHERE id=$1 AND business_id=$2', [invoiceId, business.id]);
    if (!existing.rowCount) throw new NotFoundException('Invoice not found.');
    const items: InvoiceItemSnapshot[] = [];
    for (const item of input.items) {
      let name = item.name.trim();
      let unitPrice = item.unitPrice;
      let details: InvoiceItemSnapshot["details"] = item.details?.map((detail) => ({ name: detail.name.trim(), description: detail.description?.trim() || null }));
      if (item.serviceId) {
        const service = await this.database.query<ServiceRow>(
          `SELECT s.id,s.parent_service_id,s.pricing_mode,CASE WHEN s.parent_service_id IS NULL THEN s.name ELSE parent.name || ' — ' || s.name END AS name,s.description,s.unit_price,s.is_active FROM invoice_services s
           LEFT JOIN invoice_services parent ON parent.id=s.parent_service_id
           WHERE s.id=$1 AND s.business_id=$2 AND s.is_active=true
             AND (parent.id IS NULL OR parent.is_active=true)
             AND ((s.parent_service_id IS NULL AND s.pricing_mode='bundle') OR (s.parent_service_id IS NOT NULL AND parent.pricing_mode='items'))`,
          [item.serviceId, business.id],
        );
        if (!service.rowCount) throw new BadRequestException('One of the selected rate card services is no longer available.');
        name = service.rows[0].name;
        unitPrice = Number(service.rows[0].unit_price);
        if (!service.rows[0].parent_service_id && service.rows[0].pricing_mode === 'bundle') {
          const included = await this.database.query<{ name: string; description: string | null }>(
            'SELECT name,description FROM invoice_services WHERE parent_service_id=$1 AND is_active=true ORDER BY created_at,id', [item.serviceId],
          );
          details = included.rows;
        }
      }
      const lineTotal = Math.round(item.quantity * unitPrice * 100) / 100;
      items.push({ name, quantity: item.quantity, unitPrice, lineTotal, ...(details?.length ? { details } : {}) });
    }
    const subtotal = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
    const taxPercentage = business.include_tax ? Number(business.tax_percentage) : 0;
    const taxAmount = Math.round(subtotal * taxPercentage) / 100;
    const total = Math.round((subtotal + taxAmount) * 100) / 100;
    const businessSnapshot = {
      businessName: business.business_name, logoUrl: business.logo_url, contactEmail: business.contact_email,
      phone: business.phone, address: business.address, currency: business.currency,
      showBusinessName: business.show_business_name, showLogo: business.show_logo, showWatermark: business.show_watermark,
    };
    const saved = await this.database.query<InvoiceRow>(
      `UPDATE invoices SET client_name=$3,client_email=$4,client_address=$5,issue_date=$6,due_date=$7,items=$8::jsonb,
       subtotal=$9,tax_percentage=$10,tax_amount=$11,total=$12,notes=$13,payment_method=$14,payment_details=$15,template=$16,business_snapshot=$17::jsonb
       WHERE id=$1 AND business_id=$2
       RETURNING id,invoice_number,client_name,client_email,client_address,issue_date::text AS issue_date,due_date::text AS due_date,
       currency,items,subtotal,tax_percentage,tax_amount,total,notes,payment_method,payment_details,business_snapshot,template,created_at`,
      [invoiceId, business.id, input.clientName.trim(), input.clientEmail?.trim() || null, input.clientAddress?.trim() || null,
        input.issueDate, input.dueDate ?? null, JSON.stringify(items), subtotal, taxPercentage, taxAmount, total,
        input.notes?.trim() || null, input.paymentMethod || null, input.paymentDetails?.trim() || null,
        input.template ?? business.template, JSON.stringify(businessSnapshot)],
    );
    return this.presentInvoice(saved.rows[0]);
  }

  async startMembershipCheckout(user: AuthenticatedUser, period: 'monthly' | 'yearly' = 'yearly') {
    if (user.role === 'admin' || user.role === 'superadmin') {
      throw new BadRequestException('Administrator accounts already have invoice access.');
    }
    const secretKey = this.config.get<string>('PAYSTACK_SECRET_KEY');
    const prices = await this.getMembershipPrices();
    const priceNgn = period === 'monthly' ? prices.monthlyPriceNgn : prices.annualPriceNgn;
    if (!secretKey || priceNgn === null || !Number.isFinite(priceNgn) || priceNgn <= 0 || !Number.isSafeInteger(Math.round(priceNgn * 100))) {
      throw new ServiceUnavailableException(`${period === 'monthly' ? 'Monthly' : 'Yearly'} membership payments are not configured yet. Contact an administrator during setup.`);
    }
    const reference = `JSINV-${randomUUID()}`;
    const amountKobo = Math.round(priceNgn * 100);
    await this.database.query(
      'INSERT INTO invoice_membership_payments (id,user_id,reference,amount_kobo,membership_period) VALUES ($1,$2,$3,$4,$5)',
      [randomUUID(), user.id, reference, amountKobo, period],
    );
    const frontendUrl = this.config.get<string>('PUBLIC_URL') || this.config.get<string>('FRONTEND_URL') || 'http://localhost:2000';
    let response: Response;
    try {
      response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: { authorization: `Bearer ${secretKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          email: user.email, amount: amountKobo, currency: 'NGN', reference,
          callback_url: this.config.get<string>('PAYSTACK_CALLBACK_URL') || new URL('/dashboard/invoices', frontendUrl).toString(),
          metadata: { user_id: user.id, purpose: 'jaynstan_invoice_membership', membership_period: period },
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      await this.database.query('UPDATE invoice_membership_payments SET status = \'failed\' WHERE reference=$1', [reference]);
      throw new ServiceUnavailableException('Paystack could not be reached. Please try again.');
    }
    const result = await response.json().catch(() => null) as { status?: boolean; message?: string; data?: { authorization_url?: string; reference?: string } } | null;
    if (!response.ok || !result?.status || !result.data?.authorization_url || result.data.reference !== reference) {
      await this.database.query('UPDATE invoice_membership_payments SET status = \'failed\' WHERE reference=$1', [reference]);
      throw new ServiceUnavailableException(result?.message || 'Paystack could not start the membership payment. Please try again.');
    }
    return { authorizationUrl: result.data.authorization_url, reference, amountNgn: priceNgn, currency: 'NGN', period };
  }

  async verifyMembershipCheckout(user: AuthenticatedUser, reference: string) {
    if (user.role === 'admin' || user.role === 'superadmin') return { status: 'paid' as const, membership: await this.getMembership(user) };
    const payment = await this.database.query<{ amount_kobo: string; status: string; membership_period: 'monthly' | 'yearly' }>(
      'SELECT amount_kobo,status,membership_period FROM invoice_membership_payments WHERE user_id=$1 AND reference=$2', [user.id, reference],
    );
    if (!payment.rowCount) throw new NotFoundException('Membership payment reference not found.');
    const paymentRecord = payment.rows[0];
    if (paymentRecord.status === 'paid') return { status: 'paid' as const, period: paymentRecord.membership_period, membership: await this.getMembership(user) };
    if (paymentRecord.status === 'failed') return { status: 'failed' as const, period: paymentRecord.membership_period };
    const secretKey = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secretKey) throw new ServiceUnavailableException('Membership payments are not configured yet.');
    let response: Response;
    try {
      response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ServiceUnavailableException('Paystack could not be reached to verify this payment. Please retry.');
    }
    const result = await response.json().catch(() => null) as {
      status?: boolean; message?: string; data?: { status?: string; reference?: string; amount?: number; currency?: string; metadata?: { user_id?: string; purpose?: string; membership_period?: string } };
    } | null;
    const transaction = result?.data;
    if (!response.ok || !result?.status || !transaction) {
      throw new ServiceUnavailableException(result?.message || 'Paystack could not verify this payment. Please retry.');
    }
    if (transaction.reference !== reference || transaction.amount !== Number(paymentRecord.amount_kobo) || transaction.currency !== 'NGN'
      || transaction.metadata?.user_id !== user.id || transaction.metadata?.purpose !== 'jaynstan_invoice_membership'
      || transaction.metadata?.membership_period !== paymentRecord.membership_period) {
      throw new BadRequestException('Paystack payment details do not match this membership checkout.');
    }
    if (transaction.status !== 'success') {
      const failedStatuses = ['abandoned', 'failed', 'reversed'];
      if (transaction.status && failedStatuses.includes(transaction.status)) {
        await this.database.query('UPDATE invoice_membership_payments SET status=\'failed\' WHERE user_id=$1 AND reference=$2 AND status=\'pending\'', [user.id, reference]);
        return { status: 'failed' as const, period: paymentRecord.membership_period };
      }
      return { status: 'pending' as const, period: paymentRecord.membership_period };
    }
    await this.markMembershipPaymentPaid(user.id, reference);
    return { status: 'paid' as const, period: paymentRecord.membership_period, membership: await this.getMembership(user) };
  }

  async handlePaystackWebhook(payload: unknown) {
    if (!payload || typeof payload !== 'object') return { received: true };
    const event = payload as { event?: string; data?: { status?: string; reference?: string; amount?: number; currency?: string } };
    if (event.event !== 'charge.success') return { received: true };
    const transaction = event.data;
    if (transaction?.status !== 'success' || !transaction.reference) return { received: true };
    const payment = await this.database.query<{ user_id: string; amount_kobo: string; status: string }>(
      'SELECT user_id,amount_kobo,status FROM invoice_membership_payments WHERE reference=$1', [transaction.reference],
    );
    if (!payment.rowCount || transaction.currency !== 'NGN' || transaction.amount !== Number(payment.rows[0].amount_kobo)) {
      return { received: true };
    }
    await this.markMembershipPaymentPaid(payment.rows[0].user_id, transaction.reference);
    return { received: true };
  }

  private async markMembershipPaymentPaid(userId: string, reference: string) {
    const changed = await this.database.transaction(async (client) => {
      const current = await client.query<{ status: string; membership_period: 'monthly' | 'yearly' }>(
        'SELECT status,membership_period FROM invoice_membership_payments WHERE user_id=$1 AND reference=$2 FOR UPDATE', [userId, reference],
      );
      if (current.rows[0]?.status !== 'pending') return false;
      await client.query('UPDATE invoice_membership_payments SET status=\'paid\',paid_at=now() WHERE user_id=$1 AND reference=$2', [userId, reference]);
      const membershipInterval = current.rows[0].membership_period === 'monthly' ? "interval '1 month'" : "interval '1 year'";
      await client.query(
        `INSERT INTO invoice_memberships (user_id,paid_through) VALUES ($1,now()+${membershipInterval})
         ON CONFLICT (user_id) DO UPDATE SET
           paid_through=GREATEST(COALESCE(invoice_memberships.paid_through,now()),now())+${membershipInterval},
           updated_at=now()`, [userId],
      );
      return true;
    });
    if (changed) await this.publishMembershipChanged(userId);
  }

  async grantAccess(userId: string, adminId: string, days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new BadRequestException('Access duration must be between 1 and 3650 days.');
    const exists = await this.database.query('SELECT 1 FROM users WHERE id=$1', [userId]);
    if (!exists.rowCount) throw new NotFoundException('User account not found.');
    await this.database.query(
      `INSERT INTO invoice_memberships (user_id, admin_access_until, admin_access_by)
       VALUES ($1, now() + ($2::text || ' days')::interval, $3)
       ON CONFLICT (user_id) DO UPDATE SET
         admin_access_until = GREATEST(COALESCE(invoice_memberships.admin_access_until, now()), now()) + ($2::text || ' days')::interval,
         admin_access_by = EXCLUDED.admin_access_by, updated_at = now()`, [userId, days, adminId],
    );
    const target = await this.database.query<{ role: AuthenticatedUser['role'] }>('SELECT role FROM users WHERE id=$1', [userId]);
    const membership = await this.getMembership({ id: userId, role: target.rows[0].role } as AuthenticatedUser);
    this.invoiceAccessGateway.notifyMembershipChanged(userId, membership);
    return membership;
  }

  async requireYearlyPayment(userId: string) {
    await this.database.transaction(async (client) => {
      const account = await client.query<{ role: string }>('SELECT role FROM users WHERE id=$1 FOR UPDATE', [userId]);
      if (!account.rowCount) throw new NotFoundException('User account not found.');
      if (account.rows[0].role !== 'user' && account.rows[0].role !== 'staff') throw new BadRequestException('Only user or staff accounts can be required to pay for invoice access.');
      await client.query('INSERT INTO invoice_memberships (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
      const membership = await client.query<{ paid_through: Date | null }>(
        'SELECT paid_through FROM invoice_memberships WHERE user_id=$1 FOR UPDATE', [userId],
      );
      if (membership.rows[0].paid_through && membership.rows[0].paid_through.getTime() > Date.now()) {
        throw new BadRequestException('This user has an active invoice membership; payment cannot be required early.');
      }
      await client.query(
        `UPDATE invoice_memberships SET trial_started_at=COALESCE(trial_started_at,now()-interval '3 days'),
         trial_ends_at=now(),admin_access_until=now(),updated_at=now() WHERE user_id=$1`, [userId],
      );
    });
    return this.publishMembershipChanged(userId);
  }

  private async publishMembershipChanged(userId: string) {
    const account = await this.database.query<{ role: AuthenticatedUser['role'] }>('SELECT role FROM users WHERE id=$1', [userId]);
    if (!account.rowCount) return null;
    const membership = await this.getMembership({ id: userId, role: account.rows[0].role } as AuthenticatedUser);
    this.invoiceAccessGateway.notifyMembershipChanged(userId, membership);
    return membership;
  }

  private async getMembership(user: AuthenticatedUser) {
    const prices = await this.getMembershipPrices();
    const plans = {
      monthlyPriceNgn: prices.monthlyPriceNgn,
      annualPriceNgn: prices.annualPriceNgn,
    };
    if (user.role === 'admin' || user.role === 'superadmin') {
      return { status: 'admin' as const, canCreate: true, trialEndsAt: null, accessUntil: null, daysRemaining: null, ...plans };
    }
    await this.database.query(
      `INSERT INTO invoice_memberships (user_id, trial_started_at, trial_ends_at)
       VALUES ($1, now(), now() + interval '3 days')
       ON CONFLICT (user_id) DO UPDATE SET
         trial_started_at = COALESCE(invoice_memberships.trial_started_at, EXCLUDED.trial_started_at),
         trial_ends_at = COALESCE(invoice_memberships.trial_ends_at, EXCLUDED.trial_ends_at),
         updated_at = CASE WHEN invoice_memberships.trial_started_at IS NULL THEN now() ELSE invoice_memberships.updated_at END`, [user.id],
    );
    const result = await this.database.query<{
      trial_started_at: Date | null; trial_ends_at: Date | null; paid_through: Date | null; admin_access_until: Date | null;
    }>('SELECT trial_started_at, trial_ends_at, paid_through, admin_access_until FROM invoice_memberships WHERE user_id=$1', [user.id]);
    const membership = result.rows[0];
    const now = Date.now();
    const activePaid = membership.paid_through && membership.paid_through.getTime() > now;
    const activeGrant = membership.admin_access_until && membership.admin_access_until.getTime() > now;
    const activeTrial = membership.trial_ends_at && membership.trial_ends_at.getTime() > now;
    const status = activePaid ? 'paid' : activeGrant ? 'admin_grant' : activeTrial ? 'trial' : 'expired';
    const accessUntil = activePaid ? membership.paid_through : activeGrant ? membership.admin_access_until : membership.trial_ends_at;
    return {
      status, canCreate: Boolean(activePaid || activeGrant || activeTrial),
      trialEndsAt: membership.trial_ends_at?.toISOString() ?? null,
      accessUntil: accessUntil?.toISOString() ?? null,
      daysRemaining: accessUntil && accessUntil.getTime() > now ? Math.ceil((accessUntil.getTime() - now) / 86400000) : 0,
      ...plans,
    };
  }

  async getMembershipPrices() {
    const result = await this.database.query<{ monthly_price_ngn: string; annual_price_ngn: string }>('SELECT monthly_price_ngn, annual_price_ngn FROM invoice_membership_prices WHERE id=true');
    const row = result.rows[0];
    const monthly = Number(row?.monthly_price_ngn);
    const annual = Number(row?.annual_price_ngn);
    return { monthlyPriceNgn: Number.isFinite(monthly) && monthly > 0 ? monthly : null, annualPriceNgn: Number.isFinite(annual) && annual > 0 ? annual : null };
  }

  getPaystackUrls() {
    const frontendUrl = (this.config.get<string>('PAYSTACK_CALLBACK_URL') || `${this.config.get<string>('PUBLIC_URL') || this.config.get<string>('FRONTEND_URL') || 'http://localhost:2000'}/dashboard/invoices`).replace(/\/$/, '');
    const backendUrl = (this.config.get<string>('BACKEND_URL') || `http://localhost:${this.config.get<string>('SERVER_PORT', '2500')}`).replace(/\/$/, '');
    return {
      callbackUrl: frontendUrl,
      webhookUrl: this.config.get<string>('PAYSTACK_WEBHOOK_URL') || `${backendUrl}/api/invoices/membership/paystack-webhook`,
    };
  }

  async updateMembershipPrices(monthly: number, annual: number) {
    if (!Number.isFinite(monthly) || monthly <= 0 || !Number.isFinite(annual) || annual <= 0) throw new BadRequestException('Both prices must be positive amounts in naira.');
    const result = await this.database.query<{ monthly_price_ngn: string; annual_price_ngn: string }>(
      `INSERT INTO invoice_membership_prices (id, monthly_price_ngn, annual_price_ngn) VALUES (true,$1,$2)
       ON CONFLICT (id) DO UPDATE SET monthly_price_ngn=EXCLUDED.monthly_price_ngn, annual_price_ngn=EXCLUDED.annual_price_ngn, updated_at=now()
       RETURNING monthly_price_ngn, annual_price_ngn`, [monthly, annual],
    );
    return { monthlyPriceNgn: Number(result.rows[0].monthly_price_ngn), annualPriceNgn: Number(result.rows[0].annual_price_ngn) };
  }

  private async requireAccess(user: AuthenticatedUser) {
    const membership = await this.getMembership(user);
    if (!membership.canCreate) throw new ForbiddenException('Your invoice trial has ended. Activate a membership to create invoices and rate cards.');
  }

  private async getBusiness(userId: string): Promise<BusinessRow> {
    const result = await this.database.query<BusinessRow>('SELECT * FROM invoice_businesses WHERE user_id=$1', [userId]);
    if (!result.rowCount) throw new NotFoundException('Register your business before creating an invoice or rate card.');
    return result.rows[0];
  }

  private async listServices(businessId: string) {
    const result = await this.database.query<ServiceRow>(
      'SELECT id,parent_service_id,section_name,name,description,unit_price,is_active,pricing_mode FROM invoice_services WHERE business_id=$1 ORDER BY section_name,parent_service_id NULLS FIRST,is_active DESC,name', [businessId],
    );
    type PresentedService = ReturnType<InvoicesService['presentService']> & { subItems: ReturnType<InvoicesService['presentService']>[] };
    const roots = new Map<string, PresentedService>();
    const children: ServiceRow[] = [];
    for (const row of result.rows) {
      if (row.parent_service_id) children.push(row);
      else roots.set(row.id, { ...this.presentService(row), subItems: [] });
    }
    for (const row of children) roots.get(row.parent_service_id!)?.subItems.push(this.presentService(row));
    return [...roots.values()];
  }

  private async listInvoices(businessId: string) {
    const result = await this.database.query<InvoiceRow>(
      `SELECT id,invoice_number,client_name,client_email,client_address,issue_date::text,due_date::text,currency,items,
       subtotal,tax_percentage,tax_amount,total,notes,payment_method,payment_details,business_snapshot,template,created_at
       FROM invoices WHERE business_id=$1 ORDER BY created_at DESC LIMIT 100`, [businessId],
    );
    return result.rows.map((row) => this.presentInvoice(row));
  }

  async getInvoice(userId: string, invoiceId: string) {
    const business = await this.getBusiness(userId);
    const result = await this.database.query<InvoiceRow>(
      `SELECT i.id,i.invoice_number,i.client_name,i.client_email,i.client_address,i.issue_date::text,i.due_date::text,
       i.currency,i.items,i.subtotal,i.tax_percentage,i.tax_amount,i.total,i.notes,i.payment_method,i.payment_details,i.business_snapshot,i.template,i.created_at
       FROM invoices i WHERE i.id=$1 AND i.business_id=$2`, [invoiceId, business.id],
    );
    if (!result.rowCount) throw new NotFoundException('Invoice not found.');
    return this.presentInvoice(result.rows[0]);
  }

  async sendInvoiceEmail(user: AuthenticatedUser, invoiceId: string, input: SendInvoiceEmailDto) {
    const membership = await this.getMembership(user);
    if (membership.status !== 'paid' && membership.status !== 'admin_grant' && membership.status !== 'admin') {
      throw new ForbiddenException('Emailing invoices requires an active invoice membership or admin-granted access.');
    }
    const invoice = await this.getInvoice(user.id, invoiceId);
    const recipient = input.email?.trim() || invoice.clientEmail;
    if (!recipient) throw new BadRequestException('Add a client email address before sending this invoice.');
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.pdfBase64)) {
      throw new BadRequestException('The invoice PDF attachment is invalid.');
    }
    const pdf = Buffer.from(input.pdfBase64, 'base64');
    if (!pdf.subarray(0, 4).equals(Buffer.from('%PDF')) || pdf.byteLength > 5 * 1024 * 1024) {
      throw new BadRequestException('The invoice PDF attachment is invalid or too large.');
    }
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
    const senderName = String(invoice.businessSnapshot.businessName ?? 'Your service provider');
    const message = input.message?.trim() ?? '';
    const messageHtml = message ? `<div style="margin:20px 0;padding:16px;border-left:3px solid #b99a36;background:#f8f7f1;white-space:pre-line">${escapeHtml(message)}</div>` : '';
    const itemRows = invoice.items.map((item) => {
      const name = escapeHtml(String(item.name ?? 'Service'));
      const quantity = Number(item.quantity ?? 0);
      const lineTotal = Number(item.lineTotal ?? 0);
      const details = Array.isArray(item.details) ? item.details.map((entry) => {
        const detail = entry as { name?: unknown; description?: unknown };
        return `<li>${escapeHtml(String(detail.name ?? 'Included item'))}${detail.description ? `: ${escapeHtml(String(detail.description))}` : ''}</li>`;
      }).join('') : '';
      return `<tr><td style="padding:9px 8px;border-bottom:1px solid #e8e6df">${name}${details ? `<ul style="margin:5px 0 0;padding-left:18px;color:#777;font-size:12px">${details}</ul>` : ''}</td><td style="padding:9px 8px;border-bottom:1px solid #e8e6df;text-align:center">${quantity}</td><td style="padding:9px 8px;border-bottom:1px solid #e8e6df;text-align:right">${escapeHtml(invoice.currency)} ${lineTotal.toFixed(2)}</td></tr>`;
    }).join('');
    const totalLabel = `${escapeHtml(invoice.currency)} ${invoice.total.toFixed(2)}`;
    const paymentHtml = invoice.paymentMethod ? `<div style="margin:16px 0;padding:14px 16px;background:#f8f7f1"><strong>Payment method: ${escapeHtml(this.paymentMethodLabel(invoice.paymentMethod))}</strong>${invoice.paymentDetails ? `<p style="margin:8px 0 0;white-space:pre-line">${escapeHtml(invoice.paymentDetails)}</p>` : ''}</div>` : '';
    const readableInvoice = `<div style="margin:22px 0;border:1px solid #e8e6df;border-radius:12px;overflow:hidden"><div style="padding:16px;background:#f8f7f1"><strong>${escapeHtml(invoice.invoiceNumber)}</strong><span style="float:right">${escapeHtml(invoice.issueDate.slice(0, 10))}</span></div><table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr><th style="padding:9px 8px;text-align:left">Description</th><th style="padding:9px 8px">Qty</th><th style="padding:9px 8px;text-align:right">Amount</th></tr></thead><tbody>${itemRows}</tbody></table><div style="padding:14px 16px;text-align:right"><span style="color:#666">Subtotal</span> &nbsp; ${escapeHtml(invoice.currency)} ${invoice.subtotal.toFixed(2)}${invoice.taxPercentage > 0 ? `<br><span style="color:#666">Tax (${invoice.taxPercentage}%)</span> &nbsp; ${escapeHtml(invoice.currency)} ${invoice.taxAmount.toFixed(2)}` : ''}<br><strong style="display:inline-block;margin-top:8px;font-size:17px">Total due: ${totalLabel}</strong></div></div>`;
    const textItems = invoice.items.map((item) => {
      const details = Array.isArray(item.details) ? item.details.map((entry) => {
        const detail = entry as { name?: unknown; description?: unknown };
        return `  • ${String(detail.name ?? 'Included item')}${detail.description ? `: ${String(detail.description)}` : ''}`;
      }).join('\n') : '';
      return `- ${String(item.name ?? 'Service')} × ${Number(item.quantity ?? 0)}: ${invoice.currency} ${Number(item.lineTotal ?? 0).toFixed(2)}${details ? `\n${details}` : ''}`;
    }).join('\n');
    const sent = await this.mail.sendBrandedEmail({
      to: recipient,
      subject: `Invoice ${invoice.invoiceNumber} from ${senderName}`,
      preheader: `Invoice total ${invoice.currency} ${invoice.total.toFixed(2)}`,
      eyebrow: 'Invoice attached',
      title: `Invoice ${invoice.invoiceNumber}`,
      bodyHtml: `<p>Hello ${escapeHtml(invoice.clientName)},</p>${messageHtml}<p>${escapeHtml(senderName)} sent you this invoice. You can review the details below or download the attached PDF.</p>${readableInvoice}${paymentHtml}<p style="font-size:12px;color:#777">The PDF copy is attached for download and printing.</p>`,
      bodyText: `Hello ${invoice.clientName},${message ? `\n\n${message}` : ''}\n\n${senderName} sent you invoice ${invoice.invoiceNumber}. Invoice details:\n${textItems}\n\nSubtotal: ${invoice.currency} ${invoice.subtotal.toFixed(2)}${invoice.taxPercentage > 0 ? `\nTax (${invoice.taxPercentage}%): ${invoice.currency} ${invoice.taxAmount.toFixed(2)}` : ''}\nTotal due: ${invoice.currency} ${invoice.total.toFixed(2)}${invoice.paymentMethod ? `\n\nPayment method: ${this.paymentMethodLabel(invoice.paymentMethod)}${invoice.paymentDetails ? `\n${invoice.paymentDetails}` : ''}` : ''}\n\nThe PDF copy is attached for download and printing.`,
      attachments: [{ content: input.pdfBase64, name: `${invoice.invoiceNumber}.pdf` }],
    });
    if (!sent) throw new ServiceUnavailableException('The invoice email could not be sent. Check the email service configuration and try again.');
    return { sent: true, recipient };
  }

  private presentBusiness(row: BusinessRow) {
    return {
      id: row.id, businessName: row.business_name, logoUrl: row.logo_url, contactEmail: row.contact_email,
      phone: row.phone, address: row.address, currency: row.currency, bankName: row.bank_name, accountNumber: row.account_number, taxPercentage: Number(row.tax_percentage),
      showBusinessName: row.show_business_name, showLogo: row.show_logo, showWatermark: row.show_watermark, includeTax: row.include_tax, template: row.template,
    };
  }

  private presentService(row: ServiceRow) {
    return { id: row.id, parentServiceId: row.parent_service_id, sectionName: row.section_name, name: row.name, description: row.description, unitPrice: Number(row.unit_price), isActive: row.is_active, pricingMode: row.pricing_mode };
  }

  private validateServicePricing(input: UpsertInvoiceServiceDto, pricingMode: 'bundle' | 'items') {
    if (pricingMode === 'items' && !input.subItems?.length) throw new BadRequestException('Add at least one priced item or choose a single package price.');
    if (pricingMode === 'items' && input.subItems?.some((item) => !Number.isFinite(item.unitPrice) || item.unitPrice! < 0)) {
      throw new BadRequestException('Every sub-item needs a valid non-negative price when individual pricing is selected.');
    }
  }

  private async insertServiceItem(client: PoolClient, businessId: string, parentId: string, sectionName: string, item: { name: string; description?: string | null; unitPrice?: number }, pricingMode: 'bundle' | 'items') {
    await client.query(
      `INSERT INTO invoice_services (id,business_id,parent_service_id,section_name,name,description,unit_price,is_active,pricing_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,true,'bundle')`,
      [randomUUID(), businessId, parentId, sectionName, item.name.trim(), item.description?.trim() || null,
        pricingMode === 'items' ? item.unitPrice : 0],
    );
  }

  private presentInvoice(row: InvoiceRow) {
    return {
      id: row.id, invoiceNumber: row.invoice_number, clientName: row.client_name, clientEmail: row.client_email,
      clientAddress: row.client_address, issueDate: row.issue_date, dueDate: row.due_date, currency: row.currency,
      items: row.items, subtotal: Number(row.subtotal), taxPercentage: Number(row.tax_percentage),
      taxAmount: Number(row.tax_amount), total: Number(row.total), notes: row.notes,
      paymentMethod: row.payment_method, paymentDetails: row.payment_details,
      businessSnapshot: row.business_snapshot, template: row.template, createdAt: row.created_at,
    };
  }

  private validatePaymentInstructions(method?: string | null, details?: string | null) {
    if (method && ['bank_transfer', 'mobile_money'].includes(method) && !details?.trim()) {
      throw new BadRequestException('Add account or transfer details for the selected payment method.');
    }
  }

  private paymentMethodLabel(method: string) {
    return ({ bank_transfer: 'Bank transfer', cash: 'Cash', card: 'Card', mobile_money: 'Mobile money', cheque: 'Cheque', other: 'Other' } as Record<string, string>)[method] ?? method;
  }
}
