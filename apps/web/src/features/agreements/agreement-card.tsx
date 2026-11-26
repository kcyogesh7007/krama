import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSignature, FileText, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { MoneyInput } from '../../components/ui/money-input';
import { LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import { useCan, useUser } from '../../lib/auth';
import { formatBsDate, formatDate, formatDateTime, formatMoney } from '../../lib/format';
import { errorMessage } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';
import type {
  AgreementDetail,
  AgreementStatus,
  AgreementTemplate,
  AgreementTemplateListItem,
  CaseDetail,
} from '../../lib/types';
import { ACCEPT_ATTRIBUTE, openPresigned, UploadError, uploadCaseDocument } from '../../lib/upload';

const textarea =
  'block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none';

export const AGREEMENT_TONE: Record<
  AgreementStatus,
  'success' | 'warning' | 'neutral' | 'primary'
> = {
  DRAFT: 'neutral',
  SENT: 'warning',
  ACKNOWLEDGED: 'success',
  VOID: 'neutral',
};

/** Who may change this case's agreement: same rule as the API (counsellors only their own cases). */
function useCanWriteAgreement(kase: CaseDetail) {
  const user = useUser();
  const canWrite = useCan('agreement.write');
  return canWrite && (user.role !== 'COUNSELLOR' || kase.counsellorId === user.id);
}

type Dialog = 'create' | 'edit' | 'send' | 'void' | 'signed' | null;

export function AgreementCard({ kase }: { kase: CaseDetail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canWrite = useCanWriteAgreement(kase);
  const canVoid = useCan('agreement.void');
  const [dialog, setDialog] = useState<Dialog>(null);
  const live = kase.agreements.find((a) => a.status !== 'VOID');
  const voided = kase.agreements.filter((a) => a.status === 'VOID');

  const detail = useQuery({
    queryKey: queryKeys.agreement(live?.id ?? ''),
    queryFn: () => api<AgreementDetail>(`/agreements/${live!.id}`),
    enabled: !!live,
  });
  const a = detail.data;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.case(kase.id) });
    if (live) await queryClient.invalidateQueries({ queryKey: queryKeys.agreement(live.id) });
  };
  const resend = useMutation({
    mutationFn: () => api(`/agreements/${a!.id}/resend-link`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const pdf = useMutation({ mutationFn: (path: string) => openPresigned(path) });
  const actionError = errorMessage(resend.error ?? pdf.error, t);

  return (
    <Card>
      <CardHeader
        title={t('cases.agreement')}
        actions={
          a && <Badge tone={AGREEMENT_TONE[a.status]}>{t(`agreementStatus.${a.status}`)}</Badge>
        }
      />
      <div className="space-y-4 p-5 text-sm">
        {!live && (
          <div className="space-y-3">
            <div className="flex gap-3">
              <FileSignature className="size-5 shrink-0 text-warning" aria-hidden="true" />
              <p className="text-muted">{t('cases.agreementNone')}</p>
            </div>
            {canWrite && (
              <Button size="sm" onClick={() => setDialog('create')}>
                <Plus className="size-4" aria-hidden="true" />
                {voided.length ? t('agreements.newVersion') : t('agreements.create')}
              </Button>
            )}
          </div>
        )}

        {live && detail.isPending && <LoadingState />}

        {a && (
          <>
            <div>
              <p className="text-ink">
                {t('cases.agreementVersion', { version: a.version })} · {a.template.name}
              </p>
              <ul className="mt-2 space-y-1">
                {a.feeItems.map((f) => (
                  <li key={f.id} className="flex justify-between gap-2 text-muted">
                    <span>
                      {f.label}
                      {!f.refundable && (
                        <span className="ml-1 text-xs text-subtle">
                          ({t('agreements.nonRefundable')})
                        </span>
                      )}
                    </span>
                    <span className="tabular">{formatMoney(f.amountPaisa)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-2 border-t border-border pt-1 font-medium text-ink">
                  <span>{t('agreements.total')}</span>
                  <span className="tabular">{formatMoney(a.totalFeePaisa)}</span>
                </li>
              </ul>
            </div>

            {a.status === 'SENT' && (
              <p className="text-muted">
                {t('agreements.sentOn', { date: formatDateTime(a.sentAt) })}{' '}
                {a.linkActive && a.ackTokenExpiresAt
                  ? t('agreements.linkUntil', { date: formatDate(a.ackTokenExpiresAt) })
                  : t('agreements.noLink')}
              </p>
            )}
            {a.status === 'ACKNOWLEDGED' && (
              <p className="text-success-ink">
                {t(
                  a.acknowledgementMethod === 'SIGNED_COPY_UPLOAD'
                    ? 'agreements.acknowledgedPaper'
                    : 'agreements.acknowledgedOnline',
                  { date: formatDateTime(a.acknowledgedAt), bs: formatBsDate(a.acknowledgedAt) },
                )}
              </p>
            )}

            <FormError message={actionError} />
            <div className="flex flex-wrap gap-2">
              {a.status === 'DRAFT' && canWrite && (
                <>
                  <Button size="sm" onClick={() => setDialog('send')}>
                    {t('agreements.send')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setDialog('edit')}>
                    {t('common.edit')}
                  </Button>
                </>
              )}
              {a.pdfKey && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pdf.isPending}
                  onClick={() => pdf.mutate(`/agreements/${a.id}/pdf-url`)}
                >
                  <FileText className="size-4" aria-hidden="true" />
                  {t('agreements.viewPdf')}
                </Button>
              )}
              {a.signedCopyKey && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => pdf.mutate(`/agreements/${a.id}/signed-copy-url`)}
                >
                  {t('agreements.viewSignedCopy')}
                </Button>
              )}
              {a.status === 'SENT' && canWrite && (
                <>
                  {a.case.student.email && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={resend.isPending}
                      onClick={() => resend.mutate()}
                    >
                      {t('agreements.resend')}
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setDialog('signed')}>
                    {t('agreements.recordSigned')}
                  </Button>
                </>
              )}
              {((a.status === 'DRAFT' && canWrite) ||
                (a.status !== 'DRAFT' && canVoid && canWrite)) && (
                <Button size="sm" variant="danger" onClick={() => setDialog('void')}>
                  {a.status === 'DRAFT' ? t('agreements.discard') : t('agreements.void')}
                </Button>
              )}
            </div>
            {resend.isSuccess && <p className="text-success-ink">{t('agreements.resent')}</p>}
          </>
        )}

        {voided.length > 0 && (
          <div className="border-t border-border pt-3">
            <p className="mb-1 text-xs font-medium text-subtle">{t('agreements.previous')}</p>
            <ul className="space-y-1 text-xs text-muted">
              {voided.map((v) => (
                <li key={v.id} className="flex justify-between">
                  <span>{t('cases.agreementVersion', { version: v.version })}</span>
                  <span>
                    {t('agreementStatus.VOID')} {formatDate(v.voidedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {(dialog === 'create' || (dialog === 'edit' && a)) && (
        <AgreementEditor
          caseId={kase.id}
          existing={dialog === 'edit' ? a : undefined}
          onClose={() => setDialog(null)}
          onSaved={refresh}
        />
      )}
      {dialog === 'send' && a && (
        <SendDialog agreement={a} onClose={() => setDialog(null)} onDone={refresh} />
      )}
      {dialog === 'void' && a && (
        <VoidDialog agreement={a} onClose={() => setDialog(null)} onDone={refresh} />
      )}
      {dialog === 'signed' && a && (
        <SignedCopyDialog agreement={a} onClose={() => setDialog(null)} onDone={refresh} />
      )}
    </Card>
  );
}

// ───────────── Editor ─────────────

interface FeeRow {
  key: number;
  label: string;
  amountPaisa: number | null;
  refundable: boolean;
}

let rowKey = 0;
const newRow = (label = '', amountPaisa: number | null = null, refundable = true): FeeRow => ({
  key: ++rowKey,
  label,
  amountPaisa,
  refundable,
});

function AgreementEditor({
  caseId,
  existing,
  onClose,
  onSaved,
}: {
  caseId: string;
  existing?: AgreementDetail;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const templates = useQuery({
    queryKey: queryKeys.agreementTemplates,
    queryFn: () => api<AgreementTemplateListItem[]>('/agreement-templates'),
    enabled: !existing,
  });
  const [templateId, setTemplateId] = useState(existing?.templateId ?? '');
  const [rows, setRows] = useState<FeeRow[]>(
    existing
      ? existing.feeItems.map((f) => newRow(f.label, f.amountPaisa, f.refundable))
      : [newRow(t('agreements.defaultFeeLabel'))],
  );
  const [terms, setTerms] = useState({
    refundPolicy: existing?.refundPolicy ?? '',
    admissionConditions: existing?.admissionConditions ?? '',
    scholarshipTerms: existing?.scholarshipTerms ?? '',
  });
  const [checked, setChecked] = useState(false);

  const pickTemplate = async (id: string) => {
    setTemplateId(id);
    if (!id) return;
    const tpl = await api<AgreementTemplate>(`/agreement-templates/${id}`);
    setTerms({
      refundPolicy: tpl.defaultRefundPolicy,
      admissionConditions: tpl.defaultAdmissionConditions,
      scholarshipTerms: tpl.defaultScholarshipTerms,
    });
  };

  const total = rows.reduce((s, r) => s + (r.amountPaisa ?? 0), 0);
  const rowsValid = rows.length > 0 && rows.every((r) => r.label.trim() && r.amountPaisa !== null);
  const termsValid = Object.values(terms).every((v) => v.trim());

  const save = useMutation({
    mutationFn: () => {
      const feeItems = rows.map((r) => ({
        label: r.label.trim(),
        amountPaisa: r.amountPaisa!,
        refundable: r.refundable,
      }));
      return existing
        ? api(`/agreements/${existing.id}`, { method: 'PATCH', body: { feeItems, ...terms } })
        : api(`/cases/${caseId}/agreements`, {
            method: 'POST',
            body: { templateId, feeItems, ...terms },
          });
    },
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });

  const update = (key: number, patch: Partial<FeeRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const noTemplates = !existing && templates.data?.length === 0;

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(o) => !o && onClose()}
      title={existing ? t('agreements.editTitle') : t('agreements.createTitle')}
      description={t('agreements.editorHint')}
    >
      {noTemplates ? (
        <div className="space-y-3 text-sm">
          <p className="text-muted">{t('agreements.noTemplates')}</p>
          <Link to="/settings/agreements" className="font-medium text-primary hover:underline">
            {t('agreements.goToTemplates')}
          </Link>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            setChecked(true);
            if ((existing || templateId) && rowsValid && termsValid) save.mutate();
          }}
        >
          <FormError message={errorMessage(save.error, t)} />
          {!existing && (
            <Field
              label={t('agreements.template')}
              error={checked && !templateId ? t('common.required') : undefined}
            >
              {(a) => (
                <Select
                  {...a}
                  value={templateId}
                  onChange={(e) => void pickTemplate(e.target.value)}
                >
                  <option value="">{t('agreements.chooseTemplate')}</option>
                  {templates.data?.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} (v{tpl.version})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">{t('agreements.fees')}</legend>
            <div className="space-y-2">
              {rows.map((r, i) => (
                <div
                  key={r.key}
                  className="grid grid-cols-[1fr_10rem_auto_auto] items-center gap-2"
                >
                  <Input
                    aria-label={t('agreements.feeLabel', { n: i + 1 })}
                    value={r.label}
                    aria-invalid={checked && !r.label.trim() ? true : undefined}
                    onChange={(e) => update(r.key, { label: e.target.value })}
                  />
                  <MoneyInput
                    aria-label={t('agreements.feeAmount', { n: i + 1 })}
                    value={r.amountPaisa}
                    aria-invalid={checked && r.amountPaisa === null ? true : undefined}
                    onChange={(amountPaisa) => update(r.key, { amountPaisa })}
                  />
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={r.refundable}
                      onChange={(e) => update(r.key, { refundable: e.target.checked })}
                    />
                    {t('agreements.refundable')}
                  </label>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('agreements.removeFee', { n: i + 1 })}
                    disabled={rows.length === 1}
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between">
              <Button variant="ghost" size="sm" onClick={() => setRows((rs) => [...rs, newRow()])}>
                <Plus className="size-4" aria-hidden="true" />
                {t('agreements.addFee')}
              </Button>
              <p className="tabular text-sm font-medium text-ink">
                {t('agreements.total')}: {formatMoney(total)}
              </p>
            </div>
            {checked && !rowsValid && (
              <p className="mt-1 text-sm text-danger-ink">{t('agreements.feesInvalid')}</p>
            )}
          </fieldset>

          {(
            [
              ['admissionConditions', 'agreements.admissionConditions'],
              ['scholarshipTerms', 'agreements.scholarshipTerms'],
              ['refundPolicy', 'agreements.refundPolicy'],
            ] as const
          ).map(([key, label]) => (
            <Field
              key={key}
              label={t(label)}
              error={checked && !terms[key].trim() ? t('common.required') : undefined}
            >
              {(a) => (
                <textarea
                  {...a}
                  rows={4}
                  className={textarea}
                  value={terms[key]}
                  onChange={(e) => setTerms((s) => ({ ...s, [key]: e.target.value }))}
                />
              )}
            </Field>
          ))}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={save.isPending}>
              {existing ? t('common.save') : t('agreements.saveDraft')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ───────────── Send / void / signed copy ─────────────

function SendDialog({
  agreement,
  onClose,
  onDone,
}: {
  agreement: AgreementDetail;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const send = useMutation({
    mutationFn: () => api<AgreementDetail>(`/agreements/${agreement.id}/send`, { method: 'POST' }),
    onSuccess: onDone,
  });
  const email = agreement.case.student.email;
  const missingRegistration =
    send.error instanceof ApiError && send.error.code === 'ORG_DETAILS_INCOMPLETE';

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('agreements.sendTitle')}>
      {send.isSuccess ? (
        <div className="space-y-4 text-sm">
          <p className="text-ink">
            {send.data.emailed
              ? t('agreements.sentEmailed', { email })
              : t('agreements.sentNoEmail')}
          </p>
          <div className="flex justify-end">
            <Button onClick={onClose}>{t('common.close')}</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <FormError message={errorMessage(send.error, t)} />
          {missingRegistration && (
            <Link to="/settings/organization" className="font-medium text-primary hover:underline">
              {t('agreements.goToOrganisation')}
            </Link>
          )}
          <p className="text-muted">{t('agreements.sendExplain')}</p>
          <p className="text-ink">
            {email ? t('agreements.sendTo', { email }) : t('agreements.sendNoEmail')}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button loading={send.isPending} onClick={() => send.mutate()}>
              {t('agreements.send')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function VoidDialog({
  agreement,
  onClose,
  onDone,
}: {
  agreement: AgreementDetail;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const voidIt = useMutation({
    mutationFn: () =>
      api(`/agreements/${agreement.id}/void`, { method: 'POST', body: { reason: reason.trim() } }),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  const draft = agreement.status === 'DRAFT';
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={draft ? t('agreements.discardTitle') : t('agreements.voidTitle')}
      description={
        agreement.status === 'ACKNOWLEDGED' ? t('agreements.voidAcknowledgedHint') : undefined
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim()) voidIt.mutate();
        }}
      >
        <FormError message={errorMessage(voidIt.error, t)} />
        <Field label={t('agreements.voidReason')}>
          {(a) => (
            <textarea
              {...a}
              rows={3}
              required
              autoFocus
              className={textarea}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="danger"
            loading={voidIt.isPending}
            disabled={!reason.trim()}
          >
            {draft ? t('agreements.discard') : t('agreements.void')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function SignedCopyDialog({
  agreement,
  onClose,
  onDone,
}: {
  agreement: AgreementDetail;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const record = useMutation({
    mutationFn: async () => {
      const doc = await uploadCaseDocument(agreement.caseId, file!, {
        documentType: 'SIGNED_AGREEMENT',
      });
      await api(`/agreements/${agreement.id}/signed-copy`, {
        method: 'POST',
        body: { documentId: doc.id },
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.caseDocuments(agreement.caseId) });
      await onDone();
      onClose();
    },
  });
  const error =
    record.error instanceof UploadError
      ? t(`documents.uploadError.${record.error.reason}`)
      : errorMessage(record.error, t);

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('agreements.recordSignedTitle')}
      description={t('agreements.recordSignedHint')}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (file) record.mutate();
        }}
      >
        <FormError message={error} />
        <Field label={t('agreements.signedFile')}>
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
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={record.isPending} disabled={!file}>
            {t('agreements.recordSigned')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
