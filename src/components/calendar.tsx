"use client";

import { useState } from "react";
import type { FormOptions } from "@/server/session";
import { MovementForm } from "./movement-form";
import { RecurrenceForm } from "./recurrence-form";
import { Modal } from "./ui";

export interface Cell { date: string; day: string; title: string; out: boolean; past: boolean; low: boolean; items: { title: string; amount: string; positive: boolean }[]; summary: string; balance: string | null }

export function Calendar({ cells, options, initial }: { cells: Cell[]; options: FormOptions; initial: number }) {
  const [at, setAt] = useState(initial);
  const c = cells[at] ?? cells[0]!;
  return (
    <div className="mosaic">
      <div className="calendar">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => <b key={d}>{d}</b>)}
        {cells.map((x, i) => (
          <button key={x.date} type="button" className={`cell${x.past ? " past" : ""}${x.out ? " out" : ""}${x.low ? " low" : ""}`} aria-pressed={i === at} aria-label={`${x.title}. ${x.items.map((y) => `${y.title} ${y.amount}`).join(", ")}${x.balance ? `. Tendrás ${x.balance}` : ""}`} onClick={() => setAt(i)}>
            <b>{x.day}</b>
            {x.items.slice(0, 1).map((y, k) => <span key={k}>{y.title}<br /><strong className={y.positive ? "" : "hot"}>{y.amount}</strong></span>)}
            {x.items.length > 1 && <span>y {x.items.length - 1} más</span>}
            {x.summary && <span>{x.summary}</span>}
            {x.balance && <span className="foot num">{x.balance}</span>}
          </button>
        ))}
      </div>
      <aside className="tile dark cell-panel" style={{ flex: "1 1 17rem" }} aria-live="polite">
        <h2 style={{ fontSize: "1.375rem" }}>{c.title}</h2>
        {c.items.length ? <ul className="rows plain">{c.items.map((y, k) => <li key={k}><span className="grow">{y.title}</span><strong className={`num ${y.positive ? "" : "hot"}`}>{y.amount}</strong></li>)}</ul> : <p>{c.summary || (c.past ? "No hubo movimientos." : "No hay nada programado.")}</p>}
        {c.balance && <div>Tendrás<p className="big">{c.balance}</p></div>}
        <Modal key={`g${c.date}`} trigger="Agregar gasto en este día" title="Agregar gasto"><MovementForm options={options} type="gasto" date={c.date} /></Modal>
        {!c.past && <Modal key={`r${c.date}`} trigger="Programar algo que se repite" title="Programar movimiento" className="button quiet"><RecurrenceForm options={options} date={c.date} /></Modal>}
      </aside>
    </div>
  );
}
