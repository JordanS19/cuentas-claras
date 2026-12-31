"use client";
import { useState } from "react";
import { saveRecurrenceAction } from "@/app/actions";
import { centsToInput, formatMoney } from "@/domain/money";
import type { Recurrence } from "@/server/services/recurrences";
import type { FormOptions } from "@/server/session";
import { AccountSelect } from "./account-select";
import { AmountField } from "./quick-forms";
import { HeldHint } from "./account-select";
import { ActionForm } from "./ui";
export function RecurrenceForm({ options, r, date, debt, income, amount, end }: { options: FormOptions; r?: Recurrence; date?: string; debt?: string; income?: string; amount?: number; end?: string }) {
  const pesos = options.accounts.filter((a) => a.currency === "MXN" && a.type !== "inversion");
  const debts = pesos.filter((a) => a.type === "tarjeta" || a.type === "prestamo"), own = pesos.filter((a) => !debts.includes(a) && a.type !== "vales"), cards = debts.filter((a) => a.type === "tarjeta");
  const held = options.accounts.filter((a) => a.currency === "MXN" && a.type === "inversion");
  const sources = (id: string) => [...own, ...cards.filter((a) => a.id !== id)];
  const source = (id: string) => (sources(id).find((a) => a.id === debts.find((d) => d.id === id)?.payFromId) ?? sources(id)[0])?.id ?? "";
  const [type, setType] = useState<string>(r?.type ?? (debt ? "traspaso" : income ? "ingreso" : "gasto"));
  const [to, setTo] = useState(r?.toAccountId ?? debt ?? (debts.find((a) => sources(a.id).length) ?? debts[0])?.id ?? "");
  const [from, setFrom] = useState(r?.type === "traspaso" ? (r.accountId ?? "") : source(to));
  const [category, setCategory] = useState(r?.categoryId ?? "");
  const paying = type === "traspaso", blocked = paying && !debts.length, unpayable = paying && !sources(to).length;
  return (
    <ActionForm action={saveRecurrenceAction} submit={r ? "Guardar cambios" : paying ? "Programar pago" : "Programar"} blocked={blocked || unpayable}>
      {r && <input type="hidden" name="id" value={r.id} />}
      {debt || income ? <input type="hidden" name="type" value={type} /> : <fieldset className="chips"><legend className="sr">Tipo</legend>{[["gasto", "Gasto"], ["ingreso", "Ingreso"], ["traspaso", "Pago de deuda"]].map(([t, l]) => <label key={t}><input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t!)} /><span>{l}</span></label>)}</fieldset>}
      {blocked ? <p className="note">Primero agrega en Cuentas la tarjeta o el préstamo que pagas.</p> : <>
        <AmountField label="¿De cuánto es?" value={r ? centsToInput(r.amount) : amount ? centsToInput(amount) : undefined} />
        {paying && <><div className="pair"><label>Deuda que pagas<select name="toAccountId" required value={to} onChange={(e) => { setTo(e.target.value); setFrom(source(e.target.value)); }}>{debts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          {!unpayable && <label>El dinero sale de<select name="accountId" required value={from} onChange={(e) => setFrom(e.target.value)}>{own.length > 0 && <optgroup label="Tu dinero">{own.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>}{cards.some((a) => a.id !== to) && <optgroup label="Tarjetas de crédito">{cards.filter((a) => a.id !== to).map((a) => <option key={a.id} value={a.id}>{a.name}{a.available !== null ? ` (quedan ${formatMoney(a.available)})` : ""}</option>)}</optgroup>}</select></label>}</div>
          {unpayable ? <p className="note">No hay con qué pagarla: agrega en Cuentas la cuenta de donde sale el dinero.</p> : <p className="hint">{cards.some((a) => a.id === from) ? <>En cada fecha aumenta lo que debes en {cards.find((a) => a.id === from)!.name}</> : <>En cada fecha baja {own.find((a) => a.id === from)?.name ?? "tu cuenta"}</>} y baja lo que debes en {debts.find((a) => a.id === to)?.name ?? "la deuda"}. No cuenta como gasto nuevo.</p>}</>}
        <HeldHint held={held} />
        <label>Descripción{paying ? " (opcional)" : ""}<input name="description" maxLength={200} placeholder={paying ? "Mensualidad" : type === "ingreso" ? "Sueldo" : "Renta"} defaultValue={r?.description} /></label>
        {!paying && <div className="pair"><label key={type}>Categoría<select name="categoryId" required defaultValue={r?.type === type ? (r.categoryId ?? "") : ""} onChange={(e) => setCategory(e.target.value)}><option value="">Elige una categoría</option>{options.categories.filter((c) => c.type === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <AccountSelect key={`a${type}`} label={type === "gasto" ? "Se paga con" : "Llega a"} spending={type === "gasto"} category={category} accounts={pesos} value={r && r.type !== "traspaso" ? (r.accountId ?? "") : (income ?? "")} /></div>}
        <div className="pair"><label>Se repite<select name="frequency" defaultValue={r?.frequency ?? "mensual"}><option value="semanal">Cada semana</option><option value="quincenal">Cada quincena (15 y último)</option><option value="mensual">Cada mes</option><option value="anual">Cada año</option></select></label>
          <label key={paying ? to : "x"}>Próxima fecha<input type="date" name="nextDate" min={options.today} required defaultValue={r && r.nextDate >= options.today ? r.nextDate : (date ?? (paying ? debts.find((a) => a.id === to)?.nextDue : null) ?? options.today)} /></label></div>
        <label>Termina el (opcional)<input type="date" name="endDate" min={options.today} defaultValue={r?.endDate ?? end ?? ""} /><small>{paying ? "El día de tu último pago." : "Por ejemplo, el día que acaba tu contrato."} Después de esa fecha ya no se registra. Vacío: sigue hasta que lo pauses.</small></label>
      </>}
    </ActionForm>
  );
}
