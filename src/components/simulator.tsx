"use client";

import { useState } from "react";
import { addMonths, formatDate, formatMonth, formatShortMonth, fullMonthsBetween, isISODate } from "@/domain/dates";
import { futureValue, monthsToReach, project, requiredContribution, scenarioRates } from "@/domain/growth";
import { centsToInput, formatMoney, formatPercent, parseMoney, parsePercent } from "@/domain/money";
import { LineChart, type Series } from "./chart";

const COLORS = { conservador: "#2F6FD0", esperado: "#B0185E", optimista: "#C47A00", aportado: "#5F6178" };

export function Projection({ today, initial, contribution, rate, months, target }: { today: string; initial: number; contribution: number; rate: number; months: number; target?: number }) {
  const rates = scenarioRates(rate);
  const growing = rate > 0;
  const runs = { conservador: project(initial, contribution, rates.conservador, months), esperado: project(initial, contribution, rate, months), optimista: project(initial, contribution, rates.optimista, months) };
  const line = (key: keyof typeof runs): Series => ({ key, label: key[0]!.toUpperCase() + key.slice(1), color: COLORS[key], values: runs[key].map((p) => p.value) });
  const series: Series[] = growing
    ? [line("optimista"), line("esperado"), line("conservador"), { key: "aportado", label: "Aportado", color: COLORS.aportado, dash: "5 4", values: runs.esperado.map((p) => p.contributed) }]
    : [{ ...line("esperado"), label: "Ahorro" }];
  const labels = runs.esperado.map((p) => formatShortMonth(addMonths(today, p.month)));
  const every = months <= 24 ? 3 : 12;
  const rows = runs.esperado.filter((p) => p.month > 0 && (p.month % every === 0 || p.month === months));
  const last = (k: keyof typeof runs) => runs[k].at(-1)!;
  return (
    <section className="projection" aria-label="Proyección">
      {growing && (
        <table className="scenarios"><caption className="sr">Escenarios al final del plazo</caption>
          <thead><tr><th>Escenario</th><th className="r">Tasa anual</th><th className="r">Aportado</th><th className="r">Intereses</th><th className="r">Total</th></tr></thead>
          <tbody>{(["conservador", "esperado", "optimista"] as const).map((k) => (
            <tr key={k}><th scope="row">{k[0]!.toUpperCase() + k.slice(1)}</th><td className="r num">{formatPercent(rates[k], 2)}</td><td className="r num">{formatMoney(last(k).contributed)}</td><td className="r num">{formatMoney(last(k).interest)}</td><td className="r num"><strong>{formatMoney(last(k).value)}</strong>{target !== undefined && <small>{last(k).value >= target ? "Alcanza la meta" : `Faltan ${formatMoney(target - last(k).value)}`}</small>}</td></tr>
          ))}</tbody></table>
      )}
      <LineChart title="Proyección del saldo" series={series} labels={labels} />
      {growing && <p className="hint">Los rendimientos no están garantizados. El escenario conservador usa 3 puntos menos que tu tasa y el optimista, 3 más. No se descuentan impuestos, comisiones ni inflación.</p>}
      <details><summary>Ver la proyección en tabla</summary>
        <div className="scroll"><table><thead><tr><th>Fecha</th><th className="r">Aportado</th>{growing && <><th className="r">Intereses</th><th className="r">Conservador</th></>}<th className="r">{growing ? "Esperado" : "Ahorro"}</th>{growing && <th className="r">Optimista</th>}</tr></thead>
          <tbody>{rows.map((p) => <tr key={p.month}><td>{formatMonth(addMonths(today, p.month))}</td><td className="r num">{formatMoney(p.contributed)}</td>{growing && <><td className="r num">{formatMoney(p.interest)}</td><td className="r num">{formatMoney(runs.conservador[p.month]!.value)}</td></>}<td className="r num">{formatMoney(p.value)}</td>{growing && <td className="r num">{formatMoney(runs.optimista[p.month]!.value)}</td>}</tr>)}</tbody></table></div>
      </details>
    </section>
  );
}

/** Simulador de una meta: recalcula en pantalla sin tocar la meta guardada. */
export function GoalSimulator({ today, balance, target, targetDate, rate, average }: { today: string; balance: number; target: number; targetDate: string; rate: number; average: number | null }) {
  const start = { target: centsToInput(target), date: targetDate > today ? targetDate : addMonths(today, 12), contribution: "", rate: String(rate) };
  const [v, setV] = useState(start);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  let error = "", out: { months: number; target: number; contribution: number; rate: number; required: number; reach: number | null } | null = null;
  try {
    const t = parseMoney(v.target, { label: "El monto" }), r = parsePercent(v.rate, "La tasa anual");
    if (!isISODate(v.date) || v.date <= today) throw new Error("La fecha debe ser posterior a hoy.");
    const months = Math.max(1, fullMonthsBetween(today, v.date));
    if (months > 720) throw new Error("Elige un plazo de hasta 60 años.");
    const required = requiredContribution(t, balance, r, months);
    const contribution = v.contribution.trim() ? parseMoney(v.contribution, { label: "La aportación", allowZero: true }) : required;
    out = { months, target: t, contribution, rate: r, required, reach: monthsToReach(t, balance, contribution, r) };
  } catch (e) { error = (e as Error).message; }
  return (
    <div>
      <div className="fields">
        <label>Monto<input inputMode="decimal" value={v.target} onChange={set("target")} /></label>
        <label>Fecha<input type="date" value={v.date} min={today} onChange={set("date")} /></label>
        <label>Aportación al mes<input inputMode="decimal" value={v.contribution} onChange={set("contribution")} placeholder={out ? centsToInput(out.required) : ""} /></label>
        <label>Tasa anual (%)<input inputMode="decimal" value={v.rate} onChange={set("rate")} /></label>
      </div>
      <p className="hint">Deja vacía la aportación para calcular la necesaria. Simular no cambia tu meta. <button type="button" className="link" onClick={() => setV(start)}>Restablecer</button></p>
      {error ? <p className="form-error" role="alert">{error}</p> : out && (
        <>
          <p className="answer" aria-live="polite">
            {v.contribution.trim()
              ? <>Con <b className="num">{formatMoney(out.contribution)}</b> al mes tendrías <b className="num">{formatMoney(futureValue(balance, out.contribution, out.rate, out.months))}</b> el {formatDate(v.date, "long")}. {out.reach === null ? "A ese ritmo no alcanzas la meta." : out.reach === 0 ? "Ya alcanzaste la meta." : `Llegarías a la meta en ${formatMonth(addMonths(today, out.reach)).toLowerCase()}.`}</>
              : <>Necesitas aportar <b className="num">{formatMoney(out.required)}</b> al mes durante {out.months} {out.months === 1 ? "mes" : "meses"}.</>}
          </p>
          {average !== null && out.contribution > average && <p className="note warn">Es más que tu balance mensual promedio de {formatMoney(average)}.</p>}
          <Projection today={today} initial={balance} contribution={out.contribution} rate={out.rate} months={out.months} target={out.target} />
        </>
      )}
    </div>
  );
}

/** Interés compuesto libre, partiendo del valor actual del portafolio. */
export function GrowthSimulator({ today, initial }: { today: string; initial: number }) {
  const [v, setV] = useState({ initial: centsToInput(Math.max(0, initial)), contribution: "2000.00", rate: "9", years: "10" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  let error = "", out: { initial: number; contribution: number; rate: number; months: number } | null = null;
  try {
    const years = Number(v.years);
    if (!Number.isInteger(years) || years < 1 || years > 50) throw new Error("El plazo debe ser de 1 a 50 años.");
    out = { initial: parseMoney(v.initial || "0", { label: "El monto inicial", allowZero: true }), contribution: parseMoney(v.contribution || "0", { label: "La aportación", allowZero: true }), rate: parsePercent(v.rate, "La tasa anual"), months: years * 12 };
  } catch (e) { error = (e as Error).message; }
  return (
    <div>
      <div className="fields">
        <label>Monto inicial<input inputMode="decimal" value={v.initial} onChange={set("initial")} /></label>
        <label>Aportación al mes<input inputMode="decimal" value={v.contribution} onChange={set("contribution")} /></label>
        <label>Tasa anual efectiva (%)<input inputMode="decimal" value={v.rate} onChange={set("rate")} /></label>
        <label>Años<input inputMode="numeric" value={v.years} onChange={set("years")} /></label>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : out && <Projection today={today} {...out} />}
    </div>
  );
}
