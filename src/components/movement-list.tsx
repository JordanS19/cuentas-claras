import { deleteMovementAction } from "@/app/actions";
import { formatDate } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import type { Movement } from "@/server/services/movements";
import type { FormOptions } from "@/server/session";
import { MovementForm } from "./movement-form";
import { ActionButton, Modal } from "./ui";

export function MovementList({ movements, options }: { movements: Movement[]; options: FormOptions }) {
  return (
    <ul className="rows">
      {movements.map((m) => {
        const transfer = m.type === "traspaso";
        const title = m.description || m.merchant || (transfer ? "Traspaso" : m.category!);
        const where = transfer ? `De ${m.account ?? m.fromGoal ?? "fuera de tus cuentas"} a ${m.toAccount ?? m.goal}` : [m.category, m.account].filter(Boolean).join(", ");
        return (
          <li key={m.id}>
            <span className="swatch" style={{ background: m.color ?? "transparent", borderColor: m.color ?? undefined }} aria-hidden />
            <div className="grow"><strong>{title}</strong><small>{where}{m.origin === "recurrente" ? " (programado)" : ""}</small></div>
            <div className="end"><span className={m.type === "ingreso" ? "num positive" : "num"}>{m.type === "ingreso" ? "+" : m.type === "gasto" ? "−" : ""}{formatMoney(m.amount, m.currency ?? m.toCurrency ?? "MXN")}</span><small>{formatDate(m.date)}</small></div>
            <div className="actions">
              <Modal trigger="Editar" title="Editar movimiento" className="link" label={`Editar ${title}`}><MovementForm options={options} movement={m} /></Modal>
              <ActionButton action={deleteMovementAction} fields={{ id: m.id }} label={`Eliminar ${title}`}>Eliminar</ActionButton>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
