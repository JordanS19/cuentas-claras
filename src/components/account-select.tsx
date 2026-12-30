"use client";

import { useState } from "react";
import type { FormOptions } from "@/server/session";

type Option = FormOptions["accounts"][number];
const isDebt = (a: Option) => a.type === "tarjeta" || a.type === "prestamo";

/** Separa tu dinero de lo que es crédito, y explica qué pasa si eliges una deuda. */
export function AccountSelect({ label, accounts, value: initial, spending }: { label: string; accounts: Option[]; value: string; spending: boolean }) {
  const [value, setValue] = useState(initial);
  const own = accounts.filter((a) => !isDebt(a)), debts = accounts.filter(isDebt), chosen = debts.find((a) => a.id === value);
  const list = (items: Option[]) => items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>);
  const from = accounts.find((a) => a.id === chosen?.payFromId)?.name;
  return (
    <label>{label}<select name="accountId" value={value} onChange={(e) => setValue(e.target.value)}><option value="">Sin cuenta</option>
      {own.length > 0 && <optgroup label="Tu dinero">{list(own)}</optgroup>}
      {debts.length > 0 && <optgroup label={spending ? "A crédito (aumenta lo que debes)" : "Deudas (baja lo que debes)"}>{list(debts)}</optgroup>}</select>
      {chosen && spending && <small>{chosen.type === "prestamo" ? `Aumenta lo que debes en ${chosen.name}. Si es tu mensualidad, no es un gasto: regístrala como pago de deuda.` : `Aumenta lo que debes en ${chosen.name}. ${from ?? "Tu dinero"} baja hasta que la pagues.`}</small>}
    </label>
  );
}
