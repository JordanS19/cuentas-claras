import { type ISODate, addDays } from "@/domain/dates";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";
import { captureBalance, createAccount, getAccount, listAccounts } from "./accounts";

/** Ingresos y gastos anotados sin cuenta: existen en los resúmenes, pero no mueven ningún saldo. */
export interface Unassigned { id: string; type: "ingreso" | "gasto"; amount: number; date: ISODate; title: string }

/** Lo importado de un archivo no se incluye: suele ser historial que los saldos de hoy ya traen. */
export const listUnassigned = ({ db, userId, today }: Ctx) =>
  db.query<Unassigned>(
    `select m.id, m.type, m.amount_cents as amount, m.date, coalesce(nullif(m.description,''), nullif(m.merchant,''), c.name) as title
       from movements m left join categories c on c.id=m.category_id
      where m.user_id=$1 and m.deleted_at is null and m.account_id is null and m.type in ('ingreso','gasto') and m.origin <> 'importacion' and m.date <= $2
      order by m.date desc, m.created_at desc limit 200`, [userId, today]);

/** La cuenta de efectivo de la persona; si no tiene, la crea en ceros, abierta justo antes de `date`. */
export async function cashAccount(ctx: Ctx, date: ISODate = ctx.today): Promise<string> {
  const found = (await listAccounts(ctx)).find((a) => a.type === "efectivo" && a.currency === "MXN");
  if (found) return found.id;
  const id = await createAccount(ctx, { name: "Efectivo", institution: "", type: "efectivo", currency: "MXN", balance: 0 });
  if (date <= ctx.today) await ctx.db.query("update account_snapshots set as_of=$3 where user_id=$1 and account_id=$2", [ctx.userId, id, addDays(date, -1)]);
  return id;
}

/**
 * Les pone cuenta. Con `add`, el saldo cambia por el neto de lo elegido aunque sean anteriores al último saldo
 * capturado; sin él, el saldo queda igual porque ya los incluía.
 */
export async function assignMovements(ctx: Ctx, ids: string[], target: string, add: boolean): Promise<{ count: number; account: string }> {
  return inTx(ctx, async (c) => {
    const wanted = new Set(ids), rows = (await listUnassigned(c)).filter((m) => wanted.has(m.id));
    if (!rows.length) throw new UserError("Elige al menos un movimiento.");
    const id = target === "efectivo" ? await cashAccount(c) : target, account = await getAccount(c, id);
    if (account.archived || account.currency !== "MXN" || !["debito", "efectivo", "ahorro"].includes(account.type)) throw new UserError("Elige una cuenta en pesos de débito, efectivo o ahorro.");
    const net = rows.reduce((s, m) => s + (m.type === "ingreso" ? m.amount : -m.amount), 0), goal = account.cash + (add ? net : 0);
    if (account.type === "efectivo" && add && goal < 0) throw new UserError("Tu efectivo quedaría en negativo: elegiste más gastos que ingresos. Quita alguno o usa otra cuenta.");
    await c.db.query("update movements set account_id=$2 where user_id=$1 and id::text in (select jsonb_array_elements_text($3::jsonb))", [c.userId, id, JSON.stringify(rows.map((m) => m.id))]);
    if ((await getAccount(c, id)).cash !== goal) await captureBalance(c, id, goal);
    return { count: rows.length, account: account.name };
  });
}
