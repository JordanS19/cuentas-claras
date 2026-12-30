import Link from "next/link";
import { deleteRecurrenceAction, toggleRecurrenceAction } from "@/app/actions";
import { RecurrenceForm } from "@/components/recurrence-form";
import { ActionButton, Modal } from "@/components/ui";
import { formatDate } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { listRecurrences } from "@/server/services/recurrences";
import { getFormOptions, requireCtx } from "@/server/session";
export const metadata = { title: "Programados" };
const EVERY = { semanal: "cada semana", quincenal: "cada quincena", mensual: "cada mes", anual: "cada año" };
export default async function Page() {
  const ctx = await requireCtx(), [items, options] = await Promise.all([listRecurrences(ctx), getFormOptions()]);
  return (
    <><p><Link href="/movimientos">Movimientos</Link></p>
      <div className="head page"><h1>Programados</h1><Modal trigger="Programar movimiento" title="Programar movimiento"><RecurrenceForm options={options} /></Modal></div>
      <p className="lead">Renta, suscripciones o tu sueldo se registran solos en su fecha. Si no abres la app ese día, se ponen al corriente cuando entres.</p>
      {items.length ? <ul className="rows">{items.map((r) => <li key={r.id}>
        <div className="grow"><strong>{r.description || r.category}</strong><small>{r.category}, {EVERY[r.frequency]}{r.account ? `, ${r.account}` : ""}</small></div>
        <div className="end"><span className={r.type === "ingreso" ? "num positive" : "num"}>{r.type === "ingreso" ? "+" : "−"}{formatMoney(r.amount)}</span><small>{r.active ? `Próximo: ${formatDate(r.nextDate)}` : "Pausado"}</small></div>
        <div className="actions"><Modal trigger="Editar" title="Editar programado" className="link"><RecurrenceForm options={options} r={r} /></Modal><ActionButton action={toggleRecurrenceAction} fields={{ id: r.id, active: String(!r.active) }}>{r.active ? "Pausar" : "Reanudar"}</ActionButton><ActionButton action={deleteRecurrenceAction} fields={{ id: r.id }} confirm="¿Eliminar este programado? Los movimientos ya registrados se conservan.">Eliminar</ActionButton></div>
      </li>)}</ul> : <p className="empty">No tienes movimientos programados.</p>}</>
  );
}
