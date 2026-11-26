import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { AppException } from '../errors';

/**
 * Validates every @Body/@Query/@Param that declares a `{ schema }` (zod schemas from @krama/shared).
 * Errors come back as `details: [{ field, messages }]`, which React Hook Form can map onto fields.
 */
export function createValidationPipe() {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) => {
      const byField = new Map<string, string[]>();
      for (const issue of issues) {
        const field =
          issue.path
            ?.map((p) => (typeof p === 'object' && p !== null && 'key' in p ? p.key : p))
            .join('.') || '_';
        byField.set(field, [...(byField.get(field) ?? []), issue.message]);
      }
      return new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Some fields are invalid',
        [...byField].map(([field, messages]) => ({ field, messages })),
      );
    },
  });
}
