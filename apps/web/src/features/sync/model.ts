import { localDateOf } from '@contai/shared';
import type { OutboxEntry } from '../../sync/outbox';

const timeFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
});

/** "hoje às 14:32", "ontem às 09:10" ou "15/12 às 18:00". */
export function formatWhen(instant: Date, now: Date = new Date()): string {
  const day = localDateOf(instant);
  const today = localDateOf(now);
  const yesterday = localDateOf(new Date(now.getTime() - 86_400_000));
  const time = timeFmt.format(instant);
  if (day === today) return `hoje às ${time}`;
  if (day === yesterday) return `ontem às ${time}`;
  const [y, m, d] = day.split('-') as [string, string, string];
  const sameYear = y === today.slice(0, 4);
  return `${d}/${m}${sameYear ? '' : `/${y}`} às ${time}`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export interface SyncCounts {
  pending: number;
  failed: number;
}

export function countEntries(entries: OutboxEntry[]): SyncCounts {
  return {
    pending: entries.filter((e) => e.status === 'pending').length,
    failed: entries.filter((e) => e.status === 'failed').length,
  };
}

export interface StatusLine {
  tone: 'offline' | 'sending' | 'failed';
  text: string;
}

/**
 * Faixa de estado no topo do app. `null` quando está tudo em dia (não ocupa espaço).
 * `dataAt`: quando os dados exibidos foram buscados no servidor pela última vez.
 */
export function statusLine(input: {
  online: boolean;
  counts: SyncCounts;
  flushing: boolean;
  dataAt: Date | null;
  now?: Date;
}): StatusLine | null {
  const { online, counts, flushing, dataAt, now = new Date() } = input;
  const pendingText = counts.pending
    ? plural(counts.pending, 'alteração aguardando envio', 'alterações aguardando envio')
    : null;
  if (!online) {
    const parts = [
      dataAt ? `Sem conexão · dados de ${formatWhen(dataAt, now)}` : 'Sem conexão',
      pendingText,
    ];
    return { tone: 'offline', text: parts.filter(Boolean).join(' · ') };
  }
  if (counts.failed) {
    return {
      tone: 'failed',
      text: plural(counts.failed, 'alteração não foi aceita', 'alterações não foram aceitas'),
    };
  }
  if (counts.pending) {
    return {
      tone: 'sending',
      text: flushing
        ? `Enviando ${plural(counts.pending, 'alteração', 'alterações')}…`
        : (pendingText as string),
    };
  }
  return null;
}
