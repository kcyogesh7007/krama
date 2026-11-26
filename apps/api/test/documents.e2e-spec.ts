import { MAX_UPLOAD_BYTES, STARTER_CHECKLISTS } from '@krama/shared';
import { MemoryStorageService } from '../src/infra/storage/storage.service';
import {
  auth,
  createTestApp,
  inviteStaff,
  type SignedUpOrg,
  signupOrg,
  type TestApp,
} from './helpers/app';
import { createCase } from './helpers/pipeline';

const API = '/api/v1';
const AUSTRALIA = STARTER_CHECKLISTS.find((c) => c.destinationCountry === 'AU')!;

describe('Documents (e2e)', () => {
  let t: TestApp;
  let org: SignedUpOrg;
  let caseId: string;
  let checklistId: string;
  const orgId = () => org.body.user.organization.id;

  const requirement = async (type: string) => {
    const res = await t.http
      .get(`${API}/cases/${caseId}/documents`)
      .set(auth(org.token))
      .expect(200);
    return res.body.requirements.find((r: { documentType: string }) => r.documentType === type);
  };

  /** Steps 1-3 of an upload: get the URL, "PUT" the bytes, confirm. */
  const upload = async (
    body: Record<string, unknown>,
    opts: { actualSize?: number; expiresOn?: string; token?: string } = {},
  ) => {
    const token = opts.token ?? org.token;
    const res = await t.http
      .post(`${API}/cases/${caseId}/documents/upload-url`)
      .set(auth(token))
      .send({ fileName: 'scan.pdf', contentType: 'application/pdf', sizeBytes: 4096, ...body })
      .expect(201);
    const key = MemoryStorageService.keyFromUrl(res.body.upload.url);
    t.storage.simulateUpload(
      key,
      opts.actualSize ?? (body.sizeBytes as number) ?? 4096,
      'application/pdf',
    );
    const confirm = await t.http
      .post(`${API}/documents/${res.body.document.id}/confirm`)
      .set(auth(token))
      .send(opts.expiresOn ? { expiresOn: opts.expiresOn } : {});
    return { requested: res, confirm, key };
  };

  beforeAll(async () => {
    t = await createTestApp();
    org = await signupOrg(t, 'Sagarmatha Education');
    caseId = (await createCase(t, org)).caseId;
    const created = await t.http
      .post(`${API}/checklist-templates`)
      .set(auth(org.token))
      .send(AUSTRALIA)
      .expect(201);
    checklistId = created.body.id;
  });
  afterAll(() => t.close());

  describe('checklists', () => {
    it('copies a destination checklist onto the case, once', async () => {
      const first = await t.http
        .post(`${API}/cases/${caseId}/checklist`)
        .set(auth(org.token))
        .send({ templateId: checklistId })
        .expect(200);
      expect(first.body.added).toBe(AUSTRALIA.items.length);

      const again = await t.http
        .post(`${API}/cases/${caseId}/checklist`)
        .set(auth(org.token))
        .send({ templateId: checklistId })
        .expect(200);
      expect(again.body.added).toBe(0);

      expect(await requirement('PASSPORT')).toMatchObject({
        status: 'PENDING',
        requiresExpiry: true,
      });
    });

    it('is managed by document officers, not counsellors', async () => {
      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await t.http
        .post(`${API}/checklist-templates`)
        .set(auth(counsellor.token))
        .send(AUSTRALIA)
        .expect(403);
      const officer = await inviteStaff(t, org, 'DOC_OFFICER');
      await t.http
        .post(`${API}/checklist-templates`)
        .set(auth(officer.token))
        .send({ ...AUSTRALIA, name: 'Australia (officer copy)' })
        .expect(201);
    });
  });

  describe('presigned uploads', () => {
    it('validates the file type and size before signing', async () => {
      for (const body of [
        { contentType: 'application/x-msdownload', fileName: 'virus.exe' },
        { contentType: 'text/html', fileName: 'page.html' },
        { sizeBytes: MAX_UPLOAD_BYTES + 1 },
        { sizeBytes: 0 },
      ]) {
        await t.http
          .post(`${API}/cases/${caseId}/documents/upload-url`)
          .set(auth(org.token))
          .send({
            documentType: 'CV',
            fileName: 'cv.pdf',
            contentType: 'application/pdf',
            sizeBytes: 1000,
            ...body,
          })
          .expect(400);
      }
    });

    it("signs a short-lived URL for a key the server chose, inside the case's folder", async () => {
      const res = await t.http
        .post(`${API}/cases/${caseId}/documents/upload-url`)
        .set(auth(org.token))
        .send({
          documentType: 'CV',
          fileName: '../../etc/passwd.pdf',
          contentType: 'application/pdf',
          sizeBytes: 1000,
        })
        .expect(201);
      const key = MemoryStorageService.keyFromUrl(res.body.upload.url);
      expect(key).toBe(`org/${orgId()}/cases/${caseId}/documents/${res.body.document.id}.pdf`);
      expect(
        Number(
          new URL(res.body.upload.url.replace('memory:', 'http:')).searchParams.get('expires'),
        ),
      ).toBeLessThanOrEqual(600);
      expect(new Date(res.body.upload.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(
        600_000,
      );
      expect(res.body.upload.headers).toEqual({ 'Content-Type': 'application/pdf' });
      expect(res.body.document.status).toBe('PENDING');
    });

    it('only confirms an upload that really arrived, with the declared size', async () => {
      const res = await t.http
        .post(`${API}/cases/${caseId}/documents/upload-url`)
        .set(auth(org.token))
        .send({
          documentType: 'SOP',
          fileName: 'sop.pdf',
          contentType: 'application/pdf',
          sizeBytes: 5000,
        })
        .expect(201);
      const id = res.body.document.id;

      const missing = await t.http
        .post(`${API}/documents/${id}/confirm`)
        .set(auth(org.token))
        .send({})
        .expect(409);
      expect(missing.body.code).toBe('UPLOAD_NOT_FOUND');

      t.storage.simulateUpload(
        MemoryStorageService.keyFromUrl(res.body.upload.url),
        9_999_999,
        'application/pdf',
      );
      const mismatch = await t.http
        .post(`${API}/documents/${id}/confirm`)
        .set(auth(org.token))
        .send({})
        .expect(422);
      expect(mismatch.body.code).toBe('UPLOAD_MISMATCH');
    });

    it('marks the requirement uploaded, and needs an expiry date for passports', async () => {
      const passport = await requirement('PASSPORT');
      const noExpiry = await upload({ requirementId: passport.id, documentType: 'PASSPORT' });
      expect(noExpiry.confirm.status).toBe(422);
      expect(noExpiry.confirm.body.code).toBe('EXPIRY_REQUIRED');

      const ok = await upload(
        { requirementId: passport.id, documentType: 'PASSPORT' },
        { expiresOn: '2031-05-01' },
      );
      expect(ok.confirm.status).toBe(200);
      expect(ok.confirm.body).toMatchObject({
        status: 'UPLOADED',
        expiresOn: '2031-05-01T00:00:00.000Z',
      });
      expect((await requirement('PASSPORT')).status).toBe('UPLOADED');
    });
  });

  describe('review', () => {
    it('verifies and rejects, and the requirement follows the latest file', async () => {
      const req = await requirement('CHARACTER_CERTIFICATE');
      const { confirm } = await upload({
        requirementId: req.id,
        documentType: 'CHARACTER_CERTIFICATE',
      });
      const id = confirm.body.id;

      const counsellor = await inviteStaff(t, org, 'COUNSELLOR');
      await t.http
        .post(`${API}/documents/${id}/verify`)
        .set(auth(counsellor.token))
        .send({})
        .expect(403);

      const officer = await inviteStaff(t, org, 'DOC_OFFICER');
      const verified = await t.http
        .post(`${API}/documents/${id}/verify`)
        .set(auth(officer.token))
        .send({})
        .expect(200);
      expect(verified.body).toMatchObject({
        status: 'VERIFIED',
        verifiedBy: { id: officer.userId },
      });
      expect((await requirement('CHARACTER_CERTIFICATE')).status).toBe('VERIFIED');

      const rejected = await t.http
        .post(`${API}/documents/${id}/reject`)
        .set(auth(officer.token))
        .send({ reason: 'Stamp is not readable' })
        .expect(200);
      expect(rejected.body).toMatchObject({
        status: 'REJECTED',
        rejectionReason: 'Stamp is not readable',
      });
      expect((await requirement('CHARACTER_CERTIFICATE')).status).toBe('REJECTED');

      // The student uploads a better scan: the requirement moves on.
      await upload({ requirementId: req.id, documentType: 'CHARACTER_CERTIFICATE' });
      expect((await requirement('CHARACTER_CERTIFICATE')).status).toBe('UPLOADED');
    });

    it('hands out download URLs for confirmed files only', async () => {
      const { confirm, key } = await upload({ documentType: 'CV' });
      const url = await t.http
        .get(`${API}/documents/${confirm.body.id}/download-url`)
        .set(auth(org.token))
        .expect(200);
      expect(MemoryStorageService.keyFromUrl(url.body.url)).toBe(key);

      const pending = await t.http
        .post(`${API}/cases/${caseId}/documents/upload-url`)
        .set(auth(org.token))
        .send({
          documentType: 'CV',
          fileName: 'x.pdf',
          contentType: 'application/pdf',
          sizeBytes: 10,
        })
        .expect(201);
      await t.http
        .get(`${API}/documents/${pending.body.document.id}/download-url`)
        .set(auth(org.token))
        .expect(404);
    });

    it('lists the verification queue and documents expiring soon', async () => {
      const queue = await t.http
        .get(`${API}/documents?status=UPLOADED`)
        .set(auth(org.token))
        .expect(200);
      expect(queue.body.total).toBeGreaterThan(0);
      expect(queue.body.items.every((d: { status: string }) => d.status === 'UPLOADED')).toBe(true);

      const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
      const bank = await requirement('BANK_BALANCE_CERTIFICATE');
      await upload(
        { requirementId: bank.id, documentType: 'BANK_BALANCE_CERTIFICATE' },
        { expiresOn: soon },
      );

      const expiring = await t.http
        .get(`${API}/documents?expiringWithinDays=30`)
        .set(auth(org.token))
        .expect(200);
      const types = expiring.body.items.map((d: { documentType: string }) => d.documentType);
      expect(types).toContain('BANK_BALANCE_CERTIFICATE');
      expect(types).not.toContain('PASSPORT'); // expires in 2031
    });
  });
});
