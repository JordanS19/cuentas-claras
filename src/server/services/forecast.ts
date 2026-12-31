import { type ISODate, addDays, nextOccurrence } from "@/domain/dates";
import { lastBefore, nextAfter } from "@/domain/cards";
import type { Ctx } from "../context";
import { type Account, listAccounts } from "./accounts";
import { type CardStatus, cardStatuses } from "./cards";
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
  /** Entra o sale de los vales: no toca el dinero disponible. */
  voucher?: boolean;
  /** Fecha de un programado, para poder cambiar solo esa. `base` es el monto normal, sin signo. */
  occurrence?: { recurrenceId: string; base: number; changed: boolean };
  accountId?: string | null; toAccountId?: string | null;
  /** Pago que toca en la fecha límite de una tarjeta. Es proyección: no se registra solo. */
  card?: { id: string; cut: ISODate; closed: boolean };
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
export async function forecast(ctx: Ctx, limit: ISODate, given?: Account[]): Promise<Forecast> {
  const accounts = given ?? (await listAccounts(ctx));
  // Se mira más allá del límite para saber si un pago ya programado cubre el corte.
  const until = addDays(limit, 62);
  const liquid = accounts.filter((a) => ["debito", "efectivo", "ahorro"].includes(a.type));
  const start = liquid.reduce((s, a) => s + (a.valueMxn ?? 0), 0);
  const pesos = new Set(liquid.filter((a) => a.currency === "MXN").map((a) => a.id));
  const has = (id: string | null) => id !== null && pesos.has(id);
  // Gastos e ingresos sin cuenta también cuentan: si no, «Tendrás» no cuadraría con lo que se ve.
  const counts = (id: string | null) => id === null || pesos.has(id);
  const [future, recurrences, overrides] = await Promise.all([listMovements(ctx, { from: addDays(ctx.today, 1), to: until }, 5_000), listRecurrences(ctx), listOverrides(ctx).then(overrideMap)]);

  const vouchers = new Set(accounts.filter((a) => a.type === "vales").map((a) => a.id)), isVoucher = (id: string | null) => id !== null && vouchers.has(id);
  const items: ForecastItem[] = future.map((m) => {
    const title = m.description || m.merchant || m.category || (m.toAccount ?? m.goal ? `A ${m.toAccount ?? m.goal}` : "Traspaso");
    const common = { date: m.date, title, account: m.account ?? m.fromGoal, accountId: m.accountId, toAccountId: m.toAccountId, movement: m };
    if (m.type !== "traspaso") {
      const amount = m.type === "ingreso" ? m.amount : -m.amount;
      return { ...common, amount, effect: counts(m.accountId) ? amount : 0, voucher: isVoucher(m.accountId) };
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
      const item = { date: d, title, amount, effect: counts(r.accountId) ? amount : 0, account: r.account, accountId: r.accountId, toAccountId: r.toAccountId, voucher: isVoucher(r.accountId), occurrence: { recurrenceId: r.id, base: r.amount, changed: Boolean(change) } };
      if (change?.skipped) skipped.push({ ...item, amount: 0, effect: 0 }); else items.push(item);
    }
  }
  const cards = await cardStatuses(ctx, accounts.filter((a) => a.currency === "MXN" && a.cutDay && a.dueDay));
  items.push(...cards.flatMap((c) => cardPayments(accounts.find((a) => a.id === c.id)!, c, items, ctx.today, until)).map((p) => ({ ...p, effect: counts(p.accountId ?? null) ? p.amount : 0 })));
  const visible = (list: ForecastItem[]) => list.filter((i) => i.date <= limit);
  items.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
  const shown = visible(items);
  return { start, items: shown, skipped: visible(skipped), balanceOn: (date) => shown.reduce((s, i) => (i.date <= date ? s + i.effect : s), start) };
}

/**
 * Lo que toca pagar en cada fecha límite: la deuda al cierre del corte. Si en ese periodo ya hay un pago
 * programado se respeta ese plan y no se agrega otro, para no descontarlo dos veces.
 */
function cardPayments(a: Account, c: CardStatus, items: ForecastItem[], today: ISODate, until: ISODate): ForecastItem[] {
  const paid = items.filter((i) => i.toAccountId === a.id), out: ForecastItem[] = [];
  const planned = (from: ISODate, to: ISODate) => paid.some((i) => i.date > from && i.date <= to);
  const debtAt = (date: ISODate) => items.reduce((s, i) => (i.date > date ? s : i.toAccountId === a.id ? s - (i.movement?.received ?? Math.abs(i.amount)) : i.accountId === a.id ? s + (i.movement?.type === "traspaso" ? i.movement.amount : -i.amount) : s), -a.value)
    + out.reduce((s, i) => (i.date <= date ? s + i.amount : s), 0);
  const add = (due: ISODate, cut: ISODate, cents: number, closed: boolean) => {
    if (cents > 0 && due > today) out.push({ date: due, title: `Pago de ${a.name}`, amount: -cents, effect: 0, account: a.payFrom, accountId: a.payFromId, toAccountId: a.id, card: { id: a.id, cut, closed } });
  };
  let cut = c.nextCut!;
  if (c.pending && !c.pending.overdue && !planned(today, cut)) add(c.pending.due, lastBefore(a.cutDay!, today), c.pending.amount, true);
  for (let due = nextAfter(a.dueDay!, cut); due <= until; due = nextAfter(a.dueDay!, cut)) {
    const next = nextAfter(a.cutDay!, cut);
    if (!planned(cut, next)) add(due, cut, debtAt(cut), false);
    cut = next;
  }
  return out;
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
