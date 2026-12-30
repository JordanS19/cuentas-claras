import { formatDate } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import type { Movement } from "@/server/services/movements";
import type { FormOptions } from "@/server/session";
import { MovementForm } from "./movement-form";
import { Modal } from "./ui";

/** Cada renglón abre su edición; ahí mismo se elimina. */
export function MovementList({ movements, options, dates = true }: { movements: Movement[]; options: FormOptions; dates?: boolean }) {
  return (
    <div>
      {movements.map((m) => {
        const transfer = m.type === "traspaso";
        const title = m.description || m.merchant || (transfer ? "Traspaso" : m.category!);
        const where = transfer ? `De ${m.account ?? m.fromGoal ?? "fuera de tus cuentas"} a ${m.toAccount ?? m.goal}` : [m.category, m.account].filter(Boolean).join(", ");
        return (
          <Modal key={m.id} title="Editar movimiento" className="mrow" label={`Editar ${title}, ${formatMoney(m.amount, m.currency ?? m.toCurrency ?? "MXN")}`} trigger={<>
            <span className="swatch" style={m.color ? { background: m.color } : undefined} aria-hidden />
            <span className="grow"><strong>{title}</strong><small>{where}{m.origin === "recurrente" ? " (programado)" : ""}</small></span>
            <span className="end"><span className={m.type === "ingreso" ? "num positive" : "num"}>{m.type === "ingreso" ? "+" : m.type === "gasto" ? "−" : ""}{formatMoney(m.amount, m.currency ?? m.toCurrency ?? "MXN")}</span>{dates && <small>{formatDate(m.date)}</small>}</span>
          </>}><MovementForm options={options} movement={m} /></Modal>
        );
      })}
    </div>
  );
}
