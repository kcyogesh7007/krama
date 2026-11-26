import { Global, Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { MemoryStorageService, S3StorageService, StorageService } from './storage.service';

@Global()
@Module({
  providers: [
    {
      provide: StorageService,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): StorageService => {
        if (config.get('STORAGE_DRIVER', { infer: true }) === 'memory') {
          return new MemoryStorageService();
        }
        return new S3StorageService({
          endpoint: config.get('S3_ENDPOINT', { infer: true }),
          region: config.get('S3_REGION', { infer: true }),
          bucket: config.get('S3_BUCKET', { infer: true }),
          accessKeyId: config.get('S3_ACCESS_KEY_ID', { infer: true }) ?? '',
          secretAccessKey: config.get('S3_SECRET_ACCESS_KEY', { infer: true }) ?? '',
          forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
          createBucket: config.get('S3_CREATE_BUCKET', { infer: true }),
        });
      },
    },
  ],
  exports: [StorageService],
})
export class StorageModule implements OnModuleInit {
  constructor(private readonly storage: StorageService) {}

  onModuleInit() {
    return this.storage.init();
  }
}
