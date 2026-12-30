import Link from "next/link";
import { removeBudgetAction } from "@/app/actions";
import { Meter, Title, Tube } from "@/components/bits";
import { BudgetForm } from "@/components/budget-form";
import { ActionButton, Modal } from "@/components/ui";
import { addDays, addMonths, formatMonth, isISODate, monthStart } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { listBudgets, spendingWithoutBudget } from "@/server/services/budgets";
import { getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Presupuestos" };
export default async function Page({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const ctx = await requireCtx(), now = monthStart(ctx.today), { mes } = await searchParams;
  const month = typeof mes === "string" && isISODate(`${mes}-01`) && `${mes}-01` <= now ? `${mes}-01` : now, open = month === now;
  const [budgets, options, loose] = await Promise.all([listBudgets(ctx, month), getFormOptions(), spendingWithoutBudget(ctx, month)]);
  const spent = budgets.reduce((s, b) => s + b.spent, 0), limit = budgets.reduce((s, b) => s + b.limit, 0), left = limit - spent;
  const link = (m: string) => `/presupuestos?mes=${m.slice(0, 7)}`, detail = (id: string) => `/movimientos?categoria=${id}&desde=${month}&hasta=${addDays(addMonths(month, 1), -1)}`;
  return (
    <>
      <Title title="Presupuestos" actions={open && <Modal trigger="Crear presupuesto" title="Crear presupuesto"><BudgetForm options={options} taken={budgets.map((b) => b.categoryId)} /></Modal>}>Tú pones el límite. Te avisamos al 80% y al 100%, y nunca bloqueamos un gasto.</Title>
      <section className="tile lilac"><div className="head"><div><h2>{formatMonth(month)}</h2>{budgets.length ? <><p className="big">{left < 0 ? `Te pasaste por ${formatMoney(-left)}` : `${open ? "Te quedan" : "Te sobraron"} ${formatMoney(left)}`}</p><span>Gastaste <span className="num">{formatMoney(spent)}</span> de <span className="num">{formatMoney(limit)}</span></span></> : <p>{open ? "Pon un límite mensual a lo que quieras cuidar." : "Ese mes no tuvo presupuestos."}</p>}</div>
        <nav className="inline" aria-label="Mes"><Link className="button quiet" href={link(addMonths(month, -1))}>{formatMonth(addMonths(month, -1)).split(" ")[0]}</Link>{!open && <Link className="button quiet" href={link(addMonths(month, 1))}>{formatMonth(addMonths(month, 1)).split(" ")[0]}</Link>}</nav></div>
        {budgets.length > 0 && <Meter percent={(spent / limit) * 100} label="Total usado" tone={left < 0 ? "thick over" : "thick"} />}</section>
      {budgets.length > 0 && <div className="cards">{budgets.map((b) => <section key={b.categoryId} className="bcard"><Tube b={b} /><div><div><h2>{b.name}</h2><p className={`rest ${b.remaining < 0 ? "hot" : ""}`}>{b.remaining < 0 ? `${formatMoney(-b.remaining)} de más` : `${open ? "Quedan" : "Sobraron"} ${formatMoney(b.remaining)}`}</p><span className="muted">{formatMoney(b.spent)} de {formatMoney(b.limit)}</span></div>
        <div className="actions"><Link className="link" href={detail(b.categoryId)}>Ver gastos</Link>{open && <><Modal trigger="Cambiar límite" title={`Límite de ${b.name}`} className="link" label={`Cambiar límite de ${b.name}`}><BudgetForm category={b.categoryId} limit={b.limit} /></Modal><ActionButton action={removeBudgetAction} fields={{ categoryId: b.categoryId }} label={`Quitar presupuesto de ${b.name}`}>Quitar</ActionButton></>}</div></div></section>)}</div>}
      {loose.length > 0 && <section className="tile dark"><h2>Sin límite {open ? "este mes" : "ese mes"}</h2><ul className="rows">{loose.map((c) => <li key={c.categoryId}><div className="grow"><Link href={detail(c.categoryId)}><strong>{c.name}</strong></Link><span className="muted">Gastaste {formatMoney(c.spent)}</span></div>{open && <Modal trigger="Poner límite" title={`Límite de ${c.name}`} className="button quiet" label={`Poner límite a ${c.name}`}><BudgetForm category={c.categoryId} /></Modal>}</li>)}</ul></section>}
    </>
  );
}
