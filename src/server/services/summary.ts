import { type ISODate, addDays, addMonths, lastDayOfMonth, monthStart, parts } from "@/domain/dates";
import type { Ctx } from "../context";
import { type Movement, listMovements } from "./movements";

/**
 * Resumen de un mes. Las compras y recargas de vales van aparte: no son dinero. Un traspaso nunca es gasto ni
 * ingreso. El mes en curso cuenta hasta hoy y se compara contra los mismos días del mes anterior.
 */
export interface CategoryTotal { id: string; name: string; color: string; amount: number; percent: number; previous: number }
export interface MonthSummary {
  month: ISODate; from: ISODate; to: ISODate; open: boolean;
  income: number; expenses: number; balance: number;
  /** Porcentaje del ingreso que se gastó; null si no hubo ingresos. */
  spentPercent: number | null;
  /** De mayor a menor; suman `expenses`. Al final, las que solo tuvieron gasto el mes anterior. */
  categories: CategoryTotal[];
  previous: { month: ISODate; to: ISODate; income: number; expenses: number; any: boolean };
  top: Movement[];
  /** Neto apartado en el mes: aportaciones menos retiros. */
  toGoals: number; toInvestments: number; toLoans: number;
  /** Balance menos lo destinado a metas, inversiones y préstamos. */
  left: number;
  vouchers: number;
  any: boolean;
}
export const monthEnd = (month: ISODate): ISODate => { const [y, m] = parts(month); return addDays(monthStart(month), lastDayOfMonth(y, m) - 1); };

const NOT_VOUCHER = "s.type is distinct from 'vales'";
async function totals({ db, userId }: Ctx, from: ISODate, to: ISODate) {
  const [r] = await db.query<{ income: number; expenses: number; vouchers: number; n: number }>(
    `select coalesce(sum(m.amount_cents) filter (where m.type='ingreso' and ${NOT_VOUCHER}),0)::bigint as income,
            coalesce(sum(m.amount_cents) filter (where m.type='gasto' and ${NOT_VOUCHER}),0)::bigint as expenses,
            coalesce(sum(m.amount_cents) filter (where m.type='gasto' and s.type='vales'),0)::bigint as vouchers, count(*)::int as n
       from movements m left join accounts s on s.id=m.account_id
      where m.user_id=$1 and m.deleted_at is null and m.date between $2 and $3`, [userId, from, to]);
  return r!;
}

/** Lo que salió hacia metas, inversiones y préstamos, neto y en pesos. Una inversión vinculada a una meta cuenta como meta. */
async function setAside({ db, userId }: Ctx, from: ISODate, to: ISODate) {
  const [r] = await db.query<{ goals: number; investments: number; loans: number }>(
    `with t as (
       select case when coalesce(s.currency,'MXN')='MXN' then m.amount_cents
                   when coalesce(d.currency,'MXN')='MXN' then coalesce(m.received_cents, m.amount_cents)
                   else round(m.amount_cents * coalesce((select x.rate from exchange_rates x where x.user_id=m.user_id and x.currency=s.currency order by x.as_of desc, x.created_at desc limit 1),0)) end as cents,
              (m.account_id is not null or m.from_goal_id is not null) as own,
              (m.goal_id is not null or dg.id is not null) as in_goal, (d.type='inversion' and dg.id is null) as in_inv, d.type='prestamo' as in_loan,
              (m.from_goal_id is not null or sg.id is not null) as out_goal, (s.type='inversion' and sg.id is null) as out_inv
         from movements m left join accounts s on s.id=m.account_id left join accounts d on d.id=m.to_account_id
         left join goals sg on sg.linked_account_id=s.id and sg.deleted_at is null left join goals dg on dg.linked_account_id=d.id and dg.deleted_at is null
        where m.user_id=$1 and m.deleted_at is null and m.type='traspaso' and m.date between $2 and $3)
     select (coalesce(sum(cents) filter (where in_goal and own),0) - coalesce(sum(cents) filter (where out_goal),0))::bigint as goals,
            (coalesce(sum(cents) filter (where in_inv and own),0) - coalesce(sum(cents) filter (where out_inv),0))::bigint as investments,
            coalesce(sum(cents) filter (where in_loan and own),0)::bigint as loans from t`, [userId, from, to]);
  return r!;
}

export async function monthSummary(ctx: Ctx, date: ISODate): Promise<MonthSummary> {
  const month = monthStart(date), full = monthEnd(month), open = ctx.today <= full && ctx.today >= month, to = open ? ctx.today : full;
  const before = addMonths(month, -1), beforeEnd = monthEnd(before), same = addDays(before, parts(to)[2] - 1);
  const beforeTo = open && same < beforeEnd ? same : beforeEnd;
  const [now, old, aside, categories, top] = await Promise.all([
    totals(ctx, month, to), totals(ctx, before, beforeTo), setAside(ctx, month, to),
    ctx.db.query<Omit<CategoryTotal, "percent">>(
      `select c.id, c.name, c.color, coalesce(sum(m.amount_cents) filter (where m.date >= $2),0)::bigint as amount, coalesce(sum(m.amount_cents) filter (where m.date < $2),0)::bigint as previous
         from movements m join categories c on c.id=m.category_id left join accounts s on s.id=m.account_id
        where m.user_id=$1 and m.deleted_at is null and m.type='gasto' and ${NOT_VOUCHER} and (m.date between $2 and $3 or m.date between $4 and $5)
        group by c.id order by amount desc, previous desc, c.name`, [ctx.userId, month, to, before, beforeTo]),
    listMovements(ctx, { from: month, to, type: "gasto", noVouchers: true }, 5, 0, "monto"),
  ]);
  const balance = now.income - now.expenses;
  return {
    month, from: month, to, open, income: now.income, expenses: now.expenses, balance,
    spentPercent: now.income > 0 ? (now.expenses / now.income) * 100 : null,
    categories: categories.map((c) => ({ ...c, percent: now.expenses ? (c.amount / now.expenses) * 100 : 0 })),
    previous: { month: before, to: beforeTo, income: old.income, expenses: old.expenses, any: old.income + old.expenses > 0 },
    top, toGoals: aside.goals, toInvestments: aside.investments, toLoans: aside.loans,
    left: balance - aside.goals - aside.investments - aside.loans, vouchers: now.vouchers, any: now.n > 0,
  };
}

export interface MonthTotals { month: ISODate; income: number; expenses: number }
/** Ingresos y gastos de cada mes entre `first` y `last`, con ceros en los meses vacíos. */
export async function monthlyTotals(ctx: Ctx, first: ISODate, last: ISODate): Promise<MonthTotals[]> {
  const end = monthEnd(last), rows = await ctx.db.query<MonthTotals>(
    `select date_trunc('month', m.date)::date as month, coalesce(sum(m.amount_cents) filter (where m.type='ingreso'),0)::bigint as income,
            coalesce(sum(m.amount_cents) filter (where m.type='gasto'),0)::bigint as expenses
       from movements m left join accounts s on s.id=m.account_id
      where m.user_id=$1 and m.deleted_at is null and m.type <> 'traspaso' and ${NOT_VOUCHER} and m.date between $2 and $3 group by 1`,
    [ctx.userId, monthStart(first), end < ctx.today ? end : ctx.today]);
  const by = new Map(rows.map((r) => [r.month, r])), out: MonthTotals[] = [];
  for (let m = monthStart(first); m <= last; m = addMonths(m, 1)) out.push(by.get(m) ?? { month: m, income: 0, expenses: 0 });
  return out;
}
/** Primer mes con movimientos; el actual si no hay. */
export async function firstMonth(ctx: Ctx): Promise<ISODate> {
  const [r] = await ctx.db.query<{ date: ISODate | null }>("select min(date) as date from movements where user_id=$1 and deleted_at is null", [ctx.userId]);
  return monthStart(r?.date && r.date < ctx.today ? r.date : ctx.today);
}
