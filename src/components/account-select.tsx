"use client";

import Link from "next/link";
import { useState } from "react";
import { formatMoney } from "@/domain/money";
import type { FormOptions } from "@/server/session";

type Option = FormOptions["accounts"][number];
const isDebt = (a: Option) => a.type === "tarjeta" || a.type === "prestamo";

/** Explica por qué una cuenta de inversión no aparece y cómo hacer que aparezca. */
export function HeldHint({ held }: { held: { id: string; name: string }[] }) {
  if (!held.length) return null;
  return <p className="hint">¿Buscas {held.map((a, i) => <span key={a.id}>{i > 0 ? " o " : ""}<Link href={`/inversiones/${a.id}`}>{a.name}</Link></span>)}? Está como inversión. Ábrela y elige «Contarlo como disponible» para usarla aquí.</p>;
}

/** Separa tu dinero de lo que es crédito, y explica qué pasa si eliges una deuda. */
export function AccountSelect({ label, accounts, value: initial, spending }: { label: string; accounts: Option[]; value: string; spending: boolean }) {
  const [value, setValue] = useState(initial);
  const own = accounts.filter((a) => !isDebt(a)), cards = accounts.filter((a) => a.type === "tarjeta"), loans = accounts.filter((a) => a.type === "prestamo" && (!spending || a.id === initial)), debts = [...cards, ...loans], chosen = debts.find((a) => a.id === value);
  const list = (items: Option[]) => items.map((a) => <option key={a.id} value={a.id}>{a.name}{spending && a.available !== null ? ` (quedan ${formatMoney(a.available)})` : ""}</option>);
  const from = accounts.find((a) => a.id === chosen?.payFromId)?.name;
  return (
    <label>{label}<select name="accountId" value={value} onChange={(e) => setValue(e.target.value)}><option value="">Sin cuenta</option>
      {own.length > 0 && <optgroup label="Tu dinero">{list(own)}</optgroup>}
      {cards.length > 0 && <optgroup label="Tarjetas de crédito">{list(cards)}</optgroup>}{loans.length > 0 && <optgroup label="Préstamos">{list(loans)}</optgroup>}</select>
      {chosen && spending && <small>{chosen.type === "prestamo" ? `Aumenta lo que debes en ${chosen.name}. Si es tu mensualidad, no es un gasto: regístrala como pago de deuda.` : `Aumenta lo que debes en ${chosen.name}. ${from ?? "Tu dinero"} baja hasta que la pagues.`}</small>}
    </label>
  );
}
