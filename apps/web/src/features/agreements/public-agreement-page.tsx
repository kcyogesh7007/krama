import type { AgreementBlock } from '@krama/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileText } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import {
  formatBsDate,
  formatDate,
  formatDateTime,
  formatIntake,
  formatMoney,
} from '../../lib/format';
import { errorMessage } from '../../lib/forms';
import { AuthShell } from '../auth/auth-shell';

/** What the API returns for a student reading their agreement (link or portal). */
export interface StudentAgreementView {
  id: string;
  status: 'SENT' | 'ACKNOWLEDGED';
  acknowledgedAt: string | null;
  organization: {
    name: string;
    legalName: string;
    ministryRegistrationNumber: string | null;
    address: string;
  };
  student: { fullName: string };
  caseNumber: string;
  destination: string;
  intakeYear: number;
  intakeMonth: number;
  version: number;
  sentAt: string;
  linkExpiresAt: string | null;
  totalFeePaisa: number;
  feeItems: { label: string; amountPaisa: number; refundable: boolean }[];
  blocks: AgreementBlock[];
  admissionConditions: string;
  scholarshipTerms: string;
  refundPolicy: string;
  pdfUrl: string | null;
  pdfSha256: string | null;
}

/**
 * The full agreement as the student sees it, with the confirm form at the bottom while it is
 * still waiting for them. Used by the emailed link and by the portal.
 */
export function AgreementReader({
  agreement: a,
  onAcknowledge,
  pending,
  error,
}: {
  agreement: StudentAgreementView;
  onAcknowledge: (input: { fullName: string; accept: true }) => void;
  pending: boolean;
  error: unknown;
}) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState('');
  const [accept, setAccept] = useState(false);
  const section = (title: string, body: string) => (
    <section>
      <h2 className="mb-1 text-sm font-semibold text-ink">{title}</h2>
      <p className="text-sm whitespace-pre-line text-muted">{body}</p>
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-md bg-surface p-3 text-sm text-muted">
        <p className="font-medium text-ink">{a.organization.legalName}</p>
        <p>{a.organization.address}</p>
        {a.organization.ministryRegistrationNumber && (
          <p>
            {t('publicAgreement.registration', {
              number: a.organization.ministryRegistrationNumber,
            })}
          </p>
        )}
        <p className="tabular mt-1">
          {a.caseNumber} · {a.destination} · {formatIntake(a.intakeYear, a.intakeMonth)} ·{' '}
          {t('cases.agreementVersion', { version: a.version })} · {formatDate(a.sentAt)} (
          {formatBsDate(a.sentAt)} BS)
        </p>
      </div>

      {a.pdfUrl && (
        <a
          href={a.pdfUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <FileText className="size-4" aria-hidden="true" />
          {t('publicAgreement.downloadPdf')}
        </a>
      )}

      <article className="max-h-96 space-y-3 overflow-y-auto rounded-md border border-border p-4">
        {a.blocks.map((b, i) =>
          b.kind === 'heading' ? (
            <h2 key={i} className="pt-2 text-sm font-semibold text-ink">
              {b.text}
            </h2>
          ) : (
            <p key={i} className="text-sm whitespace-pre-line text-muted">
              {b.text}
            </p>
          ),
        )}
      </article>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-ink">{t('publicAgreement.fees')}</h2>
        <table className="w-full text-sm">
          <tbody className="divide-y divide-border">
            {a.feeItems.map((f) => (
              <tr key={f.label}>
                <td className="py-1.5 text-muted">
                  {f.label}
                  {!f.refundable && (
                    <span className="ml-1 text-xs text-subtle">
                      ({t('agreements.nonRefundable')})
                    </span>
                  )}
                </td>
                <td className="tabular py-1.5 text-right text-ink">{formatMoney(f.amountPaisa)}</td>
              </tr>
            ))}
            <tr>
              <td className="py-1.5 font-medium text-ink">{t('agreements.total')}</td>
              <td className="tabular py-1.5 text-right font-medium text-ink">
                {formatMoney(a.totalFeePaisa)}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="mt-1 text-xs text-subtle">{t('publicAgreement.noCash')}</p>
      </section>

      {section(t('agreements.admissionConditions'), a.admissionConditions)}
      {section(t('agreements.scholarshipTerms'), a.scholarshipTerms)}
      {section(t('agreements.refundPolicy'), a.refundPolicy)}

      {a.status === 'ACKNOWLEDGED' ? (
        <p className="flex items-center gap-2 border-t border-border pt-6 text-sm text-success-ink">
          <CheckCircle2 className="size-5" aria-hidden="true" />
          {t('portal.acknowledgedOn', { date: formatDateTime(a.acknowledgedAt) })}
        </p>
      ) : (
        <form
          className="space-y-4 border-t border-border pt-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (fullName.trim() && accept) onAcknowledge({ fullName, accept: true });
          }}
        >
          <FormError message={errorMessage(error, t)} />
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-1"
              checked={accept}
              onChange={(e) => setAccept(e.target.checked)}
            />
            {t('publicAgreement.confirm')}
          </label>
          <Field
            label={t('publicAgreement.typeName')}
            hint={t('publicAgreement.typeNameHint', { name: a.student.fullName })}
          >
            {(f) => (
              <Input
                {...f}
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            )}
          </Field>
          <p className="text-xs text-subtle">
            {a.linkExpiresAt
              ? t('publicAgreement.evidence', { date: formatDate(a.linkExpiresAt) })
              : t('publicAgreement.evidencePortal')}
          </p>
          <Button type="submit" loading={pending} disabled={!accept || !fullName.trim()}>
            {t('publicAgreement.acknowledge')}
          </Button>
        </form>
      )}
    </div>
  );
}

/**
 * The student opens this from the email. Signed-in or not doesn't matter: the link is the key.
 */
export function PublicAgreementPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';

  const agreement = useQuery({
    queryKey: ['public-agreement', token],
    queryFn: () =>
      api<StudentAgreementView>('/public/agreements/view', {
        method: 'POST',
        body: { token },
        noRetry: true,
      }),
    enabled: token.length > 0,
    retry: false,
    // The PDF link inside expires after 10 minutes; refetch before that.
    refetchInterval: 8 * 60_000,
  });
  const acknowledge = useMutation({
    mutationFn: (input: { fullName: string; accept: true }) =>
      api('/public/agreements/acknowledge', {
        method: 'POST',
        body: { token, ...input },
        noRetry: true,
      }),
  });

  if (acknowledge.isSuccess) {
    return (
      <AuthShell title={t('publicAgreement.doneTitle')}>
        <div className="flex gap-3 text-sm">
          <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden="true" />
          <p className="text-muted">{t('publicAgreement.doneBody')}</p>
        </div>
      </AuthShell>
    );
  }
  if (!token) {
    return (
      <AuthShell title={t('publicAgreement.invalidTitle')}>
        <p className="text-sm text-muted">{t('publicAgreement.noToken')}</p>
      </AuthShell>
    );
  }
  if (agreement.isPending) return <LoadingState />;
  if (agreement.isError) {
    const known = agreement.error instanceof ApiError && agreement.error.status < 500;
    return known ? (
      <AuthShell title={t('publicAgreement.invalidTitle')}>
        <p className="text-sm text-muted">{agreement.error.message}</p>
      </AuthShell>
    ) : (
      <ErrorState onRetry={() => void agreement.refetch()} />
    );
  }

  return (
    <AuthShell
      wide
      title={t('publicAgreement.title', { org: agreement.data.organization.name })}
      description={t('publicAgreement.intro', { name: agreement.data.student.fullName })}
    >
      <AgreementReader
        agreement={agreement.data}
        onAcknowledge={(input) => acknowledge.mutate(input)}
        pending={acknowledge.isPending}
        error={acknowledge.error}
      />
    </AuthShell>
  );
}
