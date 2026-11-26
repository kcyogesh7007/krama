import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthResponse, SignupInput } from '@krama/shared';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { MailService, type MemoryMailService } from '../../src/infra/mail/mail.service';
import { PrismaService } from '../../src/infra/prisma/prisma.service';
import { type MemoryStorageService, StorageService } from '../../src/infra/storage/storage.service';

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  mail: MemoryMailService;
  storage: MemoryStorageService;
  prisma: PrismaService;
  close: () => Promise<void>;
}

/** Boots the real AppModule with the same setup as production (configureApp), against the test DB.
 *  Environment variables are set in env-setup.ts, before this file is imported. */
export async function createTestApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();

  return {
    app,
    http: request(app.getHttpServer()),
    mail: app.get(MailService) as MemoryMailService,
    storage: app.get(StorageService) as MemoryStorageService,
    prisma: app.get(PrismaService),
    close: () => app.close(),
  };
}

let counter = 0;
/** Unique per call so tests never collide on global unique emails. */
export function uniq(prefix: string) {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter}`;
}

export function signupPayload(name = 'Himal Education'): SignupInput {
  const id = uniq('');
  return {
    organization: {
      name,
      legalName: `${name} Pvt. Ltd.`,
      companyRegistrationNumber: `${id}/080`,
      panVatNumber: '601234567',
      address: 'Putalisadak, Kathmandu',
      phone: '+977 1 4412345',
      email: `info-${id}@example.test`,
    },
    branch: { name: 'Putalisadak', code: 'KTM', address: 'Putalisadak, Kathmandu' },
    owner: {
      name: 'Sita Sharma',
      email: `owner-${id}@example.test`,
      password: 'correct horse battery',
    },
  };
}

export interface SignedUpOrg {
  token: string;
  cookie: string;
  body: AuthResponse;
  email: string;
  password: string;
  branchId: string;
}

export async function signupOrg(t: TestApp, name?: string): Promise<SignedUpOrg> {
  const payload = signupPayload(name);
  const res = await t.http.post('/api/v1/auth/signup').send(payload).expect(201);
  const branches = await t.http
    .get('/api/v1/branches')
    .set('Authorization', `Bearer ${res.body.accessToken}`)
    .expect(200);
  return {
    token: res.body.accessToken,
    cookie: refreshCookie(res),
    body: res.body,
    email: payload.owner.email,
    password: payload.owner.password,
    branchId: branches.body[0].id,
  };
}

/** The `krama_rt=...` pair from a response, ready to send back as a Cookie header. */
export function refreshCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('krama_rt='));
  if (!cookie) throw new Error('No refresh cookie in response');
  return cookie.split(';')[0]!;
}

/** Pulls the ?token=... out of the last email sent to `to`. */
export function tokenFromMail(t: TestApp, to: string): string {
  const message = t.mail.lastTo(to);
  const match = message?.text.match(/token=([A-Za-z0-9_\-%]+)/);
  if (!match) throw new Error(`No token email for ${to}`);
  return decodeURIComponent(match[1]!);
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Invites a staff member with `role` and accepts the invitation. */
export async function inviteStaff(
  t: TestApp,
  org: SignedUpOrg,
  role: 'BRANCH_MANAGER' | 'COUNSELLOR' | 'DOC_OFFICER' | 'ACCOUNTANT',
  branchId: string | undefined = role === 'ACCOUNTANT' ? undefined : org.branchId,
): Promise<{ token: string; userId: string }> {
  const email = `${uniq(role.toLowerCase())}@example.test`;
  await t.http
    .post('/api/v1/invites')
    .set(auth(org.token))
    .send({ email, role, branchId })
    .expect(201);
  const res = await t.http
    .post('/api/v1/auth/accept-invite')
    .send({ token: tokenFromMail(t, email), name: `Test ${role}`, password: 'staff password 123' })
    .expect(201);
  return { token: res.body.accessToken, userId: res.body.user.id };
}
