"use client";

import { useState } from "react";
import { occurrenceAction } from "@/app/actions";
import { centsToInput, formatMoney } from "@/domain/money";
import { AmountField } from "./quick-forms";
import { ActionButton, ActionForm, Modal } from "./ui";

export interface Occurrence { id: string; date: string; day: string; title: string; cents: number; base: number; changed: boolean; skipped: boolean }

/** Cambia una sola fecha de algo que se repite. */
export function EditOccurrence({ o }: { o: Occurrence }) {
  const [skip, setSkip] = useState(o.skipped);
  const back = { id: o.id, date: o.date, mode: "normal" };
  if (o.skipped) return <ActionButton action={occurrenceAction} fields={back} label={`Sí ocurre: ${o.title}, ${o.day}`}>Sí ocurre</ActionButton>;
  return (
    <Modal trigger="Cambiar esta vez" title={`${o.title}, ${o.day}`} className="link" label={`Cambiar solo esta vez: ${o.title}, ${o.day}`}>
      <ActionForm action={occurrenceAction} submit="Guardar solo esta vez">
        <input type="hidden" name="id" value={o.id} /><input type="hidden" name="date" value={o.date} /><input type="hidden" name="mode" value="monto" />
        {!skip && <AmountField label="¿De cuánto será esta vez?" value={centsToInput(o.cents)} />}
        <label className="check"><input type="checkbox" name="skip" checked={skip} onChange={(e) => setSkip(e.target.checked)} />Esta vez no ocurre</label>
        <p className="hint">Las demás fechas siguen en {formatMoney(o.base)}. Para cambiarlas todas, usa Editar en «Todo lo que se repite».</p>
      </ActionForm>
      {o.changed && <div className="danger-zone"><ActionButton action={occurrenceAction} fields={back}>Volver a {formatMoney(o.base)}</ActionButton></div>}
    </Modal>
  );
}
