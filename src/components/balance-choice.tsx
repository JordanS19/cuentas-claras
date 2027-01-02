"use client";

import { useState } from "react";
import { type Effect, movesBalance } from "@/domain/balance";
import { formatDate } from "@/domain/dates";
import type { FormOptions } from "@/server/session";

type Account = FormOptions["accounts"][number];

/** Deja elegir si el movimiento cambia el saldo. Si no se toca, decide la fecha y no se guarda ninguna elección. */
export function BalanceChoice({ accounts, date, today, movement }: { accounts: Account[]; date: string; today: string; movement?: Effect }) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const known = accounts.flatMap((a) => (a.captured ? [{ ...a, captured: a.captured }] : []));
  if (!known.length || !date) return null;
  const moved = known.filter((a) => movesBalance(date, a.captured, movement));
  const usual = moved.length === known.length ? true : moved.length ? null : false;
  const value = picked ?? usual, names = (l: Account[]) => l.map((a) => a.name).join(" y ");
  const debt = known.length === 1 && ["tarjeta", "prestamo"].includes(known[0]!.type), what = debt ? "lo que debes en" : known.length > 1 ? "los saldos de" : "el saldo de";
  const verb = known.length > 1 ? "cambian" : "cambia", newest = known.length === 1 ? ` Lo capturaste el ${formatDate(known[0]!.captured.on)}.` : "";
  return (
    <div className="form" style={{ gap: ".5rem" }}>
      <input type="hidden" name="moves" value={picked === null || picked === usual ? "" : picked ? "si" : "no"} />
      <fieldset className="chips"><legend>¿Cambiar {what} {names(known)}?</legend>{([[true, "Sí, cambiarlo"], [false, "No, ya lo incluye"]] as const).map(([v, l]) => <label key={l}><input type="radio" name="movesChoice" checked={value === v} onChange={() => setPicked(v)} /><span>{known.length > 1 ? l.replace("cambiarlo", "cambiarlos").replace("lo incluye", "lo incluyen") : l}</span></label>)}</fieldset>
      <p className="hint" aria-live="polite">{value === null
        ? <>Por la fecha, solo cambia el saldo de {names(moved)}.</>
        : value ? <>{what[0]!.toUpperCase() + what.slice(1)} {names(known)} {verb}{date > today ? ` el ${formatDate(date)}` : ""}.</>
        : <>Queda en tu historial y {what} {names(known)} no {verb}.{newest}</>}</p>
    </div>
  );
}
