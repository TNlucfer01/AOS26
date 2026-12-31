// AOS26: every page address of the owner website.
// `handle.crumb` is the name the top bar shows for the page.
// Every owner page sits behind RequireOwner (login check, M01). Only the
// login and new-password pages (owner, and the Academy app's #4), and the
// Student app's download page are open without a login.
import { createBrowserRouter } from 'react-router';
import { AppShell } from './components/AppShell.jsx';
import { RequireOwner } from './components/RequireOwner.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { AcademyResetPasswordPage, ResetPasswordPage } from './pages/ResetPasswordPage.jsx';
import { navItems } from './components/navItems.js';
import { DashboardPage } from './pages/dashboard/DashboardPage.jsx';
import { ComingSoonPage } from './pages/ComingSoonPage.jsx';
import { ComponentsPage } from './pages/ComponentsPage.jsx';
import { PageError } from './pages/PageError.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { StudentAppPage } from './pages/StudentAppPage.jsx';
import { PackagesPage } from './pages/packages/PackagesPage.jsx';
import { AcademiesPage } from './pages/academies/AcademiesPage.jsx';
import { AcademyFormPage } from './pages/academies/AcademyFormPage.jsx';
import { AcademyDetailPage } from './pages/academies/AcademyDetailPage.jsx';
import { AssessmentResultsPage } from './pages/academies/AssessmentResultsPage.jsx';
import { AttemptAnswersPage } from './pages/academies/AttemptAnswersPage.jsx';
import { PaymentsPage } from './pages/payments/PaymentsPage.jsx';
import { ReceiptPage } from './pages/payments/ReceiptPage.jsx';
import { QuestionBankPage } from './pages/questions/QuestionBankPage.jsx';
import { QuestionLevelPage } from './pages/questions/QuestionLevelPage.jsx';
import { AllAssessmentsPage } from './pages/assessments/AllAssessmentsPage.jsx';
import { StudentsPage } from './pages/students/StudentsPage.jsx';
import { ImportStudentsPage } from './pages/students/ImportStudentsPage.jsx';
import { StudentPortfolioPage } from './pages/students/StudentPortfolioPage.jsx';
import { SettingsPage } from './pages/settings/SettingsPage.jsx';
import { AccountPage } from './pages/account/AccountPage.jsx';
import { CompetitionsPage } from './pages/competitions/CompetitionsPage.jsx';
import { CompetitionFormPage } from './pages/competitions/CompetitionFormPage.jsx';
import { CompetitionDetailPage } from './pages/competitions/CompetitionDetailPage.jsx';
import { CertificatesPage } from './pages/competitions/CertificatesPage.jsx';

// Pages that are built so far, by address. The rest show "Coming soon".
const builtPages = {
  '/academies': <AcademiesPage />,
  '/packages': <PackagesPage />,
  '/payments': <PaymentsPage />,
  '/questions': <QuestionBankPage />,
  '/assessments': <AllAssessmentsPage />,
  '/students': <StudentsPage />,
  '/competitions': <CompetitionsPage />,
  '/settings': <SettingsPage />,
};

/** A page that breaks shows our own words, and only in its own place. */
const withErrorPage = (route) => ({ ...route, errorElement: <PageError /> });

const routes = [
  { path: '/login', element: <LoginPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/academy/reset-password', element: <AcademyResetPasswordPage /> },
  // In messages families have already got: never change this address.
  { path: '/student-app', element: <StudentAppPage /> },
  {
    element: <RequireOwner />,
    children: [
      // Printable pages open in their own tab, without the sidebar.
      { path: '/payments/:id/receipt', element: <ReceiptPage /> },
      { path: '/competitions/:id/certificates', element: <CertificatesPage /> },
      {
        path: '/',
        element: <AppShell />,
        children: [
          { index: true, element: <DashboardPage />, handle: { crumb: 'Dashboard' } },
          ...navItems
            .filter((item) => item.path !== '/')
            .map((item) => ({
              path: item.path.slice(1),
              element: builtPages[item.path] ?? (
                <ComingSoonPage title={item.label} module={item.module} icon={item.icon} />
              ),
              handle: { crumb: item.label },
            })),
          { path: 'account', element: <AccountPage />, handle: { crumb: 'My account' } },
          {
            path: 'competitions/new',
            element: <CompetitionFormPage />,
            handle: { crumb: 'New competition' },
          },
          { path: 'competitions/:id', element: <CompetitionDetailPage />, handle: { crumb: 'Competition' } },
          {
            path: 'competitions/:id/edit',
            element: <CompetitionFormPage />,
            handle: { crumb: 'Edit competition' },
          },
          {
            path: 'academies/new',
            element: <AcademiesPage initialAddOpen />,
            handle: { crumb: 'Academies' },
          },
          { path: 'questions/:level', element: <QuestionLevelPage />, handle: { crumb: 'Level' } },
          { path: 'academies/:id', element: <AcademyDetailPage />, handle: { crumb: 'Academy' } },
          {
            path: 'students/import',
            element: <ImportStudentsPage />,
            handle: { crumb: 'Import from Excel' },
          },
          { path: 'students/:id', element: <StudentPortfolioPage />, handle: { crumb: 'Student' } },
          {
            path: 'academies/:id/assessments/:assessmentId',
            element: <AssessmentResultsPage />,
            handle: { crumb: 'Assessment results' },
          },
          {
            path: 'academies/:id/assessments/:assessmentId/attempts/:attemptId',
            element: <AttemptAnswersPage />,
            handle: { crumb: 'Student answers' },
          },
          {
            path: 'academies/:id/edit',
            element: <AcademyFormPage key="edit" />,
            handle: { crumb: 'Edit academy' },
          },
          // Every Figma component on one page, to check them against the design.
          { path: 'components', element: <ComponentsPage />, handle: { crumb: 'Components' } },
          { path: '*', element: <NotFoundPage />, handle: { crumb: 'Not found' } },
        ].map(withErrorPage),
      },
    ],
  },
];

export const router = createBrowserRouter(routes.map(withErrorPage));
