import type { CaseStage } from '@krama/shared';
import { useTranslation } from 'react-i18next';
import { Badge } from '../ui/layout';

const TONE: Partial<Record<CaseStage, 'success' | 'danger' | 'warning' | 'primary'>> = {
  CLOSED_WON: 'success',
  DEPARTED: 'success',
  CLOSED_LOST: 'danger',
  VISA_REFUSED: 'danger',
  AGREEMENT: 'warning',
};

/** Compact stage label for tables. Colour only for outcomes and the agreement checkpoint. */
export function StageBadge({ stage }: { stage: CaseStage }) {
  const { t } = useTranslation();
  return <Badge tone={TONE[stage] ?? 'primary'}>{t(`stages.${stage}`)}</Badge>;
}
