import { HttpStatus } from '@nestjs/common';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException } from '../../common/errors';

/**
 * Counsellors see every case in their branch, but only change the ones assigned to them.
 * Managers and owners can change any case they can see (branch scoping handles visibility).
 */
export function assertCanEditCase(actor: AuthPrincipal, c: { counsellorId: string | null }): void {
  if (actor.role === 'COUNSELLOR' && c.counsellorId !== actor.userId) {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      'NOT_YOUR_CASE',
      'Only the assigned counsellor or a manager can change this case',
    );
  }
}
