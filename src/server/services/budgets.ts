import { type ISODate, addMonths, monthStart } from "@/domain/dates";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";

export interface Budget { categoryId: string; name: string; color: string; limit: number; spent: number; percent: number; remaining: number }

export async function listBudgets({ db, userId }: Ctx, month: ISODate): Promise<Budget[]> {
  const start = monthStart(month);
  const rows = await db.query<Pick<Budget, "categoryId" | "name" | "color" | "limit" | "spent">>(
    `select b.category_id as "categoryId", c.name, c.color, b.limit_cents as "limit",
            coalesce((select sum(m.amount_cents) from movements m where m.user_id=$1 and m.deleted_at is null and m.type='gasto'
              and m.category_id=b.category_id and m.date >= $2 and m.date < $3),0)::bigint as spent
       from budgets b join categories c on c.id=b.category_id
      where b.user_id=$1 and b.start_month <= $2 and (b.end_month is null or b.end_month >= $2)`,
    [userId, start, addMonths(start, 1)]);
  return rows.map((b) => ({ ...b, percent: (b.spent / b.limit) * 100, remaining: b.limit - b.spent }))
    .sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name, "es"));
}

/** El cambio aplica desde el mes actual; los meses cerrados conservan su límite. */
export async function setBudget(ctx: Ctx, categoryId: string, limit: number) {
  await inTx(ctx, async (c) => {
    const month = monthStart(c.today);
    const [cat] = await c.db.query("select 1 from categories where id=$1 and user_id=$2 and type='gasto'", [categoryId, c.userId]);
    if (!cat) throw new UserError("Elige una categoría de gasto.");
    await closeCurrent(c, categoryId, month);
    await c.db.query("insert into budgets (user_id, category_id, limit_cents, start_month) values ($1,$2,$3,$4)", [c.userId, categoryId, limit, month]);
    await evaluateBudgets(c);
  });
}
export async function removeBudget(ctx: Ctx, categoryId: string) {
  await inTx(ctx, (c) => closeCurrent(c, categoryId, monthStart(c.today)));
}
async function closeCurrent({ db, userId }: Ctx, categoryId: string, month: ISODate) {
  await db.query("delete from budgets where user_id=$1 and category_id=$2 and end_month is null and start_month >= $3", [userId, categoryId, month]);
  await db.query("update budgets set end_month=$3 where user_id=$1 and category_id=$2 and end_month is null", [userId, categoryId, addMonths(month, -1)]);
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
