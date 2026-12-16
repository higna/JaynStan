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
  async receive(@Req() request: Request, @Headers() headers: Record<string, string | string[] | undefined>) {
    const signingSecret = this.config.get<string>('PAYSTACK_WEBHOOK_SIGNING_SECRET');
    const secretKey = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!signingSecret && !secretKey) throw new ServiceUnavailableException('Paystack webhook verification is not configured.');
    if (!Buffer.isBuffer(request.body)) {
      throw new BadRequestException('Invalid Paystack webhook request.');
    }
    const read = (name: string) => {
      const value = headers[name.toLowerCase()] ?? headers[name];
      return Array.isArray(value) ? value[0] : value;
    };
    const signatureHeader = read('paystack-signature');
    if (signatureHeader && signingSecret) {
      const parts = signatureHeader.split(',').map((part) => part.trim());
      const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
      const signatures = parts.filter((part) => part.startsWith('v1=')).map((part) => part.slice(3).split(':').at(-1) ?? '');
      const timestampSeconds = Number(timestamp);
      if (!timestamp || !Number.isFinite(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
        throw new BadRequestException('Paystack webhook signature has expired.');
      }
      const expected = createHmac('sha512', signingSecret).update(`${timestamp}.`).update(request.body).digest();
      if (signatures.some((signature) => this.safeEqual(expected, signature))) return this.processPayload(request.body);
    }
    const legacy = read('x-paystack-signature');
    if (legacy && secretKey && /^[a-f\d]{128}$/i.test(legacy)) {
      const expected = createHmac('sha512', secretKey).update(request.body).digest();
      const supplied = Buffer.from(legacy, 'hex');
      if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return this.processPayload(request.body);
    }
    throw new BadRequestException('Invalid Paystack webhook signature.');
  }

  private processPayload(rawBody: Buffer) {
    let payload: unknown;
    try { payload = JSON.parse(rawBody.toString('utf8')); }
    catch { throw new BadRequestException('Invalid Paystack webhook payload.'); }
    return this.invoices.handlePaystackWebhook(payload);
  }

  private safeEqual(expected: Buffer, signature: string) {
    if (!/^[a-f\d]{128}$/i.test(signature)) return false;
    const supplied = Buffer.from(signature, 'hex');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }
}
