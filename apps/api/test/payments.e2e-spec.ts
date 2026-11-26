import { randomUUID } from 'node:crypto';
import {
  auth,
  createTestApp,
  inviteStaff,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
} from './helpers/app';
import { acknowledgeAgreement, createCase } from './helpers/pipeline';

const API = '/api/v1';
const RECEIPT = /^KTM-\d{4}\/\d{2}-\d{6}$/;

let refCounter = 0;
const ref = () => `TXN${Date.now()}${++refCounter}`;
const payment = (amountPaisa: number, extra: Record<string, unknown> = {}) => ({
  amountPaisa,
  method: 'ESEWA',
  referenceNumber: ref(),
  receivedAt: new Date(Date.now() - 3_600_000).toISOString(),
  ...extra,
});

describe('Payments and refunds (e2e)', () => {
  let t: TestApp;
  let org: SignedUpOrg;
  /** Case with an acknowledged agreement: NPR 50,000 refundable + NPR 10,000 non-refundable. */
  let caseId: string;

  const pay = (body: object, key: string = randomUUID(), token = org.token, id = caseId) =>
    t.http
      .post(`${API}/cases/${id}/payments`)
      .set(auth(token))
      .set('Idempotency-Key', key)
      .send(body);

  beforeAll(async () => {
    t = await createTestApp();
    org = await signupOrg(t, 'Machhapuchhre Education');
    caseId = (await createCase(t, org)).caseId;
    await acknowledgeAgreement(t, org, caseId);
  });
  afterAll(() => t.close());

  describe('recording', () => {
    it('needs an acknowledged agreement', async () => {
      const { caseId: noAgreement } = await createCase(t, org);
      const res = await pay(payment(100_000), randomUUID(), org.token, noAgreement).expect(409);
      expect(res.body.code).toBe('AGREEMENT_NOT_ACKNOWLEDGED');
    });

    it('needs an Idempotency-Key', async () => {
      const res = await t.http
        .post(`${API}/cases/${caseId}/payments`)
        .set(auth(org.token))
        .send(payment(100_000))
        .expect(400);
      expect(res.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });

    it.each([
      ['a fraction of a paisa', { amountPaisa: 1500.5 }],
      ['a string amount', { amountPaisa: '150000' }],
      ['zero', { amountPaisa: 0 }],
      ['a negative amount', { amountPaisa: -100 }],
      ['cash', { method: 'CASH' }],
      ['no reference', { referenceNumber: '' }],
      ['a too-short reference', { referenceNumber: 'ab' }],
    ])('rejects %s', async (_label, override) => {
      const res = await pay({ ...payment(100_000), ...override }).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('records a payment with a gapless receipt number and a PDF receipt', async () => {
      const first = await pay(payment(1_000_000)).expect(201);
      expect(first.body).toMatchObject({ amountPaisa: 1_000_000, method: 'ESEWA', voidedAt: null });
      expect(first.body.receiptNumber).toMatch(RECEIPT);

      // A failed attempt (duplicate reference) must not use up a receipt number.
      await pay({ ...payment(1_000), referenceNumber: first.body.referenceNumber }).expect(409);

      const second = await pay(payment(500_000)).expect(201);
      const n = (r: string) => Number(r.split('-').pop());
      expect(n(second.body.receiptNumber)).toBe(n(first.body.receiptNumber) + 1);

      const row = await t.prisma.unscoped.payment.findUniqueOrThrow({
        where: { id: first.body.id },
      });
      expect(row.receiptPdfKey).toMatch(new RegExp(`^org/${org.body.user.organization.id}/`));
      expect(t.storage.objects.get(row.receiptPdfKey!)!.body.subarray(0, 5).toString()).toBe(
        '%PDF-',
      );

      const url = await t.http
        .get(`${API}/payments/${first.body.id}/receipt-url`)
        .set(auth(org.token))
        .expect(200);
      expect(url.body.url).toContain(encodeURIComponent(row.receiptPdfKey!));
    });

    it('refuses the same bank/wallet transaction twice', async () => {
      const body = payment(10_000);
      await pay(body).expect(201);
      const res = await pay(body).expect(409); // new key, same transaction
      expect(res.body.code).toBe('DUPLICATE_REFERENCE');
      expect(res.body.meta.receiptNumber).toMatch(RECEIPT);
    });

    it('refuses more than the agreed fees, and future dates', async () => {
      const over = await pay(payment(6_000_001)).expect(422);
      expect(over.body.code).toBe('EXCEEDS_AGREED_FEES');
      expect(typeof over.body.meta.outstandingPaisa).toBe('number');

      const future = await pay(
        payment(100, { receivedAt: new Date(Date.now() + 86_400_000).toISOString() }),
      ).expect(422);
      expect(future.body.code).toBe('RECEIVED_IN_FUTURE');
    });

    it('is not available to counsellors, but is to accountants', async () => {
      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await pay(payment(100), randomUUID(), counsellor.token).expect(403);
      const accountant = await inviteStaff(t, org, 'ACCOUNTANT');
      await pay(payment(100), randomUUID(), accountant.token).expect(201);
    });
  });

  describe('idempotency', () => {
    it('replays the original response for a retried request', async () => {
      const key = randomUUID();
      const body = payment(20_000);
      const first = await pay(body, key).expect(201);
      const retry = await pay(body, key).expect(201);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(retry.body).toEqual(first.body);
      expect(
        await t.prisma.unscoped.payment.count({ where: { referenceNumber: body.referenceNumber } }),
      ).toBe(1);
    });

    it('rejects the same key with a different request', async () => {
      const key = randomUUID();
      await pay(payment(20_000), key).expect(201);
      const res = await pay(payment(30_000), key).expect(422);
      expect(res.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('records once when the same request arrives several times at once', async () => {
      const key = randomUUID();
      const body = payment(25_000);
      const results = await Promise.all(Array.from({ length: 5 }, () => pay(body, key)));
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(
        await t.prisma.unscoped.payment.count({ where: { referenceNumber: body.referenceNumber } }),
      ).toBe(1);
    });

    it('lets the client retry after a failure', async () => {
      const key = randomUUID();
      await pay(payment(99_999_999), key).expect(422); // too much
      await pay(payment(1_000), key).expect(201); // same key, fixed request
    });

    it('never lets two payments at once exceed the agreed fees', async () => {
      const { caseId: fresh } = await createCase(t, org);
      await acknowledgeAgreement(t, org, fresh, [{ label: 'Fee', amountPaisa: 100_000 }]);
      const results = await Promise.all(
        Array.from({ length: 4 }, () => pay(payment(40_000), randomUUID(), org.token, fresh)),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      expect(results.filter((r) => r.status === 422)).toHaveLength(2);
    });
  });

  describe('balance and ledger', () => {
    it('summarises the case in paisa', async () => {
      const { caseId: fresh } = await createCase(t, org);
      await acknowledgeAgreement(t, org, fresh);
      await pay(payment(2_500_000), randomUUID(), org.token, fresh).expect(201);
      await pay(payment(1_000_050), randomUUID(), org.token, fresh).expect(201);

      const res = await t.http
        .get(`${API}/cases/${fresh}/finance`)
        .set(auth(org.token))
        .expect(200);
      expect(res.body).toMatchObject({
        agreedPaisa: 6_000_000,
        receivedPaisa: 3_500_050,
        refundedPaisa: 0,
        netPaisa: 3_500_050,
        outstandingPaisa: 2_499_950,
        agreement: { refundablePaisa: 5_000_000 },
      });
      expect(res.body.payments).toHaveLength(2);

      const ledger = await t.http
        .get(`${API}/payments?caseId=${fresh}`)
        .set(auth(org.token))
        .expect(200);
      expect(ledger.body).toMatchObject({ total: 2, totalPaisa: 3_500_050 });
    });
  });

  describe('refunds', () => {
    let refundCase: string;
    let paymentId: string;
    let manager: { token: string; userId: string };

    const requestRefund = (amountPaisa: number, token = org.token, id = paymentId) =>
      t.http
        .post(`${API}/payments/${id}/refunds`)
        .set(auth(token))
        .set('Idempotency-Key', randomUUID())
        .send({ amountPaisa, reason: 'Student withdrew before applying' });

    beforeAll(async () => {
      refundCase = (await createCase(t, org)).caseId;
      await acknowledgeAgreement(t, org, refundCase);
      paymentId = (await pay(payment(5_500_000), randomUUID(), org.token, refundCase).expect(201))
        .body.id;
      manager = await inviteStaff(t, org, 'BRANCH_MANAGER');
    });

    it('caps a refund at what is left of the payment', async () => {
      const res = await requestRefund(5_500_001).expect(422);
      expect(res.body).toMatchObject({
        code: 'REFUND_EXCEEDS_PAYMENT',
        meta: { availablePaisa: 5_500_000 },
      });
    });

    it("caps all refunds at the agreement's refundable fees", async () => {
      // Paid 55,000 but only 50,000 of the agreement is refundable.
      const res = await requestRefund(5_000_001).expect(422);
      expect(res.body).toMatchObject({
        code: 'REFUND_EXCEEDS_REFUNDABLE',
        meta: { availablePaisa: 5_000_000 },
      });
    });

    it('needs a second person to approve, and a reference to pay out', async () => {
      const requested = await requestRefund(2_000_000, manager.token).expect(201);
      expect(requested.body).toMatchObject({ status: 'REQUESTED', amountPaisa: 2_000_000 });

      const self = await t.http
        .post(`${API}/refunds/${requested.body.id}/approve`)
        .set(auth(manager.token))
        .expect(403);
      expect(self.body.code).toBe('SEPARATION_OF_DUTIES');

      const approved = await t.http
        .post(`${API}/refunds/${requested.body.id}/approve`)
        .set(auth(org.token))
        .expect(200);
      expect(approved.body.status).toBe('APPROVED');

      await t.http
        .post(`${API}/refunds/${requested.body.id}/mark-paid`)
        .set(auth(org.token))
        .send({ method: 'BANK_TRANSFER', referenceNumber: '', paidAt: new Date().toISOString() })
        .expect(400);
      const paid = await t.http
        .post(`${API}/refunds/${requested.body.id}/mark-paid`)
        .set(auth(org.token))
        .send({
          method: 'BANK_TRANSFER',
          referenceNumber: 'NIBL-778812',
          paidAt: new Date().toISOString(),
        })
        .expect(200);
      expect(paid.body).toMatchObject({ status: 'PAID', referenceNumber: 'NIBL-778812' });

      const finance = await t.http
        .get(`${API}/cases/${refundCase}/finance`)
        .set(auth(org.token))
        .expect(200);
      expect(finance.body).toMatchObject({
        receivedPaisa: 5_500_000,
        refundedPaisa: 2_000_000,
        netPaisa: 3_500_000,
      });

      // Requested + paid refunds count towards the cap: 30,000 left of the 50,000 refundable.
      const more = await requestRefund(3_000_001).expect(422);
      expect(more.body.meta.availablePaisa).toBe(3_000_000);

      // A closed refund can't be edited, even directly in the database.
      await expect(
        t.prisma.unscoped.refund.update({
          where: { id: requested.body.id },
          data: { amountPaisa: 1 },
        }),
      ).rejects.toThrow(/closed/);
    });

    it('lets the owner approve their own request (small consultancies)', async () => {
      const own = await requestRefund(100_000).expect(201);
      await t.http.post(`${API}/refunds/${own.body.id}/approve`).set(auth(org.token)).expect(200);
      await t.http
        .post(`${API}/refunds/${own.body.id}/reject`)
        .set(auth(org.token))
        .send({ reason: 'Raised by mistake' })
        .expect(200);
    });

    it('does not let a payment with refunds be voided', async () => {
      const res = await t.http
        .post(`${API}/payments/${paymentId}/void`)
        .set(auth(org.token))
        .send({ reason: 'Wrong case' })
        .expect(409);
      expect(res.body.code).toBe('PAYMENT_HAS_REFUNDS');
    });
  });

  describe('immutability', () => {
    it('never edits or deletes a payment; only the owner can void it', async () => {
      const created = await pay(payment(1_000)).expect(201);
      const id = created.body.id as string;

      await expect(
        t.prisma.unscoped.payment.update({ where: { id }, data: { amountPaisa: 2_000 } }),
      ).rejects.toThrow(/cannot be edited/);
      await expect(t.prisma.unscoped.payment.delete({ where: { id } })).rejects.toThrow(
        /never deleted/,
      );

      const manager = await inviteStaff(t, org, 'BRANCH_MANAGER');
      await t.http
        .post(`${API}/payments/${id}/void`)
        .set(auth(manager.token))
        .send({ reason: 'Entered twice' })
        .expect(403);

      const voided = await t.http
        .post(`${API}/payments/${id}/void`)
        .set(auth(org.token))
        .send({ reason: 'Entered twice' })
        .expect(200);
      expect(voided.body).toMatchObject({ voidReason: 'Entered twice' });
      expect(voided.body.voidedAt).toBeTruthy();

      await expect(
        t.prisma.unscoped.payment.update({
          where: { id },
          data: { voidedAt: null, voidReason: null },
        }),
      ).rejects.toThrow(/stays voided/);
    });
  });
});
