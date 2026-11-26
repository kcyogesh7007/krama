import { requestContext } from '../context/request-context';
import { TenantIsolationError } from '../prisma/tenant.extension';
import { clampExpiry, S3StorageService, storageKeys } from './storage.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';

const storage = new S3StorageService({
  endpoint: 'http://localhost:9000',
  region: 'us-east-1',
  bucket: 'krama',
  accessKeyId: 'test',
  secretAccessKey: 'test-secret',
  forcePathStyle: true,
  createBucket: false,
});

const asOrg = <T>(orgId: string, fn: () => Promise<T>) =>
  requestContext.run({ actorType: 'USER', organizationId: orgId }, fn);

const key = storageKeys.document(ORG, 'case-1', 'doc-1', '.pdf');

describe('presigned URLs (real AWS SDK signer, offline)', () => {
  it('upload URLs expire within 10 minutes, even if asked for longer', async () => {
    const res = await asOrg(ORG, () =>
      storage.presignUpload(key, { contentType: 'application/pdf', sizeBytes: 1234 }, 3600),
    );
    const url = new URL(res.url);
    expect(Number(url.searchParams.get('X-Amz-Expires'))).toBe(600);
    expect(url.pathname).toBe(`/krama/${key}`);
    expect(res.method).toBe('PUT');
  });

  it('signs the content type and length, so a different file is rejected by S3', async () => {
    const res = await asOrg(ORG, () =>
      storage.presignUpload(key, { contentType: 'application/pdf', sizeBytes: 1234 }),
    );
    const signed = new URL(res.url).searchParams.get('X-Amz-SignedHeaders')!.split(';');
    expect(signed).toEqual(expect.arrayContaining(['content-length', 'content-type', 'host']));
    expect(res.headers).toEqual({ 'Content-Type': 'application/pdf' });
  });

  it('download URLs default to 5 minutes and set the file name', async () => {
    const res = await asOrg(ORG, () => storage.presignDownload(key, { fileName: 'Pāsport.pdf' }));
    const url = new URL(res.url);
    expect(Number(url.searchParams.get('X-Amz-Expires'))).toBe(300);
    expect(url.searchParams.get('response-content-disposition')).toBe(
      `attachment; filename="P_sport.pdf"; filename*=UTF-8''P%C4%81sport.pdf`,
    );
  });

  it("refuses to sign another organisation's key", async () => {
    await expect(asOrg(OTHER_ORG, () => storage.presignDownload(key))).rejects.toThrow(
      TenantIsolationError,
    );
    await expect(
      asOrg(OTHER_ORG, () =>
        storage.presignUpload(key, { contentType: 'image/png', sizeBytes: 1 }),
      ),
    ).rejects.toThrow(TenantIsolationError);
  });

  it('refuses path tricks', async () => {
    await expect(
      asOrg(ORG, () => storage.presignDownload(`org/${ORG}/../${OTHER_ORG}/x.pdf`)),
    ).rejects.toThrow(TenantIsolationError);
  });

  it('refuses to sign without a tenant', async () => {
    await expect(storage.presignDownload(key)).rejects.toThrow();
  });

  it('clamps expiry to 1..600 seconds', () => {
    expect(clampExpiry(0)).toBe(1);
    expect(clampExpiry(10_000)).toBe(600);
    expect(clampExpiry()).toBe(300);
  });
});
