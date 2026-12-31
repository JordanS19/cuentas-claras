"use client";

import { useState } from "react";
import { captureBalanceAction, captureValueAction, saveMovementAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import { ActionForm } from "./ui";

export interface Choice { id: string; name: string; cents: number; currency?: string; debt?: boolean; from?: string }

export function AmountField({ name = "amount", label, value, currency = "MXN" }: { name?: string; label: string; value?: string; currency?: string }) {
  return <label className="amount">{label}{currency !== "MXN" ? ` (${currency})` : ""}<span className="peso"><span aria-hidden>$</span><input key={value} name={name} inputMode="decimal" autoComplete="off" placeholder="0.00" required autoFocus defaultValue={value} /></span></label>;
}
function Choices({ legend, name, options, value, onChange }: { legend: string; name: string; options: Choice[]; value: string; onChange: (id: string) => void }) {
  return <fieldset className="chips"><legend>{legend}</legend>{options.map((o) => <label key={o.id}><input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} required /><span>{o.name}</span></label>)}</fieldset>;
}

/** Captura el saldo de una cuenta o el valor de una inversión. */
export function CaptureForm({ kind, options }: { kind: "saldo" | "valor"; options: Choice[] }) {
  const [id, setId] = useState(options[0]?.id ?? "");
  const chosen = options.find((o) => o.id === id);
  if (!chosen) return <p>{kind === "saldo" ? "Primero agrega una cuenta." : "Primero agrega una inversión a tu portafolio."}</p>;
  return (
    <ActionForm action={kind === "saldo" ? captureBalanceAction : captureValueAction} submit={kind === "saldo" ? "Guardar saldo" : "Guardar valor"}>
      {options.length > 1 ? <Choices legend={kind === "saldo" ? "Cuenta" : "Inversión"} name="id" options={options} value={id} onChange={setId} /> : <input type="hidden" name="id" value={id} />}
      <AmountField name={kind === "saldo" ? "balance" : "value"} label={kind === "saldo" ? (chosen.debt ? "¿Cuánto debes hoy?" : "¿Cuánto tienes hoy?") : "¿Cuánto vale hoy?"} value={centsToInput(chosen.cents)} currency={chosen.currency} />
      <p className="hint">{kind === "saldo" ? "El saldo anterior queda en el historial. Los movimientos nuevos se suman a partir de este." : "El valor anterior queda en el historial."}</p>
    </ActionForm>
  );
}

/** Traspaso guiado: aportar a una meta o pagar una deuda. Los destinos son "a:cuenta" o "g:meta". */
export function TransferForm({ targets, sources: all, today, ask, legend, submit, note }: { targets: Choice[]; sources: Choice[]; today: string; ask: string; legend: string; submit: string; note?: string }) {
  const others = (id?: string) => all.filter((s) => s.id !== id);
  const usual = (id?: string) => others(id).find((s) => s.id === targets.find((t) => t.id === id)?.from)?.id;
  const [to, setTo] = useState(targets[0]?.id ?? ""), [from, setFrom] = useState(usual(targets[0]?.id) ?? others(targets[0]?.id)[0]?.id ?? "");
  const sources = others(to), credit = sources.find((s) => s.id === from && s.debt);
  if (!targets.length || !sources.length) return <p>{sources.length ? "Todavía no hay a dónde mover el dinero." : "Primero agrega la cuenta de donde sale el dinero."}</p>;
  return (
    <ActionForm action={saveMovementAction} submit={submit}>
      <input type="hidden" name="type" value="traspaso" />
      <AmountField label={ask} />
      {targets.length > 1 ? <Choices legend={legend} name="to" options={targets} value={to} onChange={(id) => { setTo(id); setFrom(usual(id) ?? (from !== id ? from : (others(id)[0]?.id ?? ""))); }} /> : <input type="hidden" name="to" value={to} />}
      <Choices legend="Sale de" name="from" options={sources} value={from} onChange={setFrom} />
      <label>Fecha<input type="date" name="date" required defaultValue={today} /></label>
      <p className="hint">{credit ? `Aumenta lo que debes en ${credit.name}; tu dinero baja hasta que la pagues.` : note ?? "Mover dinero entre lo tuyo no cuenta como gasto."}</p>
    </ActionForm>
  );
}
