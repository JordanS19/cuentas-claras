import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCsv, readMovements } from "@/domain/csv";
import type { Ctx } from "@/server/context";
import { type Db, openDb, openLocal } from "@/server/db";
import { lockInstance } from "@/server/instance-lock";
import * as acc from "@/server/services/accounts";
import * as auth from "@/server/services/auth";
import * as cats from "@/server/services/categories";
import { loadDemo, openDemo } from "@/server/services/demo";
import * as goals from "@/server/services/goals";
import { decodeText, importMovements, previewImport } from "@/server/services/import";
import * as mov from "@/server/services/movements";
import { exportSession, parseSessionFile, replaceData } from "@/server/services/snapshot";
import * as files from "@/server/session-files";

const TODAY = "2026-12-29", PASS = "contrasena-larga";
const user = async (db: Db, email = "a@prueba.mx"): Promise<Ctx> => ({ db, today: TODAY, userId: await auth.register(db, email, PASS, "America/Hermosillo") });
/** Lo que la persona ve, sin identificadores, para comparar dos sesiones. */
const view = async (c: Ctx) => ({
  worth: await acc.netWorth(c), history: await acc.netWorthHistory(c), csv: await mov.exportCsv(c),
  accounts: (await acc.listAccounts(c, true)).map((a) => [a.name, a.type, a.currency, a.cash, a.value]).sort(),
  goals: (await goals.listGoals(c)).map((g) => [g.name, g.balance]).sort(),
});

describe("CSV", () => {
  it("lee comillas, saltos, punto y coma y BOM", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","l1\nl2"\r\n')).toEqual([["a", "b"], ['x, "y"', "l1\nl2"]]);
    expect(parseCsv("Fecha;Monto\n2026-01-02;5")[1]).toEqual(["2026-01-02", "5"]);
  });
  it("entiende montos, fechas de banco y columnas de cargo y abono", () => {
    const { rows, errors } = readMovements("Banco X\nFecha,Concepto,Cargo,Abono\n13/12/2026,Súper,\"$1,234.50\",\n01/12/2026,Pago,0.00,500\n40/40/2026,Mal,1,\n02/12/2026,Vacío,,");
    expect(rows.map((r) => [r.date, r.type, r.amount])).toEqual([["2026-12-13", "gasto", 123_450], ["2026-12-01", "ingreso", 50_000]]);
    expect(errors.map((e) => e.line)).toEqual([5, 6]);
    expect(readMovements("Fecha,Monto\n01/02/2026,-3\n12/25/2026,(4)").rows.map((r) => [r.date, r.type, r.amount])).toEqual([["2026-01-02", "gasto", 300], ["2026-12-25", "gasto", 400]]);
    expect(() => readMovements("hola,mundo\n1,2")).toThrow(/columnas/);
    expect(readMovements("Fecha,Monto\n2026-01-01,1.234,5").errors).toHaveLength(1);
  });
  it("lee archivos de Excel en Windows-1252", () => {
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe("Café");
  });
});

describe("importar y sesiones", () => {
  let db: Db;
  beforeEach(async () => { db = await openDb(); });

  it("lo exportado se importa igual, y dos veces no duplica", async () => {
    const a = await user(db);
    await loadDemo(a);
    const csv = await mov.exportCsv(a), rows = csv.trim().split("\r\n").length - 1;
    expect((await previewImport(a, csv, null))).toMatchObject({ add: 0, duplicates: rows, errors: [], newCategories: [] });
    const file = await exportSession(db, a.userId), b = await user(db, "b@prueba.mx");
    file.datos.movements = [];
    await replaceData(db, b.userId, file);
    const done = await importMovements(b, csv, null);
    expect(done).toMatchObject({ add: rows, duplicates: 0, errors: [] });
    const strip = (t: string) => t.trim().split("\r\n").map((l) => l.replace(/(manual|recurrente|importacion),([^,]*)$/, "$2")).sort();
    expect(strip(await mov.exportCsv(b))).toEqual(strip(csv));
    expect((await previewImport(b, csv, null)).add).toBe(0);
  });
  it("respeta repetidos legítimos, crea categorías, avisa de cuentas y mueve el saldo", async () => {
    const c = await user(db);
    const id = await acc.createAccount(c, { name: "Nómina", institution: "", type: "debito", currency: "MXN", balance: 100_000 });
    const csv = `Fecha,Tipo,Monto,Categoría,Desde\n${TODAY},gasto,20,Café,nomina\n${TODAY},gasto,20,Café,nomina\n${TODAY},gasto,5,Otros,Banco Z\n${TODAY},gasto,7,Otros,\n${TODAY},traspaso,7,,`;
    expect(await importMovements(c, csv, id)).toMatchObject({ add: 4, newCategories: ["Café"], unknownAccounts: ["Banco Z"], withoutAccount: 1, errors: [{ line: 6 }] });
    expect((await acc.getAccount(c, id)).cash).toBe(100_000 - 4_700);
    expect((await cats.listCategories(c)).filter((x) => x.name === "Café")).toHaveLength(1);
    expect((await previewImport(c, `${csv}\n${TODAY},gasto,20,Café,nomina`, id)).add).toBe(1);
  });
  it("un archivo de sesión devuelve todo igual, también en otra cuenta", async () => {
    const a = await user(db);
    await loadDemo(a);
    const { setOccurrence, listOverrides, listRecurrences } = await import("@/server/services/recurrences");
    const [r] = await listRecurrences(a);
    await setOccurrence(a, r!.id, r!.nextDate, { amount: 123 });
    const before = await view(a), text = JSON.stringify(await exportSession(db, a.userId));
    expect(text).not.toContain("clave");
    await db.query("delete from movements where user_id=$1", [a.userId]);
    await replaceData(db, a.userId, parseSessionFile(text));
    expect((await acc.listAccounts(a)).find((x) => x.type === "tarjeta")!.payFrom).toBe("Nómina");
    expect((await listOverrides(a)).map((o) => o.amount)).toEqual([123]);
    expect(await view(a)).toEqual(before);
    const b = await auth.registerFromFile(db, "b@prueba.mx", PASS, "America/Hermosillo", parseSessionFile(text));
    expect(await view({ ...a, userId: b })).toEqual(before);
    expect(await view(a)).toEqual(before);
  });
  it("abre archivos de antes de la tasa y la fecha final", async () => {
    const a = await user(db);
    await loadDemo(a);
    const file = await exportSession(db, a.userId);
    for (const x of file.datos.accounts!) { delete x.annual_rate; delete x.pay_from_account_id; }
    file.datos.recurrences = file.datos.recurrences!.filter((x) => x.type !== "traspaso");
    for (const x of file.datos.recurrences) { delete x.end_date; delete x.to_account_id; }
    await replaceData(db, a.userId, file);
    expect((await acc.listAccounts(a)).every((x) => x.annualRate === null)).toBe(true);
  });
  it("un archivo dañado o ajeno no cambia nada", async () => {
    const a = await user(db);
    await loadDemo(a);
    const before = await view(a), file = await exportSession(db, a.userId);
    file.datos.accounts = file.datos.accounts!.slice(1);
    await expect(replaceData(db, a.userId, file)).rejects.toThrow(/dañado/);
    expect(await view(a)).toEqual(before);
    for (const bad of ["{", "{}", "Fecha,Monto", JSON.stringify({ ...file, version: 99 })]) expect(() => parseSessionFile(bad)).toThrow();
    await expect(auth.registerFromFile(db, "z@prueba.mx", PASS, "", file)).rejects.toThrow();
    expect(await db.query("select 1 from users where email='z@prueba.mx'")).toHaveLength(0);
  });
});

describe("archivos en disco", () => {
  let root: string, old: string | undefined;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "cc-")); old = process.env.DATA_DIR; process.env.DATA_DIR = path.join(root, "pglite"); });
  afterEach(async () => { if (old === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = old; await fs.rm(root, { recursive: true, force: true }); });

  it("si la base se borra, la sesión vuelve con su contraseña", async () => {
    const db = await openDb(), a = await user(db);
    await loadDemo(a);
    await files.saveSession(db, a.userId);
    const before = await view(a);
    const fresh = await openDb();
    await files.syncSessionFiles(fresh);
    expect(await view({ ...a, db: fresh, userId: await auth.login(fresh, "a@prueba.mx", PASS) })).toEqual(before);
    await files.syncSessionFiles(fresh); // Repetirlo no duplica.
    expect(await fresh.query("select 1 from users")).toHaveLength(1);
  });
  it("si la base está dañada, se aparta y se recupera", async () => {
    const db = await openDb(), a = await user(db);
    await files.saveSession(db, a.userId);
    await fs.mkdir(path.join(root, "pglite"));
    await fs.writeFile(path.join(root, "pglite", "PG_VERSION"), "basura");
    const back = await openLocal();
    expect(await auth.login(back, "a@prueba.mx", PASS)).toBeTruthy();
    expect((await fs.readdir(root)).some((n) => n.startsWith("pglite-danada-"))).toBe(true);
  });
  it("guarda copias, regresa a una y no acepta rutas ajenas", async () => {
    const db = await openDb(), a = await user(db);
    await acc.createAccount(a, { name: "Una", institution: "", type: "debito", currency: "MXN", balance: 100 });
    await files.safetyCopy(db, a.userId, "cargar");
    await loadDemo(a);
    const [copy] = await files.listCopies("a@prueba.mx");
    await replaceData(db, a.userId, await files.readCopy("a@prueba.mx", copy!.name));
    expect((await acc.listAccounts(a)).map((x) => x.name)).toEqual(["Una"]);
    await expect(files.readCopy("a@prueba.mx", "../../x.json")).rejects.toThrow();
    await files.saveSession(db, a.userId);
    expect(await files.lastSaved("a@prueba.mx")).not.toBeNull();
    await files.removeSession("a@prueba.mx");
    expect([await files.lastSaved("a@prueba.mx"), await files.listCopies("a@prueba.mx")]).toEqual([null, []]);
  });
  it("la sesión de prueba se reinicia y no deja archivo", async () => {
    const db = await openDb();
    await openDemo(db, files.DEMO_EMAIL, "America/Hermosillo");
    await files.saveSession(db, await openDemo(db, files.DEMO_EMAIL, "America/Hermosillo"));
    expect(await db.query("select 1 from users")).toHaveLength(1);
    expect(await files.hasSessionFiles()).toBe(false);
  });
  it("no deja abrir dos veces la misma carpeta", async () => {
    const release = await lockInstance(root);
    await expect(lockInstance(root)).rejects.toThrow(/ya está abierta/);
    release();
    await new Promise((r) => setTimeout(r, 50));
    (await lockInstance(root))();
  });
});
