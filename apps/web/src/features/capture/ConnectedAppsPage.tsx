import { useState } from 'react';
import { Link } from 'react-router';
import { BellRing, Settings2, ShieldOff, Smartphone } from 'lucide-react';
import { Banner, Button, Card, useToast } from '../../design-system';
import { isCaptureAvailable, NotificationCapture } from '../../native/notificationCapture';
import { formatWhen, plural } from '../sync/model';
import {
  CONSENT_VERSION,
  useDevices,
  useNativeStatus,
  useRegisterDevice,
  useRevokeAllHere,
  useRevokeRemote,
  useSetAppConsent,
  useSupportedApps,
  type DeviceRow,
  type SupportedAppRow,
} from './api';
import { appName } from './model';
import { PurgeCaptureCard } from './PurgeCaptureCard';
import styles from './Capture.module.css';

const STATUS_LABEL: Record<SupportedAppRow['status'], string> = {
  calibrating: 'em calibração',
  active: 'reconhecido',
  disabled: 'desativado',
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.';
}

function ConsentText() {
  return (
    <>
      <p className={styles.muted}>
        Ao ligar um app abaixo, você autoriza o ContAI, neste aparelho, a ler as notificações{' '}
        <strong>somente daquele app</strong> para sugerir lançamentos (termo {CONSENT_VERSION}):
      </p>
      <ul className={styles.bullets}>
        <li>Notificações de outros apps são ignoradas antes de qualquer leitura.</li>
        <li>
          O texto da notificação fica guardado cifrado só neste aparelho, por até 72 horas, para
          você revisar. Ele nunca é enviado ao servidor nem a terceiros.
        </li>
        <li>
          Só sobem os campos que você confirmar: tipo, valor, data e hora, estabelecimento,
          categoria e forma de pagamento.
        </li>
        <li>Nenhuma senha de banco é pedida e nenhum site de banco é acessado.</li>
        <li>Você pode desligar cada app ou revogar tudo a qualquer momento.</li>
      </ul>
    </>
  );
}

function DeviceList({ devices, currentId }: { devices: DeviceRow[]; currentId: string | null }) {
  const toast = useToast();
  const revoke = useRevokeRemote();
  const [confirming, setConfirming] = useState<string | null>(null);
  const catalog = useSupportedApps().data;
  if (devices.length === 0) {
    return <p className={styles.muted}>Nenhum aparelho Android registrado na sua conta.</p>;
  }
  return (
    <ul className={styles.list}>
      {devices.map((d) => {
        const on = d.connected_apps.filter((a) => a.enabled);
        const revoked = Boolean(d.revoked_at);
        return (
          <li key={d.id} className={styles.item}>
            <div className={styles.itemMain}>
              <p className={styles.itemTitle}>
                {d.model ?? 'Aparelho Android'}
                {d.id === currentId ? ' (este aparelho)' : ''}
              </p>
              <p className={styles.muted}>
                {revoked
                  ? `Revogado ${formatWhen(new Date(d.revoked_at!))}`
                  : on.length
                    ? `Lendo: ${on.map((a) => appName(a.package_name, catalog)).join(', ')}`
                    : 'Nenhum app ligado'}
                {d.last_seen_at ? ` · visto ${formatWhen(new Date(d.last_seen_at))}` : ''}
              </p>
            </div>
            {!revoked && d.id !== currentId ? (
              <div className={styles.actions}>
                {confirming === d.id ? (
                  <>
                    <Button
                      size="small"
                      variant="danger"
                      loading={revoke.isPending}
                      onClick={() =>
                        revoke.mutate(
                          { deviceId: d.id },
                          {
                            onSuccess: () => {
                              setConfirming(null);
                              toast({
                                message:
                                  'Aparelho revogado. O servidor recusa novas capturas dele a partir de agora.',
                              });
                            },
                            onError: (e) => toast({ message: errorText(e) }),
                          },
                        )
                      }
                    >
                      Revogar mesmo
                    </Button>
                    <Button size="small" variant="ghost" onClick={() => setConfirming(null)}>
                      Manter
                    </Button>
                  </>
                ) : (
                  <Button size="small" variant="secondary" onClick={() => setConfirming(d.id)}>
                    Revogar aparelho
                  </Button>
                )}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** No navegador: só informação e revogação remota. Nada é capturado nem simulado. */
function BrowserView() {
  const catalog = useSupportedApps();
  const devices = useDevices();
  // O servidor só apaga capturas dos aparelhos da própria pessoa.
  const hasDevice = (devices.data ?? []).length > 0;
  return (
    <>
      <Banner tone="warning">
        Integração pendente neste navegador. A leitura de notificações só existe no app Android do
        ContAI (APK), que ainda não está disponível para instalação. Nenhuma captura é feita nem
        simulada aqui.
      </Banner>
      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>Apps de banco previstos</h2>
        {catalog.isPending ? <p className={styles.muted}>Carregando…</p> : null}
        {catalog.error ? <p className={styles.error}>Não foi possível carregar a lista.</p> : null}
        <ul className={styles.list}>
          {(catalog.data ?? []).map((a) => (
            <li key={a.package_name} className={styles.item}>
              <span className={styles.itemTitle}>{a.display_name}</span>
              <span className={styles.badge}>{STATUS_LABEL[a.status]}</span>
            </li>
          ))}
        </ul>
        <p className={styles.muted}>
          Em calibração: o formato das notificações deste app ainda não foi conferido com
          notificações reais. Cada captura chega para você revisar e confirmar o valor.
        </p>
      </Card>
      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>
          <Smartphone size={18} aria-hidden="true" /> Aparelhos registrados
        </h2>
        {devices.isPending ? <p className={styles.muted}>Carregando…</p> : null}
        {devices.data ? <DeviceList devices={devices.data} currentId={null} /> : null}
      </Card>
      {hasDevice && catalog.data ? <PurgeCaptureCard apps={catalog.data} /> : null}
    </>
  );
}

function NativeView() {
  const toast = useToast();
  const status = useNativeStatus();
  const register = useRegisterDevice();
  const deviceId = register.deviceId;
  const catalog = useSupportedApps();
  const devices = useDevices();
  const consent = useSetAppConsent(deviceId);
  const revokeAll = useRevokeAllHere(deviceId);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const s = status.data;

  if (status.isPending) return <p className={styles.muted}>Verificando o aparelho…</p>;
  if (!s) {
    return (
      <Banner tone="negative">Não foi possível falar com o módulo Android. Reabra o app.</Banner>
    );
  }
  const enabled = s.apps.filter((a) => a.enabled).map((a) => a.packageName);

  return (
    <>
      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>
          <BellRing size={18} aria-hidden="true" /> Acesso às notificações
        </h2>
        {s.listenerEnabled ? (
          <Banner tone="positive">Acesso às notificações ligado para o ContAI.</Banner>
        ) : (
          <>
            <Banner tone="warning">
              O Android ainda não deu ao ContAI acesso às notificações. Sem isso nada é lido.
            </Banner>
            <div className={styles.actions}>
              <Button
                icon={<Settings2 size={16} />}
                onClick={() => void NotificationCapture.openListenerSettings()}
              >
                Abrir configurações
              </Button>
            </div>
            {s.androidVersion >= 33 ? (
              <p className={styles.muted}>
                Se o Android mostrar “Configuração restrita”, abra{' '}
                <button
                  type="button"
                  className={styles.inlineLink}
                  onClick={() => void NotificationCapture.openAppDetails()}
                >
                  os detalhes do app
                </button>
                , toque no menu ⋮ e em “Permitir configurações restritas”. Depois volte aqui.
              </p>
            ) : null}
          </>
        )}
        {!deviceId ? (
          <p className={styles.muted}>
            {register.isError
              ? 'Não foi possível registrar este aparelho.'
              : 'Registrando este aparelho…'}
          </p>
        ) : null}
      </Card>

      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>Aplicativos conectados</h2>
        <ConsentText />
        <ul className={styles.list}>
          {s.apps.map((a) => {
            const row = catalog.data?.find((c) => c.package_name === a.packageName);
            return (
              <li key={a.packageName} className={styles.item}>
                <div className={styles.itemMain}>
                  <p className={styles.itemTitle}>{a.displayName}</p>
                  <p className={styles.muted}>
                    {a.installed ? 'Instalado' : 'Não instalado neste aparelho'}
                    {row ? ` · ${STATUS_LABEL[row.status]}` : ''}
                  </p>
                </div>
                <label className={styles.toggle}>
                  <input
                    type="checkbox"
                    checked={a.enabled}
                    disabled={!deviceId || consent.isPending || row?.status === 'disabled'}
                    onChange={(e) =>
                      consent.mutate(
                        { packageName: a.packageName, enabled: e.target.checked },
                        {
                          onSuccess: (_, v) =>
                            toast({
                              message: v.enabled
                                ? `${a.displayName}: leitura autorizada.`
                                : `${a.displayName}: leitura desligada e capturas guardadas apagadas.`,
                            }),
                          onError: (err) => toast({ message: errorText(err) }),
                        },
                      )
                    }
                  />
                  {a.enabled ? 'Ligado' : 'Desligado'}
                </label>
              </li>
            );
          })}
        </ul>
        <p className={styles.muted}>
          {plural(s.pendingCount, 'captura guardada', 'capturas guardadas')} para revisar.{' '}
          <Link to="/capturas">Revisar capturas</Link>
        </p>
      </Card>

      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>
          <ShieldOff size={18} aria-hidden="true" /> Revogar tudo neste aparelho
        </h2>
        <p className={styles.muted}>
          Desliga todos os apps, apaga as capturas guardadas no aparelho e registra a revogação. Os
          lançamentos que você já confirmou continuam na sua conta.
        </p>
        <div className={styles.actions}>
          {confirmRevoke ? (
            <>
              <Button
                variant="danger"
                loading={revokeAll.isPending}
                onClick={() =>
                  revokeAll.mutate(enabled, {
                    onSuccess: () => {
                      setConfirmRevoke(false);
                      toast({ message: 'Captura revogada neste aparelho.' });
                    },
                    onError: (e) => toast({ message: errorText(e) }),
                  })
                }
              >
                Revogar mesmo
              </Button>
              <Button variant="ghost" onClick={() => setConfirmRevoke(false)}>
                Cancelar
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmRevoke(true)}>
              Revogar tudo
            </Button>
          )}
        </div>
      </Card>

      {catalog.data ? <PurgeCaptureCard apps={catalog.data} /> : null}

      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>
          <Smartphone size={18} aria-hidden="true" /> Aparelhos registrados
        </h2>
        {devices.data ? <DeviceList devices={devices.data} currentId={deviceId} /> : null}
      </Card>
    </>
  );
}

export function ConnectedAppsPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.header}>Captura de notificações</h1>
      {isCaptureAvailable() ? <NativeView /> : <BrowserView />}
    </div>
  );
}
