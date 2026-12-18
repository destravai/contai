import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CloudOff, RefreshCw, Smartphone, TriangleAlert } from 'lucide-react';
import { formatBRL } from '@contai/shared';
import { Banner, Button, Card, useToast } from '../../design-system';
import { useOnline } from '../../lib/useOnline';
import { isCaptureAvailable } from '../../native/notificationCapture';
import { syncEngine, useSyncState } from '../../sync/SyncProvider';
import type { OutboxEntry } from '../../sync/outbox';
import { useDataUpdatedAt } from './hooks';
import { countEntries, formatWhen, plural } from './model';
import styles from './SyncCenter.module.css';

function EntryItem({ entry }: { entry: OutboxEntry }) {
  const toast = useToast();
  const [busy, setBusy] = useState<'retry' | 'discard' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const online = useOnline();
  const failed = entry.status === 'failed';
  const amount = entry.summary.amountCents;

  async function discard() {
    setBusy('discard');
    await syncEngine.discard(entry.id);
    toast({ message: 'Alteração descartada. Nada foi enviado.' });
  }

  return (
    <li className={`${styles.entry} ${failed ? styles.entryFailed : ''}`}>
      <div className={styles.entryMain}>
        <p className={styles.entryTitle}>
          <span>{entry.summary.title}</span>
          {typeof amount === 'number' ? (
            <span className="tabular">{formatBRL(amount, { signDisplay: 'exceptZero' })}</span>
          ) : null}
        </p>
        {entry.summary.detail ? <p className={styles.muted}>{entry.summary.detail}</p> : null}
        <p className={styles.muted}>
          Feito {formatWhen(new Date(entry.createdAt))}
          {entry.attempts > 0
            ? ` · ${plural(entry.attempts, 'tentativa', 'tentativas')}`
            : ' · ainda não enviado'}
        </p>
        {failed && entry.error ? <p className={styles.error}>{entry.error}</p> : null}
      </div>
      <div className={styles.entryActions}>
        {failed ? (
          <Button
            size="small"
            variant="secondary"
            disabled={!online}
            loading={busy === 'retry'}
            onClick={async () => {
              setBusy('retry');
              await syncEngine.retry(entry.id).catch(() => undefined);
              setBusy(null);
            }}
          >
            Tentar de novo
          </Button>
        ) : null}
        {confirming ? (
          <>
            <Button size="small" variant="danger" loading={busy === 'discard'} onClick={discard}>
              Descartar mesmo
            </Button>
            <Button size="small" variant="ghost" onClick={() => setConfirming(false)}>
              Manter
            </Button>
          </>
        ) : (
          <Button size="small" variant="ghost" onClick={() => setConfirming(true)}>
            Descartar
          </Button>
        )}
      </div>
    </li>
  );
}

export function SyncCenterPage() {
  const online = useOnline();
  const qc = useQueryClient();
  const { entries, flushing, lastFlushAt, lastResult, loaded } = useSyncState();
  const dataAt = useDataUpdatedAt();
  const counts = countEntries(entries);
  const pending = entries.filter((e) => e.status === 'pending');
  const failed = entries.filter((e) => e.status === 'failed');
  const [refreshing, setRefreshing] = useState(false);

  async function syncNow() {
    setRefreshing(true);
    try {
      await syncEngine.flush().catch(() => undefined);
      await qc.refetchQueries({ type: 'active' });
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.header}>Central de sincronização</h1>

      <Card className={styles.section}>
        <div className={styles.statusRow}>
          <span className={`${styles.dot} ${online ? styles.dotOn : styles.dotOff}`} />
          <strong>{online ? 'Conectado' : 'Sem conexão'}</strong>
        </div>
        <dl className={styles.facts}>
          <div>
            <dt>Dados na tela</dt>
            <dd>{dataAt ? `buscados ${formatWhen(dataAt)}` : 'ainda não carregados'}</dd>
          </div>
          <div>
            <dt>Aguardando envio</dt>
            <dd>{loaded ? plural(counts.pending, 'alteração', 'alterações') : '…'}</dd>
          </div>
          <div>
            <dt>Último envio</dt>
            <dd>
              {lastFlushAt
                ? `${formatWhen(new Date(lastFlushAt))}${
                    lastResult?.sent ? ` · ${plural(lastResult.sent, 'enviada', 'enviadas')}` : ''
                  }`
                : 'nenhum nesta sessão'}
            </dd>
          </div>
        </dl>
        <Button
          icon={<RefreshCw size={16} />}
          disabled={!online}
          loading={refreshing || flushing}
          onClick={syncNow}
        >
          Sincronizar agora
        </Button>
        {!online ? (
          <p className={styles.muted}>
            Você pode continuar lançando gastos, editando, excluindo, confirmando categorias e
            marcando contas como pagas. Tudo fica guardado neste aparelho e é enviado sozinho quando
            a conexão voltar.
          </p>
        ) : null}
      </Card>

      {lastResult?.notices.length ? (
        <Banner tone="info">{lastResult.notices.join(' ')}</Banner>
      ) : null}

      {failed.length > 0 ? (
        <section aria-labelledby="sync-failed">
          <h2 id="sync-failed" className={styles.sectionTitle}>
            <TriangleAlert size={16} aria-hidden="true" /> Não aceitas ({failed.length})
          </h2>
          <p className={styles.muted}>
            O servidor recusou estas alterações. Tente de novo ou descarte; os dados no servidor não
            foram mudados por elas.
          </p>
          <ul className={styles.list}>
            {failed.map((e) => (
              <EntryItem key={e.id} entry={e} />
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="sync-pending">
        <h2 id="sync-pending" className={styles.sectionTitle}>
          <CloudOff size={16} aria-hidden="true" /> Aguardando envio ({pending.length})
        </h2>
        {pending.length === 0 ? (
          <p className={styles.muted}>Nada pendente. Tudo o que você fez já está no servidor.</p>
        ) : (
          <>
            <p className={styles.muted}>
              Estes itens ainda não entram nos totais do painel; entram assim que forem enviados.
            </p>
            <ul className={styles.list}>
              {pending.map((e) => (
                <EntryItem key={e.id} entry={e} />
              ))}
            </ul>
          </>
        )}
      </section>

      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>
          <Smartphone size={18} aria-hidden="true" /> Captura de notificações (Android)
        </h2>
        {isCaptureAvailable() ? (
          <p className={styles.muted}>
            As notificações dos apps autorizados ficam cifradas neste aparelho até você revisar.{' '}
            <Link to="/capturas">Revisar capturas</Link> ·{' '}
            <Link to="/captura">Apps conectados</Link>
          </p>
        ) : (
          <>
            <Banner tone="warning">
              Integração pendente neste navegador. A leitura de notificações só existe no app
              Android do ContAI, ainda não disponível para instalação. Nenhuma captura é feita nem
              simulada aqui.
            </Banner>
            <p className={styles.muted}>
              Enquanto isso, lance manualmente ou importe o extrato em{' '}
              <Link to="/importar">Importar extrato</Link>. Apps previstos e aparelhos em{' '}
              <Link to="/captura">Captura de notificações</Link>.
            </p>
          </>
        )}
      </Card>

      <Card className={styles.section}>
        <h2 className={styles.cardTitle}>O que fica neste aparelho</h2>
        <ul className={styles.bullets}>
          <li>Uma cópia dos dados que você já abriu, para o app abrir sem conexão (até 7 dias).</li>
          <li>As alterações feitas sem conexão, até serem enviadas.</li>
          <li>Tudo isso é apagado ao sair da conta.</li>
        </ul>
        <p className={styles.muted}>
          Precisam de conexão: entrar na conta, importar extrato, planejamento e orçamento, regras
          de categorização, fechamento do mês e ajustes.
        </p>
      </Card>
    </div>
  );
}
