import Link from "next/link";
import { AccountForm } from "@/components/account-form";
import { AsOf, Gain } from "@/components/bits";
import { GrowthSimulator } from "@/components/simulator";
import { Modal } from "@/components/ui";
import { formatMoney } from "@/domain/money";
import { listInvestments } from "@/server/services/investments";
import { getAccounts, requireCtx } from "@/server/session";
export const metadata = { title: "Inversiones" };
export default async function Page() {
  const ctx = await requireCtx(), list = await listInvestments(ctx, await getAccounts());
  const total = list.reduce((s, a) => s + (a.valueMxn ?? 0), 0);
  return (
    <><div className="head page"><h1>Inversiones</h1><Modal trigger="Agregar cuenta de inversión" title="Agregar cuenta de inversión"><AccountForm type="inversion" /></Modal></div>
      {list.length ? <><p className="figure num">{formatMoney(total)}</p><ul className="rows">{list.map((a) => <li key={a.id}><div className="grow"><Link href={`/inversiones/${a.id}`}><strong>{a.name}</strong></Link><small>{a.institution ? `${a.institution}, ` : ""}{a.openPositions.length} {a.openPositions.length === 1 ? "posición" : "posiciones"}</small></div><div className="end"><span className="num">{formatMoney(a.value, a.currency)}</span><small>Ganancia: <Gain cents={a.gain} currency={a.currency} /></small><AsOf date={a.asOf} stale={a.stale} /></div></li>)}</ul></>
        : <p className="empty">Agrega tu cuenta de GBM, Cetesdirecto o cualquier otra y captura sus posiciones a mano. La app no consulta precios ni recomienda instrumentos.</p>}
      <section><h2>Proyecta tu crecimiento</h2><p className="lead">Interés compuesto con aportaciones al final de cada mes.</p><GrowthSimulator key={total} today={ctx.today} initial={total} /></section></>
  );
}
