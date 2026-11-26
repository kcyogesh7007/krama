import { PAYMENT_METHODS } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Receipt } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { MoneyInput } from '../../components/ui/money-input';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan, useUser } from '../../lib/auth';
import { formatBsDate, formatDate, formatMoney, todayInNepal } from '../../lib/format';
import { errorMessage } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';
import type { CaseFinance, Payment, Refund, RefundStatus } from '../../lib/types';
import { openPresigned } from '../../lib/upload';
import { useNow } from '../../lib/use-now';

export const REFUND_TONE: Record<RefundStatus, 'warning' | 'primary' | 'success' | 'neutral'> = {
  REQUESTED: 'warning',
  APPROVED: 'primary',
  PAID: 'success',
  REJECTED: 'neutral',
};

const textarea =
  'block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none';

/** A date picked in Nepal, sent as noon Nepal time (safely inside that day in UTC too). */
const nepalNoon = (date: string) => `${date}T12:00:00+05:45`;

type Dialog =
  | { kind: 'pay' }
  | { kind: 'refund'; payment: Payment }
  | { kind: 'void'; payment: Payment }
  | { kind: 'reject'; refund: Refund }
  | { kind: 'paid'; refund: Refund };

export function FinanceCard({ caseId }: { caseId: string }) {
  const { t } = useTranslation();
  const user = useUser();
  const canRecord = useCan('payment.write');
  const canVoid = useCan('payment.void');
  const canRequestRefund = useCan('refund.request');
  const canApprove = useCan('refund.approve');
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const finance = useQuery({
    queryKey: queryKeys.finance(caseId),
    queryFn: () => api<CaseFinance>(`/cases/${caseId}/finance`),
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.finance(caseId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.payments }),
      queryClient.invalidateQueries({ queryKey: queryKeys.refunds }),
    ]);

  const receipt = useMutation({
    mutationFn: (id: string) => openPresigned(`/payments/${id}/receipt-url`),
  });
  const approve = useMutation({
    mutationFn: (id: string) => api(`/refunds/${id}/approve`, { method: 'POST' }),
    onSuccess: refresh,
  });

  if (finance.isPending)
    return (
      <Card>
        <LoadingState />
      </Card>
    );
  if (finance.isError)
    return (
      <Card>
        <ErrorState onRetry={() => void finance.refetch()} />
      </Card>
    );
  const f = finance.data;

  return (
    <Card>
      <CardHeader
        title={t('payments.cardTitle')}
        actions={
          canRecord &&
          f.agreement && (
            <Button
              size="sm"
              onClick={() => setDialog({ kind: 'pay' })}
              disabled={f.outstandingPaisa === 0}
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('payments.record')}
            </Button>
          )
        }
      />
      {!f.agreement ? (
        <p className="p-5 text-sm text-muted">{t('payments.needsAgreement')}</p>
      ) : (
        <div className="space-y-5 p-5 text-sm">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ['payments.agreed', f.agreedPaisa],
                ['payments.received', f.receivedPaisa],
                ['payments.refunded', f.refundedPaisa],
                ['payments.outstanding', f.outstandingPaisa],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="rounded-md bg-surface px-3 py-2">
                <dt className="text-xs text-subtle">{t(label)}</dt>
                <dd className="tabular font-medium text-ink">{formatMoney(value)}</dd>
              </div>
            ))}
          </dl>

          <FormError message={errorMessage(receipt.error ?? approve.error, t)} />

          {f.payments.length === 0 ? (
            <p className="text-muted">{t('payments.none')}</p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {f.payments.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className={p.voidedAt ? 'text-subtle line-through' : ''}>
                    <p className="tabular font-medium text-ink">
                      {formatMoney(p.amountPaisa)}{' '}
                      <span className="font-normal text-muted">
                        · {t(`paymentMethods.${p.method}`)} · {p.referenceNumber}
                      </span>
                    </p>
                    <p className="tabular text-xs text-subtle">
                      {p.receiptNumber} · {formatDate(p.receivedAt)} ({formatBsDate(p.receivedAt)}{' '}
                      BS)
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {p.voidedAt && <Badge>{t('payments.voided')}</Badge>}
                    <Button size="sm" variant="ghost" onClick={() => receipt.mutate(p.id)}>
                      <Receipt className="size-4" aria-hidden="true" />
                      {t('payments.receipt')}
                    </Button>
                    {!p.voidedAt && canRequestRefund && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog({ kind: 'refund', payment: p })}
                      >
                        {t('refunds.request')}
                      </Button>
                    )}
                    {!p.voidedAt && canVoid && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog({ kind: 'void', payment: p })}
                      >
                        {t('payments.void')}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {f.refunds.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-medium text-subtle">{t('refunds.title')}</h3>
              <ul className="divide-y divide-border rounded-md border border-border">
                {f.refunds.map((r) => (
                  <li key={r.id} className="space-y-1 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="tabular font-medium text-ink">
                        {formatMoney(r.amountPaisa)}{' '}
                        <span className="font-normal text-muted">· {r.payment.receiptNumber}</span>
                      </p>
                      <Badge tone={REFUND_TONE[r.status]}>{t(`refundStatus.${r.status}`)}</Badge>
                    </div>
                    <p className="text-muted">
                      {r.reason} · {t('cases.by', { name: r.requestedBy.name })}
                    </p>
                    {r.status === 'REJECTED' && r.rejectionReason && (
                      <p className="text-xs text-subtle">{r.rejectionReason}</p>
                    )}
                    {r.status === 'PAID' && (
                      <p className="text-xs text-subtle">
                        {t(`paymentMethods.${r.method}`)} · {r.referenceNumber} ·{' '}
                        {formatDate(r.paidAt)}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {r.status === 'REQUESTED' && canApprove && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={approve.isPending && approve.variables === r.id}
                          disabled={r.requestedById === user.id && user.role !== 'OWNER'}
                          title={
                            r.requestedById === user.id && user.role !== 'OWNER'
                              ? t('refunds.secondPerson')
                              : undefined
                          }
                          onClick={() => approve.mutate(r.id)}
                        >
                          {t('refunds.approve')}
                        </Button>
                      )}
                      {(r.status === 'REQUESTED' || r.status === 'APPROVED') && canApprove && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDialog({ kind: 'reject', refund: r })}
                        >
                          {t('refunds.reject')}
                        </Button>
                      )}
                      {r.status === 'APPROVED' && canRecord && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setDialog({ kind: 'paid', refund: r })}
                        >
                          {t('refunds.markPaid')}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {dialog?.kind === 'pay' && (
        <RecordPaymentDialog
          caseId={caseId}
          outstanding={f.outstandingPaisa}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
      {dialog?.kind === 'refund' && (
        <RequestRefundDialog
          payment={dialog.payment}
          policy={f.agreement?.refundPolicy ?? ''}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
      {dialog?.kind === 'void' && (
        <ReasonDialog
          title={t('payments.voidTitle', { receipt: dialog.payment.receiptNumber })}
          hint={t('payments.voidHint')}
          action={t('payments.void')}
          path={`/payments/${dialog.payment.id}/void`}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
      {dialog?.kind === 'reject' && (
        <ReasonDialog
          title={t('refunds.rejectTitle')}
          action={t('refunds.reject')}
          path={`/refunds/${dialog.refund.id}/reject`}
          onClose={() => setDialog(null)}
          onDone={refresh}
        />
      )}
      {dialog?.kind === 'paid' && (
        <MarkPaidDialog refund={dialog.refund} onClose={() => setDialog(null)} onDone={refresh} />
      )}
    </Card>
  );
}

function RecordPaymentDialog({
  caseId,
  outstanding,
  onClose,
  onDone,
}: {
  caseId: string;
  outstanding: number;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const now = useNow();
  // One key per opened form: a double click or a retry after a timeout can't record twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [amountPaisa, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<string>('BANK_TRANSFER');
  const [referenceNumber, setReference] = useState('');
  const [payerName, setPayer] = useState('');
  const [date, setDate] = useState(() => todayInNepal(now));
  const [checked, setChecked] = useState(false);

  const save = useMutation({
    mutationFn: () =>
      api<Payment>(`/cases/${caseId}/payments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          amountPaisa,
          method,
          referenceNumber: referenceNumber.trim(),
          payerName: payerName.trim() || null,
          receivedAt: nepalNoon(date),
        },
      }),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });

  const amountError =
    checked && (amountPaisa === null || amountPaisa <= 0)
      ? t('payments.amountInvalid')
      : amountPaisa !== null && amountPaisa > outstanding
        ? t('payments.amountOver', { amount: formatMoney(outstanding) })
        : undefined;
  const refError =
    checked && referenceNumber.trim().length < 3 ? t('payments.referenceRequired') : undefined;

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('payments.record')}
      description={t('payments.noCash')}
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setChecked(true);
          if (
            amountPaisa &&
            amountPaisa > 0 &&
            amountPaisa <= outstanding &&
            referenceNumber.trim().length >= 3
          )
            save.mutate();
        }}
      >
        <FormError message={errorMessage(save.error, t)} />
        <Field
          label={t('payments.amount')}
          error={amountError}
          hint={t('payments.outstandingHint', { amount: formatMoney(outstanding) })}
        >
          {(a) => <MoneyInput {...a} autoFocus value={amountPaisa} onChange={setAmount} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('payments.method')}>
            {(a) => (
              <Select {...a} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`paymentMethods.${m}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('payments.date')}>
            {(a) => (
              <Input
                {...a}
                type="date"
                max={todayInNepal(now)}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label={t('payments.reference')} hint={t('payments.referenceHint')} error={refError}>
          {(a) => (
            <Input {...a} value={referenceNumber} onChange={(e) => setReference(e.target.value)} />
          )}
        </Field>
        <Field label={t('payments.payer')} optional hint={t('payments.payerHint')}>
          {(a) => <Input {...a} value={payerName} onChange={(e) => setPayer(e.target.value)} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {t('payments.recordAndReceipt')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RequestRefundDialog({
  payment,
  policy,
  onClose,
  onDone,
}: {
  payment: Payment;
  policy: string;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [amountPaisa, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api(`/payments/${payment.id}/refunds`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: { amountPaisa, reason: reason.trim() },
      }),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  return (
    <Modal
      open
      size="lg"
      onOpenChange={(o) => !o && onClose()}
      title={t('refunds.requestTitle', { receipt: payment.receiptNumber })}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (amountPaisa && reason.trim()) save.mutate();
        }}
      >
        <FormError message={errorMessage(save.error, t)} />
        <div className="rounded-md bg-surface p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-subtle">{t('refunds.policy')}</p>
          <p className="whitespace-pre-line text-muted">{policy}</p>
        </div>
        <Field
          label={t('payments.amount')}
          hint={t('refunds.paymentWas', { amount: formatMoney(payment.amountPaisa) })}
        >
          {(a) => <MoneyInput {...a} autoFocus value={amountPaisa} onChange={setAmount} />}
        </Field>
        <Field label={t('refunds.reason')}>
          {(a) => (
            <textarea
              {...a}
              rows={3}
              required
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
          <Button type="submit" loading={save.isPending} disabled={!amountPaisa || !reason.trim()}>
            {t('refunds.request')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function MarkPaidDialog({
  refund,
  onClose,
  onDone,
}: {
  refund: Refund;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const now = useNow();
  const [method, setMethod] = useState<string>('BANK_TRANSFER');
  const [referenceNumber, setReference] = useState('');
  const [date, setDate] = useState(() => todayInNepal(now));
  const save = useMutation({
    mutationFn: () =>
      api(`/refunds/${refund.id}/mark-paid`, {
        method: 'POST',
        body: { method, referenceNumber: referenceNumber.trim(), paidAt: nepalNoon(date) },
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
      title={t('refunds.markPaidTitle', { amount: formatMoney(refund.amountPaisa) })}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (referenceNumber.trim().length >= 3) save.mutate();
        }}
      >
        <FormError message={errorMessage(save.error, t)} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('payments.method')}>
            {(a) => (
              <Select {...a} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`paymentMethods.${m}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('payments.date')}>
            {(a) => (
              <Input
                {...a}
                type="date"
                max={todayInNepal(now)}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label={t('payments.reference')}>
          {(a) => (
            <Input
              {...a}
              required
              value={referenceNumber}
              onChange={(e) => setReference(e.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={save.isPending}
            disabled={referenceNumber.trim().length < 3}
          >
            {t('refunds.markPaid')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** A "why?" box for voiding and rejecting. */
export function ReasonDialog({
  title,
  hint,
  action,
  path,
  onClose,
  onDone,
}: {
  title: string;
  hint?: string;
  action: string;
  path: string;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api(path, { method: 'POST', body: { reason: reason.trim() } }),
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={title} description={hint}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim()) save.mutate();
        }}
      >
        <FormError message={errorMessage(save.error, t)} />
        <Field label={t('refunds.reason')}>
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
          <Button type="submit" variant="danger" loading={save.isPending} disabled={!reason.trim()}>
            {action}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
