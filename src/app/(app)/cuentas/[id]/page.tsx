import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { archiveAccountAction, convertToVouchersAction, renameAccountAction } from "@/app/actions";
import { CardFields, VoucherFields, PayFromField, RateField } from "@/components/account-form";
import { AsOf } from "@/components/bits";
import { MovementForm } from "@/components/movement-form";
import { MovementList } from "@/components/movement-list";
import { CreditMeter, cardDue } from "@/components/card-line";
import { DebtSimulator } from "@/components/debt-simulator";
import { debtChoices, payingChoices, paymentSources } from "@/components/choices";
import { CaptureForm, TransferForm } from "@/components/quick-forms";
import { RecurrenceForm } from "@/components/recurrence-form";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { addMonths, formatDate } from "@/domain/dates";
import { VAT } from "@/domain/debt";
import { formatMoney, formatPercent } from "@/domain/money";
import { ACCOUNT_TYPES, balanceHistory, isDebt, listAccounts } from "@/server/services/accounts";
import { listMovements } from "@/server/services/movements";
import { PER_MONTH, hasEnded, listRecurrences } from "@/server/services/recurrences";
import { getCards, getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Cuenta" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, ctx = await requireCtx(), all = await listAccounts(ctx, true), a = all.find((x) => x.id === id), active = all.filter((x) => !x.archived);
  if (!a) notFound();
  if (a.type === "inversion") redirect(`/inversiones/${id}`);
  const sign = isDebt(a.type) ? -1 : 1;
  const [history, items, options, scheduled] = await Promise.all([balanceHistory(ctx, id), listMovements(ctx, { accountId: id }, 30), getFormOptions(), listRecurrences(ctx)]);
  const payments = scheduled.filter((r) => r.toAccountId === id && r.active && !hasEnded(r));
  const card = (await getCards()).find((c) => c.id === id), incomplete = card && (!a.creditLimit || !a.cutDay || !a.dueDay);
  const monthlyPay = payments.length ? Math.round(payments.reduce((s, r) => s + r.amount * PER_MONTH[r.frequency], 0)) : null;
  const late = card?.pending && !card.pending.overdue && payments[0] && payments[0].nextDate > card.pending.due;
  const spendCats = options.categories.filter((c) => c.type === "gasto"), vales = a.type === "vales";
  return (
    <><Link className="back" href="/cuentas">Volver a Cuentas</Link>
      <div className="title"><div><h1>{a.name}</h1><p>{ACCOUNT_TYPES[a.type]}{a.institution ? `, ${a.institution}` : ""}</p></div><div className="inline">
        {vales && !a.archived && <Modal trigger="Programar recarga" title={`Recarga de ${a.name}`} className="button quiet"><RecurrenceForm options={options} income={id} /></Modal>}
        {(a.type === "tarjeta" || vales) && a.currency === "MXN" && !a.archived && <Modal trigger="Agregar gasto" title={`Gasto con ${a.name}`}><MovementForm options={options} type="gasto" account={id} /></Modal>}
        <Modal trigger="Actualizar saldo" title={`Saldo de ${a.name}`} className={a.type === "tarjeta" || vales ? "button quiet" : "button"}><CaptureForm kind="saldo" options={[{ id, name: a.name, cents: sign * a.cash, currency: a.currency, debt: isDebt(a.type) }]} /></Modal>
        <Modal trigger="Editar" title="Editar cuenta" className="button quiet"><ActionForm action={renameAccountAction} submit="Guardar cambios"><input type="hidden" name="id" value={id} /><label>Nombre<input name="name" required maxLength={60} defaultValue={a.name} /></label><label>Institución<input name="institution" maxLength={60} defaultValue={a.institution} /></label><RateField type={a.type} value={a.annualRate} />{vales && <VoucherFields categories={spendCats} value={a.voucherCategories} />}{a.type === "tarjeta" && <CardFields limit={a.creditLimit} cutDay={a.cutDay} dueDay={a.dueDay} />}{isDebt(a.type) && <PayFromField sources={payingChoices(active, id)} value={a.payFromId} />}</ActionForm></Modal>
        <ActionButton className="button quiet" action={archiveAccountAction} fields={{ id, archived: String(!a.archived) }}>{a.archived ? "Reactivar" : "Archivar"}</ActionButton></div></div>
      <p className="figure num">{isDebt(a.type) ? "Debes " : ""}{formatMoney(sign * a.value, a.currency)}</p><AsOf date={a.asOf} stale={a.stale} />
      {vales && <section className="tile lilac"><h2>Solo para {spendCats.filter((c) => a.voucherCategories.includes(c.id)).map((c) => c.name).join(", ") || "las categorías que elijas en Editar"}</h2><p>Sus compras cuentan en tus presupuestos, pero este saldo no se suma a tu dinero disponible ni a tu patrimonio.</p></section>}
      {["debito", "efectivo", "ahorro"].includes(a.type) && a.currency === "MXN" && !a.archived && <div className="inline"><span className="muted">¿Es una tarjeta de vales?</span><Modal trigger="Convertir en vales" title={`Convertir ${a.name} en vales`} className="link"><ActionForm action={convertToVouchersAction} submit="Convertir en vales"><input type="hidden" name="id" value={id} /><p>Sus {formatMoney(a.cash)} dejan de contar en tu dinero disponible y en tu patrimonio, también en los meses anteriores. Tus movimientos se conservan.</p><VoucherFields categories={spendCats} /></ActionForm></Modal></div>}
      {card && <section className="tile"><h2>Tu tarjeta</h2><CreditMeter card={card} />
        {cardDue(card) && <p className={card.pending?.overdue ? "hot" : undefined}><strong>{cardDue(card)}</strong></p>}
        {card.pending?.estimated && <p className="hint">La app aún no tenía esta tarjeta en su último corte, así que usa lo que debes hoy menos las compras que anotaste después. Confírmalo en tu estado de cuenta.</p>}
        {card.nextCut && <dl className="facts"><div><dt>Próximo corte</dt><dd>{formatDate(card.nextCut)}</dd></div>{card.nextDue && <div><dt>Próxima fecha límite de pago</dt><dd>{formatDate(card.nextDue)}</dd></div>}{card.buyDue && <div><dt>Si compras hoy, pagas hasta el</dt><dd>{formatDate(card.buyDue)}</dd></div>}</dl>}
        {late && <p className="note warn">Tu pago programado es el {formatDate(payments[0]!.nextDate)}, después de la fecha límite.</p>}
        {card.pending && !card.pending.estimated ? <small>Es lo que debías en tu último corte menos lo que has pagado. No separa meses sin intereses ni el pago mínimo.</small> : null}
        {incomplete && <p className="muted">Completa su límite, día de corte y día límite de pago en Editar.</p>}</section>}
      {isDebt(a.type) && a.annualRate === null && <p className="muted">Agrega su tasa de interés en Editar para estimar cuánto te cuesta al mes.</p>}
      {a.annualRate === 0 && <p>Sin intereses.</p>}
      {!isDebt(a.type) && a.annualRate !== null && <section className="tile lilac"><h2>{formatPercent(a.annualRate, 2)} de rendimiento anual</h2><p>{a.monthlyInterest > 0 ? <>Con tu saldo de hoy genera unos <strong className="num">{formatMoney(a.monthlyInterest, a.currency)}</strong> al mes, y lo puedes usar cuando quieras.</> : "Sin saldo no genera intereses."}</p><small>Es un estimado, antes de impuestos, y no se suma solo: cuando te depositen los intereses, agrégalos como ingreso o actualiza el saldo.</small></section>}
      {isDebt(a.type) && a.annualRate !== null && a.annualRate > 0 && <section className="tile lilac"><h2>{formatPercent(a.annualRate, 2)} de interés anual</h2>
        {a.monthlyInterest > 0 ? <><p>Con lo que debes hoy, son unos <strong className="num">{formatMoney(a.monthlyInterest, a.currency)}</strong> de interés al mes, o {formatMoney(Math.round(a.monthlyInterest * (1 + VAT)), a.currency)} si te cobran IVA. Paga más que eso para que la deuda baje. <a href="#simular">Simula tus pagos</a></p><small>Es un estimado, sin comisiones, y no se suma a tu deuda: al recibir tu estado de cuenta, actualiza el saldo.{a.type === "tarjeta" ? " Las tarjetas normalmente no cobran interés si pagas a tiempo el total para no generar intereses." : ""}</small></> : <p>Hoy no debes nada, así que no genera interés.</p>}</section>}
      {isDebt(a.type) && !a.archived && <section className="tile"><h2>Cómo la pagas</h2><p>{a.payFrom ? all.find((x) => x.id === a.payFromId)?.type === "tarjeta" ? <>La pagas con tu tarjeta <strong>{a.payFrom}</strong>. Al pagar, baja lo que debes aquí y aumenta lo que debes en ella.</> : <>El dinero sale de <strong>{a.payFrom}</strong>. Al pagar, baja {a.payFrom} y baja lo que debes aquí; no lo registres también como gasto.</> : <>Todavía no dices con qué cuenta la pagas. Elígela en Editar.</>}</p>
        {payments.length > 0 && <ul className="rows plain">{payments.map((r) => <li key={r.id}><span className="grow">Próximo pago: {formatDate(r.nextDate)}<small>Sale de {r.account}</small></span><strong className="num">{formatMoney(r.amount)}</strong></li>)}</ul>}
        {a.currency === "MXN" && <div className="inline"><Modal trigger="Anotar pago" title={`Pago de ${a.name}`} className="button quiet"><TransferForm targets={debtChoices([a])} sources={paymentSources(active)} today={ctx.today} ask="¿Cuánto pagaste?" legend="¿Qué pagaste?" submit="Guardar pago" note="Pagar una deuda no es un gasto nuevo: ya lo contaste al comprar." /></Modal>
          {payments.length ? <Link className="button quiet" href="/programados">Ver pagos programados</Link> : <Modal trigger="Programar pago" title={`Programar pago de ${a.name}`} className="button quiet"><RecurrenceForm options={options} debt={id} /></Modal>}</div>}</section>}
      {isDebt(a.type) && !a.archived && a.value < 0 && <DebtSimulator debt={{ id, name: a.name, currency: a.currency, owed: -a.value, rate: a.annualRate, card: a.type === "tarjeta" }} first={payments[0]?.nextDate ?? card?.nextDue ?? addMonths(ctx.today, 1)} current={monthlyPay} scheduled={payments[0] ?? null} options={options} />}
      <section><h2>Movimientos</h2>{items.length ? <><MovementList movements={items} options={options} /><p><Link href={`/movimientos?cuenta=${id}`}>Ver todos los de esta cuenta</Link></p></> : <p className="empty">Esta cuenta aún no tiene movimientos.</p>}</section>
      <section><h2>Saldos capturados</h2><ul className="rows">{history.map((h) => <li key={h.id}><span className="grow">{formatDate(h.as_of)}</span><span className="num">{formatMoney(sign * h.balance, a.currency)}</span></li>)}</ul></section></>
  );
}
