import Link from "next/link";
import { Meter, Title } from "@/components/bits";
import { MovementForm } from "@/components/movement-form";
import { MovementList } from "@/components/movement-list";
import { MonthBars, MovementViews, change, monthName } from "@/components/summary-bits";
import { Modal } from "@/components/ui";
import { addMonths, formatDate, formatMonth, monthStart } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { firstMonth, monthEnd, monthSummary, monthlyTotals } from "@/server/services/summary";
import { getFormOptions, requireCtx } from "@/server/session";

export const metadata = { title: "Resumen del mes" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams, ctx = await requireCtx(), now = monthStart(ctx.today), start = await firstMonth(ctx);
  const asked = typeof raw.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.mes) ? `${raw.mes}-01` : now;
  const month = asked > now ? now : asked < start ? start : asked, span = raw.meses === "12" ? 12 : 6;
  const link = (m: string, n = span) => `/movimientos/resumen?mes=${m.slice(0, 7)}${n === 12 ? "&meses=12" : ""}`;
  // La gráfica termina hoy mientras el mes elegido quepa en ella; así se puede ir y volver.
  const last = month > addMonths(now, -span) ? now : month, earliest = addMonths(last, 1 - span);
  const near = [-2, -1, 0, 1, 2].map((k) => addMonths(month, k)).filter((m) => m >= start && m <= now);
  const strip = near.sort((a, b) => a.localeCompare(b));
  const [s, bars, amounts, options] = await Promise.all([monthSummary(ctx, month), monthlyTotals(ctx, earliest < start ? start : earliest, last), monthlyTotals(ctx, strip[0]!, strip.at(-1)!), getFormOptions()]);
  const name = monthName(month), p = s.previous, until = p.to !== monthEnd(p.month) ? `al ${Number(p.to.slice(8))} de ${monthName(p.month)}` : `en ${monthName(p.month)}`;
  const detail = (id: string) => `/movimientos?${new URLSearchParams({ desde: s.from, hasta: s.to, tipo: "gasto", categoria: id, ...(s.vouchers ? { vales: "no" } : {}) })}`;
  const saved = s.toGoals !== 0 || s.toInvestments !== 0 || s.toLoans !== 0;
  const aside = [["Metas", s.toGoals], ["Inversiones", s.toInvestments], ["Pagos de préstamos", s.toLoans]] as const;
  const tall = strip.length > 1 || start < now;
  return (
    <>
      <Title title={`Resumen de ${formatMonth(month).toLowerCase()}`} actions={<Modal trigger="Agregar gasto" title="Agregar gasto"><MovementForm options={options} type="gasto" date={s.open ? undefined : s.to} /></Modal>}>{s.open ? "Va hasta hoy." : "Mes completo."}</Title>
      <MovementViews current="resumen" />
      {tall && <nav className="months" aria-label="Mes">
        {month > start && <Link className="button quiet" href={link(addMonths(month, -1))} scroll={false} aria-label={`Mes anterior, ${formatMonth(addMonths(month, -1)).toLowerCase()}`}>‹</Link>}
        {strip.map((m) => <Link key={m} className={`month${Math.abs(strip.indexOf(m) - strip.indexOf(month)) > 1 ? " far" : ""}`} href={link(m)} scroll={false} aria-current={m === month ? "true" : undefined}><strong><span className="full">{formatMonth(m).split(" ")[0]}</span><span className="short">{formatMonth(m).slice(0, 3)}</span>{m.slice(0, 4) !== now.slice(0, 4) && <span>{" "}{m.slice(0, 4)}</span>}</strong><small>Gastaste {formatMoney(amounts.find((a) => a.month === m)!.expenses).replace(/\.\d\d$/, "")}</small></Link>)}
        {month < now && <Link className="button quiet" href={link(addMonths(month, 1))} scroll={false} aria-label={`Mes siguiente, ${formatMonth(addMonths(month, 1)).toLowerCase()}`}>›</Link>}
      </nav>}
      {!s.any ? <section className="tile"><h2>No hay movimientos en {name}</h2><p>Agrega tu primer gasto y aquí verás en qué se fue tu dinero.</p><div><Modal trigger={`Agregar gasto de ${name}`} title="Agregar gasto" className="button quiet"><MovementForm options={options} type="gasto" date={s.open ? undefined : s.to} /></Modal></div></section> : <>
        <div className="mosaic">
          <section className="tile total wide" style={{ justifyContent: "space-between" }}><h2>{s.balance >= 0 ? (s.open ? "Te queda del mes" : "Te quedó del mes") : "Gastaste más de lo que entró"}</h2><p className="big xl">{formatMoney(Math.abs(s.balance))}</p>
            {s.spentPercent !== null ? <><Meter percent={s.spentPercent} label="Parte del ingreso que gastaste" tone={s.spentPercent > 100 ? "thick over" : "thick"} /><span>Gastaste {formatPercent(s.spentPercent, 0)} de lo que entró</span></> : <span>No registraste ingresos en {name}.</span>}</section>
          <div className="stack even" style={{ flex: "1 1 19rem" }}>
            <section className="tile"><h2>Ingresos</h2><p className="big">{formatMoney(s.income)}</p><small>{p.any ? `${change(s.income, p.income)} que ${until}` : `Sin datos de ${monthName(p.month)} para comparar`}</small></section>
            <section className="tile peach"><h2>Gastos</h2><p className="big">{formatMoney(s.expenses)}</p><small>{p.any ? `${change(s.expenses, p.expenses)} que ${until}` : `Sin datos de ${monthName(p.month)} para comparar`}</small></section>
          </div>
        </div>
        <div className="mosaic">
          <section className="tile wider"><h2>En qué gastaste</h2>
            {s.categories.length ? <div>{s.categories.map((c) => <Link key={c.id} className="mrow cat" href={detail(c.id)}><span className="swatch" style={{ background: c.color }} aria-hidden /><span className="grow"><span className="split"><strong>{c.name}</strong><span className="num">{formatMoney(c.amount)}</span></span><span className="catbar" aria-hidden><i style={{ width: `${c.percent}%` }} /></span><span className="split"><small>{formatPercent(c.percent, 0)} de tus gastos</small>{p.any && <small>{c.previous ? `${change(c.amount, c.previous)} que ${until}` : `Nada ${until}`}</small>}</span></span></Link>)}</div> : <p className="empty">No registraste gastos en {name}.</p>}
            {s.vouchers > 0 && <p className="hint">Aparte, pagaste {formatMoney(s.vouchers)} con vales. No se incluyen aquí porque no salen de tu dinero, aunque sí cuentan en tus presupuestos.</p>}</section>
          <div className="stack" style={{ flex: "1 1 20rem" }}>
            <section className="tile lilac"><h2>Metas e inversiones</h2>
              {saved ? <>{aside.filter(([, v]) => v !== 0).map(([k, v]) => <div key={k} className="split"><span>{v < 0 ? `Retiraste de ${k.toLowerCase()}` : k}</span><strong className="num">{formatMoney(Math.abs(v))}</strong></div>)}
                <div className="split"><strong>{s.left >= 0 ? "Sin destinar" : "Salió de lo que ya tenías"}</strong><strong className="num">{formatMoney(Math.abs(s.left))}</strong></div><small>No son gastos: es dinero que apartaste{s.toLoans ? " o usaste para bajar deuda" : ""}.</small></>
                : <p>No apartaste dinero en {name}. {s.balance > 0 && <Link href="/metas">Aporta a una meta</Link>}</p>}</section>
            <section className="tile"><h2>Tus 5 gastos más grandes</h2>{s.top.length ? <MovementList movements={s.top} options={options} /> : <p className="empty">Aún no hay gastos.</p>}</section>
          </div>
        </div>
      </>}
      {bars.length > 1 ? <section className="tile"><div className="head"><h2>Ingresos y gastos por mes</h2><nav className="inline" aria-label="Periodo de la gráfica">{[6, 12].map((n) => <Link key={n} className="chip" href={link(month, n)} scroll={false} aria-current={n === span ? "true" : undefined}>{n} meses</Link>)}</nav></div><MonthBars data={bars} current={month} href={link} /></section>
        : s.any && <p className="hint">Con otro mes de movimientos verás aquí la gráfica de cómo van tus ingresos y gastos. El primero que tienes es {formatDate(start, "long").replace(/^\d+ de /, "")}.</p>}
    </>
  );
}
