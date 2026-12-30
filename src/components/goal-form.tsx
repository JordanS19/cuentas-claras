"use client";
import { useState } from "react";
import { createGoalAction, updateGoalAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import { ActionForm } from "./ui";
export interface GoalDefaults { id: string; name: string; kind: string; target: number; targetDate: string; annualRate: number }
export function GoalForm({ today, investments = [], goal }: { today: string; investments?: { id: string; name: string }[]; goal?: GoalDefaults }) {
  const [kind, setKind] = useState(goal?.kind ?? "ahorro"), [linked, setLinked] = useState("");
  return (
    <ActionForm action={goal ? updateGoalAction : createGoalAction} submit={goal ? "Guardar cambios" : "Crear meta"}>
      {goal && <input type="hidden" name="id" value={goal.id} />}
      <fieldset className="segments"><legend className="sr">Tipo de meta</legend>{[["ahorro", "Ahorro"], ["inversion", "Inversión"]].map(([v, l]) => <label key={v}><input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v!)} /><span>{l}</span></label>)}</fieldset>
      <label>Nombre<input name="name" required maxLength={60} autoFocus placeholder="Viaje, enganche, fondo de emergencia" defaultValue={goal?.name} /></label>
      <div className="pair"><label>Monto<input name="target" inputMode="decimal" required placeholder="0.00" defaultValue={goal ? centsToInput(goal.target) : ""} /></label><label>Fecha<input type="date" name="targetDate" required min={today} defaultValue={goal?.targetDate} /></label></div>
      {kind === "inversion" && <label>Tasa anual esperada (%)<input name="annualRate" inputMode="decimal" required defaultValue={goal?.annualRate || ""} placeholder="9" /><small>Tú la defines. Ningún rendimiento está garantizado.</small></label>}
      {!goal && kind === "inversion" && investments.length > 0 && <label>Seguir una cuenta de inversión (opcional)<select name="linkedAccountId" value={linked} onChange={(e) => setLinked(e.target.value)}><option value="">No vincular</option>{investments.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><small>El avance usará el último valor capturado de la cuenta.</small></label>}
      {!goal && !(kind === "inversion" && linked) && <><label>Ya tengo ahorrado (opcional)<input name="initial" inputMode="decimal" placeholder="0.00" /></label><label className="check"><input type="checkbox" name="initialInAccount" defaultChecked />Ese dinero ya está en una de mis cuentas registradas</label></>}
    </ActionForm>
  );
}
