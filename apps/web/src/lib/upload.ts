import { MAX_UPLOAD_BYTES, UPLOAD_CONTENT_TYPE_LIST, type UploadContentType } from '@krama/shared';
import { api } from './api';
import type { CaseDocument, PresignedUrl } from './types';

export class UploadError extends Error {
  constructor(readonly reason: 'type' | 'size' | 'transfer') {
    super(reason);
    this.name = 'UploadError';
  }
}

/** What the <input type="file"> accepts. The API checks again; this just saves a round trip. */
export const ACCEPT_ATTRIBUTE = UPLOAD_CONTENT_TYPE_LIST.join(',');

export function checkFile(file: File): UploadError | null {
  if (!(UPLOAD_CONTENT_TYPE_LIST as readonly string[]).includes(file.type)) {
    return new UploadError('type');
  }
  if (file.size > MAX_UPLOAD_BYTES || file.size === 0) return new UploadError('size');
  return null;
}

type PresignResponse = {
  document: CaseDocument;
  upload: { url: string; method: 'PUT'; headers: Record<string, string> };
};

/**
 * Uploads a file without it ever passing through the API:
 *  1. ask the API for a presigned PUT URL (it checks type and size),
 *  2. PUT the bytes straight to storage,
 *  3. ask the API to confirm (it checks the stored size and type).
 * Staff and portal uploads differ only in the two API paths.
 */
async function presignedUpload(
  file: File,
  paths: { request: string; confirm: (documentId: string) => string },
  body: Record<string, unknown>,
  expiresOn?: string | null,
): Promise<CaseDocument> {
  const problem = checkFile(file);
  if (problem) throw problem;

  const { document, upload } = await api<PresignResponse>(paths.request, {
    method: 'POST',
    body: {
      ...body,
      fileName: file.name,
      contentType: file.type as UploadContentType,
      sizeBytes: file.size,
    },
  });

  const put = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body: file,
  });
  if (!put.ok) throw new UploadError('transfer');

  return api<CaseDocument>(paths.confirm(document.id), {
    method: 'POST',
    body: { expiresOn: expiresOn || null },
  });
}

export function uploadCaseDocument(
  caseId: string,
  file: File,
  opts: { requirementId?: string | null; documentType: string; expiresOn?: string | null },
): Promise<CaseDocument> {
  return presignedUpload(
    file,
    {
      request: `/cases/${caseId}/documents/upload-url`,
      confirm: (id) => `/documents/${id}/confirm`,
    },
    { requirementId: opts.requirementId ?? null, documentType: opts.documentType },
    opts.expiresOn,
  );
}

/** A student uploading a document their consultancy asked for. */
export function uploadPortalDocument(
  caseId: string,
  file: File,
  opts: { requirementId: string; expiresOn?: string | null },
): Promise<CaseDocument> {
  return presignedUpload(
    file,
    {
      request: `/portal/cases/${caseId}/documents/upload-url`,
      confirm: (id) => `/portal/documents/${id}/confirm`,
    },
    { requirementId: opts.requirementId },
    opts.expiresOn,
  );
}

/**
 * Opens a presigned URL (PDF, receipt, document) in a new tab. The tab is opened first, inside
 * the click, so pop-up blockers allow it; the URL arrives a moment later.
 */
export async function openPresigned(path: string): Promise<void> {
  const tab = window.open('', '_blank');
  try {
    const { url } = await api<PresignedUrl>(path);
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.location.href = url;
    }
  } catch (err) {
    tab?.close();
    throw err;
  }
}
