"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type Frequency, isISODate } from "@/domain/dates";
import { UserError, parseMoney, parsePercent } from "@/domain/money";
import { type NetInput, calculateNet } from "@/domain/tax";
import { periodFor } from "@/domain/tax-params";
import type { Ctx } from "@/server/context";
import { getDb } from "@/server/db";
import { fiscalPeriods } from "@/server/fiscal";
import * as accounts from "@/server/services/accounts";
import * as auth from "@/server/services/auth";
import * as budgets from "@/server/services/budgets";
import * as categories from "@/server/services/categories";
import { loadDemo, openDemo } from "@/server/services/demo";
import { type ImportSummary, decodeText, importMovements, previewImport } from "@/server/services/import";
import { type SessionFile, parseSessionFile, replaceData } from "@/server/services/snapshot";
import * as files from "@/server/session-files";
import { assignMovements, cashAccount } from "@/server/services/unassigned";
import * as goals from "@/server/services/goals";
import * as investments from "@/server/services/investments";
import * as movements from "@/server/services/movements";
import * as recurrences from "@/server/services/recurrences";
import { closeSession, currentUser, openSession, requireCtx } from "@/server/session";
import type { Result } from "./result";

const text = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v : ""; };
const optional = (f: FormData, k: string) => { const v = text(f, k); if (!v) return null; return uuid(v); };
const uuid = (v: string) => { if (!z.guid().safeParse(v).success) throw new UserError("Selecciona una opción válida."); return v; };
const id = (f: FormData, k = "id") => uuid(text(f, k));
function pick<T extends string>(f: FormData, k: string, options: readonly T[]): T {
  const v = text(f, k) as T;
  if (!options.includes(v)) throw new UserError("Selecciona una opción válida.");
  return v;
}

const MAX_FILE = 45 * 1024 * 1024;
async function upload(f: FormData, k: string): Promise<Uint8Array> {
  const file = f.get(k);
  if (!(file instanceof File) || !file.size) throw new UserError("Elige un archivo.");
  if (file.size > MAX_FILE) throw new UserError("El archivo pesa más de 45 MB.");
  return new Uint8Array(await file.arrayBuffer());
}
const sessionUpload = async (f: FormData) => parseSessionFile(decodeText(await upload(f, "file")));

async function guard(fn: () => Promise<Extract<Result, { ok: true }>>): Promise<Result> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    if (e && typeof e === "object" && "digest" in e) throw e; // redirect()
    console.error(e);
    return { ok: false, error: "No se pudo guardar. Intenta de nuevo; si sigue fallando, revisa la terminal." };
  }
}
async function run(fn: (ctx: Ctx) => Promise<string | { message: string; undoId?: string }>): Promise<Result> {
  return guard(async () => {
    const ctx = await requireCtx(), out = await fn(ctx);
    await files.saveSession(ctx.db, ctx.userId); // Cada cambio queda también en el archivo de la sesión.
    revalidatePath("/", "layout");
    return typeof out === "string" ? { ok: true, message: out } : { ok: true, ...out };
  });
}

/* ---------- Acceso ---------- */
async function enter(userId: string) { await files.saveSession(await getDb(), userId); await openSession(userId); }
export async function registerAction(f: FormData): Promise<Result> {
  const r = await guard(async () => { await enter(await auth.register(await getDb(), text(f, "email"), text(f, "password"), text(f, "timeZone"))); return { ok: true }; });
  if (r.ok) redirect("/");
  return r;
}
export async function loginAction(f: FormData): Promise<Result> {
  const r = await guard(async () => { await enter(await auth.login(await getDb(), text(f, "email"), text(f, "password"))); return { ok: true }; });
  if (r.ok) redirect("/");
  return r;
}
export async function logoutAction() { await closeSession(); redirect("/entrar"); }
export async function requestResetAction(f: FormData): Promise<Result> {
  return guard(async () => {
    const token = await auth.startReset(await getDb(), text(f, "email"));
    // Sin servicio de correo en localhost, el enlace solo aparece en la terminal del servidor.
    if (token) console.log(`\n[Cuentas Claras] Enlace para restablecer (vence en 1 hora):\n${process.env.APP_URL ?? "http://localhost:3000"}/restablecer?token=${token}\n`);
    return { ok: true, message: "Si el correo tiene cuenta, el enlace está en la terminal donde corre la app." };
  });
}
export async function resetAction(f: FormData): Promise<Result> {
  const r = await guard(async () => { await enter(await auth.finishReset(await getDb(), text(f, "token"), text(f, "password"))); return { ok: true }; });
  if (r.ok) redirect("/");
  return r;
}
export async function deleteUserAction(f: FormData): Promise<Result> {
  const r = await guard(async () => { const c = await requireCtx(), user = await currentUser(); await auth.deleteUser(c.db, c.userId, text(f, "password")); await files.removeSession(user!.email); await closeSession(); return { ok: true }; });
  if (r.ok) redirect("/registro");
  return r;
}
/** Abre un archivo de sesión sin tener cuenta aquí: crea una con sus datos. */
export async function openFileAction(f: FormData): Promise<Result> {
  const r = await guard(async () => {
    const file = await sessionUpload(f);
    await enter(await auth.registerFromFile(await getDb(), text(f, "email") || file.cuenta.correo, text(f, "password"), text(f, "timeZone") || file.cuenta.zona, file));
    return { ok: true };
  });
  if (r.ok) redirect("/");
  return r;
}
/** Sesión aparte con datos ficticios; cada vez empieza de cero y no toca ninguna otra. */
export async function openDemoAction(f: FormData): Promise<Result> {
  const r = await guard(async () => {
    if (!files.LOCAL) throw new UserError("Los datos de prueba solo están disponibles en tu computadora.");
    await openSession(await openDemo(await getDb(), files.DEMO_EMAIL, text(f, "timeZone")));
    return { ok: true };
  });
  if (r.ok) redirect("/");
  return r;
}

/* ---------- Tus datos ---------- */
const replaceWith = async (c: Ctx, file: SessionFile) => { await files.safetyCopy(c.db, c.userId, "cargar"); await replaceData(c.db, c.userId, file); };
export async function demoAction(): Promise<Result> { return run(async (c) => { await files.safetyCopy(c.db, c.userId, "ejemplo"); await loadDemo(c); return "Datos de ejemplo cargados"; }); }
export async function loadFileAction(f: FormData): Promise<Result> { return run(async (c) => { await replaceWith(c, await sessionUpload(f)); return "Sesión cargada"; }); }
export async function restoreCopyAction(f: FormData): Promise<Result> { return run(async (c) => { const user = await currentUser(); await replaceWith(c, await files.readCopy(user!.email, text(f, "name"))); return "Copia recuperada"; }); }
export async function previewImportAction(f: FormData): Promise<{ ok: true; summary: ImportSummary } | { ok: false; error: string }> {
  let summary: ImportSummary | undefined;
  const r = await guard(async () => { summary = await previewImport(await requireCtx(), decodeText(await upload(f, "file")), optional(f, "accountId")); return { ok: true }; });
  return r.ok ? { ok: true, summary: summary! } : r;
}
export async function importAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const csv = decodeText(await upload(f, "file")), account = optional(f, "accountId");
    await files.safetyCopy(c.db, c.userId, "importar");
    const { add } = await importMovements(c, csv, account);
    return add === 1 ? "1 movimiento importado" : `${add.toLocaleString("en-US")} movimientos importados`;
  });
}

/* ---------- Movimientos ---------- */
/** «Efectivo» se puede elegir en un ingreso aunque la cuenta todavía no exista. */
async function withCash<T extends { type: string }>(c: Ctx, f: FormData, date: string, build: (f: FormData) => T): Promise<T> {
  if (text(f, "accountId") !== "efectivo" || text(f, "type") !== "ingreso") return build(f);
  f.set("accountId", ""); build(f); // Valida lo demás antes de crear la cuenta.
  f.set("accountId", await cashAccount(c, isISODate(date) ? date : c.today));
  return build(f);
}
function movementInput(f: FormData): movements.MovementInput {
  const type = pick(f, "type", ["gasto", "ingreso", "traspaso"] as const);
  const base = { type, amount: parseMoney(f.get("amount")), date: text(f, "date"), description: text(f, "description"), moves: text(f, "moves") ? pick(f, "moves", ["si", "no"] as const) === "si" : null };
  if (type !== "traspaso") return { ...base, categoryId: optional(f, "categoryId"), accountId: optional(f, "accountId"), merchant: text(f, "merchant"), paymentMethod: text(f, "paymentMethod") };
  const side = (k: string) => { const [kind, value = ""] = text(f, k).split(":"); return { account: kind === "a" ? uuid(value) : null, goal: kind === "g" ? uuid(value) : null }; };
  const from = side("from"), to = side("to");
  return { ...base, accountId: from.account, fromGoalId: from.goal, toAccountId: to.account, goalId: to.goal, received: text(f, "received") ? parseMoney(f.get("received"), { label: "El monto que llegó" }) : null };
}
export async function saveMovementAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const input = await withCash(c, f, text(f, "date"), movementInput), key = optional(f, "id");
    if (key) { await movements.updateMovement(c, key, input); return "Cambios guardados"; }
    await movements.createMovement(c, input);
    return { gasto: "Gasto registrado", ingreso: "Ingreso registrado", traspaso: "Traspaso registrado" }[input.type];
  });
}
export async function deleteMovementAction(f: FormData): Promise<Result> { return run(async (c) => { await movements.deleteMovement(c, id(f)); return { message: "Movimiento eliminado", undoId: id(f) }; }); }
export async function restoreMovementAction(f: FormData): Promise<Result> { return run(async (c) => { await movements.restoreMovement(c, id(f)); return "Movimiento recuperado"; }); }

export async function assignMovementsAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const target = text(f, "accountId"), { count, account } = await assignMovements(c, f.getAll("movementId").map((v) => uuid(String(v))), target === "efectivo" ? target : uuid(target), pick(f, "add", ["si", "no"] as const) === "si");
    return count === 1 ? `Movimiento guardado en ${account}` : `${count} movimientos guardados en ${account}`;
  });
}

/* ---------- Programados ---------- */
const FREQUENCIES = ["semanal", "quincenal", "mensual", "anual"] as const satisfies readonly Frequency[];
export async function saveRecurrenceAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const key = optional(f, "id");
    const type = pick(f, "type", ["gasto", "ingreso", "traspaso"] as const);
    const input = await withCash(c, f, c.today, (f) => ({ type, amount: parseMoney(f.get("amount")), categoryId: type === "traspaso" ? null : id(f, "categoryId"), accountId: optional(f, "accountId"), toAccountId: optional(f, "toAccountId"), description: text(f, "description"), frequency: pick(f, "frequency", FREQUENCIES), nextDate: text(f, "nextDate"), endDate: text(f, "endDate") || null }));
    if (key) await recurrences.updateRecurrence(c, key, input); else await recurrences.createRecurrence(c, input);
    return key ? "Cambios guardados" : type === "traspaso" ? "Pago programado" : "Movimiento programado";
  });
}
/** Cambia una sola fecha de un programado: `mode` es monto, omitir o normal. */
export async function occurrenceAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const mode = f.get("skip") === "on" ? "omitir" : pick(f, "mode", ["monto", "normal"] as const);
    await recurrences.setOccurrence(c, id(f), text(f, "date"), mode === "omitir" ? { skipped: true } : mode === "normal" ? null : { amount: parseMoney(f.get("amount")) });
    return mode === "omitir" ? "Esta vez no se registrará" : mode === "normal" ? "Vuelve a lo programado" : "Cambio guardado solo para esta fecha";
  });
}
export async function assignAccountAction(f: FormData): Promise<Result> { return run(async (c) => { await recurrences.assignAccount(c, id(f, "accountId")); return "Cuenta asignada"; }); }
export async function toggleRecurrenceAction(f: FormData): Promise<Result> { return run(async (c) => { const on = text(f, "active") === "true"; await recurrences.setRecurrenceActive(c, id(f), on); return on ? "Reanudado" : "Pausado"; }); }
export async function deleteRecurrenceAction(f: FormData): Promise<Result> { return run(async (c) => { await recurrences.deleteRecurrence(c, id(f)); return "Programado eliminado"; }); }

/* ---------- Categorías y presupuestos ---------- */
export async function saveCategoryAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const key = optional(f, "id"), input = { name: text(f, "name"), color: text(f, "color") };
    if (key) await categories.updateCategory(c, key, input); else await categories.createCategory(c, { ...input, type: pick(f, "type", ["gasto", "ingreso"] as const) });
    return "Categoría guardada";
  });
}
export async function archiveCategoryAction(f: FormData): Promise<Result> { return run(async (c) => { const a = text(f, "archived") === "true"; await categories.setCategoryArchived(c, id(f), a); return a ? "Categoría archivada" : "Categoría reactivada"; }); }
const SCOPES = ["siempre", "mes"] as const;
const budgetMonth = (f: FormData) => { const m = text(f, "month"); if (!isISODate(m)) throw new UserError("Elige un mes válido."); return m; };
export async function setBudgetAction(f: FormData): Promise<Result> { return run(async (c) => { await budgets.setBudget(c, id(f, "categoryId"), parseMoney(f.get("limit"), { label: "El límite" }), budgetMonth(f), pick(f, "scope", SCOPES)); return "Presupuesto guardado"; }); }
export async function removeBudgetAction(f: FormData): Promise<Result> { return run(async (c) => { await budgets.removeBudget(c, id(f, "categoryId"), budgetMonth(f), pick(f, "scope", SCOPES)); return "Presupuesto quitado"; }); }
export async function dismissAlertAction(f: FormData): Promise<Result> { return run(async (c) => { await budgets.dismissAlert(c, id(f, "categoryId"), Number(text(f, "threshold"))); return "Aviso cerrado"; }); }

/* ---------- Cuentas ---------- */
const dayOfMonth = (f: FormData, k: string) => { const v = text(f, k).trim(); if (!v) return null; if (!/^\d{1,2}$/.test(v)) throw new UserError("El día de corte y el de pago van del 1 al 31."); return Number(v); };
const cardInput = (f: FormData): accounts.CardInput => ({ limit: text(f, "creditLimit").trim() ? parseMoney(f.get("creditLimit"), { label: "El límite de crédito" }) : null, cutDay: dayOfMonth(f, "cutDay"), dueDay: dayOfMonth(f, "dueDay") });
const voucherIds = (f: FormData) => f.getAll("voucherCategoryId").map((v) => uuid(String(v)));
const annualRate = (f: FormData) => (text(f, "annualRate").trim() ? parsePercent(f.get("annualRate"), "La tasa anual", 500) : null);
const CURRENCIES = ["MXN", "USD", "EUR"] as const;
export async function createAccountAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const type = pick(f, "type", Object.keys(accounts.ACCOUNT_TYPES) as accounts.AccountType[]);
    await accounts.createAccount(c, { name: text(f, "name"), institution: text(f, "institution"), type, currency: pick(f, "currency", CURRENCIES), balance: parseMoney(f.get("balance") || "0", { label: "El saldo", allowZero: true, allowNegative: !accounts.isDebt(type) }), annualRate: annualRate(f), payFromId: optional(f, "payFromId"), card: cardInput(f), voucherCategories: voucherIds(f) });
    return "Cuenta agregada";
  });
}
export async function renameAccountAction(f: FormData): Promise<Result> { return run(async (c) => { await accounts.renameAccount(c, id(f), { name: text(f, "name"), institution: text(f, "institution"), annualRate: annualRate(f), payFromId: optional(f, "payFromId"), card: cardInput(f), voucherCategories: voucherIds(f) }); return "Cambios guardados"; }); }
export async function convertToVouchersAction(f: FormData): Promise<Result> { return run(async (c) => { await files.safetyCopy(c.db, c.userId, "vales"); await accounts.convertToVouchers(c, id(f), voucherIds(f)); return "Ahora es una cuenta de vales"; }); }
export async function captureBalanceAction(f: FormData): Promise<Result> { return run(async (c) => { await accounts.captureBalance(c, id(f), parseMoney(f.get("balance"), { label: "El saldo", allowZero: true, allowNegative: true })); return "Saldo actualizado"; }); }
export async function archiveAccountAction(f: FormData): Promise<Result> { return run(async (c) => { const a = text(f, "archived") === "true"; await accounts.setAccountArchived(c, id(f), a); return a ? "Cuenta archivada" : "Cuenta reactivada"; }); }
export async function setRateAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    const rate = Number(text(f, "rate").replace(/[$,\s]/g, ""));
    await accounts.setRate(c, pick(f, "currency", ["USD", "EUR"] as const), Number.isFinite(rate) ? rate : 0);
    return "Tipo de cambio actualizado";
  });
}

/* ---------- Inversiones ---------- */
const units = (f: FormData) => { const v = text(f, "units").replace(/,/g, ""); return /^\d+(\.\d{1,8})?$/.test(v) ? Number(v) : 0; };
const cents = (f: FormData, k: string, label: string) => parseMoney(f.get(k), { label, allowZero: true });
export async function addPositionAction(f: FormData): Promise<Result> {
  return run(async (c) => { await investments.addPosition(c, id(f, "accountId"), { instrument: text(f, "instrument"), units: units(f), cost: cents(f, "cost", "El costo"), value: cents(f, "value", "El valor actual"), payFromCash: f.get("payFromCash") === "on" }); return "Posición agregada"; });
}
export async function makeAvailableAction(f: FormData): Promise<Result> {
  const key = text(f, "id");
  const r = await run(async (c) => { const type = pick(f, "type", ["debito", "ahorro"] as const), rate = annualRate(f); await files.safetyCopy(c.db, c.userId, "convertir"); await investments.makeAvailable(c, uuid(key), type, rate); return "Ahora cuenta como disponible"; });
  if (r.ok) redirect(`/cuentas/${key}`);
  return r;
}
export async function editPositionAction(f: FormData): Promise<Result> { return run(async (c) => { await investments.editPosition(c, id(f), { instrument: text(f, "instrument"), units: units(f), cost: cents(f, "cost", "El costo") }); return "Cambios guardados"; }); }
export async function captureValueAction(f: FormData): Promise<Result> { return run(async (c) => { await investments.captureValue(c, id(f), cents(f, "value", "El valor")); return "Valor actualizado"; }); }
export async function sellPositionAction(f: FormData): Promise<Result> { return run(async (c) => { await investments.sellPosition(c, id(f), cents(f, "amount", "El monto"), text(f, "date")); return "Venta registrada"; }); }
export async function deletePositionAction(f: FormData): Promise<Result> { return run(async (c) => { await investments.deletePosition(c, id(f)); return "Posición eliminada"; }); }
export async function addEventAction(f: FormData): Promise<Result> { return run(async (c) => { await investments.addEvent(c, id(f, "accountId"), { type: pick(f, "type", ["dividendo", "comision"] as const), amount: parseMoney(f.get("amount")), date: text(f, "date"), note: text(f, "note") }); return "Movimiento de inversión registrado"; }); }
export async function deleteEventAction(f: FormData): Promise<Result> { return run(async (c) => { await investments.deleteEvent(c, id(f)); return "Movimiento de inversión eliminado"; }); }

/* ---------- Metas ---------- */
const goalInput = (f: FormData) => ({
  name: text(f, "name"), kind: pick(f, "kind", ["ahorro", "inversion"] as const), target: parseMoney(f.get("target"), { label: "El monto de la meta" }),
  targetDate: text(f, "targetDate"), annualRate: text(f, "kind") === "inversion" ? parsePercent(f.get("annualRate"), "La tasa anual") : 0,
});
export async function createGoalAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    await goals.createGoal(c, { ...goalInput(f), initial: parseMoney(f.get("initial") || "0", { label: "El saldo inicial", allowZero: true }), initialInAccount: f.get("initialInAccount") === "on", linkedAccountId: text(f, "kind") === "inversion" ? optional(f, "linkedAccountId") : null });
    return "Meta creada";
  });
}
export async function updateGoalAction(f: FormData): Promise<Result> { return run(async (c) => { await goals.updateGoal(c, id(f), goalInput(f)); return "Meta actualizada"; }); }
export async function deleteGoalAction(f: FormData): Promise<Result> {
  const r = await run(async (c) => { await goals.deleteGoal(c, id(f), optional(f, "returnTo")); return "Meta eliminada"; });
  if (r.ok) redirect("/metas");
  return r;
}

/* ---------- Calculadora ---------- */
const netSchema = z.object({
  regime: z.enum(["sueldos", "asimilados", "resico", "empresarial"]), period: z.enum(["semanal", "quincenal", "mensual"]),
  gross: z.number().int().positive(), aguinaldoDays: z.number().min(0).max(365), vacationDays: z.number().min(0).max(365), vacationPremium: z.number().min(0).max(1000),
  others: z.array(z.object({ name: z.string().max(60), kind: z.enum(["monto", "porcentaje"]), value: z.number().min(0) })).max(10), clientWithholds: z.boolean(),
  month: z.number().int().min(1).max(12), deductions: z.number().int().min(0), priorIncome: z.number().int().min(0), priorDeductions: z.number().int().min(0), priorPaid: z.number().int().min(0),
});
/** Recalcula en el servidor: nunca confía en el neto que mande el navegador. */
export async function saveNetAction(f: FormData): Promise<Result> {
  return run(async (c) => {
    let raw: unknown;
    try { raw = JSON.parse(text(f, "input")); } catch { throw new UserError("Vuelve a calcular el neto."); }
    const parsed = netSchema.safeParse(raw);
    if (!parsed.success) throw new UserError("Revisa los datos de la calculadora.");
    const input: NetInput = parsed.data;
    const params = periodFor(await fiscalPeriods(), text(f, "month"));
    const result = calculateNet(input, params);
    if (result.net <= 0) throw new UserError("El neto debe ser mayor que cero para guardarlo.");
    await recurrences.createRecurrence(c, { type: "ingreso", amount: result.net, categoryId: id(f, "categoryId"), accountId: optional(f, "accountId"), description: text(f, "description") || "Ingreso neto", frequency: input.period, nextDate: text(f, "nextDate") });
    await c.db.query("insert into net_calculations (user_id, input, result, params_id) values ($1,$2,$3,$4)", [c.userId, JSON.stringify(input), JSON.stringify(result), params.id]);
    return "Ingreso recurrente guardado";
  });
}
