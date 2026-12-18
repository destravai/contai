import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { AuthProvider } from '../features/auth/AuthProvider';
import { UpdatePrompt } from '../pwa/UpdatePrompt';
import { ToastProvider } from '../design-system';
import { applyTheme, storedTheme, watchSystemTheme } from '../lib/theme';
import { router } from './router';
import { UserDataProvider } from './UserDataProvider';

export function App() {
  useEffect(() => {
    applyTheme(storedTheme());
    return watchSystemTheme();
  }, []);

  return (
    <AuthProvider>
      <UserDataProvider>
        <ToastProvider>
          <RouterProvider router={router} />
          <UpdatePrompt />
        </ToastProvider>
      </UserDataProvider>
    </AuthProvider>
  );
}
