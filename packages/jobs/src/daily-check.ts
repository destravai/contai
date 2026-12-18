import {
  alertText,
  discreetText,
  evaluateAlerts,
  rankAlerts,
  type Alert,
  type AlertSeverity,
} from '@contai/finance-engine';
import { addMonths, monthOf, today, type Month } from '@contai/shared';
import {
  alertInputFor,
  alertRow,
  closingFor,
  closingRow,
  hasMonthData,
  labelsFrom,
  LOOKBACK_MONTHS,
  rowsOfMonth,
  type HouseholdData,
} from './assemble';
import type { PushResult, PushSubscriptionKeys } from './webpush';

// ---------------------------------------------------------------------------
// Verificação diária (08:00 em Brasília): para cada domicílio, materializa o mês,
// avalia os alertas pelo motor, grava os novos, avisa por push quem pediu e fecha o
// mês anterior se ainda não foi fechado. Todo acesso a dados é injetado.
// ---------------------------------------------------------------------------

export interface StoredAlert {
  id: string;
  kind: Alert['kind'];
  severity: AlertSeverity;
  payload: Alert['payload'];
  impact_cents: number;
}

export interface SubscriptionRow extends PushSubscriptionKeys {
  id: string;
  show_details: boolean;
  failure_count: number;
}

export interface DailyCheckStore {
  listHouseholds(): Promise<string[]>;
  ensureMonth(householdId: string, month: Month): Promise<void>;
  /** Dados de `from` a `to` (inclusive) e o estado atual da revisão e da configuração. */
  loadHousehold(householdId: string, from: Month, to: Month): Promise<HouseholdData>;
  /** Grava ignorando os já existentes (household, dedupe_key); devolve só os novos. */
  insertAlerts(rows: ReturnType<typeof alertRow>[]): Promise<StoredAlert[]>;
  closingExists(householdId: string, month: Month): Promise<boolean>;
  insertClosing(row: ReturnType<typeof closingRow>): Promise<void>;
  listSubscriptions(householdId: string): Promise<SubscriptionRow[]>;
  markNotified(alertIds: string[]): Promise<void>;
  recordDelivery(sub: SubscriptionRow, result: PushResult): Promise<void>;
}

export type PushSender = (sub: SubscriptionRow, payload: PushMessage) => Promise<PushResult>;

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface HouseholdReport {
  householdId: string;
  newAlerts: number;
  pushed: number;
  closed: Month | null;
  error?: string;
}

export interface DailyCheckReport {
  ranAt: string;
  households: HouseholdReport[];
}

/** Só avisos e críticos interrompem a pessoa; informativos ficam no app. */
export const PUSH_SEVERITIES: readonly AlertSeverity[] = ['warning', 'critical'];
/** Uma inscrição que falha tantas vezes seguidas é descartada. */
export const MAX_PUSH_FAILURES = 5;

export function pushMessage(
  alerts: StoredAlert[],
  showDetails: boolean,
  labels: Parameters<typeof alertText>[1],
): PushMessage {
  const base = { url: '/alertas', tag: 'contai-alertas' };
  if (!showDetails || alerts.length === 0) return { ...discreetText(alerts.length), ...base };
  const top = rankAlerts(alerts.map((a) => ({ ...a, impactCents: a.impact_cents })))[0]!;
  const text = alertText(top, labels);
  return alerts.length === 1
    ? { ...text, ...base }
    : { title: text.title, body: `${text.body} (+${alerts.length - 1} alertas)`, ...base };
}

export async function checkHousehold(
  store: DailyCheckStore,
  householdId: string,
  now: Date,
  push: PushSender | null,
): Promise<HouseholdReport> {
  const todayDate = today(now);
  const current = monthOf(todayDate);
  const previous = addMonths(current, -1);
  const report: HouseholdReport = { householdId, newAlerts: 0, pushed: 0, closed: null };

  await store.ensureMonth(householdId, current);
  const data = await store.loadHousehold(
    householdId,
    addMonths(current, -LOOKBACK_MONTHS),
    current,
  );

  // Alertas do mês corrente
  const alerts = evaluateAlerts(alertInputFor(data, current, todayDate, now));
  const fresh = alerts.length
    ? await store.insertAlerts(alerts.map((a) => alertRow(householdId, a)))
    : [];
  report.newAlerts = fresh.length;

  const toPush = fresh.filter((a) => PUSH_SEVERITIES.includes(a.severity));
  if (push && toPush.length) {
    const subs = await store.listSubscriptions(householdId);
    const labels = labelsFrom(
      data.categories,
      data.incomes,
      data.fixed,
      data.rows.planned,
      data.rows.transactions,
    );
    let delivered = false;
    for (const sub of subs) {
      const result = await push(sub, pushMessage(toPush, sub.show_details, labels));
      await store.recordDelivery(sub, result);
      if (result === 'ok') {
        delivered = true;
        report.pushed++;
      }
    }
    if (delivered) await store.markNotified(toPush.map((a) => a.id));
  }

  // Fechamento do mês anterior (uma vez; refazer é pela tela)
  if (
    hasMonthData(rowsOfMonth(data.rows, previous)) &&
    !(await store.closingExists(householdId, previous))
  ) {
    await store.insertClosing(
      closingRow(householdId, closingFor(data, previous, todayDate), 'job'),
    );
    report.closed = previous;
  }
  return report;
}

export async function runDailyCheck(opts: {
  store: DailyCheckStore;
  now?: Date;
  push: PushSender | null;
}): Promise<DailyCheckReport> {
  const now = opts.now ?? new Date();
  const households = await opts.store.listHouseholds();
  const out: HouseholdReport[] = [];
  for (const h of households) {
    try {
      out.push(await checkHousehold(opts.store, h, now, opts.push));
    } catch (e) {
      // Um domicílio com problema não impede os outros.
      out.push({
        householdId: h,
        newAlerts: 0,
        pushed: 0,
        closed: null,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return { ranAt: now.toISOString(), households: out };
}
