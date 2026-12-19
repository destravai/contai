import type { ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import { RedirectIfAuthenticated, RequireAuth } from '../features/auth/guards';
import { WelcomePage } from '../features/welcome/WelcomePage';
import { LoginPage } from '../features/auth/LoginPage';
import { SignupPage } from '../features/auth/SignupPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { HomePage } from '../features/home/HomePage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { AppLayout } from './AppLayout';
import { NotFoundPage } from './NotFoundPage';
import { RouteErrorPage } from './RouteErrorPage';

/**
 * Telas menos usadas vêm em pedaços separados, baixados ao abrir. O service worker guarda todos os
 * pedaços, então continuam abrindo sem internet.
 */
function lazyPage<M extends Record<string, unknown>>(
  load: () => Promise<M>,
  name: keyof M & string,
) {
  return { lazy: async () => ({ Component: (await load())[name] as ComponentType }) };
}

export const routes = [
  {
    errorElement: <RouteErrorPage />,
    children: [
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
      {
        path: '/convite',
        ...lazyPage(() => import('../features/household/InvitePage'), 'InvitePage'),
      },
      // Públicos: lidos antes de criar a conta.
      { path: '/termos', ...lazyPage(() => import('../features/privacy/LegalDocs'), 'TermsPage') },
      {
        path: '/politica',
        ...lazyPage(() => import('../features/privacy/LegalDocs'), 'PolicyPage'),
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/configurar',
            ...lazyPage(() => import('../features/onboarding/OnboardingPage'), 'OnboardingPage'),
          },
          {
            element: <AppLayout />,
            children: [
              { index: true, element: <HomePage /> },
              {
                path: 'fotografia',
                ...lazyPage(() => import('../features/snapshot/SnapshotPage'), 'SnapshotPage'),
              },
              {
                path: 'painel',
                ...lazyPage(() => import('../features/dashboard/DashboardPage'), 'DashboardPage'),
              },
              {
                path: 'alertas',
                ...lazyPage(() => import('../features/alerts/AlertsPage'), 'AlertsPage'),
              },
              {
                path: 'fechamento',
                ...lazyPage(() => import('../features/closing/ClosingPage'), 'ClosingPage'),
              },
              { path: 'lancamentos', element: <TransactionsPage /> },
              {
                path: 'revisao',
                ...lazyPage(() => import('../features/transactions/ReviewPage'), 'ReviewPage'),
              },
              {
                path: 'importar',
                ...lazyPage(() => import('../features/transactions/ImportPage'), 'ImportPage'),
              },
              {
                path: 'planejamento',
                ...lazyPage(() => import('../features/planning/PlanningPage'), 'PlanningPage'),
              },
              {
                path: 'configuracoes/regras',
                ...lazyPage(() => import('../features/transactions/RulesPage'), 'RulesPage'),
              },
              { path: 'configuracoes', element: <SettingsPage /> },
              {
                path: 'privacidade',
                ...lazyPage(() => import('../features/privacy/PrivacyPage'), 'PrivacyPage'),
              },
              {
                path: 'sincronizacao',
                ...lazyPage(() => import('../features/sync/SyncCenterPage'), 'SyncCenterPage'),
              },
              {
                path: 'captura',
                ...lazyPage(
                  () => import('../features/capture/ConnectedAppsPage'),
                  'ConnectedAppsPage',
                ),
              },
              {
                path: 'capturas',
                ...lazyPage(
                  () => import('../features/capture/CaptureReviewPage'),
                  'CaptureReviewPage',
                ),
              },
              {
                path: 'assistente',
                ...lazyPage(() => import('../features/assistant/AssistantPage'), 'AssistantPage'),
              },
              {
                path: 'metas',
                ...lazyPage(() => import('../features/projections/GoalsPage'), 'GoalsPage'),
              },
              {
                path: 'simular',
                ...lazyPage(() => import('../features/projections/SimulatePage'), 'SimulatePage'),
              },
              {
                path: 'domicilio',
                ...lazyPage(() => import('../features/household/HouseholdPage'), 'HouseholdPage'),
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
