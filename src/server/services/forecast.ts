import { type ISODate, addDays, nextOccurrence } from "@/domain/dates";
import type { Ctx } from "../context";
import { type Account, listAccounts } from "./accounts";
import { type Movement, listMovements } from "./movements";
import { listOverrides, listRecurrences, overrideKey, overrideMap, recurrenceName } from "./recurrences";

export interface ForecastItem {
  date: ISODate; title: string;
  /** Monto con signo, como lo ve la persona. */
  amount: number;
  /** Cambio en el dinero disponible. Es 0 si se carga a una tarjeta, hasta que se paga. */
  effect: number;
  /** Cuenta que se mueve; null si no tiene, y entonces se supone que sale del disponible. */
  account: string | null;
  /** Fecha de un programado, para poder cambiar solo esa. `base` es el monto normal, sin signo. */
  occurrence?: { recurrenceId: string; base: number; changed: boolean };
  /** Movimiento ya registrado con fecha futura. */
  movement?: Movement;
}
export interface Forecast {
  start: number; items: ForecastItem[];
  /** Fechas que la persona marcó como «esta vez no». */
  skipped: ForecastItem[];
  balanceOn(date: ISODate): number;
}

/** Dinero disponible hacia adelante: programados y movimientos con fecha futura. */
export async function forecast(ctx: Ctx, until: ISODate, accounts?: Account[]): Promise<Forecast> {
  const liquid = (accounts ?? (await listAccounts(ctx))).filter((a) => ["debito", "efectivo", "ahorro"].includes(a.type));
  const start = liquid.reduce((s, a) => s + (a.valueMxn ?? 0), 0);
  const pesos = new Set(liquid.filter((a) => a.currency === "MXN").map((a) => a.id));
  const has = (id: string | null) => id !== null && pesos.has(id);
  // Gastos e ingresos sin cuenta también cuentan: si no, «Tendrás» no cuadraría con lo que se ve.
  const counts = (id: string | null) => id === null || pesos.has(id);
  const [future, recurrences, overrides] = await Promise.all([listMovements(ctx, { from: addDays(ctx.today, 1), to: until }, 5_000), listRecurrences(ctx), listOverrides(ctx).then(overrideMap)]);

  const items: ForecastItem[] = future.map((m) => {
    const title = m.description || m.merchant || m.category || (m.toAccount ?? m.goal ? `A ${m.toAccount ?? m.goal}` : "Traspaso");
    const common = { date: m.date, title, account: m.account ?? m.fromGoal, movement: m };
    if (m.type !== "traspaso") {
      const amount = m.type === "ingreso" ? m.amount : -m.amount;
      return { ...common, amount, effect: counts(m.accountId) ? amount : 0 };
    }
    const out = has(m.accountId) ? m.amount : 0, into = has(m.toAccountId) ? (m.received ?? m.amount) : 0;
    return { ...common, account: common.account ?? "", amount: into && !out ? into : -m.amount, effect: into - out };
  });
  const skipped: ForecastItem[] = [];
  for (const r of recurrences) {
    if (!r.active) continue;
    for (let d = r.nextDate, after: ISODate; d <= until && (!r.endDate || d <= r.endDate); d = after) {
      after = nextOccurrence(d, r.frequency, r.anchorDay);
      if (d <= ctx.today) continue;
      const change = overrides.get(overrideKey(r.id, d)), cents = change?.amount ?? r.amount, amount = r.type === "ingreso" ? cents : -cents;
      const title = `${recurrenceName(r)}${r.endDate && after > r.endDate ? " (última vez)" : ""}`;
      const item = { date: d, title, amount, effect: counts(r.accountId) ? amount : 0, account: r.account, occurrence: { recurrenceId: r.id, base: r.amount, changed: Boolean(change) } };
      if (change?.skipped) skipped.push({ ...item, amount: 0, effect: 0 }); else items.push(item);
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
  return { start, items, skipped, balanceOn: (date) => items.reduce((s, i) => (i.date <= date ? s + i.effect : s), start) };
}

/** Primer día en que el disponible llega a su mínimo, si baja respecto a hoy. */
export function lowestPoint(f: Forecast): { date: ISODate; balance: number } | null {
  let low: { date: ISODate; balance: number } | null = null;
  for (const date of new Set(f.items.map((i) => i.date))) {
    const balance = f.balanceOn(date);
    if (balance < (low?.balance ?? f.start)) low = { date, balance };
  }
  return low;
}
