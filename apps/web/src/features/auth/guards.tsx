import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { SplashScreen } from '../welcome/SplashScreen';
import { readPendingInvite } from '../household/pendingInvite';
import { TermsGate } from '../privacy/TermsGate';

/** Rotas que exigem login. */
export function RequireAuth() {
  const { session } = useAuth();
  const location = useLocation();
  if (session === undefined) return <SplashScreen />;
  if (!session) return <Navigate to="/bem-vindo" replace state={{ from: location.pathname }} />;
  // Convite aberto antes do login: retoma assim que a pessoa entra.
  if (readPendingInvite()) return <Navigate to="/convite" replace />;
  return (
    <TermsGate>
      <Outlet />
    </TermsGate>
  );
}

/** Rotas públicas (boas-vindas, login): quem já está logado vai para o app. */
export function RedirectIfAuthenticated() {
  const { session } = useAuth();
  const location = useLocation();
  if (session === undefined) return <SplashScreen />;
  if (session) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from && from.startsWith('/') ? from : '/'} replace />;
  }
  return <Outlet />;
}
