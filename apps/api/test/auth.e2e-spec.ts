import {
  auth,
  createTestApp,
  refreshCookie,
  signupOrg,
  signupPayload,
  type TestApp,
  tokenFromMail,
  uniq,
} from './helpers/app';

const API = '/api/v1';

describe('Auth (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  describe('signup', () => {
    it('creates the organisation, head office and owner, and signs the owner in', async () => {
      const org = await signupOrg(t);

      expect(org.body.user.role).toBe('OWNER');
      expect(org.body.user.branchId).toBeNull();
      expect(org.body.expiresIn).toBe(900);

      const me = await t.http.get(`${API}/auth/me`).set(auth(org.token)).expect(200);
      expect(me.body.email).toBe(org.email);
      expect(me.body.organization.slug).toMatch(/^himal-education/);
    });

    it('sets the refresh cookie as httpOnly, SameSite=Lax and limited to auth routes', async () => {
      const res = await t.http.post(`${API}/auth/signup`).send(signupPayload()).expect(201);
      const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
        c.startsWith('krama_rt='),
      )!;
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    });

    it('rejects an email that already has an account', async () => {
      const first = signupPayload();
      await t.http.post(`${API}/auth/signup`).send(first).expect(201);
      const second = signupPayload();
      second.owner.email = first.owner.email;

      const res = await t.http.post(`${API}/auth/signup`).send(second).expect(409);
      expect(res.body.code).toBe('EMAIL_TAKEN');
      expect(res.body.details[0].field).toBe('owner.email');
    });

    it('returns field-level validation errors', async () => {
      const bad = signupPayload();
      bad.organization.panVatNumber = '12';
      bad.owner.password = 'short';

      const res = await t.http.post(`${API}/auth/signup`).send(bad).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      const fields = res.body.details.map((d: { field: string }) => d.field);
      expect(fields).toEqual(
        expect.arrayContaining(['organization.panVatNumber', 'owner.password']),
      );
    });

    it('writes audit rows for what signup created, without the password hash', async () => {
      const org = await signupOrg(t);
      const logs = await t.prisma.unscoped.auditLog.findMany({
        where: { organizationId: org.body.user.organization.id },
      });
      const actions = logs.map((l) => l.action);
      expect(actions).toEqual(
        expect.arrayContaining(['organization.create', 'branch.create', 'user.create']),
      );

      const userCreate = logs.find((l) => l.action === 'user.create')!;
      expect((userCreate.after as Record<string, unknown>).passwordHash).toBe('[redacted]');
    });
  });

  describe('login', () => {
    it('signs in with the right password', async () => {
      const org = await signupOrg(t);
      const res = await t.http
        .post(`${API}/auth/login`)
        .send({ email: org.email, password: org.password })
        .expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(refreshCookie(res)).toMatch(/^krama_rt=/);
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const org = await signupOrg(t);
      const wrong = await t.http
        .post(`${API}/auth/login`)
        .send({ email: org.email, password: 'nope-nope-nope' });
      const unknown = await t.http
        .post(`${API}/auth/login`)
        .send({ email: `${uniq('ghost')}@example.test`, password: 'nope-nope-nope' });

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
      expect(unknown.body.message).toBe(wrong.body.message);
    });

    it('rejects requests without a valid access token', async () => {
      await t.http.get(`${API}/auth/me`).expect(401);
      await t.http.get(`${API}/auth/me`).set(auth('not.a.jwt')).expect(401);
    });
  });

  describe('refresh token rotation', () => {
    it('rotates the refresh token on every use', async () => {
      const org = await signupOrg(t);
      const res = await t.http.post(`${API}/auth/refresh`).set('Cookie', org.cookie).expect(200);
      const next = refreshCookie(res);

      expect(next).not.toBe(org.cookie);
      expect(res.body.user.email).toBe(org.email);
      await t.http.get(`${API}/auth/me`).set(auth(res.body.accessToken)).expect(200);
    });

    it('detects reuse of a rotated token and ends the whole session family', async () => {
      const org = await signupOrg(t);
      const rotated = await t.http
        .post(`${API}/auth/refresh`)
        .set('Cookie', org.cookie)
        .expect(200);
      const legit = refreshCookie(rotated);

      // An attacker replays the old cookie...
      const replay = await t.http.post(`${API}/auth/refresh`).set('Cookie', org.cookie).expect(401);
      expect(replay.body.code).toBe('SESSION_EXPIRED');

      // ...so the legitimate (newer) token is revoked too.
      await t.http.post(`${API}/auth/refresh`).set('Cookie', legit).expect(401);
    });

    it('fails without a cookie', async () => {
      await t.http.post(`${API}/auth/refresh`).expect(401);
    });
  });

  describe('logout', () => {
    it('revokes the refresh token, even with an expired access token', async () => {
      const org = await signupOrg(t);
      await t.http.post(`${API}/auth/logout`).set('Cookie', org.cookie).expect(204);
      await t.http.post(`${API}/auth/refresh`).set('Cookie', org.cookie).expect(401);
    });
  });

  describe('password reset', () => {
    it('resets the password with the emailed link and signs out other sessions', async () => {
      const org = await signupOrg(t);
      await t.http.post(`${API}/auth/forgot-password`).send({ email: org.email }).expect(204);
      const token = tokenFromMail(t, org.email);

      await t.http
        .post(`${API}/auth/reset-password`)
        .send({ token, password: 'a brand new password' })
        .expect(204);

      await t.http
        .post(`${API}/auth/login`)
        .send({ email: org.email, password: org.password })
        .expect(401);
      await t.http
        .post(`${API}/auth/login`)
        .send({ email: org.email, password: 'a brand new password' })
        .expect(200);
      await t.http.post(`${API}/auth/refresh`).set('Cookie', org.cookie).expect(401);
    });

    it('does not reveal whether an email is registered', async () => {
      const before = t.mail.sent.length;
      await t.http
        .post(`${API}/auth/forgot-password`)
        .send({ email: `${uniq('ghost')}@example.test` })
        .expect(204);
      expect(t.mail.sent.length).toBe(before);
    });

    it('only works once', async () => {
      const org = await signupOrg(t);
      await t.http.post(`${API}/auth/forgot-password`).send({ email: org.email }).expect(204);
      const token = tokenFromMail(t, org.email);
      await t.http
        .post(`${API}/auth/reset-password`)
        .send({ token, password: 'first new password' })
        .expect(204);
      const again = await t.http
        .post(`${API}/auth/reset-password`)
        .send({ token, password: 'second new password' })
        .expect(400);
      expect(again.body.code).toBe('INVALID_TOKEN');
    });
  });

  describe('invitations', () => {
    it('lets the owner invite a counsellor who then accepts and signs in', async () => {
      const org = await signupOrg(t);
      const email = `${uniq('counsellor')}@example.test`;

      await t.http
        .post(`${API}/invites`)
        .set(auth(org.token))
        .send({ email, role: 'COUNSELLOR', branchId: org.branchId })
        .expect(201);
      const token = tokenFromMail(t, email);

      const preview = await t.http.post(`${API}/auth/invites/preview`).send({ token }).expect(200);
      expect(preview.body).toMatchObject({ email, role: 'COUNSELLOR', branchName: 'Putalisadak' });

      const accepted = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({ token, name: 'Ram Thapa', password: 'counsellor password' })
        .expect(201);
      expect(accepted.body.user).toMatchObject({ role: 'COUNSELLOR', branchId: org.branchId });

      // The invite can't be used twice.
      await t.http
        .post(`${API}/auth/accept-invite`)
        .send({ token, name: 'Someone Else', password: 'another password' })
        .expect(400);
    });

    it('requires a branch for branch-level roles', async () => {
      const org = await signupOrg(t);
      const res = await t.http
        .post(`${API}/invites`)
        .set(auth(org.token))
        .send({ email: `${uniq('c')}@example.test`, role: 'COUNSELLOR' })
        .expect(400);
      expect(res.body.code).toBe('BRANCH_REQUIRED');
    });

    it('does not let a counsellor invite anyone', async () => {
      const org = await signupOrg(t);
      const email = `${uniq('counsellor')}@example.test`;
      await t.http
        .post(`${API}/invites`)
        .set(auth(org.token))
        .send({ email, role: 'COUNSELLOR', branchId: org.branchId })
        .expect(201);
      const accepted = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({
          token: tokenFromMail(t, email),
          name: 'Ram Thapa',
          password: 'counsellor password',
        })
        .expect(201);

      const res = await t.http
        .post(`${API}/invites`)
        .set(auth(accepted.body.accessToken))
        .send({ email: `${uniq('x')}@example.test`, role: 'COUNSELLOR', branchId: org.branchId })
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('disabled accounts', () => {
    it('cannot sign in or refresh', async () => {
      const org = await signupOrg(t);
      const email = `${uniq('acct')}@example.test`;
      await t.http
        .post(`${API}/invites`)
        .set(auth(org.token))
        .send({ email, role: 'ACCOUNTANT' })
        .expect(201);
      const accepted = await t.http
        .post(`${API}/auth/accept-invite`)
        .send({ token: tokenFromMail(t, email), name: 'Hari KC', password: 'accountant password' })
        .expect(201);

      await t.http
        .patch(`${API}/users/${accepted.body.user.id}`)
        .set(auth(org.token))
        .send({ status: 'DISABLED' })
        .expect(200);

      const login = await t.http
        .post(`${API}/auth/login`)
        .send({ email, password: 'accountant password' })
        .expect(403);
      expect(login.body.code).toBe('ACCOUNT_DISABLED');
      await t.http.post(`${API}/auth/refresh`).set('Cookie', refreshCookie(accepted)).expect(401);
    });

    it('stops the owner from disabling themselves', async () => {
      const org = await signupOrg(t);
      const res = await t.http
        .patch(`${API}/users/${org.body.user.id}`)
        .set(auth(org.token))
        .send({ status: 'DISABLED' })
        .expect(409);
      expect(res.body.code).toBe('CANNOT_CHANGE_SELF');
    });
  });
});
