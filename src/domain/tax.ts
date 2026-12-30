import { UserError, pesosToCents } from "./money";
import type { FiscalPeriod, TaxBracket } from "./tax-params";

export type Regime = "sueldos" | "asimilados" | "resico" | "empresarial";
export type PayPeriod = "semanal" | "quincenal" | "mensual";

export const REGIMES: Record<Regime, string> = {
  sueldos: "Sueldos y salarios",
  asimilados: "Asimilados a salarios",
  resico: "RESICO",
  empresarial: "Actividad empresarial y profesional",
};

export const PERIOD_DAYS: Record<PayPeriod, number> = { semanal: 7, quincenal: 15, mensual: 30.4 };

export interface OtherDeduction { name: string; kind: "monto" | "porcentaje"; /** centavos o porcentaje */ value: number }

export interface NetInput {
  regime: Regime;
  period: PayPeriod;
  gross: number;
  aguinaldoDays: number;
  vacationDays: number;
  vacationPremium: number;
  others: OtherDeduction[];
  /** El cliente es persona moral y retiene ISR. */
  clientWithholds: boolean;
  /** Mes del año (1–12), para la tarifa acumulada. */
  month: number;
  /** Actividad empresarial: deducciones del mes y acumulados de enero al mes anterior. */
  deductions: number;
  priorIncome: number;
  priorDeductions: number;
  priorPaid: number;
}

export interface Line { label: string; cents: number; detail?: string }
export interface IsrExplanation { base: number; lowerLimit: number; fixedFee: number; excess: number; rate: number; isr: number }
export interface NetResult {
  gross: number; isrBeforeSubsidy: number; subsidy: number; isr: number;
  imss: Line[]; imssTotal: number; others: Line[]; othersTotal: number;
  withheld: number; toPay: number; net: number; effectiveRate: number;
  explanation: IsrExplanation | null; monthlyGross: number; monthlyNet: number;
  sbcDaily: number | null; integrationFactor: number | null;
  warnings: string[]; paramsId: string;
}

export const MIN_BENEFITS = { aguinaldoDays: 15, vacationDays: 12, vacationPremium: 25 };

/** Aplica una tarifa por excedente. `multiple` escala la tabla mensual para pagos acumulados. */
export function applyBrackets(table: TaxBracket[], base: number, multiple = 1): IsrExplanation {
  if (base <= 0) return { base: 0, lowerLimit: 0, fixedFee: 0, excess: 0, rate: 0, isr: 0 };
  // Al acumular, cada límite inferior es el límite superior anterior × meses + 1 centavo.
  const lower = (b: TaxBracket) => (pesosToCents(b.limiteInferior) - 1) * multiple + 1;
  let row = table[0]!;
  for (const b of table) if (base >= lower(b)) row = b;
  const lowerLimit = lower(row);
  const fixedFee = pesosToCents(row.cuotaFija) * multiple;
  const excess = base - lowerLimit;
  return { base, lowerLimit, fixedFee, excess, rate: row.tasa, isr: fixedFee + Math.round((excess * row.tasa) / 100) };
}

function otherLines(others: OtherDeduction[], gross: number): Line[] {
  return others.map((o) => ({
    label: o.name,
    cents: o.kind === "monto" ? o.value : Math.round((gross * o.value) / 100),
    detail: o.kind === "porcentaje" ? `${o.value}% del bruto` : undefined,
  }));
}

export function calculateNet(input: NetInput, p: FiscalPeriod): NetResult {
  if (!Number.isInteger(input.gross) || input.gross <= 0) throw new UserError("El ingreso bruto debe ser mayor que cero.");
  if ((input.regime === "resico" || input.regime === "empresarial") && input.period !== "mensual") {
    throw new UserError("Este régimen se calcula por mes.");
  }
  const { gross } = input;
  const warnings: string[] = [];
  const others = otherLines(input.others, gross);
  const othersTotal = others.reduce((s, l) => s + l.cents, 0);
  const days = PERIOD_DAYS[input.period];
  const toMonth = (cents: number) => Math.round((cents * 30.4) / days);

  let explanation: IsrExplanation | null = null;
  let isrBeforeSubsidy = 0, subsidy = 0, withheld = 0;
  let imss: Line[] = [];
  let sbcDaily: number | null = null, integrationFactor: number | null = null;

  if (input.regime === "sueldos" || input.regime === "asimilados") {
    explanation = applyBrackets(p.tarifa[input.period], gross);
    isrBeforeSubsidy = explanation.isr;
    if (input.regime === "sueldos") {
      const dailyPesos = gross / 100 / days;
      if (dailyPesos <= p.salarioMinimoDiario + 0.005) {
        explanation = null;
        isrBeforeSubsidy = 0;
        warnings.push("Es salario mínimo: no se retiene ISR ni se descuenta tu cuota del IMSS.");
        if (dailyPesos < p.salarioMinimoDiario - 0.005) warnings.push(`El monto está por debajo del salario mínimo general de $${p.salarioMinimoDiario} diarios. Revisa que corresponda al periodo elegido.`);
      } else {
        const monthlyLimit = p.subsidioLimiteMensual;
        const limit = input.period === "mensual" ? monthlyLimit : (monthlyLimit / 30.4) * days;
        if (gross <= pesosToCents(limit)) {
          const monthlyUma = Math.round(p.umaDiaria * 30.4 * 100) / 100;
          const monthlySubsidy = (monthlyUma * p.subsidioPctUma) / 100;
          const amount = input.period === "mensual" ? monthlySubsidy : (monthlySubsidy / 30.4) * days;
          subsidy = Math.min(isrBeforeSubsidy, pesosToCents(amount));
        }
        integrationFactor = Math.round(((365 + input.aguinaldoDays + (input.vacationDays * input.vacationPremium) / 100) / 365) * 10_000) / 10_000;
        sbcDaily = Math.min(dailyPesos * integrationFactor, p.umaDiaria * p.imss.topeUma);
        const sbc = sbcDaily * days;
        const excess = Math.max(0, sbcDaily - 3 * p.umaDiaria) * days;
        const line = (label: string, base: number, rate: number): Line => ({ label, cents: pesosToCents((base * rate) / 100), detail: `${rate}%` });
        imss = [
          line("Enfermedad y maternidad, excedente", excess, p.imss.excedente3Uma),
          line("Enfermedad y maternidad, en dinero", sbc, p.imss.enfermedadDinero),
          line("Gastos médicos de pensionados", sbc, p.imss.gastosMedicosPensionados),
          line("Invalidez y vida", sbc, p.imss.invalidezVida),
          line("Cesantía y vejez", sbc, p.imss.cesantiaVejez),
        ];
      }
    }
  } else if (input.regime === "resico") {
    const row = p.resico.find((r) => r.hasta === null || gross <= pesosToCents(r.hasta))!;
    isrBeforeSubsidy = Math.round((gross * row.tasa) / 100);
    explanation = { base: gross, lowerLimit: 0, fixedFee: 0, excess: gross, rate: row.tasa, isr: isrBeforeSubsidy };
    if (input.clientWithholds) withheld = Math.round((gross * 1.25) / 100);
    const cap = pesosToCents(p.resicoTopeAnual);
    if (input.priorIncome + gross > cap) warnings.push("Con este ingreso rebasas el tope anual de RESICO; ya no podrías tributar en este régimen.");
    else if (gross * 12 > cap) warnings.push("Si cobras esto todos los meses, rebasarías el tope anual de RESICO.");
  } else {
    const base = input.priorIncome + gross - input.priorDeductions - input.deductions;
    explanation = applyBrackets(p.tarifa.mensual, Math.max(0, base), input.month);
    isrBeforeSubsidy = Math.max(0, explanation.isr - input.priorPaid);
    if (input.clientWithholds) withheld = Math.round((gross * 10) / 100);
    if (base <= 0) warnings.push("Tus deducciones acumuladas igualan o superan tus ingresos: no hay ISR provisional este mes.");
  }

  const imssTotal = imss.reduce((s, l) => s + l.cents, 0);
  const isr = isrBeforeSubsidy - subsidy;
  // La retención es un anticipo: si excede el ISR del mes, el dinero igual no se recibe ahora.
  const toPay = Math.max(0, isr - withheld);
  if (withheld > isr) warnings.push("Tu cliente retiene más ISR del que corresponde a este mes; la diferencia queda como saldo a tu favor.");
  const taxOut = withheld > 0 ? withheld + toPay : isr;
  const net = gross - taxOut - imssTotal - othersTotal;
  if (net < 0) warnings.push("Los descuentos superan el ingreso. Revisa los montos.");

  return {
    gross, isrBeforeSubsidy, subsidy, isr, imss, imssTotal, others, othersTotal, withheld, toPay, net,
    effectiveRate: (isr / gross) * 100, explanation, monthlyGross: toMonth(gross), monthlyNet: toMonth(net),
    sbcDaily, integrationFactor, warnings, paramsId: p.id,
  };
}
