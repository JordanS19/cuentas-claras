import Link from "next/link";
import { removeBudgetAction } from "@/app/actions";
import { Meter, Title, Tube } from "@/components/bits";
import { BudgetForm } from "@/components/budget-form";
import { ActionButton, Modal } from "@/components/ui";
import { addDays, addMonths, formatMonth, isISODate, monthStart } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { BUDGET_AHEAD, listBudgets, spendingWithoutBudget } from "@/server/services/budgets";
import { getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Presupuestos" };
export default async function Page({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const ctx = await requireCtx(), now = monthStart(ctx.today), { mes } = await searchParams;
  const month = typeof mes === "string" && isISODate(`${mes}-01`) && `${mes}-01` >= addMonths(now, -60) && `${mes}-01` <= addMonths(now, BUDGET_AHEAD) ? `${mes}-01` : now, open = month === now, ahead = month > now, editable = open || ahead;
  const strip = [-2, -1, 0, 1, 2, 3].map((k) => addMonths(month, k)).filter((m) => m <= addMonths(now, BUDGET_AHEAD));
  const totals = await Promise.all(strip.map(async (m) => { const list = await listBudgets(ctx, m), total = list.reduce((s, b) => s + b.limit, 0); return !total ? "Sin límite" : m > now ? formatMoney(total).replace(/\.\d\d$/, "") : `${formatPercent((list.reduce((s, b) => s + b.spent, 0) / total) * 100, 0)} usado`; }));
  const [budgets, options, loose] = await Promise.all([listBudgets(ctx, month), getFormOptions(), spendingWithoutBudget(ctx, month)]);
  const spent = budgets.reduce((s, b) => s + b.spent, 0), limit = budgets.reduce((s, b) => s + b.limit, 0), left = limit - spent;
  const name = formatMonth(month).toLowerCase(), later = editable && addMonths(month, 1) <= addMonths(now, BUDGET_AHEAD);
  const link = (m: string) => `/presupuestos?mes=${m.slice(0, 7)}`, detail = (id: string) => `/movimientos?categoria=${id}&desde=${month}&hasta=${addDays(addMonths(month, 1), -1)}`;
  return (
    <>
      <Title title="Presupuestos" actions={editable && <Modal trigger="Crear presupuesto" title="Crear presupuesto"><BudgetForm month={month} options={options} taken={budgets.map((b) => b.categoryId)} /></Modal>}>Tú pones el límite. Te avisamos al 80% y al 100%, y nunca bloqueamos un gasto.</Title>
      <nav className="months" aria-label="Mes">
        <Link className="button quiet" href={link(addMonths(month, -1))} scroll={false} aria-label={`Mes anterior, ${formatMonth(addMonths(month, -1)).toLowerCase()}`}>‹</Link>
        {strip.map((m, i) => <Link key={m} className={`month${Math.abs(i - 2) > 1 ? " far" : ""}`} href={link(m)} scroll={false} aria-current={m === month ? "true" : undefined}><strong><span className="full">{formatMonth(m).split(" ")[0]}</span><span className="short">{formatMonth(m).slice(0, 3)}</span>{m.slice(0, 4) !== now.slice(0, 4) && <span>{" "}{m.slice(0, 4)}</span>}</strong><small>{m === now ? `Hoy, ${totals[i]!.toLowerCase()}` : totals[i]}</small></Link>)}
        {later || !editable ? <Link className="button quiet" href={link(addMonths(month, 1))} scroll={false} aria-label={`Mes siguiente, ${formatMonth(addMonths(month, 1)).toLowerCase()}`}>›</Link> : null}
      </nav>
      {!open && <div><Link href="/presupuestos" scroll={false}>Volver a este mes</Link></div>}
      <section className="tile lilac"><h2>{formatMonth(month)}</h2>{budgets.length ? <><p className="big">{ahead ? `Podrás gastar ${formatMoney(limit)}` : left < 0 ? `Te pasaste por ${formatMoney(-left)}` : `${open ? "Te quedan" : "Te sobraron"} ${formatMoney(left)}`}</p><span>{ahead ? <>Tus límites se repiten solos. Lo que cambies aquí no afecta los meses anteriores.{spent > 0 && ` Ya tienes ${formatMoney(spent)} anotados.`}</> : <>Gastaste <span className="num">{formatMoney(spent)}</span> de <span className="num">{formatMoney(limit)}</span></>}</span></> : <p>{editable ? "Pon un límite a lo que quieras cuidar. Puede repetirse cada mes o ser solo para este." : "Ese mes no tuvo presupuestos."}</p>}
        {budgets.length > 0 && !ahead && <Meter percent={(spent / limit) * 100} label="Total usado" tone={left < 0 ? "thick over" : "thick"} />}</section>
      {budgets.length > 0 && <div className="cards">{budgets.map((b) => <section key={b.categoryId} className="bcard"><Tube b={b} /><div><div><h2>{b.name}</h2><p className={`rest ${b.remaining < 0 ? "hot" : ""}`}>{b.remaining < 0 ? `${formatMoney(-b.remaining)} de más` : `${editable ? "Quedan" : "Sobraron"} ${formatMoney(b.remaining)}`}</p><span className="muted">{formatMoney(b.spent)} de {formatMoney(b.limit)}<br />{b.single ? `Solo ${name}` : b.until ? `Hasta ${formatMonth(b.until).toLowerCase()}` : "Se repite cada mes"}</span></div>
        <div className="actions"><Link className="link" href={detail(b.categoryId)}>Ver gastos</Link>{editable && <><Modal trigger="Cambiar límite" title={`Límite de ${b.name}`} className="link" label={`Cambiar límite de ${b.name}`}><BudgetForm month={month} category={b.categoryId} limit={b.limit} single={b.single} /></Modal>
          <Modal trigger="Quitar" title={`Quitar límite de ${b.name}`} className="link" label={`Quitar presupuesto de ${b.name}`}><p>Tus gastos no se borran y los meses anteriores conservan su límite.</p><div className="stack"><ActionButton className="button" action={removeBudgetAction} fields={{ categoryId: b.categoryId, month, scope: "siempre" }}>{`Desde ${name} en adelante`}</ActionButton><ActionButton className="button quiet" action={removeBudgetAction} fields={{ categoryId: b.categoryId, month, scope: "mes" }}>{`Solo ${name}`}</ActionButton></div></Modal></>}</div></div></section>)}</div>}
      {loose.length > 0 && <section className="tile dark"><h2>Sin límite en {name}</h2><ul className="rows">{loose.map((c) => <li key={c.categoryId}><div className="grow"><Link href={detail(c.categoryId)}><strong>{c.name}</strong></Link><span className="muted">Gastaste {formatMoney(c.spent)}</span></div>{editable && <Modal trigger="Poner límite" title={`Límite de ${c.name}`} className="button quiet" label={`Poner límite a ${c.name}`}><BudgetForm month={month} category={c.categoryId} /></Modal>}</li>)}</ul></section>}
    </>
  );
}
