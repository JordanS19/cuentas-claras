import { type ISODate, addMonths, monthStart } from "@/domain/dates";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";

export interface Budget { categoryId: string; name: string; color: string; limit: number; spent: number; percent: number; remaining: number;
  /** Límite puesto solo para ese mes. */
  single: boolean;
  /** Último mes, si deja de repetirse. */
  until: ISODate | null }

export async function listBudgets({ db, userId }: Ctx, month: ISODate): Promise<Budget[]> {
  const start = monthStart(month);
  const rows = await db.query<Pick<Budget, "categoryId" | "name" | "color" | "limit" | "spent" | "single" | "until">>(
    `select b.category_id as "categoryId", c.name, c.color, b.limit_cents as "limit", b.single,
            case when not b.single and b.end_month is not null and not exists (select 1 from budgets n where n.category_id=b.category_id and n.start_month > b.end_month) then b.end_month end as until,
            coalesce((select sum(m.amount_cents) from movements m where m.user_id=$1 and m.deleted_at is null and m.type='gasto'
              and m.category_id=b.category_id and m.date >= $2 and m.date < $3),0)::bigint as spent
       from budgets b join categories c on c.id=b.category_id
      where b.user_id=$1 and b.start_month <= $2 and (b.end_month is null or b.end_month >= $2)`,
    [userId, start, addMonths(start, 1)]);
  return rows.map((b) => ({ ...b, percent: (b.spent / b.limit) * 100, remaining: b.limit - b.spent }))
    .sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name, "es"));
}

/** `siempre`: de ese mes en adelante. `mes`: solo ese, sin tocar los demás. */
export type BudgetScope = "siempre" | "mes";
export const BUDGET_AHEAD = 24;

function checkMonth(ctx: Ctx, month: ISODate) {
  const now = monthStart(ctx.today);
  if (month !== monthStart(month) || month > addMonths(now, BUDGET_AHEAD)) throw new UserError("Elige un mes dentro de los próximos dos años.");
  if (month < now) throw new UserError("Los meses que ya pasaron conservan su límite.");
}
export async function setBudget(ctx: Ctx, categoryId: string, limit: number, month: ISODate = monthStart(ctx.today), scope: BudgetScope = "siempre") {
  checkMonth(ctx, month);
  await inTx(ctx, async (c) => {
    const [cat] = await c.db.query("select 1 from categories where id=$1 and user_id=$2 and type='gasto'", [categoryId, c.userId]);
    if (!cat) throw new UserError("Elige una categoría de gasto.");
    await clear(c, categoryId, month, scope);
    await c.db.query("insert into budgets (user_id, category_id, limit_cents, start_month, end_month, single) values ($1,$2,$3,$4,$5,$6)",
      [c.userId, categoryId, limit, month, scope === "mes" ? month : null, scope === "mes"]);
    await evaluateBudgets(c);
  });
}
export async function removeBudget(ctx: Ctx, categoryId: string, month: ISODate = monthStart(ctx.today), scope: BudgetScope = "siempre") {
  checkMonth(ctx, month);
  await inTx(ctx, (c) => clear(c, categoryId, month, scope));
}
/** Deja libre el mes (o de ese mes en adelante) y conserva los pedazos de antes y después. */
async function clear({ db, userId }: Ctx, categoryId: string, month: ISODate, scope: BudgetScope) {
  const rows = await db.query<{ limit: number; start: ISODate; end: ISODate | null; single: boolean }>(
    `delete from budgets where user_id=$1 and category_id=$2 and (end_month is null or end_month >= $3) and ($4 or start_month <= $3)
     returning limit_cents as "limit", start_month as start, end_month as "end", single`, [userId, categoryId, month, scope === "siempre"]);
  const keep = (r: (typeof rows)[number], start: ISODate, end: ISODate | null) =>
    db.query("insert into budgets (user_id, category_id, limit_cents, start_month, end_month, single) values ($1,$2,$3,$4,$5,$6)", [userId, categoryId, r.limit, start, end, r.single]);
  for (const r of rows) {
    if (r.start < month) await keep(r, r.start, addMonths(month, -1));
    if (scope === "mes" && (r.end === null || r.end > month)) await keep(r, addMonths(month, 1), r.end);
  }
}

/** Registra los avisos de 80% y 100% del mes actual, una sola vez cada uno. */
export async function evaluateBudgets(ctx: Ctx) {
  const month = monthStart(ctx.today);
  for (const b of await listBudgets(ctx, month)) {
    const over = b.spent >= b.limit;
    if (b.spent * 100 < b.limit * 80) continue;
    // Si ya llegó al 100%, el aviso de 80% se da por visto.
    await ctx.db.query(
      `insert into budget_alerts (user_id, category_id, month, threshold, dismissed_at) values ($1,$2,$3,80, case when $4 then now() end)
       on conflict (user_id, category_id, month, threshold) do update set dismissed_at = coalesce(budget_alerts.dismissed_at, excluded.dismissed_at)`,
      [ctx.userId, b.categoryId, month, over]);
    if (over) await ctx.db.query("insert into budget_alerts (user_id, category_id, month, threshold) values ($1,$2,$3,100) on conflict do nothing", [ctx.userId, b.categoryId, month]);
  }
}
export function pendingAlerts({ db, userId, today }: Ctx) {
  return db.query<{ categoryId: string; name: string; threshold: number }>(
    `select a.category_id as "categoryId", c.name, a.threshold from budget_alerts a join categories c on c.id=a.category_id
      where a.user_id=$1 and a.month=$2 and a.dismissed_at is null order by a.threshold desc, c.name`, [userId, monthStart(today)]);
}
export async function dismissAlert({ db, userId, today }: Ctx, categoryId: string, threshold: number) {
  await db.query("update budget_alerts set dismissed_at=now() where user_id=$1 and category_id=$2 and month=$3 and threshold=$4", [userId, categoryId, monthStart(today), threshold]);
}

/** Categorías con gasto en el mes que no tienen límite. */
export function spendingWithoutBudget({ db, userId }: Ctx, month: ISODate) {
  const start = monthStart(month);
  return db.query<{ categoryId: string; name: string; spent: number }>(
    `select c.id as "categoryId", c.name, sum(m.amount_cents)::bigint as spent from movements m join categories c on c.id=m.category_id
      where m.user_id=$1 and m.deleted_at is null and m.type='gasto' and m.date >= $2 and m.date < $3
        and not exists (select 1 from budgets b where b.category_id=c.id and b.start_month <= $2 and (b.end_month is null or b.end_month >= $2))
      group by c.id order by spent desc`, [userId, start, addMonths(start, 1)]);
}
