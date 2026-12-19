import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { forgetUserCache } from '../../sync/persist';
import { syncEngine } from '../../sync/SyncProvider';
import { keystore } from '../household/keystore';

interface AuthState {
  /** `undefined` enquanto a sessão salva ainda está sendo lida. */
  session: Session | null | undefined;
  user: User | null;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      // Sair apaga o que ficou neste aparelho: cópia local dos dados e alterações não enviadas.
      signOut: async () => {
        const userId = session?.user.id;
        if (userId) {
          await forgetUserCache(userId);
          await keystore.forgetUser(userId);
          await syncEngine.discardAll().catch(() => undefined);
        }
        const { error } = await supabase.auth.signOut();
        // Sem conexão o servidor não responde: encerra pelo menos a sessão deste aparelho.
        if (error) await supabase.auth.signOut({ scope: 'local' });
      },
    }),
    [session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
