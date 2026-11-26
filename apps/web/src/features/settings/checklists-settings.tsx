import {
  type ChecklistTemplateInput,
  checklistTemplateSchema,
  DESTINATIONS,
  destinationName,
  DOCUMENT_TYPES,
  STARTER_CHECKLISTS,
} from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Card, CardHeader, Modal } from '../../components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { errorMessage } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';
import type { ChecklistTemplate } from '../../lib/types';

type Item = ChecklistTemplateInput['items'][number] & { key: number };
let itemKey = 0;
const withKey = (i: ChecklistTemplateInput['items'][number]): Item => ({ ...i, key: ++itemKey });

type Editing = { id?: string; initial: ChecklistTemplateInput };

export function ChecklistsSettings() {
  const { t } = useTranslation();
  const canManage = useCan('checklist.manage');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [starter, setStarter] = useState('');
  const list = useQuery({
    queryKey: queryKeys.checklists,
    queryFn: () => api<ChecklistTemplate[]>('/checklist-templates'),
  });
  const open = useMutation({
    mutationFn: (id: string) => api<ChecklistTemplate>(`/checklist-templates/${id}`),
    onSuccess: (c) =>
      setEditing({
        id: c.id,
        initial: {
          destinationCountry: c.destinationCountry as ChecklistTemplateInput['destinationCountry'],
          name: c.name,
          items: (c.items ?? []).map((i) => ({ ...i, description: i.description ?? undefined })),
        },
      }),
  });
  const archive = useMutation({
    mutationFn: (id: string) => api(`/checklist-templates/${id}/archive`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.checklists }),
  });

  const startFrom = (code: string) => {
    const preset = STARTER_CHECKLISTS.find((c) => c.destinationCountry === code);
    setEditing({
      initial: preset ?? {
        destinationCountry: (code || 'AU') as ChecklistTemplateInput['destinationCountry'],
        name: '',
        items: [{ documentType: 'PASSPORT', label: DOCUMENT_TYPES.PASSPORT, requiresExpiry: true }],
      },
    });
    setStarter('');
  };

  const newButton = canManage && (
    <div className="flex items-center gap-2">
      <Select
        aria-label={t('checklists.startFrom')}
        value={starter}
        onChange={(e) => setStarter(e.target.value)}
        className="h-8 w-48"
      >
        <option value="">{t('checklists.blank')}</option>
        {STARTER_CHECKLISTS.map((c) => (
          <option key={c.destinationCountry} value={c.destinationCountry}>
            {t('checklists.starter', { name: c.name })}
          </option>
        ))}
      </Select>
      <Button size="sm" onClick={() => startFrom(starter)}>
        <Plus className="size-4" aria-hidden="true" />
        {t('checklists.new')}
      </Button>
    </div>
  );

  return (
    <Card>
      <CardHeader
        title={t('settings.checklists')}
        description={t('checklists.description')}
        actions={newButton}
      />
      <FormError message={errorMessage(open.error ?? archive.error, t)} />
      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title={t('checklists.empty')}
          body={t('checklists.emptyBody')}
        />
      ) : (
        <ul className="divide-y divide-border">
          {list.data.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <p className="text-sm font-medium text-ink">{c.name}</p>
                <p className="text-xs text-muted">
                  {destinationName(c.destinationCountry)} ·{' '}
                  {t('checklists.items', { count: c._count?.items ?? 0 })}
                </p>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={open.isPending && open.variables === c.id}
                    onClick={() => open.mutate(c.id)}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => archive.mutate(c.id)}>
                    {t('settings.archive')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <ChecklistEditor editing={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function ChecklistEditor({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [destinationCountry, setDestination] = useState(editing.initial.destinationCountry);
  const [name, setName] = useState(editing.initial.name);
  const [items, setItems] = useState<Item[]>(() => editing.initial.items.map(withKey));
  const [checked, setChecked] = useState(false);

  const body = {
    destinationCountry,
    name,
    items: items.map(({ key: _key, ...rest }) => rest),
  };
  const parsed = checklistTemplateSchema.safeParse(body);
  const save = useMutation({
    mutationFn: () =>
      api(editing.id ? `/checklist-templates/${editing.id}` : '/checklist-templates', {
        method: editing.id ? 'PUT' : 'POST',
        body,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.checklists });
      onClose();
    },
  });
  const update = (key: number, patch: Partial<Item>) =>
    setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(o) => !o && onClose()}
      title={editing.id ? t('checklists.editTitle') : t('checklists.newTitle')}
      description={t('checklists.editorHint')}
    >
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setChecked(true);
          if (parsed.success) save.mutate();
        }}
      >
        <FormError
          message={
            errorMessage(save.error, t) ??
            (checked && !parsed.success ? parsed.error.issues[0]?.message : null)
          }
        />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.destination')}>
            {(a) => (
              <Select
                {...a}
                value={destinationCountry}
                onChange={(e) => setDestination(e.target.value as typeof destinationCountry)}
              >
                {DESTINATIONS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('checklists.name')}>
            {(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-subtle">
              <tr>
                <th className="pb-1 font-medium">{t('documents.type')}</th>
                <th className="pb-1 font-medium">{t('checklists.label')}</th>
                <th className="pb-1 font-medium">{t('checklists.required')}</th>
                <th className="pb-1 font-medium">{t('checklists.expiry')}</th>
                <th className="pb-1 font-medium">{t('checklists.student')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => (
                <tr key={item.key}>
                  <td className="py-1 pr-2">
                    <Select
                      aria-label={t('checklists.typeN', { n: i + 1 })}
                      value={item.documentType}
                      onChange={(e) =>
                        update(item.key, {
                          documentType: e.target.value,
                          label:
                            (DOCUMENT_TYPES as Record<string, string>)[e.target.value] ??
                            item.label,
                        })
                      }
                    >
                      {Object.entries(DOCUMENT_TYPES).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="py-1 pr-2">
                    <Input
                      aria-label={t('checklists.labelN', { n: i + 1 })}
                      value={item.label}
                      onChange={(e) => update(item.key, { label: e.target.value })}
                    />
                  </td>
                  {(['required', 'requiresExpiry', 'requestFromStudent'] as const).map((flag) => (
                    <td key={flag} className="py-1 pr-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={`${t(`checklists.${flag === 'required' ? 'required' : flag === 'requiresExpiry' ? 'expiry' : 'student'}`)} ${i + 1}`}
                        checked={item[flag] ?? flag !== 'requiresExpiry'}
                        onChange={(e) => update(item.key, { [flag]: e.target.checked })}
                      />
                    </td>
                  ))}
                  <td className="py-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('checklists.removeN', { n: i + 1 })}
                      disabled={items.length === 1}
                      onClick={() => setItems((xs) => xs.filter((x) => x.key !== item.key))}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setItems((xs) => [...xs, withKey({ documentType: 'OTHER', label: '' })])}
        >
          <Plus className="size-4" aria-hidden="true" />
          {t('checklists.addItem')}
        </Button>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
