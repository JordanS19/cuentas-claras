"use client";
import { useState } from "react";
import { saveRecurrenceAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import type { Recurrence } from "@/server/services/recurrences";
import type { FormOptions } from "@/server/session";
import { AmountField } from "./quick-forms";
import { ActionForm } from "./ui";
export function RecurrenceForm({ options, r, date }: { options: FormOptions; r?: Recurrence; date?: string }) {
  const [type, setType] = useState<string>(r?.type ?? "gasto");
  return (
    <ActionForm action={saveRecurrenceAction} submit={r ? "Guardar cambios" : "Programar"}>
      {r && <input type="hidden" name="id" value={r.id} />}
      <fieldset className="chips"><legend className="sr">Tipo</legend>{["gasto", "ingreso"].map((t) => <label key={t}><input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} /><span>{t === "gasto" ? "Gasto" : "Ingreso"}</span></label>)}</fieldset>
      <AmountField label="¿De cuánto es?" value={r ? centsToInput(r.amount) : undefined} />
      <label>Descripción<input name="description" maxLength={200} placeholder="Renta" defaultValue={r?.description} /></label>
      <div className="pair"><label key={type}>Categoría<select name="categoryId" required defaultValue={r?.type === type ? r.categoryId : ""}><option value="">Elige una categoría</option>{options.categories.filter((c) => c.type === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Cuenta<select name="accountId" defaultValue={r?.accountId ?? ""}><option value="">Sin cuenta</option>{options.accounts.filter((a) => a.currency === "MXN" && a.type !== "inversion").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></div>
      <div className="pair"><label>Se repite<select name="frequency" defaultValue={r?.frequency ?? "mensual"}><option value="semanal">Cada semana</option><option value="quincenal">Cada quincena (15 y último)</option><option value="mensual">Cada mes</option><option value="anual">Cada año</option></select></label>
        <label>Próxima fecha<input type="date" name="nextDate" min={options.today} required defaultValue={r && r.nextDate >= options.today ? r.nextDate : (date ?? options.today)} /></label></div>
      <label>Termina el (opcional)<input type="date" name="endDate" min={options.today} defaultValue={r?.endDate ?? ""} /><small>Por ejemplo, el día que acaba tu contrato. Después de esa fecha ya no se registra. Vacío: sigue hasta que lo pauses.</small></label>
    </ActionForm>
  );
}
