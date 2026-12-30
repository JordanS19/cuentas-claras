import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { UserError } from "@/domain/money";
import type { Db } from "../db";
import { DEFAULT_CATEGORIES } from "./categories";
import { type SessionFile, replaceData } from "./snapshot";

const SESSION_DAYS = 30;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) => scrypt(password.normalize("NFKC"), salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt)).toString("hex")}`;
}
async function verifyPassword(password: string, stored: string) {
  const [salt = "", key = ""] = stored.split(":");
  const actual = await derive(password, Buffer.from(salt, "hex"));
  const expected = Buffer.from(key, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
const normalize = (email: string) => email.trim().toLowerCase();
function checkPassword(password: string) {
  if (password.length < 10) throw new UserError("La contraseña debe tener al menos 10 caracteres.");
  if (password.length > 200) throw new UserError("La contraseña es demasiado larga.");
}
function validZone(zone: string) {
  try { new Intl.DateTimeFormat("es-MX", { timeZone: zone }); return zone || "America/Mexico_City"; } catch { return "America/Mexico_City"; }
}

export async function register(db: Db, rawEmail: string, password: string, zone: string): Promise<string> {
  const email = normalize(rawEmail);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Escribe un correo válido.");
  checkPassword(password);
  const hash = await hashPassword(password);
  return db.tx(async (t) => {
    const [user] = await t.query<{ id: string }>(
      "insert into users (email, password_hash, time_zone) values ($1,$2,$3) on conflict (email) do nothing returning id",
      [email, hash, validZone(zone)]);
    if (!user) throw new UserError("Ya existe una cuenta con ese correo. Inicia sesión.");
    for (const c of DEFAULT_CATEGORIES) {
      await t.query("insert into categories (user_id, name, type, color) values ($1,$2,$3,$4)", [user.id, c.name, c.type, c.color]);
    }
    return user.id;
  });
}

/** Crea la cuenta y le carga un archivo de sesión. La contraseña se elige aquí: el archivo no la trae. */
export async function registerFromFile(db: Db, email: string, password: string, zone: string, file: SessionFile): Promise<string> {
  return db.tx(async (t) => {
    const id = await register(t, email, password, zone);
    await replaceData(t, id, file);
    return id;
  });
}

const DUMMY = `${"0".repeat(32)}:${"0".repeat(128)}`;
export async function login(db: Db, email: string, password: string): Promise<string> {
  const [user] = await db.query<{ id: string; password_hash: string }>("select id, password_hash from users where email=$1", [normalize(email)]);
  const ok = await verifyPassword(password, user?.password_hash ?? DUMMY);
  if (!user || !ok) throw new UserError("El correo o la contraseña no coinciden.");
  return user.id;
}

export async function createSession(db: Db, userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.query("delete from sessions where expires_at < now()");
  await db.query("insert into sessions (token_hash, user_id, expires_at) values ($1,$2, now() + make_interval(days => $3))", [hashToken(token), userId, SESSION_DAYS]);
  return { token, maxAge: SESSION_DAYS * 86_400 };
}
export async function sessionUser(db: Db, token: string) {
  const [u] = await db.query<{ id: string; email: string; time_zone: string }>(
    "select u.id, u.email, u.time_zone from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at > now()", [hashToken(token)]);
  return u ?? null;
}
export async function destroySession(db: Db, token: string) {
  await db.query("delete from sessions where token_hash=$1", [hashToken(token)]);
}

/** Devuelve el token solo si la cuenta existe; quien llama no debe revelarlo en pantalla. */
export async function startReset(db: Db, email: string): Promise<string | null> {
  const [u] = await db.query<{ id: string }>("select id from users where email=$1", [normalize(email)]);
  if (!u) return null;
  const token = randomBytes(32).toString("base64url");
  await db.query("delete from password_resets where user_id=$1", [u.id]);
  await db.query("insert into password_resets (token_hash, user_id, expires_at) values ($1,$2, now() + interval '1 hour')", [hashToken(token), u.id]);
  return token;
}
export async function finishReset(db: Db, token: string, password: string): Promise<string> {
  checkPassword(password);
  const hash = await hashPassword(password);
  return db.tx(async (t) => {
    const [r] = await t.query<{ user_id: string }>("delete from password_resets where token_hash=$1 and expires_at > now() returning user_id", [hashToken(token)]);
    if (!r) throw new UserError("El enlace ya se usó o venció. Pide uno nuevo.");
    await t.query("update users set password_hash=$2 where id=$1", [r.user_id, hash]);
    await t.query("delete from sessions where user_id=$1", [r.user_id]);
    return r.user_id;
  });
}
export async function deleteUser(db: Db, userId: string, password: string) {
  const [u] = await db.query<{ password_hash: string }>("select password_hash from users where id=$1", [userId]);
  if (!u || !(await verifyPassword(password, u.password_hash))) throw new UserError("La contraseña no coincide.");
  await db.query("delete from users where id=$1", [userId]);
}
