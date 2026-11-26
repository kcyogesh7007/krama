import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import type { MailMessage } from './mail.service';

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Minimal, accessible HTML: one message, one button, the raw link as a fallback. */
function layout(heading: string, paragraphs: string[], cta: { label: string; url: string }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`).join('');
  return `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;color:#111827;background:#F8FAFC;padding:24px">
<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E5E7EB;border-radius:8px;padding:32px">
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(heading)}</h1>${body}
<p style="margin:24px 0"><a href="${escapeHtml(cta.url)}" style="background:#3F3CBB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(cta.label)}</a></p>
<p style="font-size:12px;color:#6B7280;margin:0">If the button doesn't work, paste this link into your browser:<br>${escapeHtml(cta.url)}</p>
</div></body></html>`;
}

/** Email content. English only for now; move strings to i18n keys when Nepali UI lands. */
@Injectable()
export class MailTemplates {
  constructor(private readonly config: ConfigService<Env, true>) {}

  private url(path: string, token: string) {
    return `${this.config.get('WEB_APP_URL', { infer: true })}${path}?token=${encodeURIComponent(token)}`;
  }

  invite(to: string, p: { orgName: string; inviterName: string; token: string }): MailMessage {
    const url = this.url('/accept-invite', p.token);
    const lines = [
      `${p.inviterName} has invited you to join ${p.orgName} on Krama.`,
      'This invitation expires in 7 days.',
    ];
    return {
      to,
      subject: `You're invited to ${p.orgName} on Krama`,
      text: `${lines.join('\n\n')}\n\nAccept the invitation: ${url}`,
      html: layout(`Join ${p.orgName} on Krama`, lines, { label: 'Accept invitation', url }),
    };
  }

  /** Sent to the student with a single-use link to read and acknowledge their agreement. */
  agreementToAcknowledge(
    to: string,
    p: { orgName: string; firstName: string; caseNumber: string; token: string; days: number },
  ): MailMessage {
    const url = this.url('/agreement', p.token);
    const lines = [
      `Namaste ${p.firstName},`,
      `${p.orgName} has sent you your service agreement (case ${p.caseNumber}). It lists the fees, admission conditions, scholarship provisions and refund policy.`,
      'Please read it carefully. If you agree, confirm it using the button below. If anything is unclear, ask your counsellor before confirming.',
      `This link works for ${p.days} days.`,
    ];
    return {
      to,
      subject: `Your service agreement from ${p.orgName}`,
      text: `${lines.join('\n\n')}\n\nRead your agreement: ${url}`,
      html: layout('Your service agreement', lines, { label: 'Read the agreement', url }),
    };
  }

  passwordReset(to: string, p: { token: string }): MailMessage {
    const url = this.url('/reset-password', p.token);
    const lines = [
      'Someone asked to reset the password for your Krama account.',
      "This link expires in 1 hour. If it wasn't you, you can ignore this email.",
    ];
    return {
      to,
      subject: 'Reset your Krama password',
      text: `${lines.join('\n\n')}\n\nReset your password: ${url}`,
      html: layout('Reset your password', lines, { label: 'Reset password', url }),
    };
  }
}
