import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ApiErrorBody } from '@krama/shared';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client';
import { requestContext } from '../../infra/context/request-context';

const STATUS_CODES: Partial<Record<number, string>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'TOO_MANY_REQUESTS',
};

/**
 * One error shape for every failure (see ApiErrorBody in @krama/shared).
 * Unknown errors become a generic 500: the details go to the log, never to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const { statusCode, code, message, details, meta } = this.describe(exception);

    if (statusCode >= 500) {
      // Stack traces only; request bodies are never logged (they can contain student PII).
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    const body: ApiErrorBody = {
      statusCode,
      code,
      message,
      ...(details?.length ? { details } : {}),
      ...(meta ? { meta } : {}),
      requestId: requestContext.get()?.requestId,
      timestamp: new Date().toISOString(),
      path: req.originalUrl.split('?')[0] ?? req.originalUrl,
    };
    res.status(statusCode).json(body);
  }

  private describe(exception: unknown): Omit<ApiErrorBody, 'timestamp' | 'path' | 'requestId'> {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const response = exception.getResponse();
      const r = (typeof response === 'object' && response !== null ? response : {}) as Record<
        string,
        unknown
      >;
      const rawMessage = r.message ?? exception.message;
      return {
        statusCode,
        code: typeof r.code === 'string' ? r.code : (STATUS_CODES[statusCode] ?? 'ERROR'),
        message: Array.isArray(rawMessage) ? rawMessage.join('; ') : String(rawMessage),
        details: r.details as ApiErrorBody['details'],
        meta: r.meta as ApiErrorBody['meta'],
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return {
          statusCode: HttpStatus.CONFLICT,
          code: 'ALREADY_EXISTS',
          message: 'A record with these details already exists',
        };
      }
      if (exception.code === 'P2025') {
        return {
          statusCode: HttpStatus.NOT_FOUND,
          code: 'NOT_FOUND',
          message: 'Resource not found',
        };
      }
      // A database rule said no (CHECK constraint or one of our guard triggers, SQLSTATE 23514).
      // The services check these rules first, so reaching this means a race or a bug, but the
      // client still gets a clear answer. The text comes from our own triggers: no user data.
      const cause = (
        exception.meta as {
          driverAdapterError?: { cause?: { originalCode?: string; message?: string } };
        }
      )?.driverAdapterError?.cause;
      if (cause?.originalCode === '23514') {
        return {
          statusCode: HttpStatus.CONFLICT,
          code: 'INTEGRITY_RULE',
          message: cause.message ?? 'This change is not allowed',
        };
      }
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
    };
  }
}
