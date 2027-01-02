import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { lastBefore, nextAfter, nextOn } from "@/domain/cards";
import type { Ctx } from "@/server/context";
import { type Db, openDb } from "@/server/db";
import * as acc from "@/server/services/accounts";
import * as auth from "@/server/services/auth";
import * as bud from "@/server/services/budgets";
import { cardStatuses } from "@/server/services/cards";
import { firstMonth, monthSummary, monthlyTotals } from "@/server/services/summary";
import { assignMovements, cashAccount, listUnassigned } from "@/server/services/unassigned";
import { movesBalance } from "@/domain/balance";
import { exportSession, parseSessionFile, replaceData } from "@/server/services/snapshot";
import * as cats from "@/server/services/categories";
import { loadDemo } from "@/server/services/demo";
import { forecast, lowestPoint } from "@/server/services/forecast";
import * as goals from "@/server/services/goals";
import * as inv from "@/server/services/investments";
import * as mov from "@/server/services/movements";
import * as rec from "@/server/services/recurrences";

let db: Db;
let ctx: Ctx;
let n = 0;
const TODAY = "2026-12-29";
const newUser = async (): Promise<Ctx> => ({ db, today: TODAY, userId: await auth.register(db, `u${++n}@prueba.mx`, "contrasena-larga", "America/Hermosillo") });
const cat = async (name: string, c = ctx) => (await cats.listCategories(c, true)).find((x) => x.name === name)!.id;
const cash = async (id: string, c = ctx) => (await acc.getAccount(c, id)).cash;
const total = async (c = ctx) => (await acc.netWorth(c)).total;
const debit = (balance: number, c = ctx) => acc.createAccount(c, { name: `D${++n}`, institution: "", type: "debito", currency: "MXN", balance });
const invest = (balance: number, currency: acc.Currency = "MXN") => acc.createAccount(ctx, { name: `I${++n}`, institution: "GBM", type: "inversion", currency, balance });

beforeAll(async () => {
  db = await openDb();
  // Las pruebas viven en TODAY; sin esto dejarían de pasar conforme avanza el calendario real.
  await db.query(`alter table goals alter column created_at set default timestamptz '${TODAY} 12:00:00Z'`);
});
beforeEach(async () => { ctx = await newUser(); });

describe("cuentas y movimientos", () => {
  it("gastos, ingresos, edición, borrado y deshacer mueven el saldo", async () => {
    const a = await debit(100_000);
    const id = await mov.createMovement(ctx, { type: "gasto", amount: 25_000, date: TODAY, categoryId: await cat("Restaurantes"), accountId: a });
    await mov.createMovement(ctx, { type: "ingreso", amount: 5_000, date: TODAY, categoryId: await cat("Freelance"), accountId: a });
    expect(await cash(a)).toBe(80_000);
    await mov.updateMovement(ctx, id!, { type: "gasto", amount: 30_000, date: TODAY, categoryId: await cat("Salud"), accountId: a });
    expect(await cash(a)).toBe(75_000);
    await mov.deleteMovement(ctx, id!);
    expect(await cash(a)).toBe(105_000);
    await mov.restoreMovement(ctx, id!);
    expect(await cash(a)).toBe(75_000);
  });
  it("un movimiento anterior al saldo capturado no lo altera; uno futuro tampoco aún", async () => {
    const a = await debit(100_000);
    const g = await cat("Otros");
    await mov.createMovement(ctx, { type: "gasto", amount: 1_000, date: "2026-12-01", categoryId: g, accountId: a });
    await mov.createMovement(ctx, { type: "gasto", amount: 2_000, date: "2027-01-05", categoryId: g, accountId: a });
    expect(await cash(a)).toBe(100_000);
    expect(await cash(a, { ...ctx, today: "2027-01-05" })).toBe(98_000);
    await acc.captureBalance(ctx, a, 50_000);
    expect(await cash(a)).toBe(50_000);
  });
  it("gastar con tarjeta sube la deuda y pagarla no es gasto", async () => {
    const a = await debit(100_000);
    const t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 10_000 });
    expect(await total()).toBe(90_000);
    await mov.createMovement(ctx, { type: "gasto", amount: 5_000, date: TODAY, categoryId: await cat("Ropa"), accountId: t });
    expect(await cash(t)).toBe(-15_000);
    await mov.createMovement(ctx, { type: "traspaso", amount: 15_000, date: TODAY, accountId: a, toAccountId: t });
    expect([await cash(t), await cash(a), await total()]).toEqual([0, 85_000, 85_000]);
  });
  it("rechaza categoría de otro tipo", async () => {
    await expect(mov.createMovement(ctx, { type: "gasto", amount: 1, date: TODAY, categoryId: await cat("Sueldo") })).rejects.toThrow("categoría");
  });
  it("filtra y exporta CSV sin fórmulas ejecutables", async () => {
    await mov.createMovement(ctx, { type: "gasto", amount: 12_345, date: TODAY, categoryId: await cat("Otros"), description: "=HYPERLINK(\"x\")", merchant: "100%" });
    await mov.createMovement(ctx, { type: "gasto", amount: 1, date: TODAY, categoryId: await cat("Otros"), description: "normal" });
    expect(await mov.countMovements(ctx, { text: "100%" })).toBe(1);
    expect(await mov.countMovements(ctx, { text: "%" })).toBe(1);
    const csv = await mov.exportCsv(ctx);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("123.45");
  });
  it("cuentas en dólares usan el tipo de cambio capturado", async () => {
    const mx = await debit(200_000);
    const usd = await invest(10_000, "USD");
    expect((await acc.netWorth(ctx)).missingRates).toEqual(["USD"]);
    await acc.setRate(ctx, "USD", 18.5);
    expect(await total()).toBe(385_000);
    await expect(mov.createMovement(ctx, { type: "traspaso", amount: 18_500, date: TODAY, accountId: mx, toAccountId: usd })).rejects.toThrow("USD");
    await mov.createMovement(ctx, { type: "traspaso", amount: 18_500, received: 1_000, date: TODAY, accountId: mx, toAccountId: usd });
    expect([await cash(usd), await total()]).toEqual([11_000, 385_000]);
  });
});

describe("categorías", () => {
  it("renombrar y archivar conserva el historial", async () => {
    const id = await cat("Ropa");
    await mov.createMovement(ctx, { type: "gasto", amount: 100, date: TODAY, categoryId: id });
    await cats.updateCategory(ctx, id, { name: "Vestido", color: "#112233" });
    await cats.setCategoryArchived(ctx, id, true);
    expect((await cats.listCategories(ctx)).some((c) => c.id === id)).toBe(false);
    expect((await mov.listMovements(ctx))[0]!.category).toBe("Vestido");
    await expect(cats.createCategory(ctx, { name: "vestido", type: "gasto", color: "#112233" })).rejects.toThrow("archivada");
  });
});

describe("presupuestos", () => {
  it("$2,400 de $3,000: 80%, quedan $600; avisa una vez por umbral", async () => {
    const r = await cat("Restaurantes");
    await bud.setBudget(ctx, r, 300_000);
    await mov.createMovement(ctx, { type: "gasto", amount: 240_000, date: TODAY, categoryId: r });
    const [b] = await bud.listBudgets(ctx, TODAY);
    expect([b!.percent, b!.remaining]).toEqual([80, 60_000]);
    expect((await bud.pendingAlerts(ctx)).map((a) => a.threshold)).toEqual([80]);
    await bud.dismissAlert(ctx, r, 80);
    await mov.createMovement(ctx, { type: "gasto", amount: 1_000, date: TODAY, categoryId: r });
    expect(await bud.pendingAlerts(ctx)).toEqual([]);
    await mov.createMovement(ctx, { type: "gasto", amount: 100_000, date: TODAY, categoryId: r });
    expect((await bud.pendingAlerts(ctx)).map((a) => a.threshold)).toEqual([100]);
    expect((await bud.listBudgets(ctx, TODAY))[0]!.remaining).toBe(-41_000);
  });
  it("los meses cerrados conservan su límite y no se acumula", async () => {
    const r = await cat("Restaurantes");
    await bud.setBudget({ ...ctx, today: "2026-11-10" }, r, 100_000);
    await bud.setBudget(ctx, r, 200_000);
    await bud.setBudget(ctx, r, 250_000);
    const at = async (m: string) => (await bud.listBudgets(ctx, m)).map((b) => b.limit);
    expect([await at("2026-10-01"), await at("2026-11-01"), await at("2026-12-01"), await at("2027-01-01")]).toEqual([[], [100_000], [250_000], [250_000]]);
    await bud.removeBudget(ctx, r);
    expect([await at("2026-11-01"), await at("2026-12-01")]).toEqual([[100_000], []]);
  });
  it("se crea para un mes futuro y se repite; un solo mes no afecta a los demás", async () => {
    const r = await cat("Restaurantes"), at = async (m: string) => (await bud.listBudgets(ctx, `${m}-01`)).map((b) => [b.limit, b.single]);
    await bud.setBudget(ctx, r, 300, "2027-01-01");
    expect([await at("2026-12"), await at("2027-01"), await at("2027-09")]).toEqual([[], [[300, false]], [[300, false]]]);
    await bud.setBudget(ctx, r, 500, "2027-03-01", "mes");
    expect([await at("2027-02"), await at("2027-03"), await at("2027-04")]).toEqual([[[300, false]], [[500, true]], [[300, false]]]);
    expect((await bud.listBudgets(ctx, "2027-02-01"))[0]!.until).toBeNull();
    await bud.setBudget(ctx, r, 600, "2027-03-01", "mes");
    await bud.removeBudget(ctx, r, "2027-05-01", "mes");
    expect([await at("2027-03"), await at("2027-04"), await at("2027-05"), await at("2027-06")]).toEqual([[[600, true]], [[300, false]], [], [[300, false]]]);
    await bud.setBudget(ctx, r, 900, "2027-02-01");
    expect([await at("2027-01"), await at("2027-02"), await at("2027-03"), await at("2027-05")]).toEqual([[[300, false]], [[900, false]], [[900, false]], [[900, false]]]);
    await bud.removeBudget(ctx, r, "2027-04-01");
    expect((await bud.listBudgets(ctx, "2027-03-01"))[0]!.until).toBe("2027-03-01");
    expect(await at("2027-04")).toEqual([]);
    for (const m of ["2026-11-01", "2027-01-15", "2029-02-01"]) await expect(bud.setBudget(ctx, r, 1, m)).rejects.toThrow();
  });
  it("los traspasos no consumen presupuesto", async () => {
    const a = await debit(100_000), b = await debit(0);
    await bud.setBudget(ctx, await cat("Otros"), 1_000);
    await mov.createMovement(ctx, { type: "traspaso", amount: 50_000, date: TODAY, accountId: a, toAccountId: b });
    expect((await bud.listBudgets(ctx, TODAY))[0]!.spent).toBe(0);
  });
});

describe("metas", () => {
  const goal = (o = {}) => goals.createGoal(ctx, { name: "Viaje", kind: "ahorro" as const, target: 6_000_000, targetDate: "2028-12-29", annualRate: 0, initial: 0, initialInAccount: true, linkedAccountId: null, ...o });
  it("aportar es traspaso: baja la cuenta, sube la meta, el patrimonio no cambia", async () => {
    const a = await debit(1_000_000);
    const id = await goal();
    expect((await goals.getGoal(ctx, id))!.required).toBe(250_000);
    await mov.createMovement(ctx, { type: "traspaso", amount: 250_000, date: TODAY, accountId: a, goalId: id });
    expect([(await goals.getGoal(ctx, id))!.balance, await cash(a), await total()]).toEqual([250_000, 750_000, 1_000_000]);
    await expect(mov.createMovement(ctx, { type: "traspaso", amount: 250_001, date: TODAY, fromGoalId: id, toAccountId: a })).rejects.toThrow("apartados");
    await expect(goals.deleteGoal(ctx, id, null)).rejects.toThrow("cuenta");
    await goals.deleteGoal(ctx, id, a);
    expect([await cash(a), await total()]).toEqual([1_000_000, 1_000_000]);
  });
  it("el saldo inicial no se cuenta dos veces", async () => {
    await debit(500_000);
    const inside = await goal({ initial: 200_000 });
    expect(await total()).toBe(500_000);
    const outside = await goal({ initial: 200_000, initialInAccount: false });
    expect(await total()).toBe(700_000);
    const a = await debit(0);
    await goals.deleteGoal(ctx, inside, null);
    await goals.deleteGoal(ctx, outside, a);
    expect(await total()).toBe(700_000);
  });
  it("una inversión no cuenta en dos metas y el avance sigue su valor", async () => {
    const i = await invest(100_000);
    const id = await goal({ kind: "inversion", annualRate: 8, linkedAccountId: i });
    await expect(goal({ kind: "inversion", linkedAccountId: i })).rejects.toThrow("dos metas");
    await acc.captureBalance(ctx, i, 150_000);
    expect((await goals.getGoal(ctx, id))!.balance).toBe(150_000);
    expect(await total()).toBe(150_000);
  });
  it("lo que queda al mes: con poco historial manda lo programado, nunca un mes a medias", async () => {
    const add = async (type: "gasto" | "ingreso", amount: number, date: string) => mov.createMovement(ctx, { type, amount, date, categoryId: await cat(type === "gasto" ? "Otros" : "Sueldo") });
    await add("ingreso", 200_000, "2026-12-15"); await add("gasto", 11_626, "2026-12-20");
    expect(await goals.monthlyMargin(ctx)).toBeNull();
    const a = await debit(0), l = await acc.createAccount(ctx, { name: "Auto", institution: "", type: "prestamo", currency: "MXN", balance: 1 }), t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 1 });
    const r = async (type: "gasto" | "ingreso" | "traspaso", amount: number, o: object = {}) => rec.createRecurrence(ctx, { type, amount, categoryId: type === "traspaso" ? null : await cat(type === "gasto" ? "Vivienda" : "Sueldo"), accountId: a, description: "", frequency: "mensual", nextDate: "2027-01-10", ...o });
    await r("ingreso", 1_500_000, { frequency: "quincenal", nextDate: "2026-12-31" }); await r("gasto", 850_000); await r("gasto", 120_000, { frequency: "anual" });
    await r("traspaso", 100_000, { toAccountId: l }); await r("traspaso", 70_000, { toAccountId: t });
    expect(await goals.monthlyMargin(ctx)).toEqual({ cents: 2_040_000, income: 3_000_000, expenses: 860_000, loans: 100_000, source: "programado", months: 0 });
    for (const m of ["09", "10", "11"]) { await add("ingreso", 1_000, `2026-${m}-05`); await add("gasto", 400, `2026-${m}-06`); }
    expect(await goals.monthlyMargin(ctx)).toMatchObject({ cents: 600, source: "historial", months: 3 });
  });
});

describe("inversiones", () => {
  it("depositar no es ganancia; dividendos, comisiones y ventas sí cuentan", async () => {
    const a = await debit(1_000_000), i = await invest(0);
    const get = async () => (await inv.listInvestments(ctx)).find((x) => x.id === i)!;
    await mov.createMovement(ctx, { type: "traspaso", amount: 500_000, date: TODAY, accountId: a, toAccountId: i });
    expect([(await get()).gain, (await get()).contributed, await total()]).toEqual([0, 500_000, 1_000_000]);
    await expect(inv.addPosition(ctx, i, { instrument: "X", units: 1, cost: 600_000, value: 1, payFromCash: true })).rejects.toThrow("no alcanza");
    await inv.addPosition(ctx, i, { instrument: "Fondo", units: 10.5, cost: 400_000, value: 400_000, payFromCash: true });
    expect([(await get()).value, (await get()).cash]).toEqual([500_000, 100_000]);
    const p = (await get()).openPositions[0]!;
    await inv.captureValue(ctx, p.id, 440_000);
    await inv.addEvent(ctx, i, { type: "dividendo", amount: 5_000, date: TODAY, note: "" });
    await inv.addEvent(ctx, i, { type: "comision", amount: 1_000, date: TODAY, note: "" });
    expect([(await get()).gain, (await get()).value]).toEqual([44_000, 544_000]);
    expect(await inv.positionHistory(ctx, i)).toHaveLength(2);
    await inv.sellPosition(ctx, p.id, 430_000, TODAY);
    expect([(await get()).gain, (await get()).cash, await total()]).toEqual([34_000, 534_000, 1_034_000]);
  });
  it("marca datos de más de 30 días", async () => {
    const i = await invest(100);
    expect((await acc.getAccount({ ...ctx, today: "2027-01-28" }, i)).stale).toBe(false);
    expect((await acc.getAccount({ ...ctx, today: "2027-01-29" }, i)).stale).toBe(true);
  });
});

describe("hacia adelante y hacia atrás", () => {
  it("proyecta el disponible; la tarjeta solo cuenta al pagarla", async () => {
    const a = await debit(2_500_000);
    const t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 900_000 });
    const g = await cat("Vivienda");
    const r = (o: object) => rec.createRecurrence(ctx, { type: "gasto", amount: 850_000, categoryId: g, accountId: a, description: "Renta", frequency: "mensual", nextDate: "2027-01-01", ...o });
    await r({}); await r({ amount: 10_000, accountId: t, description: "Música", nextDate: "2027-01-04" });
    await r({ type: "ingreso", amount: 1_200_000, categoryId: await cat("Sueldo"), description: "Quincena", frequency: "quincenal", nextDate: "2027-01-15" });
    await mov.createMovement(ctx, { type: "traspaso", amount: 900_000, date: "2027-01-08", accountId: a, toAccountId: t });
    const f = await forecast(ctx, "2027-01-31");
    expect(f.items.map((i) => [i.date, i.amount])).toEqual([["2027-01-01", -850_000], ["2027-01-04", -10_000], ["2027-01-08", -900_000], ["2027-01-15", 1_200_000], ["2027-01-31", 1_200_000]]);
    expect([f.balanceOn("2027-01-04"), f.balanceOn("2027-01-08"), f.balanceOn("2027-01-31")]).toEqual([1_650_000, 750_000, 3_150_000]);
    expect(lowestPoint(f)).toEqual({ date: "2027-01-08", balance: 750_000 });
  });
  it("reconstruye el patrimonio de meses anteriores", async () => {
    const old = { ...ctx, today: "2026-10-20" };
    const a = await debit(100_000, old);
    await mov.createMovement(old, { type: "ingreso", amount: 50_000, date: "2026-11-10", categoryId: await cat("Sueldo"), accountId: a });
    const i = await acc.createAccount({ ...ctx, today: "2026-11-15" }, { name: "I", institution: "", type: "inversion", currency: "MXN", balance: 0 });
    await inv.addPosition({ ...ctx, today: "2026-11-15" }, i, { instrument: "F", units: 1, cost: 10_000, value: 10_000, payFromCash: false });
    await inv.captureValue(ctx, (await inv.listInvestments(ctx))[0]!.openPositions[0]!.id, 30_000);
    expect(await acc.netWorthHistory(ctx)).toEqual([{ date: "2026-10-31", total: 100_000 }, { date: "2026-11-30", total: 160_000 }, { date: TODAY, total: 180_000 }]);
  });
  it("lista el gasto sin límite", async () => {
    await bud.setBudget(ctx, await cat("Ropa"), 1_000);
    for (const n of ["Ropa", "Vivienda"]) await mov.createMovement(ctx, { type: "gasto", amount: 500, date: TODAY, categoryId: await cat(n) });
    expect((await bud.spendingWithoutBudget(ctx, TODAY)).map((x) => x.name)).toEqual(["Vivienda"]);
  });
});

describe("movimientos sin cuenta", () => {
  const add = async (type: "gasto" | "ingreso", amount: number, date: string) => (await mov.createMovement(ctx, { type, amount, date, categoryId: await cat(type === "gasto" ? "Otros" : "Sueldo") }))!;
  it("se suman al efectivo, creando la cuenta, aunque sean de días anteriores", async () => {
    await debit(100_000);
    const a = await add("ingreso", 50_000, "2026-12-10"), b = await add("gasto", 8_000, TODAY), c = await add("ingreso", 7_000, TODAY);
    await add("ingreso", 999, "2026-12-31"); // Futuro: no se ofrece.
    expect((await listUnassigned(ctx)).map((m) => m.id).sort()).toEqual([a, b, c].sort());
    expect(await total()).toBe(100_000);
    await assignMovements(ctx, [a, b], "efectivo", true);
    expect(await acc.netWorth(ctx)).toMatchObject({ liquid: 142_000 });
    await assignMovements(ctx, [c], "efectivo", true); // Reutiliza la misma cuenta.
    expect((await acc.listAccounts(ctx)).filter((x) => x.type === "efectivo").map((x) => x.cash)).toEqual([49_000]);
    expect(await listUnassigned(ctx)).toEqual([]);
  });
  it("si el saldo ya los incluía no cambia, y respeta límites y dueños", async () => {
    const n = await debit(100_000), t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 5 });
    const a = await add("ingreso", 50_000, TODAY), g = await add("gasto", 9_000, TODAY);
    await expect(assignMovements(ctx, [g], "efectivo", true)).rejects.toThrow(/negativo/);
    expect((await acc.listAccounts(ctx)).some((x) => x.type === "efectivo")).toBe(false);
    await expect(assignMovements(ctx, [a], t, true)).rejects.toThrow();
    await expect(assignMovements(await newUser(), [a], "efectivo", true)).rejects.toThrow(/al menos uno|al menos un/);
    await assignMovements(ctx, [a], n, false);
    expect(await cash(n)).toBe(100_000);
    await assignMovements(ctx, [g], n, true);
    expect(await cash(n)).toBe(91_000);
  });
  it("un ingreso de un día anterior cuenta en el efectivo recién creado", async () => {
    const id = await cashAccount(ctx, "2026-12-10");
    await mov.createMovement(ctx, { type: "ingreso", amount: 5_000, date: "2026-12-10", categoryId: await cat("Sueldo"), accountId: id });
    expect(await cash(id)).toBe(5_000);
  });
});

describe("elegir si un movimiento cambia el saldo", () => {
  const put = async (id: string, date: string, moves?: boolean | null, o: object = {}) => (await mov.createMovement(ctx, { type: "gasto", amount: 10_000, date, categoryId: await cat("Otros"), accountId: id, moves, ...o }))!;
  /** El formulario usa `movesBalance`; debe decir lo mismo que el saldo. */
  const agrees = async (id: string, m: string) => {
    const a = await acc.getAccount(ctx, id), row = (await mov.listMovements(ctx, {}, 50, 0)).find((x) => x.id === m)!;
    return movesBalance(row.date, a.captured, row.effect);
  };
  it("respeta la elección y, si no hay, decide la fecha", async () => {
    const d = await debit(100_000);
    const steps: [string, boolean | undefined, number][] = [["2026-12-10", undefined, 100_000], ["2026-12-10", true, 90_000], [TODAY, undefined, 80_000], [TODAY, false, 80_000]];
    for (const [date, moves, left] of steps) {
      const before = await cash(d), m = await put(d, date, moves);
      expect(await cash(d)).toBe(left);
      expect(await agrees(d, m)).toBe(left !== before);
    }
  });
  it("un saldo capturado después ya incluye los que sí lo cambiaron", async () => {
    const d = await debit(100_000), m = await put(d, "2026-12-10", true);
    await acc.captureBalance(ctx, d, 50_000);
    expect(await cash(d)).toBe(50_000);
    expect(await agrees(d, m)).toBe(false);
  });
  it("al editar se conserva la elección, y se puede cambiar en los dos sentidos", async () => {
    const d = await debit(100_000), m = await put(d, TODAY, false), edit = async (moves: boolean | null, amount = 10_000) => mov.updateMovement(ctx, m, { type: "gasto", amount, date: TODAY, categoryId: await cat("Otros"), accountId: d, moves });
    await edit(null, 20_000); expect(await cash(d)).toBe(100_000);
    await edit(true, 20_000); expect(await cash(d)).toBe(80_000);
    await edit(null, 5_000); expect(await cash(d)).toBe(95_000);
    await edit(false, 5_000); expect(await cash(d)).toBe(100_000);
  });
  it("en un traspaso aplica a las dos cuentas y sobrevive a guardar y abrir la sesión", async () => {
    const a = await debit(100_000), b = await debit(0);
    await mov.createMovement(ctx, { type: "traspaso", amount: 30_000, date: "2026-12-10", accountId: a, toAccountId: b, moves: true });
    await put(a, TODAY, false);
    expect([await cash(a), await cash(b)]).toEqual([70_000, 30_000]);
    const file = await exportSession(db, ctx.userId), other = await newUser();
    await replaceData(db, other.userId, parseSessionFile(JSON.stringify(file)));
    expect((await acc.listAccounts(other)).map((x) => x.cash).sort()).toEqual([30_000, 70_000]);
  });
});

describe("resumen del mes", () => {
  const add = async (type: "gasto" | "ingreso", amount: number, date: string, category: string, accountId: string | null = null, c = ctx) => mov.createMovement(c, { type, amount, date, categoryId: await cat(category, c), accountId });
  it("totales, categorías, los 5 mayores y comparación contra los mismos días", async () => {
    await add("ingreso", 1_000_000, "2026-12-01", "Sueldo"); await add("gasto", 300_000, "2026-12-05", "Vivienda"); await add("gasto", 60_000, "2026-12-06", "Restaurantes"); await add("gasto", 40_000, "2026-12-29", "Restaurantes");
    for (const x of [100, 200, 300, 400]) await add("gasto", x, "2026-12-07", "Otros");
    await add("gasto", 999, "2026-12-30", "Otros"); // Futuro: todavía no cuenta.
    await add("gasto", 50_000, "2026-11-29", "Restaurantes"); await add("gasto", 70_000, "2026-11-30", "Ropa"); await add("gasto", 20_000, "2026-11-02", "Ropa"); await add("ingreso", 500_000, "2026-11-15", "Sueldo");
    const s = await monthSummary(ctx, "2026-12-15");
    expect(s).toMatchObject({ open: true, to: TODAY, income: 1_000_000, expenses: 401_000, balance: 599_000, left: 599_000, previous: { to: "2026-11-29", income: 500_000, expenses: 70_000, any: true } });
    expect(s.spentPercent).toBeCloseTo(40.1);
    expect(s.categories.map((c) => [c.name, c.amount, c.previous])).toEqual([["Vivienda", 300_000, 0], ["Restaurantes", 100_000, 50_000], ["Otros", 1_000, 0], ["Ropa", 0, 20_000]]);
    expect(s.categories.reduce((t, c) => t + c.amount, 0)).toBe(s.expenses);
    expect(s.top.map((m) => m.amount)).toEqual([300_000, 60_000, 40_000, 400, 300]);
    const nov = await monthSummary(ctx, "2026-11-01");
    expect(nov).toMatchObject({ open: false, to: "2026-11-30", expenses: 140_000, previous: { any: false } });
    expect(await monthlyTotals(ctx, "2026-10-01", "2026-12-01")).toEqual([{ month: "2026-10-01", income: 0, expenses: 0 }, { month: "2026-11-01", income: 500_000, expenses: 140_000 }, { month: "2026-12-01", income: 1_000_000, expenses: 401_000 }]);
    expect(await firstMonth(ctx)).toBe("2026-11-01");
    const other = await newUser();
    expect(await monthSummary(other, TODAY)).toMatchObject({ any: false, income: 0, categories: [], spentPercent: null });
  });
  it("separa metas, inversiones, préstamos y vales; una inversión vinculada cuenta una sola vez", async () => {
    const n = await debit(1_000_000), v = await acc.createAccount(ctx, { name: "Edenred", institution: "", type: "vales", currency: "MXN", balance: 100_000, voucherCategories: [await cat("Supermercado")] });
    const i = await invest(0), linked = await invest(0), l = await acc.createAccount(ctx, { name: "Auto", institution: "", type: "prestamo", currency: "MXN", balance: 900_000 }), t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 5_000 });
    const g = await goals.createGoal(ctx, { name: "Viaje", kind: "ahorro", target: 1_000_000, targetDate: "2028-01-01", annualRate: 0, initial: 0, initialInAccount: false, linkedAccountId: null });
    await goals.createGoal(ctx, { name: "Retiro", kind: "inversion", target: 1_000_000, targetDate: "2030-01-01", annualRate: 9, initial: 0, initialInAccount: true, linkedAccountId: linked });
    const move = (amount: number, o: object) => mov.createMovement(ctx, { type: "traspaso", amount, date: TODAY, ...o });
    await add("ingreso", 500_000, TODAY, "Sueldo", n); await add("gasto", 10_000, TODAY, "Supermercado", n);
    await add("ingreso", 180_000, TODAY, "Otros ingresos", v); await add("gasto", 30_000, TODAY, "Supermercado", v);
    await move(50_000, { accountId: n, goalId: g }); await move(8_000, { fromGoalId: g, toAccountId: n });
    await move(20_000, { accountId: n, toAccountId: i }); await move(7_000, { accountId: n, toAccountId: linked }); await move(9_000, { accountId: null, toAccountId: i });
    await move(15_000, { accountId: n, toAccountId: l }); await move(5_000, { accountId: n, toAccountId: t });
    const s = await monthSummary(ctx, TODAY);
    expect(s).toMatchObject({ income: 500_000, expenses: 10_000, vouchers: 30_000, toGoals: 49_000, toInvestments: 20_000, toLoans: 15_000, left: 490_000 - 84_000 });
    expect(s.categories.map((c) => c.amount)).toEqual([10_000]);
    expect(await mov.countMovements(ctx, { type: "gasto", noVouchers: true })).toBe(1);
  });
});

describe("vales de despensa", () => {
  const vales = async (balance: number, c = ctx) => acc.createAccount(c, { name: "Edenred", institution: "", type: "vales", currency: "MXN", balance, voucherCategories: [await cat("Supermercado", c)] });
  it("no suman a patrimonio, disponible, proyección ni a lo que queda al mes, pero sí al presupuesto", async () => {
    const n = await debit(100_000), v = await vales(180_000), s = await cat("Supermercado");
    await bud.setBudget(ctx, s, 100_000);
    await mov.createMovement(ctx, { type: "gasto", amount: 30_000, date: TODAY, categoryId: s, accountId: v });
    expect(await acc.netWorth(ctx)).toMatchObject({ total: 100_000, liquid: 100_000, investments: 0, debts: 0 });
    expect((await acc.netWorthHistory(ctx)).at(-1)!.total).toBe(100_000);
    expect([await cash(v), (await bud.listBudgets(ctx, TODAY))[0]!.spent]).toEqual([150_000, 30_000]);
    const r = async (accountId: string, amount: number) => rec.createRecurrence(ctx, { type: "ingreso", amount, categoryId: await cat("Otros ingresos"), accountId, description: "", frequency: "mensual", nextDate: "2027-01-01" });
    await r(v, 180_000); await r(n, 50_000);
    const f = await forecast(ctx, "2027-01-31");
    expect([f.balanceOn("2027-01-31"), f.items.map((i) => i.voucher)]).toEqual([150_000, [true, false]]);
    expect((await goals.monthlyMargin(ctx))!.income).toBe(50_000);
    await rec.processDue({ ...ctx, today: "2027-01-01" });
    expect(await cash(v, { ...ctx, today: "2027-01-01" })).toBe(330_000);
  });
  it("solo pagan sus categorías y no se pueden mover ni usar para deudas", async () => {
    const n = await debit(100_000), v = await vales(180_000), t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 100 });
    const g = (categoryId: string) => ({ type: "gasto" as const, amount: 100, date: TODAY, categoryId, accountId: v });
    await expect(mov.createMovement(ctx, g(await cat("Ropa")))).rejects.toThrow(/solo paga: Supermercado/);
    for (const [a, b] of [[v, n], [n, v], [v, t]]) await expect(mov.createMovement(ctx, { type: "traspaso", amount: 100, date: TODAY, accountId: a!, toAccountId: b! })).rejects.toThrow(/vales/);
    const id = await mov.createMovement(ctx, g(await cat("Supermercado")));
    await acc.renameAccount(ctx, v, { name: "Edenred", institution: "", voucherCategories: [await cat("Otros")] });
    await mov.updateMovement(ctx, id!, { ...g(await cat("Supermercado")), amount: 200 });
    await expect(mov.createMovement(ctx, g(await cat("Supermercado")))).rejects.toThrow(/Otros/);
    await expect(acc.renameAccount(ctx, v, { name: "E", institution: "", voucherCategories: [] })).rejects.toThrow();
    await expect(acc.renameAccount(ctx, t, { name: "TC", institution: "", payFromId: v })).rejects.toThrow();
    await expect(acc.createAccount(ctx, { name: "X", institution: "", type: "vales", currency: "USD", balance: 1, voucherCategories: [await cat("Otros")] })).rejects.toThrow(/pesos/);
  });
  it("convierte una cuenta de débito y conserva sus movimientos", async () => {
    const d = await debit(180_000), s = await cat("Supermercado");
    await mov.createMovement(ctx, { type: "gasto", amount: 30_000, date: TODAY, categoryId: s, accountId: d });
    await rec.createRecurrence(ctx, { type: "gasto", amount: 100, categoryId: await cat("Ropa"), accountId: d, description: "", frequency: "mensual", nextDate: "2027-01-01" });
    await expect(acc.convertToVouchers(ctx, d, [s])).rejects.toThrow(/programado/);
    expect((await acc.getAccount(ctx, d)).type).toBe("debito");
    await rec.deleteRecurrence(ctx, (await rec.listRecurrences(ctx))[0]!.id);
    await acc.convertToVouchers(ctx, d, [s]);
    expect(await acc.getAccount(ctx, d)).toMatchObject({ type: "vales", cash: 150_000, voucherCategories: [s] });
    expect([await total(), await mov.countMovements(ctx, { accountId: d })]).toEqual([0, 1]);
  });
});

describe("tarjetas", () => {
  const card = (balance: number, c = ctx, o: object = {}) => acc.createAccount(c, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance, card: { limit: 3_000_000, cutDay: 12, dueDay: 2, ...o } });
  const status = async (today: string) => { const c = { ...ctx, today }; return (await cardStatuses(c, await acc.listAccounts(c)))[0]!; };
  it("calcula lo del corte, lo descuenta al pagar y avisa si venció", async () => {
    const early = { ...ctx, today: "2026-12-01" }, n = await debit(5_000_000, early), t = await card(500_000, early), g = await cat("Ropa");
    await mov.createMovement(ctx, { type: "gasto", amount: 100_000, date: "2026-12-12", categoryId: g, accountId: t });
    await mov.createMovement(ctx, { type: "gasto", amount: 70_000, date: "2026-12-20", categoryId: g, accountId: t });
    expect(await status("2026-12-29")).toMatchObject({ owed: 670_000, available: 2_330_000, nextCut: "2027-01-12", nextDue: "2027-01-02", buyDue: "2027-02-02", pending: { due: "2027-01-02", amount: 600_000, overdue: false, estimated: false } });
    expect((await status("2027-01-05")).pending).toEqual({ due: "2027-01-02", amount: 600_000, overdue: true, estimated: false });
    await mov.createMovement(ctx, { type: "traspaso", amount: 400_000, date: "2026-12-29", accountId: n, toAccountId: t });
    expect((await status("2026-12-29")).pending!.amount).toBe(200_000);
    await mov.createMovement(ctx, { type: "traspaso", amount: 200_000, date: "2026-12-30", accountId: n, toAccountId: t });
    expect(await status("2026-12-30")).toMatchObject({ pending: null, owed: 70_000, nextDue: "2027-02-02" });
  });
  it("recién agregada estima el monto del corte; sin fechas ni límite tampoco falla", async () => {
    const t = await card(500_000);
    expect((await status(TODAY)).pending).toEqual({ due: "2027-01-02", amount: 500_000, overdue: false, estimated: true });
    await mov.createMovement(ctx, { type: "gasto", amount: 30_000, date: TODAY, categoryId: await cat("Ropa"), accountId: t });
    expect((await status(TODAY)).pending!.amount).toBe(500_000);
    await acc.renameAccount(ctx, t, { name: "TC", institution: "" });
    expect(await status(TODAY)).toMatchObject({ limit: null, available: null, nextCut: null, pending: null });
    await expect(card(0, ctx, { cutDay: 32 })).rejects.toThrow(/1 al 31/);
    const d = await acc.createAccount(ctx, { name: "D", institution: "", type: "debito", currency: "MXN", balance: 0, card: { limit: 5, cutDay: 1, dueDay: 2 } });
    expect((await acc.getAccount(ctx, d)).creditLimit).toBeNull();
  });
  it("proyecta el cobro en cada fecha límite y respeta los pagos ya programados", async () => {
    const n = await debit(2_000_000), t = await card(500_000), g = await cat("Suscripciones");
    await acc.renameAccount(ctx, t, { name: "TC", institution: "", payFromId: n, card: { limit: 3_000_000, cutDay: 12, dueDay: 2 } });
    await mov.createMovement(ctx, { type: "gasto", amount: 40_000, date: TODAY, categoryId: g, accountId: t });
    await rec.createRecurrence(ctx, { type: "gasto", amount: 10_000, categoryId: g, accountId: t, description: "Música", frequency: "mensual", nextDate: "2027-01-05" });
    const f = await forecast(ctx, "2027-04-02");
    expect(f.items.filter((i) => i.card).map((i) => [i.date, i.amount, i.card!.closed])).toEqual([["2027-01-02", -500_000, true], ["2027-02-02", -50_000, false], ["2027-03-02", -10_000, false], ["2027-04-02", -10_000, false]]);
    expect([f.balanceOn("2027-01-01"), f.balanceOn("2027-01-02"), f.balanceOn("2027-02-02")]).toEqual([2_000_000, 1_500_000, 1_450_000]);
    await rec.createRecurrence(ctx, { type: "traspaso", amount: 100_000, categoryId: null, accountId: n, toAccountId: t, description: "", frequency: "mensual", nextDate: "2027-01-05" });
    for (const until of ["2027-01-03", "2027-04-02"]) expect((await forecast(ctx, until)).items.filter((i) => i.card)).toEqual([]);
    expect((await forecast(ctx, "2027-01-31")).balanceOn("2027-01-31")).toBe(1_900_000);
  });
  it("al anotar el pago desaparece el cobro de ese mes", async () => {
    const n = await debit(2_000_000), t = await card(500_000);
    await mov.createMovement(ctx, { type: "traspaso", amount: 500_000, date: TODAY, accountId: n, toAccountId: t });
    const f = await forecast(ctx, "2027-02-28");
    expect(f.items).toEqual([]);
    expect(f.balanceOn("2027-02-28")).toBe(1_500_000);
  });
  it("respeta meses cortos y el día del corte", () => {
    expect([nextOn(31, "2027-02-10"), lastBefore(12, "2027-01-12"), nextOn(12, "2027-01-12"), nextAfter(2, "2027-01-02"), lastBefore(31, "2027-03-01")]).toEqual(["2027-02-28", "2026-12-12", "2027-01-12", "2027-02-02", "2027-02-28"]);
  });
});

describe("pago programado de una deuda", () => {
  const setup = async () => {
    const n = await debit(1_000_000), t = await acc.createAccount(ctx, { name: "Auto", institution: "", type: "prestamo", currency: "MXN", balance: 5_000_000, payFromId: n });
    return { n, t };
  };
  const pay = (n: string | null, t: string | null, o: object = {}) => rec.createRecurrence(ctx, { type: "traspaso", amount: 300_000, categoryId: null, accountId: n, toAccountId: t, description: "", frequency: "mensual", nextDate: "2027-01-10", ...o });
  it("baja la nómina y la deuda, no es gasto y el patrimonio queda igual", async () => {
    const { n, t } = await setup(), before = await total();
    await pay(n, t);
    const f = await forecast(ctx, "2027-01-31");
    expect([f.items[0]!.title, f.items[0]!.amount, f.balanceOn("2027-01-10")]).toEqual(["Pago de Auto", -300_000, 700_000]);
    const later = { ...ctx, today: "2027-01-10" };
    expect(await rec.processDue(later)).toBe(1);
    expect([await cash(n, later), await cash(t, later), await total(later)]).toEqual([700_000, -4_700_000, before]);
    expect(await mov.countMovements(later, { type: "gasto" })).toBe(0);
    await rec.setOccurrence(later, (await rec.listRecurrences(later))[0]!.id, "2027-02-10", { amount: 350_000 });
    expect((await forecast(later, "2027-02-28")).balanceOn("2027-02-10")).toBe(350_000);
  });
  it("exige una deuda y una cuenta con dinero, y un gasto se puede volver pago", async () => {
    const { n, t } = await setup(), i = await invest(100);
    for (const [a, b] of [[null, t], [n, null], [n, i], [i, t], [t, t]] as const) await expect(pay(a, b)).rejects.toThrow();
    await expect(acc.createAccount(ctx, { name: "X", institution: "", type: "tarjeta", currency: "MXN", balance: 1, payFromId: i })).rejects.toThrow(/débito/);
    await rec.createRecurrence(ctx, { type: "gasto", amount: 300_000, categoryId: await cat("Deudas"), accountId: n, description: "Auto", frequency: "mensual", nextDate: "2027-01-10" });
    const [r] = await rec.listRecurrences(ctx);
    await rec.updateRecurrence(ctx, r!.id, { ...r!, type: "traspaso", toAccountId: t });
    expect((await rec.listRecurrences(ctx))[0]).toMatchObject({ type: "traspaso", categoryId: null, toAccount: "Auto" });
  });
  it("también se puede pagar con otra tarjeta, y no baja el disponible", async () => {
    const { n, t } = await setup(), c = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 0 });
    await acc.renameAccount(ctx, t, { name: "Auto", institution: "", payFromId: c });
    await expect(acc.renameAccount(ctx, c, { name: "TC", institution: "", payFromId: c })).rejects.toThrow(/misma/);
    await expect(pay(c, c)).rejects.toThrow(/misma/);
    await pay(c, t);
    expect((await forecast(ctx, "2027-01-31")).balanceOn("2027-01-31")).toBe(1_000_000);
    const later = { ...ctx, today: "2027-01-10" };
    await rec.processDue(later);
    expect([await cash(n, later), await cash(t, later), await cash(c, later)]).toEqual([1_000_000, -4_700_000, -300_000]);
  });
  it("recuerda con qué cuenta se paga y lo olvida al archivarla", async () => {
    const n = await debit(0), t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 5, payFromId: n });
    expect((await acc.getAccount(ctx, t)).payFromId).toBe(n);
    await acc.setAccountArchived(ctx, n, true);
    expect((await acc.getAccount(ctx, t)).payFromId).toBeNull();
  });
});

describe("una sola fecha de un programado", () => {
  const pay = async (o: object = {}) => rec.createRecurrence(ctx, { type: "ingreso", amount: 1_000_000, categoryId: await cat("Sueldo"), accountId: null, description: "Sueldo", frequency: "mensual", nextDate: "2027-01-15", ...o });
  const only = async () => (await rec.listRecurrences(ctx))[0]!.id;
  it("sin cuenta también suma y resta en la proyección", async () => {
    await debit(500_000); await pay();
    await rec.createRecurrence(ctx, { type: "gasto", amount: 300_000, categoryId: await cat("Vivienda"), accountId: null, description: "Renta", frequency: "mensual", nextDate: "2027-01-20" });
    const f = await forecast(ctx, "2027-01-31");
    expect([f.start, f.balanceOn("2027-01-15"), f.balanceOn("2027-01-20")]).toEqual([500_000, 1_500_000, 1_200_000]);
    const a = await debit(0);
    expect(await rec.assignAccount(ctx, a)).toBe(2);
    await rec.processDue({ ...ctx, today: "2027-01-20" });
    expect(await cash(a, { ...ctx, today: "2027-01-20" })).toBe(700_000);
  });
  it("cambia el monto de una fecha, omite otra y deja las demás igual", async () => {
    await pay();
    await rec.setOccurrence(ctx, await only(), "2027-02-15", { amount: 1_003_050 });
    await rec.setOccurrence(ctx, await only(), "2027-03-15", { skipped: true });
    const f = await forecast(ctx, "2027-04-30");
    expect(f.items.map((i) => i.amount)).toEqual([1_000_000, 1_003_050, 1_000_000]);
    expect(f.skipped.map((i) => i.date)).toEqual(["2027-03-15"]);
    expect(f.balanceOn("2027-04-30")).toBe(3_003_050);
    const later = { ...ctx, today: "2027-04-20" };
    expect(await rec.processDue(later)).toBe(3);
    expect((await mov.listMovements(later, {})).map((m) => [m.date, m.amount])).toEqual([["2027-04-15", 1_000_000], ["2027-02-15", 1_003_050], ["2027-01-15", 1_000_000]]);
    await expect(rec.setOccurrence(later, await only(), "2027-02-15", { amount: 5 })).rejects.toThrow(/ya se registró/);
  });
  it("se deshace, rechaza fechas ajenas y se limpia al cambiar el calendario", async () => {
    await pay({ endDate: "2027-03-15" });
    const id = await only();
    for (const d of ["2027-02-16", "2027-04-15"]) await expect(rec.setOccurrence(ctx, id, d, { skipped: true })).rejects.toThrow();
    await rec.setOccurrence(ctx, id, "2027-02-15", { skipped: true });
    await rec.setOccurrence(ctx, id, "2027-02-15", null);
    expect(await rec.listOverrides(ctx)).toEqual([]);
    await rec.setOccurrence(ctx, id, "2027-02-15", { amount: 7 });
    const [r] = await rec.listRecurrences(ctx);
    await rec.updateRecurrence(ctx, id, { ...r!, amount: 2_000_000 });
    expect(await rec.listOverrides(ctx)).toHaveLength(1);
    await rec.updateRecurrence(ctx, id, { ...r!, nextDate: "2027-01-10" });
    expect(await rec.listOverrides(ctx)).toEqual([]);
    const other = await newUser();
    await expect(rec.setOccurrence(other, id, "2027-01-10", { skipped: true })).rejects.toThrow();
  });
});

describe("tasa de las deudas", () => {
  it("se guarda, se corrige y estima el interés sin tocar el saldo", async () => {
    const t = await acc.createAccount(ctx, { name: "TC", institution: "", type: "tarjeta", currency: "MXN", balance: 1_000_000, annualRate: 60 });
    expect(await acc.getAccount(ctx, t)).toMatchObject({ annualRate: 60, monthlyInterest: 50_000, value: -1_000_000 });
    await acc.renameAccount(ctx, t, { name: "TC", institution: "", annualRate: 0 });
    expect(await acc.getAccount(ctx, t)).toMatchObject({ annualRate: 0, monthlyInterest: 0 });
    await acc.renameAccount(ctx, t, { name: "TC", institution: "", annualRate: null });
    expect((await acc.getAccount(ctx, t)).annualRate).toBeNull();
    const d = await acc.createAccount(ctx, { name: "D", institution: "", type: "debito", currency: "MXN", balance: 100, annualRate: 60 });
    await acc.renameAccount(ctx, d, { name: "D", institution: "", annualRate: 0 });
    expect((await acc.getAccount(ctx, d)).annualRate).toBeNull();
    const e = await acc.createAccount(ctx, { name: "E", institution: "", type: "efectivo", currency: "MXN", balance: 100, annualRate: 60 });
    expect((await acc.getAccount(ctx, e)).annualRate).toBeNull();
  });
  it("una inversión pasa a disponible sin cambiar el patrimonio, y ya recibe gastos", async () => {
    const i = await invest(100_000);
    await inv.addPosition(ctx, i, { instrument: "CETES", units: 10, cost: 50_000, value: 52_000, payFromCash: true });
    const before = await acc.netWorth(ctx);
    expect(before).toMatchObject({ liquid: 0, investments: 102_000 });
    await inv.makeAvailable(ctx, i, "debito", 12);
    expect(await acc.netWorth(ctx)).toMatchObject({ liquid: 102_000, investments: 0, total: before.total });
    expect(await acc.getAccount(ctx, i)).toMatchObject({ type: "debito", cash: 102_000, positions: 0, monthlyInterest: 1_020 });
    expect((await acc.balanceHistory(ctx, i))[0]!.balance).toBe(102_000);
    await mov.createMovement(ctx, { type: "gasto", amount: 2_000, date: TODAY, categoryId: await cat("Otros"), accountId: i });
    expect(await cash(i)).toBe(100_000);
    expect((await forecast(ctx, "2027-01-31")).start).toBe(100_000);
    await expect(inv.makeAvailable(ctx, i, "debito", 12)).rejects.toThrow();
  });
  it("no convierte la cuenta de una meta", async () => {
    const i = await invest(100_000);
    await goals.createGoal(ctx, { name: "M", kind: "inversion", target: 1_000_000, targetDate: "2030-01-01", annualRate: 9, initial: 0, initialInAccount: true, linkedAccountId: i });
    await expect(inv.makeAvailable(ctx, i, "ahorro", null)).rejects.toThrow(/meta/);
    expect((await acc.getAccount(ctx, i)).type).toBe("inversion");
  });
});

describe("programados con fecha final", () => {
  const rent = async (o: object = {}) => ({ type: "gasto" as const, amount: 1_000, categoryId: await cat("Vivienda"), accountId: null, description: "Renta", frequency: "mensual" as const, nextDate: "2026-12-31", endDate: "2027-02-28", ...o });
  it("registra hasta el último día incluido y ahí se detiene", async () => {
    await rec.createRecurrence(ctx, await rent());
    const later = { ...ctx, today: "2027-09-01" };
    expect(await rec.processDue(later)).toBe(3);
    expect(await rec.processDue(later)).toBe(0);
    expect((await mov.listMovements(ctx, {})).map((m) => m.date)).toEqual(["2027-02-28", "2027-01-31", "2026-12-31"]);
    const [r] = await rec.listRecurrences(ctx);
    expect(rec.hasEnded(r!)).toBe(true);
    await expect(rec.setRecurrenceActive(later, r!.id, true)).rejects.toThrow(/terminó/);
    await rec.updateRecurrence(later, r!.id, await rent({ nextDate: "2027-09-30", endDate: null }));
    expect(rec.hasEnded((await rec.listRecurrences(ctx))[0]!)).toBe(false);
  });
  it("la proyección se corta y marca la última vez; la fecha final no puede ir antes", async () => {
    await rec.createRecurrence(ctx, await rent());
    expect((await forecast(ctx, "2027-12-31")).items.map((i) => [i.date, i.title])).toEqual([["2026-12-31", "Renta"], ["2027-01-31", "Renta"], ["2027-02-28", "Renta (última vez)"]]);
    await expect(rec.createRecurrence(ctx, await rent({ endDate: "2026-12-30" }))).rejects.toThrow(/posterior/);
  });
  it("si vence en pausa, al reanudar no registra nada", async () => {
    await rec.createRecurrence(ctx, await rent());
    const [r] = await rec.listRecurrences(ctx);
    await rec.setRecurrenceActive(ctx, r!.id, false);
    await rec.setRecurrenceActive({ ...ctx, today: "2027-09-01" }, r!.id, true);
    expect(await mov.countMovements(ctx, {})).toBe(0);
    expect(rec.hasEnded((await rec.listRecurrences(ctx))[0]!)).toBe(true);
  });
});

describe("programados", () => {
  it("se registran una sola vez, se ponen al día y se pausan", async () => {
    await rec.createRecurrence(ctx, { type: "gasto", amount: 1_000, categoryId: await cat("Vivienda"), accountId: null, description: "Renta", frequency: "mensual", nextDate: "2026-12-31" });
    const later = { ...ctx, today: "2027-03-31" };
    const runs = await Promise.all([rec.processDue(later), rec.processDue(later)]);
    expect(runs.reduce((a, b) => a + b)).toBe(4);
    expect((await mov.listMovements(ctx)).map((m) => m.date)).toEqual(["2027-03-31", "2027-02-28", "2027-01-31", "2026-12-31"]);
    const [r] = await rec.listRecurrences(ctx);
    await rec.setRecurrenceActive(later, r!.id, false);
    expect(await rec.processDue({ ...ctx, today: "2027-06-30" })).toBe(0);
    await rec.setRecurrenceActive({ ...ctx, today: "2027-07-01" }, r!.id, true);
    expect((await rec.listRecurrences(ctx))[0]!.nextDate).toBe("2027-07-31");
  });
});

describe("acceso y aislamiento", () => {
  it("un usuario no lee ni usa datos de otro", async () => {
    const mine = await debit(100_000);
    const id = (await mov.createMovement(ctx, { type: "gasto", amount: 100, date: TODAY, categoryId: await cat("Otros"), accountId: mine }))!;
    const goal = await goals.createGoal(ctx, { name: "M", kind: "ahorro", target: 100, targetDate: "2027-12-01", annualRate: 0, initial: 0, initialInAccount: true, linkedAccountId: null });
    const other = await newUser();
    const theirs = await debit(1_000, other);
    const otherCat = await cat("Otros", other);
    expect(await mov.listMovements(other)).toEqual([]);
    expect((await acc.listAccounts(other)).map((a) => a.id)).toEqual([theirs]);
    await expect(acc.getAccount(other, mine)).rejects.toThrow();
    await expect(acc.captureBalance(other, mine, 0)).rejects.toThrow();
    await expect(mov.deleteMovement(other, id)).rejects.toThrow();
    await expect(mov.updateMovement(other, id, { type: "gasto", amount: 1, date: TODAY, categoryId: otherCat })).rejects.toThrow();
    await expect(mov.createMovement(other, { type: "gasto", amount: 1, date: TODAY, categoryId: await cat("Otros") })).rejects.toThrow();
    await expect(mov.createMovement(other, { type: "gasto", amount: 1, date: TODAY, categoryId: otherCat, accountId: mine })).rejects.toThrow();
    await expect(mov.createMovement(other, { type: "traspaso", amount: 1, date: TODAY, accountId: theirs, goalId: goal })).rejects.toThrow();
    await expect(bud.setBudget(other, await cat("Otros"), 100)).rejects.toThrow();
    // Y la base lo impide aunque falle la validación del servicio.
    await expect(db.query("insert into movements (user_id,type,amount_cents,date,category_id) values ($1,'gasto',1,$2,$3)", [other.userId, TODAY, await cat("Otros")])).rejects.toThrow();
    expect(await cash(mine)).toBe(99_900);
  });
  it("sesión, recuperación de un solo uso y borrado total", async () => {
    const email = `u${n}@prueba.mx`;
    expect(await auth.login(db, email.toUpperCase(), "contrasena-larga")).toBe(ctx.userId);
    await expect(auth.login(db, email, "otra")).rejects.toThrow();
    const { token } = await auth.createSession(db, ctx.userId);
    expect((await auth.sessionUser(db, token))?.id).toBe(ctx.userId);
    const reset = (await auth.startReset(db, email))!;
    await auth.finishReset(db, reset, "nueva-contrasena");
    expect(await auth.sessionUser(db, token)).toBeNull();
    await expect(auth.finishReset(db, reset, "nueva-contrasena")).rejects.toThrow("venció");
    await loadDemo(ctx);
    await expect(auth.deleteUser(db, ctx.userId, "mala")).rejects.toThrow();
    await auth.deleteUser(db, ctx.userId, "nueva-contrasena");
    for (const t of ["accounts", "movements", "goals", "categories", "positions", "budgets", "recurrences"]) {
      expect(await db.query(`select 1 from ${t} where user_id=$1`, [ctx.userId])).toEqual([]);
    }
  });
  it("5,000 movimientos: la portada carga en menos de 2 segundos", async () => {
    const a = await debit(100_000_000);
    await db.query(`insert into movements (user_id,type,amount_cents,date,category_id,account_id) select $1,'gasto',100+i, $2::date + (i % 300), $3, $4 from generate_series(1,5000) i`, [ctx.userId, TODAY, await cat("Otros"), a]);
    await bud.setBudget(ctx, await cat("Otros"), 1_000);
    const later = { ...ctx, today: "2027-12-01" };
    const t = performance.now();
    const list = await acc.listAccounts(later);
    await acc.netWorth(later, list); await bud.listBudgets(later, later.today); await goals.listGoals(later, list); await mov.listMovements(later, {}, 8); await acc.netWorthHistory(later); await forecast(later, "2027-12-31", list);
    expect(performance.now() - t).toBeLessThan(2_000);
  });
});
