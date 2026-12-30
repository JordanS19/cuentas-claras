import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { archiveAccountAction, renameAccountAction } from "@/app/actions";
import { RateField } from "@/components/account-form";
import { AsOf } from "@/components/bits";
import { MovementList } from "@/components/movement-list";
import { CaptureForm } from "@/components/quick-forms";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { formatDate } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import { ACCOUNT_TYPES, balanceHistory, isDebt, listAccounts } from "@/server/services/accounts";
import { listMovements } from "@/server/services/movements";
import { getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Cuenta" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, ctx = await requireCtx(), a = (await listAccounts(ctx, true)).find((x) => x.id === id);
  if (!a) notFound();
  if (a.type === "inversion") redirect(`/inversiones/${id}`);
  const sign = isDebt(a.type) ? -1 : 1;
  const [history, items, options] = await Promise.all([balanceHistory(ctx, id), listMovements(ctx, { accountId: id }, 30), getFormOptions()]);
  return (
    <><Link className="back" href="/cuentas">Volver a Cuentas</Link>
      <div className="title"><div><h1>{a.name}</h1><p>{ACCOUNT_TYPES[a.type]}{a.institution ? `, ${a.institution}` : ""}</p></div><div className="inline">
        <Modal trigger="Actualizar saldo" title={`Saldo de ${a.name}`}><CaptureForm kind="saldo" options={[{ id, name: a.name, cents: sign * a.cash, currency: a.currency, debt: isDebt(a.type) }]} /></Modal>
        <Modal trigger="Editar" title="Editar cuenta" className="button quiet"><ActionForm action={renameAccountAction} submit="Guardar cambios"><input type="hidden" name="id" value={id} /><label>Nombre<input name="name" required maxLength={60} defaultValue={a.name} /></label><label>Institución<input name="institution" maxLength={60} defaultValue={a.institution} /></label><RateField type={a.type} value={a.annualRate} /></ActionForm></Modal>
        <ActionButton className="button quiet" action={archiveAccountAction} fields={{ id, archived: String(!a.archived) }}>{a.archived ? "Reactivar" : "Archivar"}</ActionButton></div></div>
      <p className="figure num">{isDebt(a.type) ? "Debes " : ""}{formatMoney(sign * a.value, a.currency)}</p><AsOf date={a.asOf} stale={a.stale} />
      {isDebt(a.type) && a.annualRate === null && <p className="muted">Agrega su tasa de interés en Editar para estimar cuánto te cuesta al mes.</p>}
      {a.annualRate === 0 && <p>Sin intereses.</p>}
      {!isDebt(a.type) && a.annualRate !== null && <section className="tile lilac"><h2>{formatPercent(a.annualRate, 2)} de rendimiento anual</h2><p>{a.monthlyInterest > 0 ? <>Con tu saldo de hoy genera unos <strong className="num">{formatMoney(a.monthlyInterest, a.currency)}</strong> al mes, y lo puedes usar cuando quieras.</> : "Sin saldo no genera intereses."}</p><small>Es un estimado, antes de impuestos, y no se suma solo: cuando te depositen los intereses, agrégalos como ingreso o actualiza el saldo.</small></section>}
      {isDebt(a.type) && a.annualRate !== null && a.annualRate > 0 && <section className="tile lilac"><h2>{formatPercent(a.annualRate, 2)} de interés anual</h2>
        {a.monthlyInterest > 0 ? <><p>Con lo que debes hoy, son unos <strong className="num">{formatMoney(a.monthlyInterest, a.currency)}</strong> de interés al mes. Paga más que eso para que la deuda baje.</p><small>Es un estimado, sin IVA ni comisiones, y no se suma a tu deuda: al recibir tu estado de cuenta, actualiza el saldo.{a.type === "tarjeta" ? " Las tarjetas normalmente no cobran interés si pagas a tiempo el total para no generar intereses." : ""}</small></> : <p>Hoy no debes nada, así que no genera interés.</p>}</section>}
      <section><h2>Movimientos</h2>{items.length ? <><MovementList movements={items} options={options} /><p><Link href={`/movimientos?cuenta=${id}`}>Ver todos los de esta cuenta</Link></p></> : <p className="empty">Esta cuenta aún no tiene movimientos.</p>}</section>
      <section><h2>Saldos capturados</h2><ul className="rows">{history.map((h) => <li key={h.id}><span className="grow">{formatDate(h.as_of)}</span><span className="num">{formatMoney(sign * h.balance, a.currency)}</span></li>)}</ul></section></>
  );
}
