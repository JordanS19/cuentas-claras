"use client";

import { useState } from "react";
import { addMonths, formatDate, formatMonth, formatShortMonth, fullMonthsBetween, isISODate } from "@/domain/dates";
import { MAX_MONTHS, type Payoff, monthlyDebtRate, paymentFor, payoff } from "@/domain/debt";
import { centsToInput, formatMoney, parseMoney, parsePercent } from "@/domain/money";
import type { Recurrence } from "@/server/services/recurrences";
import type { FormOptions } from "@/server/session";
import { LineChart } from "./chart";
import { RecurrenceForm } from "./recurrence-form";
import { Slider } from "./simulator";
import { Modal } from "./ui";

const span = (n: number) => { const y = Math.floor(n / 12), m = n % 12; return [y && `${y} ${y === 1 ? "año" : "años"}`, m && `${m} ${m === 1 ? "mes" : "meses"}`].filter(Boolean).join(" y "); };
/** Redondea hacia arriba a un número fácil de recordar. */
const nice = (cents: number) => { const p = cents / 100, step = p >= 20_000 ? 1_000 : p >= 5_000 ? 500 : p >= 1_000 ? 100 : 50; return Math.ceil(p / step) * step * 100; };

export interface DebtInfo { id: string; name: string; currency: string; owed: number; rate: number | null; card: boolean }
/**
 * «Si pago tanto, ¿cuándo termino?» y al revés. No cambia la deuda; solo se guarda algo si la persona programa el pago.
 * `current` es lo que hoy tiene programado al mes y `first`, la fecha del siguiente pago.
 */
export function DebtSimulator({ debt: d, first, current, scheduled, options }: { debt: DebtInfo; first: string; current: number | null; scheduled: Recurrence | null; options: FormOptions }) {
  const [mode, setMode] = useState<"pago" | "fecha">("pago");
  const [rate, setRate] = useState(d.rate === null ? "" : String(d.rate)), [vat, setVat] = useState(true);
  const suggested = current ?? nice(paymentFor(d.owed, 24, d.rate ?? 0, true));
  const [pay, setPay] = useState(centsToInput(suggested)), [date, setDate] = useState(addMonths(first, 23));
  const money = (c: number) => formatMoney(c, d.currency), whole = (c: number) => money(Math.round(c / 100) * 100).replace(/\.00/, ""), when = (n: number) => addMonths(first, n - 1), day = (n: number) => formatMonth(when(n)).toLowerCase();

  let error = "", payment = 0, annual = 0, plan: Payoff | null = null;
  try {
    if (!rate.trim()) throw new Error("Escribe la tasa anual para calcular los intereses. Pon 0 si es sin intereses.");
    annual = parsePercent(rate, "La tasa anual", 500);
    if (mode === "pago") payment = parseMoney(pay, { label: "El pago" });
    else {
      if (!isISODate(date) || date < first) throw new Error(`Elige una fecha desde el ${formatDate(first)}, tu próximo pago.`);
      const n = fullMonthsBetween(first, date) + 1;
      if (n > MAX_MONTHS) throw new Error("Elige una fecha dentro de los próximos 50 años.");
      payment = paymentFor(d.owed, n, annual, vat);
    }
    plan = payoff(d.owed, payment, annual, vat);
  } catch (e) { error = (e as Error).message; }
  const cost = Math.round(d.owed * monthlyDebtRate(annual, vat));
  const now = !error && current && current !== payment ? payoff(d.owed, current, annual, vat) : null;
  const steps = plan ? [1.1, 1.25, 1.5].map((k) => nice(payment * k)).filter((p, i, l) => p > payment && l.indexOf(p) === i).map((p) => ({ p, r: payoff(d.owed, p, annual, vat)! })).filter((x) => x.r.months < plan!.months) : [];
  const length = Math.max(plan?.months ?? 0, now?.months ?? 0), curve = (p: Payoff) => Array.from({ length: length + 1 }, (_, i) => (i ? (p.schedule[i - 1]?.balance ?? 0) : d.owed));
  const every = (plan?.months ?? 0) <= 24 ? 3 : 12, max = Math.max(1_000, (nice(Math.max(suggested * 3, cost * 2)) / 100));
  const saved = plan && now ? now.interest - plan.interest : 0, sooner = plan && now ? now.months - plan.months : 0;
  const end = plan && when(plan.months), monthly = scheduled?.frequency === "mensual" ? scheduled : null;

  return (
    <section className="tile lilac" id="simular">
      <div className="head"><h2>Simula cómo terminar de pagarla</h2><div className="inline" role="group" aria-label="Qué quieres calcular">{([["pago", "Sé cuánto puedo pagar"], ["fecha", "Quiero terminar en una fecha"]] as const).map(([k, l]) => <button key={k} type="button" className="chip" aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}</div></div>
      <div className="mosaic" style={{ gap: "1.5rem 2.5rem" }}>
        <div className="stack" style={{ flex: "1 1 17rem" }}>
          {mode === "pago" ? <Slider label="Pagas al mes" prefix="$" value={pay} onChange={setPay} min={0} max={max} step={max >= 20_000 ? 500 : max >= 5_000 ? 100 : 50} /> : <div className="fields" style={{ gridTemplateColumns: "1fr" }}><label>Último pago<input type="date" value={date} min={first} onChange={(e) => setDate(e.target.value)} /></label></div>}
          <Slider label="Tasa anual" suffix="%" value={rate} onChange={setRate} min={0} max={d.card ? 120 : 60} step={0.5} />
          <label className="check"><input type="checkbox" checked={vat} onChange={(e) => setVat(e.target.checked)} />Sumar 16% de IVA a los intereses</label>
          <small>Lo cobran las tarjetas y los créditos de consumo. Los hipotecarios para vivienda, no.</small>
        </div>
        <div className="stack" style={{ flex: "1.7 1 20rem" }} aria-live="polite">
          {error ? <p className="form-error">{error}</p> : !plan ? <><p className="big sm">Con {money(payment)} al mes no terminas</p><p>{payment <= cost ? <>Solo los intereses son unos <b className="num">{money(cost)}</b> al mes, así que la deuda no baja. Paga más que eso.</> : "Tomaría más de 50 años. Sube el pago."}</p></> : <>
            <div>{mode === "pago" ? "Terminas en" : "Tienes que pagar al mes"}<p className="big">{mode === "pago" ? day(plan.months) : money(payment)}</p><span>{plan.months === 1 ? "Un solo pago" : `${plan.months} pagos (${span(plan.months)})`}{mode === "fecha" && `, hasta ${day(plan.months)}`}</span></div>
            <dl className="facts"><div><dt>Intereses</dt><dd className="num">{money(plan.interest)}</dd></div><div><dt>Pagas en total</dt><dd className="num">{money(plan.total)}</dd></div><div><dt>Último pago</dt><dd className="num">{money(plan.last)}</dd></div></dl>
            {now ? <p className="note">{sooner > 0 ? <>Terminas <b>{span(sooner)} antes</b> que con tu pago actual de {money(current!)} y ahorras <b className="num">{money(saved)}</b> de intereses.</> : sooner < 0 ? <>Terminas {span(-sooner)} después que con tu pago actual de {money(current!)} y pagas <b className="num">{money(-saved)}</b> más de intereses.</> : <>Terminas el mismo mes que con tu pago actual de {money(current!)}{saved !== 0 && <>, con {money(Math.abs(saved))} {saved > 0 ? "menos" : "más"} de intereses</>}.</>}</p>
              : current && current !== payment ? <p className="note">Con tu pago actual de {money(current)} no terminarías: no cubre los intereses.</p> : null}
          </>}
        </div>
      </div>
      {plan && !error && <>
        {steps.length > 0 && <div className="scroll"><table className="data"><thead><tr><th>Al mes</th><th>Terminas</th><th className="r">Intereses</th><th className="r">Ahorras</th></tr></thead><tbody>{steps.map(({ p, r }) => <tr key={p}><td className="num">{whole(p)}</td><td>{formatShortMonth(when(r.months))}</td><td className="r num">{whole(r.interest)}</td><td className="r num">{whole(plan!.interest - r.interest)}</td></tr>)}</tbody></table></div>}
        {plan.months > 1 && <LineChart title="Lo que debes mes a mes" labels={Array.from({ length: length + 1 }, (_, i) => (i ? formatShortMonth(when(i)) : "hoy"))} series={[{ key: "plan", label: now ? "Con este pago" : "Lo que debes", values: curve(plan) }, ...(now ? [{ key: "hoy", label: "Con tu pago actual", dash: "6 5", values: curve(now) }] : [])]} />}
        <details><summary>Ver pagos en tabla</summary><div className="scroll"><table className="data"><thead><tr><th>Fecha</th><th className="r">Pago</th><th className="r">Intereses</th><th className="r">Queda</th></tr></thead><tbody>{plan.schedule.filter((x) => x.month === 1 || x.month % every === 0 || x.month === plan!.months).map((x) => <tr key={x.month}><td>{formatDate(when(x.month))}</td><td className="r num">{money(x.paid)}</td><td className="r num">{money(x.interest)}</td><td className="r num">{money(x.balance)}</td></tr>)}</tbody></table></div></details>
        {d.currency === "MXN" && (!scheduled || (monthly && monthly.amount !== payment)) && <div><Modal trigger={monthly ? "Cambiar mi pago programado a este" : "Programar este pago"} title={`${monthly ? "Cambiar" : "Programar"} pago de ${d.name}`}><RecurrenceForm key={`${payment}${end}`} options={options} debt={d.id} r={monthly ? { ...monthly, amount: payment, endDate: end } : undefined} date={first} amount={payment} end={end!} /></Modal></div>}
      </>}
      <small>Es un estimado{d.card ? ", sin compras nuevas ni meses sin intereses" : ""} y sin comisiones ni seguros. Tu banco puede calcular los intereses por día. Simular no cambia tu deuda.</small>
    </section>
  );
}
