import Link from "next/link";
import { archiveAccountAction, captureBalanceAction, setRateAction } from "@/app/actions";
import { AccountForm } from "@/components/account-form";
import { AsOf } from "@/components/bits";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { centsToInput, formatMoney } from "@/domain/money";
import { ACCOUNT_TYPES, type Account, isDebt, listAccounts, listRates, netWorth } from "@/server/services/accounts";
import { requireCtx } from "@/server/session";
export const metadata = { title: "Cuentas" };
export default async function Page() {
  const ctx = await requireCtx(), all = await listAccounts(ctx, true), active = all.filter((a) => !a.archived);
  const [worth, rates] = await Promise.all([netWorth(ctx, active), listRates(ctx)]);
  const foreign = [...new Set(active.map((a) => a.currency))].filter((c) => c !== "MXN");
  const row = (a: Account) => (
    <li key={a.id}>
      <div className="grow"><Link href={a.type === "inversion" ? `/inversiones/${a.id}` : `/cuentas/${a.id}`}><strong>{a.name}</strong></Link><small>{ACCOUNT_TYPES[a.type]}{a.institution ? `, ${a.institution}` : ""}</small></div>
      <div className="end"><span className="num">{formatMoney(isDebt(a.type) ? -a.value : a.value, a.currency)}</span>{a.currency !== "MXN" && a.valueMxn !== null && <small className="num">{formatMoney(a.valueMxn)} en pesos</small>}<AsOf date={a.asOf} stale={a.stale} /></div>
      <div className="actions">{a.type === "inversion" ? <Link className="link" href={`/inversiones/${a.id}`}>Ver portafolio</Link> : <Modal trigger="Actualizar saldo" title={`Saldo de ${a.name}`} className="link" label={`Actualizar saldo de ${a.name}`}>
        <ActionForm action={captureBalanceAction} submit="Actualizar saldo"><input type="hidden" name="id" value={a.id} /><label className="amount">{isDebt(a.type) ? "Cuánto debes hoy" : "Saldo de hoy"}<input name="balance" inputMode="decimal" required autoFocus defaultValue={centsToInput(isDebt(a.type) ? -a.cash : a.cash)} /></label><p className="hint">El saldo anterior queda en el historial. A partir de ahora, los movimientos nuevos se suman a este saldo.</p></ActionForm></Modal>}</div>
    </li>
  );
  const own = active.filter((a) => ["debito", "efectivo", "ahorro"].includes(a.type)), inv = active.filter((a) => a.type === "inversion"), debts = active.filter((a) => isDebt(a.type)), old = all.filter((a) => a.archived);
  const group = (title: string, list: Account[], total: number) => list.length > 0 && <section><h2>{title}</h2><ul className="rows">{list.map(row)}</ul><p className="split sum"><span>Total en pesos</span><span className="num">{formatMoney(total)}</span></p></section>;
  return (
    <><div className="head page"><h1>Cuentas</h1><Modal trigger="Agregar cuenta" title="Agregar cuenta"><AccountForm /></Modal></div>
      {active.length === 0 && <p className="empty">Agrega el dinero que tienes hoy: débito, efectivo, inversiones y también lo que debes.</p>}
      {group("Dinero disponible", own, worth.liquid)}{group("Inversiones", inv, worth.investments)}{group("Deudas", debts, -worth.debts)}
      {foreign.length > 0 && <section id="cambio"><h2>Tipo de cambio</h2><ul className="rows">{foreign.map((c) => { const r = rates.find((x) => x.currency === c); return <li key={c}><div className="grow"><strong>1 {c}</strong>{r ? <AsOf date={r.as_of} stale={r.stale} /> : <small className="negative">Sin capturar: estas cuentas no se suman al patrimonio</small>}</div><div className="end">{r && <span className="num">${r.rate.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</span>}</div>
        <div className="actions"><Modal trigger={r ? "Actualizar" : "Capturar"} title={`Tipo de cambio de ${c}`} className="link"><ActionForm action={setRateAction} submit="Guardar tipo de cambio"><input type="hidden" name="currency" value={c} /><label className="amount">Pesos por 1 {c}<input name="rate" inputMode="decimal" required autoFocus defaultValue={r?.rate} /></label></ActionForm></Modal></div></li>; })}</ul></section>}
      {old.length > 0 && <details><summary>Archivadas</summary><ul className="rows">{old.map((a) => <li key={a.id}><div className="grow"><strong>{a.name}</strong></div><ActionButton action={archiveAccountAction} fields={{ id: a.id, archived: "false" }}>Reactivar</ActionButton></li>)}</ul></details>}</>
  );
}
