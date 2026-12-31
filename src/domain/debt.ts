/** Pago de una deuda a mensualidades fijas. Montos en centavos; `annualRate` es nominal anual sin IVA. */
export const VAT = 0.16;
export const MAX_MONTHS = 600;
export interface DebtMonth { month: number; interest: number; paid: number; balance: number }
export interface Payoff { months: number; interest: number; total: number; last: number; schedule: DebtMonth[] }

export const monthlyDebtRate = (annualRate: number, vat: boolean) => (annualRate / 1200) * (vat ? 1 + VAT : 1);

/** null si el pago no cubre los intereses o tomaría más de 50 años. */
export function payoff(balance: number, payment: number, annualRate: number, vat: boolean): Payoff | null {
  const r = monthlyDebtRate(annualRate, vat), schedule: DebtMonth[] = [];
  let left = balance, interest = 0, total = 0;
  for (let month = 1; left > 0; month++) {
    const cost = Math.round(left * r);
    if (payment <= cost || month > MAX_MONTHS) return null;
    const paid = Math.min(payment, left + cost);
    left = left + cost - paid; interest += cost; total += paid;
    schedule.push({ month, interest: cost, paid, balance: left });
  }
  return { months: schedule.length, interest, total, last: schedule.at(-1)?.paid ?? 0, schedule };
}

/** Pago mínimo, en centavos, para terminar en `months` mensualidades. */
export function paymentFor(balance: number, months: number, annualRate: number, vat: boolean): number {
  const r = monthlyDebtRate(annualRate, vat);
  let pay = Math.ceil(r ? (balance * r) / (1 - (1 + r) ** -months) : balance / months);
  // El redondeo de cada mes puede dejar unos centavos para un mes más.
  for (let i = 0; i < 1000 && (payoff(balance, pay, annualRate, vat)?.months ?? Infinity) > months; i++) pay++;
  return pay;
}
