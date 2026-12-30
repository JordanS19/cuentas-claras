import Link from "next/link";
import { demoAction } from "@/app/actions";
import { AccountForm } from "@/components/account-form";
import { BudgetLine, Meter, STATUS_TONE } from "@/components/bits";
import { MovementList } from "@/components/movement-list";
import { ActionButton, Modal } from "@/components/ui";
import { formatDate, formatMonth } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { netWorth } from "@/server/services/accounts";
import { listBudgets } from "@/server/services/budgets";
import { listMovements } from "@/server/services/movements";
import { getAccounts, getFormOptions, getGoals, requireCtx } from "@/server/session";

export default async function Home() {
  const ctx = await requireCtx();
  const accounts = await getAccounts();
  const [worth, budgets, goals, recent, options] = await Promise.all([netWorth(ctx, accounts), listBudgets(ctx, ctx.today), getGoals(), listMovements(ctx, {}, 6), getFormOptions()]);
  if (!accounts.length && !recent.length) return (
    <section className="welcome"><h1>Empieza con el dinero que tienes hoy</h1>
      <p>Agrega tu primera cuenta con su saldo actual: débito, efectivo, una tarjeta o una inversión. Desde ahí, cada gasto e ingreso la mantiene al día.</p>
      <div className="inline"><Modal trigger="Agregar cuenta" title="Agregar cuenta"><AccountForm /></Modal><ActionButton className="button quiet" action={demoAction} fields={{}}>Cargar datos de ejemplo</ActionButton></div></section>
  );
  return (
    <>
      <section className="worth" aria-labelledby="hoy">
        <div><h1 id="hoy">Tu dinero hoy</h1><p>{formatDate(ctx.today, "long")}</p></div>
        <table><tbody>
          <tr><th scope="row"><Link href="/cuentas">Disponible en cuentas</Link></th><td className="num">{formatMoney(worth.liquid)}</td></tr>
          <tr><th scope="row"><Link href="/metas">Apartado en metas</Link></th><td className="num">{formatMoney(worth.goals)}</td></tr>
          <tr><th scope="row"><Link href="/inversiones">Invertido</Link></th><td className="num">{formatMoney(worth.investments)}</td></tr>
          <tr><th scope="row"><Link href="/cuentas">Deudas</Link></th><td className="num">{formatMoney(worth.debts)}</td></tr>
          <tr className="total"><th scope="row">Patrimonio</th><td className="num">{formatMoney(worth.total)}</td></tr>
        </tbody></table>
        {worth.missingRates.length > 0 && <p>Falta sumar tus cuentas en {worth.missingRates.join(" y ")}. <Link href="/cuentas#cambio">Captura el tipo de cambio</Link></p>}
      </section>
      <div className="columns">
        <section><div className="head"><h2>Presupuestos de {formatMonth(ctx.today).split(" ")[0]!.toLowerCase()}</h2><Link href="/presupuestos">Ver todos</Link></div>
          {budgets.length ? <><ul className="rows">{budgets.slice(0, 5).map((b) => <li key={b.categoryId}><BudgetLine b={b} /></li>)}</ul>
            <p className="split sum"><span>Total</span><span className="num">{formatMoney(budgets.reduce((s, b) => s + b.spent, 0))} de {formatMoney(budgets.reduce((s, b) => s + b.limit, 0))}</span></p></>
            : <p className="empty">Pon un límite a las categorías que quieras cuidar. <Link href="/presupuestos">Crear presupuesto</Link></p>}</section>
        <section><div className="head"><h2>Metas</h2><Link href="/metas">Ver todas</Link></div>
          {goals.length ? <ul className="rows">{goals.slice(0, 4).map((g) => <li key={g.id}><div className="grow"><div className="split"><Link href={`/metas/${g.id}`}><strong>{g.name}</strong></Link><span className="num">{formatMoney(g.balance)} de {formatMoney(g.target)}</span></div><Meter percent={g.percent} label={`Avance de ${g.name}`} tone="goal" /><div className="split"><small>{formatPercent(g.percent, 0)}</small><span className={`tag ${STATUS_TONE[g.status]}`}>{g.status}</span></div></div></li>)}</ul>
            : <p className="empty">Dale nombre, monto y fecha a algo que quieras lograr. <Link href="/metas">Crear meta</Link></p>}</section>
      </div>
      <section><div className="head"><h2>Últimos movimientos</h2><Link href="/movimientos">Ver todos</Link></div>
        {recent.length ? <MovementList movements={recent} options={options} /> : <p className="empty">Usa «Registrar» para anotar tu primer gasto.</p>}</section>
    </>
  );
}
