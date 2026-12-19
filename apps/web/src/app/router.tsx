import { createBrowserRouter } from 'react-router';
import { RedirectIfAuthenticated, RequireAuth } from '../features/auth/guards';
import { WelcomePage } from '../features/welcome/WelcomePage';
import { LoginPage } from '../features/auth/LoginPage';
import { SignupPage } from '../features/auth/SignupPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { HomePage } from '../features/home/HomePage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';
import { SnapshotPage } from '../features/snapshot/SnapshotPage';
import { PlanningPage } from '../features/planning/PlanningPage';
import { PrivacyPage } from '../features/privacy/PrivacyPage';
import { SyncCenterPage } from '../features/sync/SyncCenterPage';
import { ConnectedAppsPage } from '../features/capture/ConnectedAppsPage';
import { CaptureReviewPage } from '../features/capture/CaptureReviewPage';
import { GoalsPage } from '../features/projections/GoalsPage';
import { SimulatePage } from '../features/projections/SimulatePage';
import { AssistantPage } from '../features/assistant/AssistantPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { ReviewPage } from '../features/transactions/ReviewPage';
import { ImportPage } from '../features/transactions/ImportPage';
import { RulesPage } from '../features/transactions/RulesPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { AlertsPage } from '../features/alerts/AlertsPage';
import { ClosingPage } from '../features/closing/ClosingPage';
import { HouseholdPage } from '../features/household/HouseholdPage';
import { InvitePage } from '../features/household/InvitePage';
import { AppLayout } from './AppLayout';
import { NotFoundPage } from './NotFoundPage';

export const routes = [
  {
    element: <RedirectIfAuthenticated />,
    children: [
      { path: '/bem-vindo', element: <WelcomePage /> },
      { path: '/entrar', element: <LoginPage /> },
      { path: '/cadastro', element: <SignupPage /> },
      { path: '/esqueci-senha', element: <ForgotPasswordPage /> },
    ],
  },
  { path: '/redefinir-senha', element: <ResetPasswordPage /> },
  // Público: o link chega antes do login; a página guarda o convite e pede para entrar.
  { path: '/convite', element: <InvitePage /> },
  {
    element: <RequireAuth />,
    children: [
      { path: '/configurar', element: <OnboardingPage /> },
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'fotografia', element: <SnapshotPage /> },
          { path: 'painel', element: <DashboardPage /> },
          { path: 'alertas', element: <AlertsPage /> },
          { path: 'fechamento', element: <ClosingPage /> },
          { path: 'lancamentos', element: <TransactionsPage /> },
          { path: 'revisao', element: <ReviewPage /> },
          { path: 'importar', element: <ImportPage /> },
          { path: 'planejamento', element: <PlanningPage /> },
          { path: 'configuracoes/regras', element: <RulesPage /> },
          { path: 'configuracoes', element: <SettingsPage /> },
          { path: 'privacidade', element: <PrivacyPage /> },
          { path: 'sincronizacao', element: <SyncCenterPage /> },
          { path: 'captura', element: <ConnectedAppsPage /> },
          { path: 'capturas', element: <CaptureReviewPage /> },
          { path: 'assistente', element: <AssistantPage /> },
          { path: 'metas', element: <GoalsPage /> },
          { path: 'simular', element: <SimulatePage /> },
          { path: 'domicilio', element: <HouseholdPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];

export const router = createBrowserRouter(routes);
