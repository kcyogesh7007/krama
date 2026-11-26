import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { createValidationPipe } from './common/pipes/validation';
import type { Env } from './config/env';
import { requestContextMiddleware } from './infra/context/request-context.middleware';

export const API_PREFIX = 'api/v1';

/**
 * Everything that must be identical in production and in e2e tests.
 * main.ts calls this, and so does test/helpers/app.ts.
 */
export function configureApp(app: INestApplication) {
  const express = app as NestExpressApplication;
  const config = app.get(ConfigService<Env, true>);

  express.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  // Must be first: opens the per-request context that tenant scoping relies on.
  express.use(requestContextMiddleware);
  express.useLogger(app.get(Logger));
  express.use(helmet());
  express.use(cookieParser());
  express.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    credentials: true,
  });
  express.setGlobalPrefix(API_PREFIX);
  express.useGlobalPipes(createValidationPipe());
  express.enableShutdownHooks();

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Krama API')
      .setDescription(
        'Student operations for study-abroad consultancies. ' +
          'Authenticate with POST /auth/login, then send `Authorization: Bearer <accessToken>`.',
      )
      .setVersion('1')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document);
  return document;
}
