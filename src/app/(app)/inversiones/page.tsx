import Link from "next/link";
import { AccountForm } from "@/components/account-form";
import { AsOf, Gain, Meter, Title } from "@/components/bits";
import { positionChoices } from "@/components/choices";
import { MovementForm } from "@/components/movement-form";
import { CaptureForm } from "@/components/quick-forms";
import { GrowthSimulator } from "@/components/simulator";
import { Modal } from "@/components/ui";
import { formatMoney, formatPercent } from "@/domain/money";
import { listInvestments } from "@/server/services/investments";
import { getAccounts, getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Inversiones" };
export default async function Page() {
  const ctx = await requireCtx(), accounts = await getAccounts(), [list, options] = await Promise.all([listInvestments(ctx, accounts), getFormOptions()]);
  const mxn = (a: (typeof list)[number], c: number) => (a.value ? Math.round(c * ((a.valueMxn ?? 0) / a.value)) : 0), sum = (f: (a: (typeof list)[number]) => number) => list.reduce((s, a) => s + f(a), 0);
  const total = sum((a) => a.valueMxn ?? 0), missing = list.filter((a) => a.valueMxn === null), source = accounts.find((x) => ["debito", "ahorro", "efectivo"].includes(x.type)), from = source ? `a:${source.id}` : "";
  const move = (trigger: string, initial: { to?: string; from?: string }) => <Modal trigger={trigger} title={`${trigger} dinero`} className="button quiet"><MovementForm options={options} type="traspaso" initial={initial} /></Modal>;
  return (
    <>
      <Title title="Inversiones" actions={<Modal trigger="Agregar cuenta de inversión" title="Agregar cuenta de inversión"><AccountForm type="inversion" /></Modal>}>Tú capturas los valores. No consultamos precios ni recomendamos instrumentos.</Title>
      {missing.length > 0 && <p className="note warn">{missing.map((a) => a.name).join(" y ")} no se suma: <Link href="/cuentas?vista=lista#cambio">captura el tipo de cambio</Link>.</p>}
      {list.length ? <div className="mosaic">
        <section className="tile dark"><h2>Invertido</h2><p className="big" style={{ fontSize: "3rem" }}>{formatMoney(total)}</p><div className="split"><span>Ganancia</span><strong style={{ fontSize: "1.0625rem" }}><Gain cents={sum((a) => mxn(a, a.gain))} /></strong></div><div className="split"><span>Dividendos</span><span className="num">{formatMoney(sum((a) => mxn(a, a.dividends)))}</span></div><div className="split"><span>Sin invertir</span><span className="num">{formatMoney(sum((a) => mxn(a, a.cash)))}</span></div><p className="hint">Depositar dinero no cuenta como ganancia.</p>
          <div className="inline foot">{positionChoices(list).length > 0 && <Modal trigger="Actualizar valor" title="Actualizar valor"><CaptureForm kind="valor" options={positionChoices(list)} /></Modal>}{move("Aportar", { to: `a:${list[0]!.id}`, from })}{move("Retirar", { from: `a:${list[0]!.id}`, to: from })}</div></section>
        <div className="stack" style={{ flex: "1.8 1 22rem" }}>{list.map((a) => { const share = (v: number) => (a.value > 0 ? (v / a.value) * 100 : 0), m = (c: number) => formatMoney(c, a.currency); return <section key={a.id} className="tile"><div className="head"><div><h2><Link href={`/inversiones/${a.id}`}>{a.name}</Link></h2><small>{[a.institution, a.currency !== "MXN" && a.valueMxn !== null ? `${formatMoney(a.valueMxn)} en pesos` : ""].filter(Boolean).join(", ")}</small></div><div className="inline"><strong className="num" style={{ fontSize: "1.0625rem" }}>{m(a.value)}</strong><Link className="button quiet" href={`/inversiones/${a.id}`}>Administrar</Link></div></div>
          <ul className="rows">{a.openPositions.map((p) => <li key={p.id}><div className="grow" style={{ gap: ".4375rem" }}><div className="split"><span><strong>{p.instrument}</strong><br /><span className="muted">{p.units} títulos, costo {m(p.cost)}</span></span><span><strong className="num">{m(p.value)}</strong><br /><Gain cents={p.gain} currency={a.currency} base={p.cost} /></span></div><Meter percent={share(p.value)} label={`Parte de la cuenta en ${p.instrument}`} /><div className="split"><small>{formatPercent(share(p.value), 0)} de la cuenta</small><AsOf date={p.asOf} stale={p.stale} /></div></div></li>)}
            <li><div className="grow"><div className="split"><strong>Sin invertir</strong><strong className="num">{m(a.cash)}</strong></div><small>{formatPercent(share(a.cash), 0)} de la cuenta</small></div></li></ul></section>; })}</div>
      </div> : <p className="empty">Agrega tu cuenta de GBM, Cetesdirecto o cualquier otra y captura sus posiciones a mano.</p>}
      <GrowthSimulator key={total} today={ctx.today} initial={total} />
    </>
  );
}
