import { zodResolver } from '@hookform/resolvers/zod';
import { createStudentSchema, type Paginated } from '@krama/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useBranchFilter } from '../../app/branch-context';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { Card, Modal, PageHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { formatDate } from '../../lib/format';
import { applyServerErrors } from '../../lib/forms';
import { queryKeys, toQueryString } from '../../lib/queries';
import type { StudentListItem } from '../../lib/types';

export function StudentsListPage() {
  const { t } = useTranslation();
  const canWrite = useCan('student.write');
  const { branchId } = useBranchFilter();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const q = params.get('q') ?? '';
  const page = Number(params.get('page') ?? 1);

  const qs = toQueryString({ q, page, branchId, pageSize: 25 });
  const students = useQuery({
    queryKey: [...queryKeys.students, qs],
    queryFn: () => api<Paginated<StudentListItem>>(`/students${qs}`),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('students.title')}
        description={t('students.description')}
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t('students.new')}
            </Button>
          )
        }
      />
      <Card>
        <div className="border-b border-border p-4">
          <label className="block max-w-md">
            <span className="sr-only">{t('common.search')}</span>
            <Input
              type="search"
              placeholder={t('common.search')}
              defaultValue={q}
              onChange={(e) =>
                setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })
              }
            />
          </label>
        </div>
        {students.isPending ? (
          <LoadingState />
        ) : students.isError ? (
          <ErrorState onRetry={() => void students.refetch()} />
        ) : students.data.items.length === 0 ? (
          <EmptyState
            icon={Users}
            title={q ? t('students.noMatch') : t('students.empty')}
            body={q ? undefined : t('students.emptyBody')}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th scope="col" className={table.th}>
                      {t('fields.student')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.phone')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.email')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('students.cases')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.branch')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.created')}
                    </th>
                  </tr>
                </thead>
                <tbody className={table.tbody}>
                  {students.data.items.map((s) => (
                    <tr key={s.id} className={table.tr}>
                      <td className={table.td}>
                        <Link
                          to={`/students/${s.id}`}
                          className="font-medium text-ink hover:underline"
                        >
                          {s.firstName} {s.middleName ? `${s.middleName} ` : ''}
                          {s.lastName}
                        </Link>
                      </td>
                      <td className={`${table.td} tabular`}>{s.phone}</td>
                      <td className={table.td}>{s.email ?? '–'}</td>
                      <td className={`${table.td} tabular`}>{s._count.cases}</td>
                      <td className={table.td}>{s.branch.code}</td>
                      <td className={`${table.td} tabular`}>{formatDate(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={students.data.page}
              pageSize={students.data.pageSize}
              total={students.data.total}
              onPage={(p) => setParams({ ...(q ? { q } : {}), page: String(p) }, { replace: true })}
            />
          </>
        )}
      </Card>
      <NewStudentModal open={creating} onOpenChange={setCreating} />
    </div>
  );
}

type FormIn = z.input<typeof createStudentSchema>;
type FormOut = z.output<typeof createStudentSchema>;

function NewStudentModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { branchId } = useBranchFilter();
  const [formError, setFormError] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(createStudentSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setExisting(null);
    try {
      const created = await api<{ id: string }>('/students', {
        method: 'POST',
        body: { ...values, branchId: values.branchId ?? branchId ?? undefined },
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.students });
      onOpenChange(false);
      navigate(`/students/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'STUDENT_EXISTS')
        setExisting(String(err.body.meta?.studentId));
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('students.new')}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        {existing && (
          <Link
            to={`/students/${existing}`}
            className="block text-sm font-medium text-primary hover:underline"
          >
            {t('students.openExisting')} →
          </Link>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.firstName')} error={errors.firstName?.message}>
            {(a) => <Input {...a} autoFocus {...register('firstName')} />}
          </Field>
          <Field label={t('fields.lastName')} error={errors.lastName?.message}>
            {(a) => <Input {...a} {...register('lastName')} />}
          </Field>
        </div>
        <Field label={t('fields.phone')} error={errors.phone?.message}>
          {(a) => (
            <Input
              {...a}
              type="tel"
              className="tabular"
              placeholder="98XXXXXXXX"
              {...register('phone')}
            />
          )}
        </Field>
        <Field label={t('fields.email')} optional error={errors.email?.message}>
          {(a) => <Input {...a} type="email" {...register('email')} />}
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {t('common.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
