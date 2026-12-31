import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { UserError } from "@/domain/money";
import type { Db } from "./db";
import { type SessionFile, exportSession, parseSessionFile, replaceData } from "./services/snapshot";

/**
 * Copia de cada sesión en un archivo legible, junto a la base y fuera de Git (.data/sesiones).
 * Se reescribe con cada cambio; si la base falta o se daña, de aquí se recupera sola.
 */
export const DEMO_EMAIL = "ejemplo@cuentas.local";
/** En un servidor con más personas define MODO_LOCAL=false: sin archivos en disco ni sesión de ejemplo. */
export const LOCAL = process.env.MODO_LOCAL !== "false";
export const dataDir = () => process.env.DATA_DIR ?? path.join(process.cwd(), ".data", "pglite");
const root = () => path.join(path.dirname(dataDir()), "sesiones");

const slug = (email: string) => `${email.toLowerCase().replace(/[^a-z0-9._-]+/g, "_").slice(0, 60)}-${createHash("sha256").update(email.toLowerCase()).digest("hex").slice(0, 6)}`;
export const sessionPath = (email: string) => path.join(root(), `${slug(email)}.json`);
const historyDir = (email: string) => path.join(root(), "historial", slug(email));

/** Escribe aparte y renombra: un cierre a media escritura nunca deja el archivo a medias. */
async function write(file: string, text: string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  const handle = await fs.open(temp, "w", 0o600);
  try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
  await fs.rename(temp, file);
}
async function prune(dir: string, match: RegExp, keep: number) {
  const names = (await fs.readdir(dir)).filter((n) => match.test(n)).sort();
  await Promise.all(names.slice(0, Math.max(0, names.length - keep)).map((n) => fs.rm(path.join(dir, n), { force: true })));
}
const DAILY = /^\d{4}-\d{2}-\d{2}\.json$/, SAFETY = /^\d{4}-\d{2}-\d{2}_\d{6}_antes-de-[a-z-]+\.json$/;
const stamp = (zone: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}${p.minute}${p.second}` };
};

// Un guardado a la vez, para que el último en terminar sea siempre el más nuevo.
const state = globalThis as unknown as { __guardado?: Promise<unknown> };
function queue<T>(fn: () => Promise<T>): Promise<T> {
  const next = (state.__guardado ?? Promise.resolve()).then(fn, fn);
  state.__guardado = next.catch(() => undefined);
  return next;
}

/** Los datos ya están en la base; si el disco falla se avisa en la terminal y en Ajustes, sin perder el cambio. */
export async function saveSession(db: Db, userId: string): Promise<void> {
  if (!LOCAL) return;
  await queue(async () => {
    const file = await exportSession(db, userId, true), { correo, zona } = file.cuenta;
    if (correo === DEMO_EMAIL) return;
    const text = JSON.stringify(file), dir = historyDir(correo);
    await write(sessionPath(correo), text);
    await write(path.join(dir, `${stamp(zona).day}.json`), text);
    await prune(dir, DAILY, 30);
  }).catch((e) => console.error("[Cuentas Claras] No se pudo guardar la copia de la sesión:", e));
}
export async function safetyCopy(db: Db, userId: string, reason: "cargar" | "importar" | "ejemplo" | "convertir" | "vales"): Promise<void> {
  if (!LOCAL) return;
  await queue(async () => {
    const file = await exportSession(db, userId, true), { correo, zona } = file.cuenta;
    if (correo === DEMO_EMAIL) return;
    const dir = historyDir(correo), { day, time } = stamp(zona);
    await write(path.join(dir, `${day}_${time}_antes-de-${reason}.json`), JSON.stringify(file));
    await prune(dir, SAFETY, 20);
  });
}

export interface Copy { name: string; day: string; label: string }
const REASON: Record<string, string> = { cargar: "antes de cargar un archivo", importar: "antes de importar movimientos", ejemplo: "antes de cargar el ejemplo", convertir: "antes de pasar una cuenta a disponible", vales: "antes de convertir una cuenta en vales" };
/** La copia de hoy se omite: es lo que ya está en pantalla. */
export async function listCopies(email: string, today = ""): Promise<Copy[]> {
  const names = await fs.readdir(historyDir(email)).catch(() => [] as string[]);
  return names.filter((n) => n !== `${today}.json` && (DAILY.test(n) || SAFETY.test(n))).sort().reverse().map((name) => {
    const s = name.match(/_(\d{2})(\d{2})\d{2}_antes-de-(.+)\.json$/);
    return { name, day: name.slice(0, 10), label: s ? `${s[1]}:${s[2]}, ${REASON[s[3]!] ?? "copia"}` : "al terminar el día" };
  });
}
export async function readCopy(email: string, name: string): Promise<SessionFile> {
  if (!(await listCopies(email)).some((c) => c.name === name)) throw new UserError("Esa copia ya no existe.");
  return parseSessionFile(await fs.readFile(path.join(historyDir(email), name), "utf8"));
}
export async function lastSaved(email: string): Promise<Date | null> {
  return fs.stat(sessionPath(email)).then((s) => s.mtime, () => null);
}
export async function removeSession(email: string): Promise<void> {
  await queue(async () => { await fs.rm(sessionPath(email), { force: true }); await fs.rm(historyDir(email), { recursive: true, force: true }); });
}
export async function hasSessionFiles(): Promise<boolean> {
  return (await fs.readdir(root()).catch(() => [] as string[])).some((n) => n.endsWith(".json"));
}

/** Al abrir la base: recupera las sesiones que falten y crea la copia de las que aún no tienen. */
export async function syncSessionFiles(db: Db): Promise<void> {
  if (!LOCAL) return;
  const users = new Set((await db.query<{ email: string }>("select email from users")).map((u) => u.email));
  for (const name of (await fs.readdir(root()).catch(() => [] as string[])).filter((n) => n.endsWith(".json"))) {
    try {
      const file = parseSessionFile(await fs.readFile(path.join(root(), name), "utf8")), { correo, zona, clave } = file.cuenta;
      if (users.has(correo) || !clave) continue;
      await db.tx(async (t) => {
        const [u] = await t.query<{ id: string }>("insert into users (email, password_hash, time_zone) values ($1,$2,$3) returning id", [correo, clave, zona]);
        await replaceData(t, u!.id, file);
      });
      users.add(correo);
      console.log(`[Cuentas Claras] Se recuperó la sesión de ${correo} desde ${name}.`);
    } catch (e) {
      console.error(`[Cuentas Claras] No se pudo recuperar ${name}:`, e instanceof Error ? e.message : e);
    }
  }
  for (const u of await db.query<{ id: string; email: string }>("select id, email from users")) if (!(await lastSaved(u.email))) await saveSession(db, u.id);
}
