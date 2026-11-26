import { z } from 'zod';

export const emailSchema = z.email().trim().toLowerCase().max(254);

/** Length beats complexity rules; argon2 handles the rest. */
export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(128);

/** Loose on purpose: Nepali landlines and mobiles, with optional +977. Normalised server-side. */
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{6,19}$/, 'Enter a valid phone number');

/** Nepal PAN/VAT numbers are 9 digits. */
export const panSchema = z
  .string()
  .trim()
  .regex(/^\d{9}$/, 'PAN/VAT number must be 9 digits');

/** Short branch code used in receipt numbers, e.g. KTM, PKR. */
export const branchCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2,6}$/, 'Use 2 to 6 letters, e.g. KTM');
