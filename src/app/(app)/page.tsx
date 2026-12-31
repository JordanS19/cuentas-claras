import Link from "next/link";
import { demoAction } from "@/app/actions";
import { AccountForm } from "@/components/account-form";
import { Gain, Ring, Status, Tube, WorthLine, budgetRest } from "@/components/bits";
import { cardDue } from "@/components/card-line";
import { cashChoices, debtChoices, goalChoices, payingChoices, paymentSources, positionChoices, sourceChoices } from "@/components/choices";
import { GoalForm } from "@/components/goal-form";
import { BudgetForm } from "@/components/budget-form";
import { MovementForm } from "@/components/movement-form";
import { MovementList } from "@/components/movement-list";
import { CaptureForm, TransferForm } from "@/components/quick-forms";
import { ActionButton, Modal } from "@/components/ui";
import { formatDate, formatMonth, monthStart } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { earns, monthlyInterestMxn, netWorth, netWorthHistory } from "@/server/services/accounts";
import { listBudgets } from "@/server/services/budgets";
import { listInvestments } from "@/server/services/investments";
import { listMovements } from "@/server/services/movements";
import { UnassignedNote } from "@/components/unassigned";
import { listUnassigned } from "@/server/services/unassigned";
import { monthSummary } from "@/server/services/summary";
import { getAccounts, getCards, getFormOptions, getGoals, requireCtx } from "@/server/session";

const month = (d: string) => formatMonth(d).split(" ")[0]!.toLowerCase();
export default async function Home() {
  const ctx = await requireCtx(), accounts = await getAccounts();
  const [worth, history, budgets, goals, investments, recent, options, summary, loose] = await Promise.all([netWorth(ctx, accounts), netWorthHistory(ctx), listBudgets(ctx, ctx.today), getGoals(), listInvestments(ctx, accounts), listMovements(ctx, { to: ctx.today }, 3), getFormOptions(), monthSummary(ctx, ctx.today), listUnassigned(ctx)]);
  const spendCats = options.categories.filter((c) => c.type === "gasto"), vouchers = accounts.filter((a) => a.type === "vales");
  if (!accounts.length && !recent.length) return (
    <section className="tile welcome"><h1>Empieza con el dinero que tienes hoy</h1>
      <p>Agrega tu primera cuenta con su saldo actual: débito, efectivo, una tarjeta o una inversión. Desde ahí, cada gasto e ingreso la mantiene al día.</p>
      <div className="inline"><Modal trigger="Agregar cuenta" title="Agregar cuenta"><AccountForm categories={spendCats} /></Modal><ActionButton className="button quiet" action={demoAction} fields={{}}>Cargar datos de ejemplo</ActionButton></div>
      <p>¿Ya tienes un archivo de sesión o un CSV? <Link href="/ajustes">Cárgalo desde Ajustes</Link>.</p></section>
  );
  const first = history[0], change = first && history.length > 1 ? worth.total - first.total : 0;
  const owned = worth.liquid + worth.goals + worth.investments;
  // Ahorro de metas que la persona dijo tener dentro de una cuenta: sigue en Disponible, pero ya tiene destino.
  const reserved = goals.reduce((s, g) => s + (g.initialInAccount && !g.linkedAccountId ? Math.max(0, Math.min(g.initial, g.balance)) : 0), 0);
  const urgent = (await getCards()).filter((c) => c.pending).sort((a, b) => a.pending!.due.localeCompare(b.pending!.due)).slice(0, 3);
  const earned = monthlyInterestMxn(accounts.filter((a) => earns(a.type)));
  const debts = accounts.filter((a) => ["tarjeta", "prestamo"].includes(a.type) && a.value < 0), sources = sourceChoices(accounts);
  const positions = investments.flatMap((a) => a.openPositions.map((p) => ({ ...p, currency: a.currency }))).slice(0, 3);
  const shares = investments.flatMap((a) => { const k = a.value && a.valueMxn ? a.valueMxn / a.value : 0; return [...a.openPositions.map((p) => p.value * k), a.cash * k]; }).filter((x) => x > 0).sort((a, b) => b - a);
  const pesoGain = investments.filter((a) => a.currency === "MXN").reduce((s, a) => s + a.gain, 0);
  return (
    <div className="stack home">
      <div className="mosaic">
        <section className="tile total wide worth" aria-labelledby="hoy">
          <div className="split" style={{ flexWrap: "wrap", alignItems: "flex-end" }}><div><h1 id="hoy" style={{ fontSize: "1.0625rem", letterSpacing: 0 }}>Tu dinero hoy</h1><p className="big xl">{formatMoney(worth.total)}</p></div>
            {change !== 0 && <strong className="hot">{formatMoney(Math.abs(change))} {change > 0 ? "más" : "menos"} que en {month(first!.date)}</strong>}</div>
          {history.length >= 3 ? <WorthLine points={history} /> : <div className="versus foot">{([["Tienes", owned, "income"], ["Debes", -worth.debts, "expense"]] as const).map(([k, v, c]) => <div key={k}><span className="split"><span>{k}</span><strong className="num">{formatMoney(v)}</strong></span><span className="vbar" aria-hidden><i className={c} style={{ width: `${(v / Math.max(1, owned, -worth.debts)) * 100}%` }} /></span></div>)}<small>Con 3 meses de datos verás aquí la gráfica de cómo va cambiando.</small></div>}
          {worth.missingRates.length > 0 && <p className="note warn">Falta sumar tus cuentas en {worth.missingRates.join(" y ")}. <Link href="/cuentas?vista=lista#cambio">Captura el tipo de cambio</Link></p>}
        </section>
        <div className="stack even" style={{ flex: "1 1 19rem" }}>
          <section className="tile peach"><h2>Disponible en cuentas</h2><div className="head"><p className="big">{formatMoney(worth.liquid)}</p>{cashChoices(accounts).length ? <Modal trigger="Actualizar saldo" title="Actualizar saldo" className="button quiet"><CaptureForm kind="saldo" options={cashChoices(accounts)} /></Modal> : <Modal trigger="Agregar cuenta" title="Agregar cuenta" className="button quiet"><AccountForm sources={payingChoices(accounts)} categories={spendCats} /></Modal>}</div><UnassignedNote compact items={loose} accounts={payingChoices(accounts).filter((x) => !x.credit).map((x) => ({ id: x.id, name: x.name, type: accounts.find((a) => a.id === x.id)!.type }))} />{earned > 0 && <small>Genera unos {formatMoney(earned)} al mes</small>}{reserved > 0 && <small>{formatMoney(reserved)} ya están apartados para tus <Link href="/metas">metas</Link>{worth.liquid > reserved && <>; te quedan {formatMoney(worth.liquid - reserved)} libres</>}</small>}{vouchers.map((a) => <small key={a.id}>Aparte, <Link href={`/cuentas/${a.id}`}>{a.name}</Link>: {formatMoney(a.cash)}</small>)}</section>
          <section className="tile dark"><h2>Deudas</h2><div className="head"><p className="big">{formatMoney(-worth.debts)}</p>{debts.length > 0 && <Modal trigger="Anotar pago" title="Anotar pago" className="button quiet"><TransferForm targets={debtChoices(debts)} sources={paymentSources(accounts)} today={ctx.today} ask="¿Cuánto pagaste?" legend="¿Qué pagaste?" submit="Guardar pago" note="Pagar una deuda no es un gasto nuevo: ya lo contaste al comprar." /></Modal>}</div>{urgent.length ? urgent.map((c) => <small key={c.id}><Link href={`/cuentas/${c.id}`}>{c.name}</Link>: {cardDue(c)!.replace(/^[TP]/, (x) => x.toLowerCase())}</small>) : <small>{debts.length ? debts.map((a) => a.name).join(", ") : "No tienes deudas registradas."}</small>}</section>
        </div>
      </div>
      <div className="mosaic">
        <section className="tile goals"><div className="head"><h2><Link href="/metas">Metas</Link></h2>{goals.length ? <Modal trigger="Aportar a una meta" title="Aportar a una meta" className="button quiet"><TransferForm targets={goalChoices(goals)} sources={sources} today={ctx.today} ask="¿Cuánto vas a apartar?" legend="Meta" submit="Guardar aportación" /></Modal> : <Modal trigger="Crear meta" title="Crear meta" className="button quiet"><GoalForm today={ctx.today} /></Modal>}</div>
          {goals.length ? goals.slice(0, 3).map((g) => <div key={g.id} className="goal"><Ring percent={g.percent} /><div className="grow"><Link href={`/metas/${g.id}`}><strong>{g.name}</strong></Link><span className="num">{formatMoney(g.balance)} de {formatMoney(g.target)}</span><span className="inline">{formatDate(g.targetDate)} <Status status={g.status} /></span></div></div>) : <p className="empty">Ponle nombre, monto y fecha a algo que quieras lograr.</p>}</section>
        <section className={`tile wider moves halves${summary.expenses ? "" : " short"}`}>
          <div className="half"><div className="head"><h2><Link href="/movimientos">Últimos movimientos</Link></h2><div className="inline"><Modal trigger="Agregar ingreso" title="Agregar ingreso" className="button quiet"><MovementForm options={options} type="ingreso" /></Modal><Modal trigger="Agregar gasto" title="Agregar gasto"><MovementForm options={options} type="gasto" /></Modal></div></div>
            {recent.length ? <MovementList movements={recent} options={options} /> : <p className="empty">Agrega tu primer gasto o ingreso.</p>}</div>
          <div className="half"><div className="head"><h2><Link href="/movimientos/resumen">Resumen de {month(ctx.today)}</Link></h2>{summary.spentPercent !== null && summary.expenses > 0 && <span className="muted">Gastaste {formatPercent(summary.spentPercent, 0)} de lo que entró</span>}</div>
            {summary.income + summary.expenses > 0 ? <><div className="trio"><div><small>Entró</small><strong className="num">{formatMoney(summary.income)}</strong></div><div><small>Salió</small><strong className="num">{formatMoney(summary.expenses)}</strong></div><div><small>{summary.balance < 0 ? "Te pasaste por" : "Te queda"}</small><strong className="num hot">{formatMoney(Math.abs(summary.balance))}</strong></div></div>
              {summary.expenses > 0 && <><div className="catsplit" aria-hidden>{summary.categories.filter((c) => c.amount > 0).map((c) => <i key={c.id} style={{ flex: `${c.amount} 1 0`, background: c.color }} />)}</div>
                <div className="key">{summary.categories.filter((c) => c.amount > 0).slice(0, 3).map((c) => <span key={c.id}><i style={{ background: c.color }} aria-hidden />{c.name} {formatPercent(c.percent, 0)}</span>)}</div></>}{!summary.expenses && <p className="hint">Aún no anotas gastos este mes. Cuando lo hagas, verás en qué se va tu dinero.</p>}</> : <p className="empty">Agrega tus gastos e ingresos y aquí verás cómo va tu mes.</p>}</div></section>
      </div>
      <div className="mosaic">
        <section className="tile wider budgets"><div className="head"><h2><Link href="/presupuestos">Presupuestos de {month(ctx.today)}</Link></h2><Modal trigger="Crear presupuesto" title="Crear presupuesto" className="button quiet"><BudgetForm month={monthStart(ctx.today)} options={options} taken={budgets.map((b) => b.categoryId)} /></Modal></div>
          {budgets.length ? <div className="tubes">{budgets.slice(0, 5).map((b) => <Link key={b.categoryId} href="/presupuestos"><Tube b={b} />{b.name}<br /><span className={b.remaining < 0 ? "hot num" : "muted num"}>{budgetRest(b)}</span></Link>)}</div> : <p className="empty">Pon un límite a lo que quieras cuidar. Te avisamos al 80% y al 100%.</p>}</section>
        <section className="tile lilac invested"><div className="head"><h2><Link href="/inversiones">Invertido</Link></h2>{positions.length > 0 && <Modal trigger="Actualizar valor" title="Actualizar valor" className="button quiet"><CaptureForm kind="valor" options={positionChoices(investments)} /></Modal>}</div><p className="big">{formatMoney(worth.investments)}</p>
          {shares.length > 0 && <div className="sharebar" aria-hidden>{shares.map((x, i) => <i key={i} style={{ flex: `${x} 1 0` }} />)}</div>}
          {positions.map((p) => <div key={p.id} className="split"><span>{p.instrument}</span><span className="num">{formatMoney(p.value, p.currency)}</span></div>)}
          {investments.length ? pesoGain !== 0 && <strong>Ganancia en pesos: <Gain cents={pesoGain} /></strong> : <p>Agrega tu cuenta de inversión y captura cuánto vale. <Link href="/inversiones">Ir a Inversiones</Link></p>}</section>
      </div>
    </div>
  );
}
