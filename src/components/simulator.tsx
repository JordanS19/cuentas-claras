"use client";

import { type ReactNode, useId, useState } from "react";
import { addMonths, formatDate, formatMonth, formatShortMonth, fullMonthsBetween, isISODate } from "@/domain/dates";
import { futureValue, monthsLeft, monthsToReach, project, requiredContribution, scenarioRates } from "@/domain/growth";
import { centsToInput, formatMoney, formatPercent, parseMoney, parsePercent } from "@/domain/money";
import { LineChart } from "./chart";
import { Meter } from "./bits";

/** Barra para explorar y campo para escribir el número exacto. */
export function Slider({ label, value, onChange, min, max, step, prefix, suffix }: { label: string; value: string; onChange: (v: string) => void; min: number; max: number; step: number; prefix?: ReactNode; suffix?: ReactNode }) {
  const id = useId(), number = Number(value.replace(/[,$\s]/g, ""));
  return (
    <div className="slider">
      <div className="split"><label htmlFor={id}>{label}</label><span className="affix">{prefix}<input id={id} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />{suffix}</span></div>
      <input type="range" aria-label={`${label}, barra`} min={min} max={max} step={step} value={Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
const roundUp = (pesos: number) => { const mag = 10 ** Math.max(2, Math.floor(Math.log10(Math.max(1, pesos)))); return Math.ceil(pesos / mag) * mag; };

export function Projection({ today, initial, contribution, rate, months, target }: { today: string; initial: number; contribution: number; rate: number; months: number; target?: number }) {
  const rates = scenarioRates(rate), growing = rate > 0;
  const runs = { conservador: project(initial, contribution, rates.conservador, months), esperado: project(initial, contribution, rate, months), optimista: project(initial, contribution, rates.optimista, months) };
  const every = months <= 24 ? 3 : 12;
  const rows = runs.esperado.filter((p) => p.month > 0 && (p.month % every === 0 || p.month === months));
  const last = (k: keyof typeof runs) => runs[k].at(-1)!;
  return (
    <>
      <LineChart title="Proyección del saldo" labels={runs.esperado.map((p) => formatShortMonth(addMonths(today, p.month)))}
        series={growing ? [{ key: "total", label: "Total", values: runs.esperado.map((p) => p.value) }, { key: "tuyo", label: "Lo que tú pones", dash: "6 5", values: runs.esperado.map((p) => p.contributed) }] : [{ key: "total", label: "Ahorro", values: runs.esperado.map((p) => p.value) }]}
        band={growing ? { label: "3 puntos más o menos", low: runs.conservador.map((p) => p.value), high: runs.optimista.map((p) => p.value) } : undefined} />
      {growing && <p>Entre <b className="num">{formatMoney(last("conservador").value)}</b> ({formatPercent(rates.conservador, 2)}) y <b className="num">{formatMoney(last("optimista").value)}</b> ({formatPercent(rates.optimista, 2)}). No está garantizado, y no descuenta impuestos, comisiones ni inflación.{target !== undefined && last("conservador").value < target && " En el escenario conservador no alcanzas la meta."}</p>}
      <details><summary>Ver la proyección en tabla</summary>
        <div className="scroll"><table className="data"><thead><tr><th>Fecha</th><th className="r">Tú pones</th>{growing && <><th className="r">Intereses</th><th className="r">Conservador</th></>}<th className="r">{growing ? "Esperado" : "Ahorro"}</th>{growing && <th className="r">Optimista</th>}</tr></thead>
          <tbody>{rows.map((p) => <tr key={p.month}><td>{formatMonth(addMonths(today, p.month))}</td><td className="r num">{formatMoney(p.contributed)}</td>{growing && <><td className="r num">{formatMoney(p.interest)}</td><td className="r num">{formatMoney(runs.conservador[p.month]!.value)}</td></>}<td className="r num">{formatMoney(p.value)}</td>{growing && <td className="r num">{formatMoney(runs.optimista[p.month]!.value)}</td>}</tr>)}</tbody></table></div>
      </details>
    </>
  );
}

export interface GoalOption { id: string; name: string; balance: number; target: number; targetDate: string; rate: number; required: number }

/** «¿Y si aporto más?»: mueve la aportación y cambia la fecha. No toca la meta guardada. */
export function GoalWhatIf({ today, goals, average }: { today: string; goals: GoalOption[]; average: number | null }) {
  const [id, setId] = useState(goals[0]!.id);
  const g = goals.find((x) => x.id === id) ?? goals[0]!;
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const max = Math.max(2_000, roundUp((g.required * 3) / 100)), step = max >= 20_000 ? 500 : max >= 5_000 ? 100 : 50;
  const value = amounts[g.id] ?? String(Math.ceil(g.required / 100 / step) * step);
  let cents: number | null = null;
  try { cents = parseMoney(value, { allowZero: true }); } catch { /* se avisa abajo */ }
  const months = cents === null ? null : monthsToReach(g.target, g.balance, cents, g.rate), left = monthsLeft(today, g.targetDate);
  const diff = months === null ? 0 : left - months;
  const count = (k: number) => (k === 1 ? "Un mes" : `${k} meses`);
  return (
    <section className="tile lilac">
      <div className="head"><h2>¿Y si aporto más?</h2>{goals.length > 1 && <div className="inline">{goals.map((x) => <button key={x.id} type="button" className="chip" aria-pressed={x.id === g.id} onClick={() => setId(x.id)}>{x.name}</button>)}</div>}</div>
      <div className="mosaic">
        <div style={{ flex: "1 1 18rem" }}><Slider label="Aportación al mes" prefix="$" value={value} onChange={(v) => setAmounts({ ...amounts, [g.id]: v })} min={0} max={max} step={step} /></div>
        <div style={{ flex: "1 1 18rem" }} aria-live="polite">{cents === null ? <p className="form-error">Escribe un monto válido.</p> : months === null ? <p className="big sm">A ese ritmo no llegas a la meta.</p> : <>Llegas a la meta en<p className="big">{formatMonth(addMonths(today, months)).toLowerCase()}</p>{diff > 0 ? `${count(diff)} antes de tu fecha.` : diff === 0 ? "Justo a tiempo." : `${count(-diff)} después de tu fecha.`}</>}</div>
      </div>
      {months !== null && <div aria-hidden><Meter percent={left ? (months / left) * 100 : 100} label="" tone={months > left ? "thick over" : "thick"} /><div className="split"><span>Hoy</span><span>Tu fecha: {formatDate(g.targetDate)}</span></div></div>}
      {cents !== null && average !== null && cents > average && <p className="note">{average > 0 ? `Es más de lo que te queda al mes, unos ${formatMoney(average)}.` : "Hoy no te queda dinero al mes para esto."}</p>}
      <p>Simular no cambia tu meta.</p>
    </section>
  );
}

/** Simulador completo de una meta: monto, fecha, aportación y tasa. */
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
    <section className="tile lilac">
      <h2>Simula otros escenarios</h2>
      <div className="fields four">
        <label>Monto<input inputMode="decimal" value={v.target} onChange={set("target")} /></label>
        <label>Fecha<input type="date" value={v.date} min={today} onChange={set("date")} /></label>
        <label>Aportación al mes<input inputMode="decimal" value={v.contribution} onChange={set("contribution")} placeholder={out ? centsToInput(out.required) : ""} /></label>
        <label>Tasa anual (%)<input inputMode="decimal" value={v.rate} onChange={set("rate")} /></label>
      </div>
      <p>Deja vacía la aportación para calcular la necesaria. Simular no cambia tu meta. <button type="button" className="link" onClick={() => setV(start)}>Restablecer</button></p>
      {error ? <p className="form-error" role="alert">{error}</p> : out && (
        <>
          <p aria-live="polite" style={{ fontSize: "1.0625rem" }}>
            {v.contribution.trim()
              ? <>Con <b className="num">{formatMoney(out.contribution)}</b> al mes tendrías <b className="num">{formatMoney(futureValue(balance, out.contribution, out.rate, out.months))}</b> el {formatDate(v.date, "long")}. {out.reach === null ? "A ese ritmo no alcanzas la meta." : out.reach === 0 ? "Ya alcanzaste la meta." : `Llegarías a la meta en ${formatMonth(addMonths(today, out.reach)).toLowerCase()}.`}</>
              : <>Necesitas aportar <b className="num">{formatMoney(out.required)}</b> al mes durante {out.months} {out.months === 1 ? "mes" : "meses"}.</>}
          </p>
          {average !== null && out.contribution > average && <p className="note">{average > 0 ? `Es más de lo que te queda al mes, unos ${formatMoney(average)}.` : "Hoy no te queda dinero al mes para esto."}</p>}
          <Projection today={today} initial={balance} contribution={out.contribution} rate={out.rate} months={out.months} target={out.target} />
        </>
      )}
    </section>
  );
}

/** Interés compuesto partiendo del valor actual del portafolio. */
export function GrowthSimulator({ today, initial }: { today: string; initial: number }) {
  const [v, setV] = useState({ initial: centsToInput(Math.max(0, initial)), contribution: "2000", rate: "9", years: "10" });
  const set = (k: keyof typeof v) => (x: string) => setV({ ...v, [k]: x });
  let error = "", out: { initial: number; contribution: number; rate: number; months: number } | null = null;
  try {
    const years = Number(v.years);
    if (!Number.isInteger(years) || years < 1 || years > 50) throw new Error("El plazo debe ser de 1 a 50 años.");
    out = { initial: parseMoney(v.initial || "0", { label: "El monto inicial", allowZero: true }), contribution: parseMoney(v.contribution || "0", { label: "La aportación", allowZero: true }), rate: parsePercent(v.rate, "La tasa anual"), months: years * 12 };
  } catch (e) { error = (e as Error).message; }
  const end = out && futureValue(out.initial, out.contribution, out.rate, out.months), put = out && out.initial + out.contribution * out.months;
  return (
    <section className="tile lilac">
      <div className="mosaic" style={{ gap: "1.5rem 2.5rem" }}>
        <div className="stack" style={{ flex: "1 1 17rem" }}><h2>Proyecta tu crecimiento</h2>
          <Slider label="Empiezas con" prefix="$" value={v.initial} onChange={set("initial")} min={0} max={Math.max(10_000, roundUp((initial / 100) * 2))} step={500} />
          <Slider label="Aportas al mes" prefix="$" value={v.contribution} onChange={set("contribution")} min={0} max={20_000} step={250} />
          <Slider label="Crece al año" suffix="%" value={v.rate} onChange={set("rate")} min={0} max={20} step={0.5} />
          <Slider label="Durante" suffix="años" value={v.years} onChange={set("years")} min={1} max={50} step={1} />
        </div>
        <div className="stack" style={{ flex: "1.7 1 20rem" }}>
          {error || !out ? <p className="form-error" role="alert">{error}</p> : <><div aria-live="polite">Tendrías<p className="big">{formatMoney(end!)}</p><span className="num">{formatMoney(put!)}</span> tuyos y <span className="num">{formatMoney(end! - put!)}</span> de intereses</div><Projection today={today} {...out} /></>}
        </div>
      </div>
    </section>
  );
}
