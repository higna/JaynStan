import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CoreModule } from '../core/core.module.js';
import { InvoicesController } from './invoices.controller.js';
import { PaystackWebhookController } from './paystack-webhook.controller.js';
import { InvoiceAccessGateway } from './invoice-access.gateway.js';
import { InvoicesService } from './invoices.service.js';

@Module({ imports: [AuthModule, CoreModule], controllers: [InvoicesController, PaystackWebhookController], providers: [InvoicesService, InvoiceAccessGateway] })
export class InvoicesModule {}
