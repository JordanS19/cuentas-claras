import Link from "next/link";
import { AsOf, Ring, Status, Title } from "@/components/bits";
import { goalChoices, sourceChoices } from "@/components/choices";
import { GoalForm } from "@/components/goal-form";
import { TransferForm } from "@/components/quick-forms";
import { GoalWhatIf } from "@/components/simulator";
import { Modal } from "@/components/ui";
import { formatDate, formatMonth } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { averageBalance } from "@/server/services/goals";
import { getAccounts, getGoals, requireCtx } from "@/server/session";
export const metadata = { title: "Metas" };
export default async function Page() {
  const ctx = await requireCtx(), [goals, accounts, average] = await Promise.all([getGoals(), getAccounts(), averageBalance(ctx)]);
  const going = goals.filter((g) => g.status === "a tiempo" || g.status === "atrasada"), needed = going.reduce((s, g) => s + g.required, 0), saved = goals.reduce((s, g) => s + g.balance, 0);
  const free = accounts.filter((a) => a.type === "inversion" && !goals.some((g) => g.linkedAccountId === a.id)).map(({ id, name }) => ({ id, name }));
  return (
    <>
      <Title title="Metas" actions={<Modal trigger="Crear meta" title="Crear meta"><GoalForm today={ctx.today} investments={free} /></Modal>}>{goals.length ? <>Llevas {formatMoney(saved)}.{needed > 0 && <> Para cumplir a tiempo necesitas aportar <b className="num">{formatMoney(needed)}</b> al mes.</>}</> : "Ponle nombre, monto y fecha, y te decimos cuánto apartar al mes."}</Title>
      {average !== null && needed > average && <p className="note warn">Es más que tu balance mensual promedio de {formatMoney(average)} (ingresos menos gastos). Considera mover fechas o bajar montos.</p>}
      <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 24rem), 1fr))" }}>{goals.map((g) => <section key={g.id} className="tile">
        <div className="split"><h2 style={{ fontSize: "1.1875rem" }}><Link href={`/metas/${g.id}`}>{g.name}</Link></h2><Status status={g.status} /></div>
        <div className="goal" style={{ gap: "1.25rem" }}><Ring percent={g.percent} size={124} /><div className="grow"><p className="big sm">{formatMoney(g.balance)}</p><span className="muted">de {formatMoney(g.target)}<br />Para el {formatDate(g.targetDate)}</span>{g.linkedAccount && <span className="muted">Sigue a {g.linkedAccount.name}. <AsOf date={g.linkedAccount.asOf} stale={g.linkedAccount.stale} /></span>}</div></div>
        <p>{g.status === "completa" ? "Ya juntaste el monto." : g.status === "vencida" ? `Faltan ${formatMoney(g.required)} y la fecha ya pasó.` : `Aporta ${formatMoney(g.required)} al mes para llegar a tiempo.`} {g.status !== "completa" && (g.pace > 0 && g.estimatedDate ? `Con tu ritmo de ${formatMoney(g.pace)} al mes llegas en ${formatMonth(g.estimatedDate).toLowerCase()}.` : "Aún no hay aportaciones recientes.")}</p>
        <div className="inline foot">{goalChoices([g]).length > 0 ? <Modal trigger="Aportar" title={`Aportar a ${g.name}`} label={`Aportar a ${g.name}`}><TransferForm targets={goalChoices([g])} sources={sourceChoices(accounts)} today={ctx.today} ask="¿Cuánto vas a apartar?" legend="Meta" submit="Guardar aportación" /></Modal> : <Link className="button" href={`/inversiones/${g.linkedAccountId}`}>Aportar en su cuenta</Link>}<Modal trigger="Editar meta" title="Editar meta" className="button quiet" label={`Editar ${g.name}`}><GoalForm today={ctx.today} goal={{ id: g.id, name: g.name, kind: g.kind, target: g.target, targetDate: g.targetDate, annualRate: g.annualRate }} /></Modal><Link className="button quiet" href={`/metas/${g.id}`}>Ver detalle</Link></div>
      </section>)}</div>
      {going.length > 0 && <GoalWhatIf today={ctx.today} average={average} goals={going.map((g) => ({ id: g.id, name: g.name, balance: g.balance, target: g.target, targetDate: g.targetDate, rate: g.annualRate, required: g.required }))} />}
    </>
  );
}
