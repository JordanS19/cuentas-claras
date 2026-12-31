"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormOptions } from "@/server/session";
import type { Movement } from "@/server/services/movements";
import { MovementForm } from "./movement-form";
import { MovementList } from "./movement-list";
import { EditOccurrence, type Occurrence } from "./occurrence-form";
import { RecurrenceForm } from "./recurrence-form";
import { Modal } from "./ui";

export interface CellItem { title: string; amount: string; positive: boolean; note: string; occurrence: Occurrence | null; movement: Movement | null; cardId: string | null }
export interface Cell { date: string; day: string; title: string; out: boolean; past: boolean; today: boolean; low: boolean; items: CellItem[]; skipped: CellItem[]; done: Movement[]; marks: string[]; summary: string[]; opening: string; balance: string | null }

export function Calendar({ cells, options, initial }: { cells: Cell[]; options: FormOptions; initial: number }) {
  const [at, setAt] = useState(initial);
  const c = cells[at] ?? cells[0]!;
  return (
    <div className="mosaic">
      <div className="calendar">
        {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => <b key={d}>{d}</b>)}
        {cells.map((x, i) => (
          <button key={x.date} type="button" className={`cell${x.past ? " past" : ""}${x.out ? " out" : ""}${x.low ? " low" : ""}`} aria-pressed={i === at} aria-label={`${x.title}. ${x.marks.map((y) => `${y}. `).join("")}${x.items.map((y) => `${y.title} ${y.amount}`).join(", ")}${x.summary.join(", ")}${x.balance ? `. ${x.today ? "Tienes" : "Tendrás"} ${x.balance}` : ""}`} onClick={() => setAt(i)}>
            <b>{x.day}</b>
            {x.marks.map((y) => <span key={y} className="mark">{y}</span>)}
            {x.items.slice(0, 1).map((y, k) => <span key={k}>{y.title}<br /><strong className={y.positive ? "" : "hot"}>{y.amount}</strong></span>)}
            {x.items.length > 1 && <span>y {x.items.length - 1} más</span>}
            {x.summary.map((y) => <span key={y}>{y}</span>)}
            {x.balance && <span className="foot num">{x.balance}</span>}
          </button>
        ))}
      </div>
      <aside className="tile dark cell-panel" style={{ flex: "1 1 17rem" }} aria-live="polite">
        <h2 style={{ fontSize: "1.375rem" }}>{c.title}</h2>
        {c.marks.map((y) => <p key={y}><strong>{y}</strong></p>)}
        {c.done.length > 0 && <><MovementList movements={c.done} options={options} dates={false} /><p className="hint">Toca uno para corregirlo. Si viene de un programado, los demás no cambian.</p></>}
        {!c.done.length && !c.items.length && !c.skipped.length && !c.marks.length && <p>{c.past ? "No hubo movimientos." : "No hay nada programado."}</p>}
        {c.items.length > 0 && <div className="split"><span>Empiezas con</span><strong className="num">{c.opening}</strong></div>}
        {c.items.length + c.skipped.length > 0 && <ul className="rows plain">
          {c.items.map((y, k) => <li key={k}><span className="grow">{y.title}{y.note && <small>{y.note}</small>}</span><strong className={`num ${y.positive ? "" : "hot"}`}>{y.amount}</strong>
            <span style={{ flexBasis: "100%" }}>{y.occurrence ? <EditOccurrence key={y.occurrence.id + y.occurrence.date} o={y.occurrence} /> : y.movement && <Modal trigger="Editar" title="Editar movimiento" className="link" label={`Editar ${y.title}`}><MovementForm options={options} movement={y.movement} /></Modal>}{y.cardId && <Link href={`/cuentas/${y.cardId}`}>Ver tarjeta y anotar pago</Link>}</span></li>)}
          {c.skipped.map((y, k) => <li key={`s${k}`}><span className="grow">{y.title}<small>Esta vez no ocurre</small></span>{y.occurrence && <EditOccurrence key={y.occurrence.id + y.occurrence.date} o={y.occurrence} />}</li>)}
        </ul>}
        {c.balance && <div>{c.today ? "Tienes" : "Tendrás"}<p className="big">{c.balance}</p></div>}
        <Modal key={`g${c.date}`} trigger="Agregar gasto en este día" title="Agregar gasto"><MovementForm options={options} type="gasto" date={c.date} /></Modal>
        {!c.past && <Modal key={`r${c.date}`} trigger="Programar algo que se repite" title="Programar movimiento" className="button quiet"><RecurrenceForm options={options} date={c.date} /></Modal>}
      </aside>
    </div>
  );
}
