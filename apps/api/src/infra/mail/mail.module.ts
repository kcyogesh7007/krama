import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import {
  ConsoleMailService,
  FileMailService,
  MailService,
  MemoryMailService,
  ResendMailService,
} from './mail.service';
import { MailTemplates } from './templates';

@Global()
@Module({
  providers: [
    {
      provide: MailService,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): MailService => {
        switch (config.get('MAIL_DRIVER', { infer: true })) {
          case 'resend':
            return new ResendMailService(
              config.get('RESEND_API_KEY', { infer: true }) ?? '',
              config.get('MAIL_FROM', { infer: true }),
            );
          case 'memory':
            return new MemoryMailService();
          case 'file':
            return new FileMailService(config.get('MAIL_DIR', { infer: true }) ?? 'mail');
          default:
            return new ConsoleMailService();
        }
      },
    },
    MailTemplates,
  ],
  exports: [MailService, MailTemplates],
})
export class MailModule {}
