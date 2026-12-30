import { type ISODate, addDays, nextOccurrence } from "@/domain/dates";
import type { Ctx } from "../context";
import { type Account, listAccounts } from "./accounts";
import { listMovements } from "./movements";
import { listRecurrences } from "./recurrences";

export interface ForecastItem {
  date: ISODate; title: string;
  /** Monto con signo, como lo ve la persona. */
  amount: number;
  /** Cambio en el dinero disponible; un gasto con tarjeta es 0 hasta que se paga. */
  effect: number;
  scheduled: boolean;
}
export interface Forecast { start: number; items: ForecastItem[]; balanceOn(date: ISODate): number }

/** Dinero disponible hacia adelante: programados y movimientos con fecha futura. */
export async function forecast(ctx: Ctx, until: ISODate, accounts?: Account[]): Promise<Forecast> {
  const liquid = (accounts ?? (await listAccounts(ctx))).filter((a) => ["debito", "efectivo", "ahorro"].includes(a.type));
  const start = liquid.reduce((s, a) => s + (a.valueMxn ?? 0), 0);
  const pesos = new Set(liquid.filter((a) => a.currency === "MXN").map((a) => a.id));
  const has = (id: string | null) => id !== null && pesos.has(id);
  const [future, recurrences] = await Promise.all([listMovements(ctx, { from: addDays(ctx.today, 1), to: until }, 5_000), listRecurrences(ctx)]);

  const items: ForecastItem[] = future.map((m) => {
    const out = has(m.accountId) ? m.amount : 0;
    const into = has(m.toAccountId) ? (m.received ?? m.amount) : 0;
    const title = m.description || m.merchant || m.category || (m.toAccount ?? m.goal ? `A ${m.toAccount ?? m.goal}` : "Traspaso");
    if (m.type === "ingreso") return { date: m.date, title, amount: m.amount, effect: out, scheduled: false };
    return { date: m.date, title, amount: m.type === "gasto" ? -m.amount : into && !out ? into : -m.amount, effect: into - out, scheduled: false };
  });
  for (const r of recurrences) {
    if (!r.active) continue;
    for (let d = r.nextDate, after: ISODate; d <= until && (!r.endDate || d <= r.endDate); d = after) {
      after = nextOccurrence(d, r.frequency, r.anchorDay);
      if (d <= ctx.today) continue;
      const amount = r.type === "ingreso" ? r.amount : -r.amount;
      items.push({ date: d, title: `${r.description || r.category}${r.endDate && after > r.endDate ? " (última vez)" : ""}`, amount, effect: has(r.accountId) ? amount : 0, scheduled: true });
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
  return { start, items, balanceOn: (date) => items.reduce((s, i) => (i.date <= date ? s + i.effect : s), start) };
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
