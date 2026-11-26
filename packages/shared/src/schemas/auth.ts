import { z } from 'zod';
import { ROLES } from '../roles.js';
import { branchCodeSchema, emailSchema, panSchema, passwordSchema, phoneSchema } from './common.js';

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const signupSchema = z.object({
  organization: z.object({
    name: z.string().trim().min(2).max(120),
    legalName: z.string().trim().min(2).max(200),
    companyRegistrationNumber: z.string().trim().min(1).max(50),
    panVatNumber: panSchema,
    address: z.string().trim().min(2).max(300),
    phone: phoneSchema,
    email: emailSchema,
  }),
  branch: z.object({
    name: z.string().trim().min(2).max(120),
    code: branchCodeSchema,
    address: z.string().trim().min(2).max(300),
  }),
  owner: z.object({
    name: z.string().trim().min(2).max(120),
    email: emailSchema,
    password: passwordSchema,
  }),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const acceptInviteSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(2).max(120),
  password: passwordSchema,
});
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;

export const createInviteSchema = z.object({
  email: emailSchema,
  role: z.enum(ROLES),
  branchId: z.uuid().optional(),
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export const createBranchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: branchCodeSchema,
  address: z.string().trim().min(2).max(300),
  phone: phoneSchema.optional(),
  email: emailSchema.optional(),
});
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
