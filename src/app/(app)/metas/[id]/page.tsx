import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteGoalAction } from "@/app/actions";
import { AsOf, Meter, STATUS_TONE } from "@/components/bits";
import { GoalForm } from "@/components/goal-form";
import { MovementForm } from "@/components/movement-form";
import { MovementList } from "@/components/movement-list";
import { GoalSimulator } from "@/components/simulator";
import { ActionForm, Modal } from "@/components/ui";
import { formatDate, formatMonth } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { averageBalance, heldInGoal } from "@/server/services/goals";
import { listMovements } from "@/server/services/movements";
import { getFormOptions, getGoals, requireCtx } from "@/server/session";
export const metadata = { title: "Meta" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, ctx = await requireCtx(), g = (await getGoals()).find((x) => x.id === id);
  if (!g) notFound();
  const [options, average, held, items] = await Promise.all([getFormOptions(), averageBalance(ctx), heldInGoal(ctx, id), listMovements(ctx, g.linkedAccountId ? { accountId: g.linkedAccountId } : { goalId: id }, 30)]);
  const place = g.linkedAccountId ? `a:${g.linkedAccountId}` : `g:${id}`, source = options.accounts.find((a) => a.id === options.lastAccountId && a.type !== "tarjeta") ?? options.accounts.find((a) => ["debito", "ahorro", "efectivo"].includes(a.type));
  const cash = options.accounts.filter((a) => a.currency === "MXN" && ["debito", "ahorro", "efectivo"].includes(a.type));
  return (
    <><p><Link href="/metas">Metas</Link></p>
      <div className="head page"><h1>{g.name}</h1><div className="inline">
        <Modal trigger="Registrar aportación" title={`Aportar a ${g.name}`}><MovementForm options={options} initial={{ type: "traspaso", to: place, from: source ? `a:${source.id}` : "" }} /></Modal>
        <Modal trigger="Editar" title="Editar meta" className="button quiet"><GoalForm today={ctx.today} goal={{ id, name: g.name, kind: g.kind, target: g.target, targetDate: g.targetDate, annualRate: g.annualRate }} /></Modal>
        <Modal trigger="Eliminar" title="Eliminar meta" className="button quiet"><ActionForm action={deleteGoalAction} submit="Eliminar meta" danger><input type="hidden" name="id" value={id} />{held > 0 ? <label>Regresar {formatMoney(held)} a<select name="returnTo" required><option value="">Elige una cuenta</option>{cash.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label> : <p>{g.linkedAccountId ? "La cuenta de inversión y su saldo se conservan." : "Tus cuentas no cambian."}</p>}</ActionForm></Modal></div></div>
      <p className="figure num">{formatMoney(g.balance)} <small>de {formatMoney(g.target)}</small></p><Meter percent={g.percent} label="Avance" tone="goal" />
      <dl className="facts"><div><dt>Avance</dt><dd>{formatPercent(g.percent, 1)}</dd></div><div><dt>Estado</dt><dd><span className={`tag ${STATUS_TONE[g.status]}`}>{g.status}</span></dd></div><div><dt>Fecha de la meta</dt><dd>{formatDate(g.targetDate)}</dd></div>
        <div><dt>{g.status === "vencida" ? "Te falta" : "Aportación necesaria"}</dt><dd className="num">{formatMoney(g.required)}{g.status === "vencida" ? "" : " al mes"}</dd></div><div><dt>Tu ritmo reciente</dt><dd className="num">{formatMoney(g.pace)} al mes</dd></div><div><dt>A ese ritmo llegas</dt><dd>{g.status === "completa" ? "Ya llegaste" : g.estimatedDate ? formatMonth(g.estimatedDate) : "Sin aportaciones aún"}</dd></div>
        {g.kind === "inversion" && <div><dt>Tasa anual esperada</dt><dd>{formatPercent(g.annualRate, 2)}</dd></div>}</dl>
      {g.linkedAccount && <p>Sigue a <Link href={`/inversiones/${g.linkedAccount.id}`}>{g.linkedAccount.name}</Link>. <AsOf date={g.linkedAccount.asOf} stale={g.linkedAccount.stale} /></p>}
      <section><h2>Simula otros escenarios</h2><GoalSimulator key={`${g.balance}-${g.target}-${g.targetDate}-${g.annualRate}`} today={ctx.today} balance={g.balance} target={g.target} targetDate={g.targetDate} rate={g.annualRate} average={average} /></section>
      <section><h2>Aportaciones y retiros</h2>{items.length ? <MovementList movements={items} options={options} /> : <p className="empty">Aún no registras aportaciones.</p>}</section></>
  );
}
