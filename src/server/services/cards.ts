import { lastBefore, nextAfter, nextOn } from "@/domain/cards";
import type { ISODate } from "@/domain/dates";
import type { Ctx } from "../context";
import { type Account, listAccounts } from "./accounts";

export interface CardStatus {
  id: string; name: string; currency: Account["currency"]; owed: number;
  limit: number | null; available: number | null;
  /** Porcentaje usado del límite. */
  used: number | null;
  nextCut: ISODate | null;
  /** Próxima fecha límite de pago que importa hoy. */
  nextDue: ISODate | null;
  /** Lo que falta del último corte. Es estimado si la tarjeta se agregó después de ese corte. */
  pending: { due: ISODate; amount: number; overdue: boolean; estimated: boolean } | null;
  /** Hasta cuándo se podría pagar una compra hecha hoy. */
  buyDue: ISODate | null;
}

export async function cardStatuses(ctx: Ctx, accounts: Account[]): Promise<CardStatus[]> {
  const { today } = ctx;
  return Promise.all(accounts.filter((a) => a.type === "tarjeta" && !a.archived).map(async (a) => {
    const owed = Math.max(0, -a.value), limit = a.creditLimit;
    const base = { id: a.id, name: a.name, currency: a.currency, owed, limit, available: limit === null ? null : limit + a.value, used: limit === null ? null : (owed / limit) * 100 };
    if (!a.cutDay || !a.dueDay) return { ...base, nextCut: a.cutDay ? nextOn(a.cutDay, today) : null, nextDue: a.dueDay ? nextOn(a.dueDay, today) : null, pending: null, buyDue: null };
    const cut = lastBefore(a.cutDay, today), nextCut = nextOn(a.cutDay, today), due = nextAfter(a.dueDay, cut), after = nextAfter(a.dueDay, nextCut);
    const then = (await listAccounts({ ...ctx, today: cut }, true)).find((x) => x.id === a.id);
    let amount = 0;
    if (then) {
      const [paid] = await ctx.db.query<{ cents: number }>("select coalesce(sum(delta),0)::bigint as cents from account_flows where user_id=$1 and account_id=$2 and delta > 0 and date > $3 and date <= $4", [ctx.userId, a.id, cut, today]);
      // Nunca más de lo que se debe hoy: el saldo pudo corregirse después del corte.
      amount = Math.min(owed, Math.max(0, -then.value - paid!.cents));
    } else if (due >= today) {
      // Sin saldo de ese día: lo que se debe hoy menos las compras anotadas después del corte.
      const [spent] = await ctx.db.query<{ cents: number }>("select coalesce(-sum(delta),0)::bigint as cents from account_flows where user_id=$1 and account_id=$2 and delta < 0 and date > $3 and date <= $4", [ctx.userId, a.id, cut, today]);
      amount = Math.max(0, owed - spent!.cents);
    }
    const open = amount > 0;
    return { ...base, nextCut, nextDue: open && due >= today ? due : after, pending: open ? { due, amount, overdue: due < today, estimated: !then } : null, buyDue: after };
  }));
}
