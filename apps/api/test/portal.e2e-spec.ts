import type request from 'supertest';
import { MemoryStorageService } from '../src/infra/storage/storage.service';
import {
  auth,
  createTestApp,
  inviteStaff,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
  tokenFromMail,
} from './helpers/app';
import { createCase, draftAgreement, sendAgreement } from './helpers/pipeline';

const API = '/api/v1';

function portalCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = raw?.find((c) => c.startsWith('krama_portal='));
  if (!cookie) throw new Error('No portal cookie');
  return cookie.split(';')[0]!;
}

describe('Student portal (e2e)', () => {
  let t: TestApp;
  let org: SignedUpOrg;
  let caseId: string;
  let studentId: string;
  let email: string;

  /** Forget earlier links, so the 5-per-hour limit doesn't kick in between tests. */
  const resetLinks = (address: string) =>
    t.prisma.unscoped.portalToken.deleteMany({ where: { student: { email: address } } });

  /** Magic link -> session cookie. */
  const signIn = async (address: string) => {
    await resetLinks(address);
    await t.http.post(`${API}/portal/magic-link`).send({ email: address }).expect(202);
    const res = await t.http
      .post(`${API}/portal/session`)
      .send({ token: tokenFromMail(t, address) })
      .expect(200);
    return portalCookie(res);
  };

  beforeAll(async () => {
    t = await createTestApp();
    org = await signupOrg(t, 'Portal Education');
    ({ caseId, studentId } = await createCase(t, org));
    const student = await t.http
      .get(`${API}/students/${studentId}`)
      .set(auth(org.token))
      .expect(200);
    email = student.body.email;
  });
  afterAll(() => t.close());

  describe('signing in', () => {
    it('never reveals whether an email is registered', async () => {
      const before = t.mail.sent.length;
      await t.http
        .post(`${API}/portal/magic-link`)
        .send({ email: 'nobody@example.test' })
        .expect(202);
      expect(t.mail.sent.length).toBe(before);
    });

    it('uses a single-use link and sets a strict, httpOnly cookie on the portal path', async () => {
      await t.http.post(`${API}/portal/magic-link`).send({ email }).expect(202);
      const token = tokenFromMail(t, email);
      const res = await t.http.post(`${API}/portal/session`).send({ token }).expect(200);
      const raw = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
        c.startsWith('krama_portal='),
      )!;
      expect(raw).toMatch(/HttpOnly/i);
      expect(raw).toMatch(/SameSite=Strict/i);
      expect(raw).toMatch(/Path=\/api\/v1\/portal/);

      const again = await t.http.post(`${API}/portal/session`).send({ token }).expect(400);
      expect(again.body.code).toBe('LINK_INVALID');
    });

    it('rejects expired links', async () => {
      await resetLinks(email);
      await t.http.post(`${API}/portal/magic-link`).send({ email }).expect(202);
      const token = tokenFromMail(t, email);
      await t.prisma.unscoped.portalToken.updateMany({
        where: { studentId, usedAt: null },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const res = await t.http.post(`${API}/portal/session`).send({ token }).expect(410);
      expect(res.body.code).toBe('LINK_EXPIRED');
    });

    it('stops sending after 5 links an hour (no email bombing)', async () => {
      await resetLinks(email);
      const before = t.mail.sent.length;
      for (let i = 0; i < 7; i++) {
        await t.http.post(`${API}/portal/magic-link`).send({ email }).expect(202);
      }
      expect(t.mail.sent.length - before).toBe(5);
      const staff = await t.http
        .post(`${API}/students/${studentId}/portal-invite`)
        .set(auth(org.token))
        .expect(429);
      expect(staff.body.code).toBe('TOO_MANY_LINKS');
    });

    it('lets staff send the first link from the student page', async () => {
      await resetLinks(email);
      const before = t.mail.sent.length;
      await t.http
        .post(`${API}/students/${studentId}/portal-invite`)
        .set(auth(org.token))
        .expect(200);
      expect(t.mail.sent.length).toBe(before + 1);
      expect(t.mail.lastTo(email)?.text).toContain('/portal/auth?token=');
    });

    it('signs out, and the cookie stops working', async () => {
      const cookie = await signIn(email);
      await t.http.get(`${API}/portal/me`).set('Cookie', cookie).expect(200);
      await t.http.post(`${API}/portal/logout`).set('Cookie', cookie).expect(200);
      const res = await t.http.get(`${API}/portal/me`).set('Cookie', cookie).expect(401);
      expect(res.body.code).toBe('PORTAL_SIGNED_OUT');
    });

    it('keeps staff and student credentials apart', async () => {
      // A staff token is not a portal session...
      await t.http.get(`${API}/portal/me`).set(auth(org.token)).expect(401);
      // ...and a portal cookie is not a staff session.
      const cookie = await signIn(email);
      await t.http.get(`${API}/cases`).set('Cookie', cookie).expect(401);
    });
  });

  describe('what the student sees', () => {
    let cookie: string;
    beforeAll(async () => {
      cookie = await signIn(email);
    });

    it('shows only their own cases, without internal details', async () => {
      const other = await createCase(t, org); // another student, same consultancy
      const me = await t.http.get(`${API}/portal/me`).set('Cookie', cookie).expect(200);
      expect(me.body.cases.map((c: { id: string }) => c.id)).toEqual([caseId]);
      expect(me.body.organization.name).toBe('Portal Education');

      await t.http.get(`${API}/portal/cases/${other.caseId}`).set('Cookie', cookie).expect(404);

      const view = await t.http
        .get(`${API}/portal/cases/${caseId}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(view.body).toMatchObject({ stage: 'COUNSELLING', destination: 'Australia' });
      expect(JSON.stringify(view.body)).not.toMatch(/notes|passportNumber|email/);
    });

    it('acknowledges the agreement from the portal, and staff hear about it', async () => {
      // The case has no counsellor, so the branch manager is told.
      const manager = await inviteStaff(t, org, 'BRANCH_MANAGER');
      const draft = await draftAgreement(t, org, caseId);
      await sendAgreement(t, org, draft.id);

      const view = await t.http
        .get(`${API}/portal/cases/${caseId}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(view.body.agreement).toMatchObject({ id: draft.id, status: 'SENT' });

      const full = await t.http
        .get(`${API}/portal/agreements/${draft.id}`)
        .set('Cookie', cookie)
        .expect(200);
      expect(full.body.feeItems).toHaveLength(2);

      await t.http
        .post(`${API}/portal/agreements/${draft.id}/acknowledge`)
        .set('Cookie', cookie)
        .send({ fullName: 'Aarati Kumari Gurung', accept: true })
        .expect(200);
      const ack = await t.http
        .get(`${API}/agreements/${draft.id}`)
        .set(auth(org.token))
        .expect(200);
      expect(ack.body).toMatchObject({ status: 'ACKNOWLEDGED', acknowledgementMethod: 'PORTAL' });

      const audit = await t.prisma.unscoped.auditLog.findFirst({
        where: { entityId: draft.id, actorType: 'STUDENT', actorStudentId: studentId },
      });
      expect(audit).toBeTruthy();

      const bell = await t.http.get(`${API}/notifications`).set(auth(manager.token)).expect(200);
      expect(bell.body.items).toContainEqual(
        expect.objectContaining({ type: 'AGREEMENT_ACKNOWLEDGED', entityId: caseId }),
      );
    });

    it('uploads only the documents the consultancy asked for', async () => {
      const asked = await t.http
        .post(`${API}/cases/${caseId}/requirements`)
        .set(auth(org.token))
        .send({ documentType: 'PASSPORT', label: 'Passport', requiresExpiry: true })
        .expect(201);
      const internal = await t.http
        .post(`${API}/cases/${caseId}/requirements`)
        .set(auth(org.token))
        .send({ documentType: 'COE', label: 'CoE', requestFromStudent: false })
        .expect(201);

      const file = { fileName: 'passport.pdf', contentType: 'application/pdf', sizeBytes: 2048 };
      await t.http
        .post(`${API}/portal/cases/${caseId}/documents/upload-url`)
        .set('Cookie', cookie)
        .send({ ...file, requirementId: internal.body.id })
        .expect(404);

      const up = await t.http
        .post(`${API}/portal/cases/${caseId}/documents/upload-url`)
        .set('Cookie', cookie)
        .send({ ...file, requirementId: asked.body.id })
        .expect(201);
      t.storage.simulateUpload(
        MemoryStorageService.keyFromUrl(up.body.upload.url),
        2048,
        'application/pdf',
      );
      const confirmed = await t.http
        .post(`${API}/portal/documents/${up.body.document.id}/confirm`)
        .set('Cookie', cookie)
        .send({ expiresOn: '2032-01-01' })
        .expect(200);
      expect(confirmed.body).toMatchObject({ status: 'UPLOADED', uploadedByStudentId: studentId });

      const view = await t.http
        .get(`${API}/portal/cases/${caseId}`)
        .set('Cookie', cookie)
        .expect(200);
      const types = view.body.documents.map((d: { documentType: string }) => d.documentType);
      expect(types).toContain('PASSPORT');
      expect(types).not.toContain('COE');
    });
  });

  describe('isolation', () => {
    it("never shows another consultancy's data, even for the same email", async () => {
      // The same person enquires at a second consultancy with the same email.
      const other = await signupOrg(t, 'Other Consultancy');
      const enquiry = await t.http
        .post(`${API}/enquiries`)
        .set(auth(other.token))
        .send({ fullName: 'Aarati Gurung', phone: '9801234567', email, source: 'WALK_IN' })
        .expect(201);
      const conv = await t.http
        .post(`${API}/enquiries/${enquiry.body.id}/convert`)
        .set(auth(other.token))
        .send({ case: { destinationCountry: 'JP', intakeYear: 2027, intakeMonth: 4 } })
        .expect(201);

      // One request sends one link per consultancy; each session sees only its own.
      await resetLinks(email);
      const before = t.mail.sent.length;
      await t.http.post(`${API}/portal/magic-link`).send({ email }).expect(202);
      const links = t.mail.sent.slice(before).filter((m) => m.to === email);
      expect(links).toHaveLength(2);

      const tokens = links.map((m) =>
        decodeURIComponent(/token=([A-Za-z0-9_\-%]+)/.exec(m.text)![1]!),
      );
      const sessions = await Promise.all(
        tokens.map(async (token) =>
          portalCookie(await t.http.post(`${API}/portal/session`).send({ token }).expect(200)),
        ),
      );
      const views = await Promise.all(
        sessions.map((c) => t.http.get(`${API}/portal/me`).set('Cookie', c).expect(200)),
      );
      const caseSets = views.map((v) => v.body.cases.map((c: { id: string }) => c.id));
      expect(caseSets).toContainEqual([caseId]);
      expect(caseSets).toContainEqual([conv.body.caseId]);

      const firstOrgSession = sessions[caseSets.findIndex((s) => s.includes(caseId))]!;
      await t.http
        .get(`${API}/portal/cases/${conv.body.caseId}`)
        .set('Cookie', firstOrgSession)
        .expect(404);
    });
  });
});
