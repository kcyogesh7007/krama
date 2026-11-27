import { randomUUID } from 'node:crypto';
import { bsFiscalYear } from '@krama/bs-date';
import ExcelJS from 'exceljs';
import type request from 'supertest';
import {
  auth,
  createTestApp,
  inviteStaff,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
} from './helpers/app';
import { acknowledgeAgreement, createCase, createEnquiry } from './helpers/pipeline';

const API = '/api/v1';
const FY = bsFiscalYear(new Date()).label; // the current fiscal year, e.g. 2083/84

/** supertest: collect a binary body as a Buffer. */
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('Reports, exports, complaints and audit (e2e)', () => {
  let t: TestApp;
  let org: SignedUpOrg;
  let caseNumber: string;

  beforeAll(async () => {
    t = await createTestApp();
    org = await signupOrg(t, 'Reporting Education');
    await createEnquiry(t, org); // an unconverted enquiry
    const kase = await createCase(t, org);
    caseNumber = kase.caseNumber;
    await acknowledgeAgreement(t, org, kase.caseId);
    await t.http
      .post(`${API}/cases/${kase.caseId}/payments`)
      .set(auth(org.token))
      .set('Idempotency-Key', randomUUID())
      .send({
        amountPaisa: 2_500_050,
        method: 'KHALTI',
        referenceNumber: `KH-${randomUUID().slice(0, 8)}`,
        receivedAt: new Date(Date.now() - 3_600_000).toISOString(),
      })
      .expect(201);
  });
  afterAll(() => t.close());

  describe('complaints register', () => {
    let id: string;

    it('records a complaint with a fiscal-year reference, linked to a case', async () => {
      const res = await t.http
        .post(`${API}/complaints`)
        .set(auth(org.token))
        .send({
          complainantName: 'Hari Gurung (father)',
          complainantContact: '9851000000',
          channel: 'WALK_IN',
          receivedAt: new Date().toISOString(),
          category: 'FEES_REFUND',
          description: 'Refund for the visa fee has not arrived after 30 days.',
          caseNumber,
        })
        .expect(201);
      id = res.body.id;
      expect(res.body.referenceNumber).toBe(`CMP-${FY}-0001`);
      expect(res.body).toMatchObject({ status: 'OPEN', case: { caseNumber } });
      expect(res.body.student).toBeTruthy();
    });

    it('needs a resolution to resolve, and never changes the original complaint', async () => {
      const noText = await t.http
        .patch(`${API}/complaints/${id}`)
        .set(auth(org.token))
        .send({ status: 'RESOLVED' })
        .expect(400);
      expect(noText.body.code).toBe('RESOLUTION_REQUIRED');

      const resolved = await t.http
        .patch(`${API}/complaints/${id}`)
        .set(auth(org.token))
        .send({ status: 'RESOLVED', resolution: 'Refund paid on 25 Nov by bank transfer.' })
        .expect(200);
      expect(resolved.body.resolvedAt).toBeTruthy();

      // The register keeps what was reported, and rows are never deleted.
      await expect(
        t.prisma.unscoped.complaint.update({
          where: { id },
          data: { description: 'Nothing happened' },
        }),
      ).rejects.toThrow(/cannot be changed/);
      await expect(t.prisma.unscoped.complaint.delete({ where: { id } })).rejects.toThrow(
        /never deleted/,
      );
    });

    it('rejects an unknown case number', async () => {
      const res = await t.http
        .post(`${API}/complaints`)
        .set(auth(org.token))
        .send({
          complainantName: 'X',
          channel: 'PHONE',
          receivedAt: new Date().toISOString(),
          category: 'OTHER',
          description: 'Test',
          caseNumber: 'C-99999',
        })
        .expect(422);
      expect(res.body.code).toBe('CASE_NOT_FOUND');
    });
  });

  describe('dashboard', () => {
    it('summarises the fiscal year', async () => {
      const res = await t.http
        .get(`${API}/reports/dashboard?fy=${encodeURIComponent(FY)}`)
        .set(auth(org.token))
        .expect(200);
      const b = res.body;
      expect(b.period.label).toBe(`FY ${FY}`);
      expect(b.moneyByMonth).toHaveLength(12);
      expect(b.totals).toMatchObject({
        newEnquiries: 2,
        convertedEnquiries: 1,
        newCases: 1,
        receivedPaisa: 2_500_050,
        refundedPaisa: 0,
        outstandingPaisa: 6_000_000 - 2_500_050,
        complaintsReceived: 1, // the one with an unknown case number was rejected
      });
      expect(
        b.moneyByMonth.reduce((s: number, m: { receivedPaisa: number }) => s + m.receivedPaisa, 0),
      ).toBe(2_500_050);
      expect(b.casesByStage.find((s: { stage: string }) => s.stage === 'COUNSELLING').count).toBe(
        1,
      );
      expect(b.conversion.byDestination[0]).toMatchObject({
        name: 'Australia',
        cases: 1,
        signed: 1,
      });
    });

    it('accepts a date range, and rejects nonsense periods', async () => {
      await t.http
        .get(`${API}/reports/dashboard?from=2026-01-01&to=2026-12-31`)
        .set(auth(org.token))
        .expect(200);
      await t.http.get(`${API}/reports/dashboard`).set(auth(org.token)).expect(400);
      await t.http
        .get(`${API}/reports/dashboard?from=2026-12-31&to=2026-01-01`)
        .set(auth(org.token))
        .expect(400);
      const old = await t.http
        .get(`${API}/reports/dashboard?fy=2050/51`)
        .set(auth(org.token))
        .expect(422);
      expect(old.body.code).toBe('PERIOD_OUT_OF_RANGE');
    });

    it('is for owners, managers and accountants only', async () => {
      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await t.http
        .get(`${API}/reports/dashboard?fy=${encodeURIComponent(FY)}`)
        .set(auth(counsellor.token))
        .expect(403);
      const accountant = await inviteStaff(t, org, 'ACCOUNTANT');
      await t.http
        .get(`${API}/reports/dashboard?fy=${encodeURIComponent(FY)}`)
        .set(auth(accountant.token))
        .expect(200);
    });
  });

  describe('exports', () => {
    const fy = `fy=${encodeURIComponent(FY)}`;

    it('exports the student data report as CSV, and audits it', async () => {
      const res = await t.http
        .get(`${API}/exports/student-data/csv?${fy}`)
        .set(auth(org.token))
        .expect(200)
        .expect('Content-Type', /text\/csv/)
        .expect('Cache-Control', 'no-store');
      expect(res.headers['content-disposition']).toMatch(
        /attachment; filename="krama-student-data-FY-\d{4}-\d{2}\.csv"/,
      );
      const lines = res.text
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\r\n');
      expect(lines[0]).toMatch(/^Case no\.,Student name,/);
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain('Aarati Kumari Gurung');

      const audit = await t.prisma.unscoped.auditLog.findFirst({
        where: { organizationId: org.body.user.organization.id, action: 'export.run' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit?.after).toMatchObject({ kind: 'student-data', format: 'csv', rows: 1 });
    });

    it('exports income and refunds as XLSX with exact money', async () => {
      const res = await t.http
        .get(`${API}/exports/income-refunds/xlsx?${fy}`)
        .set(auth(org.token))
        .buffer(true)
        .parse(binary)
        .expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as unknown as ArrayBuffer);
      expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary by month', 'Payments', 'Refunds']);
      const payments = wb.getWorksheet('Payments')!;
      expect(payments.getCell('J2').value).toBe(25000.5);
      const summary = wb.getWorksheet('Summary by month')!;
      expect(summary.rowCount).toBe(1 + 12 + 1); // header, 12 BS months, total
    });

    it('exports the complaints register', async () => {
      const res = await t.http
        .get(`${API}/exports/complaints/csv?${fy}`)
        .set(auth(org.token))
        .expect(200);
      expect(res.text).toContain(`CMP-${FY}-0001`);
      expect(res.text).toContain('Refund paid on 25 Nov');
    });

    it('is not available to counsellors', async () => {
      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await t.http
        .get(`${API}/exports/student-data/csv?${fy}`)
        .set(auth(counsellor.token))
        .expect(403);
      await t.http.get(`${API}/exports/nope/csv?${fy}`).set(auth(org.token)).expect(400);
    });
  });

  describe('audit log viewer', () => {
    it('shows owners what changed, with diffs and names', async () => {
      const res = await t.http
        .get(`${API}/audit-logs?entityType=Complaint`)
        .set(auth(org.token))
        .expect(200);
      const update = res.body.items.find(
        (x: { action: string }) => x.action === 'complaint.update',
      );
      expect(update).toMatchObject({ actorType: 'USER', actorUser: { name: 'Sita Sharma' } });
      expect(update.after).toMatchObject({ status: 'RESOLVED' });
      expect(update.before).toMatchObject({ status: 'OPEN' });
    });

    it('never shows secrets', async () => {
      const res = await t.http
        .get(`${API}/audit-logs?entityType=User&pageSize=100`)
        .set(auth(org.token))
        .expect(200);
      expect(JSON.stringify(res.body)).not.toMatch(/\$argon2/);
    });

    it('is for owners only', async () => {
      const manager = await inviteStaff(t, org, 'BRANCH_MANAGER');
      await t.http.get(`${API}/audit-logs`).set(auth(manager.token)).expect(403);
    });
  });

  describe('isolation', () => {
    it("never reports, exports or shows another organisation's data", async () => {
      const other = await signupOrg(t, 'Empty Consultancy');
      const fy = `fy=${encodeURIComponent(FY)}`;
      const dash = await t.http
        .get(`${API}/reports/dashboard?${fy}`)
        .set(auth(other.token))
        .expect(200);
      expect(dash.body.totals).toMatchObject({
        newCases: 0,
        receivedPaisa: 0,
        complaintsReceived: 0,
      });

      const csv = await t.http
        .get(`${API}/exports/student-data/csv?${fy}`)
        .set(auth(other.token))
        .expect(200);
      expect(csv.text).not.toContain('Aarati');
      const complaints = await t.http.get(`${API}/complaints`).set(auth(other.token)).expect(200);
      expect(complaints.body.total).toBe(0);
      const audit = await t.http
        .get(`${API}/audit-logs?entityType=Complaint`)
        .set(auth(other.token))
        .expect(200);
      expect(audit.body.total).toBe(0);

      const mine = await t.http.get(`${API}/complaints`).set(auth(org.token)).expect(200);
      await t.http
        .get(`${API}/complaints/${mine.body.items[0].id}`)
        .set(auth(other.token))
        .expect(404);
      await t.http
        .patch(`${API}/complaints/${mine.body.items[0].id}`)
        .set(auth(other.token))
        .send({ category: 'OTHER' })
        .expect(404);
    });
  });
});
