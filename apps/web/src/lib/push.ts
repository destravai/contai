import { useCallback, useEffect, useState } from 'react';
import { b64urlDecode, b64urlEncode } from '@contai/jobs';
import { supabase } from './supabase';

// ---------------------------------------------------------------------------
// Notificações push (opt-in por aparelho). Só a chave pública VAPID vive no app;
// a privada fica no Vault e só o job diário a usa.
// ---------------------------------------------------------------------------

export type PushSupport =
  | 'supported'
  /** O navegador não tem Push API (ou falta a chave pública no build). */
  | 'unsupported'
  /** iPhone/iPad: push só funciona com o app instalado na tela de início. */
  | 'needs-install';

export const VAPID_PUBLIC_KEY: string | undefined = import.meta.env.VITE_VAPID_PUBLIC_KEY;

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported';
  const hasApi =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!hasApi) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  return VAPID_PUBLIC_KEY ? 'supported' : 'unsupported';
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.ready;
}

export interface PushState {
  support: PushSupport;
  permission: NotificationPermission | 'unknown';
  subscribed: boolean;
  showDetails: boolean;
}

/** A inscrição deste aparelho, se houver (e a preferência salva no banco). */
async function readState(): Promise<PushState> {
  const support = pushSupport();
  if (support !== 'supported') {
    return { support, permission: 'unknown', subscribed: false, showDetails: false };
  }
  const sub = await (await registration()).pushManager.getSubscription();
  let showDetails = false;
  if (sub) {
    const { data } = await supabase
      .from('push_subscriptions')
      .select('show_details')
      .eq('endpoint', sub.endpoint)
      .maybeSingle();
    showDetails = Boolean((data as { show_details?: boolean } | null)?.show_details);
  }
  return { support, permission: Notification.permission, subscribed: Boolean(sub), showDetails };
}

export async function subscribePush(showDetails: boolean): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('permission-denied');
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64urlDecode(VAPID_PUBLIC_KEY!),
    }));
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh ?? b64urlEncode(new Uint8Array(sub.getKey('p256dh')!));
  const auth = json.keys?.auth ?? b64urlEncode(new Uint8Array(sub.getKey('auth')!));
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_show_details: showDetails,
  });
  if (error) {
    await sub.unsubscribe();
    throw error;
  }
}

export async function unsubscribePush(): Promise<void> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

export async function setPushDetails(showDetails: boolean): Promise<void> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  const { error } = await supabase
    .from('push_subscriptions')
    .update({ show_details: showDetails })
    .eq('endpoint', sub.endpoint);
  if (error) throw error;
}

export function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  const refresh = useCallback(async () => setState(await readState()), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { state, refresh };
}
