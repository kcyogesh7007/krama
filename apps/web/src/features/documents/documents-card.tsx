import { documentTypeLabel, DOCUMENT_TYPES } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, Download, FileWarning, Upload, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan, useUser } from '../../lib/auth';
import { formatBytes, formatDate } from '../../lib/format';
import { errorMessage } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';
import type {
  CaseDetail,
  CaseDocument,
  CaseDocuments,
  ChecklistTemplate,
  DocumentRequirement,
  DocumentStatus,
} from '../../lib/types';
import { ACCEPT_ATTRIBUTE, openPresigned, UploadError, uploadCaseDocument } from '../../lib/upload';
import { ReasonDialog } from '../payments/finance-card';

export const DOCUMENT_TONE: Record<DocumentStatus, 'neutral' | 'warning' | 'success' | 'danger'> = {
  PENDING: 'neutral',
  UPLOADED: 'warning',
  VERIFIED: 'success',
  REJECTED: 'danger',
};

const StatusIcon = ({ status }: { status: DocumentStatus }) =>
  status === 'VERIFIED' ? (
    <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
  ) : status === 'REJECTED' ? (
    <XCircle className="size-4 text-danger" aria-hidden="true" />
  ) : status === 'UPLOADED' ? (
    <FileWarning className="size-4 text-warning" aria-hidden="true" />
  ) : (
    <Circle className="size-4 text-subtle" aria-hidden="true" />
  );

type Dialog =
  | { kind: 'upload'; requirement: DocumentRequirement | null }
  | { kind: 'verify'; document: CaseDocument; requiresExpiry: boolean }
  | { kind: 'reject'; document: CaseDocument };

export function DocumentsCard({ kase }: { kase: CaseDetail }) {
  const { t } = useTranslation();
  const user = useUser();
  const canWrite =
    useCan('document.write') && (user.role !== 'COUNSELLOR' || kase.counsellorId === user.id);
  const canVerify = useCan('document.verify');
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [checklistId, setChecklistId] = useState('');

  const docs = useQuery({
    queryKey: queryKeys.caseDocuments(kase.id),
    queryFn: () => api<CaseDocuments>(`/cases/${kase.id}/documents`),
  });
  const checklists = useQuery({
    queryKey: queryKeys.checklists,
    queryFn: () => api<ChecklistTemplate[]>('/checklist-templates'),
    enabled: canWrite,
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.caseDocuments(kase.id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.documents }),
    ]);

  const apply = useMutation({
    mutationFn: () =>
      api(`/cases/${kase.id}/checklist`, { method: 'POST', body: { templateId: checklistId } }),
    onSuccess: async () => {
      setChecklistId('');
      await refresh();
    },
  });
  const download = useMutation({
    mutationFn: (id: string) => openPresigned(`/documents/${id}/download-url`),
  });

  if (docs.isPending)
    return (
      <Card>
        <LoadingState />
      </Card>
    );
  if (docs.isError)
    return (
      <Card>
        <ErrorState onRetry={() => void docs.refetch()} />
      </Card>
    );
  const { requirements, otherDocuments } = docs.data;
  const done = requirements.filter((r) => r.status === 'VERIFIED').length;
  // Suggest this destination's checklists first.
  const options = [...(checklists.data ?? [])].sort(
    (a, b) =>
      Number(b.destinationCountry === kase.destinationCountry) -
      Number(a.destinationCountry === kase.destinationCountry),
  );

  const fileRow = (d: CaseDocument, requiresExpiry: boolean, typeLabel?: string) => (
    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-1 pl-6 text-xs">
      <span className="min-w-0 truncate text-muted">
        {typeLabel && <span className="text-ink">{typeLabel}: </span>}
        {d.fileName} · {formatBytes(d.sizeBytes)} · {formatDate(d.uploadedAt)}
        {d.expiresOn && ` · ${t('documents.expires', { date: formatDate(d.expiresOn) })}`}
        {d.status === 'REJECTED' && d.rejectionReason && (
          <span className="text-danger-ink"> · {d.rejectionReason}</span>
        )}
      </span>
      <span className="flex items-center gap-1">
        <Badge tone={DOCUMENT_TONE[d.status]}>{t(`documentStatus.${d.status}`)}</Badge>
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('documents.download')}
          onClick={() => download.mutate(d.id)}
        >
          <Download className="size-4" aria-hidden="true" />
        </Button>
        {canVerify && d.status !== 'VERIFIED' && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDialog({ kind: 'verify', document: d, requiresExpiry })}
          >
            {t('documents.verify')}
          </Button>
        )}
        {canVerify && d.status !== 'REJECTED' && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDialog({ kind: 'reject', document: d })}
          >
            {t('documents.reject')}
          </Button>
        )}
      </span>
    </li>
  );

  return (
    <Card>
      <CardHeader
        title={t('documents.cardTitle')}
        description={
          requirements.length
            ? t('documents.progress', { done, total: requirements.length })
            : undefined
        }
        actions={
          canWrite && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setDialog({ kind: 'upload', requirement: null })}
            >
              <Upload className="size-4" aria-hidden="true" />
              {t('documents.uploadOther')}
            </Button>
          )
        }
      />
      <div className="space-y-4 p-5 text-sm">
        <FormError message={errorMessage(apply.error ?? download.error, t)} />
        {canWrite && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (checklistId) apply.mutate();
            }}
          >
            <Field label={t('documents.applyChecklist')} className="min-w-56 flex-1">
              {(a) => (
                <Select {...a} value={checklistId} onChange={(e) => setChecklistId(e.target.value)}>
                  <option value="">
                    {options.length ? t('documents.chooseChecklist') : t('documents.noChecklists')}
                  </option>
                  {options.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.destinationCountry} · {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button
              type="submit"
              variant="secondary"
              loading={apply.isPending}
              disabled={!checklistId}
            >
              {t('documents.apply')}
            </Button>
          </form>
        )}

        {requirements.length === 0 && otherDocuments.length === 0 ? (
          <p className="text-muted">{t('documents.none')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {requirements.map((r) => (
              <li key={r.id} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <StatusIcon status={r.status} />
                    <span className="truncate text-ink">{r.label}</span>
                    {!r.required && (
                      <span className="text-xs text-subtle">({t('common.optional')})</span>
                    )}
                    <span className="sr-only">{t(`documentStatus.${r.status}`)}</span>
                  </span>
                  {canWrite && r.status !== 'VERIFIED' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDialog({ kind: 'upload', requirement: r })}
                    >
                      <Upload className="size-4" aria-hidden="true" />
                      {r.documents.length ? t('documents.uploadAgain') : t('documents.upload')}
                    </Button>
                  )}
                </div>
                {r.documents.length > 0 && (
                  <ul>{r.documents.map((d) => fileRow(d, r.requiresExpiry))}</ul>
                )}
              </li>
            ))}
            {otherDocuments.length > 0 && (
              <li className="py-2">
                <p className="text-xs font-medium text-subtle">{t('documents.other')}</p>
                <ul>
                  {otherDocuments.map((d) => fileRow(d, false, documentTypeLabel(d.documentType)))}
                </ul>
              </li>
            )}
          </ul>
        )}
      </div>

      {dialog?.kind === 'upload' && (
        <UploadDialog
          caseId={kase.id}
          requirement={dialog.requirement}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
      {dialog?.kind === 'verify' && (
        <VerifyDialog
          document={dialog.document}
          requiresExpiry={dialog.requiresExpiry}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
      {dialog?.kind === 'reject' && (
        <ReasonDialog
          title={t('documents.rejectTitle', { file: dialog.document.fileName })}
          hint={t('documents.rejectHint')}
          action={t('documents.reject')}
          path={`/documents/${dialog.document.id}/reject`}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
    </Card>
  );
}

function UploadDialog({
  caseId,
  requirement,
  onClose,
  onDone,
}: {
  caseId: string;
  requirement: DocumentRequirement | null;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [documentType, setType] = useState(requirement?.documentType ?? 'OTHER');
  const [expiresOn, setExpiry] = useState('');
  const needsExpiry = !!requirement?.requiresExpiry;

  const upload = useMutation({
    mutationFn: () =>
      uploadCaseDocument(caseId, file!, {
        requirementId: requirement?.id ?? null,
        documentType,
        expiresOn: expiresOn || null,
      }),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  const error =
    upload.error instanceof UploadError
      ? t(`documents.uploadError.${upload.error.reason}`)
      : errorMessage(upload.error, t);

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={
        requirement
          ? t('documents.uploadTitle', { label: requirement.label })
          : t('documents.uploadOther')
      }
      description={t('documents.uploadHint')}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (file && (!needsExpiry || expiresOn)) upload.mutate();
        }}
      >
        <FormError message={error} />
        {!requirement && (
          <Field label={t('documents.type')}>
            {(a) => (
              <Select {...a} value={documentType} onChange={(e) => setType(e.target.value)}>
                {Object.entries(DOCUMENT_TYPES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t('documents.file')}>
          {(a) => (
            <input
              {...a}
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              className="block w-full text-sm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          )}
        </Field>
        <Field label={t('documents.expiryDate')} optional={!needsExpiry}>
          {(a) => (
            <Input
              {...a}
              type="date"
              required={needsExpiry}
              value={expiresOn}
              onChange={(e) => setExpiry(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={upload.isPending}
            disabled={!file || (needsExpiry && !expiresOn)}
          >
            {t('documents.upload')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VerifyDialog({
  document,
  requiresExpiry,
  onClose,
  onDone,
}: {
  document: CaseDocument;
  requiresExpiry: boolean;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [expiresOn, setExpiry] = useState(document.expiresOn?.slice(0, 10) ?? '');
  const verify = useMutation({
    mutationFn: () =>
      api(`/documents/${document.id}/verify`, {
        method: 'POST',
        body: { expiresOn: expiresOn || null },
      }),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('documents.verifyTitle', { file: document.fileName })}
      description={t('documents.verifyHint')}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!requiresExpiry || expiresOn) verify.mutate();
        }}
      >
        <FormError message={errorMessage(verify.error, t)} />
        <Field label={t('documents.expiryDate')} optional={!requiresExpiry}>
          {(a) => (
            <Input
              {...a}
              type="date"
              required={requiresExpiry}
              value={expiresOn}
              onChange={(e) => setExpiry(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={verify.isPending} disabled={requiresExpiry && !expiresOn}>
            {t('documents.verify')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
