import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface CustomEmail {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: Array<{ content: string; name: string }>;
}

export interface BrandedEmail {
  to: string;
  subject: string;
  preheader: string;
  eyebrow: string;
  title: string;
  bodyHtml: string;
  bodyText: string;
  action?: { label: string; url: string };
  note?: string;
  attachments?: Array<{ content: string; name: string }>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  async sendBrandedEmail(message: BrandedEmail): Promise<boolean> {
    return this.sendCustomEmail({
      to: message.to,
      subject: message.subject,
      html: this.renderBrandedEmail(message),
      text: [message.title, message.bodyText, message.action ? `${message.action.label}: ${message.action.url}` : '', message.note ?? ''].filter(Boolean).join('\n\n'),
      attachments: message.attachments,
    });
  }

  private renderBrandedEmail(message: BrandedEmail): string {
    const frontendUrl = (this.config.get<string>('PUBLIC_URL') || this.config.get<string>('FRONTEND_URL') || 'https://jaynstan.com').trim().replace(/\/$/, '');
    const logoUrl = this.config.get<string>('EMAIL_LOGO_URL') || `${frontendUrl}/JS.png`;
    const siteLink = `<a href="${escapeHtml(frontendUrl)}" style="display:inline-block;padding:9px 11px;border:1px solid #514a2c;border-radius:999px;color:#f0d56b;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;text-decoration:none;white-space:nowrap;">Visit JaynStan &#8599;</a>`;
    const brand = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr><td width="58" style="width:58px;padding-right:12px;vertical-align:middle;"><a href="${escapeHtml(frontendUrl)}" style="display:block;width:48px;height:48px;border-radius:12px;background:#fffefa;text-align:center;text-decoration:none;"><img src="${escapeHtml(logoUrl)}" width="42" height="42" alt="JaynStan" style="display:inline-block;width:42px;height:42px;object-fit:contain;border:0;"></a></td><td style="vertical-align:middle;"><a href="${escapeHtml(frontendUrl)}" style="color:#f4f1e8;font-family:Arial,Helvetica,sans-serif;text-decoration:none;"><strong style="display:block;font-size:11px;letter-spacing:1px;line-height:1.45;">JAYNSTAN ESPIRE ENCLAVE</strong><span style="display:block;margin-top:3px;color:#bdb9a9;font-size:10px;line-height:1.4;">Creative work, brought together by one collective.</span></a></td><td align="right" style="padding-left:10px;vertical-align:middle;">${siteLink}</td></tr></table>`;
    const eyebrow = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:23px;border-top:1px solid #39392f;"><tr><td style="padding-top:17px;"><span style="display:inline-block;padding:7px 11px;border-radius:5px;background:#302b1c;color:#f0d56b;font-family:Arial,Helvetica,sans-serif;font-size:9px;font-weight:700;letter-spacing:1.7px;text-transform:uppercase;">${escapeHtml(message.eyebrow)}</span></td></tr></table>`;
    const actionUrl = message.action ? escapeHtml(message.action.url) : '';
    const action = message.action ? `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 18px;">
        <tr><td align="center" bgcolor="#e6c34f" style="border-radius:999px;">
          <a href="${actionUrl}" style="display:inline-block;padding:14px 24px;border:1px solid #e6c34f;border-radius:999px;color:#17170f;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;letter-spacing:.3px;text-decoration:none;">${escapeHtml(message.action.label)}</a>
        </td></tr>
      </table>
      ` : '';
    const note = message.note ? `<tr><td style="padding:16px 30px 20px;border-top:1px solid #eeede7;color:#77776d;font-size:12px;line-height:1.65;">${escapeHtml(message.note)}</td></tr>` : '';

    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(message.title)}</title></head>
<body style="margin:0;padding:0;background:#f2f0e8;color:#202018;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(message.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f0e8" style="width:100%;background:#f2f0e8;">
    <tr><td align="center" style="padding:38px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:580px;background:#fffefa;border:1px solid #e6e3d8;border-radius:18px;overflow:hidden;">
        <tr><td height="5" bgcolor="#e6c34f" style="height:5px;background:#e6c34f;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td style="padding:28px 30px 25px;background:#17170f;color:#f4f1e8;">
          ${brand}
          ${eyebrow}
        </td></tr>
        <tr><td style="padding:30px;">
          <h1 style="margin:0 0 18px;color:#202018;font-family:Georgia,'Times New Roman',serif;font-size:32px;font-weight:600;letter-spacing:-.4px;line-height:1.15;">${escapeHtml(message.title)}</h1>
          <div style="color:#55554c;font-size:15px;line-height:1.75;">${message.bodyHtml}</div>
          ${action}
        </td></tr>
        ${note}
        <tr><td style="padding:18px 30px;background:#17170f;color:#c7c3b5;font-size:11px;line-height:1.6;">
          <a href="${escapeHtml(frontendUrl)}" style="color:#c7c3b5;text-decoration:none;"><strong style="color:#e6c34f;letter-spacing:1px;">JAYNSTAN ESPIRE ENCLAVE</strong><br>Creative work, brought together by one collective.</a>
        </td></tr>
      </table>
      <p style="margin:18px 0 0;color:#89877c;font-size:10px;line-height:1.5;">This is an automated message from JaynStan. Please do not reply directly to this email.</p>
    </td></tr>
  </table>
</body></html>`;
  }

  async sendCustomEmail(message: CustomEmail): Promise<boolean> {
    const enabled = this.config.get<string>('MAIL_ENABLED') === 'true';
    const apiKey = this.config.get<string>('BREVO_API_KEY');
    const senderEmail = this.config.get<string>('BREVO_SENDER_EMAIL');
    const senderName = this.config.get<string>('BREVO_SENDER_NAME', 'JaynStan');

    if (!enabled || !apiKey || !senderEmail) {
      this.logger.warn('Email delivery is disabled or missing Brevo configuration.');
      return false;
    }

    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: message.to }],
          subject: message.subject,
          htmlContent: message.html,
          ...(message.text ? { textContent: message.text } : {}),
          ...(message.attachments?.length ? { attachment: message.attachments } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        this.logger.error(`Brevo email request failed with status ${response.status}.`);
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error(`Brevo email request failed: ${error instanceof Error ? error.message : error}`);
      return false;
    }
  }
}
