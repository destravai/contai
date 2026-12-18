import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { AlertOctagon, AlertTriangle, BellOff, Info, Settings2 } from 'lucide-react';
import { alertText, topInsights, type Alert, type AlertLabels } from '@contai/finance-engine';
import { formatDateBR, localDateOf } from '@contai/shared';
import { Banner, Card, EmptyState } from '../../design-system';
import { useAlertsState, useMarkAlerts, type ActiveAlert, type StoredAlertRow } from './api';
import { alertLink, SEVERITY_LABEL } from './model';
import styles from './Alerts.module.css';

const SEVERITY_ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info } as const;

export function SeverityIcon({ severity }: { severity: Alert['severity'] }) {
  const Icon = SEVERITY_ICON[severity];
  return (
    <span className={styles.icon}>
      <Icon size={18} aria-hidden="true" />
    </span>
  );
}

function ActiveItem({
  alert,
  labels,
  onDismiss,
}: {
  alert: ActiveAlert;
  labels: AlertLabels;
  onDismiss: (() => void) | undefined;
}) {
  const text = alertText(alert, labels);
  const link = alertLink(alert);
  const unread = alert.stored && !alert.stored.read_at;
  return (
    <li className={`${styles.alert} ${styles[alert.severity]}`}>
      <SeverityIcon severity={alert.severity} />
      <div className={styles.body}>
        <h3 className={styles.title}>{text.title}</h3>
        <p className={styles.text}>{text.body}</p>
        <div className={styles.meta}>
          <span className={styles.badge}>{SEVERITY_LABEL[alert.severity]}</span>
          {unread ? <span className={styles.unreadDot} role="img" aria-label="Novo" /> : null}
          <Link className={styles.link} to={link.to}>
            {link.label}
          </Link>
          {onDismiss ? (
            <button type="button" className={styles.textButton} onClick={onDismiss}>
              Dispensar
            </button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function HistoryItem({ row, labels }: { row: StoredAlertRow; labels: AlertLabels }) {
  const text = alertText(row, labels);
  return (
    <li className={`${styles.alert} ${styles[row.severity]}`}>
      <SeverityIcon severity={row.severity} />
      <div className={styles.body}>
        <h3 className={styles.title}>{text.title}</h3>
        <div className={styles.meta}>
          <span className={styles.badge}>{row.dismissed_at ? 'Dispensado' : 'Resolvido'}</span>
          <span className={styles.text}>
            Emitido em {formatDateBR(localDateOf(new Date(row.created_at)))}
          </span>
        </div>
      </div>
    </li>
  );
}

export function AlertsPage() {
  const { active, history, labels, isLoading, error } = useAlertsState();
  const mark = useMarkAlerts();
  const markRef = useRef(mark);
  markRef.current = mark;

  // Abrir a tela marca os ativos como lidos (o selo do sino some).
  const unreadIds = (active ?? []).flatMap((a) =>
    a.stored && !a.stored.read_at ? [a.stored.id] : [],
  );
  const unreadKey = unreadIds.join(',');
  useEffect(() => {
    if (unreadKey) markRef.current.mutate({ ids: unreadKey.split(','), field: 'read_at' });
  }, [unreadKey]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Alertas</h1>
        <Link className={styles.link} to="/configuracoes#alertas">
          <Settings2 size={16} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> Configurar
        </Link>
      </header>

      {error ? (
        <Banner tone="negative">Não foi possível carregar os alertas. Tente novamente.</Banner>
      ) : null}

      {isLoading || !active || !labels ? (
        <p className={styles.text}>Carregando…</p>
      ) : (
        <>
          <section aria-labelledby="ativos">
            <h2 id="ativos" className={styles.sectionTitle}>
              Agora ({active.length})
            </h2>
            {active.length === 0 ? (
              <Card>
                <EmptyState icon={<BellOff size={28} />} title="Nenhum alerta no momento">
                  Os alertas aparecem quando um orçamento chega perto do limite, uma conta está para
                  vencer ou algo foge do padrão do seu mês.
                </EmptyState>
              </Card>
            ) : (
              <ul className={styles.list}>
                {active.map((a) => (
                  <ActiveItem
                    key={a.dedupeKey}
                    alert={a}
                    labels={labels}
                    onDismiss={
                      a.stored
                        ? () => mark.mutate({ ids: [a.stored!.id], field: 'dismissed_at' })
                        : undefined
                    }
                  />
                ))}
              </ul>
            )}
          </section>

          {history && history.length > 0 ? (
            <section aria-labelledby="historico" className={styles.history}>
              <h2 id="historico" className={styles.sectionTitle}>
                Histórico
              </h2>
              <ul className={styles.list}>
                {history.slice(0, 30).map((row) => (
                  <HistoryItem key={row.id} row={row} labels={labels} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Até 3 alertas mais relevantes, para o Início e o Painel. */
export function InsightsCard() {
  const { active, labels } = useAlertsState();
  if (!active || !labels || active.length === 0) return null;
  const top = topInsights(active);
  return (
    <Card className={styles.insights}>
      <div className={styles.insightsHeader}>
        <h2>O que merece atenção</h2>
        <Link className={styles.link} to="/alertas">
          {active.length > top.length ? `Ver todos (${active.length})` : 'Ver alertas'}
        </Link>
      </div>
      {top.map((a) => {
        const text = alertText(a, labels);
        return (
          <Link
            key={a.dedupeKey}
            to={alertLink(a).to}
            className={`${styles.insight} ${styles[a.severity]}`}
          >
            <SeverityIcon severity={a.severity} />
            <span className={styles.body}>
              <span className={styles.title}>{text.title}</span>
              <span className={styles.text}>{text.body}</span>
            </span>
          </Link>
        );
      })}
    </Card>
  );
}
