import { randomUUID } from 'node:crypto';
import type { Test } from 'supertest';
import { requestContext } from '../../src/infra/context/request-context';
import { MemoryStorageService } from '../../src/infra/storage/storage.service';
import { TenantIsolationError } from '../../src/infra/prisma/tenant.extension';
import { auth, type SignedUpOrg, type TestApp } from './app';
import { acknowledgeAgreement, createCase, ensureTemplate } from './pipeline';

const API = '/api/v1';

/**
 * Cross-tenant tests for agreements, payments, refunds and documents. Called from
 * tenant-isolation.e2e-spec.ts (kept there per CLAUDE.md), with organisations A and B.
 */
export function complianceIsolationTests(
  ctx: () => { t: TestApp; a: SignedUpOrg; b: SignedUpOrg },
) {
  describe('compliance data (agreements, payments, documents)', () => {
    let aCaseId: string;
    let bCaseId: string;
    let bAgreementId: string;
    let bPaymentId: string;
    let bRefundId: string;
    let bDocumentId: string;
    let bDocumentKey: string;
    let bChecklistId: string;

    const payment = () => ({
      amountPaisa: 100_000,
      method: 'KHALTI',
      referenceNumber: `KH${randomUUID().slice(0, 12)}`,
      receivedAt: new Date(Date.now() - 60_000).toISOString(),
    });

    beforeAll(async () => {
      const { t, a, b } = ctx();
      aCaseId = (await createCase(t, a)).caseId;
      await acknowledgeAgreement(t, a, aCaseId);
      bCaseId = (await createCase(t, b)).caseId;
      bAgreementId = (await acknowledgeAgreement(t, b, bCaseId)).id;

      bPaymentId = (
        await t.http
          .post(`${API}/cases/${bCaseId}/payments`)
          .set(auth(b.token))
          .set('Idempotency-Key', randomUUID())
          .send(payment())
          .expect(201)
      ).body.id;
      bRefundId = (
        await t.http
          .post(`${API}/payments/${bPaymentId}/refunds`)
          .set(auth(b.token))
          .set('Idempotency-Key', randomUUID())
          .send({ amountPaisa: 1_000, reason: 'Test' })
          .expect(201)
      ).body.id;

      const up = await t.http
        .post(`${API}/cases/${bCaseId}/documents/upload-url`)
        .set(auth(b.token))
        .send({
          documentType: 'SIGNED_AGREEMENT',
          fileName: 'b.pdf',
          contentType: 'application/pdf',
          sizeBytes: 100,
        })
        .expect(201);
      bDocumentId = up.body.document.id;
      bDocumentKey = MemoryStorageService.keyFromUrl(up.body.upload.url);
      t.storage.simulateUpload(bDocumentKey, 100, 'application/pdf');
      await t.http
        .post(`${API}/documents/${bDocumentId}/confirm`)
        .set(auth(b.token))
        .send({})
        .expect(200);

      bChecklistId = (
        await t.http
          .post(`${API}/checklist-templates`)
          .set(auth(b.token))
          .send({
            destinationCountry: 'JP',
            name: 'B checklist',
            items: [{ documentType: 'PASSPORT', label: 'Passport' }],
          })
          .expect(201)
      ).body.id;
    });

    it("returns 404 for another organisation's agreements, payments and documents", async () => {
      const { t, a } = ctx();
      for (const path of [
        `/agreements/${bAgreementId}`,
        `/agreements/${bAgreementId}/pdf-url`,
        `/cases/${bCaseId}/finance`,
        `/payments/${bPaymentId}/receipt-url`,
        `/cases/${bCaseId}/documents`,
        `/documents/${bDocumentId}/download-url`,
        `/checklist-templates/${bChecklistId}`,
      ]) {
        const res = await t.http.get(`${API}${path}`).set(auth(a.token));
        expect({ path, status: res.status }).toEqual({ path, status: 404 });
      }
    });

    it("cannot change another organisation's agreements, money or documents", async () => {
      const { t, a } = ctx();
      const templateId = await ensureTemplate(t, a);
      const attempts: ['patch' | 'post' | 'put', string, object][] = [
        ['patch', `/agreements/${bAgreementId}`, { refundPolicy: 'x' }],
        ['post', `/agreements/${bAgreementId}/send`, {}],
        ['post', `/agreements/${bAgreementId}/void`, { reason: 'x' }],
        ['post', `/agreements/${bAgreementId}/resend-link`, {}],
        [
          'post',
          `/cases/${bCaseId}/agreements`,
          { templateId, feeItems: [{ label: 'x', amountPaisa: 1 }] },
        ],
        ['post', `/payments/${bPaymentId}/void`, { reason: 'x' }],
        ['post', `/refunds/${bRefundId}/approve`, {}],
        ['post', `/refunds/${bRefundId}/reject`, { reason: 'x' }],
        [
          'post',
          `/cases/${bCaseId}/documents/upload-url`,
          { documentType: 'CV', fileName: 'x.pdf', contentType: 'application/pdf', sizeBytes: 1 },
        ],
        ['post', `/documents/${bDocumentId}/confirm`, {}],
        ['post', `/documents/${bDocumentId}/verify`, {}],
        ['post', `/documents/${bDocumentId}/reject`, { reason: 'x' }],
        ['post', `/cases/${bCaseId}/checklist`, { templateId: bChecklistId }],
        ['post', `/cases/${aCaseId}/checklist`, { templateId: bChecklistId }],
        [
          'put',
          `/checklist-templates/${bChecklistId}`,
          {
            destinationCountry: 'JP',
            name: 'hacked',
            items: [{ documentType: 'CV', label: 'CV' }],
          },
        ],
      ];
      for (const [method, path, body] of attempts) {
        const req: Test = t.http[method](`${API}${path}`);
        const res = await req.set(auth(a.token)).send(body);
        expect({ path, status: res.status }).toEqual({ path, status: 404 });
      }

      for (const path of [`/cases/${bCaseId}/payments`, `/payments/${bPaymentId}/refunds`]) {
        const res = await t.http
          .post(`${API}${path}`)
          .set(auth(a.token))
          .set('Idempotency-Key', randomUUID())
          .send(path.includes('refunds') ? { amountPaisa: 1, reason: 'x' } : payment());
        expect({ path, status: res.status }).toEqual({ path, status: 404 });
      }
    });

    it("cannot use another organisation's agreement template", async () => {
      const { t, a, b } = ctx();
      const bTemplate = await ensureTemplate(t, b);
      const { caseId } = await createCase(t, a);
      const res = await t.http
        .post(`${API}/cases/${caseId}/agreements`)
        .set(auth(a.token))
        .send({ templateId: bTemplate, feeItems: [{ label: 'Fee', amountPaisa: 100 }] })
        .expect(422);
      expect(res.body.code).toBe('TEMPLATE_INACTIVE');
    });

    it("never lists another organisation's payments, refunds or documents", async () => {
      const { t, a } = ctx();
      const [payments, refunds, documents, checklists] = await Promise.all([
        t.http.get(`${API}/payments`).set(auth(a.token)).expect(200),
        t.http.get(`${API}/refunds`).set(auth(a.token)).expect(200),
        t.http.get(`${API}/documents`).set(auth(a.token)).expect(200),
        t.http.get(`${API}/checklist-templates`).set(auth(a.token)).expect(200),
      ]);
      expect(payments.body.items.map((p: { id: string }) => p.id)).not.toContain(bPaymentId);
      expect(refunds.body.items.map((r: { id: string }) => r.id)).not.toContain(bRefundId);
      expect(documents.body.items.map((d: { id: string }) => d.id)).not.toContain(bDocumentId);
      expect(checklists.body.map((c: { id: string }) => c.id)).not.toContain(bChecklistId);
    });

    it('keeps idempotency keys separate per organisation', async () => {
      const { t, a, b } = ctx();
      const key = randomUUID();
      const [ra, rb] = await Promise.all([
        t.http
          .post(`${API}/cases/${aCaseId}/payments`)
          .set(auth(a.token))
          .set('Idempotency-Key', key)
          .send(payment()),
        t.http
          .post(`${API}/cases/${bCaseId}/payments`)
          .set(auth(b.token))
          .set('Idempotency-Key', key)
          .send(payment()),
      ]);
      expect([ra.status, rb.status]).toEqual([201, 201]);
      expect(ra.body.id).not.toBe(rb.body.id);
      expect(ra.headers['idempotent-replayed']).toBeUndefined();
      expect(rb.headers['idempotent-replayed']).toBeUndefined();
    });

    it("refuses to sign a URL for another organisation's file, even from code", async () => {
      const { t, a } = ctx();
      await expect(
        requestContext.run({ actorType: 'USER', organizationId: a.body.user.organization.id }, () =>
          t.storage.presignDownload(bDocumentKey),
        ),
      ).rejects.toThrow(TenantIsolationError);
    });

    it("left organisation B's money untouched", async () => {
      const { t } = ctx();
      const [p, r] = await Promise.all([
        t.prisma.unscoped.payment.findUniqueOrThrow({ where: { id: bPaymentId } }),
        t.prisma.unscoped.refund.findUniqueOrThrow({ where: { id: bRefundId } }),
      ]);
      expect(p).toMatchObject({ voidedAt: null, amountPaisa: 100_000 });
      expect(r.status).toBe('REQUESTED');
    });
  });
}
