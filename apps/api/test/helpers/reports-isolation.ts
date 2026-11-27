import { bsFiscalYear } from '@krama/bs-date';
import { auth, type SignedUpOrg, type TestApp } from './app';

const API = '/api/v1';

/** Cross-tenant tests for complaints, reports, exports and the audit log (called from tenant-isolation). */
export function reportsIsolationTests(ctx: () => { t: TestApp; a: SignedUpOrg; b: SignedUpOrg }) {
  describe('complaints, reports, exports and audit', () => {
    const fy = `fy=${encodeURIComponent(bsFiscalYear(new Date()).label)}`;
    let bComplaintId: string;

    beforeAll(async () => {
      const { t, b } = ctx();
      const res = await t.http
        .post(`${API}/complaints`)
        .set(auth(b.token))
        .send({
          complainantName: 'Bravo complainant',
          channel: 'EMAIL',
          receivedAt: new Date().toISOString(),
          category: 'SERVICE_QUALITY',
          description: 'Bravo-only complaint text',
        })
        .expect(201);
      bComplaintId = res.body.id;
    });

    it("cannot read or change another organisation's complaint", async () => {
      const { t, a } = ctx();
      await t.http.get(`${API}/complaints/${bComplaintId}`).set(auth(a.token)).expect(404);
      await t.http
        .patch(`${API}/complaints/${bComplaintId}`)
        .set(auth(a.token))
        .send({ status: 'IN_PROGRESS' })
        .expect(404);
      const list = await t.http.get(`${API}/complaints`).set(auth(a.token)).expect(200);
      expect(list.body.items.map((c: { id: string }) => c.id)).not.toContain(bComplaintId);
    });

    it("never includes another organisation's data in reports, exports or the audit log", async () => {
      const { t, a } = ctx();
      const exportCsv = await t.http
        .get(`${API}/exports/complaints/csv?${fy}`)
        .set(auth(a.token))
        .expect(200);
      expect(exportCsv.text).not.toContain('Bravo-only complaint text');
      const students = await t.http
        .get(`${API}/exports/student-data/csv?${fy}`)
        .set(auth(a.token))
        .expect(200);
      expect(students.text).not.toContain('Bravo');
      const audit = await t.http
        .get(`${API}/audit-logs?entityId=${bComplaintId}`)
        .set(auth(a.token))
        .expect(200);
      expect(audit.body.total).toBe(0);
    });

    it('numbers complaints per organisation', async () => {
      const { t, a } = ctx();
      const mine = await t.http
        .post(`${API}/complaints`)
        .set(auth(a.token))
        .send({
          complainantName: 'Alpha complainant',
          channel: 'PHONE',
          receivedAt: new Date().toISOString(),
          category: 'OTHER',
          description: 'Alpha complaint',
        })
        .expect(201);
      // Bravo's first complaint does not use up Alpha's number.
      expect(mine.body.referenceNumber).toMatch(/-0001$/);
    });
  });
}
