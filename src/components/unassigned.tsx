"use client";

import { useState } from "react";
import { assignMovementsAction } from "@/app/actions";
import { formatDate } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import type { Unassigned } from "@/server/services/unassigned";
import { ActionForm, Modal } from "./ui";

const net = (l: Unassigned[]) => l.reduce((s, m) => s + (m.type === "ingreso" ? m.amount : -m.amount), 0);
const signed = (c: number) => `${c < 0 ? "−" : "+"}${formatMoney(Math.abs(c))}`;

/** Aviso de dinero que no está en ninguna cuenta, con la forma de ponerlo en una. */
export function UnassignedNote({ items, accounts, compact = false }: { items: Unassigned[]; accounts: { id: string; name: string; type: string }[]; compact?: boolean }) {
  const cash = accounts.find((a) => a.type === "efectivo");
  const [off, setOff] = useState<string[]>([]), [target, setTarget] = useState(cash?.id ?? "efectivo"), [add, setAdd] = useState(true);
  if (!items.length) return null;
  const chosen = items.filter((m) => !off.includes(m.id)), name = accounts.find((a) => a.id === target)?.name ?? "Efectivo";
  const income = items.filter((m) => m.type === "ingreso"), what = income.length ? `${formatMoney(net(income))} de ingresos` : `${formatMoney(-net(items))} de gastos`;
  const dialog = (
    <Modal trigger={compact ? "Asignar cuenta" : "Ponerles cuenta"} title="Movimientos sin cuenta" className={compact ? "link" : "button quiet"}>
      <ActionForm action={assignMovementsAction} submit="Guardar en la cuenta" blocked={!chosen.length}>
        <p>Los anotaste como «Sin cuenta», así que no cambian ningún saldo. Elige dónde está ese dinero.</p>
        <label>Cuenta<select name="accountId" value={target} onChange={(e) => setTarget(e.target.value)}>{!cash && <option value="efectivo">Efectivo (se crea la cuenta)</option>}{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <fieldset className="picks"><legend>Movimientos</legend>{items.map((m) => <label key={m.id} className="check"><input type="checkbox" name="movementId" value={m.id} checked={!off.includes(m.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== m.id) : [...off, m.id])} /><span className="grow">{m.title}<small>{formatDate(m.date)}</small></span><strong className="num">{signed(m.type === "ingreso" ? m.amount : -m.amount)}</strong></label>)}</fieldset>
        <fieldset className="chips"><legend>¿El saldo de {name} ya los incluye?</legend>{([[true, "No, súmalos"], [false, "Sí, ya están"]] as const).map(([v, l]) => <label key={l}><input type="radio" name="add" value={v ? "si" : "no"} checked={add === v} onChange={() => setAdd(v)} /><span>{l}</span></label>)}</fieldset>
        <p className="hint" aria-live="polite">{add ? <>El saldo de {name} cambia {signed(net(chosen))}.</> : <>El saldo de {name} no cambia.</>}</p>
      </ActionForm>
    </Modal>
  );
  return compact ? <small>{what} sin cuenta no {income.length ? "suman" : "restan"} aquí. {dialog}</small> : <div className="note warn"><div className="head"><span>Tienes {what} sin cuenta: no {income.length ? "suman a tu dinero" : "bajan ningún saldo"}.</span>{dialog}</div></div>;
}
