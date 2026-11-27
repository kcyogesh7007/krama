import { createTestApp, signupOrg, type TestApp, uniq } from './helpers/app';

const API = '/api/v1';

/**
 * Per-IP limits on the endpoints attackers can reach without signing in. Every other e2e file
 * runs with limits off (env-setup.ts); this one switches them back on. Each limit has its own
 * fresh app, so counters don't leak between tests.
 */
describe('Rate limits (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
    process.env.RATE_LIMIT_ENABLED = 'true';
  });
  afterEach(async () => {
    process.env.RATE_LIMIT_ENABLED = 'false';
    await t.close();
  });

  /** Sends `n` requests one after another and returns their status codes. */
  const hit = async (n: number, send: () => Promise<{ status: number }>) => {
    const statuses: number[] = [];
    for (let i = 0; i < n; i++) statuses.push((await send()).status);
    return statuses;
  };

  it('limits password guessing on login to 10 a minute', async () => {
    const statuses = await hit(11, () =>
      t.http
        .post(`${API}/auth/login`)
        .send({ email: `${uniq('nobody')}@example.test`, password: 'wrong password 123' }),
    );
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('answers 429 in the standard error shape', async () => {
    let last: { status: number; body: Record<string, unknown> } | undefined;
    for (let i = 0; i < 11; i++) {
      last = await t.http
        .post(`${API}/auth/login`)
        .send({ email: 'x@example.test', password: 'wrong password 123' });
    }
    expect(last!.status).toBe(429);
    expect(last!.body).toMatchObject({ statusCode: 429, code: 'TOO_MANY_REQUESTS' });
  });

  it('limits forgot-password to 5 a minute (no email bombing)', async () => {
    const statuses = await hit(6, () =>
      t.http.post(`${API}/auth/forgot-password`).send({ email: 'someone@example.test' }),
    );
    expect(statuses.slice(0, 5).every((s) => s < 300)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it('limits the public enquiry form to 5 submissions a minute', async () => {
    const org = await signupOrg(t, 'Rate Limited Education');
    const slug = org.body.user.organization.slug;
    let n = 0;
    const statuses = await hit(6, () =>
      t.http.post(`${API}/public/forms/${slug}/enquiries`).send({
        fullName: 'Spam Bot',
        phone: `98${String(10_000_000 + ++n)}`,
      }),
    );
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });

  it('limits portal sign-in links to 5 a minute', async () => {
    const statuses = await hit(6, () =>
      t.http.post(`${API}/portal/magic-link`).send({ email: 'student@example.test' }),
    );
    expect(statuses.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(statuses[5]).toBe(429);
  });

  it('limits agreement acknowledgement attempts to 10 a minute', async () => {
    const statuses = await hit(11, () =>
      t.http
        .post(`${API}/public/agreements/acknowledge`)
        .send({ token: 'x'.repeat(43), fullName: 'Guess', accept: true }),
    );
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('does not limit signed-in staff at that level', async () => {
    const org = await signupOrg(t, 'Busy Education');
    const statuses = await hit(30, () =>
      t.http.get(`${API}/cases`).set('Authorization', `Bearer ${org.token}`),
    );
    expect(statuses.every((s) => s === 200)).toBe(true);
  });
});
