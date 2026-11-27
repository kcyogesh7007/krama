import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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

/**
 * Browser tests: each email becomes a JSON file in a folder, so Playwright can follow the links in
 * it. Never used in production (env validation requires resend there).
 */
export class FileMailService extends MailService {
  private counter = 0;

  constructor(private readonly dir: string) {
    super();
  }

  async send(message: MailMessage): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const safeTo = message.to.replace(/[^a-z0-9@._-]/gi, '_');
    const name = `${Date.now()}-${String(++this.counter).padStart(4, '0')}-${safeTo}.json`;
    await writeFile(join(this.dir, name), JSON.stringify(message, null, 2));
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
