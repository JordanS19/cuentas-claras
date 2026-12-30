/**
 * Crecimiento con interés compuesto y aportaciones al final de cada mes.
 * Montos en centavos; tasas anuales efectivas en porcentaje (10 = 10%).
 */
import { type ISODate, addMonths, fullMonthsBetween } from "./dates";

/** Tasa mensual equivalente: 12 meses compuestos dan exactamente la tasa anual. */
export function monthlyRate(annualPercent: number): number {
  return Math.pow(1 + annualPercent / 100, 1 / 12) - 1;
}

export function futureValue(initial: number, contribution: number, annualPercent: number, months: number): number {
  const r = monthlyRate(annualPercent);
  if (r === 0) return Math.round(initial + contribution * months);
  const g = Math.pow(1 + r, months);
  return Math.round(initial * g + (contribution * (g - 1)) / r);
}

/** A = (M − S(1+r)^n)·r / ((1+r)^n − 1). Redondea hacia arriba al centavo para sí llegar a la meta. */
export function requiredContribution(target: number, initial: number, annualPercent: number, months: number): number {
  if (initial >= target) return 0;
  const n = Math.max(1, months);
  const r = monthlyRate(annualPercent);
  const raw = r === 0
    ? (target - initial) / n
    : ((target - initial * Math.pow(1 + r, n)) * r) / (Math.pow(1 + r, n) - 1);
  return Math.max(0, Math.ceil(Number(raw.toFixed(4))));
}

/** Meses para llegar a la meta, o null si a ese ritmo no se alcanza en 100 años. */
export function monthsToReach(target: number, initial: number, contribution: number, annualPercent: number): number | null {
  if (initial >= target) return 0;
  const r = monthlyRate(annualPercent);
  let balance = initial;
  for (let month = 1; month <= 1200; month++) {
    balance = balance * (1 + r) + contribution;
    if (Math.round(balance) >= target) return month;
  }
  return null;
}

export interface ProjectionPoint { month: number; contributed: number; value: number; interest: number }

export function project(initial: number, contribution: number, annualPercent: number, months: number): ProjectionPoint[] {
  return Array.from({ length: months + 1 }, (_, month) => {
    const contributed = initial + contribution * month;
    const value = futureValue(initial, contribution, annualPercent, month);
    return { month, contributed, value, interest: value - contributed };
  });
}

export function scenarioRates(annualPercent: number, spread = 3) {
  return {
    conservador: Math.max(0, annualPercent - spread),
    esperado: annualPercent,
    optimista: annualPercent + spread,
  };
}

export type GoalStatus = "completa" | "a tiempo" | "atrasada" | "vencida";

export interface GoalPlan {
  target: number; targetDate: ISODate; annualPercent: number;
  /** Punto de partida del plan contra el que se mide el avance. */
  planStart: ISODate; planInitial: number;
}

export function monthsLeft(today: ISODate, targetDate: ISODate): number {
  return targetDate <= today ? 0 : Math.max(1, fullMonthsBetween(today, targetDate));
}

export function goalProgress(plan: GoalPlan, balance: number, monthlyPace: number, today: ISODate) {
  const left = monthsLeft(today, plan.targetDate);
  const total = Math.max(1, fullMonthsBetween(plan.planStart, plan.targetDate));
  const elapsed = Math.min(total, fullMonthsBetween(plan.planStart, today));
  const planned = requiredContribution(plan.target, plan.planInitial, plan.annualPercent, total);
  const expected = Math.min(plan.target, futureValue(plan.planInitial, planned, plan.annualPercent, elapsed));
  const status: GoalStatus = balance >= plan.target ? "completa" : left === 0 ? "vencida" : balance >= expected ? "a tiempo" : "atrasada";
  const months = monthlyPace > 0 || plan.annualPercent > 0 ? monthsToReach(plan.target, balance, Math.max(0, monthlyPace), plan.annualPercent) : null;
  return {
    status, expected, monthsLeft: left,
    percent: Math.min(100, Math.max(0, (balance / plan.target) * 100)),
    required: left === 0 ? Math.max(0, plan.target - balance) : requiredContribution(plan.target, balance, plan.annualPercent, left),
    estimatedDate: months === null ? null : addMonths(today, months),
  };
}
