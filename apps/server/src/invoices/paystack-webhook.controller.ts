import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Controller, Headers, HttpCode, Post, Req, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { InvoicesService } from './invoices.service.js';

@Controller('invoices/membership')
export class PaystackWebhookController {
  constructor(private readonly config: ConfigService, private readonly invoices: InvoicesService) {}

  @Post('paystack-webhook')
  @HttpCode(200)
  async receive(@Req() request: Request, @Headers('x-paystack-signature') signature?: string) {
    const secretKey = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secretKey) throw new ServiceUnavailableException('Paystack webhook verification is not configured.');
    if (!signature || !/^[a-f\d]{128}$/i.test(signature) || !Buffer.isBuffer(request.body)) {
      throw new BadRequestException('Invalid Paystack webhook request.');
    }
    const expected = createHmac('sha512', secretKey).update(request.body).digest();
    const supplied = Buffer.from(signature, 'hex');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new BadRequestException('Invalid Paystack webhook signature.');
    }
    let payload: unknown;
    try { payload = JSON.parse(request.body.toString('utf8')); }
    catch { throw new BadRequestException('Invalid Paystack webhook payload.'); }
    return this.invoices.handlePaystackWebhook(payload);
  }
}
