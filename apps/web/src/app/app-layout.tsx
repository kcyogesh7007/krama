import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  BarChart3,
  Check,
  ChevronDown,
  CreditCard,
  FileText,
  FolderKanban,
  Inbox,
  LogOut,
  MessageSquareWarning,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { can } from '@krama/shared';
import { useAuth, useUser } from '../lib/auth';
import { cn } from '../lib/forms';
import { useBranches } from '../lib/queries';
import { NotificationBell } from './notification-bell';
import { BranchProvider, useBranchFilter } from './branch-context';

const NAV = [
  { to: '/cases', key: 'nav.cases', icon: FolderKanban },
  { to: '/enquiries', key: 'nav.enquiries', icon: Inbox },
  { to: '/students', key: 'nav.students', icon: Users },
  { to: '/payments', key: 'nav.payments', icon: CreditCard, permission: 'payment.read' },
  { to: '/documents', key: 'nav.documents', icon: FileText, permission: 'document.read' },
  { to: '/reports', key: 'nav.reports', icon: BarChart3, permission: 'report.read' },
  {
    to: '/complaints',
    key: 'nav.complaints',
    icon: MessageSquareWarning,
    permission: 'complaint.read',
  },
  { to: '/settings', key: 'nav.settings', icon: Settings },
] as const;

export function AppLayout() {
  return (
    <BranchProvider>
      <div className="flex min-h-screen">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main id="main" className="flex-1 px-6 py-6 lg:px-8">
            <Outlet />
          </main>
        </div>
      </div>
    </BranchProvider>
  );
}

function Sidebar() {
  const { t } = useTranslation();
  const user = useUser();
  return (
    <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-border bg-white md:flex">
      <div className="flex h-14 items-center gap-2 border-b border-border px-4">
        <img src="/favicon.svg" alt="" className="size-6" />
        <span className="font-semibold text-ink">{t('app.name')}</span>
      </div>
      <nav aria-label={t('nav.main')} className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {/* Only what this role can open (the API enforces it regardless). */}
        {NAV.filter((n) => !('permission' in n) || can(user.role, n.permission)).map(
          ({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium',
                  isActive
                    ? 'bg-primary-soft text-primary'
                    : 'text-muted hover:bg-surface hover:text-ink',
                )
              }
            >
              <Icon className="size-4" aria-hidden="true" />
              {t(key)}
            </NavLink>
          ),
        )}
      </nav>
      <div className="border-t border-border p-3 text-xs text-subtle">
        <p className="truncate font-medium text-muted">{user.organization.name}</p>
        <p>{t('app.tagline')}</p>
      </div>
    </aside>
  );
}

function TopBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-white/95 px-4 backdrop-blur lg:px-6">
      <a
        href="#main"
        className="sr-only rounded bg-primary px-3 py-1 text-white focus:not-sr-only focus:absolute focus:left-2"
      >
        Skip to content
      </a>
      <BranchSwitcher />
      {/* Searches cases by student name, phone or case number (Enter to search). */}
      <form
        role="search"
        className="relative max-w-md flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          const q = new FormData(e.currentTarget).get('q')?.toString().trim();
          navigate(q ? `/cases?open=false&q=${encodeURIComponent(q)}` : '/cases');
        }}
      >
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle"
          aria-hidden="true"
        />
        <label htmlFor="global-search" className="sr-only">
          {t('topbar.search')}
        </label>
        <input
          id="global-search"
          name="q"
          type="search"
          placeholder={t('topbar.search')}
          className="h-9 w-full rounded-md border border-border bg-surface pr-3 pl-8 text-sm placeholder:text-subtle focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      </form>
      <div className="ml-auto flex items-center gap-1">
        <NotificationBell />
        <UserMenu />
      </div>
    </header>
  );
}

function BranchSwitcher() {
  const { t } = useTranslation();
  const { branchId, setBranchId, locked } = useBranchFilter();
  const branches = useBranches();
  const active = (branches.data ?? []).filter((b) => !b.archivedAt);
  const current = active.find((b) => b.id === branchId);
  const label = current ? current.name : t('topbar.allBranches');

  if (locked) {
    return (
      <span className="hidden h-9 items-center rounded-md border border-border px-3 text-sm text-muted sm:inline-flex">
        {label}
      </span>
    );
  }

  const item =
    'flex cursor-pointer items-center justify-between gap-6 rounded px-2 py-1.5 text-sm text-ink outline-none data-[highlighted]:bg-surface';
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-white px-3 text-sm font-medium text-ink hover:bg-surface"
        aria-label={`${t('topbar.branch')}: ${label}`}
      >
        {label}
        <ChevronDown className="size-4 text-subtle" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          className="z-50 min-w-48 rounded-md border border-border bg-white p-1 shadow-lg"
        >
          <DropdownMenu.Item className={item} onSelect={() => setBranchId(null)}>
            {t('topbar.allBranches')}
            {branchId === null && <Check className="size-4 text-primary" aria-hidden="true" />}
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          {active.map((b) => (
            <DropdownMenu.Item key={b.id} className={item} onSelect={() => setBranchId(b.id)}>
              <span>
                {b.name} <span className="text-subtle">· {b.code}</span>
              </span>
              {branchId === b.id && <Check className="size-4 text-primary" aria-hidden="true" />}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const user = useUser();
  const { logout } = useAuth();
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="flex items-center gap-2 rounded-md p-1 pr-2 hover:bg-surface"
        aria-label={t('topbar.account')}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
          {initials}
        </span>
        <span className="hidden text-left text-sm sm:block">
          <span className="block leading-tight font-medium text-ink">{user.name}</span>
          <span className="block text-xs leading-tight text-subtle">{t(`roles.${user.role}`)}</span>
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 min-w-56 rounded-md border border-border bg-white p-1 shadow-lg"
        >
          <div className="px-2 py-1.5 text-xs text-subtle">{user.email}</div>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-ink outline-none data-[highlighted]:bg-surface"
            onSelect={() => void logout()}
          >
            <LogOut className="size-4" aria-hidden="true" />
            {t('topbar.signOut')}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
