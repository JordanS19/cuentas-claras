import Link from "next/link";
import { removeBudgetAction, setBudgetAction } from "@/app/actions";
import { BudgetLine } from "@/components/bits";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { addMonths, formatMonth, isISODate, monthStart } from "@/domain/dates";
import { centsToInput, formatMoney } from "@/domain/money";
import { listBudgets } from "@/server/services/budgets";
import { getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Presupuestos" };
export default async function Page({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const ctx = await requireCtx(), now = monthStart(ctx.today), { mes } = await searchParams;
  const month = typeof mes === "string" && isISODate(`${mes}-01`) && `${mes}-01` <= now ? `${mes}-01` : now, editable = month === now;
  const [budgets, options] = await Promise.all([listBudgets(ctx, month), getFormOptions()]);
  const free = options.categories.filter((c) => c.type === "gasto" && !budgets.some((b) => b.categoryId === c.id));
  const spent = budgets.reduce((s, b) => s + b.spent, 0), limit = budgets.reduce((s, b) => s + b.limit, 0);
  const link = (m: string) => `/presupuestos?mes=${m.slice(0, 7)}`;
  return (
    <><div className="head page"><h1>Presupuestos</h1>{editable && free.length > 0 && <Modal trigger="Agregar presupuesto" title="Agregar presupuesto"><ActionForm action={setBudgetAction} submit="Guardar presupuesto"><label>Categoría<select name="categoryId" required><option value="">Elige una categoría</option>{free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className="amount">Límite al mes<input name="limit" inputMode="decimal" placeholder="0.00" required /></label><p className="hint">Se repite cada mes. Lo que no uses no se acumula.</p></ActionForm></Modal>}</div>
      <nav className="inline pager" aria-label="Mes"><Link href={link(addMonths(month, -1))}>Mes anterior</Link><strong>{formatMonth(month)}</strong>{!editable && <Link href={link(addMonths(month, 1))}>Mes siguiente</Link>}</nav>
      {budgets.length ? <><ul className="rows">{budgets.map((b) => <li key={b.categoryId}><BudgetLine b={b} /><div className="actions">
        <Link className="link" href={`/movimientos?categoria=${b.categoryId}&desde=${month}&hasta=${addMonths(month, 1) > ctx.today && editable ? ctx.today : `${month.slice(0, 7)}-${new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()}`}`}>Ver gastos</Link>
        {editable && <><Modal trigger="Editar" title={`Presupuesto de ${b.name}`} className="link" label={`Editar presupuesto de ${b.name}`}><ActionForm action={setBudgetAction} submit="Guardar límite"><input type="hidden" name="categoryId" value={b.categoryId} /><label className="amount">Límite al mes<input name="limit" inputMode="decimal" required autoFocus defaultValue={centsToInput(b.limit)} /></label><p className="hint">Aplica desde este mes. Los meses anteriores conservan su límite.</p></ActionForm></Modal><ActionButton action={removeBudgetAction} fields={{ categoryId: b.categoryId }} label={`Quitar presupuesto de ${b.name}`}>Quitar</ActionButton></>}</div></li>)}</ul>
        <p className="split sum"><span>Total</span><span className="num">{formatMoney(spent)} de {formatMoney(limit)}</span></p></>
        : <p className="empty">{editable ? "Pon un límite mensual a las categorías que quieras cuidar. Te avisamos al llegar al 80% y al 100%, sin bloquear ningún gasto." : "Ese mes no tuvo presupuestos."}</p>}</>
  );
}
