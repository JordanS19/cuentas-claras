/** Fechas de calendario como "AAAA-MM-DD", sin horas ni zonas. */
export type ISODate = string;
export type Frequency = "semanal" | "quincenal" | "mensual" | "anual";

const pad = (n: number) => String(n).padStart(2, "0");

export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function todayIn(timeZone: string, now = new Date()): ISODate {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function parts(date: ISODate): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y!, m!, d!];
}

export function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(date: ISODate, days: number): ISODate {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Suma meses; si el día no existe usa el último del mes. `anchor` conserva el día original. */
export function addMonths(date: ISODate, months: number, anchor?: number): ISODate {
  const [y, m, d] = parts(date);
  const index = y * 12 + (m - 1) + months;
  const ny = Math.floor(index / 12);
  const nm = (index % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(anchor ?? d, lastDayOfMonth(ny, nm)))}`;
}

export function monthStart(date: ISODate): ISODate {
  return `${date.slice(0, 7)}-01`;
}

export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Meses completos entre dos fechas (0 si `to` no es posterior). */
export function fullMonthsBetween(from: ISODate, to: ISODate): number {
  if (to <= from) return 0;
  const [y1, m1] = parts(from);
  const [y2, m2] = parts(to);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (addMonths(from, months) > to) months -= 1;
  return Math.max(0, months);
}

export function nextOccurrence(date: ISODate, frequency: Frequency, anchorDay: number): ISODate {
  if (frequency === "semanal") return addDays(date, 7);
  if (frequency === "mensual") return addMonths(date, 1, anchorDay);
  if (frequency === "anual") return addMonths(date, 12, anchorDay);
  // Quincenal: días 15 y último de cada mes.
  const [y, m, d] = parts(date);
  if (d < 15) return `${y}-${pad(m)}-15`;
  const last = lastDayOfMonth(y, m);
  if (d < last) return `${y}-${pad(m)}-${pad(last)}`;
  return `${addMonths(`${y}-${pad(m)}-01`, 1).slice(0, 7)}-15`;
}

/** Fechas que faltan desde `next` hasta `end`, ambas incluidas. */
export function occurrencesLeft(next: ISODate, end: ISODate, frequency: Frequency, anchorDay: number): number {
  let count = 0;
  for (let d = next; d <= end; d = nextOccurrence(d, frequency, anchorDay)) count++;
  return count;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export function formatDate(date: ISODate, style: "short" | "long" = "short"): string {
  const [y, m, d] = parts(date);
  const name = MONTHS[m - 1]!;
  return style === "long" ? `${d} de ${name} de ${y}` : `${d} ${name.slice(0, 3)} ${y}`;
}

export function formatMonth(date: ISODate): string {
  const [y, m] = parts(date);
  const name = MONTHS[m - 1]!;
  return `${name[0]!.toUpperCase()}${name.slice(1)} de ${y}`;
}

export function formatShortMonth(date: ISODate): string {
  const [y, m] = parts(date);
  return `${MONTHS[m - 1]!.slice(0, 3)} ${y}`;
}
