// Ponte com o plugin Kotlin `NotificationCapture` (só existe dentro do APK Android).
// No navegador, `isCaptureAvailable()` é falso e as telas mostram "integração pendente": nada é simulado.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeCaptureApp {
  packageName: string;
  displayName: string;
  installed: boolean;
  enabled: boolean;
}

export interface NativeCaptureStatus {
  supported: boolean;
  /** Acesso a notificações ligado nas configurações do Android. */
  listenerEnabled: boolean;
  installId: string;
  deviceId: string | null;
  model: string;
  appVersion: string;
  androidVersion: number;
  rulesVersion: number;
  pendingCount: number;
  apps: NativeCaptureApp[];
}

export interface NativeCapture {
  id: string;
  packageName: string;
  postedAt: number;
  title: string | null;
  text: string | null;
  capturedAt: number;
}

export interface NotificationCapturePlugin {
  getStatus(): Promise<NativeCaptureStatus>;
  setDeviceId(o: { deviceId: string }): Promise<void>;
  setAppEnabled(o: { packageName: string; enabled: boolean }): Promise<{ allowlist: string[] }>;
  revokeAll(): Promise<void>;
  listCaptures(): Promise<{ captures: NativeCapture[] }>;
  removeCaptures(o: { ids: string[] }): Promise<{ removed: number }>;
  openListenerSettings(): Promise<void>;
  openAppDetails(): Promise<void>;
  addListener(
    event: 'captureQueued',
    cb: (e: { id: string; packageName: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const NotificationCapture = registerPlugin<NotificationCapturePlugin>('NotificationCapture');

/** Verdadeiro só no APK Android com o plugin registrado. */
export function isCaptureAvailable(): boolean {
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('NotificationCapture')
  );
}
