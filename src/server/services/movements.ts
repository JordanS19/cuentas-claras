import type { Effect } from "@/domain/balance";
import { type ISODate, isISODate } from "@/domain/dates";
import { UserError, formatMoney } from "@/domain/money";
import type { Ctx } from "../context";
import { getAccount, voucherProblem } from "./accounts";
import { evaluateBudgets } from "./budgets";
import { heldInGoal } from "./goals";

export type MovementType = "gasto" | "ingreso" | "traspaso";
export const PAYMENT_METHODS = ["Efectivo", "Tarjeta de débito", "Tarjeta de crédito", "Transferencia", "Domiciliación", "Otro"];

export interface MovementInput {
  type: MovementType; amount: number; date: ISODate;
  categoryId?: string | null; accountId?: string | null;
  toAccountId?: string | null; goalId?: string | null; fromGoalId?: string | null; received?: number | null;
  description?: string; merchant?: string; paymentMethod?: string;
  /** Si cambia el saldo de sus cuentas. Sin indicar, lo decide la fecha; al editar, se queda como estaba. */
  moves?: boolean | null;
}

export interface Movement {
  id: string; type: MovementType; amount: number; received: number | null; date: ISODate; description: string; merchant: string;
  paymentMethod: string; origin: string; categoryId: string | null; category: string | null; color: string | null;
  accountId: string | null; account: string | null; currency: string | null; toAccountId: string | null; toAccount: string | null; toCurrency: string | null;
  goalId: string | null; goal: string | null; fromGoalId: string | null; fromGoal: string | null;
  effect: Effect;
}

const SELECT = `select m.id, m.type, m.amount_cents as amount, m.received_cents as received, m.date, m.description, m.merchant,
  m.payment_method as "paymentMethod", m.origin, m.category_id as "categoryId", c.name as category, c.color,
  m.account_id as "accountId", a.name as account, a.currency, m.to_account_id as "toAccountId", b.name as "toAccount", b.currency as "toCurrency",
  m.goal_id as "goalId", g.name as goal, m.from_goal_id as "fromGoalId", h.name as "fromGoal",
  jsonb_build_object('moves', m.moves_balance, 'since', extract(epoch from m.moves_since) * 1000, 'created', extract(epoch from m.created_at) * 1000) as effect
  from movements m left join categories c on c.id=m.category_id left join accounts a on a.id=m.account_id
  left join accounts b on b.id=m.to_account_id left join goals g on g.id=m.goal_id left join goals h on h.id=m.from_goal_id`;

export interface MovementFilter { from?: string; to?: string; type?: string; categoryId?: string; accountId?: string; goalId?: string; text?: string; noVouchers?: boolean }

function where(ctx: Ctx, f: MovementFilter) {
  const params: unknown[] = [ctx.userId];
  const sql = ["m.user_id=$1", "m.deleted_at is null"];
  const add = (clause: (n: string) => string, v: unknown) => { params.push(v); sql.push(clause(`$${params.length}`)); };
  if (f.from && isISODate(f.from)) add((n) => `m.date >= ${n}::date`, f.from);
  if (f.to && isISODate(f.to)) add((n) => `m.date <= ${n}::date`, f.to);
  if (f.type && ["gasto", "ingreso", "traspaso"].includes(f.type)) add((n) => `m.type = ${n}`, f.type);
  if (f.categoryId) add((n) => `m.category_id::text = ${n}`, f.categoryId);
  if (f.accountId) add((n) => `${n} in (m.account_id::text, m.to_account_id::text)`, f.accountId);
  if (f.noVouchers) sql.push("a.type is distinct from 'vales'");
  if (f.goalId) add((n) => `${n} in (m.goal_id::text, m.from_goal_id::text)`, f.goalId);
  if (f.text?.trim()) {
    const escaped = f.text.trim().replace(/[\\%_]/g, "\\$&");
    add((n) => `concat_ws(' ', m.description, m.merchant, c.name, a.name, b.name, g.name, h.name) ilike ${n}`, `%${escaped}%`);
  }
  return { sql: sql.join(" and "), params };
}

export async function listMovements(ctx: Ctx, filter: MovementFilter = {}, limit = 100, offset = 0, order: "fecha" | "monto" = "fecha") {
  const w = where(ctx, filter);
  return ctx.db.query<Movement>(`${SELECT} where ${w.sql} order by ${order === "monto" ? "m.amount_cents desc, " : ""}m.date desc, m.created_at desc limit ${Math.trunc(limit)} offset ${Math.trunc(offset)}`, w.params);
}
export async function countMovements(ctx: Ctx, filter: MovementFilter = {}) {
  const w = where(ctx, filter);
  const [r] = await ctx.db.query<{ n: number }>(
    `select count(*)::int n from movements m left join categories c on c.id=m.category_id left join accounts a on a.id=m.account_id
     left join accounts b on b.id=m.to_account_id left join goals g on g.id=m.goal_id left join goals h on h.id=m.from_goal_id where ${w.sql}`, w.params);
  return r!.n;
}

async function validate(ctx: Ctx, m: MovementInput, editing?: string) {
  if (!isISODate(m.date)) throw new UserError("Elige una fecha válida.");
  if (!Number.isSafeInteger(m.amount) || m.amount <= 0) throw new UserError("El monto debe ser mayor que cero.");
  const base = { categoryId: null as string | null, accountId: m.accountId || null, toAccountId: null as string | null, goalId: null as string | null, fromGoalId: null as string | null, received: null as number | null };
  const text = { description: (m.description ?? "").trim().slice(0, 200), merchant: (m.merchant ?? "").trim().slice(0, 100), paymentMethod: (m.paymentMethod ?? "").slice(0, 40) };

  if (m.type !== "traspaso") {
    if (!m.categoryId) throw new UserError("Elige una categoría.");
    const [c] = await ctx.db.query<{ type: string }>("select type from categories where id=$1 and user_id=$2", [m.categoryId, ctx.userId]);
    if (!c || c.type !== m.type) throw new UserError("Elige una categoría que corresponda al tipo de movimiento.");
    if (base.accountId) {
      const a = await getAccount(ctx, base.accountId);
      if (a.currency !== "MXN") throw new UserError("Los gastos e ingresos se registran en cuentas en pesos. Usa un traspaso para mover otra moneda.");
      if (a.type === "inversion") throw new UserError("Para sacar o meter dinero a una inversión registra un traspaso.");
      const problem = m.type === "gasto" ? await voucherProblem(ctx, a, m.categoryId) : null;
      // Un gasto viejo se puede corregir aunque después hayan cambiado las categorías de los vales.
      if (problem && !(editing && (await ctx.db.query("select 1 from movements where id=$1 and user_id=$2 and account_id=$3 and category_id=$4", [editing, ctx.userId, a.id, m.categoryId])).length)) throw new UserError(problem);
    }
    return { ...base, ...text, categoryId: m.categoryId };
  }

  const r = { ...base, toAccountId: m.toAccountId || null, goalId: m.goalId || null, fromGoalId: m.fromGoalId || null };
  if (!r.toAccountId && !r.goalId) throw new UserError("Elige a dónde va el dinero.");
  if (r.accountId && r.accountId === r.toAccountId) throw new UserError("El origen y el destino deben ser distintos.");
  if (r.goalId && r.goalId === r.fromGoalId) throw new UserError("El origen y el destino deben ser distintos.");
  const from = r.accountId ? await getAccount(ctx, r.accountId) : null;
  const to = r.toAccountId ? await getAccount(ctx, r.toAccountId) : null;
  if (from?.type === "vales" || to?.type === "vales") throw new UserError("El dinero de los vales no se puede mover a otra cuenta. Registra la recarga como ingreso y la compra como gasto.");
  if (!from && !r.fromGoalId && !r.goalId && to?.type !== "inversion") throw new UserError("Elige de dónde sale el dinero. Si es dinero nuevo, regístralo como ingreso.");
  for (const id of [r.goalId, r.fromGoalId]) {
    if (!id) continue;
    const [g] = await ctx.db.query<{ linked: string | null }>("select linked_account_id as linked from goals where id=$1 and user_id=$2 and deleted_at is null", [id, ctx.userId]);
    if (!g) throw new UserError("No encontramos esa meta.");
    if (g.linked) throw new UserError("Esa meta sigue una cuenta de inversión: aporta directamente a la cuenta.");
  }
  if (r.fromGoalId) {
    const held = await heldInGoal(ctx, r.fromGoalId, editing);
    if (m.amount > held) throw new UserError(`En esa meta hay ${formatMoney(Math.max(0, held))} apartados.`);
  }
  const fromCurrency = from?.currency ?? (r.fromGoalId ? "MXN" : (to?.currency ?? "MXN"));
  const toCurrency = to?.currency ?? "MXN";
  if (r.goalId && fromCurrency !== "MXN") throw new UserError("Las metas están en pesos. Pasa primero el dinero a una cuenta en pesos.");
  if (fromCurrency !== toCurrency) {
    if (!m.received) throw new UserError(`Escribe cuánto llegó en ${toCurrency}.`);
    r.received = m.received;
  }
  return { ...r, ...text };
}

export async function createMovement(ctx: Ctx, input: MovementInput, extra: { origin?: string; recurrenceId?: string; recurrenceDate?: string } = {}) {
  const v = await validate(ctx, input);
  const [row] = await ctx.db.query<{ id: string }>(
    `insert into movements (user_id, type, amount_cents, received_cents, date, category_id, account_id, to_account_id, goal_id, from_goal_id,
       description, merchant, payment_method, origin, recurrence_id, recurrence_date, moves_balance, moves_since)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::boolean,case when $17::boolean then now() end) on conflict (recurrence_id, recurrence_date) do nothing returning id`,
    [ctx.userId, input.type, input.amount, v.received, input.date, v.categoryId, v.accountId, v.toAccountId, v.goalId, v.fromGoalId,
      v.description, v.merchant, v.paymentMethod, extra.origin ?? "manual", extra.recurrenceId ?? null, extra.recurrenceDate ?? null, input.moves ?? null]);
  if (input.type === "gasto") await evaluateBudgets(ctx);
  return row?.id ?? null;
}

export async function updateMovement(ctx: Ctx, id: string, input: MovementInput) {
  const v = await validate(ctx, input, id);
  const rows = await ctx.db.query(
    `update movements set type=$3, amount_cents=$4, received_cents=$5, date=$6, category_id=$7, account_id=$8, to_account_id=$9, goal_id=$10,
       from_goal_id=$11, description=$12, merchant=$13, payment_method=$14,
       moves_balance=coalesce($15::boolean, moves_balance), moves_since=case when $15::boolean is null then moves_since when $15::boolean then now() end where id=$1 and user_id=$2 and deleted_at is null returning id`,
    [id, ctx.userId, input.type, input.amount, v.received, input.date, v.categoryId, v.accountId, v.toAccountId, v.goalId, v.fromGoalId, v.description, v.merchant, v.paymentMethod, input.moves ?? null]);
  if (!rows.length) throw new UserError("Ese movimiento ya no existe.");
  await evaluateBudgets(ctx);
}

export async function deleteMovement({ db, userId }: Ctx, id: string) {
  const rows = await db.query("update movements set deleted_at=now() where id=$1 and user_id=$2 and deleted_at is null returning id", [id, userId]);
  if (!rows.length) throw new UserError("Ese movimiento ya no existe.");
}
export async function restoreMovement(ctx: Ctx, id: string) {
  await ctx.db.query("update movements set deleted_at=null where id=$1 and user_id=$2", [id, ctx.userId]);
  await evaluateBudgets(ctx);
}

const csvCell = (v: string | number | null) => {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // Evita que Excel lo ejecute como fórmula.
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function exportCsv(ctx: Ctx, filter: MovementFilter = {}): Promise<string> {
  const rows = await listMovements(ctx, filter, 1_000_000);
  const head = ["Fecha", "Tipo", "Monto", "Moneda", "Categoría", "Desde", "Hacia", "Descripción", "Comercio", "Método de pago", "Origen", "Monto recibido"];
  const lines = rows.map((m) => [m.date, m.type, Number((m.amount / 100).toFixed(2)), m.currency ?? m.toCurrency ?? "MXN", m.category,
    m.type === "ingreso" ? "" : (m.account ?? m.fromGoal), m.type === "ingreso" ? m.account : (m.toAccount ?? m.goal), m.description, m.merchant, m.paymentMethod, m.origin, m.received === null ? "" : Number((m.received / 100).toFixed(2))].map(csvCell).join(","));
  return `\uFEFF${[head.join(","), ...lines].join("\r\n")}\r\n`;
}
