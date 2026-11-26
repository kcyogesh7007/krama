import { Logger } from '@nestjs/common';
import { Resend } from 'resend';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Port for sending email. Inject `MailService`; the adapter is chosen by MAIL_DRIVER.
 * An abstract class (not an interface) so Nest can use it as an injection token.
 */
export abstract class MailService {
  abstract send(message: MailMessage): Promise<void>;
}

/** Development: prints the email to the API log so you can click links locally. Never used in production. */
export class ConsoleMailService extends MailService {
  private readonly logger = new Logger('Mail');

  async send(message: MailMessage): Promise<void> {
    this.logger.log(
      `\n--- email to ${message.to} ---\nSubject: ${message.subject}\n\n${message.text}\n---`,
    );
  }
}

/** Tests: keeps emails in memory so tests can read links out of them. */
export class MemoryMailService extends MailService {
  readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }

  lastTo(email: string): MailMessage | undefined {
    return [...this.sent].reverse().find((m) => m.to === email);
  }
}

export class ResendMailService extends MailService {
  private readonly client: Resend;

  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    super();
    this.client = new Resend(apiKey);
  }

  async send(message: MailMessage): Promise<void> {
    const { error } = await this.client.emails.send({ from: this.from, ...message });
    // The error message from Resend doesn't contain the recipient, so it's safe to surface.
    if (error) throw new Error(`Email delivery failed: ${error.message}`);
  }
}
