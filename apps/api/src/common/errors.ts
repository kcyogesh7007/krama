import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Throw this from services when the client needs a stable, machine-readable reason.
 * The global filter turns it into the ApiErrorBody shape from @krama/shared.
 *
 *   throw new AppException(HttpStatus.CONFLICT, 'EMAIL_TAKEN', 'A user with this email already exists');
 */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly details?: { field: string; messages: string[] }[],
    readonly meta?: Record<string, unknown>,
  ) {
    super({ code, message, details, meta }, status);
  }
}

export const notFound = (what = 'Resource') =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} not found`);

export const forbidden = (message = 'You do not have permission to do this') =>
  new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', message);
