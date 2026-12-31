import { type Frequency, type ISODate, addMonths, isISODate, nextOccurrence, parts } from "@/domain/dates";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";
import { getAccount, isDebt, payingAccount, voucherProblem } from "./accounts";
import { createMovement } from "./movements";

export interface Recurrence {
  id: string; type: "gasto" | "ingreso" | "traspaso"; amount: number; categoryId: string | null; category: string | null; accountId: string | null; account: string | null;
  /** Deuda que se paga; solo en traspasos. */
  toAccountId: string | null; toAccount: string | null;
  description: string; merchant: string; paymentMethod: string; frequency: Frequency; anchorDay: number; nextDate: ISODate; active: boolean;
  /** Último día en que puede registrarse, incluido; null si no termina. */
  endDate: ISODate | null;
}
export const recurrenceName = (r: Pick<Recurrence, "description" | "category" | "toAccount">) => r.description || (r.toAccount ? `Pago de ${r.toAccount}` : (r.category ?? ""));

export interface Override { recurrenceId: string; date: ISODate; amount: number | null; skipped: boolean }
export const listOverrides = ({ db, userId }: Ctx) =>
  db.query<Override>('select recurrence_id as "recurrenceId", date, amount_cents as amount, skipped from recurrence_overrides where user_id=$1', [userId]);
export const overrideKey = (recurrenceId: string, date: ISODate) => `${recurrenceId} ${date}`;
export const overrideMap = (list: Override[]) => new Map(list.map((o) => [overrideKey(o.recurrenceId, o.date), o]));

/** Veces al mes, en promedio. */
export const PER_MONTH = { semanal: 52 / 12, quincenal: 2, mensual: 1, anual: 1 / 12 };
/** Ya no quedan fechas por registrar. */
export const hasEnded = (r: Pick<Recurrence, "nextDate" | "endDate">) => r.endDate !== null && r.nextDate > r.endDate;
export interface RecurrenceInput {
  type: "gasto" | "ingreso" | "traspaso"; amount: number; categoryId: string | null; accountId: string | null; toAccountId?: string | null; description: string; merchant?: string; paymentMethod?: string;
  frequency: Frequency; nextDate: ISODate; endDate?: ISODate | null;
}

export function listRecurrences({ db, userId }: Ctx, id?: string) {
  return db.query<Recurrence>(
    `select r.id, r.type, r.amount_cents as amount, r.category_id as "categoryId", c.name as category, r.account_id as "accountId", a.name as account, r.to_account_id as "toAccountId", b.name as "toAccount",
       r.description, r.merchant, r.payment_method as "paymentMethod", r.frequency, r.anchor_day as "anchorDay", r.next_date as "nextDate", r.end_date as "endDate", r.active
       from recurrences r left join categories c on c.id=r.category_id left join accounts a on a.id=r.account_id left join accounts b on b.id=r.to_account_id
      where r.user_id=$1 and ($2::uuid is null or r.id=$2) order by (r.end_date is not null and r.next_date > r.end_date), r.active desc, r.next_date`, [userId, id ?? null]);
}

async function check(ctx: Ctx, i: RecurrenceInput) {
  if (!isISODate(i.nextDate)) throw new UserError("Elige una fecha válida.");
  if (i.endDate) {
    if (!isISODate(i.endDate)) throw new UserError("Elige una fecha final válida.");
    if (i.endDate < i.nextDate) throw new UserError("La fecha final debe ser igual o posterior a la próxima fecha.");
    if (i.endDate > addMonths(i.nextDate, 600)) throw new UserError("La fecha final no puede pasar de 50 años. Si no termina, déjala vacía.");
  }
  if (i.type === "traspaso") {
    if (!i.toAccountId) throw new UserError("Elige qué deuda pagas.");
    if (!i.accountId) throw new UserError("Elige de qué cuenta sale el dinero.");
    if (i.accountId === i.toAccountId) throw new UserError("Una deuda no se puede pagar con ella misma.");
    const debt = await getAccount(ctx, i.toAccountId);
    if (!isDebt(debt.type) || debt.archived || debt.currency !== "MXN") throw new UserError("Elige una tarjeta o un préstamo en pesos.");
    await payingAccount(ctx, i.accountId);
    return;
  }
  const [c] = await ctx.db.query("select 1 from categories where id=$1 and user_id=$2 and type=$3 and archived_at is null", [i.categoryId, ctx.userId, i.type]);
  if (!c) throw new UserError("Elige una categoría que corresponda al tipo de movimiento.");
  if (i.accountId) {
    const a = await getAccount(ctx, i.accountId);
    if (a.currency !== "MXN" || a.type === "inversion") throw new UserError("Elige una cuenta en pesos que no sea de inversión.");
    const problem = i.type === "gasto" ? await voucherProblem(ctx, a, i.categoryId!) : null;
    if (problem) throw new UserError(problem);
  }
}
const values = (i: RecurrenceInput) => [i.type, i.amount, i.type === "traspaso" ? null : i.categoryId, i.accountId, i.description.trim().slice(0, 200), (i.merchant ?? "").trim().slice(0, 100), (i.paymentMethod ?? "").slice(0, 40), i.frequency, parts(i.nextDate)[2], i.nextDate, i.endDate || null, i.type === "traspaso" ? i.toAccountId : null];

export async function createRecurrence(ctx: Ctx, i: RecurrenceInput) {
  if (i.nextDate < ctx.today) throw new UserError("La primera fecha debe ser hoy o posterior.");
  await inTx(ctx, async (c) => {
    await check(c, i);
    await c.db.query(`insert into recurrences (user_id, type, amount_cents, category_id, account_id, description, merchant, payment_method, frequency, anchor_day, next_date, end_date, to_account_id)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [c.userId, ...values(i)]);
    await runDue(c);
  });
}
export async function updateRecurrence(ctx: Ctx, id: string, i: RecurrenceInput) {
  if (i.nextDate < ctx.today) throw new UserError("La próxima fecha debe ser hoy o posterior.");
  await inTx(ctx, async (c) => {
    const [old] = await listRecurrences(c, id);
    if (!old) throw new UserError("No encontramos ese movimiento programado.");
    await check(c, i);
    await c.db.query(`update recurrences set type=$3, amount_cents=$4, category_id=$5, account_id=$6, description=$7, merchant=$8, payment_method=$9,
      frequency=$10, anchor_day=$11, next_date=$12, end_date=$13, to_account_id=$14 where id=$1 and user_id=$2`, [id, c.userId, ...values(i)]);
    // Sin cambio de fecha se respeta el día original (p. ej. 31 en meses cortos).
    if (old.nextDate === i.nextDate) await c.db.query("update recurrences set anchor_day=$3 where id=$1 and user_id=$2", [id, c.userId, old.anchorDay]);
    // Con otro calendario, los cambios de una sola fecha ya no corresponden a ninguna.
    if (old.nextDate !== i.nextDate || old.frequency !== i.frequency) await c.db.query("delete from recurrence_overrides where recurrence_id=$1 and user_id=$2", [id, c.userId]);
    await runDue(c);
  });
}
/** Cambia una sola fecha futura; las demás siguen igual. `null` la regresa a lo programado. */
export async function setOccurrence(ctx: Ctx, id: string, date: ISODate, change: { amount: number } | { skipped: true } | null) {
  await inTx(ctx, async (c) => {
    const [r] = await listRecurrences(c, id);
    if (!r || !isISODate(date)) throw new UserError("No encontramos ese movimiento programado.");
    let d = r.nextDate;
    while (d < date && d <= addMonths(c.today, 60)) d = nextOccurrence(d, r.frequency, r.anchorDay);
    if (d !== date || (r.endDate && date > r.endDate)) throw new UserError("Esa fecha ya se registró o ya no está programada. Actualiza la página.");
    await c.db.query("delete from recurrence_overrides where recurrence_id=$1 and user_id=$2 and date=$3", [id, c.userId, date]);
    if (!change || ("amount" in change && change.amount === r.amount)) return;
    await c.db.query("insert into recurrence_overrides (user_id, recurrence_id, date, amount_cents, skipped) values ($1,$2,$3,$4,$5)",
      [c.userId, id, date, "amount" in change ? change.amount : null, "skipped" in change]);
  });
}
/** Pone cuenta a los programados que no tienen, para que al registrarse muevan un saldo. */
export async function assignAccount(ctx: Ctx, accountId: string): Promise<number> {
  const a = await getAccount(ctx, accountId);
  if (a.archived || a.currency !== "MXN" || a.type === "inversion" || a.type === "vales") throw new UserError("Elige una cuenta en pesos que no sea de inversión ni de vales.");
  return (await ctx.db.query("update recurrences set account_id=$2 where user_id=$1 and account_id is null returning id", [ctx.userId, accountId])).length;
}
export async function setRecurrenceActive(ctx: Ctx, id: string, active: boolean) {
  await inTx(ctx, async (c) => {
    const [r] = await listRecurrences(c, id);
    if (!r) throw new UserError("No encontramos ese movimiento programado.");
    if (active && hasEnded(r)) throw new UserError("Este programado ya terminó. Edítalo y cambia su fecha final para seguir.");
    if (active) await check(c, { ...r, endDate: null });
    // Al reanudar no se registran las fechas que pasaron en pausa.
    let next = r.nextDate;
    if (active) while (next < c.today) next = nextOccurrence(next, r.frequency, r.anchorDay);
    await c.db.query("update recurrences set active=$3, next_date=$4 where id=$1 and user_id=$2", [id, c.userId, active, next]);
    if (active) await runDue(c);
  });
}
export async function deleteRecurrence({ db, userId }: Ctx, id: string) {
  await db.query("delete from recurrences where id=$1 and user_id=$2", [id, userId]);
}

/** Registra todo lo vencido hasta hoy. Es idempotente: cada fecha se crea una sola vez. */
export async function processDue(ctx: Ctx): Promise<number> {
  const [due] = await ctx.db.query("select 1 from recurrences where user_id=$1 and active and next_date <= $2 and (end_date is null or next_date <= end_date) limit 1", [ctx.userId, ctx.today]);
  return due ? inTx(ctx, runDue) : 0;
}
async function runDue(ctx: Ctx): Promise<number> {
  let created = 0;
  const overrides = overrideMap(await listOverrides(ctx));
  for (const r of await listRecurrences(ctx)) {
    if (!r.active) continue;
    let next = r.nextDate;
    while (next <= ctx.today && (!r.endDate || next <= r.endDate)) {
      const change = overrides.get(overrideKey(r.id, next));
      const id = change?.skipped ? null : await createMovement(ctx, { type: r.type, amount: change?.amount ?? r.amount, date: next, categoryId: r.categoryId, accountId: r.accountId, toAccountId: r.toAccountId, description: r.type === "traspaso" ? recurrenceName(r) : r.description, merchant: r.merchant, paymentMethod: r.paymentMethod },
        { origin: "recurrente", recurrenceId: r.id, recurrenceDate: next });
      if (id) created++;
      next = nextOccurrence(next, r.frequency, r.anchorDay);
    }
    if (next !== r.nextDate) await ctx.db.query("update recurrences set next_date=$3 where id=$1 and user_id=$2", [r.id, ctx.userId, next]);
  }
  return created;
}
