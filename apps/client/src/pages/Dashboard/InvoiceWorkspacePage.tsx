import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Building2, Check, Download, FilePlus2, Loader2, Plus, Save, Trash2, WalletCards } from 'lucide-react';
import toast from '../../lib/toast';
import { apiRequest } from '../../lib/api';
import { connectInvoiceAccessSocket } from '../../lib/invoice-access-socket';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import type { InvoiceBusiness, InvoiceDocument, InvoiceTemplateId } from '../../lib/invoice-pdf';

type Business = InvoiceBusiness & { id: string; bankName: string | null; accountNumber: string | null; taxPercentage: number; includeTax: boolean; template: InvoiceTemplateId };
type InvoiceServiceItem = { id: string; name: string; description: string | null; unitPrice: number; isActive: boolean };
type InvoiceService = { id: string; sectionName: string; name: string; description: string | null; unitPrice: number; isActive: boolean; pricingMode: 'bundle' | 'items'; subItems: InvoiceServiceItem[] };
type Invoice = InvoiceDocument & { id: string; createdAt: string };
type Membership = { status: 'admin' | 'paid' | 'admin_grant' | 'trial' | 'expired'; canCreate: boolean; trialEndsAt: string | null; accessUntil: string | null; daysRemaining: number | null; monthlyPriceNgn: number | null; annualPriceNgn: number | null };
type Workspace = { business: Business | null; services: InvoiceService[]; invoices: Invoice[]; membership: Membership };
type BusinessDraft = Omit<Business, 'id'>;

const templates: Array<{ id: InvoiceTemplateId; name: string; description: string; color: string }> = [
  { id: 'classic', name: 'Classic', description: 'Warm accent and clear sections', color: 'bg-[#a88417]' },
  { id: 'modern', name: 'Modern', description: 'Blue header with clean lines', color: 'bg-[#1c5274]' },
  { id: 'minimal', name: 'Minimal', description: 'Quiet monochrome layout', color: 'bg-[#4a4e52]' },
  { id: 'bold', name: 'Bold', description: 'Strong color and contrast', color: 'bg-[#7a2f3a]' },
  { id: 'elegant', name: 'Elegant', description: 'Refined serif details', color: 'bg-[#58436a]' },
];

const emptyBusiness: BusinessDraft = {
  businessName: '', logoUrl: null, contactEmail: '', phone: '', address: '', currency: 'NGN', bankName: '', accountNumber: '', taxPercentage: 0,
  showBusinessName: true, showLogo: true, showWatermark: false, includeTax: true, template: 'classic',
};
const money = (value: number, currency: string) => `${currency} ${new Intl.NumberFormat('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`;
const compareRateSections = (left: string, right: string) => {
  const rank = (name: string) => /^packages?$/i.test(name) ? 0 : /^add[\s-]?ons?$/i.test(name) ? 1 : 2;
  return rank(left) - rank(right) || left.localeCompare(right);
};

export default function InvoiceWorkspacePage() {
  const { user, token: accessToken } = useAuth();
  const { theme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const light = theme === 'bumblebee';
  const section = location.pathname.split('/')[3] || 'overview';
  const panel = light ? 'border-base-300 bg-base-100' : 'border-white/10 bg-[#171813]';
  const muted = light ? 'text-base-content/60' : 'text-white/55';
  const field = light ? 'input w-full bg-base-100' : 'input w-full border-white/15 bg-white/[.04] text-white';
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [businessDraft, setBusinessDraft] = useState<BusinessDraft>(emptyBusiness);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingBusiness, setSavingBusiness] = useState(false);
  const [serviceSectionName, setServiceSectionName] = useState('Services');
  const [serviceName, setServiceName] = useState('');
  const [serviceDescription, setServiceDescription] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [servicePricingMode, setServicePricingMode] = useState<'bundle' | 'items'>('bundle');
  const [serviceSubItems, setServiceSubItems] = useState<Array<{ name: string; description: string; unitPrice: string }>>([]);
  const [editingService, setEditingService] = useState('');
  const [serviceToDelete, setServiceToDelete] = useState<InvoiceService | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [membershipPeriod, setMembershipPeriod] = useState<'monthly' | 'yearly'>('yearly');
  const [verifying, setVerifying] = useState(false);
  const [pendingPaymentReference, setPendingPaymentReference] = useState('');
  const verifyingReferences = useRef(new Set<string>());
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentDetails, setPaymentDetails] = useState('');
  const [sendToClient, setSendToClient] = useState(false);
  const [emailMessage, setEmailMessage] = useState('');
  const [emailDraft, setEmailDraft] = useState<{ invoice: Invoice; recipient: string; message: string } | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [downloadDraft, setDownloadDraft] = useState<{ invoice: Invoice; fileName: string } | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [rateCardDraft, setRateCardDraft] = useState<{ business: Business; services: InvoiceService[]; fileName: string } | null>(null);
  const [rateCardBusy, setRateCardBusy] = useState(false);
  const [invoiceLines, setInvoiceLines] = useState<Array<{ serviceId: string; quantity: string; name?: string; unitPrice?: string; details?: Array<{ name: string; description: string | null }> }>>([{ serviceId: '', quantity: '1' }]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const result = await apiRequest<Workspace>('/invoices/workspace', {}, accessToken);
      setWorkspace(result);
      if (result.business) {
        const { id: _businessId, ...businessDetails } = result.business;
        setBusinessDraft(businessDetails);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load the invoice workspace.');
    } finally { setLoading(false); }
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!accessToken) return;
    const socket = connectInvoiceAccessSocket(accessToken);
    socket.on('membership:updated', (nextMembership: Membership) => {
      setWorkspace((current) => current ? { ...current, membership: nextMembership } : current);
    });
    return () => { socket.disconnect(); };
  }, [accessToken]);

  const pendingPaymentStorageKey = `jaynstan.invoice.pending-payment.${user?.id ?? 'unknown'}`;
  const verifyPendingPayment = useCallback(async (reference: string, quiet = false) => {
    if (!accessToken) return;
    setVerifying(true);
    try {
      const result = await apiRequest<{ status: 'paid' | 'pending' | 'failed'; period?: 'monthly' | 'yearly' }>('/invoices/membership/verify', {
        method: 'POST', body: JSON.stringify({ reference }),
      }, accessToken);
      if (result.status === 'paid') {
        window.localStorage.removeItem(pendingPaymentStorageKey);
        setPendingPaymentReference('');
        toast.success(`${result.period === 'monthly' ? 'Monthly' : 'Yearly'} invoice membership is active.`, { id: `invoice-membership-${reference}` });
        await load();
        navigate('/dashboard/invoices', { replace: true });
      } else if (result.status === 'failed') {
        window.localStorage.removeItem(pendingPaymentStorageKey);
        setPendingPaymentReference('');
        toast.error('Paystack reported that this payment did not complete. You can try again.', { id: `invoice-membership-${reference}` });
        await load();
        navigate('/dashboard/invoices', { replace: true });
      } else {
        window.localStorage.setItem(pendingPaymentStorageKey, reference);
        setPendingPaymentReference(reference);
        if (!quiet) toast.loading('Transfer received by Paystack. Waiting for payment confirmation…', { id: `invoice-membership-${reference}` });
      }
    } catch (error) {
      if (!quiet) toast.error(error instanceof Error ? `${error.message} We’ll keep checking the payment status.` : 'Could not confirm the payment yet. We’ll keep checking.', { id: `invoice-membership-${reference}` });
      setPendingPaymentReference(reference);
      window.localStorage.setItem(pendingPaymentStorageKey, reference);
    } finally { setVerifying(false); }
  }, [accessToken, load, navigate, pendingPaymentStorageKey]);

  const editInvoiceId = new URLSearchParams(location.search).get('edit');
  useEffect(() => {
    if (section !== 'create' || !editInvoiceId) {
      setEditingInvoiceId(null);
      setClientName(''); setClientEmail(''); setClientAddress(''); setIssueDate(new Date().toISOString().slice(0, 10)); setDueDate(''); setNotes(''); setPaymentMethod(''); setPaymentDetails('');
      setSendToClient(false);
      setEmailMessage('');
      setInvoiceLines([{ serviceId: '', quantity: '1' }]);
      return;
    }
    if (!accessToken) return;
    apiRequest<Invoice>(`/invoices/${editInvoiceId}`, {}, accessToken).then((invoice) => {
      setEditingInvoiceId(invoice.id);
      setClientName(invoice.clientName); setClientEmail(invoice.clientEmail ?? ''); setClientAddress(invoice.clientAddress ?? '');
      setIssueDate(invoice.issueDate.slice(0, 10)); setDueDate(invoice.dueDate?.slice(0, 10) ?? ''); setNotes(invoice.notes ?? ''); setPaymentMethod(invoice.paymentMethod ?? ''); setPaymentDetails(invoice.paymentDetails ?? '');
      setInvoiceLines(invoice.items.map((item, index) => ({ serviceId: `saved:${index}`, quantity: String(item.quantity), name: item.name, unitPrice: String(item.unitPrice), details: item.details })));
    }).catch((error) => toast.error(error instanceof Error ? error.message : 'Could not load this invoice for editing.'));
  }, [section, editInvoiceId, accessToken]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const queryReference = params.get('reference') || params.get('trxref');
    if (!queryReference) {
      const storedReference = window.localStorage.getItem(pendingPaymentStorageKey);
      if (storedReference) setPendingPaymentReference(storedReference);
      return;
    }
    if (!accessToken || verifyingReferences.current.has(queryReference)) return;
    verifyingReferences.current.add(queryReference);
    setPendingPaymentReference(queryReference);
    window.localStorage.setItem(pendingPaymentStorageKey, queryReference);
    void verifyPendingPayment(queryReference).finally(() => navigate('/dashboard/invoices', { replace: true }));
  }, [location.search, accessToken, navigate, pendingPaymentStorageKey, verifyPendingPayment]);

  useEffect(() => {
    if (!pendingPaymentReference || !accessToken) return;
    let checking = false;
    const timer = window.setInterval(() => {
      if (checking) return;
      checking = true;
      void verifyPendingPayment(pendingPaymentReference, true).finally(() => { checking = false; });
    }, 15000);
    return () => window.clearInterval(timer);
  }, [pendingPaymentReference, accessToken, verifyPendingPayment]);

  const services = workspace?.services ?? [];
  const activeServices = services.flatMap((service) => !service.isActive ? [] : service.pricingMode === 'items'
    ? service.subItems.filter((item) => item.isActive).map((item) => ({ ...item, sectionName: service.sectionName, pricingMode: 'bundle' as const, subItems: [], parentName: service.name }))
    : [service]);
  const membership = workspace?.membership;
  const canCreate = Boolean(membership?.canCreate);
  const hasPaidInvoiceFeatures = membership?.status === 'paid' || membership?.status === 'admin_grant' || membership?.status === 'admin';
  const estimatedSubtotal = useMemo(() => invoiceLines.reduce((sum, line) => {
    const service = activeServices.find((item) => item.id === line.serviceId);
    return sum + (service?.unitPrice ?? Number(line.unitPrice ?? 0)) * (Number(line.quantity) || 0);
  }, 0), [invoiceLines, activeServices]);

  async function saveBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!accessToken) return;
    setSavingBusiness(true);
    try {
      const { logoUrl: _logoUrl, ...businessDetails } = businessDraft;
      await apiRequest<Business>('/invoices/business', { method: 'PUT', body: JSON.stringify({ ...businessDetails, currency: businessDraft.currency.toUpperCase() }) }, accessToken);
      if (logoFile) {
        const form = new FormData(); form.append('logo', logoFile);
        await apiRequest('/invoices/business/logo', { method: 'POST', body: form }, accessToken);
      }
      setLogoFile(null); await load(); toast.success('Business profile saved.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save the business profile.'); }
    finally { setSavingBusiness(false); }
  }

  async function addService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!accessToken) return;
    try {
      await apiRequest('/invoices/services', { method: 'POST', body: JSON.stringify({ sectionName: serviceSectionName, name: serviceName, description: serviceDescription || null, pricingMode: servicePricingMode, unitPrice: servicePricingMode === 'bundle' ? Number(servicePrice) : 0, subItems: serviceSubItems.map((item) => ({ name: item.name, description: item.description || null, ...(servicePricingMode === 'items' ? { unitPrice: Number(item.unitPrice) } : {}) })) }) }, accessToken);
      setServiceSectionName('Services'); setServiceName(''); setServiceDescription(''); setServicePrice(''); setServicePricingMode('bundle'); setServiceSubItems([]); await load(); toast.success('Rate card service added.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not add the service.'); }
  }

  async function saveService(service: InvoiceService) {
    if (!accessToken) return;
    try {
      await apiRequest(`/invoices/services/${service.id}`, { method: 'PATCH', body: JSON.stringify({ sectionName: service.sectionName, name: service.name, description: service.description, pricingMode: service.pricingMode, unitPrice: service.unitPrice, subItems: service.subItems.map((item) => ({ name: item.name, description: item.description, ...(service.pricingMode === 'items' ? { unitPrice: item.unitPrice } : {}) })), isActive: service.isActive }) }, accessToken);
      setEditingService(''); await load(); toast.success('Rate card updated.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not update the service.'); }
  }

  async function removeService() {
    if (!accessToken || !serviceToDelete) return;
    try { await apiRequest(`/invoices/services/${serviceToDelete.id}`, { method: 'DELETE' }, accessToken); setServiceToDelete(null); await load(); toast.success('Package removed from your rate card.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not remove the service.'); }
  }

  async function submitInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!accessToken) return;
    const lines = invoiceLines.map((line) => {
      if (editingInvoiceId && line.serviceId.startsWith('saved:')) return { name: line.name ?? '', quantity: Number(line.quantity), unitPrice: Number(line.unitPrice), details: line.details };
      const service = activeServices.find((item) => item.id === line.serviceId);
      return service ? { serviceId: service.id, name: service.name, quantity: Number(line.quantity), unitPrice: service.unitPrice } : null;
    });
    if (lines.some((line) => !line)) { toast.error('Choose a service for every invoice line.'); return; }
    setInvoiceBusy(true);
    try {
      const invoice = await apiRequest<Invoice>(editingInvoiceId ? `/invoices/${editingInvoiceId}` : '/invoices', { method: editingInvoiceId ? 'PATCH' : 'POST', body: JSON.stringify({
        clientName, clientEmail: clientEmail || null, clientAddress: clientAddress || null,
        issueDate, dueDate: dueDate || null, notes: notes || null, paymentMethod: paymentMethod || null, paymentDetails: paymentDetails || null, items: lines,
      }) }, accessToken);
      let emailSent = false;
      if (hasPaidInvoiceFeatures) {
        const { invoicePdfBase64 } = await import('../../lib/invoice-pdf');
        if (sendToClient) {
          try {
            const pdfBase64 = await invoicePdfBase64(invoice);
            await apiRequest(`/invoices/${invoice.id}/email`, { method: 'POST', body: JSON.stringify({ pdfBase64, message: emailMessage }) }, accessToken);
            emailSent = true;
          } catch (emailError) {
            toast.error(emailError instanceof Error ? `Invoice saved, but email failed: ${emailError.message}` : 'Invoice saved, but email could not be sent.');
          }
        }
        setDownloadDraft({ invoice, fileName: `${invoice.invoiceNumber} - ${invoice.clientName}` });
      }
      setClientName(''); setClientEmail(''); setClientAddress(''); setDueDate(''); setNotes(''); setPaymentMethod(''); setPaymentDetails('');
      setInvoiceLines([{ serviceId: '', quantity: '1' }]); setEditingInvoiceId(null); setSendToClient(false); setEmailMessage(''); await load();
      toast.success(`${invoice.invoiceNumber} ${editingInvoiceId ? 'updated' : 'saved'}${emailSent ? ' and emailed to the client' : ''}${hasPaidInvoiceFeatures ? '. Choose a filename to download the PDF.' : '.'}`);
      if (editingInvoiceId) navigate('/dashboard/invoices/history');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not create the invoice.'); }
    finally { setInvoiceBusy(false); }
  }

  async function checkout(period: 'monthly' | 'yearly' = membershipPeriod) {
    if (!accessToken) return;
    setCheckoutBusy(true);
    try {
      const result = await apiRequest<{ authorizationUrl: string }>('/invoices/membership/checkout', { method: 'POST', body: JSON.stringify({ period }) }, accessToken);
      window.location.assign(result.authorizationUrl);
    } catch (error) { toast.error(error instanceof Error ? error.message : `Could not start ${period} membership checkout.`); }
    finally { setCheckoutBusy(false); }
  }

  async function downloadSavedInvoice(id: string) {
    if (!accessToken) return;
    if (!hasPaidInvoiceFeatures) { toast.error('PDF downloads require an active invoice membership.'); return; }
    try {
      const invoice = await apiRequest<Invoice>(`/invoices/${id}`, {}, accessToken);
      setDownloadDraft({ invoice, fileName: `${invoice.invoiceNumber} - ${invoice.clientName}` });
    }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Could not download the invoice.'); }
  }

  async function downloadNamedInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!downloadDraft) return;
    setDownloadBusy(true);
    try {
      const { downloadInvoicePdf } = await import('../../lib/invoice-pdf');
      await downloadInvoicePdf(downloadDraft.invoice, downloadDraft.fileName);
      setDownloadDraft(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not download the invoice PDF.'); }
    finally { setDownloadBusy(false); }
  }

  async function downloadRateCard() {
    if (!accessToken) return;
    if (!hasPaidInvoiceFeatures) { toast.error('Rate card PDF downloads require an active invoice membership.'); return; }
    try {
      const card = await apiRequest<{ business: Business; services: InvoiceService[] }>('/invoices/rate-card', {}, accessToken);
      const suggestedName = `${card.business.businessName.trim().replace(/[^a-z0-9]+/gi, '-')}-rate-card`;
      setRateCardDraft({ ...card, fileName: suggestedName });
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not download the rate card.'); }
  }

  async function downloadNamedRateCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rateCardDraft) return;
    setRateCardBusy(true);
    try {
      const { downloadRateCardPdf } = await import('../../lib/invoice-pdf');
      await downloadRateCardPdf(rateCardDraft.business, rateCardDraft.services, rateCardDraft.business.template, rateCardDraft.fileName);
      setRateCardDraft(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not download the rate card PDF.'); }
    finally { setRateCardBusy(false); }
  }

  async function sendSavedInvoiceEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !emailDraft) return;
    setEmailBusy(true);
    try {
      const { invoicePdfBase64 } = await import('../../lib/invoice-pdf');
      const pdfBase64 = await invoicePdfBase64(emailDraft.invoice);
      const result = await apiRequest<{ sent: boolean; recipient: string }>(`/invoices/${emailDraft.invoice.id}/email`, {
        method: 'POST', body: JSON.stringify({ email: emailDraft.recipient, message: emailDraft.message, pdfBase64 }),
      }, accessToken);
      toast.success(`Invoice emailed to ${result.recipient}.`);
      setEmailDraft(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not send the invoice email.'); }
    finally { setEmailBusy(false); }
  }

  if (loading && !workspace) return <div className={`py-16 text-center text-sm ${muted}`}>Loading invoice workspace…</div>;

  return <div className="w-full space-y-6">
    <header className="relative overflow-hidden rounded-3xl bg-[#090a08] p-6 pt-9 text-white shadow-sm sm:p-8 sm:pt-10">
      <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-white"/><span aria-hidden className="absolute inset-x-0 top-1 h-[5px] bg-[#e6c34f]"/>
      <p className="font-mono text-[10px] font-bold uppercase tracking-[.2em] text-[#e6c34f]">Business tools</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4"><div><h1 className="font-serif text-3xl font-semibold sm:text-4xl">Invoices &amp; rate card</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-white/70">Set up your business, keep your service prices current, and create polished client invoices.</p></div>
        <div className="rounded-full border border-white/20 px-3.5 py-2 text-xs font-semibold capitalize text-white">{membership?.status?.replace('_', ' ') ?? 'Loading access'}</div>
      </div>
    </header>

    {pendingPaymentReference && <section role="status" className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${light ? 'border-amber-300 bg-amber-50' : 'border-amber-300/20 bg-amber-300/[.06]'}`}><div className="flex items-start gap-3"><Loader2 size={17} className="mt-0.5 shrink-0 animate-spin text-amber-600"/><div><p className="text-sm font-semibold">Waiting for Paystack transfer confirmation</p><p className={`mt-1 text-xs ${muted}`}>Your access will update automatically when Paystack confirms the transfer.</p></div></div><button type="button" disabled={verifying} onClick={() => void verifyPendingPayment(pendingPaymentReference)} className={`rounded-full border px-3.5 py-2 text-xs font-semibold disabled:opacity-50 ${light ? 'border-amber-400' : 'border-amber-200/25'}`}>{verifying ? 'Checking…' : 'Check payment'}</button></section>}

    <MembershipPanel membership={membership} light={light} muted={muted} onCheckout={(period) => void checkout(period)} busy={checkoutBusy || verifying} isAdmin={user?.role === 'admin' || user?.role === 'superadmin'} period={membershipPeriod} onPeriodChange={setMembershipPeriod} showPlanCards={section === 'overview'} />

    {section === 'overview' && workspace?.business && <>
      <section className={`flex flex-wrap items-center justify-between gap-4 rounded-3xl border p-6 ${panel}`}>
        <div><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Invoice dashboard</p><h2 className="mt-1 font-serif text-3xl">{workspace.business.businessName}</h2><p className={`mt-2 text-sm ${muted}`}>Your invoice activity and business tools at a glance.</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => navigate('/dashboard/invoices/create')} disabled={!canCreate || !activeServices.length} className="rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f] disabled:opacity-40">Create invoice</button><button type="button" onClick={() => navigate('/dashboard/invoices/rate-card')} className={`rounded-full border px-4 py-2.5 text-xs font-semibold ${light ? 'border-base-300' : 'border-white/15'}`}>Manage rate card</button></div>
      </section>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Invoices created', value: String(workspace.invoices.length), note: 'Saved client documents' },
          { label: 'Total invoiced', value: money(workspace.invoices.reduce((sum, invoice) => sum + invoice.total, 0), businessDraft.currency), note: 'Across saved invoices' },
          { label: 'This month', value: String(workspace.invoices.filter((invoice) => invoice.issueDate.slice(0, 7) === new Date().toISOString().slice(0, 7)).length), note: 'Invoices issued this month' },
          { label: 'Active services', value: String(activeServices.length), note: 'Services on your rate card' },
        ].map((stat) => <article key={stat.label} className={`rounded-2xl border p-5 ${panel}`}><p className={`text-xs ${muted}`}>{stat.label}</p><p className="mt-2 break-words font-serif text-2xl font-semibold">{stat.value}</p><p className={`mt-1 text-[11px] ${muted}`}>{stat.note}</p></article>)}
      </section>
      <section className={`overflow-hidden rounded-3xl border ${panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-inherit p-5"><div><h3 className="font-serif text-xl">Recent invoices</h3><p className={`mt-1 text-xs ${muted}`}>Reopen a previous invoice to make changes or download another copy.</p></div><button type="button" onClick={() => navigate('/dashboard/invoices/history')} className="text-xs font-semibold text-[#a88417]">View all invoices →</button></div>
        {workspace.invoices.length === 0 ? <div className={`p-8 text-center text-sm ${muted}`}>No invoices yet. Create one to see activity here.</div> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Invoice</th><th>Client</th><th>Issue date</th><th>Total</th><th>Actions</th></tr></thead><tbody>{workspace.invoices.slice(0, 5).map((invoice) => <tr key={invoice.id}><td className="font-semibold">{invoice.invoiceNumber}</td><td>{invoice.clientName}</td><td className="whitespace-nowrap">{new Date(`${invoice.issueDate.slice(0, 10)}T00:00:00`).toLocaleDateString()}</td><td className="whitespace-nowrap">{money(invoice.total, invoice.currency)}</td><td><div className="flex gap-3">{hasPaidInvoiceFeatures && <button type="button" onClick={() => void downloadSavedInvoice(invoice.id)} className="text-xs font-semibold text-[#a88417]">PDF</button>}<button type="button" onClick={() => navigate(`/dashboard/invoices/create?edit=${invoice.id}`)} className="text-xs font-semibold text-[#a88417]">Edit</button></div></td></tr>)}</tbody></table></div>}
      </section>
    </>}
    {!workspace?.business && section !== 'setup' && <section className={`rounded-3xl border p-6 ${panel}`}><h2 className="font-serif text-2xl">Set up your business first</h2><p className={`mt-2 text-sm ${muted}`}>Add your business name, contact details, and invoice design before creating documents.</p><button type="button" onClick={() => navigate('/dashboard/invoices/setup')} className="mt-5 rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f]">Set up business</button></section>}

    {section === 'setup' && (!workspace?.business ? <section className={`rounded-3xl border p-5 shadow-sm sm:p-7 ${panel}`}><div className="mb-5 flex items-center gap-3"><span className="rounded-xl bg-[#a88417]/10 p-3 text-[#a88417]"><Building2 size={20}/></span><div><h2 className="font-serif text-2xl">Register your business</h2><p className={`text-xs ${muted}`}>No approval is needed. You can complete setup during your trial.</p></div></div><BusinessForm draft={businessDraft} setDraft={setBusinessDraft} file={logoFile} setFile={setLogoFile} save={saveBusiness} saving={savingBusiness} field={field} muted={muted} light={light} /></section> : <section className={`rounded-3xl border p-5 shadow-sm sm:p-7 ${panel}`}><div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="rounded-xl bg-[#a88417]/10 p-3 text-[#a88417]"><Building2 size={20}/></span><div><h2 className="font-serif text-2xl">Business profile &amp; invoice design</h2><p className={`text-xs ${muted}`}>Update your details, tax settings, and default template.</p></div></div>{workspace.business.logoUrl && <img src={workspace.business.logoUrl} alt={`${workspace.business.businessName} logo`} className="size-14 rounded-xl border border-base-300 bg-white object-contain p-1"/>}</div><BusinessForm draft={businessDraft} setDraft={setBusinessDraft} file={logoFile} setFile={setLogoFile} save={saveBusiness} saving={savingBusiness} field={field} muted={muted} light={light} /></section>)}

    {section === 'rate-card' && workspace?.business && <>
      <section className={`rounded-3xl border p-5 shadow-sm sm:p-7 ${panel}`}>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Editable pricing</p><h2 className="mt-1 font-serif text-2xl">Your services &amp; rates</h2><p className={`mt-1 text-xs ${muted}`}>Changing a price here won’t change invoices you already created.</p></div>
          <button type="button" disabled={!hasPaidInvoiceFeatures || !services.some((service) => service.isActive)} onClick={() => void downloadRateCard()} className="inline-flex items-center gap-2 rounded-full border border-[#a88417]/35 px-4 py-2.5 text-xs font-semibold text-[#a88417] disabled:opacity-40"><Download size={14}/>Download rate card PDF</button>
        </div>
        {!canCreate && <LockedNotice muted={muted}/>}
        <div className="space-y-5">{Object.entries(services.reduce<Record<string, InvoiceService[]>>((groups, service) => { (groups[service.sectionName || 'Services'] ??= []).push(service); return groups; }, {})).sort(([left], [right]) => compareRateSections(left, right)).map(([sectionName, items]) => <section key={sectionName}><h3 className="mb-2 border-b border-base-300 pb-2 font-serif text-lg">{sectionName}</h3><div className="space-y-2">{items.map((service) => <ServiceRow key={service.id} service={service} currency={businessDraft.currency} editing={editingService === service.id} canEdit={canCreate} light={light} muted={muted} onEdit={() => setEditingService(service.id)} onCancel={() => setEditingService('')} onSave={() => void saveService(service)} onDelete={() => setServiceToDelete(service)} onChange={(updated) => setWorkspace((current) => current ? { ...current, services: current.services.map((item) => item.id === updated.id ? updated : item) } : current)}/>)}</div></section>)}</div>
        <form onSubmit={addService} className={`mt-5 space-y-4 rounded-2xl border p-4 ${light ? 'border-base-300 bg-base-200/30' : 'border-white/10 bg-white/[.02]'}`}>
          <div><h3 className="text-sm font-semibold">Add a package or add-on</h3><p className={`mt-1 text-xs ${muted}`}>Group it under a category, then choose a package price or price each item separately.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <input required minLength={1} maxLength={100} value={serviceSectionName} onChange={(event) => setServiceSectionName(event.target.value)} placeholder="Category (e.g. Packages)" className={field} disabled={!canCreate}/>
            <input required minLength={2} maxLength={180} value={serviceName} onChange={(event) => setServiceName(event.target.value)} placeholder="Package / add-on title" className={field} disabled={!canCreate}/>
            <select value={servicePricingMode} onChange={(event) => setServicePricingMode(event.target.value as 'bundle' | 'items')} className={field.replace('input', 'select')} disabled={!canCreate}><option value="bundle">One price for the whole package</option><option value="items">Price each sub-item</option></select>
            {servicePricingMode === 'bundle' && <input required type="number" min="0" step="0.01" value={servicePrice} onChange={(event) => setServicePrice(event.target.value)} placeholder={`Package price (${businessDraft.currency})`} className={field} disabled={!canCreate}/>} 
          </div>
          <textarea rows={2} maxLength={2000} value={serviceDescription} onChange={(event) => setServiceDescription(event.target.value)} placeholder="Optional package summary" className={`${field} textarea`} disabled={!canCreate}/>
          <div className="space-y-2">
            {serviceSubItems.map((item, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_10rem_auto]"><input required minLength={2} maxLength={180} value={item.name} onChange={(event) => setServiceSubItems((items) => items.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} placeholder="Included feature / sub-item" className={field} disabled={!canCreate}/><input maxLength={1000} value={item.description} onChange={(event) => setServiceSubItems((items) => items.map((row, i) => i === index ? { ...row, description: event.target.value } : row))} placeholder="Details (optional)" className={field} disabled={!canCreate}/>{servicePricingMode === 'items' && <input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => setServiceSubItems((items) => items.map((row, i) => i === index ? { ...row, unitPrice: event.target.value } : row))} placeholder={`Price (${businessDraft.currency})`} className={field} disabled={!canCreate}/>}<button type="button" onClick={() => setServiceSubItems((items) => items.filter((_, i) => i !== index))} className="rounded-full px-3 text-xs text-red-500">Remove</button></div>)}
            <button type="button" disabled={!canCreate || serviceSubItems.length >= 40} onClick={() => setServiceSubItems((items) => [...items, { name: '', description: '', unitPrice: '' }])} className={`inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-semibold ${light ? 'border-base-300' : 'border-white/15'}`}><Plus size={13}/>Add sub-item</button>
          </div>
          {servicePricingMode === 'items' && serviceSubItems.length === 0 && <p className="text-xs text-amber-600">Add at least one priced sub-item.</p>}
          <button disabled={!canCreate || servicePricingMode === 'items' && !serviceSubItems.length} className="inline-flex items-center justify-center gap-2 rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f] disabled:opacity-40"><Plus size={14}/>Add to rate card</button>
        </form>
      </section>
    </>}

    {(section === 'create' || section === 'history') && workspace?.business && <section className={`rounded-3xl border p-5 shadow-sm sm:p-7 ${panel}`}>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Client documents</p><h2 className="mt-1 font-serif text-2xl">{section === 'create' ? (editingInvoiceId ? 'Edit invoice' : 'Create invoice') : 'Invoice history'}</h2><p className={`mt-1 text-xs ${muted}`}>Saved invoice details keep their original prices and business profile.</p></div>
          {section === 'history' && <button type="button" disabled={!canCreate || !activeServices.length} onClick={() => navigate('/dashboard/invoices/create')} className="inline-flex items-center gap-2 rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f] disabled:opacity-40"><FilePlus2 size={14}/>New invoice</button>}
        </div>
        {!canCreate && <LockedNotice muted={muted}/>}
        {section === 'create' && canCreate && <form onSubmit={submitInvoice} className={`mb-6 space-y-4 rounded-2xl border p-4 sm:p-5 ${light ? 'border-base-300 bg-base-200/30' : 'border-white/10 bg-white/[.02]'}`}>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Client / company name"><input required minLength={2} maxLength={180} value={clientName} onChange={(event) => setClientName(event.target.value)} className={field}/></Field><Field label="Client email"><input type="email" value={clientEmail} onChange={(event) => setClientEmail(event.target.value)} className={field}/></Field><Field label="Client address"><input value={clientAddress} onChange={(event) => setClientAddress(event.target.value)} className={field}/></Field><div className="grid grid-cols-2 gap-3"><Field label="Issue date"><input required type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} className={field}/></Field><Field label="Due date"><input type="date" min={issueDate} value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={field}/></Field></div></div>
          {hasPaidInvoiceFeatures ? <div className="space-y-3"><label className={`flex items-center gap-2 text-xs ${muted}`}><input type="checkbox" checked={sendToClient} onChange={(event) => setSendToClient(event.target.checked)} disabled={!clientEmail} className="checkbox checkbox-sm"/>Email the invoice to the client after saving{!clientEmail && <span className="opacity-70">(add a client email above)</span>}</label>{sendToClient && <Field label="Message to include in the email"><textarea rows={3} maxLength={4000} value={emailMessage} onChange={(event) => setEmailMessage(event.target.value)} placeholder="Add a note for your client. The invoice details will appear in the email and a PDF will be attached." className={`${field} textarea h-auto py-2`}/></Field>}</div> : <p className={`text-xs ${muted}`}>Email delivery and PDF downloads are available with an active invoice membership.</p>}
          <div className="space-y-2"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Invoice items</h3><button type="button" onClick={() => setInvoiceLines((current) => [...current, { serviceId: '', quantity: '1' }])} className="inline-flex items-center gap-1 text-xs font-semibold text-[#a88417]"><Plus size={13}/>Add line</button></div>
            {invoiceLines.map((line, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto]">
              <select required value={line.serviceId} onChange={(event) => setInvoiceLines((current) => current.map((item, i) => { if (i !== index) return item; const service = activeServices.find((candidate) => candidate.id === event.target.value); return { ...item, serviceId: event.target.value, name: service?.name, unitPrice: service ? String(service.unitPrice) : item.unitPrice }; }))} className={field}><option value="">Choose a rate card service</option>{line.serviceId.startsWith('saved:') && <option value={line.serviceId}>{line.name} · saved price</option>}{activeServices.map((service) => <option key={service.id} value={service.id}>{'parentName' in service && service.parentName ? `${service.parentName} — ` : ''}{service.name} · {money(service.unitPrice, businessDraft.currency)}</option>)}</select>
              {(() => { const selected = activeServices.find((service) => service.id === line.serviceId); return selected?.pricingMode === 'bundle' && selected.subItems.length > 0 ? <div className={`sm:col-span-3 rounded-xl border px-3 py-2 ${light ? 'border-base-300 bg-base-200/30' : 'border-white/10 bg-white/[.02]'}`}><p className={`text-[10px] font-semibold uppercase tracking-wider ${muted}`}>Included in this package</p><ul className={`mt-1 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2 ${muted}`}>{selected.subItems.filter((item) => item.isActive).map((item) => <li key={item.id}>• {item.name}{item.description ? ` — ${item.description}` : ''}</li>)}</ul></div> : null; })()}
              <input required type="number" min="0.5" step="0.5" value={line.quantity} onChange={(event) => setInvoiceLines((current) => current.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))} className={field} aria-label="Quantity"/>
              <button type="button" disabled={invoiceLines.length === 1} onClick={() => setInvoiceLines((current) => current.filter((_, i) => i !== index))} className={`grid size-10 place-items-center rounded-full border disabled:opacity-30 ${light ? 'border-base-300' : 'border-white/15'}`} aria-label="Remove invoice line"><Trash2 size={14}/></button>
              {editingInvoiceId && line.serviceId.startsWith('saved:') && <div className="grid gap-2 sm:col-span-3 sm:grid-cols-2"><input aria-label="Service description" value={line.name ?? ''} onChange={(event) => setInvoiceLines((current) => current.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} className={field}/><input aria-label="Unit price" type="number" min="0" step="0.01" value={line.unitPrice ?? ''} onChange={(event) => setInvoiceLines((current) => current.map((item, i) => i === index ? { ...item, unitPrice: event.target.value } : item))} className={field}/></div>}
            </div>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Payment method"><select value={paymentMethod} onChange={(event) => { const method = event.target.value; setPaymentMethod(method); if (method === 'bank_transfer' && !paymentDetails.trim()) setPaymentDetails([businessDraft.bankName, `Account name: ${businessDraft.businessName}`, businessDraft.accountNumber ? `Account number: ${businessDraft.accountNumber}` : ''].filter(Boolean).join('\n')); }} className={field.replace('input', 'select')}><option value="">No payment details</option><option value="bank_transfer">Bank transfer</option><option value="mobile_money">Mobile money</option><option value="cash">Cash</option><option value="card">Card</option><option value="cheque">Cheque</option><option value="other">Other</option></select></Field><Field label={paymentMethod === 'bank_transfer' ? 'Bank and account details' : 'Payment instructions'}><textarea rows={2} maxLength={1200} required={paymentMethod === 'bank_transfer' || paymentMethod === 'mobile_money'} value={paymentDetails} onChange={(event) => setPaymentDetails(event.target.value)} placeholder="Bank name, account name and account number" className={`${field} textarea h-auto py-2`}/></Field></div>
          <Field label="Notes"><textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} className={`${field} h-auto py-2`}/></Field>
          <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 ${light ? 'bg-base-100' : 'bg-black/20'}`}><p className="text-sm font-semibold">Estimated subtotal <span className="ml-2 text-[#a88417]">{money(estimatedSubtotal, businessDraft.currency)}</span>{businessDraft.includeTax && businessDraft.taxPercentage > 0 && <span className={`ml-2 text-xs font-normal ${muted}`}>+ {businessDraft.taxPercentage}% tax</span>}</p><button disabled={invoiceBusy} className="inline-flex items-center gap-2 rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f] disabled:opacity-50">{invoiceBusy ? <Loader2 size={14} className="animate-spin"/> : hasPaidInvoiceFeatures ? <Download size={14}/> : <Save size={14}/>} {editingInvoiceId ? (hasPaidInvoiceFeatures ? 'Save & reprint PDF' : 'Save invoice changes') : hasPaidInvoiceFeatures ? 'Create & download PDF' : 'Create invoice'}</button></div>
        </form>}
        {section === 'history' && (workspace.invoices.length === 0 ? <p className={`rounded-2xl border border-dashed p-7 text-center text-sm ${muted}`}>Your saved invoices will appear here.</p> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Invoice</th><th>Client</th><th>Issued</th><th>Total</th><th>Actions</th></tr></thead><tbody>{workspace.invoices.map((invoice) => <tr key={invoice.id}><td className="font-semibold">{invoice.invoiceNumber}</td><td>{invoice.clientName}</td><td className="whitespace-nowrap">{new Date(`${invoice.issueDate.slice(0, 10)}T00:00:00`).toLocaleDateString()}</td><td className="whitespace-nowrap">{money(invoice.total, invoice.currency)}</td><td><div className="flex flex-wrap gap-3">{hasPaidInvoiceFeatures && <><button type="button" onClick={() => void downloadSavedInvoice(invoice.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#a88417]"><Download size={13}/>PDF</button><button type="button" onClick={() => setEmailDraft({ invoice, recipient: invoice.clientEmail ?? '', message: '' })} className="text-xs font-semibold text-[#a88417]">Email</button></>}<button type="button" onClick={() => navigate(`/dashboard/invoices/create?edit=${invoice.id}`)} className="text-xs font-semibold text-[#a88417]">{hasPaidInvoiceFeatures ? 'Edit & reprint' : 'Edit'}</button></div></td></tr>)}</tbody></table></div>)}
      </section>}
    {downloadDraft && <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !downloadBusy) setDownloadDraft(null); }}><form onSubmit={downloadNamedInvoice} role="dialog" aria-modal="true" aria-labelledby="invoice-download-title" className={`my-auto w-full max-w-md rounded-3xl border p-6 shadow-2xl ${panel}`}><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Save a copy</p><h2 id="invoice-download-title" className="mt-2 font-serif text-2xl">Download invoice PDF</h2><p className={`mt-2 text-sm ${muted}`}>Choose a filename. Receipt number <strong>{downloadDraft.invoice.invoiceNumber}</strong> stays printed on the invoice.</p><div className="mt-5"><Field label="PDF filename"><div className="flex items-center gap-2"><input autoFocus required maxLength={120} value={downloadDraft.fileName} onChange={(event) => setDownloadDraft((current) => current ? { ...current, fileName: event.target.value } : current)} className={field}/><span className={`text-sm ${muted}`}>.pdf</span></div></Field></div><div className="mt-6 flex justify-end gap-2"><button type="button" disabled={downloadBusy} onClick={() => setDownloadDraft(null)} className="rounded-full border px-4 py-2 text-xs font-semibold">Cancel</button><button type="submit" disabled={downloadBusy || !downloadDraft.fileName.trim()} className="rounded-full bg-[#e6c34f] px-4 py-2 text-xs font-bold text-[#17170f] disabled:opacity-50">{downloadBusy ? 'Preparing…' : 'Download PDF'}</button></div></form></div>}
    {rateCardDraft && <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !rateCardBusy) setRateCardDraft(null); }}><form onSubmit={downloadNamedRateCard} role="dialog" aria-modal="true" aria-labelledby="rate-card-download-title" className={`my-auto w-full max-w-md rounded-3xl border p-6 shadow-2xl ${panel}`}><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Save a copy</p><h2 id="rate-card-download-title" className="mt-2 font-serif text-2xl">Name your rate card</h2><p className={`mt-2 text-sm ${muted}`}>Choose the filename before you share the PDF.</p><div className="mt-5"><Field label="PDF filename"><div className="flex items-center gap-2"><input autoFocus required maxLength={120} value={rateCardDraft.fileName} onChange={(event) => setRateCardDraft((current) => current ? { ...current, fileName: event.target.value } : current)} className={field}/><span className={`text-sm ${muted}`}>.pdf</span></div></Field></div><div className="mt-6 flex justify-end gap-2"><button type="button" disabled={rateCardBusy} onClick={() => setRateCardDraft(null)} className="rounded-full border px-4 py-2 text-xs font-semibold">Cancel</button><button type="submit" disabled={rateCardBusy || !rateCardDraft.fileName.trim()} className="rounded-full bg-[#e6c34f] px-4 py-2 text-xs font-bold text-[#17170f] disabled:opacity-50">{rateCardBusy ? 'Preparing…' : 'Download rate card'}</button></div></form></div>}
    {emailDraft && <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !emailBusy) setEmailDraft(null); }}><form onSubmit={sendSavedInvoiceEmail} role="dialog" aria-modal="true" aria-labelledby="invoice-email-title" className={`my-auto w-full max-w-xl rounded-3xl border p-6 shadow-2xl ${panel}`}><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Send invoice</p><h2 id="invoice-email-title" className="mt-2 font-serif text-2xl">Email {emailDraft.invoice.invoiceNumber}</h2><p className={`mt-1 text-sm ${muted}`}>The client can read the invoice details in the email and download the attached PDF.</p><div className="mt-5 space-y-4"><Field label="Recipient email"><input required type="email" maxLength={320} value={emailDraft.recipient} onChange={(event) => setEmailDraft((current) => current ? { ...current, recipient: event.target.value } : current)} className={field}/></Field><Field label="Message to your client"><textarea rows={4} maxLength={4000} value={emailDraft.message} onChange={(event) => setEmailDraft((current) => current ? { ...current, message: event.target.value } : current)} placeholder="Add a personal note (optional)" className={`${field} textarea h-auto py-2`}/></Field><div className={`rounded-2xl border p-4 ${light ? 'border-base-300 bg-base-200/40' : 'border-white/10 bg-white/[.025]'}`}><div className="flex justify-between gap-3 text-sm font-semibold"><span>{emailDraft.invoice.clientName}</span><span>{money(emailDraft.invoice.total, emailDraft.invoice.currency)}</span></div><ul className={`mt-3 space-y-1 text-xs ${muted}`}>{emailDraft.invoice.items.map((item, index) => <li key={index} className="flex justify-between gap-3"><span>{item.name} × {item.quantity}</span><span>{money(item.lineTotal, emailDraft.invoice.currency)}</span></li>)}</ul><p className={`mt-3 border-t pt-2 text-[10px] ${muted}`}>A downloadable PDF copy will be attached.</p></div></div><div className="mt-6 flex justify-end gap-2"><button type="button" disabled={emailBusy} onClick={() => setEmailDraft(null)} className="rounded-full border px-4 py-2 text-xs font-semibold">Cancel</button><button type="submit" disabled={emailBusy || !emailDraft.recipient.trim()} className="rounded-full bg-[#e6c34f] px-4 py-2 text-xs font-bold text-[#17170f] disabled:opacity-50">{emailBusy ? 'Sending…' : 'Send invoice email'}</button></div></form></div>}
    {serviceToDelete && <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setServiceToDelete(null); }}><section role="dialog" aria-modal="true" aria-labelledby="delete-package-title" className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl ${panel}`}><p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-red-500">Remove from rate card</p><h2 id="delete-package-title" className="mt-2 font-serif text-2xl">Remove {serviceToDelete.name}?</h2><p className={`mt-2 text-sm ${muted}`}>This also removes its sub-items from the rate card. Existing invoices will keep their saved descriptions and prices.</p><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setServiceToDelete(null)} className="rounded-full border px-4 py-2 text-xs font-semibold">Cancel</button><button type="button" onClick={() => void removeService()} className="rounded-full bg-red-600 px-4 py-2 text-xs font-bold text-white">Remove package</button></div></section></div>}
  </div>;
}

function MembershipPanel({ membership, light, muted, onCheckout, busy, isAdmin, period, onPeriodChange, showPlanCards }: { membership?: Membership; light: boolean; muted: string; onCheckout: (period: 'monthly' | 'yearly') => void; busy: boolean; isAdmin: boolean; period: 'monthly' | 'yearly'; onPeriodChange: (period: 'monthly' | 'yearly') => void; showPlanCards: boolean }) {
  if (!membership) return null;
  const active = membership.canCreate;
  const panel = light ? 'border-base-300 bg-base-100' : 'border-white/10 bg-[#171813]';
  if (!active && membership.status === 'expired' && showPlanCards) {
    const plans = [
      { id: 'monthly' as const, label: 'Monthly', price: membership.monthlyPriceNgn, periodLabel: 'per month', description: 'Flexible access, billed monthly.', featured: false },
      { id: 'yearly' as const, label: 'Yearly', price: membership.annualPriceNgn, periodLabel: 'per year', description: 'One payment for a full year of access.', featured: true },
    ];
    return <section aria-labelledby="membership-plans-heading" className={`overflow-hidden rounded-3xl border shadow-sm ${panel}`}>
      <header className={`border-b p-5 sm:p-6 ${light ? 'border-base-content/10 bg-base-200/30' : 'border-white/10 bg-white/[.02]'}`}>
        <p className="font-mono text-[10px] font-bold uppercase tracking-[.18em] text-[#a88417]">Membership renewal</p>
        <h2 id="membership-plans-heading" className="mt-1 font-serif text-2xl">Choose your invoice plan</h2>
        <p className={`mt-1 text-sm ${muted}`}>Your trial or membership has ended. Choose a plan to restore invoice access.</p>
      </header>
      <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6">
        {plans.map((plan) => <article key={plan.id} className={`relative flex flex-col rounded-2xl border p-5 sm:p-6 ${plan.featured ? 'border-[#a88417]/60 bg-[#e6c34f]/[.07]' : light ? 'border-base-300' : 'border-white/10'}`}>
          {plan.featured && <span className="absolute right-4 top-4 rounded-full bg-[#e6c34f] px-2.5 py-1 font-mono text-[9px] font-bold uppercase tracking-wider text-[#17170f]">Annual plan</span>}
          <h3 className="font-serif text-2xl font-semibold">{plan.label}</h3>
          <p className={`mt-1 text-xs ${muted}`}>{plan.description}</p>
          <div className="mt-6 flex items-baseline gap-2"><strong className="font-serif text-3xl">{plan.price ? money(plan.price, 'NGN') : 'Not configured'}</strong>{plan.price && <span className={`text-xs ${muted}`}>{plan.periodLabel}</span>}</div>
          <ul className={`mt-5 flex-1 space-y-2 border-t pt-4 text-xs ${light ? 'border-base-300' : 'border-white/10'}`}>
            <li className="flex items-center gap-2"><Check size={14} className="text-emerald-500"/>Create and edit invoices</li>
            <li className="flex items-center gap-2"><Check size={14} className="text-emerald-500"/>Manage your business rate card</li>
            <li className="flex items-center gap-2"><Check size={14} className="text-emerald-500"/>Download PDFs and email clients</li>
          </ul>
          <button type="button" disabled={busy || isAdmin || !plan.price} onClick={() => onCheckout(plan.id)} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#e6c34f] px-4 py-3 text-xs font-bold text-[#17170f] transition hover:bg-[#efd16a] disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? <Loader2 size={14} className="animate-spin"/> : <WalletCards size={14}/>}Choose {plan.label} plan
          </button>
        </article>)}
      </div>
      <p className={`px-5 pb-5 text-xs ${muted} sm:px-6 sm:pb-6`}>Secure checkout by Paystack. Or ask your administrator to grant invoice access.</p>
    </section>;
  }
  const activeCopy = membership.status === 'admin' ? 'Admin access includes invoices and rate cards.'
    : membership.status === 'paid' ? `Membership active${membership.accessUntil ? ` through ${new Date(membership.accessUntil).toLocaleDateString()}` : ''}.`
      : membership.status === 'admin_grant' ? `Access granted by an admin${membership.accessUntil ? ` through ${new Date(membership.accessUntil).toLocaleDateString()}` : ''}.`
        : `Your three-day trial is active through ${membership.trialEndsAt ? new Date(membership.trialEndsAt).toLocaleString() : 'the end of the trial'}.`;
  return <section className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 sm:px-5 ${panel}`}>
    <div className="flex min-w-0 items-start gap-3"><span className={`rounded-xl p-2.5 ${active ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}`}>{active ? <Check size={18}/> : <WalletCards size={18}/>}</span><div><p className="text-sm font-semibold">{active ? 'Invoice access active' : 'Membership needed'}</p><p className={`mt-1 text-xs ${muted}`}>{active ? activeCopy : 'Your trial has ended. Choose a monthly or yearly membership to create invoices and rate cards.'}</p></div></div>
    {!active && <div className="flex w-full flex-col gap-3 sm:w-auto sm:min-w-[21rem]"><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => onPeriodChange('monthly')} disabled={!membership.monthlyPriceNgn} className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${period === 'monthly' ? 'border-[#a88417] bg-[#e6c34f]/10' : light ? 'border-base-300' : 'border-white/10'}`}><span className="block text-[10px] uppercase tracking-wider opacity-60">Monthly</span><strong className="mt-1 block text-sm">{membership.monthlyPriceNgn ? money(membership.monthlyPriceNgn, 'NGN') : 'Not configured'}</strong></button><button type="button" onClick={() => onPeriodChange('yearly')} disabled={!membership.annualPriceNgn} className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${period === 'yearly' ? 'border-[#a88417] bg-[#e6c34f]/10' : light ? 'border-base-300' : 'border-white/10'}`}><span className="block text-[10px] uppercase tracking-wider opacity-60">Yearly</span><strong className="mt-1 block text-sm">{membership.annualPriceNgn ? money(membership.annualPriceNgn, 'NGN') : 'Not configured'}</strong></button></div><div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy || isAdmin || !(period === 'monthly' ? membership.monthlyPriceNgn : membership.annualPriceNgn)} onClick={() => onCheckout(period)} className="inline-flex items-center gap-2 rounded-full bg-[#e6c34f] px-4 py-2.5 text-xs font-bold text-[#17170f] disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin"/> : <WalletCards size={14}/>}Continue to {period === 'monthly' ? 'monthly' : 'yearly'} payment</button><span className={`text-xs ${muted}`}>Or ask your administrator to grant access</span></div></div>}
    {active && membership.status === 'trial' && <span className={`text-xs ${muted}`}>{membership.daysRemaining} {membership.daysRemaining === 1 ? 'day' : 'days'} left</span>}
  </section>;
}

function BusinessForm({ draft, setDraft, file, setFile, save, saving, field, muted, light }: {
  draft: BusinessDraft; setDraft: (update: (current: BusinessDraft) => BusinessDraft) => void; file: File | null;
  setFile: (file: File | null) => void; save: (event: FormEvent<HTMLFormElement>) => void; saving: boolean;
  field: string; muted: string; light: boolean;
}) {
  const checkClass = light ? 'accent-[#a88417]' : 'accent-[#e6c34f]';
  const [previewError, setPreviewError] = useState(false);
  const previewUrl = useMemo(() => file ? URL.createObjectURL(file) : draft.logoUrl, [file, draft.logoUrl]);
  useEffect(() => {
    setPreviewError(false);
    return () => { if (file && previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [file, previewUrl]);
  return <form onSubmit={save} className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Business name"><input required minLength={2} maxLength={180} value={draft.businessName} onChange={(event) => setDraft((current) => ({ ...current, businessName: event.target.value }))} className={field}/></Field><Field label="Business email"><input type="email" value={draft.contactEmail ?? ''} onChange={(event) => setDraft((current) => ({ ...current, contactEmail: event.target.value }))} className={field}/></Field><Field label="Phone"><input value={draft.phone ?? ''} onChange={(event) => setDraft((current) => ({ ...current, phone: event.target.value }))} className={field}/></Field><Field label="Currency code"><input required minLength={3} maxLength={3} value={draft.currency} onChange={(event) => setDraft((current) => ({ ...current, currency: event.target.value.toUpperCase() }))} className={field}/></Field><Field label="Bank name"><input maxLength={120} value={draft.bankName ?? ""} onChange={(event) => setDraft((current) => ({ ...current, bankName: event.target.value }))} className={field}/></Field><Field label="Account number"><input inputMode="numeric" maxLength={40} value={draft.accountNumber ?? ""} onChange={(event) => setDraft((current) => ({ ...current, accountNumber: event.target.value }))} className={field}/></Field><Field label="Business address"><input value={draft.address ?? ''} onChange={(event) => setDraft((current) => ({ ...current, address: event.target.value }))} className={`${field} sm:col-span-2`}/></Field><Field label="Tax percentage"><div className="relative"><input type="number" min="0" max="100" step="0.01" value={draft.taxPercentage} onChange={(event) => setDraft((current) => ({ ...current, taxPercentage: Number(event.target.value) }))} className={`${field} pr-10`}/><span className={`absolute right-3 top-2.5 text-sm ${muted}`}>%</span></div></Field><Field label="Upload or replace logo"><div className="flex items-center gap-3"><input type="file" accept="image/*" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreviewError(false); }} className={`${field} file-input min-w-0 flex-1`}/><div aria-label="Business logo preview" className={`grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border p-1 ${light ? 'border-base-300 bg-white' : 'border-white/15 bg-white'}`}>{previewUrl && !previewError ? <img src={previewUrl} alt="Business logo preview" onError={() => setPreviewError(true)} className="h-full w-full object-contain"/> : <span className="text-[9px] text-gray-500">No logo</span>}</div></div>{file && <p className={`mt-1 text-[11px] ${muted}`}>{file.name}</p>}{previewError && <p className="mt-1 text-[11px] text-amber-600">Could not load this logo preview.</p>}</Field></div>
    <div className="flex flex-wrap gap-x-6 gap-y-3">{[
      ['showBusinessName', 'Show business name on documents'], ['showLogo', 'Show logo on documents'], ['showWatermark', 'Use logo as a faint invoice watermark'], ['includeTax', 'Add tax to invoice totals'],
    ].map(([key, label]) => <label key={key} className={`inline-flex items-center gap-2 text-xs ${muted}`}><input type="checkbox" checked={Boolean(draft[key as keyof BusinessDraft])} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.checked }))} className={`checkbox checkbox-sm ${checkClass}`}/>{label}</label>)}</div>
    <div><p className="text-sm font-semibold">Choose a document template</p><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">{templates.map((template) => <button key={template.id} type="button" onClick={() => setDraft((current) => ({ ...current, template: template.id }))} className={`rounded-2xl border p-3 text-left transition ${draft.template === template.id ? 'border-[#a88417] ring-1 ring-[#a88417]/30' : light ? 'border-base-300' : 'border-white/10'}`}><span className={`mb-2 block h-1.5 w-12 rounded-full ${template.color}`}/><span className="block text-xs font-semibold">{template.name}</span><span className={`mt-1 block text-[10px] leading-4 ${muted}`}>{template.description}</span></button>)}</div></div>
    <button disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-[#e6c34f] px-5 py-3 text-sm font-bold text-[#17170f] disabled:opacity-50">{saving ? <Loader2 size={15} className="animate-spin"/> : <Save size={15}/>}Save business profile</button>
  </form>;
}

function ServiceRow({ service, currency, editing, canEdit, light, muted, onEdit, onCancel, onSave, onDelete, onChange }: {
  service: InvoiceService; currency: string; editing: boolean; canEdit: boolean; light: boolean; muted: string; onEdit: () => void; onCancel: () => void;
  onSave: () => void; onDelete: () => void; onChange: (service: InvoiceService) => void;
}) {
  const field = light ? 'input input-sm bg-base-100' : 'input input-sm border-white/15 bg-white/[.04] text-white';
  if (editing) return <div className={`space-y-3 rounded-xl border p-4 ${light ? 'border-base-300' : 'border-white/10'}`}>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><input required minLength={1} maxLength={100} value={service.sectionName} onChange={(event) => onChange({ ...service, sectionName: event.target.value })} className={field} placeholder="Category"/><input required minLength={2} maxLength={180} value={service.name} onChange={(event) => onChange({ ...service, name: event.target.value })} className={field} placeholder="Package title"/><select value={service.pricingMode} onChange={(event) => onChange({ ...service, pricingMode: event.target.value as 'bundle' | 'items', unitPrice: event.target.value === 'items' ? 0 : service.unitPrice })} className={field.replace('input', 'select')}><option value="bundle">One price for package</option><option value="items">Price items separately</option></select>{service.pricingMode === 'bundle' && <input required type="number" min="0" step="0.01" value={service.unitPrice} onChange={(event) => onChange({ ...service, unitPrice: Number(event.target.value) })} className={field} placeholder={`Price (${currency})`}/>}</div>
    <textarea rows={2} maxLength={2000} value={service.description ?? ''} onChange={(event) => onChange({ ...service, description: event.target.value })} className={`${field} textarea`} placeholder="Package summary (optional)"/>
    <div className="space-y-2">{service.subItems.map((item, index) => <div key={item.id || index} className="grid gap-2 sm:grid-cols-[1fr_1fr_10rem_auto]"><input required minLength={2} maxLength={180} value={item.name} onChange={(event) => onChange({ ...service, subItems: service.subItems.map((row, i) => i === index ? { ...row, name: event.target.value } : row) })} className={field} placeholder="Feature / sub-item"/><input maxLength={1000} value={item.description ?? ''} onChange={(event) => onChange({ ...service, subItems: service.subItems.map((row, i) => i === index ? { ...row, description: event.target.value } : row) })} className={field} placeholder="Details (optional)"/>{service.pricingMode === 'items' && <input required type="number" min="0" step="0.01" value={item.unitPrice} onChange={(event) => onChange({ ...service, subItems: service.subItems.map((row, i) => i === index ? { ...row, unitPrice: Number(event.target.value) } : row) })} className={field} placeholder={`Price (${currency})`}/>}<button type="button" onClick={() => onChange({ ...service, subItems: service.subItems.filter((_, i) => i !== index) })} className="text-xs text-red-500">Remove</button></div>)}
      <button type="button" disabled={service.subItems.length >= 40} onClick={() => onChange({ ...service, subItems: [...service.subItems, { id: `new-${Date.now()}`, name: '', description: null, unitPrice: 0, isActive: true }] })} className={`rounded-full border px-3 py-2 text-xs font-semibold ${light ? 'border-base-300' : 'border-white/15'}`}><Plus size={13} className="mr-1 inline"/>Add sub-item</button>
    </div><div className="flex justify-end gap-2"><button type="button" onClick={onCancel} className="rounded-full border px-4 py-2 text-xs font-semibold">Cancel</button><button type="button" onClick={onSave} disabled={service.pricingMode === 'items' && service.subItems.length === 0} className="rounded-full bg-[#e6c34f] px-4 py-2 text-xs font-bold text-[#17170f] disabled:opacity-40">Save changes</button></div>
  </div>;
  return <div className={`rounded-xl border px-4 py-3 ${light ? 'border-base-300' : 'border-white/10'} ${!service.isActive ? 'opacity-55' : ''}`}>
    <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold">{service.name}{!service.isActive && <span className={`ml-2 text-[10px] font-normal ${muted}`}>Archived</span>}</p><span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${light ? 'bg-base-200 text-base-content/55' : 'bg-white/5 text-white/45'}`}>{service.pricingMode === 'bundle' ? 'Package price' : 'Item prices'}</span></div>{service.description && <p className={`mt-1 whitespace-pre-line text-xs ${muted}`}>{service.description}</p>}</div><p className="text-sm font-semibold tabular-nums">{service.pricingMode === 'bundle' ? money(service.unitPrice, currency) : <span className={`text-xs ${muted}`}>Priced by item</span>}</p>{canEdit && <><button type="button" onClick={onEdit} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold ${light ? 'border-base-300' : 'border-white/15'}`}>Edit</button><button type="button" onClick={onDelete} className="grid size-8 place-items-center rounded-full text-red-500 hover:bg-red-500/10" aria-label={`Delete ${service.name}`}><Trash2 size={14}/></button></>}</div>
    {service.subItems.length > 0 && <ul className={`mt-3 space-y-1.5 border-l-2 pl-4 text-xs ${light ? 'border-base-300' : 'border-white/10'}`}>{service.subItems.map((item) => <li key={item.id} className="flex flex-wrap items-start justify-between gap-2"><span><span className="font-medium">{item.name}</span>{item.description && <span className={`ml-2 ${muted}`}>{item.description}</span>}</span>{service.pricingMode === 'items' && <strong className="shrink-0 tabular-nums">{money(item.unitPrice, currency)}</strong>}</li>)}</ul>}
  </div>;
}

function LockedNotice({ muted }: { muted: string }) {
  return <p className={`mb-3 rounded-xl border border-amber-500/25 bg-amber-500/[.06] px-4 py-3 text-xs ${muted}`}>This section is locked after your trial ends. Your business profile and existing invoices remain available.</p>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1.5 text-xs font-medium"><span>{label}</span>{children}</label>;
}
