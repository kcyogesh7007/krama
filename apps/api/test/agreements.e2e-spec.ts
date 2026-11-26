import { STARTER_AGREEMENT_TEMPLATE } from '@krama/shared';
import { createHash } from 'node:crypto';
import {
  auth,
  createTestApp,
  inviteStaff,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
  tokenFromMail,
} from './helpers/app';
import {
  acknowledgeAgreement,
  createCase,
  draftAgreement,
  ensureTemplate,
  sendAgreement,
  transition,
} from './helpers/pipeline';

const API = '/api/v1';

describe('Agreements (e2e)', () => {
  let t: TestApp;
  let org: SignedUpOrg;
  const orgId = () => org.body.user.organization.id;

  beforeAll(async () => {
    t = await createTestApp();
    org = await signupOrg(t, 'Annapurna Education');
  });
  afterAll(() => t.close());

  describe('templates', () => {
    it('creates a template and versions it instead of editing', async () => {
      const v1 = await t.http
        .post(`${API}/agreement-templates`)
        .set(auth(org.token))
        .send({ ...STARTER_AGREEMENT_TEMPLATE, name: 'Japan language schools' })
        .expect(201);
      const id = v1.body.id as string;
      const v2 = await t.http
        .post(`${API}/agreement-templates/${id}/versions`)
        .set(auth(org.token))
        .send({ ...STARTER_AGREEMENT_TEMPLATE, name: 'Standard (2026)' })
        .expect(201);
      expect(v2.body.version).toBe(2);

      const list = await t.http.get(`${API}/agreement-templates`).set(auth(org.token)).expect(200);
      const ids = list.body.map((x: { id: string }) => x.id);
      expect(ids).toContain(v2.body.id);
      expect(ids).not.toContain(id); // only the latest version is offered

      // The old version can't be used for new agreements.
      const { caseId } = await createCase(t, org);
      const res = await t.http
        .post(`${API}/cases/${caseId}/agreements`)
        .set(auth(org.token))
        .send({ templateId: id, feeItems: [{ label: 'Fee', amountPaisa: 100 }] })
        .expect(422);
      expect(res.body.code).toBe('TEMPLATE_INACTIVE');
    });

    it('rejects unknown placeholders', async () => {
      const res = await t.http
        .post(`${API}/agreement-templates`)
        .set(auth(org.token))
        .send({ ...STARTER_AGREEMENT_TEMPLATE, body: 'Dear {{student.nickname}}, welcome aboard.' })
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });

    it('is managed by the owner only', async () => {
      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await t.http
        .post(`${API}/agreement-templates`)
        .set(auth(counsellor.token))
        .send(STARTER_AGREEMENT_TEMPLATE)
        .expect(403);
    });
  });

  describe('drafts', () => {
    it('creates a draft with integer-paisa fees and allows one live agreement', async () => {
      const { caseId } = await createCase(t, org);
      const draft = await draftAgreement(t, org, caseId);
      expect(draft).toMatchObject({ version: 1, status: 'DRAFT', totalFeePaisa: 6_000_000 });

      const again = await t.http
        .post(`${API}/cases/${caseId}/agreements`)
        .set(auth(org.token))
        .send({
          templateId: await ensureTemplate(t, org),
          feeItems: [{ label: 'x', amountPaisa: 1 }],
        })
        .expect(409);
      expect(again.body).toMatchObject({
        code: 'AGREEMENT_EXISTS',
        meta: { agreementId: draft.id },
      });

      const edited = await t.http
        .patch(`${API}/agreements/${draft.id}`)
        .set(auth(org.token))
        .send({ feeItems: [{ label: 'Service fee', amountPaisa: 7_500_050 }] })
        .expect(200);
      expect(edited.body.totalFeePaisa).toBe(7_500_050);
      expect(edited.body.feeItems).toHaveLength(1);
    });

    it('refuses fractional paisa', async () => {
      const { caseId } = await createCase(t, org);
      await t.http
        .post(`${API}/cases/${caseId}/agreements`)
        .set(auth(org.token))
        .send({
          templateId: await ensureTemplate(t, org),
          feeItems: [{ label: 'Fee', amountPaisa: 1500.5 }],
        })
        .expect(400);
    });
  });

  describe('sending', () => {
    it('refuses to send until the organisation has its MoEST registration number', async () => {
      const other = await signupOrg(t, 'Unregistered Consultancy');
      const { caseId } = await createCase(t, other);
      const draft = await draftAgreement(t, other, caseId);
      const res = await t.http
        .post(`${API}/agreements/${draft.id}/send`)
        .set(auth(other.token))
        .expect(422);
      expect(res.body.code).toBe('ORG_DETAILS_INCOMPLETE');
      expect(res.body.details).toContainEqual(
        expect.objectContaining({ field: 'ministryRegistrationNumber' }),
      );
    });

    it('freezes the text, stores the PDF with its hash, and emails the student', async () => {
      const { caseId } = await createCase(t, org);
      const draft = await draftAgreement(t, org, caseId);
      const { body, token } = await sendAgreement(t, org, draft.id);

      expect(body).toMatchObject({ status: 'SENT', emailed: true, linkActive: true });
      expect(body.renderedBody).toContain('Aarati Kumari Gurung');
      expect(body.renderedBody).toContain('1234/080'); // the MoEST registration number
      expect(body.renderedBody).not.toContain('{{');
      expect(token.length).toBeGreaterThan(20);

      const stored = t.storage.objects.get(body.pdfKey);
      expect(stored?.contentType).toBe('application/pdf');
      expect(stored!.body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(createHash('sha256').update(stored!.body).digest('hex')).toBe(body.pdfSha256);
      expect(body.pdfKey).toMatch(new RegExp(`^org/${orgId()}/cases/${caseId}/agreements/`));

      const edit = await t.http
        .patch(`${API}/agreements/${draft.id}`)
        .set(auth(org.token))
        .send({ refundPolicy: 'Changed after sending' })
        .expect(409);
      expect(edit.body.code).toBe('AGREEMENT_NOT_DRAFT');

      const pdf = await t.http
        .get(`${API}/agreements/${draft.id}/pdf-url`)
        .set(auth(org.token))
        .expect(200);
      expect(pdf.body.url).toContain(encodeURIComponent(body.pdfKey));
    });
  });

  describe('student acknowledgement', () => {
    it('shows the agreement, checks the typed name, and opens the gate', async () => {
      const { caseId } = await createCase(t, org);
      await transition(t, org.token, caseId, 'AGREEMENT').expect(200);
      const draft = await draftAgreement(t, org, caseId);
      const { token } = await sendAgreement(t, org, draft.id);

      const view = await t.http.post(`${API}/public/agreements/view`).send({ token }).expect(200);
      expect(view.body).toMatchObject({
        student: { fullName: 'Aarati Kumari Gurung' },
        organization: { ministryRegistrationNumber: '1234/080' },
        totalFeePaisa: 6_000_000,
        version: 1,
      });
      expect(view.body.feeItems).toHaveLength(2);
      expect(view.body.blocks[0]).toEqual({ kind: 'heading', text: 'Parties' });
      // Nothing internal leaks to the student.
      expect(view.body).not.toHaveProperty('case');
      expect(JSON.stringify(view.body)).not.toMatch(/counsellor|ackTokenHash/);

      await transition(t, org.token, caseId, 'APPLICATION').expect(409);

      const wrongName = await t.http
        .post(`${API}/public/agreements/acknowledge`)
        .send({ token, fullName: 'Someone Else', accept: true })
        .expect(422);
      expect(wrongName.body.code).toBe('NAME_MISMATCH');
      await t.http
        .post(`${API}/public/agreements/acknowledge`)
        .send({ token, fullName: 'Aarati Gurung', accept: false })
        .expect(400);

      // First + last name is accepted too, case and spacing don't matter.
      await t.http
        .post(`${API}/public/agreements/acknowledge`)
        .set('User-Agent', 'e2e-browser')
        .send({ token, fullName: '  aarati   GURUNG ', accept: true })
        .expect(200);

      const ack = await t.http
        .get(`${API}/agreements/${draft.id}`)
        .set(auth(org.token))
        .expect(200);
      expect(ack.body).toMatchObject({
        status: 'ACKNOWLEDGED',
        acknowledgementMethod: 'PORTAL',
        acknowledgedName: 'aarati   GURUNG',
        acknowledgedUserAgent: 'e2e-browser',
        linkActive: false,
      });

      // The link is single-use.
      const reuse = await t.http.post(`${API}/public/agreements/view`).send({ token }).expect(404);
      expect(reuse.body.code).toBe('LINK_INVALID');

      // The gate is open.
      await transition(t, org.token, caseId, 'APPLICATION').expect(200);

      // The acknowledgement is audited as the student.
      const audit = await t.prisma.unscoped.auditLog.findFirst({
        where: { entityId: draft.id, actorType: 'STUDENT' },
      });
      expect(audit?.after).toMatchObject({ status: 'ACKNOWLEDGED' });
    });

    it('rejects expired links and replaced links', async () => {
      const { caseId } = await createCase(t, org);
      const draft = await draftAgreement(t, org, caseId);
      const { body, token: first } = await sendAgreement(t, org, draft.id);

      await t.http
        .post(`${API}/agreements/${draft.id}/resend-link`)
        .set(auth(org.token))
        .expect(200);
      const second = tokenFromMail(t, body.case.student.email);
      expect(second).not.toBe(first);
      await t.http.post(`${API}/public/agreements/view`).send({ token: first }).expect(404);

      await t.prisma.unscoped.agreement.update({
        where: { id: draft.id },
        data: { ackTokenExpiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await t.http
        .post(`${API}/public/agreements/view`)
        .send({ token: second })
        .expect(410);
      expect(expired.body.code).toBe('LINK_EXPIRED');
    });

    it('can be acknowledged with a signed paper copy', async () => {
      const { caseId } = await createCase(t, org);
      const draft = await draftAgreement(t, org, caseId);
      await sendAgreement(t, org, draft.id);

      const notUploaded = await t.http
        .post(`${API}/agreements/${draft.id}/signed-copy`)
        .set(auth(org.token))
        .send({ documentId: '00000000-0000-4000-8000-000000000000' })
        .expect(422);
      expect(notUploaded.body.code).toBe('SIGNED_COPY_REQUIRED');

      const up = await t.http
        .post(`${API}/cases/${caseId}/documents/upload-url`)
        .set(auth(org.token))
        .send({
          documentType: 'SIGNED_AGREEMENT',
          fileName: 'signed.pdf',
          contentType: 'application/pdf',
          sizeBytes: 2048,
        })
        .expect(201);
      t.storage.simulateUpload(
        (await t.prisma.unscoped.document.findUniqueOrThrow({ where: { id: up.body.document.id } }))
          .fileKey,
        2048,
        'application/pdf',
      );
      await t.http
        .post(`${API}/documents/${up.body.document.id}/confirm`)
        .set(auth(org.token))
        .send({})
        .expect(200);

      const res = await t.http
        .post(`${API}/agreements/${draft.id}/signed-copy`)
        .set(auth(org.token))
        .send({ documentId: up.body.document.id })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'ACKNOWLEDGED',
        acknowledgementMethod: 'SIGNED_COPY_UPLOAD',
      });
      expect(res.body.signedCopyKey).toMatch(new RegExp(`^org/${orgId()}/`));
    });
  });

  describe('immutability', () => {
    it('refuses any change to an acknowledged agreement, in the API and in the database', async () => {
      const { caseId } = await createCase(t, org);
      const agreement = await acknowledgeAgreement(t, org, caseId);

      const api = await t.http
        .patch(`${API}/agreements/${agreement.id}`)
        .set(auth(org.token))
        .send({ refundPolicy: 'No refunds, ever' })
        .expect(409);
      expect(api.body.code).toBe('AGREEMENT_NOT_DRAFT');

      for (const data of [
        { totalFeePaisa: 1 },
        { refundPolicy: 'No refunds, ever' },
        { renderedBody: 'Something else' },
        { pdfSha256: 'f'.repeat(64) },
        { acknowledgedAt: new Date('2020-01-01') },
      ]) {
        await expect(
          t.prisma.unscoped.agreement.update({ where: { id: agreement.id }, data }),
        ).rejects.toThrow(/immutable/);
      }
      await expect(
        t.prisma.unscoped.agreementFeeItem.updateMany({
          where: { agreementId: agreement.id },
          data: { amountPaisa: 1 },
        }),
      ).rejects.toThrow(/draft/);
      await expect(
        t.prisma.unscoped.agreement.delete({ where: { id: agreement.id } }),
      ).rejects.toThrow(/draft/);
    });

    it('freezes a sent agreement too (only acknowledging or voiding)', async () => {
      const { caseId } = await createCase(t, org);
      const draft = await draftAgreement(t, org, caseId);
      await sendAgreement(t, org, draft.id);
      await expect(
        t.prisma.unscoped.agreement.update({
          where: { id: draft.id },
          data: { scholarshipTerms: 'Guaranteed full scholarship' },
        }),
      ).rejects.toThrow(/Sent agreements cannot be edited/);
    });

    it('cannot be acknowledged without being sent', async () => {
      const { caseId } = await createCase(t, org);
      const draft = await draftAgreement(t, org, caseId);
      await expect(
        t.prisma.unscoped.agreement.update({
          where: { id: draft.id },
          data: {
            status: 'ACKNOWLEDGED',
            acknowledgedAt: new Date(),
            acknowledgementMethod: 'PORTAL',
          },
        }),
      ).rejects.toThrow(/must be sent/);
    });

    it('changes need a new version: void, then create version 2', async () => {
      const { caseId } = await createCase(t, org);
      const v1 = await acknowledgeAgreement(t, org, caseId);

      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await t.http
        .post(`${API}/agreements/${v1.id}/void`)
        .set(auth(counsellor.token))
        .send({ reason: 'Fee change' })
        .expect(403);

      const voided = await t.http
        .post(`${API}/agreements/${v1.id}/void`)
        .set(auth(org.token))
        .send({ reason: 'Fee change agreed with the student' })
        .expect(200);
      expect(voided.body).toMatchObject({
        status: 'VOID',
        voidReason: 'Fee change agreed with the student',
      });
      // Voiding kept the acknowledgement evidence intact.
      expect(voided.body.acknowledgedAt).toBeTruthy();

      const v2 = await draftAgreement(t, org, caseId);
      const v2Full = await t.http
        .get(`${API}/agreements/${v2.id}`)
        .set(auth(org.token))
        .expect(200);
      expect(v2Full.body).toMatchObject({ version: 2, supersedesId: v1.id, status: 'DRAFT' });

      await expect(
        t.prisma.unscoped.agreement.update({
          where: { id: v1.id },
          data: { voidReason: 'edited' },
        }),
      ).rejects.toThrow(/Void agreements cannot be changed/);
    });
  });
});
