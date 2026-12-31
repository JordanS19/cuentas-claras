import { type ISODate, addDays, addMonths, fullMonthsBetween, isISODate, monthStart } from "@/domain/dates";
import { type GoalStatus, goalProgress } from "@/domain/growth";
import { UserError, formatMoney } from "@/domain/money";
import { type Ctx, inTx } from "../context";
import { type Account, listAccounts } from "./accounts";
import { createMovement } from "./movements";
import { hasEnded, listRecurrences } from "./recurrences";

export type GoalKind = "ahorro" | "inversion";
interface Row {
  id: string; name: string; kind: GoalKind; target: number; targetDate: ISODate; initial: number; initialInAccount: boolean;
  annualRate: number; linkedAccountId: string | null; planStart: ISODate; planInitial: number; own: number; recent: number;
}
export interface Goal extends Row {
  balance: number; linkedAccount: Account | null; pace: number; status: GoalStatus; percent: number; required: number;
  expected: number; monthsLeft: number; estimatedDate: ISODate | null;
}

export async function listGoals(ctx: Ctx, accounts?: Account[]): Promise<Goal[]> {
  const since = addDays(ctx.today, -90);
  const rows = await ctx.db.query<Row>(
    `select g.id, g.name, g.kind, g.target_cents as target, g.target_date as "targetDate", g.initial_cents as initial,
            g.initial_in_account as "initialInAccount", g.annual_rate as "annualRate", g.linked_account_id as "linkedAccountId",
            g.plan_start as "planStart", g.plan_initial_cents as "planInitial",
            coalesce(sum(f.delta),0)::bigint as own, coalesce(sum(f.delta) filter (where f.date > $3),0)::bigint as recent
       from goals g left join lateral (
         select m.date, case when m.goal_id=g.id or m.to_account_id=g.linked_account_id then
             case when m.goal_id=g.id then m.amount_cents else coalesce(m.received_cents, m.amount_cents) end else -m.amount_cents end as delta
           from movements m where m.user_id=$1 and m.deleted_at is null and m.type='traspaso' and m.date <= $2
            and (g.id in (m.goal_id, m.from_goal_id) or g.linked_account_id in (m.account_id, m.to_account_id))
       ) f on true
      where g.user_id=$1 and g.deleted_at is null group by g.id order by g.target_date, g.name`, [ctx.userId, ctx.today, since]);
  const accs = new Map((accounts ?? (await listAccounts(ctx, true))).map((a) => [a.id, a]));
  return rows.map((g) => {
    const linkedAccount = g.linkedAccountId ? (accs.get(g.linkedAccountId) ?? null) : null;
    const balance = g.linkedAccountId ? (linkedAccount?.valueMxn ?? 0) : g.initial + g.own;
    // Ritmo: promedio mensual de lo aportado en los últimos 3 meses (o desde que existe la meta).
    const months = Math.min(3, Math.max(1, fullMonthsBetween(g.planStart, ctx.today)));
    const rate = linkedAccount && linkedAccount.value ? balance / linkedAccount.value : 1;
    const pace = Math.max(0, Math.round((g.recent * rate) / months));
    return { ...g, linkedAccount, balance, pace, ...goalProgress({ target: g.target, targetDate: g.targetDate, annualPercent: g.annualRate, planStart: g.planStart, planInitial: g.planInitial }, balance, pace, ctx.today) };
  });
}
export async function getGoal(ctx: Ctx, id: string): Promise<Goal | null> {
  return (await listGoals(ctx)).find((g) => g.id === id) ?? null;
}

/** Dinero que de verdad salió de las cuentas hacia la meta y puede regresar. */
export async function heldInGoal({ db, userId }: Ctx, goalId: string, excludeMovement?: string): Promise<number> {
  const [r] = await db.query<{ cents: number }>(
    `select ((select case when initial_in_account then 0 else initial_cents end from goals where id=$2 and user_id=$1)
       + coalesce((select sum(case when from_goal_id=$2 then -amount_cents when account_id is not null or from_goal_id is not null then amount_cents else 0 end)
           from movements where user_id=$1 and deleted_at is null and $2 in (goal_id, from_goal_id) and id is distinct from $3::uuid),0))::bigint as cents`,
    [userId, goalId, excludeMovement ?? null]);
  return r?.cents ?? 0;
}

export interface GoalInput {
  name: string; kind: GoalKind; target: number; targetDate: ISODate; annualRate: number;
}
function check(ctx: Ctx, i: GoalInput) {
  const name = i.name.trim();
  if (!name || name.length > 60) throw new UserError("El nombre debe tener entre 1 y 60 caracteres.");
  if (!isISODate(i.targetDate) || i.targetDate <= ctx.today) throw new UserError("La fecha de la meta debe ser posterior a hoy.");
  if (i.targetDate > addMonths(ctx.today, 720)) throw new UserError("Elige una fecha dentro de los próximos 60 años.");
  return { name, rate: i.kind === "ahorro" ? 0 : i.annualRate };
}
export async function createGoal(ctx: Ctx, i: GoalInput & { initial: number; initialInAccount: boolean; linkedAccountId: string | null }) {
  const { name, rate } = check(ctx, i);
  let initial = i.initial;
  if (i.linkedAccountId) {
    if (i.kind !== "inversion") throw new UserError("Solo una meta de inversión se puede vincular a una cuenta de inversión.");
    const account = (await listAccounts(ctx)).find((a) => a.id === i.linkedAccountId);
    if (!account || account.type !== "inversion") throw new UserError("Elige una cuenta de inversión.");
    if (account.valueMxn === null) throw new UserError(`Captura primero el tipo de cambio de ${account.currency}.`);
    const [used] = await ctx.db.query<{ name: string }>("select name from goals where user_id=$1 and linked_account_id=$2 and deleted_at is null", [ctx.userId, i.linkedAccountId]);
    if (used) throw new UserError(`Esa cuenta ya cuenta para la meta «${used.name}». Un mismo peso no puede contar en dos metas.`);
    initial = Math.max(0, account.valueMxn);
  }
  const [g] = await ctx.db.query<{ id: string }>(
    `insert into goals (user_id, name, kind, target_cents, target_date, initial_cents, initial_in_account, annual_rate, linked_account_id, plan_start, plan_initial_cents)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$6) returning id`,
    [ctx.userId, name, i.kind, i.target, i.targetDate, initial, i.linkedAccountId ? true : i.initialInAccount, rate, i.linkedAccountId, ctx.today]);
  return g!.id;
}
export async function updateGoal(ctx: Ctx, id: string, i: GoalInput) {
  const { name, rate } = check(ctx, i);
  const g = await getGoal(ctx, id);
  if (!g) throw new UserError("No encontramos esa meta.");
  if (g.linkedAccountId && i.kind !== "inversion") throw new UserError("Esta meta sigue una inversión, así que debe ser de tipo inversión.");
  const replan = g.target !== i.target || g.targetDate !== i.targetDate || g.annualRate !== rate;
  await ctx.db.query(
    "update goals set name=$3, kind=$4, target_cents=$5, target_date=$6, annual_rate=$7, plan_start=$8, plan_initial_cents=$9 where id=$1 and user_id=$2",
    [id, ctx.userId, name, i.kind, i.target, i.targetDate, rate, replan ? ctx.today : g.planStart, replan ? Math.max(0, g.balance) : g.planInitial]);
}
export async function deleteGoal(ctx: Ctx, id: string, returnTo: string | null) {
  await inTx(ctx, async (c) => {
    const held = await heldInGoal(c, id);
    if (held > 0) {
      if (!returnTo) throw new UserError(`Elige a qué cuenta regresan los ${formatMoney(held)} apartados en esta meta.`);
      await createMovement(c, { type: "traspaso", amount: held, date: c.today, fromGoalId: id, toAccountId: returnTo, description: "Meta eliminada" });
    }
    await c.db.query("update goals set deleted_at=now() where id=$1 and user_id=$2", [id, c.userId]);
  });
}

export interface MonthlyMargin {
  /** Lo que queda al mes: ingresos − gastos − mensualidades de préstamos. */
  cents: number; income: number; expenses: number; loans: number;
  /** `historial`: promedio de meses cerrados; `programado`: lo que se repite, sin gastos del día a día. */
  source: "historial" | "programado"; months: number;
}
const ENOUGH_MONTHS = 3;
const PER_MONTH = { semanal: 52 / 12, quincenal: 2, mensual: 1, anual: 1 / 12 };

/**
 * Cuánto queda al mes. Con 3 meses cerrados o más manda lo registrado. Con menos historial manda lo programado,
 * porque un mes a medias o incompleto da un balance falso. Si no hay de dónde calcularlo, null.
 */
export async function monthlyMargin(ctx: Ctx): Promise<MonthlyMargin | null> {
  const closed = await ctx.db.query<{ income: number; expenses: number; loans: number }>(
    `select coalesce(sum(m.amount_cents) filter (where m.type='ingreso'),0)::bigint as income, coalesce(sum(m.amount_cents) filter (where m.type='gasto'),0)::bigint as expenses,
            coalesce(sum(m.amount_cents) filter (where m.type='traspaso'),0)::bigint as loans
       from movements m left join accounts a on a.id=m.to_account_id left join accounts s on s.id=m.account_id
      where s.type is distinct from 'vales' and m.user_id=$1 and m.deleted_at is null and (m.type <> 'traspaso' or a.type='prestamo') and m.date < $2
      group by date_trunc('month', m.date) order by date_trunc('month', m.date) desc limit 6`, [ctx.userId, monthStart(ctx.today)]);
  const margin = (income: number, expenses: number, loans: number, source: MonthlyMargin["source"], months: number): MonthlyMargin => {
    const [i, e, l] = [Math.round(income), Math.round(expenses), Math.round(loans)];
    return { cents: i - e - l, income: i, expenses: e, loans: l, source, months };
  };
  const average = () => { const sum = (k: "income" | "expenses" | "loans") => closed.reduce((s, r) => s + r[k], 0) / closed.length; return margin(sum("income"), sum("expenses"), sum("loans"), "historial", closed.length); };
  if (closed.length >= ENOUGH_MONTHS) return average();
  const [recurrences, accounts] = await Promise.all([listRecurrences(ctx), listAccounts(ctx, true)]);
  const loan = new Set(accounts.filter((a) => a.type === "prestamo").map((a) => a.id));
  // Los vales no son dinero que se pueda apartar para una meta.
  const vouchers = new Set(accounts.filter((a) => a.type === "vales").map((a) => a.id));
  const live = recurrences.filter((r) => r.active && !hasEnded(r) && !(r.accountId && vouchers.has(r.accountId)));
  const total = (list: typeof live) => list.reduce((s, r) => s + r.amount * PER_MONTH[r.frequency], 0);
  const income = total(live.filter((r) => r.type === "ingreso"));
  // El pago de una tarjeta no se resta: sus compras ya cuentan como gastos.
  if (income > 0) return margin(income, total(live.filter((r) => r.type === "gasto")), total(live.filter((r) => r.toAccountId && loan.has(r.toAccountId))), "programado", 0);
  return closed.length ? average() : null;
}
