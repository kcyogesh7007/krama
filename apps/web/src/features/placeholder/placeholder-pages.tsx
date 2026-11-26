import { Compass, Hammer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card, PageHeader } from '../../components/ui/layout';
import { EmptyState } from '../../components/ui/states';

/** Stand-in for sections built in later phases, so navigation works end to end today. */
export function ComingSoon({ section, phase }: { section: string; phase: number }) {
  const { t } = useTranslation();
  const name = t(section);
  return (
    <>
      <PageHeader title={name} />
      <Card>
        <EmptyState
          icon={Hammer}
          title={t('placeholder.title', { section: name })}
          body={t('placeholder.body', { phase: `Phase ${phase}` })}
        />
      </Card>
    </>
  );
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <Card>
      <EmptyState
        icon={Compass}
        title={t('notFound.title')}
        body={t('notFound.body')}
        action={
          <Link to="/cases" className="text-sm font-medium text-primary hover:underline">
            {t('notFound.home')}
          </Link>
        }
      />
    </Card>
  );
}
