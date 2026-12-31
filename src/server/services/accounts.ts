import { type ISODate, addDays, addMonths, daysBetween, monthStart } from "@/domain/dates";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";

export const ACCOUNT_TYPES = {
  debito: "Débito", efectivo: "Efectivo", ahorro: "Ahorro", inversion: "Inversión", tarjeta: "Tarjeta de crédito", prestamo: "Préstamo",
} as const;
export type AccountType = keyof typeof ACCOUNT_TYPES;
export type Currency = "MXN" | "USD" | "EUR";
export const isDebt = (t: AccountType) => t === "tarjeta" || t === "prestamo";
export const earns = (t: AccountType) => t === "debito" || t === "ahorro";
/** Un 0 en una deuda significa «sin intereses»; en una cuenta equivale a no tener tasa. */
const rateFor = (t: AccountType, rate?: number | null) => (isDebt(t) ? (rate ?? null) : earns(t) ? rate || null : null);
export const STALE_DAYS = 30;

export interface Account {
  id: string; name: string; institution: string; type: AccountType; currency: Currency; archived: boolean;
  /** Efectivo o saldo, con signo: las deudas son negativas. */
  cash: number;
  /** Valor de las posiciones abiertas (solo inversión). */
  positions: number;
  value: number;
  /** null si falta capturar el tipo de cambio. */
  valueMxn: number | null;
  asOf: ISODate; stale: boolean;
  /** Tasa anual en %: la que cobra una deuda o la que paga una cuenta de débito o ahorro. */
  annualRate: number | null;
  /** Interés estimado de un mes, sin impuestos, en la moneda de la cuenta: saldo × tasa / 12. En una deuda es costo; en lo demás, ganancia. */
  monthlyInterest: number;
  /** Cuenta de donde normalmente sale el dinero para pagar esta deuda. */
  payFromId: string | null; payFrom: string | null;
  /** Solo tarjetas de crédito. */
  creditLimit: number | null; cutDay: number | null; dueDay: number | null;
}

export interface Rate { currency: Currency; rate: number; as_of: ISODate; stale: boolean }

export async function listRates({ db, userId, today }: Ctx): Promise<Rate[]> {
  const rows = await db.query<Omit<Rate, "stale">>(
    "select distinct on (currency) currency, rate, as_of from exchange_rates where user_id=$1 order by currency, as_of desc, created_at desc", [userId]);
  return rows.map((r) => ({ ...r, stale: daysBetween(r.as_of, today) > STALE_DAYS }));
}

export async function setRate({ db, userId, today }: Ctx, currency: Currency, rate: number) {
  if (!(rate > 0 && rate < 10_000)) throw new UserError("El tipo de cambio debe ser mayor que cero.");
  await db.query("insert into exchange_rates (user_id, currency, rate, as_of) values ($1,$2,$3,$4)", [userId, currency, rate, today]);
}

export async function listAccounts(ctx: Ctx, includeArchived = false): Promise<Account[]> {
  const { db, userId, today } = ctx;
  const rows = await db.query<Omit<Account, "value" | "valueMxn" | "stale" | "monthlyInterest">>(
    `with snap as (
       select distinct on (account_id) account_id, balance_cents, as_of, created_at
         from account_snapshots where user_id=$1 and as_of <= $2 order by account_id, as_of desc, created_at desc
     ), vals as (
       select distinct on (p.id) p.account_id, v.value_cents, v.as_of
         from positions p join position_values v on v.position_id = p.id
        where p.user_id=$1 and (p.closed_on is null or p.closed_on > $2) and v.as_of <= $2 order by p.id, v.as_of desc, v.created_at desc
     ), pos as (select account_id, sum(value_cents)::bigint total, min(as_of) as_of from vals group by 1)
     select a.id, a.name, a.institution, a.type, a.currency, a.archived_at is not null as archived, a.annual_rate as "annualRate", a.pay_from_account_id as "payFromId", pf.name as "payFrom", a.credit_limit_cents as "creditLimit", a.cut_day as "cutDay", a.due_day as "dueDay",
            (s.balance_cents + coalesce((
              select sum(f.delta) from account_flows f
               where f.user_id=$1 and f.account_id=a.id and f.date <= $2
                 and (f.date > s.as_of or (f.date = s.as_of and f.created_at > s.created_at))), 0))::bigint as cash,
            coalesce(pos.total, 0)::bigint as positions,
            case when a.type='inversion' and pos.as_of is not null then least(pos.as_of, s.as_of) else s.as_of end as "asOf"
       from accounts a join snap s on s.account_id=a.id left join pos on pos.account_id=a.id left join accounts pf on pf.id=a.pay_from_account_id
      where a.user_id=$1 and ($3 or a.archived_at is null)
      order by array_position(array['debito','efectivo','ahorro','inversion','tarjeta','prestamo'], a.type), lower(a.name)`,
    [userId, today, includeArchived]);
  const rates = new Map((await listRates(ctx)).map((r) => [r.currency, r.rate]));
  return rows.map((r) => {
    const value = r.cash + r.positions;
    const rate = r.currency === "MXN" ? 1 : rates.get(r.currency);
    return { ...r, value, valueMxn: rate === undefined ? null : Math.round(value * rate), stale: daysBetween(r.asOf, today) > STALE_DAYS,
      monthlyInterest: r.annualRate && (isDebt(r.type) ? value < 0 : value > 0) ? Math.round((Math.abs(value) * r.annualRate) / 1200) : 0 };
  });
}

export async function getAccount(ctx: Ctx, id: string): Promise<Account> {
  const found = (await listAccounts(ctx, true)).find((a) => a.id === id);
  if (!found) throw new UserError("No encontramos esa cuenta.");
  return found;
}

export interface AccountInput { name: string; institution: string; annualRate?: number | null; payFromId?: string | null; card?: CardInput | null }
export interface CardInput { limit: number | null; cutDay: number | null; dueDay: number | null }
function cardValues(type: AccountType, card?: CardInput | null) {
  if (type !== "tarjeta" || !card) return [null, null, null];
  for (const d of [card.cutDay, card.dueDay]) if (d !== null && !(Number.isInteger(d) && d >= 1 && d <= 31)) throw new UserError("El día de corte y el de pago van del 1 al 31.");
  return [card.limit, card.cutDay, card.dueDay];
}
function clean(i: AccountInput) {
  const name = i.name.trim();
  if (!name || name.length > 60) throw new UserError("El nombre debe tener entre 1 y 60 caracteres.");
  return { name, institution: i.institution.trim().slice(0, 60) };
}

/** Con qué se puede pagar una deuda: dinero disponible en pesos u otra tarjeta de crédito. */
export async function payingAccount(ctx: Ctx, id: string) {
  const a = await getAccount(ctx, id);
  if (a.archived || a.currency !== "MXN" || !["debito", "efectivo", "ahorro", "tarjeta"].includes(a.type)) throw new UserError("Elige una cuenta en pesos de débito, efectivo o ahorro, o una tarjeta de crédito.");
  return a;
}

/** `balance` siempre positivo o cero en deudas: es lo que se debe. */
export async function createAccount(ctx: Ctx, input: AccountInput & { type: AccountType; currency: Currency; balance: number }) {
  const { name, institution } = clean(input);
  const payFrom = isDebt(input.type) ? input.payFromId || null : null;
  if (payFrom) await payingAccount(ctx, payFrom);
  return inTx(ctx, async ({ db, userId, today }) => {
    const [a] = await db.query<{ id: string }>(
      "insert into accounts (user_id, name, institution, type, currency, annual_rate, pay_from_account_id, credit_limit_cents, cut_day, due_day) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id",
      [userId, name, institution, input.type, input.currency, rateFor(input.type, input.annualRate), payFrom, ...cardValues(input.type, input.card)]);
    await db.query("insert into account_snapshots (user_id, account_id, balance_cents, as_of) values ($1,$2,$3,$4)",
      [userId, a!.id, isDebt(input.type) ? -input.balance : input.balance, today]);
    return a!.id;
  });
}
export async function renameAccount(ctx: Ctx, id: string, input: AccountInput) {
  const { db, userId } = ctx, { name, institution } = clean(input), { type } = await getAccount(ctx, id);
  const payFrom = isDebt(type) ? input.payFromId || null : null;
  if (payFrom === id) throw new UserError("Una deuda no se puede pagar con ella misma.");
  if (payFrom) await payingAccount(ctx, payFrom);
  await db.query("update accounts set name=$3, institution=$4, annual_rate=$5, pay_from_account_id=$6, credit_limit_cents=$7, cut_day=$8, due_day=$9 where id=$1 and user_id=$2", [id, userId, name, institution, rateFor(type, input.annualRate), payFrom, ...cardValues(type, input.card)]);
}
export async function captureBalance(ctx: Ctx, id: string, balance: number) {
  const a = await getAccount(ctx, id);
  await ctx.db.query("insert into account_snapshots (user_id, account_id, balance_cents, as_of) values ($1,$2,$3,$4)",
    [ctx.userId, id, isDebt(a.type) ? -balance : balance, ctx.today]);
}
export async function setAccountArchived(ctx: Ctx, id: string, archived: boolean) {
  const a = await getAccount(ctx, id);
  if (archived) {
    if (a.value !== 0) throw new UserError("Deja la cuenta en cero antes de archivarla, para que tu patrimonio siga cuadrando.");
    const [goal] = await ctx.db.query("select 1 from goals where user_id=$1 and linked_account_id=$2 and deleted_at is null", [ctx.userId, id]);
    if (goal) throw new UserError("Una meta está vinculada a esta cuenta. Elimina la meta primero.");
    const [rec] = await ctx.db.query("select 1 from recurrences where user_id=$1 and $2 in (account_id, to_account_id) and active and (end_date is null or next_date <= end_date)", [ctx.userId, id]);
    if (rec) throw new UserError("Un movimiento programado usa esta cuenta. Páusalo antes de archivarla.");
    await ctx.db.query("update accounts set pay_from_account_id=null where user_id=$1 and pay_from_account_id=$2", [ctx.userId, id]);
  }
  await ctx.db.query("update accounts set archived_at = case when $3 then now() end where id=$1 and user_id=$2", [id, ctx.userId, archived]);
}
export function balanceHistory({ db, userId }: Ctx, id: string) {
  return db.query<{ id: string; balance: number; as_of: ISODate }>(
    "select id, balance_cents as balance, as_of from account_snapshots where user_id=$1 and account_id=$2 order by as_of desc, created_at desc limit 12", [userId, id]);
}

/** Interés mensual de varias cuentas, en pesos; omite las que no tienen tipo de cambio. */
export const monthlyInterestMxn = (list: Account[]) => list.reduce((s, a) => s + (a.value && a.valueMxn !== null ? Math.round(a.monthlyInterest * (a.valueMxn / a.value)) : 0), 0);

export interface NetWorth { liquid: number; goals: number; investments: number; debts: number; total: number; missingRates: Currency[] }

export async function netWorth(ctx: Ctx, accounts?: Account[]): Promise<NetWorth> {
  const list = accounts ?? (await listAccounts(ctx));
  const sum = (f: (a: Account) => boolean) => list.filter(f).reduce((s, a) => s + (a.valueMxn ?? 0), 0);
  // Lo apartado en metas salió de una cuenta (o nunca estuvo en una); lo demás ya está en los saldos.
  const [held] = await ctx.db.query<{ cents: number }>(
    `select (coalesce((select sum(initial_cents) from goals where user_id=$1 and not initial_in_account and linked_account_id is null and created_at < ($2::date + 2) and (deleted_at is null or exists
               (select 1 from movements m where m.from_goal_id=goals.id and m.deleted_at is null))),0)
           + coalesce((select sum(amount_cents) from movements where user_id=$1 and deleted_at is null and goal_id is not null and account_id is not null and date <= $2),0)
           - coalesce((select sum(amount_cents) from movements where user_id=$1 and deleted_at is null and from_goal_id is not null and date <= $2),0))::bigint as cents`,
    [ctx.userId, ctx.today]);
  const liquid = sum((a) => ["debito", "efectivo", "ahorro"].includes(a.type));
  const investments = sum((a) => a.type === "inversion");
  const debts = sum((a) => isDebt(a.type));
  const goals = held!.cents;
  return { liquid, goals, investments, debts, total: liquid + goals + investments + debts,
    missingRates: [...new Set(list.filter((a) => a.valueMxn === null).map((a) => a.currency))] };
}

/** Patrimonio al cierre de los meses anteriores y hoy; omite los meses sin saldos capturados. */
export async function netWorthHistory(ctx: Ctx, months = 5): Promise<{ date: ISODate; total: number }[]> {
  const start = monthStart(ctx.today);
  const dates = [...Array.from({ length: months }, (_, i) => addDays(addMonths(start, i - months + 1), -1)), ctx.today];
  const points = [];
  for (const date of dates) {
    const past = { ...ctx, today: date };
    const accounts = await listAccounts(past, true);
    if (accounts.length) points.push({ date, total: (await netWorth(past, accounts)).total });
  }
  return points;
}
