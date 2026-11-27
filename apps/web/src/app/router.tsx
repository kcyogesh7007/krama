import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router';
import { LoadingState } from '../components/ui/states';
import { AcceptInvitePage } from '../features/auth/accept-invite-page';
import { ForgotPasswordPage, ResetPasswordPage } from '../features/auth/password-pages';
import { LoginPage } from '../features/auth/login-page';
import { SignupPage } from '../features/auth/signup-page';
import { PublicAgreementPage } from '../features/agreements/public-agreement-page';
import { CaseDetailPage } from '../features/cases/case-detail-page';
import { ComplaintsPage } from '../features/complaints/complaints-page';
import { CasesListPage } from '../features/cases/cases-list-page';
import { DocumentsPage } from '../features/documents/documents-page';
import { EnquiriesListPage } from '../features/enquiries/enquiries-list-page';
import { EnquiryDetailPage } from '../features/enquiries/enquiry-detail-page';
import { PublicFormPage } from '../features/enquiries/public-form-page';
import { PaymentsPage } from '../features/payments/payments-page';
import {
  PortalAgreementPage,
  PortalAuthPage,
  PortalCasePage,
  PortalHome,
  PortalLayout,
  PortalLoginPage,
} from '../features/portal/portal-pages';
import { NotFound } from '../features/placeholder/placeholder-pages';
import { StudentDetailPage } from '../features/students/student-detail-page';
import { StudentsListPage } from '../features/students/students-list-page';
import { AgreementTemplatesSettings } from '../features/settings/agreement-templates-settings';
import { AuditSettings } from '../features/settings/audit-settings';
import { BranchesSettings } from '../features/settings/branches-settings';
import { ChecklistsSettings } from '../features/settings/checklists-settings';
import { OrganizationSettings } from '../features/settings/organization-settings';
import { SettingsLayout } from '../features/settings/settings-layout';
import { TeamSettings } from '../features/settings/team-settings';
import { useAuth } from '../lib/auth';
import { AppLayout } from './app-layout';

/** Signed-in area. Remembers where you were going so login can send you back. */
function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'anonymous')
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Login/signup pages: signed-in users skip straight to the app. */
function GuestOnly() {
  const { state } = useAuth();
  if (state.status === 'loading') return <LoadingState />;
  if (state.status === 'authenticated') return <Navigate to="/cases" replace />;
  return <Outlet />;
}

export const router = createBrowserRouter([
  {
    element: <GuestOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/signup', element: <SignupPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  // Token links work whether or not someone is signed in on this browser.
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/accept-invite', element: <AcceptInvitePage /> },
  // Public enquiry form, linkable and embeddable on consultancy websites.
  { path: '/f/:slug', element: <PublicFormPage /> },
  // The student's agreement link from the email (?token=...).
  { path: '/agreement', element: <PublicAgreementPage /> },
  // Student portal: its own sign-in (magic link) and layout, separate from staff auth.
  { path: '/portal/login', element: <PortalLoginPage /> },
  { path: '/portal/auth', element: <PortalAuthPage /> },
  {
    path: '/portal',
    element: <PortalLayout />,
    children: [
      { index: true, element: <PortalHome /> },
      { path: 'cases/:id', element: <PortalCasePage /> },
      { path: 'agreements/:id', element: <PortalAgreementPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/cases" replace /> },
          { path: '/cases', element: <CasesListPage /> },
          { path: '/cases/:id', element: <CaseDetailPage /> },
          { path: '/enquiries', element: <EnquiriesListPage /> },
          { path: '/enquiries/:id', element: <EnquiryDetailPage /> },
          { path: '/students', element: <StudentsListPage /> },
          { path: '/students/:id', element: <StudentDetailPage /> },
          { path: '/payments', element: <PaymentsPage /> },
          { path: '/documents', element: <DocumentsPage /> },
          {
            // Lazy: the chart library is only downloaded when someone opens Reports.
            path: '/reports',
            lazy: () =>
              import('../features/reports/reports-page').then((m) => ({
                Component: m.ReportsPage,
              })),
          },
          { path: '/complaints', element: <ComplaintsPage /> },
          {
            path: '/settings',
            element: <SettingsLayout />,
            children: [
              { index: true, element: <Navigate to="organization" replace /> },
              { path: 'organization', element: <OrganizationSettings /> },
              { path: 'branches', element: <BranchesSettings /> },
              { path: 'team', element: <TeamSettings /> },
              { path: 'agreements', element: <AgreementTemplatesSettings /> },
              { path: 'checklists', element: <ChecklistsSettings /> },
              { path: 'audit', element: <AuditSettings /> },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);
