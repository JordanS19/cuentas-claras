import { type ISODate, daysBetween, isISODate } from "@/domain/dates";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";
import { type Account, STALE_DAYS, captureBalance, getAccount, listAccounts } from "./accounts";

export interface Position { id: string; accountId: string; instrument: string; units: number; cost: number; value: number; asOf: ISODate; stale: boolean; gain: number }
export interface InvestmentEvent { id: string; type: "dividendo" | "comision" | "compra" | "venta"; amount: number; date: ISODate; note: string; instrument: string | null }
export interface InvestmentAccount extends Account {
  openPositions: Position[]; contributed: number; dividends: number; fees: number;
  /** Ganancia ya realizada en posiciones vendidas. */
  realized: number;
  unrealized: number;
  /** No incluye aportaciones: depositar dinero no es ganancia. */
  gain: number;
}

export async function listInvestments(ctx: Ctx, accounts?: Account[]): Promise<InvestmentAccount[]> {
  const { db, userId, today } = ctx;
  const accs = (accounts ?? (await listAccounts(ctx))).filter((a) => a.type === "inversion");
  if (!accs.length) return [];
  const positions = await db.query<Omit<Position, "stale" | "gain">>(
    `select distinct on (p.id) p.id, p.account_id as "accountId", p.instrument, p.units, p.cost_cents as cost, v.value_cents as value, v.as_of as "asOf"
       from positions p join position_values v on v.position_id=p.id where p.user_id=$1 and p.closed_on is null order by p.id, v.as_of desc, v.created_at desc`, [userId]);
  const totals = await db.query<{ id: string; dividends: number; fees: number; realized: number; contributed: number }>(
    `select a.id,
       coalesce((select sum(amount_cents) from investment_events e where e.account_id=a.id and e.type='dividendo'),0)::bigint dividends,
       coalesce((select sum(amount_cents) from investment_events e where e.account_id=a.id and e.type='comision'),0)::bigint fees,
       coalesce((select sum(e.amount_cents - p.cost_cents) from investment_events e join positions p on p.id=e.position_id where e.account_id=a.id and e.type='venta'),0)::bigint realized,
       coalesce((select sum(case when m.to_account_id=a.id then coalesce(m.received_cents, m.amount_cents) else -m.amount_cents end) from movements m
          where m.user_id=$1 and m.deleted_at is null and m.type='traspaso' and m.date <= $2 and a.id in (m.account_id, m.to_account_id)),0)::bigint contributed
     from accounts a where a.user_id=$1 and a.type='inversion'`, [userId, today]);
  const byId = new Map(totals.map((t) => [t.id, t]));
  return accs.map((a) => {
    const openPositions = positions.filter((p) => p.accountId === a.id)
      .map((p) => ({ ...p, gain: p.value - p.cost, stale: daysBetween(p.asOf, today) > STALE_DAYS })).sort((x, y) => y.value - x.value);
    const t = byId.get(a.id)!;
    const unrealized = openPositions.reduce((s, p) => s + p.gain, 0);
    return { ...a, openPositions, dividends: t.dividends, fees: t.fees, realized: t.realized, contributed: t.contributed, unrealized, gain: unrealized + t.realized + t.dividends - t.fees };
  });
}

export function listEvents({ db, userId }: Ctx, accountId: string) {
  return db.query<InvestmentEvent>(
    `select e.id, e.type, e.amount_cents as amount, e.date, e.note, p.instrument from investment_events e left join positions p on p.id=e.position_id
      where e.user_id=$1 and e.account_id=$2 order by e.date desc, e.created_at desc limit 50`, [userId, accountId]);
}
export function positionHistory({ db, userId }: Ctx, accountId: string) {
  return db.query<{ positionId: string; value: number; asOf: ISODate }>(
    `select v.position_id as "positionId", v.value_cents as value, v.as_of as "asOf" from position_values v join positions p on p.id=v.position_id
      where p.user_id=$1 and p.account_id=$2 and p.closed_on is null order by v.as_of desc, v.created_at desc`, [userId, accountId]);
}

interface PositionInput { instrument: string; units: number; cost: number }
function clean(i: PositionInput) {
  const instrument = i.instrument.trim();
  if (!instrument || instrument.length > 60) throw new UserError("Escribe el instrumento (máximo 60 caracteres).");
  if (!(i.units > 0) || i.units > 1e11) throw new UserError("Los títulos deben ser mayores que cero.");
  return instrument;
}
async function investmentAccount(ctx: Ctx, id: string) {
  const a = await getAccount(ctx, id);
  if (a.type !== "inversion" || a.archived) throw new UserError("Elige una cuenta de inversión activa.");
  return a;
}

export async function addPosition(ctx: Ctx, accountId: string, i: PositionInput & { value: number; payFromCash: boolean }) {
  const instrument = clean(i);
  await inTx(ctx, async (c) => {
    const account = await investmentAccount(c, accountId);
    if (i.payFromCash && i.cost > account.cash) throw new UserError("El efectivo de la cuenta no alcanza para esta compra. Registra antes la aportación o desmarca la opción.");
    const [p] = await c.db.query<{ id: string }>("insert into positions (user_id, account_id, instrument, units, cost_cents) values ($1,$2,$3,$4,$5) returning id",
      [c.userId, accountId, instrument, i.units, i.cost]);
    await c.db.query("insert into position_values (user_id, position_id, value_cents, as_of) values ($1,$2,$3,$4)", [c.userId, p!.id, i.value, c.today]);
    if (i.payFromCash) await c.db.query("insert into investment_events (user_id, account_id, position_id, type, amount_cents, date) values ($1,$2,$3,'compra',$4,$5)", [c.userId, accountId, p!.id, i.cost, c.today]);
  });
}
async function openPosition({ db, userId }: Ctx, id: string) {
  const [p] = await db.query<{ account_id: string }>("select account_id from positions where id=$1 and user_id=$2 and closed_on is null", [id, userId]);
  if (!p) throw new UserError("No encontramos esa posición.");
  return p;
}
export async function editPosition(ctx: Ctx, id: string, i: PositionInput) {
  const instrument = clean(i);
  await inTx(ctx, async (c) => {
    await openPosition(c, id);
    await c.db.query("update positions set instrument=$3, units=$4, cost_cents=$5 where id=$1 and user_id=$2", [id, c.userId, instrument, i.units, i.cost]);
    await c.db.query("update investment_events set amount_cents=$3 where position_id=$1 and user_id=$2 and type='compra'", [id, c.userId, i.cost]);
  });
}
export async function captureValue(ctx: Ctx, id: string, value: number) {
  await openPosition(ctx, id);
  await ctx.db.query("insert into position_values (user_id, position_id, value_cents, as_of) values ($1,$2,$3,$4)", [ctx.userId, id, value, ctx.today]);
}
export async function sellPosition(ctx: Ctx, id: string, amount: number, date: ISODate) {
  if (!isISODate(date) || date > ctx.today) throw new UserError("La fecha de venta no puede ser futura.");
  await inTx(ctx, async (c) => {
    const p = await openPosition(c, id);
    await c.db.query("update positions set closed_on=$3 where id=$1 and user_id=$2", [id, c.userId, date]);
    await c.db.query("insert into investment_events (user_id, account_id, position_id, type, amount_cents, date) values ($1,$2,$3,'venta',$4,$5)", [c.userId, p.account_id, id, amount, date]);
  });
}
/** Para corregir una captura; deshace también su compra. */
export async function deletePosition({ db, userId }: Ctx, id: string) {
  await db.query("delete from positions where id=$1 and user_id=$2", [id, userId]);
}
/**
 * Pasa a débito o ahorro una cuenta cuyo dinero se puede usar cuando sea. Cierra sus posiciones a su último
 * valor para que todo quede en el saldo; el patrimonio no cambia.
 */
export async function makeAvailable(ctx: Ctx, id: string, type: "debito" | "ahorro", annualRate: number | null) {
  await inTx(ctx, async (c) => {
    const account = await investmentAccount(c, id);
    const [goal] = await c.db.query("select 1 from goals where user_id=$1 and linked_account_id=$2 and deleted_at is null", [c.userId, id]);
    if (goal) throw new UserError("Una meta está vinculada a esta cuenta. Elimina la meta primero o deja la cuenta como inversión.");
    const [current] = await listInvestments(c, [account]);
    for (const p of current!.openPositions) await sellPosition(c, p.id, p.value, c.today);
    await c.db.query("update accounts set type=$3, annual_rate=$4 where id=$1 and user_id=$2", [id, c.userId, type, annualRate || null]);
    await captureBalance(c, id, current!.value); // Para que el historial de saldos muestre el total.
  });
}
export async function addEvent(ctx: Ctx, accountId: string, i: { type: "dividendo" | "comision"; amount: number; date: ISODate; note: string }) {
  if (!isISODate(i.date) || i.date > ctx.today) throw new UserError("La fecha no puede ser futura.");
  await investmentAccount(ctx, accountId);
  await ctx.db.query("insert into investment_events (user_id, account_id, type, amount_cents, date, note) values ($1,$2,$3,$4,$5,$6)", [ctx.userId, accountId, i.type, i.amount, i.date, i.note.trim().slice(0, 200)]);
}
export async function deleteEvent({ db, userId }: Ctx, id: string) {
  await db.query("delete from investment_events where id=$1 and user_id=$2 and type in ('dividendo','comision')", [id, userId]);
}
