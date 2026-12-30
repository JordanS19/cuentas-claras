"use client";

import { useState } from "react";
import { saveNetAction } from "@/app/actions";
import { formatDate, formatMonth } from "@/domain/dates";
import { formatMoney, formatPercent, parseMoney } from "@/domain/money";
import { MIN_BENEFITS, type NetInput, type NetResult, type PayPeriod, REGIMES, type Regime, calculateNet } from "@/domain/tax";
import { type FiscalPeriod, periodFor } from "@/domain/tax-params";
import type { FormOptions } from "@/server/session";
import { ActionForm, Modal } from "./ui";

interface Other { name: string; kind: "monto" | "porcentaje"; value: string }
const PERIOD_LABEL: Record<PayPeriod, string> = { semanal: "semana", quincenal: "quincena", mensual: "mes" };

export function NetCalculator({ periods, options }: { periods: FiscalPeriod[]; options: FormOptions }) {
  const months: string[] = [];
  for (const p of periods) for (let [y, m] = p.vigenteDesde.split("-").map(Number) as [number, number]; `${y}-${String(m).padStart(2, "0")}-01` <= p.vigenteHasta; m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, "0")}`);
  const current = options.today.slice(0, 7);
  const [regime, setRegime] = useState<Regime>("sueldos");
  const [period, setPeriod] = useState<PayPeriod>("mensual");
  const [month, setMonth] = useState(months.includes(current) ? current : months.at(-1)!);
  const [f, setF] = useState({ gross: "", aguinaldo: String(MIN_BENEFITS.aguinaldoDays), vacaciones: String(MIN_BENEFITS.vacationDays), prima: String(MIN_BENEFITS.vacationPremium), deductions: "", priorIncome: "", priorDeductions: "", priorPaid: "" });
  const [withholds, setWithholds] = useState(false);
  const [others, setOthers] = useState<Other[]>([]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const byMonth = regime === "resico" || regime === "empresarial";
  const params = periodFor(periods, month);

  let error = "", input: NetInput | null = null, r: NetResult | null = null;
  if (f.gross.trim()) try {
    const zero = (v: string, label: string) => parseMoney(v || "0", { label, allowZero: true });
    const number = (v: string, label: string, max: number) => { const x = Number(v); if (!v.trim() || !Number.isFinite(x) || x < 0 || x > max) throw new Error(`${label} debe ser un número entre 0 y ${max}.`); return x; };
    const acc = regime === "empresarial";
    input = {
      regime, period: byMonth ? "mensual" : period, gross: parseMoney(f.gross, { label: "El ingreso bruto" }),
      ...(regime === "sueldos" ? { aguinaldoDays: number(f.aguinaldo, "Días de aguinaldo", 365), vacationDays: number(f.vacaciones, "Días de vacaciones", 365), vacationPremium: number(f.prima, "Prima vacacional", 1000) } : MIN_BENEFITS),
      others: others.filter((o) => o.value.trim()).map((o) => ({ name: o.name.trim() || "Otro descuento", kind: o.kind, value: o.kind === "monto" ? zero(o.value, "El descuento") : number(o.value, "El porcentaje", 100) })),
      clientWithholds: byMonth && withholds, month: Number(month.slice(5)),
      deductions: acc ? zero(f.deductions, "Deducciones del mes") : 0,
      priorIncome: byMonth ? zero(f.priorIncome, "Ingresos anteriores") : 0,
      priorDeductions: acc ? zero(f.priorDeductions, "Deducciones anteriores") : 0,
      priorPaid: acc ? zero(f.priorPaid, "ISR anterior") : 0,
    };
    r = calculateNet(input, params);
  } catch (e) { error = (e as Error).message; input = null; }

  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const chips = <T extends string>(legend: string, options: [T, string][], value: T, pick: (v: T) => void) => (
    <fieldset className="chips"><legend>{legend}</legend>{options.map(([k, label]) => <label key={k}><input type="radio" name={legend} checked={value === k} onChange={() => pick(k)} /><span>{label}</span></label>)}</fieldset>
  );
  const taxTotal = r ? (r.withheld > 0 ? r.withheld + r.toPay : r.isr) : 0;
  const parts = r ? ([["Para ti", Math.max(0, r.net), "#241a3d"], ["ISR", taxTotal, "#5b3fb0"], ["IMSS", r.imssTotal, "#ffb38a"], ["Otros descuentos", r.othersTotal, "#f3efff"]] as const).filter((x) => x[1] > 0) : [];
  return (
    <div className="mosaic">
      <section className="tile" style={{ flex: "1 1 20rem" }}><div className="form">
        <label className="amount">{byMonth ? "Cobraste en el mes, sin IVA" : "Ganas, antes de descuentos"}<span className="peso"><span aria-hidden>$</span><input inputMode="decimal" autoComplete="off" placeholder="0.00" value={f.gross} onChange={set("gross")} /></span></label>
        {!byMonth && chips("Cada", [["semanal", "Semana"], ["quincenal", "Quincena"], ["mensual", "Mes"]], period, setPeriod)}
        {chips("Régimen fiscal", Object.entries(REGIMES) as [Regime, string][], regime, setRegime)}
        <label>Mes del cálculo<select value={month} onChange={(e) => setMonth(e.target.value)}>{years.map((y) => <optgroup key={y} label={y}>{months.filter((m) => m.startsWith(y)).map((m) => <option key={m} value={m}>{formatMonth(`${m}-01`)}</option>)}</optgroup>)}</select></label>
        {byMonth && <label className="check"><input type="checkbox" checked={withholds} onChange={(e) => setWithholds(e.target.checked)} />Mi cliente es persona moral y me retiene {regime === "resico" ? "1.25%" : "10%"} de ISR</label>}
        {regime === "empresarial" && <label>Deducciones del mes<input inputMode="decimal" placeholder="0.00" value={f.deductions} onChange={set("deductions")} /></label>}
        {byMonth && <details><summary>De enero al mes anterior</summary><div className="form">
          <label>Ingresos cobrados<input inputMode="decimal" placeholder="0.00" value={f.priorIncome} onChange={set("priorIncome")} /></label>
          {regime === "empresarial" && <><label>Deducciones<input inputMode="decimal" placeholder="0.00" value={f.priorDeductions} onChange={set("priorDeductions")} /></label>
            <label>ISR ya pagado y retenido<input inputMode="decimal" placeholder="0.00" value={f.priorPaid} onChange={set("priorPaid")} /></label></>}</div></details>}
        {regime === "sueldos" && <details><summary>Prestaciones</summary><div className="fields three">
          <label>Días de aguinaldo<input inputMode="numeric" value={f.aguinaldo} onChange={set("aguinaldo")} /></label>
          <label>Días de vacaciones<input inputMode="numeric" value={f.vacaciones} onChange={set("vacaciones")} /></label>
          <label>Prima vacacional (%)<input inputMode="decimal" value={f.prima} onChange={set("prima")} /></label></div>
          <p className="hint" style={{ marginTop: ".5rem" }}>Empieza con los mínimos de ley.</p></details>}
        <fieldset className="others"><legend>Otros descuentos</legend>
          {others.map((o, i) => { const upd = (p: Partial<Other>) => setOthers(others.map((x, j) => (j === i ? { ...x, ...p } : x))); return (
            <div key={i} className="other"><input aria-label="Nombre del descuento" placeholder="Infonavit" value={o.name} maxLength={60} onChange={(e) => upd({ name: e.target.value })} /><input aria-label="Valor del descuento" inputMode="decimal" placeholder="0" value={o.value} onChange={(e) => upd({ value: e.target.value })} />
              <select aria-label="Tipo de descuento" value={o.kind} onChange={(e) => upd({ kind: e.target.value as Other["kind"] })}><option value="monto">$</option><option value="porcentaje">%</option></select><button type="button" className="link" aria-label={`Quitar ${o.name || "descuento"}`} onClick={() => setOthers(others.filter((_, j) => j !== i))}>Quitar</button></div>); })}
          {others.length < 10 && <button type="button" className="link" onClick={() => setOthers([...others, { name: "", kind: "monto", value: "" }])}>Agregar descuento</button>}
        </fieldset>
      </div></section>

      <section className="tile lilac receipt" style={{ flex: "1.7 1 21rem" }} aria-live="polite">
        {error ? <p className="form-error">{error}</p> : !r || !input ? <p className="big sm">Escribe lo que ganas y aquí verás a dónde se va cada peso.</p> : (
          <>
            <div><h2>Te quedan {{ semanal: "a la semana", quincenal: "a la quincena", mensual: "al mes" }[input.period]}</h2><p className="big xl">{formatMoney(r.net)}</p>{input.period !== "mensual" && <p>Son <b className="num">{formatMoney(r.monthlyNet)}</b> al mes, de {formatMoney(r.monthlyGross)} brutos.</p>}</div>
            <div className="netbar" role="img" aria-label={parts.map((x) => `${x[0]}, ${formatMoney(x[1])}`).join("; ")}>{parts.map((x) => <i key={x[0]} style={{ flex: `${x[1]} 1 0`, background: x[2] }} />)}</div>
            <table className="ledger"><tbody>
              {parts.map((x) => <tr key={x[0]}><th scope="row"><i className="dot" style={{ background: x[2] }} />{x[0]}</th><td className="num">{formatMoney(x[1])}</td></tr>)}
              {r.withheld > 0 && <><tr className="sub"><th scope="row">Ya retenido por tu cliente</th><td className="num">{formatMoney(r.withheld)}</td></tr><tr className="sub"><th scope="row">Te falta apartar para el SAT</th><td className="num">{formatMoney(r.toPay)}</td></tr></>}
            </tbody></table>
            {r.warnings.map((w) => <p key={w} className="note">{w}</p>)}
            <details><summary>Ver el cálculo completo</summary>
              <table className="ledger"><tbody>
                <tr><th scope="row">Bruto</th><td className="num">{formatMoney(r.gross)}</td></tr>
                <tr><th scope="row">{regime === "sueldos" ? "ISR antes de subsidio" : "ISR del mes"}</th><td className="num">−{formatMoney(r.isrBeforeSubsidy)}</td></tr>
                {regime === "sueldos" && <tr><th scope="row">Subsidio para el empleo</th><td className="num">{r.subsidy ? "+" : ""}{formatMoney(r.subsidy)}</td></tr>}
                {r.imss.map((l) => <tr key={l.label}><th scope="row">IMSS, {l.label.toLowerCase()} <small>{l.detail}</small></th><td className="num">−{formatMoney(l.cents)}</td></tr>)}
                {r.others.map((l, i) => <tr key={i}><th scope="row">{l.label} {l.detail && <small>{l.detail}</small>}</th><td className="num">−{formatMoney(l.cents)}</td></tr>)}
              </tbody></table>
              {r.explanation && (regime === "resico" ? <p style={{ marginTop: ".75rem" }}>La tasa de {formatPercent(r.explanation.rate, 2)} se aplica a todo lo cobrado en el mes.</p> : <>
                <h3>Cómo sale el ISR</h3>
                <table className="ledger"><tbody>
                  <tr><th scope="row">{regime === "empresarial" ? "Ingresos menos deducciones del año" : "Ingreso gravado"}</th><td className="num">{formatMoney(r.explanation.base)}</td></tr>
                  <tr><th scope="row">Límite inferior del renglón</th><td className="num">{formatMoney(r.explanation.lowerLimit)}</td></tr>
                  <tr><th scope="row">Excedente</th><td className="num">{formatMoney(r.explanation.excess)}</td></tr>
                  <tr><th scope="row">Tasa sobre el excedente</th><td className="num">{formatPercent(r.explanation.rate, 2)}</td></tr>
                  <tr><th scope="row">Cuota fija</th><td className="num">{formatMoney(r.explanation.fixedFee)}</td></tr>
                  {regime === "empresarial" && input.priorPaid > 0 && <tr><th scope="row">ISR ya pagado y retenido</th><td className="num">−{formatMoney(input.priorPaid)}</td></tr>}
                </tbody></table></>)}
              <p style={{ marginTop: ".75rem" }}>Tasa efectiva: <b>{formatPercent(r.effectiveRate, 2)}</b> de tu bruto{regime === "sueldos" ? ", después de subsidio" : ""}.</p>
              <p>Parámetros vigentes del {formatDate(params.vigenteDesde)} al {formatDate(params.vigenteHasta)}. {params.tarifa.fuente}. UMA diaria: ${params.umaDiaria}. Salario mínimo diario: ${params.salarioMinimoDiario}.{r.sbcDaily !== null && ` Salario base de cotización: $${r.sbcDaily.toFixed(2)} diarios (factor ${r.integrationFactor}).`}</p></details>
            {params.provisionales.length > 0 && <div className="note"><strong>Algunos parámetros son provisionales</strong><ul>{params.provisionales.map((p) => <li key={p}>{p}.</li>)}</ul></div>}
            <p>Es una estimación, no asesoría fiscal. Tu recibo puede variar por prestaciones, faltas u otros conceptos.</p>
            {r.net > 0 && <div><Modal trigger="Guardar como ingreso" title="Guardar como ingreso">
              <ActionForm action={saveNetAction} submit="Guardar ingreso">
                <p><b className="num" style={{ fontSize: "1.5rem" }}>{formatMoney(r.net)}</b> cada {PERIOD_LABEL[input.period]}</p>
                <input type="hidden" name="input" value={JSON.stringify(input)} /><input type="hidden" name="month" value={month} />
                <label>Descripción<input name="description" defaultValue={byMonth ? "Ingreso neto" : "Sueldo neto"} maxLength={200} /></label>
                <div className="pair"><label>Primer pago<input type="date" name="nextDate" min={options.today} defaultValue={options.today} required /></label>
                  <label>Categoría<select name="categoryId" required defaultValue={options.categories.find((c) => c.name === (byMonth ? "Freelance" : "Sueldo"))?.id}>{options.categories.filter((c) => c.type === "ingreso").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
                <label>Cuenta<select name="accountId"><option value="">Sin cuenta</option>{options.accounts.filter((a) => a.currency === "MXN" && ["debito", "efectivo", "ahorro"].includes(a.type)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
                <p className="hint">Se registra solo en cada fecha. Si el primer pago es hoy, se registra de inmediato.</p>
              </ActionForm></Modal></div>}
          </>
        )}
      </section>
    </div>
  );
}
