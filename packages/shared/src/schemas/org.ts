import { z } from 'zod';
import { ROLES } from '../roles.js';
import { branchCodeSchema, emailSchema, panSchema, phoneSchema } from './common.js';

/** ISO date (YYYY-MM-DD), for date-only fields like permit expiry. */
const isoDate = z.iso.date();

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    legalName: z.string().trim().min(2).max(200),
    companyRegistrationNumber: z.string().trim().min(1).max(50),
    panVatNumber: panSchema,
    isVatRegistered: z.boolean(),
    ministryRegistrationNumber: z.string().trim().max(50).nullable(),
    ministryRegisteredOn: isoDate.nullable(),
    ministryPermitExpiresOn: isoDate.nullable(),
    address: z.string().trim().min(2).max(300),
    phone: phoneSchema,
    email: emailSchema,
    website: z.url().max(200).nullable(),
    staleCaseDays: z.int().min(1).max(365),
    publicEnquiryFormEnabled: z.boolean(),
  })
  .partial();
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const updateBranchSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    code: branchCodeSchema,
    address: z.string().trim().min(2).max(300),
    phone: phoneSchema.nullable(),
    email: emailSchema.nullable(),
  })
  .partial();
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    role: z.enum(ROLES),
    branchId: z.uuid().nullable(),
    status: z.enum(['ACTIVE', 'DISABLED']),
  })
  .partial();
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const invitePreviewSchema = z.object({ token: z.string().min(20).max(200) });
export type InvitePreviewInput = z.infer<typeof invitePreviewSchema>;

export const idParamSchema = z.uuid();
