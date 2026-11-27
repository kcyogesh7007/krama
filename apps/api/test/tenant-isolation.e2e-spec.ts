import { JwtService } from '@nestjs/jwt';
import { requestContext } from '../src/infra/context/request-context';
import { TenantIsolationError } from '../src/infra/prisma/tenant.extension';
import {
  auth,
  createTestApp,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
  tokenFromMail,
  uniq,
} from './helpers/app';
import { complianceIsolationTests } from './helpers/compliance-isolation';
import { reportsIsolationTests } from './helpers/reports-isolation';
import { createCase, createEnquiry } from './helpers/pipeline';

const API = '/api/v1';

/**
 * Proves that organisation A can never read or write organisation B's data,
 * through the HTTP API and through the data layer directly.
 */
describe('Tenant isolation (e2e)', () => {
  let t: TestApp;
  let a: SignedUpOrg;
  let b: SignedUpOrg;
  let bInviteId: string;

  beforeAll(async () => {
    t = await createTestApp();
    a = await signupOrg(t, 'Alpha Consultancy');
    b = await signupOrg(t, 'Bravo Consultancy');

    const invite = await t.http
      .post(`${API}/invites`)
      .set(auth(b.token))
      .send({ email: `${uniq('b-staff')}@example.test`, role: 'COUNSELLOR', branchId: b.branchId })
      .expect(201);
    bInviteId = invite.body.id;
  });
  afterAll(() => t.close());

  const bOrgId = () => b.body.user.organization.id;
  const bUserId = () => b.body.user.id;

  describe('reads', () => {
    it('only returns my own organisation', async () => {
      const res = await t.http.get(`${API}/organization`).set(auth(a.token)).expect(200);
      expect(res.body.id).toBe(a.body.user.organization.id);
    });

    it('only lists my own branches, users and invites', async () => {
      const branches = await t.http.get(`${API}/branches`).set(auth(a.token)).expect(200);
      const users = await t.http.get(`${API}/users`).set(auth(a.token)).expect(200);
      const invites = await t.http.get(`${API}/invites`).set(auth(a.token)).expect(200);

      const orgIds = new Set(
        branches.body.map((x: { organizationId: string }) => x.organizationId),
      );
      expect([...orgIds]).toEqual([a.body.user.organization.id]);
      expect(users.body.map((u: { id: string }) => u.id)).not.toContain(bUserId());
      expect(invites.body.map((i: { id: string }) => i.id)).not.toContain(bInviteId);
    });

    it("returns 404 for another organisation's records by id", async () => {
      await t.http.get(`${API}/branches/${b.branchId}`).set(auth(a.token)).expect(404);
      await t.http.get(`${API}/users/${bUserId()}`).set(auth(a.token)).expect(404);
    });
  });

  describe('writes', () => {
    it("cannot change another organisation's branch", async () => {
      await t.http
        .patch(`${API}/branches/${b.branchId}`)
        .set(auth(a.token))
        .send({ name: 'Hacked' })
        .expect(404);
      await t.http.post(`${API}/branches/${b.branchId}/archive`).set(auth(a.token)).expect(404);
    });

    it("cannot change another organisation's user", async () => {
      await t.http
        .patch(`${API}/users/${bUserId()}`)
        .set(auth(a.token))
        .send({ name: 'Hacked' })
        .expect(404);
    });

    it("cannot revoke another organisation's invite", async () => {
      await t.http.delete(`${API}/invites/${bInviteId}`).set(auth(a.token)).expect(404);
    });

    it("cannot invite staff into another organisation's branch", async () => {
      const res = await t.http
        .post(`${API}/invites`)
        .set(auth(a.token))
        .send({ email: `${uniq('x')}@example.test`, role: 'COUNSELLOR', branchId: b.branchId })
        .expect(400);
      expect(res.body.code).toBe('BRANCH_NOT_FOUND');
    });

    it("left organisation B's data untouched", async () => {
      const db = t.prisma.unscoped;
      const branch = await db.branch.findUniqueOrThrow({ where: { id: b.branchId } });
      const user = await db.user.findUniqueOrThrow({ where: { id: bUserId() } });
      const invite = await db.invite.findUniqueOrThrow({ where: { id: bInviteId } });
      expect(branch).toMatchObject({ name: 'Putalisadak', archivedAt: null });
      expect(user.name).toBe('Sita Sharma');
      expect(invite.revokedAt).toBeNull();
    });
  });

  describe('tokens', () => {
    it('rejects a token for organisation B signed with the wrong secret', async () => {
      const forged = new JwtService({ secret: 'attacker-secret-attacker-secret-attacker' }).sign(
        { sub: bUserId(), org: bOrgId(), role: 'OWNER', branch: null },
        { audience: 'krama:staff', issuer: 'krama' },
      );
      await t.http.get(`${API}/branches`).set(auth(forged)).expect(401);
    });
  });

  describe('data layer', () => {
    it("scoped queries never see another organisation's rows", async () => {
      const users = await requestContext.run(
        { actorType: 'SYSTEM', organizationId: a.body.user.organization.id },
        () => t.prisma.db.user.findMany(),
      );
      expect(users.length).toBeGreaterThan(0);
      expect(users.every((u) => u.organizationId === a.body.user.organization.id)).toBe(true);

      const leaked = await requestContext.run(
        { actorType: 'SYSTEM', organizationId: a.body.user.organization.id },
        () => t.prisma.db.branch.findUnique({ where: { id: b.branchId } }),
      );
      expect(leaked).toBeNull();
    });

    it('fails closed when there is no tenant context', async () => {
      await expect(t.prisma.db.branch.findMany()).rejects.toBeInstanceOf(TenantIsolationError);
    });

    it('refuses to write into another organisation even if code passes its id', async () => {
      await expect(
        requestContext.run(
          { actorType: 'SYSTEM', organizationId: a.body.user.organization.id },
          () =>
            t.prisma.db.branch.create({
              data: { organizationId: bOrgId(), name: 'Sneaky', code: 'SNK', address: 'Somewhere' },
            }),
        ),
      ).rejects.toBeInstanceOf(TenantIsolationError);
    });
  });

  describe('pipeline data (students, enquiries, cases)', () => {
    let bCase: { caseId: string; studentId: string };
    let bEnquiryId: string;

    beforeAll(async () => {
      bCase = await createCase(t, b);
      bEnquiryId = (await createEnquiry(t, b)).id;
      await createCase(t, a);
    });

    it("never lists another organisation's students, enquiries or cases", async () => {
      const [students, enquiries, cases] = await Promise.all([
        t.http.get(`${API}/students?pageSize=100`).set(auth(a.token)).expect(200),
        t.http.get(`${API}/enquiries?pageSize=100`).set(auth(a.token)).expect(200),
        t.http.get(`${API}/cases?pageSize=100`).set(auth(a.token)).expect(200),
      ]);
      expect(students.body.items.map((s: { id: string }) => s.id)).not.toContain(bCase.studentId);
      expect(enquiries.body.items.map((e: { id: string }) => e.id)).not.toContain(bEnquiryId);
      expect(cases.body.items.map((c: { id: string }) => c.id)).not.toContain(bCase.caseId);
    });

    it("returns 404 for another organisation's records", async () => {
      await t.http.get(`${API}/students/${bCase.studentId}`).set(auth(a.token)).expect(404);
      await t.http.get(`${API}/enquiries/${bEnquiryId}`).set(auth(a.token)).expect(404);
      await t.http.get(`${API}/cases/${bCase.caseId}`).set(auth(a.token)).expect(404);
    });

    it("cannot change, convert or move another organisation's records", async () => {
      await t.http
        .patch(`${API}/students/${bCase.studentId}`)
        .set(auth(a.token))
        .send({ firstName: 'X' })
        .expect(404);
      await t.http
        .patch(`${API}/enquiries/${bEnquiryId}`)
        .set(auth(a.token))
        .send({ fullName: 'X' })
        .expect(404);
      await t.http
        .post(`${API}/enquiries/${bEnquiryId}/convert`)
        .set(auth(a.token))
        .send({ case: { destinationCountry: 'AU', intakeYear: 2027, intakeMonth: 2 } })
        .expect(404);
      await t.http
        .patch(`${API}/cases/${bCase.caseId}`)
        .set(auth(a.token))
        .send({ intakeYear: 2030 })
        .expect(404);
      await t.http
        .post(`${API}/cases/${bCase.caseId}/transition`)
        .set(auth(a.token))
        .send({ to: 'AGREEMENT' })
        .expect(404);
    });

    it("cannot open a case for another organisation's student", async () => {
      await t.http
        .post(`${API}/cases`)
        .set(auth(a.token))
        .send({
          studentId: bCase.studentId,
          destinationCountry: 'AU',
          intakeYear: 2027,
          intakeMonth: 2,
        })
        .expect(404);
    });

    it("cannot link an enquiry to another organisation's student", async () => {
      const enquiry = await createEnquiry(t, a);
      await t.http
        .post(`${API}/enquiries/${enquiry.id}/convert`)
        .set(auth(a.token))
        .send({
          existingStudentId: bCase.studentId,
          case: { destinationCountry: 'AU', intakeYear: 2027, intakeMonth: 2 },
        })
        .expect(404);
    });

    it("cannot assign work to another organisation's staff", async () => {
      const enquiry = await createEnquiry(t, a);
      const res = await t.http
        .post(`${API}/enquiries/${enquiry.id}/assign`)
        .set(auth(a.token))
        .send({ userId: bUserId() })
        .expect(400);
      expect(res.body.code).toBe('INVALID_ASSIGNEE');
    });

    it("left organisation B's case untouched", async () => {
      const kase = await t.prisma.unscoped.case.findUniqueOrThrow({ where: { id: bCase.caseId } });
      expect(kase).toMatchObject({ stage: 'COUNSELLING', intakeYear: 2027 });
    });
  });

  complianceIsolationTests(() => ({ t, a, b }));
  reportsIsolationTests(() => ({ t, a, b }));

  describe('branch scoping', () => {
    it("shows a counsellor only their own branch's staff", async () => {
      // A second branch in org A, with its own counsellor.
      const pokhara = await t.http
        .post(`${API}/branches`)
        .set(auth(a.token))
        .send({ name: 'Pokhara', code: 'PKR', address: 'Lakeside, Pokhara' })
        .expect(201);

      const join = async (branchId: string) => {
        const email = `${uniq('staff')}@example.test`;
        await t.http
          .post(`${API}/invites`)
          .set(auth(a.token))
          .send({ email, role: 'COUNSELLOR', branchId })
          .expect(201);
        const res = await t.http
          .post(`${API}/auth/accept-invite`)
          .send({
            token: tokenFromMail(t, email),
            name: 'Staff Member',
            password: 'staff password 123',
          })
          .expect(201);
        return res.body;
      };
      const ktmCounsellor = await join(a.branchId);
      const pkrCounsellor = await join(pokhara.body.id);

      const res = await t.http.get(`${API}/users`).set(auth(ktmCounsellor.accessToken)).expect(200);
      const ids = res.body.map((u: { id: string }) => u.id);
      expect(ids).toContain(ktmCounsellor.user.id);
      expect(ids).not.toContain(pkrCounsellor.user.id);
      // The owner has no branch, so is not listed to branch staff either.
      expect(ids).not.toContain(a.body.user.id);
    });
  });
});
