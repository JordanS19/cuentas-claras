import Link from "next/link";
import { assignAccountAction, deleteRecurrenceAction, toggleRecurrenceAction } from "@/app/actions";
import { Title } from "@/components/bits";
import { Calendar, type Cell, type CellItem } from "@/components/calendar";
import { EditOccurrence } from "@/components/occurrence-form";
import { RecurrenceForm } from "@/components/recurrence-form";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { addDays, addMonths, formatDate, formatMonth, isISODate, monthStart, occurrencesLeft } from "@/domain/dates";
import { dayInMonth } from "@/domain/cards";
import { formatMoney } from "@/domain/money";
import { type ForecastItem, forecast, lowestPoint } from "@/server/services/forecast";
import { listMovements } from "@/server/services/movements";
import { type Override, type Recurrence, hasEnded, listOverrides, listRecurrences, recurrenceName } from "@/server/services/recurrences";
import { getAccounts, getCards, getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Movimientos programados" };
const EVERY = { semanal: "cada semana", quincenal: "cada quincena", mensual: "cada mes", anual: "cada año" };
const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const signed = (c: number) => `${c > 0 ? "+" : ""}${formatMoney(c)}`;
function ends(r: Recurrence, changes: Override[]) {
  if (!r.endDate) return "";
  if (hasEnded(r)) return `Terminó el ${formatDate(r.endDate)}`;
  const left = occurrencesLeft(r.nextDate, r.endDate, r.frequency, r.anchorDay) - changes.filter((o) => o.skipped && o.date >= r.nextDate && o.date <= r.endDate!).length;
  return `Hasta el ${formatDate(r.endDate)}, ${left === 1 ? "queda 1 vez" : `quedan ${left} veces`}`;
}
function upcoming(r: Recurrence, changes: Override[]) {
  if (!r.active) return "Pausado";
  const c = changes.find((o) => o.date === r.nextDate);
  return `Próximo: ${formatDate(r.nextDate)}${c?.skipped ? ", no ocurre esa vez" : c?.amount ? `, por ${formatMoney(c.amount)}` : ""}`;
}
function cellItem(i: ForecastItem, skipped = false): CellItem {
  const o = i.occurrence, notes = [i.card && `Fecha límite. ${i.card.closed ? `Tu adeudo del corte del ${formatDate(i.card.cut)}` : `Lo que llevas para el corte del ${formatDate(i.card.cut)}`}. No se registra solo`, o?.changed && !skipped && "Cambiado solo esta vez", i.account === null && (i.card ? "Elige en Editar con qué cuenta la pagas" : "Sin cuenta"), i.voucher && !skipped && `Con ${i.account}: no cambia tu disponible`, !i.effect && !i.voucher && !skipped && i.amount < 0 && i.account && `Con ${i.account}: no baja tu disponible hasta que lo pagues`].filter(Boolean);
  return { title: i.title, amount: signed(i.amount), positive: i.amount > 0, note: notes.join(". "), movement: i.movement ?? null, cardId: i.card?.id ?? null,
    occurrence: o ? { id: o.recurrenceId, date: i.date, day: formatDate(i.date), title: i.title, cents: Math.abs(i.amount) || o.base, base: o.base, changed: o.changed, skipped } : null };
}
export default async function Page({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const ctx = await requireCtx(), { mes } = await searchParams, now = monthStart(ctx.today), horizon = addMonths(now, 24);
  const month = typeof mes === "string" && isISODate(`${mes}-01`) && `${mes}-01` >= addMonths(now, -24) && `${mes}-01` <= horizon ? `${mes}-01` : now;
  const first = addDays(month, -weekday(month)), end = addDays(addMonths(month, 1), -1), last = addDays(end, 6 - weekday(end));
  const soon = addDays(ctx.today, 31), until = last > soon ? last : soon;
  const [items, changes, options, ahead, past] = await Promise.all([listRecurrences(ctx), listOverrides(ctx), getFormOptions(), forecast(ctx, until, await getAccounts()), first <= ctx.today ? listMovements(ctx, { from: first, to: last < ctx.today ? last : ctx.today }, 5_000) : []]);
  const low = lowestPoint({ ...ahead, items: ahead.items.filter((i) => i.date <= soon) });
  const status = await getCards(), cardAccounts = (await getAccounts()).filter((a) => a.type === "tarjeta");
  const marksOn = (d: string) => cardAccounts.flatMap((a) => {
    const pending = status.find((c) => c.id === a.id)?.pending;
    const charged = ahead.items.some((i) => i.card?.id === a.id && i.date === d);
    return [...(a.cutDay && dayInMonth(a.cutDay, d) === d ? [`Corte de ${a.name}`] : []), ...(!charged && a.dueDay && dayInMonth(a.dueDay, d) === d ? [`Límite de pago de ${a.name}${pending?.due === d ? `: ${formatMoney(pending.amount)}` : ""}`] : [])];
  });
  const cells: Cell[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const isPast = d < ctx.today, done = past.filter((m) => m.date === d), sum = (type: string) => done.reduce((s, m) => s + (m.type === type ? m.amount : 0), 0), spent = sum("gasto"), got = sum("ingreso"), balance = ahead.balanceOn(d);
    cells.push({ date: d, day: `${Number(d.slice(8))}${d === ctx.today ? " hoy" : ""}`, title: formatDate(d, "long"), out: d.slice(0, 7) !== month.slice(0, 7), past: isPast, today: d === ctx.today, low: low !== null && d >= low.date && d <= soon && balance === low.balance,
      items: ahead.items.filter((i) => i.date === d).map((i) => cellItem(i)), skipped: ahead.skipped.filter((i) => i.date === d).map((i) => cellItem(i, true)), done, marks: marksOn(d),
      summary: [...(got ? [`Recibiste ${formatMoney(got)}`] : []), ...(spent ? [`Gastaste ${formatMoney(spent)}`] : [])], opening: formatMoney(ahead.balanceOn(addDays(d, -1))), balance: isPast ? null : formatMoney(balance) });
  }
  const agenda = [...ahead.items.map((i) => ({ ...i, off: false })), ...ahead.skipped.map((i) => ({ ...i, off: true }))].filter((i) => i.date >= month && i.date <= end).sort((a, b) => a.date.localeCompare(b.date));
  const loose = items.filter((r) => r.active && !hasEnded(r) && !r.accountId), usable = options.accounts.filter((a) => a.currency === "MXN" && a.type !== "inversion" && a.type !== "vales");
  const selected = Math.max(0, cells.findIndex((c) => (month === now ? c.date === ctx.today : c.date === (agenda[0]?.date ?? month))));
  const link = (m: string) => `/programados?mes=${m.slice(0, 7)}`;
  return (
    <>
      <Link className="back" href="/movimientos">Volver a Movimientos</Link>
      <Title title={low ? `Tu punto más bajo será el ${formatDate(low.date, "long").replace(/ de \d{4}$/, "")}, con ${formatMoney(low.balance)}` : "Movimientos programados"} actions={<Modal trigger="Programar movimiento" title="Programar movimiento"><RecurrenceForm options={options} /></Modal>}>{low ? "En los próximos 31 días, sin contar tus gastos del día a día." : "Lo que programes se registra solo en su fecha, y aquí ves cuánto tendrás cada día."}</Title>
      {loose.length > 0 && <div className="note warn"><div className="head"><span>{loose.map((r) => recurrenceName(r)).join(", ")}: {loose.length === 1 ? "no tiene" : "no tienen"} cuenta. Se {loose.length === 1 ? "cuenta" : "cuentan"} en la proyección, pero al llegar la fecha no {loose.length === 1 ? "moverá" : "moverán"} ningún saldo.</span>
        {usable.length > 0 && <Modal trigger="Asignar cuenta" title="Asignar cuenta" className="button quiet"><ActionForm action={assignAccountAction} submit="Asignar cuenta"><p>Se usa desde la próxima fecha en: {loose.map((r) => recurrenceName(r)).join(", ")}. Lo ya registrado no cambia.</p><label>Cuenta<select name="accountId" required>{usable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></ActionForm></Modal>}</div></div>}
      <nav className="inline" aria-label="Mes">{month > addMonths(now, -24) && <Link className="button quiet" href={link(addMonths(month, -1))}>{formatMonth(addMonths(month, -1))}</Link>}<strong style={{ padding: "0 .75rem" }}>{formatMonth(month)}</strong>{month < horizon && <Link className="button quiet" href={link(addMonths(month, 1))}>{formatMonth(addMonths(month, 1))}</Link>}</nav>
      <Calendar key={month} cells={cells} options={options} initial={selected} />
      <ul className="rows agenda" aria-label={`Agenda de ${formatMonth(month).toLowerCase()}`}>
        {cells.filter((c) => !c.out && c.marks.length).map((c) => <li key={`m${c.date}`} style={{ order: Number(c.date.slice(8)) }}><strong>{["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"][weekday(c.date)]}<br /><small>{formatDate(c.date).replace(/ \d{4}$/, "")}</small></strong><span>{c.marks.join(". ")}</span></li>)}
        {agenda.map((i, k) => <li key={k} className={low?.date === i.date ? "low" : ""} style={{ order: Number(i.date.slice(8)) }}><strong>{["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"][weekday(i.date)]}<br /><small>{formatDate(i.date).replace(/ \d{4}$/, "")}</small></strong><span>{i.title}<br />{i.off ? <small>Esta vez no ocurre</small> : <strong className={`num ${i.amount > 0 ? "" : "hot"}`}>{signed(i.amount)}</strong>}{cellItem(i, i.off).note && <small>{cellItem(i, i.off).note}</small>}{i.occurrence && <EditOccurrence key={`${i.occurrence.recurrenceId}${i.date}${i.off}`} o={cellItem(i, i.off).occurrence!} />}{i.card && <Link href={`/cuentas/${i.card.id}`}>Ver tarjeta</Link>}</span><strong className="num">{formatMoney(ahead.balanceOn(i.date))}</strong></li>)}
        {!agenda.length && !cells.some((c) => !c.out && c.marks.length) && <li style={{ display: "block" }}>No hay nada programado en este mes.</li>}
      </ul>
      <p className="hint">El saldo es lo que tendrás en débito, efectivo y ahorro al terminar el día: lo del día anterior, más ingresos, menos gastos. Un cargo a tu tarjeta cuenta hasta que la pagas: en su fecha límite suponemos que liquidas el corte, salvo que ya hayas programado un pago.</p>
      <section><h2>Todo lo que se repite</h2>
        {items.length ? <ul className="rows">{items.map((r) => <li key={r.id}>
          <div className="grow"><strong>{recurrenceName(r)}</strong><small>{r.category ?? "Pago de deuda"}, {EVERY[r.frequency]}{r.type === "traspaso" ? `, de ${r.account} a ${r.toAccount}` : r.account ? `, ${r.account}` : ""}</small></div>
          <div className="end"><strong className={r.type === "ingreso" ? "num positive" : "num"}>{r.type === "ingreso" ? "+" : "−"}{formatMoney(r.amount)}</strong>{!hasEnded(r) && <small>{upcoming(r, changes.filter((o) => o.recurrenceId === r.id))}</small>}{r.endDate && <small>{ends(r, changes.filter((o) => o.recurrenceId === r.id))}</small>}</div>
          <div className="actions"><Modal trigger="Editar" title="Editar programado" className="link" label={`Editar ${recurrenceName(r)}`}><RecurrenceForm options={options} r={r} /></Modal>{!hasEnded(r) && <ActionButton action={toggleRecurrenceAction} fields={{ id: r.id, active: String(!r.active) }}>{r.active ? "Pausar" : "Reanudar"}</ActionButton>}<ActionButton action={deleteRecurrenceAction} fields={{ id: r.id }} confirm="¿Eliminar este programado? Los movimientos ya registrados se conservan.">Eliminar</ActionButton></div>
        </li>)}</ul> : <p className="empty">Programa tu renta, suscripciones o sueldo para no capturarlos cada vez.</p>}</section>
    </>
  );
}
