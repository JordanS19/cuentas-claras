import Link from "next/link";
import { Meter, STATUS_TONE } from "@/components/bits";
import { GoalForm } from "@/components/goal-form";
import { Modal } from "@/components/ui";
import { formatDate, formatMonth } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { averageBalance } from "@/server/services/goals";
import { getAccounts, getGoals, requireCtx } from "@/server/session";
export const metadata = { title: "Metas" };
export default async function Page() {
  const ctx = await requireCtx(), [goals, accounts, average] = await Promise.all([getGoals(), getAccounts(), averageBalance(ctx)]);
  const needed = goals.filter((g) => g.status !== "vencida").reduce((s, g) => s + g.required, 0);
  const free = accounts.filter((a) => a.type === "inversion" && !goals.some((g) => g.linkedAccountId === a.id)).map(({ id, name }) => ({ id, name }));
  return (
    <><div className="head page"><h1>Metas</h1><Modal trigger="Crear meta" title="Crear meta"><GoalForm today={ctx.today} investments={free} /></Modal></div>
      {goals.length > 0 && needed > 0 && <p className="lead">Para cumplir a tiempo necesitas aportar <b className="num">{formatMoney(needed)}</b> al mes entre todas.</p>}
      {average !== null && needed > average && <p className="note warn">Es más que tu balance mensual promedio de {formatMoney(average)} (ingresos menos gastos). Considera mover fechas o bajar montos.</p>}
      {goals.length ? <ul className="rows roomy">{goals.map((g) => <li key={g.id}><div className="grow">
        <div className="split"><Link href={`/metas/${g.id}`}><strong className="big">{g.name}</strong></Link><span className={`tag ${STATUS_TONE[g.status]}`}>{g.status}</span></div>
        <Meter percent={g.percent} label={`Avance de ${g.name}`} tone="goal" />
        <div className="split"><span className="num">{formatMoney(g.balance)} de {formatMoney(g.target)} ({formatPercent(g.percent, 0)})</span><span>Para el {formatDate(g.targetDate)}</span></div>
        <small>{g.status === "completa" ? "Ya juntaste el monto." : g.status === "vencida" ? `Faltan ${formatMoney(g.required)} y la fecha ya pasó.` : `Aporta ${formatMoney(g.required)} al mes.`} {g.status !== "completa" && (g.estimatedDate ? `A tu ritmo actual llegas en ${formatMonth(g.estimatedDate).toLowerCase()}.` : "Aún no hay aportaciones para estimar cuándo llegas.")}</small></div></li>)}</ul>
        : <p className="empty">Crea una meta con nombre, monto y fecha, y te decimos cuánto apartar al mes.</p>}</>
  );
}
