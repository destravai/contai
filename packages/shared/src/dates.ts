import { TZDate } from '@date-fns/tz';

export const APP_TIMEZONE = 'America/Sao_Paulo';

/** Data civil no fuso do app, formato `YYYY-MM-DD`. */
export type LocalDate = string;
/** Mês de competência, formato `YYYY-MM`. */
export type Month = string;

const LOCAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

function pad(n: number, size = 2): string {
  return String(n).padStart(size, '0');
}

function parseMonth(month: Month): { year: number; month: number } {
  const m = MONTH_RE.exec(month);
  if (!m) throw new RangeError(`Mês inválido: ${month}`);
  const year = Number(m[1]);
  const mm = Number(m[2]);
  if (mm < 1 || mm > 12) throw new RangeError(`Mês inválido: ${month}`);
  return { year, month: mm };
}

function parseLocalDate(date: LocalDate): { year: number; month: number; day: number } {
  const m = LOCAL_DATE_RE.exec(date);
  if (!m) throw new RangeError(`Data inválida: ${date}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function isValidLocalDate(date: string): boolean {
  const m = LOCAL_DATE_RE.exec(date);
  if (!m) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(`${m[1]}-${m[2]}`);
}

/** Data civil em São Paulo de um instante. */
export function localDateOf(instant: Date): LocalDate {
  const z = new TZDate(instant.getTime(), APP_TIMEZONE);
  return `${pad(z.getFullYear(), 4)}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}`;
}

/** Mês de competência de um instante, no fuso de São Paulo. */
export function monthOfInstant(instant: Date): Month {
  return monthOf(localDateOf(instant));
}

export function monthOf(date: LocalDate): Month {
  return date.slice(0, 7);
}

export function dayOfMonth(date: LocalDate): number {
  return parseLocalDate(date).day;
}

export function today(now: Date = new Date()): LocalDate {
  return localDateOf(now);
}

export function daysInMonth(month: Month): number {
  const { year, month: mm } = parseMonth(month);
  return new Date(Date.UTC(year, mm, 0)).getUTCDate();
}

export function addMonths(month: Month, delta: number): Month {
  const { year, month: mm } = parseMonth(month);
  const index = year * 12 + (mm - 1) + delta;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return `${pad(y, 4)}-${pad(m)}`;
}

export function compareLocalDate(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Instante de início (inclusivo) e fim (exclusivo) do mês em São Paulo. */
export function monthBounds(month: Month): { start: Date; endExclusive: Date } {
  const { year, month: mm } = parseMonth(month);
  const start = new TZDate(year, mm - 1, 1, 0, 0, 0, 0, APP_TIMEZONE);
  const end = new TZDate(year, mm, 1, 0, 0, 0, 0, APP_TIMEZONE);
  return { start: new Date(start.getTime()), endExclusive: new Date(end.getTime()) };
}

export interface TimeContext {
  /** Posição do mês em relação a hoje. */
  phase: 'past' | 'current' | 'future';
  daysInMonth: number;
  /** Dias já iniciados, incluindo hoje. */
  daysElapsed: number;
  /** Dias que ainda restam, incluindo hoje. */
  daysRemaining: number;
}

export function timeContext(month: Month, todayDate: LocalDate): TimeContext {
  const total = daysInMonth(month);
  const current = monthOf(todayDate);
  if (current > month)
    return { phase: 'past', daysInMonth: total, daysElapsed: total, daysRemaining: 0 };
  if (current < month)
    return { phase: 'future', daysInMonth: total, daysElapsed: 0, daysRemaining: total };
  const day = dayOfMonth(todayDate);
  return { phase: 'current', daysInMonth: total, daysElapsed: day, daysRemaining: total - day + 1 };
}

/** `DD/MM/AAAA`. Aceita data local ou instante (convertido para São Paulo). */
export function formatDateBR(value: LocalDate | Date): string {
  const local = value instanceof Date ? localDateOf(value) : value;
  const { year, month, day } = parseLocalDate(local);
  return `${pad(day)}/${pad(month)}/${pad(year, 4)}`;
}

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** `dezembro de 2026`. */
export function formatMonthBR(month: Month): string {
  const { year, month: mm } = parseMonth(month);
  return `${MONTH_NAMES[mm - 1]} de ${year}`;
}

/** Instante ISO do meio-dia de uma data local em São Paulo (para lançamentos sem horário). */
export function noonInstant(date: LocalDate): string {
  const { year, month, day } = parseLocalDate(date);
  return new Date(new TZDate(year, month - 1, day, 12, 0, 0, APP_TIMEZONE).getTime()).toISOString();
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** "hoje", "ontem" ou "quarta, 10/12". */
export function formatDayLabelBR(date: LocalDate, todayDate: LocalDate = today()): string {
  if (date === todayDate) return 'Hoje';
  const { year, month, day } = parseLocalDate(date);
  const t = parseLocalDate(todayDate);
  const diffDays = Math.round(
    (Date.UTC(t.year, t.month - 1, t.day) - Date.UTC(year, month - 1, day)) / 86_400_000,
  );
  if (diffDays === 1) return 'Ontem';
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]!;
  const label = `${weekday}, ${pad(day)}/${pad(month)}`;
  return (year === t.year ? label : `${label}/${year}`).replace(/^./, (c) => c.toUpperCase());
}
