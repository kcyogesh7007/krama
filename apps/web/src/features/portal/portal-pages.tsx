import { type CaseStage, emailSchema, type PipelineStage } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, LogOut, Mail, Receipt, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Outlet, useNavigate, useParams, useSearchParams } from 'react-router';
import { StageBadge } from '../../components/stage/stage-badge';
import { StageStepper } from '../../components/stage/stage-stepper';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import { formatBsDate, formatDate, formatIntake, formatMoney } from '../../lib/format';
import { errorMessage } from '../../lib/forms';
import type { DocumentStatus, PaymentMethod, PresignedUrl } from '../../lib/types';
import { ACCEPT_ATTRIBUTE, UploadError, uploadPortalDocument } from '../../lib/upload';
import { AgreementReader, type StudentAgreementView } from '../agreements/public-agreement-page';
import { AuthShell } from '../auth/auth-shell';
import { DOCUMENT_TONE } from '../documents/documents-card';

/** Portal calls never try the staff refresh flow: the portal has its own cookie. */
const portalApi = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, noRetry: true });

const portalKeys = {
  me: ['portal', 'me'] as const,
  case: (id: string) => ['portal', 'case', id] as const,
  agreement: (id: string) => ['portal', 'agreement', id] as const,
};

interface PortalMe {
  student: { firstName: string; lastName: string; email: string | null };
  organization: { name: string; phone: string; email: string };
  cases: {
    id: string;
    caseNumber: string;
    stage: CaseStage;
    destination: string;
    intakeYear: number;
    intakeMonth: number;
  }[];
}

interface PortalCase {
  id: string;
  caseNumber: string;
  stage: CaseStage;
  stageEnteredAt: string;
  destination: string;
  intakeYear: number;
  intakeMonth: number;
  counsellor: { name: string } | null;
  branch: { name: string; phone: string | null; address: string };
  stageEvents: { fromStage: CaseStage | null; toStage: CaseStage; createdAt: string }[];
  agreement: {
    id: string;
    version: number;
    status: 'SENT' | 'ACKNOWLEDGED';
    sentAt: string | null;
    acknowledgedAt: string | null;
    totalFeePaisa: number;
  } | null;
  documents: {
    id: string;
    documentType: string;
    label: string;
    description: string | null;
    required: boolean;
    requiresExpiry: boolean;
    status: DocumentStatus;
    latest: { fileName: string; status: DocumentStatus; rejectionReason: string | null } | null;
  }[];
  payments: {
    id: string;
    receiptNumber: string;
    amountPaisa: number;
    method: PaymentMethod;
    receivedAt: string;
  }[];
  money: {
    agreedPaisa: number;
    receivedPaisa: number;
    refundedPaisa: number;
    outstandingPaisa: number;
  };
}

const isSignedOut = (err: unknown) => err instanceof ApiError && err.status === 401;

// ───────────── sign in ─────────────

export function PortalLoginPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);
  const send = useMutation({
    mutationFn: () =>
      portalApi('/portal/magic-link', { method: 'POST', body: { email: email.trim() } }),
  });

  if (send.isSuccess) {
    return (
      <AuthShell title={t('portal.checkEmailTitle')}>
        <div className="flex gap-3 text-sm">
          <Mail className="size-6 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-muted">{t('portal.checkEmailBody', { email: email.trim() })}</p>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('portal.loginTitle')} description={t('portal.loginBody')}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const ok = emailSchema.safeParse(email).success;
          setInvalid(!ok);
          if (ok) send.mutate();
        }}
      >
        <FormError message={errorMessage(send.error, t)} />
        <Field label={t('fields.email')} error={invalid ? t('portal.emailInvalid') : undefined}>
          {(a) => (
            <Input
              {...a}
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={send.isPending}>
          {t('portal.sendLink')}
        </Button>
      </form>
    </AuthShell>
  );
}

/** Landing page of the emailed link: exchange the token for a session cookie. */
export function PortalAuthPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const token = params.get('token') ?? '';
  const started = useRef(false);
  const exchange = useMutation({
    mutationFn: () => portalApi('/portal/session', { method: 'POST', body: { token } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['portal'] });
      navigate('/portal', { replace: true });
    },
  });
  useEffect(() => {
    // Exactly once: the link is single-use (React may run effects twice in development).
    if (token && !started.current) {
      started.current = true;
      exchange.mutate();
    }
  }, [token, exchange]);

  if (!token || exchange.isError) {
    return (
      <AuthShell title={t('portal.linkProblem')}>
        <p className="text-sm text-muted">
          {exchange.error instanceof ApiError ? exchange.error.message : t('portal.linkMissing')}
        </p>
        <Link
          to="/portal/login"
          className="mt-4 inline-block text-sm font-medium text-primary hover:underline"
        >
          {t('portal.requestNew')}
        </Link>
      </AuthShell>
    );
  }
  return <LoadingState label={t('portal.signingIn')} />;
}

// ───────────── signed-in area ─────────────

export function PortalLayout() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: portalKeys.me,
    queryFn: () => portalApi<PortalMe>('/portal/me'),
    retry: (count, err) => !isSignedOut(err) && count < 2,
  });
  const logout = useMutation({
    mutationFn: () => portalApi('/portal/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.removeQueries({ queryKey: ['portal'] });
      navigate('/portal/login', { replace: true });
    },
  });

  if (me.isPending) return <LoadingState />;
  if (me.isError) {
    return isSignedOut(me.error) ? (
      <Navigate to="/portal/login" replace />
    ) : (
      <ErrorState onRetry={() => void me.refetch()} />
    );
  }

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
          <Link to="/portal" className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="size-7" />
            <span className="text-sm font-semibold text-ink">{me.data.organization.name}</span>
          </Link>
          <div className="flex items-center gap-2 text-sm text-muted">
            <span className="hidden sm:inline">
              {me.data.student.firstName} {me.data.student.lastName}
            </span>
            <Button
              variant="ghost"
              size="sm"
              loading={logout.isPending}
              onClick={() => logout.mutate()}
            >
              <LogOut className="size-4" aria-hidden="true" />
              {t('portal.signOut')}
            </Button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <Outlet />
      </main>
      <footer className="mx-auto max-w-3xl px-4 pb-8 text-xs text-subtle">
        {t('portal.footer', { org: me.data.organization.name, phone: me.data.organization.phone })}
      </footer>
    </div>
  );
}

export function PortalHome() {
  const { t } = useTranslation();
  const me = useQuery({
    queryKey: portalKeys.me,
    queryFn: () => portalApi<PortalMe>('/portal/me'),
  });
  if (!me.data) return <LoadingState />;
  const { cases, student } = me.data;
  if (cases.length === 1) return <Navigate to={`/portal/cases/${cases[0]!.id}`} replace />;
  return (
    <>
      <h1 className="text-xl font-semibold text-ink">
        {t('portal.hello', { name: student.firstName })}
      </h1>
      {cases.length === 0 ? (
        <Card className="p-5 text-sm text-muted">{t('portal.noCases')}</Card>
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {cases.map((c) => (
              <li key={c.id}>
                <Link
                  to={`/portal/cases/${c.id}`}
                  className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-surface"
                >
                  <span>
                    <span className="block text-sm font-medium text-ink">
                      {c.destination} · {formatIntake(c.intakeYear, c.intakeMonth)}
                    </span>
                    <span className="font-mono text-xs text-subtle">{c.caseNumber}</span>
                  </span>
                  <StageBadge stage={c.stage} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export function PortalCasePage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const [uploading, setUploading] = useState<PortalCase['documents'][number] | null>(null);
  const kase = useQuery({
    queryKey: portalKeys.case(id),
    queryFn: () => portalApi<PortalCase>(`/portal/cases/${id}`),
  });
  const open = useMutation({
    mutationFn: async (path: string) => {
      const tab = window.open('', '_blank');
      const { url } = await portalApi<PresignedUrl>(path);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.href = url;
    },
  });

  if (kase.isPending) return <LoadingState />;
  if (kase.isError) return <ErrorState onRetry={() => void kase.refetch()} />;
  const c = kase.data;
  const closed = ['CLOSED_WON', 'CLOSED_LOST', 'VISA_REFUSED'].includes(c.stage);
  const reached = closed
    ? (c.stageEvents.find((e) => e.toStage === c.stage)?.fromStage ?? null)
    : null;
  const todo = c.documents.filter((d) => d.status === 'PENDING' || d.status === 'REJECTED');

  return (
    <>
      <div>
        <p className="font-mono text-xs text-subtle">{c.caseNumber}</p>
        <h1 className="text-xl font-semibold text-ink">
          {c.destination} · {formatIntake(c.intakeYear, c.intakeMonth)}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {c.counsellor
            ? t('portal.counsellor', { name: c.counsellor.name, branch: c.branch.name })
            : c.branch.name}
          {c.branch.phone && ` · ${c.branch.phone}`}
        </p>
      </div>

      <Card className="p-5">
        <StageStepper stage={c.stage} reached={reached as PipelineStage | null} />
      </Card>

      {c.agreement && (
        <Card>
          <CardHeader
            title={t('cases.agreement')}
            actions={
              <Badge tone={c.agreement.status === 'ACKNOWLEDGED' ? 'success' : 'warning'}>
                {c.agreement.status === 'ACKNOWLEDGED'
                  ? t('portal.agreementDone')
                  : t('portal.agreementWaiting')}
              </Badge>
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
            <p className="text-muted">
              {c.agreement.status === 'ACKNOWLEDGED'
                ? t('portal.agreementDoneBody', { date: formatDate(c.agreement.acknowledgedAt) })
                : t('portal.agreementWaitingBody')}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                loading={open.isPending}
                onClick={() => open.mutate(`/portal/agreements/${c.agreement!.id}/pdf-url`)}
              >
                <FileText className="size-4" aria-hidden="true" />
                {t('agreements.viewPdf')}
              </Button>
              {c.agreement.status === 'SENT' && (
                <Link
                  to={`/portal/agreements/${c.agreement.id}`}
                  className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-white hover:bg-primary-hover"
                >
                  {t('portal.readAndConfirm')}
                </Link>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title={t('portal.documentsTitle')}
          description={
            todo.length
              ? t('portal.documentsTodo', { count: todo.length })
              : t('portal.documentsDone')
          }
        />
        {c.documents.length === 0 ? (
          <p className="p-5 text-sm text-muted">{t('portal.noDocuments')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {c.documents.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="text-ink">
                    {d.label}
                    {!d.required && (
                      <span className="ml-1 text-xs text-subtle">({t('common.optional')})</span>
                    )}
                  </p>
                  {d.description && <p className="text-xs text-muted">{d.description}</p>}
                  {d.latest?.status === 'REJECTED' && d.latest.rejectionReason && (
                    <p className="text-xs text-danger-ink">
                      {t('portal.rejectedBecause', { reason: d.latest.rejectionReason })}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={DOCUMENT_TONE[d.status]}>{t(`portal.docStatus.${d.status}`)}</Badge>
                  {d.status !== 'VERIFIED' && (
                    <Button
                      size="sm"
                      variant={d.status === 'UPLOADED' ? 'ghost' : 'secondary'}
                      onClick={() => setUploading(d)}
                    >
                      <Upload className="size-4" aria-hidden="true" />
                      {d.latest ? t('documents.uploadAgain') : t('documents.upload')}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t('portal.paymentsTitle')} />
        <div className="space-y-4 p-5 text-sm">
          {c.agreement && (
            <dl className="grid grid-cols-3 gap-3">
              {(
                [
                  ['payments.agreed', c.money.agreedPaisa],
                  ['payments.received', c.money.receivedPaisa],
                  ['payments.outstanding', c.money.outstandingPaisa],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-md bg-surface px-3 py-2">
                  <dt className="text-xs text-subtle">{t(label)}</dt>
                  <dd className="tabular font-medium text-ink">{formatMoney(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {c.payments.length === 0 ? (
            <p className="text-muted">{t('portal.noPayments')}</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {c.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span>
                    <span className="tabular font-medium text-ink">
                      {formatMoney(p.amountPaisa)}
                    </span>{' '}
                    <span className="text-muted">
                      · {t(`paymentMethods.${p.method}`)} · {formatDate(p.receivedAt)} (
                      {formatBsDate(p.receivedAt)} BS)
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => open.mutate(`/portal/payments/${p.id}/receipt-url`)}
                  >
                    <Receipt className="size-4" aria-hidden="true" />
                    {t('payments.receipt')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-subtle">{t('publicAgreement.noCash')}</p>
        </div>
      </Card>

      {uploading && (
        <PortalUploadDialog
          caseId={c.id}
          requirement={uploading}
          onClose={() => setUploading(null)}
        />
      )}
    </>
  );
}

function PortalUploadDialog({
  caseId,
  requirement,
  onClose,
}: {
  caseId: string;
  requirement: PortalCase['documents'][number];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [expiresOn, setExpiry] = useState('');
  const upload = useMutation({
    mutationFn: () =>
      uploadPortalDocument(caseId, file!, {
        requirementId: requirement.id,
        expiresOn: expiresOn || null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: portalKeys.case(caseId) });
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
      title={t('documents.uploadTitle', { label: requirement.label })}
      description={t('portal.uploadHint')}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (file && (!requirement.requiresExpiry || expiresOn)) upload.mutate();
        }}
      >
        <FormError message={error} />
        <Field label={t('documents.file')}>
          {(a) => (
            <input
              {...a}
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              capture="environment"
              className="block w-full text-sm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          )}
        </Field>
        {requirement.requiresExpiry && (
          <Field label={t('documents.expiryDate')}>
            {(a) => (
              <Input
                {...a}
                type="date"
                required
                value={expiresOn}
                onChange={(e) => setExpiry(e.target.value)}
              />
            )}
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={upload.isPending}
            disabled={!file || (requirement.requiresExpiry && !expiresOn)}
          >
            {t('documents.upload')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function PortalAgreementPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const agreement = useQuery({
    queryKey: portalKeys.agreement(id),
    queryFn: () => portalApi<StudentAgreementView>(`/portal/agreements/${id}`),
    refetchInterval: 8 * 60_000, // the PDF link inside expires after 10 minutes
  });
  const acknowledge = useMutation({
    mutationFn: (input: { fullName: string; accept: true }) =>
      portalApi(`/portal/agreements/${id}/acknowledge`, { method: 'POST', body: input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['portal'] }),
  });

  if (agreement.isPending) return <LoadingState />;
  if (agreement.isError) return <ErrorState onRetry={() => void agreement.refetch()} />;
  const a = agreement.data;
  return (
    <Card className="p-5 sm:p-6">
      <h1 className="text-lg font-semibold text-ink">
        {t('publicAgreement.title', { org: a.organization.name })}
      </h1>
      <p className="mt-1 mb-6 text-sm text-muted">
        {t('publicAgreement.intro', { name: a.student.fullName })}
      </p>
      {acknowledge.isSuccess && (
        <p className="mb-4 flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm text-success-ink">
          <CheckCircle2 className="size-5" aria-hidden="true" />
          {t('publicAgreement.doneBody')}
        </p>
      )}
      <AgreementReader
        agreement={a}
        onAcknowledge={(input) => acknowledge.mutate(input)}
        pending={acknowledge.isPending}
        error={acknowledge.error}
      />
    </Card>
  );
}
