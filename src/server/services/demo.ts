import { randomBytes } from "node:crypto";
import { addDays, addMonths, monthStart, nextOccurrence, todayIn } from "@/domain/dates";
import { type Ctx, inTx } from "../context";
import type { Db } from "../db";
import { createAccount, listAccounts, setRate } from "./accounts";
import { register } from "./auth";
import { setBudget } from "./budgets";
import { DEFAULT_CATEGORIES, listCategories } from "./categories";
import { createGoal } from "./goals";
import { addEvent, addPosition } from "./investments";
import { createMovement } from "./movements";
import { createRecurrence } from "./recurrences";
import { replaceData } from "./snapshot";

/** Usuario de prueba con contraseña al azar: solo se entra con el botón de datos de prueba. */
export async function openDemo(db: Db, email: string, zone: string): Promise<string> {
  await db.query("delete from users where email=$1", [email]);
  const userId = await register(db, email, randomBytes(24).toString("hex"), zone);
  const [u] = await db.query<{ zone: string }>("select time_zone as zone from users where id=$1", [userId]);
  await loadDemo({ db, userId, today: todayIn(u!.zone) });
  return userId;
}

/** Reemplaza lo que haya por datos ficticios. Quien llama guarda antes una copia. */
export async function loadDemo(ctx: Ctx) {
  await inTx(ctx, async (c) => {
    await replaceData(c.db, c.userId, { formato: "cuentas-claras", version: 1, guardado: "", cuenta: { correo: "", zona: "" }, datos: {} });
    for (const x of DEFAULT_CATEGORIES) await c.db.query("insert into categories (user_id, name, type, color) values ($1,$2,$3,$4)", [c.userId, x.name, x.type, x.color]);
    const { today } = c;
    const cat = new Map((await listCategories(c)).map((x) => [x.name, x.id]));
    const debito = await createAccount(c, { name: "Nómina", institution: "Inbursa", type: "debito", currency: "MXN", balance: 28_450_00 });
    await createAccount(c, { name: "Cartera", institution: "", type: "efectivo", currency: "MXN", balance: 1_200_00 });
    const tarjeta = await createAccount(c, { name: "Tarjeta Nu", institution: "Nu", type: "tarjeta", currency: "MXN", balance: 6_320_00, annualRate: 65, payFromId: debito, card: { limit: 30_000_00, cutDay: 12, dueDay: 2 } });
    const gbm = await createAccount(c, { name: "Portafolio", institution: "GBM", type: "inversion", currency: "MXN", balance: 15_000_00 });
    await createAccount(c, { name: "Dólares", institution: "GBM", type: "inversion", currency: "USD", balance: 500_00 });
    await createAccount(c, { name: "Vales", institution: "Edenred", type: "vales", currency: "MXN", balance: 1_800_00, voucherCategories: [cat.get("Supermercado")!] });
    await setRate(c, "USD", 18);
    await addPosition(c, gbm, { instrument: "Fondo indizado", units: 120, cost: 48_000_00, value: 53_760_00, payFromCash: false });
    await addPosition(c, gbm, { instrument: "CETES 91 días", units: 2500, cost: 24_300_00, value: 24_710_00, payFromCash: false });
    await addEvent(c, gbm, { type: "dividendo", amount: 640_00, date: today, note: "" });
    const start = monthStart(today);
    // Saldos de meses anteriores, para que la gráfica de patrimonio tenga historia.
    for (let k = 5; k >= 1; k--) {
      const asOf = addDays(addMonths(start, 1 - k), -1);
      for (const [account, cents] of [[debito, 28_450_00 - k * 1_100_00], [gbm, 93_470_00 - k * 4_800_00]] as const) {
        await c.db.query("insert into account_snapshots (user_id, account_id, balance_cents, as_of) values ($1,$2,$3,$4)", [c.userId, account, cents, asOf]);
      }
    }
    for (let k = 3; k >= 1; k--) {
      const m = addMonths(start, -k);
      const add = (day: number, name: string, amount: number, description: string, type: "gasto" | "ingreso" = "gasto") =>
        createMovement(c, { type, amount, date: addDays(m, day - 1), categoryId: cat.get(name)!, accountId: debito, description });
      await add(15, "Sueldo", 12_324_80, "Quincena", "ingreso");
      await add(28, "Sueldo", 12_324_80, "Quincena", "ingreso");
      await add(3, "Vivienda", 8_500_00, "Renta");
      await add(9, "Supermercado", 2_140_50 + k * 100_00, "Despensa");
      await add(18, "Restaurantes", 980_00 + k * 45_00, "Comidas fuera");
    }
    const now = (name: string, amount: number, description: string, accountId: string | null = debito) =>
      createMovement(c, { type: "gasto", amount, date: today, categoryId: cat.get(name)!, accountId, description });
    await setBudget(c, cat.get("Restaurantes")!, 3_000_00);
    await setBudget(c, cat.get("Supermercado")!, 5_000_00);
    await setBudget(c, cat.get("Entretenimiento")!, 800_00);
    await now("Restaurantes", 2_400_00, "Cena de equipo", tarjeta);
    await now("Supermercado", 1_875_40, "Despensa");
    await now("Entretenimiento", 920_00, "Concierto", tarjeta);
    const viaje = await createGoal(c, { name: "Viaje a Oaxaca", kind: "ahorro", target: 60_000_00, targetDate: addMonths(today, 24), annualRate: 0, initial: 0, initialInAccount: false, linkedAccountId: null });
    await createMovement(c, { type: "traspaso", amount: 2_500_00, date: today, accountId: debito, goalId: viaje });
    await createGoal(c, { name: "Enganche", kind: "inversion", target: 400_000_00, targetDate: addMonths(today, 60), annualRate: 9, initial: 0, initialInAccount: true, linkedAccountId: gbm });
    await createMovement(c, { type: "traspaso", amount: 6_320_00, date: addDays(today, 9), accountId: debito, toAccountId: tarjeta, description: "Pago de tarjeta" });
    await createRecurrence(c, { type: "ingreso", amount: 12_324_80, categoryId: cat.get("Sueldo")!, accountId: debito, description: "Quincena", frequency: "quincenal", nextDate: nextOccurrence(today, "quincenal", 15) });
    await createRecurrence(c, { type: "gasto", amount: 8_500_00, categoryId: cat.get("Vivienda")!, accountId: debito, description: "Renta", frequency: "mensual", nextDate: addMonths(start, 1), endDate: addMonths(start, 10) });
    await createRecurrence(c, { type: "gasto", amount: 129_00, categoryId: cat.get("Suscripciones")!, accountId: tarjeta, description: "Música", frequency: "mensual", nextDate: addDays(today, 5) });
    await createRecurrence(c, { type: "traspaso", amount: 1_500_00, categoryId: null, accountId: debito, toAccountId: tarjeta, description: "", frequency: "mensual", nextDate: addDays(today, 12) });
    if (!(await listAccounts(c)).length) throw new Error("demo");
  });
}
