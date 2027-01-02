"use client";

import { useState } from "react";
import { deleteMovementAction, saveMovementAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import type { Movement, MovementType } from "@/server/services/movements";
import type { FormOptions } from "@/server/session";
import { AccountSelect, HeldHint } from "./account-select";
import { BalanceChoice } from "./balance-choice";
import { AmountField } from "./quick-forms";
import { ActionButton, ActionForm } from "./ui";

const METHODS = ["Efectivo", "Tarjeta de débito", "Tarjeta de crédito", "Transferencia", "Domiciliación", "Otro"];
const ASK = { gasto: "¿Cuánto gastaste?", ingreso: "¿Cuánto recibiste?", traspaso: "¿Cuánto vas a mover?" };

export function MovementForm({ options, movement: m, type: fixed = "gasto", date, initial, account }: { options: FormOptions; movement?: Movement; type?: MovementType; date?: string; initial?: { to?: string; from?: string }; account?: string }) {
  const [type, setType] = useState<MovementType>(m?.type ?? fixed);
  const [from, setFrom] = useState(m?.type === "traspaso" ? (m.accountId ? `a:${m.accountId}` : m.fromGoalId ? `g:${m.fromGoalId}` : "") : (initial?.from ?? ""));
  const [to, setTo] = useState(m?.type === "traspaso" ? (m.toAccountId ? `a:${m.toAccountId}` : `g:${m.goalId}`) : (initial?.to ?? ""));
  const [category, setCategory] = useState(m?.categoryId ?? "");
  const [day, setDay] = useState(m?.date ?? date ?? options.today), [paid, setPaid] = useState("");
  const cats = options.categories.filter((c) => c.type === type);
  // Una categoría o cuenta archivada sigue disponible al editar su movimiento.
  if (m?.categoryId && m.type === type && !cats.some((c) => c.id === m.categoryId)) cats.push({ id: m.categoryId, name: `${m.category} (archivada)`, type });
  const accounts = [...options.accounts];
  for (const [id, name, currency] of [[m?.accountId, m?.account, m?.currency], [m?.toAccountId, m?.toAccount, m?.toCurrency]] as const) {
    if (id && !accounts.some((a) => a.id === id)) accounts.push({ id, name: `${name} (archivada)`, type: "debito", currency: currency ?? "MXN", payFromId: null, available: null, nextDue: null, voucherCategories: [], captured: null });
  }
  const goals = [...options.goals];
  for (const [id, name] of [[m?.goalId, m?.goal], [m?.fromGoalId, m?.fromGoal]] as const) if (id && !goals.some((g) => g.id === id)) goals.push({ id, name: `${name} (eliminada)` });
  const spending = accounts.filter((a) => a.currency === "MXN" && a.type !== "inversion");
  const currencyOf = (v: string) => (v.startsWith("a:") ? accounts.find((a) => a.id === v.slice(2))?.currency : v ? "MXN" : undefined);
  const cFrom = currencyOf(from) ?? currencyOf(to) ?? "MXN", cTo = currencyOf(to) ?? cFrom;
  const touched = accounts.filter((a) => (type === "traspaso" ? from === `a:${a.id}` || to === `a:${a.id}` : a.id === paid));
  const places = (
    <>
      {accounts.length > 0 && <optgroup label="Cuentas">{accounts.filter((a) => a.type !== "vales").map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name}{a.currency !== "MXN" ? ` (${a.currency})` : ""}</option>)}</optgroup>}
      {goals.length > 0 && <optgroup label="Metas">{goals.map((g) => <option key={g.id} value={`g:${g.id}`}>{g.name}</option>)}</optgroup>}
    </>
  );
  return (
    <>
      <ActionForm action={saveMovementAction} submit={m ? "Guardar cambios" : `Guardar ${type}`}>
        {m && <input type="hidden" name="id" value={m.id} />}
        {m ? <fieldset className="chips"><legend className="sr">Tipo de movimiento</legend>{(["gasto", "ingreso", "traspaso"] as const).map((t) => <label key={t}><input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} /><span>{t[0]!.toUpperCase() + t.slice(1)}</span></label>)}</fieldset> : <input type="hidden" name="type" value={type} />}
        <AmountField label={ASK[type]} value={m ? centsToInput(m.amount) : undefined} currency={type === "traspaso" ? cFrom : "MXN"} />
        {type === "traspaso" ? (
          <>
            <div className="pair">
              <label>Sale de<select name="from" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Fuera de mis cuentas</option>{places}</select></label>
              <label>Llega a<select name="to" value={to} onChange={(e) => setTo(e.target.value)} required><option value="">Elige destino</option>{places}</select></label>
            </div>
            {cFrom !== cTo && <label>Monto que llegó en {cTo}<input name="received" inputMode="decimal" required defaultValue={m?.received ? centsToInput(m.received) : ""} /></label>}
            <p className="hint">Mover dinero entre lo tuyo no cuenta como gasto ni ingreso.</p>
          </>
        ) : (
          <fieldset className="chips" key={type}><legend>{type === "gasto" ? "Categoría" : "Tipo de ingreso"}</legend>{cats.map((c) => <label key={c.id}><input type="radio" name="categoryId" value={c.id} required defaultChecked={m?.categoryId === c.id} onChange={() => setCategory(c.id)} /><span>{c.name}</span></label>)}</fieldset>
        )}
        <div className="pair" style={{ alignItems: "start" }}>
          <label>Fecha<input type="date" name="date" required value={day} onChange={(e) => setDay(e.target.value)} /></label>
          {type !== "traspaso" && <AccountSelect key={type} onValue={setPaid} label={type === "gasto" ? "Pagaste con" : "Llegó a"} spending={type === "gasto"} category={category} keep={Boolean(m?.categoryId && m.categoryId === category)} accounts={spending} value={m ? (m.accountId ?? "") : account ? account : type === "gasto" && spending.some((a) => a.id === options.lastAccountId && a.type !== "vales") ? options.lastAccountId : (spending.find((a) => a.type !== "vales" && (type === "gasto" || !["tarjeta", "prestamo"].includes(a.type)))?.id ?? (type === "ingreso" ? "efectivo" : ""))} />}
        </div>
        <BalanceChoice key={`b-${type}`} accounts={touched} date={day} today={options.today} movement={m?.effect} />
        {type !== "traspaso" && <HeldHint held={accounts.filter((a) => a.type === "inversion" && a.currency === "MXN")} />}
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
      {m && <div className="danger-zone"><ActionButton action={deleteMovementAction} fields={{ id: m.id }}>Eliminar movimiento</ActionButton></div>}
    </>
  );
}
