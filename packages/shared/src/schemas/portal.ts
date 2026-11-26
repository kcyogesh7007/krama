import { z } from 'zod';
import { emailSchema } from './common.js';
import { requestUploadSchema } from './compliance.js';

export const portalLinkSchema = z.object({ email: emailSchema });
export type PortalLinkInput = z.input<typeof portalLinkSchema>;

export const portalSessionSchema = z.object({ token: z.string().min(20).max(200) });

/** Students always upload against a checklist line their consultancy asked them for. */
export const portalUploadSchema = requestUploadSchema
  .omit({ documentType: true, requirementId: true })
  .extend({ requirementId: z.uuid() });
export type PortalUploadInput = z.input<typeof portalUploadSchema>;
