import { monthlyDebtRate, paymentFor, payoff } from "@/domain/debt";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { addMonths, fullMonthsBetween, nextOccurrence, todayIn } from "@/domain/dates";
import { futureValue, goalProgress, monthsToReach, project, requiredContribution } from "@/domain/growth";
import { formatCompact, formatMoney, formatPercent, parseMoney } from "@/domain/money";
import { type NetInput, MIN_BENEFITS, applyBrackets, calculateNet } from "@/domain/tax";
import { groupedTreemap } from "@/domain/treemap";
import { fiscalFileSchema, periodFor, periodsOf } from "@/domain/tax-params";

const periods = periodsOf(fiscalFileSchema.parse(JSON.parse(fs.readFileSync("config/parametros-fiscales.json", "utf8"))));
const p2026 = periodFor(periods, "2026-06");
const input = (o: Partial<NetInput>): NetInput => ({
  regime: "sueldos", period: "mensual", gross: 0, ...MIN_BENEFITS, others: [], clientWithholds: false,
  month: 6, deductions: 0, priorIncome: 0, priorDeductions: 0, priorPaid: 0, ...o,
});

describe("calculadora de neto: casos del documento", () => {
  it.each([
    [11_000, 302.17, 277.5, 10_420.33],
    [20_000, 2_383.65, 539.57, 17_076.78],
    [30_000, 4_519.65, 830.75, 24_649.6],
    [60_000, 11_736.08, 1_704.29, 46_559.63],
    [120_000, 30_007.87, 2_431.27, 87_560.86],
  ])("bruto %d", (gross, isr, imss, net) => {
    const r = calculateNet(input({ gross: gross * 100 }), p2026);
    expect(Math.abs(r.isr - isr * 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.imssTotal - imss * 100)).toBeLessThanOrEqual(3);
    expect(Math.abs(r.net - net * 100)).toBeLessThanOrEqual(3);
  });
  it("RESICO $30,000", () => {
    const r = calculateNet(input({ regime: "resico", gross: 3_000_000 }), p2026);
    expect([r.isr, r.net]).toEqual([33_000, 2_967_000]);
  });
});

describe("calculadora de neto: reglas", () => {
  it("la retención en RESICO es anticipo, no impuesto extra", () => {
    const r = calculateNet(input({ regime: "resico", gross: 6_000_000, clientWithholds: true }), p2026);
    expect([r.isr, r.withheld, r.toPay, r.net]).toEqual([90_000, 75_000, 15_000, 5_910_000]);
  });
  it("asimilados no paga IMSS ni recibe subsidio", () => {
    const r = calculateNet(input({ regime: "asimilados", gross: 1_100_000 }), p2026);
    expect([r.isr, r.imssTotal, r.subsidy]).toEqual([83_782, 0, 0]);
  });
  it("salario mínimo: sin ISR ni IMSS", () => {
    expect(calculateNet(input({ gross: 957_722 }), p2026).net).toBe(957_722);
    expect(calculateNet(input({ gross: 220_528, period: "semanal" }), p2026).net).toBe(220_528);
  });
  it("quincena usa la tarifa de 15 días ($8,000 → $799.46)", () => {
    expect(calculateNet(input({ gross: 800_000, period: "quincenal" }), p2026).isrBeforeSubsidy).toBe(79_946);
  });
  it("subsidio de enero 2027 es $635.50", () => {
    expect(calculateNet(input({ gross: 1_200_000 }), periodFor(periods, "2027-01")).subsidy).toBe(63_550);
  });
  it("actividad empresarial acumula ingresos, deducciones y pagos", () => {
    const jan = calculateNet(input({ regime: "empresarial", gross: 3_000_000, deductions: 1_000_000, month: 1 }), p2026);
    expect(jan.isr).toBe(applyBrackets(p2026.tarifa.mensual, 2_000_000).isr);
    const feb = calculateNet(input({ regime: "empresarial", gross: 3_000_000, deductions: 1_000_000, month: 2, priorIncome: 3_000_000, priorDeductions: 1_000_000, priorPaid: jan.isr }), p2026);
    expect(Math.abs(feb.isr - jan.isr)).toBeLessThanOrEqual(1);
  });
  it("otros descuentos por monto y porcentaje", () => {
    const r = calculateNet(input({ regime: "asimilados", gross: 1_000_000, others: [{ name: "a", kind: "monto", value: 5_000 }, { name: "b", kind: "porcentaje", value: 5 }] }), p2026);
    expect(r.othersTotal).toBe(55_000);
  });
  it("cada renglón empalma con el siguiente", () => {
    for (const t of [p2026.tarifa.mensual, p2026.tarifa.quincenal, p2026.tarifa.semanal]) {
      // La tabla oficial multiplica cuotas diarias ya redondeadas: hasta 15 × medio centavo en cada extremo.
      t.slice(1).forEach((b) => {
        const at = Math.round(b.limiteInferior * 100);
        expect(Math.abs(applyBrackets(t, at).isr - applyBrackets(t, at - 1).isr)).toBeLessThanOrEqual(12);
      });
    }
  });
  it("rechaza vacíos y meses sin parámetros", () => {
    expect(() => calculateNet(input({ gross: 0 }), p2026)).toThrow();
    expect(() => periodFor(periods, "2025-06")).toThrow();
  });
});

describe("metas y crecimiento", () => {
  it("$60,000 en 24 meses son $2,500", () => expect(requiredContribution(6_000_000, 0, 0, 24)).toBe(250_000));
  it("saldo suficiente no pide aportación", () => expect(requiredContribution(100, 100, 5, 10)).toBe(0));
  it("10% anual da exactamente 10% en 12 meses", () => expect(futureValue(100_000, 0, 10, 12)).toBe(110_000));
  it("la aportación calculada alcanza la meta", () => {
    const a = requiredContribution(50_000_000, 2_000_000, 9.5, 60);
    expect(futureValue(2_000_000, a, 9.5, 60)).toBeGreaterThanOrEqual(50_000_000);
    expect(futureValue(2_000_000, a - 1, 9.5, 60)).toBeLessThan(50_000_000);
    expect(monthsToReach(50_000_000, 2_000_000, a, 9.5)).toBe(60);
  });
  it("coincide con capitalizar mes a mes", () => {
    let b = 1_000_000;
    for (let i = 0; i < 36; i++) b = b * Math.pow(1.11, 1 / 12) + 150_000;
    expect(project(1_000_000, 150_000, 11, 36).at(-1)!.value).toBe(Math.round(b));
  });
  it("marca a tiempo, atrasada, vencida y completa", () => {
    const plan = { target: 1_200_000, targetDate: "2027-01-01", annualPercent: 0, planStart: "2026-01-01", planInitial: 0 };
    expect(goalProgress(plan, 600_000, 100_000, "2026-07-01").status).toBe("a tiempo");
    expect(goalProgress(plan, 500_000, 100_000, "2026-07-01").status).toBe("atrasada");
    expect(goalProgress(plan, 500_000, 0, "2027-02-01").status).toBe("vencida");
    expect(goalProgress(plan, 1_200_000, 0, "2026-07-01").status).toBe("completa");
    expect(goalProgress(plan, 600_000, 100_000, "2026-07-01").estimatedDate).toBe("2027-01-01");
  });
});

describe("mapa de cuentas", () => {
  it("cada área es proporcional y no se encima", () => {
    const g = [[["f", 5376], ["c", 2471], ["e", 1564]], [["em", 3100], ["v", 2250]], [["n", 1842], ["nu", 565], ["cash", 120], ["cero", 0], ["neg", -50]]].map((x) => x.map(([item, value]) => ({ item: String(item), value: Number(value) })));
    const total = 17_288;
    for (const ratio of [2.2, 0.6]) {
      const b = groupedTreemap(g, ratio);
      expect(b).toHaveLength(8);
      for (const x of b) expect(x.w * x.h).toBeCloseTo((g.flat().find((i) => i.item === x.item)!.value / total) * 10_000, 6);
      b.forEach((p, i) => b.slice(i + 1).forEach((q) => expect(Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x) > 1e-6 && Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y) > 1e-6).toBe(false)));
    }
    expect(groupedTreemap([[], []], 1)).toEqual([]);
  });
});

describe("dinero y fechas", () => {
  it("interpreta montos", () => {
    expect(parseMoney("$1,234.5")).toBe(123_450);
    expect(parseMoney("0.29")).toBe(29);
    for (const bad of ["", "-5", "0", "abc", "1.234", "1e5", "."]) expect(() => parseMoney(bad)).toThrow();
  });
  it("da formato", () => {
    expect([formatMoney(123_456_789), formatMoney(-5), formatMoney(0), formatMoney(100_000, "USD")]).toEqual(["$1,234,567.89", "−$0.05", "$0.00", "USD 1,000.00"]);
    expect([formatCompact(8_000_000), formatCompact(125_000_000), formatCompact(0)]).toEqual(["$80 k", "$1.3 M", "$0"]);
    expect([formatPercent(21.36, 2), formatPercent(-0.01), formatPercent(100)]).toEqual(["21.36%", "0%", "100%"]);
  });
  it("recurrencias a fin de mes", () => {
    expect(nextOccurrence("2027-01-31", "mensual", 31)).toBe("2027-02-28");
    expect(nextOccurrence("2027-02-28", "mensual", 31)).toBe("2027-03-31");
    expect(nextOccurrence("2027-02-15", "quincenal", 15)).toBe("2027-02-28");
    expect(nextOccurrence("2026-12-31", "quincenal", 31)).toBe("2027-01-15");
  });
  it("meses completos y zona horaria", () => {
    expect(fullMonthsBetween("2026-01-15", "2026-03-14")).toBe(1);
    expect(addMonths("2026-12-31", 2)).toBe("2027-02-28");
    expect(todayIn("America/Hermosillo", new Date("2027-01-01T05:00:00Z"))).toBe("2026-12-31");
  });
});

describe("pago de deudas", () => {
  it("coincide con la fórmula de anualidad y cuadra al centavo", () => {
    // $100,000 al 12% nominal en 12 meses: 8,884.88 al mes (valor estándar de una anualidad al 1% mensual).
    const pay = paymentFor(10_000_000, 12, 12, false), p = payoff(10_000_000, pay, 12, false)!;
    expect(Math.abs(pay - 888_488)).toBeLessThanOrEqual(1);
    expect(p.months).toBe(12);
    expect(p.total).toBe(10_000_000 + p.interest);
    expect(p.schedule.at(-1)!.balance).toBe(0);
    expect(p.schedule.reduce((s, x) => s + x.paid, 0)).toBe(p.total);
  });
  it("suma el IVA, acepta tasa cero y detecta pagos que no alcanzan", () => {
    expect(monthlyDebtRate(60, true)).toBeCloseTo(0.058);
    expect(payoff(100_000, 30_000, 0, true)).toMatchObject({ months: 4, interest: 0, last: 10_000 });
    expect(payoff(100_000, 5_000, 60, false)).toBeNull();
    expect(payoff(100_000, 5_001, 60, false)).not.toBeNull();
    expect(payoff(100_000, 5_001, 60, true)).toBeNull();
    expect(payoff(100_000, 200_000, 60, false)).toMatchObject({ months: 1, interest: 5_000, last: 105_000 });
  });
  it("el pago calculado termina justo en el plazo, con cualquier combinación", () => {
    for (const b of [50_000, 14_852_908, 37_000_000]) for (const n of [1, 7, 24, 60, 240]) for (const r of [0, 14.5, 65]) {
      const pay = paymentFor(b, n, r, true);
      expect(payoff(b, pay, r, true)!.months).toBeLessThanOrEqual(n);
      if (r && n <= 24) expect(payoff(b, pay - 2, r, true)?.months ?? Infinity).toBeGreaterThan(n);
    }
  });
});
