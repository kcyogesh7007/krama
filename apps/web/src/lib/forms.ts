import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from './api';

/**
 * Puts the API's field errors (`details: [{ field, messages }]`) onto the matching form inputs.
 * Returns the message to show above the form when an error isn't tied to a field.
 */
export function applyServerErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
): string | null {
  if (!(error instanceof ApiError))
    return 'Could not reach Krama. Check your connection and try again.';
  const details = error.body.details ?? [];
  for (const d of details) {
    setError(d.field as Path<T>, { type: 'server', message: d.messages[0] });
  }
  return details.length ? null : error.message;
}

/**
 * Message for a failed mutation: a translated `errors.<CODE>` key if we have one, otherwise the
 * API's own (already human-readable) message.
 */
export function errorMessage(
  error: unknown,
  t: (key: string, opts: { defaultValue: string }) => string,
): string | null {
  if (!error) return null;
  if (error instanceof ApiError) return t(`errors.${error.code}`, { defaultValue: error.message });
  return t('common.errorBody', { defaultValue: 'Something went wrong. Please try again.' });
}

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}
