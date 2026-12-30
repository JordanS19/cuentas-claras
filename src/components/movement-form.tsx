"use client";

import { useState } from "react";
import { saveMovementAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import type { Movement, MovementType } from "@/server/services/movements";
import type { FormOptions } from "@/server/session";
import { ActionForm } from "./ui";

const METHODS = ["Efectivo", "Tarjeta de débito", "Tarjeta de crédito", "Transferencia", "Domiciliación", "Otro"];

export function MovementForm({ options, movement: m, initial }: { options: FormOptions; movement?: Movement; initial?: { type?: MovementType; to?: string; from?: string } }) {
  const [type, setType] = useState<MovementType>(m?.type ?? initial?.type ?? "gasto");
  const [from, setFrom] = useState(m?.type === "traspaso" ? (m.accountId ? `a:${m.accountId}` : m.fromGoalId ? `g:${m.fromGoalId}` : "") : (initial?.from ?? ""));
  const [to, setTo] = useState(m?.type === "traspaso" ? (m.toAccountId ? `a:${m.toAccountId}` : `g:${m.goalId}`) : (initial?.to ?? ""));
  const cats = options.categories.filter((c) => c.type === type);
  // Una categoría o cuenta archivada sigue disponible al editar su movimiento.
  if (m?.categoryId && m.type === type && !cats.some((c) => c.id === m.categoryId)) cats.push({ id: m.categoryId, name: `${m.category} (archivada)`, type });
  const accounts = [...options.accounts];
  for (const [id, name, currency] of [[m?.accountId, m?.account, m?.currency], [m?.toAccountId, m?.toAccount, m?.toCurrency]] as const) {
    if (id && !accounts.some((a) => a.id === id)) accounts.push({ id, name: `${name} (archivada)`, type: "debito", currency: currency ?? "MXN" });
  }
  const goals = [...options.goals];
  for (const [id, name] of [[m?.goalId, m?.goal], [m?.fromGoalId, m?.fromGoal]] as const) if (id && !goals.some((g) => g.id === id)) goals.push({ id, name: `${name} (eliminada)` });
  const spending = accounts.filter((a) => a.currency === "MXN" && a.type !== "inversion");
  const currencyOf = (v: string) => (v.startsWith("a:") ? accounts.find((a) => a.id === v.slice(2))?.currency : v ? "MXN" : undefined);
  const cFrom = currencyOf(from) ?? currencyOf(to) ?? "MXN", cTo = currencyOf(to) ?? cFrom;
  const places = (
    <>
      {accounts.length > 0 && <optgroup label="Cuentas">{accounts.map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name}{a.currency !== "MXN" ? ` (${a.currency})` : ""}</option>)}</optgroup>}
      {goals.length > 0 && <optgroup label="Metas">{goals.map((g) => <option key={g.id} value={`g:${g.id}`}>{g.name}</option>)}</optgroup>}
    </>
  );
  return (
    <ActionForm action={saveMovementAction} submit={m ? "Guardar cambios" : `Registrar ${type}`}>
      {m && <input type="hidden" name="id" value={m.id} />}
      <fieldset className="segments"><legend className="sr">Tipo de movimiento</legend>
        {(["gasto", "ingreso", "traspaso"] as const).map((t) => (
          <label key={t}><input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} /><span>{t[0]!.toUpperCase() + t.slice(1)}</span></label>
        ))}
      </fieldset>
      <label className="amount">Monto{type === "traspaso" && cFrom !== "MXN" ? ` en ${cFrom}` : ""}<input name="amount" inputMode="decimal" autoComplete="off" placeholder="0.00" required autoFocus defaultValue={m ? centsToInput(m.amount) : ""} /></label>
      {type === "traspaso" ? (
        <>
          <div className="pair">
            <label>Sale de<select name="from" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Fuera de mis cuentas</option>{places}</select></label>
            <label>Llega a<select name="to" value={to} onChange={(e) => setTo(e.target.value)} required><option value="">Elige destino</option>{places}</select></label>
          </div>
          {cFrom !== cTo && <label>Monto que llegó en {cTo}<input name="received" inputMode="decimal" required defaultValue={m?.received ? centsToInput(m.received) : ""} /></label>}
          <p className="hint">Mover dinero entre tus cuentas, metas o inversiones no cuenta como gasto ni ingreso.</p>
        </>
      ) : (
        <label key={type}>Categoría<select name="categoryId" required defaultValue={m?.type === type ? (m.categoryId ?? "") : ""}><option value="">Elige una categoría</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      )}
      <div className="pair">
        <label>Fecha<input type="date" name="date" required defaultValue={m?.date ?? options.today} /></label>
        {type !== "traspaso" && <label>Cuenta<select name="accountId" defaultValue={m ? (m.accountId ?? "") : spending.some((a) => a.id === options.lastAccountId) ? options.lastAccountId : (spending[0]?.id ?? "")}><option value="">Sin cuenta</option>{spending.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      </div>
      <details open={Boolean(m?.description || m?.merchant || m?.paymentMethod)}>
        <summary>Más detalles</summary>
        <div className="form">
          <label>Descripción<input name="description" maxLength={200} defaultValue={m?.description} /></label>
          {type !== "traspaso" && <div className="pair">
            <label>Comercio<input name="merchant" maxLength={100} defaultValue={m?.merchant} /></label>
            <label>Método de pago<select name="paymentMethod" defaultValue={m?.paymentMethod ?? ""}><option value="">Sin indicar</option>{METHODS.map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>}
        </div>
      </details>
    </ActionForm>
  );
}
