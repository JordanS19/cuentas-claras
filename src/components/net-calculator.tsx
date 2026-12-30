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
  return (
    <div className="calc">
      <div className="form">
        <label>Régimen fiscal<select value={regime} onChange={(e) => setRegime(e.target.value as Regime)}>{Object.entries(REGIMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <div className="pair">
          <label>{byMonth ? "Cobrado en el mes, sin IVA" : "Ingreso bruto"}<input inputMode="decimal" autoComplete="off" placeholder="0.00" value={f.gross} onChange={set("gross")} /></label>
          {!byMonth && <label>Periodo<select value={period} onChange={(e) => setPeriod(e.target.value as PayPeriod)}><option value="semanal">Semana</option><option value="quincenal">Quincena</option><option value="mensual">Mes</option></select></label>}
        </div>
        <label>Mes del cálculo<select value={month} onChange={(e) => setMonth(e.target.value)}>{years.map((y) => <optgroup key={y} label={y}>{months.filter((m) => m.startsWith(y)).map((m) => <option key={m} value={m}>{formatMonth(`${m}-01`)}</option>)}</optgroup>)}</select></label>
        {regime === "sueldos" && <details><summary>Prestaciones</summary><div className="fields three">
          <label>Días de aguinaldo<input inputMode="numeric" value={f.aguinaldo} onChange={set("aguinaldo")} /></label>
          <label>Días de vacaciones<input inputMode="numeric" value={f.vacaciones} onChange={set("vacaciones")} /></label>
          <label>Prima vacacional (%)<input inputMode="decimal" value={f.prima} onChange={set("prima")} /></label></div>
          <p className="hint">Empieza con los mínimos de ley.</p></details>}
        {byMonth && <label className="check"><input type="checkbox" checked={withholds} onChange={(e) => setWithholds(e.target.checked)} />Mi cliente es persona moral y me retiene {regime === "resico" ? "1.25%" : "10%"} de ISR</label>}
        {regime === "empresarial" && <label>Deducciones del mes<input inputMode="decimal" placeholder="0.00" value={f.deductions} onChange={set("deductions")} /></label>}
        {byMonth && <details><summary>De enero al mes anterior</summary><div className="form">
          <label>Ingresos cobrados<input inputMode="decimal" placeholder="0.00" value={f.priorIncome} onChange={set("priorIncome")} /></label>
          {regime === "empresarial" && <><label>Deducciones<input inputMode="decimal" placeholder="0.00" value={f.priorDeductions} onChange={set("priorDeductions")} /></label>
            <label>ISR ya pagado y retenido<input inputMode="decimal" placeholder="0.00" value={f.priorPaid} onChange={set("priorPaid")} /></label></>}</div></details>}
        <fieldset className="others"><legend>Otros descuentos</legend>
          {others.map((o, i) => { const upd = (p: Partial<Other>) => setOthers(others.map((x, j) => (j === i ? { ...x, ...p } : x))); return (
            <div key={i} className="other"><input aria-label="Nombre del descuento" placeholder="Infonavit" value={o.name} maxLength={60} onChange={(e) => upd({ name: e.target.value })} /><input aria-label="Valor del descuento" inputMode="decimal" placeholder="0" value={o.value} onChange={(e) => upd({ value: e.target.value })} />
              <select aria-label="Tipo de descuento" value={o.kind} onChange={(e) => upd({ kind: e.target.value as Other["kind"] })}><option value="monto">$</option><option value="porcentaje">%</option></select><button type="button" className="link" aria-label={`Quitar ${o.name || "descuento"}`} onClick={() => setOthers(others.filter((_, j) => j !== i))}>Quitar</button></div>); })}
          {others.length < 10 && <button type="button" className="link" onClick={() => setOthers([...others, { name: "", kind: "monto", value: "" }])}>Agregar descuento</button>}
        </fieldset>
      </div>

      <div className="receipt" aria-live="polite">
        {error ? <p className="form-error">{error}</p> : !r || !input ? <p className="empty">Escribe tu ingreso para ver cuánto te queda y qué se descuenta.</p> : (
          <>
            <table className="ledger"><tbody>
              <tr><th scope="row">Bruto</th><td className="num">{formatMoney(r.gross)}</td></tr>
              <tr><th scope="row">{regime === "sueldos" ? "ISR antes de subsidio" : "ISR del mes"}</th><td className="num">−{formatMoney(r.isrBeforeSubsidy)}</td></tr>
              {regime === "sueldos" && <tr><th scope="row">Subsidio para el empleo</th><td className="num">{r.subsidy ? "+" : ""}{formatMoney(r.subsidy)}</td></tr>}
              {r.withheld > 0 && <><tr className="sub"><th scope="row">Ya retenido por tu cliente</th><td className="num">{formatMoney(r.withheld)}</td></tr><tr className="sub"><th scope="row">Te falta apartar para el SAT</th><td className="num">{formatMoney(r.toPay)}</td></tr></>}
              {r.imss.map((l) => <tr key={l.label}><th scope="row">IMSS, {l.label.toLowerCase()} <small>{l.detail}</small></th><td className="num">−{formatMoney(l.cents)}</td></tr>)}
              {r.others.map((l, i) => <tr key={i}><th scope="row">{l.label} {l.detail && <small>{l.detail}</small>}</th><td className="num">−{formatMoney(l.cents)}</td></tr>)}
              <tr className="total"><th scope="row">Neto por {PERIOD_LABEL[input.period]}</th><td className="num">{formatMoney(r.net)}</td></tr>
            </tbody></table>
            {input.period !== "mensual" && <p>Equivale a <b className="num">{formatMoney(r.monthlyNet)}</b> netos al mes, de {formatMoney(r.monthlyGross)} brutos.</p>}
            {r.warnings.map((w) => <p key={w} className="note warn">{w}</p>)}
            <p className="note">Es una estimación, no asesoría fiscal. Tu recibo puede variar por prestaciones, faltas u otros conceptos.</p>
            {r.explanation && <details open><summary>Cómo se calculó el ISR</summary>
              {regime === "resico" ? <p>La tasa de {formatPercent(r.explanation.rate, 2)} se aplica a todo lo cobrado en el mes.</p> : (
                <table className="ledger small"><tbody>
                  <tr><th scope="row">{regime === "empresarial" ? "Ingresos menos deducciones del año" : "Ingreso gravado"}</th><td className="num">{formatMoney(r.explanation.base)}</td></tr>
                  <tr><th scope="row">Límite inferior del renglón</th><td className="num">{formatMoney(r.explanation.lowerLimit)}</td></tr>
                  <tr><th scope="row">Excedente</th><td className="num">{formatMoney(r.explanation.excess)}</td></tr>
                  <tr><th scope="row">Tasa sobre el excedente</th><td className="num">{formatPercent(r.explanation.rate, 2)}</td></tr>
                  <tr><th scope="row">Cuota fija</th><td className="num">{formatMoney(r.explanation.fixedFee)}</td></tr>
                  {regime === "empresarial" && input.priorPaid > 0 && <tr><th scope="row">ISR ya pagado y retenido</th><td className="num">−{formatMoney(input.priorPaid)}</td></tr>}
                </tbody></table>)}
              <p>Tasa efectiva: <b>{formatPercent(r.effectiveRate, 2)}</b> de tu bruto{regime === "sueldos" ? ", después de subsidio" : ""}.</p></details>}
            <details><summary>Parámetros usados</summary>
              <p>Vigentes del {formatDate(params.vigenteDesde)} al {formatDate(params.vigenteHasta)}. {params.tarifa.fuente}. UMA diaria: ${params.umaDiaria}. Salario mínimo diario: ${params.salarioMinimoDiario}.{r.sbcDaily !== null && ` Salario base de cotización: $${r.sbcDaily.toFixed(2)} diarios (factor ${r.integrationFactor}).`}</p></details>
            {params.provisionales.length > 0 && <div className="note warn"><strong>Algunos parámetros son provisionales</strong><ul>{params.provisionales.map((p) => <li key={p}>{p}.</li>)}</ul></div>}
            {r.net > 0 && <Modal trigger="Guardar como ingreso recurrente" title="Guardar ingreso recurrente">
              <ActionForm action={saveNetAction} submit="Guardar ingreso">
                <p className="answer"><b className="num">{formatMoney(r.net)}</b> cada {PERIOD_LABEL[input.period]}</p>
                <input type="hidden" name="input" value={JSON.stringify(input)} /><input type="hidden" name="month" value={month} />
                <label>Descripción<input name="description" defaultValue={byMonth ? "Ingreso neto" : "Sueldo neto"} maxLength={200} /></label>
                <div className="pair"><label>Primer pago<input type="date" name="nextDate" min={options.today} defaultValue={options.today} required /></label>
                  <label>Categoría<select name="categoryId" required defaultValue={options.categories.find((c) => c.name === (byMonth ? "Freelance" : "Sueldo"))?.id}>{options.categories.filter((c) => c.type === "ingreso").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
                <label>Cuenta<select name="accountId"><option value="">Sin cuenta</option>{options.accounts.filter((a) => a.currency === "MXN" && ["debito", "efectivo", "ahorro"].includes(a.type)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
                <p className="hint">Si el primer pago es hoy, se registra de inmediato.</p>
              </ActionForm></Modal>}
          </>
        )}
      </div>
    </div>
  );
}
