import { createHash, randomBytes } from 'node:crypto';

/** 256-bit URL-safe random token for refresh tokens, invites, password resets, magic links. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Tokens are stored as SHA-256 hashes, so a database leak doesn't leak usable tokens.
 * SHA-256 (not argon2) is fine here: the tokens are 256-bit random, so brute force is hopeless,
 * and lookups need a deterministic hash.
 */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
