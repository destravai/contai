import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PaymentMethod } from '@contai/shared';
import { supabase } from '../../lib/supabase';
import {
  isCaptureAvailable,
  NotificationCapture,
  type NativeCapture,
} from '../../native/notificationCapture';

/** Versão do texto de consentimento mostrado em /captura (gravada em `consents`). */
export const CONSENT_VERSION = 'captura-v1';

async function must<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

/**
 * Prefixo das consultas ao plugin. Nunca vão para a cópia local do IndexedDB: a lista de capturas
 * traz o texto das notificações, que só pode existir no armazenamento cifrado do Android.
 */
export const NATIVE_KEY = 'native-capture';

export const captureKeys = {
  catalog: ['supported_apps'] as const,
  devices: ['devices'] as const,
  status: [NATIVE_KEY, 'status'] as const,
  list: [NATIVE_KEY, 'list'] as const,
};

export interface SupportedAppRow {
  package_name: string;
  display_name: string;
  status: 'calibrating' | 'active' | 'disabled';
}

export interface DeviceRow {
  id: string;
  user_id: string;
  model: string | null;
  app_version: string | null;
  registered_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
  connected_apps: {
    package_name: string;
    enabled: boolean;
    consented_at: string | null;
    last_capture_at: string | null;
  }[];
}

export function useSupportedApps() {
  return useQuery({
    queryKey: captureKeys.catalog,
    queryFn: () =>
      must<SupportedAppRow[]>(
        supabase
          .from('supported_apps')
          .select('package_name, display_name, status')
          .order('display_name'),
      ),
    staleTime: 10 * 60_000,
  });
}

export function useDevices() {
  return useQuery({
    queryKey: captureKeys.devices,
    queryFn: () =>
      must<DeviceRow[]>(
        supabase
          .from('devices')
          .select(
            'id, user_id, model, app_version, registered_at, last_seen_at, revoked_at, ' +
              'connected_apps (package_name, enabled, consented_at, last_capture_at)',
          )
          .order('registered_at', { ascending: false }),
      ),
  });
}

export function useNativeStatus() {
  const available = isCaptureAvailable();
  return useQuery({
    queryKey: captureKeys.status,
    queryFn: () => NotificationCapture.getStatus(),
    enabled: available,
    // Ao voltar das configurações do Android, a permissão pode ter mudado.
    refetchOnWindowFocus: 'always',
    staleTime: 0,
  });
}

/** Registra esta instalação no servidor (uma vez por login) e guarda o id no aparelho. */
export function useRegisterDevice() {
  const qc = useQueryClient();
  const status = useNativeStatus();
  const s = status.data;
  const register = useMutation({
    mutationFn: async () => {
      const id = await must<string>(
        supabase.rpc('register_device', {
          p_install_id: s!.installId,
          p_model: s!.model,
          p_app_version: s!.appVersion,
        }),
      );
      await NotificationCapture.setDeviceId({ deviceId: id });
      return id;
    },
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: captureKeys.status }),
        qc.invalidateQueries({ queryKey: captureKeys.devices }),
      ]),
  });
  const { mutate, isIdle } = register;
  useEffect(() => {
    if (s && isIdle) mutate();
  }, [s, isIdle, mutate]);
  return { deviceId: register.data ?? s?.deviceId ?? null, ...register };
}

/**
 * Liga/desliga um app. Ligar: grava o consentimento no servidor antes de liberar no aparelho
 * (sem registro de consentimento, nada é capturado). Desligar: para no aparelho na hora e depois
 * avisa o servidor.
 */
export function useSetAppConsent(deviceId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ packageName, enabled }: { packageName: string; enabled: boolean }) => {
      if (!deviceId) throw new Error('Aparelho ainda não registrado.');
      const server = () =>
        must(
          supabase.rpc('set_app_consent', {
            p_device: deviceId,
            p_package: packageName,
            p_enabled: enabled,
            p_version: CONSENT_VERSION,
          }),
        );
      if (enabled) {
        await server();
        await NotificationCapture.setAppEnabled({ packageName, enabled });
      } else {
        await NotificationCapture.setAppEnabled({ packageName, enabled });
        await server();
      }
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: captureKeys.status }),
        qc.invalidateQueries({ queryKey: captureKeys.list }),
        qc.invalidateQueries({ queryKey: captureKeys.devices }),
      ]),
  });
}

/** Revoga tudo neste aparelho: para a captura, apaga a fila local e registra a revogação. */
export function useRevokeAllHere(deviceId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabledPackages: string[]) => {
      await NotificationCapture.revokeAll();
      if (!deviceId) return;
      for (const p of enabledPackages) {
        await must(
          supabase.rpc('set_app_consent', {
            p_device: deviceId,
            p_package: p,
            p_enabled: false,
            p_version: CONSENT_VERSION,
          }),
        );
      }
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: [NATIVE_KEY] }),
        qc.invalidateQueries({ queryKey: captureKeys.devices }),
      ]),
  });
}

/** Revogação feita de outro lugar (ex.: navegador): o servidor passa a recusar na hora. */
export function useRevokeRemote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { deviceId: string; packageName?: string }) =>
      v.packageName
        ? must(
            supabase.rpc('set_app_consent', {
              p_device: v.deviceId,
              p_package: v.packageName,
              p_enabled: false,
              p_version: CONSENT_VERSION,
            }),
          )
        : must(supabase.rpc('revoke_device', { p_device: v.deviceId, p_version: CONSENT_VERSION })),
    onSettled: () => qc.invalidateQueries({ queryKey: captureKeys.devices }),
  });
}

export function useNativeCaptures() {
  return useQuery({
    queryKey: captureKeys.list,
    queryFn: async () => (await NotificationCapture.listCaptures()).captures,
    enabled: isCaptureAvailable(),
    staleTime: 0,
  });
}

/** Atualiza a lista quando o serviço guarda uma captura nova. */
export function useCaptureEvents() {
  const qc = useQueryClient();
  useEffect(() => {
    if (!isCaptureAvailable()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    let cancelled = false;
    void NotificationCapture.addListener('captureQueued', () => {
      void qc.invalidateQueries({ queryKey: [NATIVE_KEY] });
    }).then((h) => {
      if (cancelled) void h.remove();
      else handle = h;
    });
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, [qc]);
}

export interface ReviewedCapture {
  capture: NativeCapture;
  type: 'expense' | 'income';
  amountCents: number;
  merchant: string;
  merchantNormalized: string | null;
  paymentMethod: PaymentMethod | null;
  categoryId: string | null;
  parseStatus: 'parsed' | 'partial' | 'unparsed';
  parserVersion: number;
}

export interface IngestResult {
  external_id: string;
  status: 'created' | 'duplicate' | 'rejected';
  reason?: string;
  transaction_id?: string;
}

/**
 * Envia uma captura revisada. Só sobem campos estruturados que o usuário confirmou — nunca o
 * título ou o texto da notificação. Criada ou repetida: some da fila do aparelho.
 */
export function useSendCapture(deviceId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (r: ReviewedCapture): Promise<IngestResult> => {
      if (!deviceId) throw new Error('Aparelho ainda não registrado.');
      const [result] = await must<IngestResult[]>(
        supabase.rpc('ingest_captures', {
          p_device: deviceId,
          p_items: [
            {
              external_id: r.capture.id,
              package_name: r.capture.packageName,
              posted_at: new Date(r.capture.postedAt).toISOString(),
              type: r.type,
              amount_cents: r.amountCents,
              merchant_raw: r.merchant.trim() || null,
              merchant_normalized: r.merchantNormalized,
              payment_method: r.paymentMethod,
              category_id: r.categoryId,
              parse_status: r.parseStatus,
              parser_version: r.parserVersion,
            },
          ],
        }),
      );
      if (!result) throw new Error('Resposta vazia do servidor.');
      if (result.status !== 'rejected') {
        await NotificationCapture.removeCaptures({ ids: [r.capture.id] });
      }
      return result;
    },
    onSuccess: (r) => {
      if (r.status === 'created') {
        void qc.invalidateQueries({ queryKey: ['transactions'] });
        void qc.invalidateQueries({ queryKey: ['month'] });
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [NATIVE_KEY] }),
  });
}

export function useDiscardCapture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => NotificationCapture.removeCaptures({ ids }),
    onSettled: () => qc.invalidateQueries({ queryKey: [NATIVE_KEY] }),
  });
}

export interface PurgeResult {
  capturas: number;
  lancamentos: number;
  /** Capturas ainda não enviadas, apagadas do armazenamento do Android. */
  noAparelho: number;
}

/**
 * Apaga os dados da captura dos aparelhos da própria pessoa: o registro das capturas no servidor,
 * os lançamentos criados a partir delas (os confirmados ficam, se pedido) e, no Android, as
 * capturas que ainda esperam revisão.
 */
export function usePurgeCaptureData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { packageName: string | null; keepConfirmed: boolean }) => {
      const server = await must<{ capturas: number; lancamentos: number }>(
        supabase.rpc('purge_capture_data', {
          p_package: v.packageName,
          p_keep_confirmed: v.keepConfirmed,
        }),
      );
      let noAparelho = 0;
      if (isCaptureAvailable()) {
        const { captures } = await NotificationCapture.listCaptures();
        const ids = captures
          .filter((c) => v.packageName === null || c.packageName === v.packageName)
          .map((c) => c.id);
        if (ids.length > 0)
          noAparelho = (await NotificationCapture.removeCaptures({ ids })).removed;
      }
      return { ...server, noAparelho } satisfies PurgeResult;
    },
    onSettled: () => qc.invalidateQueries(),
  });
}
