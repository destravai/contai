import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { SplashScreen } from '../welcome/SplashScreen';

/** Rotas que exigem login. */
export function RequireAuth() {
  const { session } = useAuth();
  const location = useLocation();
  if (session === undefined) return <SplashScreen />;
  if (!session) return <Navigate to="/bem-vindo" replace state={{ from: location.pathname }} />;
  return <Outlet />;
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
