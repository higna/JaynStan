import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { AuthenticatedUser } from '../auth/provider-categories.js';
import type { ImageUpload } from '../common/services/cloudinary.service.js';
import { CreateInvoiceDto } from './dto/create-invoice.dto.js';
import { SendInvoiceEmailDto } from './dto/send-invoice-email.dto.js';
import { UpsertBusinessDto } from './dto/upsert-business.dto.js';
import { UpsertInvoiceServiceDto } from './dto/upsert-invoice-service.dto.js';
import { InvoicesService } from './invoices.service.js';

@ApiTags('Invoices and rate cards')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get('invoices/workspace')
  @ApiOperation({ summary: 'Load business details, invoice membership, rate card and recent invoices' })
  workspace(@CurrentUser() user: AuthenticatedUser) { return this.invoices.getWorkspace(user); }

  @Get('admin/invoices/membership-prices')
  @UseGuards(RolesGuard)
  @Roles('superadmin')
  getMembershipPrices() { return this.invoices.getMembershipPrices(); }

  @Get('admin/invoices/paystack-urls')
  @UseGuards(RolesGuard)
  @Roles('admin', 'superadmin')
  getPaystackUrls() { return this.invoices.getPaystackUrls(); }

  @Put('admin/invoices/membership-prices')
  @UseGuards(RolesGuard)
  @Roles('superadmin')
  updateMembershipPrices(@Body() body: { monthlyPriceNgn: number; annualPriceNgn: number }) {
    return this.invoices.updateMembershipPrices(body.monthlyPriceNgn, body.annualPriceNgn);
  }

  @Put('invoices/business')
  @ApiOperation({ summary: 'Register or update the current user business profile' })
  saveBusiness(@CurrentUser() user: AuthenticatedUser, @Body() input: UpsertBusinessDto) {
    return this.invoices.saveBusiness(user.id, input);
  }

  @Post('invoices/business/logo')
  @UseInterceptors(FileInterceptor('logo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload the business logo' })
  uploadLogo(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: ImageUpload) {
    if (file && !file.mimetype.startsWith('image/')) throw new BadRequestException('The business logo must be an image file.');
    return this.invoices.uploadLogo(user.id, file);
  }

  @Get('invoices/rate-card')
  @ApiOperation({ summary: 'Get the rate card for PDF download when invoice access is active' })
  rateCard(@CurrentUser() user: AuthenticatedUser) { return this.invoices.getRateCard(user); }

  @Post('invoices/membership/checkout')
  @ApiOperation({ summary: 'Start a monthly or annual NGN invoice membership payment with Paystack' })
  startMembershipCheckout(@CurrentUser() user: AuthenticatedUser, @Body('period') period?: string) {
    if (period !== undefined && period !== 'monthly' && period !== 'yearly') throw new BadRequestException('Membership period must be monthly or yearly.');
    return this.invoices.startMembershipCheckout(user, period ?? 'yearly');
  }

  @Post('invoices/membership/verify')
  @ApiOperation({ summary: 'Verify a Paystack membership payment before enabling invoice access' })
  verifyMembershipCheckout(@CurrentUser() user: AuthenticatedUser, @Body('reference') reference: string) {
    if (typeof reference !== 'string' || reference.length > 100) throw new BadRequestException('A valid Paystack reference is required.');
    return this.invoices.verifyMembershipCheckout(user, reference);
  }

  @Post('invoices/services')
  @ApiOperation({ summary: 'Add a priced service to the business rate card' })
  createService(@CurrentUser() user: AuthenticatedUser, @Body() input: UpsertInvoiceServiceDto) {
    return this.invoices.createService(user, input);
  }

  @Patch('invoices/services/:id')
  @ApiOperation({ summary: 'Update a rate card service' })
  updateService(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() input: UpsertInvoiceServiceDto) {
    return this.invoices.updateService(user, id, input);
  }

  @Delete('invoices/services/:id')
  @ApiOperation({ summary: 'Remove a service from the rate card' })
  deleteService(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.deleteService(user, id);
  }

  @Get('invoices')
  @ApiOperation({ summary: 'List the current user saved invoices' })
  listInvoices(@CurrentUser() user: AuthenticatedUser) { return this.invoices.getWorkspace(user).then((workspace) => workspace.invoices); }

  @Post('invoices')
  @ApiOperation({ summary: 'Create an invoice using the current business rate card' })
  createInvoice(@CurrentUser() user: AuthenticatedUser, @Body() input: CreateInvoiceDto) {
    return this.invoices.createInvoice(user, input);
  }

  @Patch('invoices/:id')
  @ApiOperation({ summary: 'Update a saved invoice while preserving its invoice number' })
  updateInvoice(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() input: CreateInvoiceDto) {
    return this.invoices.updateInvoice(user, id, input);
  }

  @Get('invoices/:id')
  @ApiOperation({ summary: 'Get a saved invoice' })
  getInvoice(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.getInvoice(user.id, id);
  }

  @Post('invoices/:id/email')
  @ApiOperation({ summary: 'Email an invoice with a readable summary, optional message, and downloadable PDF attached' })
  sendInvoiceEmail(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() input: SendInvoiceEmailDto) {
    return this.invoices.sendInvoiceEmail(user, id, input);
  }

  @Post('admin/users/:id/invoice-access')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'superadmin')
  @ApiOperation({ summary: 'Grant or extend a user invoice membership without payment' })
  grantAccess(
    @Param('id', ParseUUIDPipe) id: string,
    @Body('days', ParseIntPipe) days: number,
    @CurrentUser() admin: AuthenticatedUser,
  ) {
    return this.invoices.grantAccess(id, admin.id, days);
  }

  @Post('admin/users/:id/require-invoice-payment')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'superadmin')
  @ApiOperation({ summary: 'End unpaid invoice access and require membership payment' })
  async requireYearlyPayment(@Param('id', ParseUUIDPipe) id: string) {
    const membership = await this.invoices.requireYearlyPayment(id);
    return { message: 'Invoice membership payment is now required.', membership };
  }
}
