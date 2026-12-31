import { randomUUID } from "node:crypto";
import { z } from "zod";
import { UserError } from "@/domain/money";
import type { Db } from "../db";

/** De padres a hijos: es el orden para insertar, y al revés para borrar. */
const TABLES = ["accounts", "account_snapshots", "exchange_rates", "categories", "voucher_categories", "goals", "recurrences", "recurrence_overrides", "movements", "budgets", "budget_alerts", "positions", "position_values", "investment_events", "net_calculations"] as const;
const REFERENCES: Record<string, (typeof TABLES)[number]> = {
  account_id: "accounts", to_account_id: "accounts", linked_account_id: "accounts", pay_from_account_id: "accounts", category_id: "categories",
  goal_id: "goals", from_goal_id: "goals", recurrence_id: "recurrences", position_id: "positions",
};
const VERSION = 1;

const fileSchema = z.object({
  formato: z.literal("cuentas-claras"),
  version: z.number().int().positive(),
  guardado: z.string(),
  // `clave` es el hash de la contraseña: solo va en la copia automática local, nunca en la descarga.
  cuenta: z.object({ correo: z.string(), zona: z.string(), clave: z.string().optional() }),
  datos: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});
export type SessionFile = z.infer<typeof fileSchema>;

export function parseSessionFile(text: string): SessionFile {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new UserError("Ese archivo no es una sesión de Cuentas Claras."); }
  const parsed = fileSchema.safeParse(raw);
  if (!parsed.success) throw new UserError("Ese archivo no es una sesión de Cuentas Claras. Si es un CSV, usa Importar movimientos.");
  if (parsed.data.version > VERSION) throw new UserError("Ese archivo es de una versión más nueva de la app. Actualízala con git pull.");
  return parsed.data;
}

export async function exportSession(db: Db, userId: string, withKey = false): Promise<SessionFile> {
  return db.tx(async (t) => {
    const [user] = await t.query<{ email: string; time_zone: string; password_hash: string }>("select email, time_zone, password_hash from users where id=$1", [userId]);
    if (!user) throw new UserError("No encontramos tu cuenta.");
    const datos: SessionFile["datos"] = {};
    for (const table of TABLES) {
      // to_jsonb conserva los microsegundos de created_at, que deciden qué movimientos siguen a cada saldo.
      const [r] = await t.query<{ rows: Record<string, unknown>[] }>(`select coalesce(jsonb_agg(to_jsonb(x) - 'user_id'), '[]'::jsonb) as rows from ${table} x where user_id=$1`, [userId]);
      datos[table] = r!.rows;
    }
    return { formato: "cuentas-claras", version: VERSION, guardado: new Date().toISOString(), cuenta: { correo: user.email, zona: user.time_zone, ...(withKey ? { clave: user.password_hash } : {}) }, datos };
  });
}

/** Reemplaza todo lo del usuario por lo del archivo. Si algo no cuadra, no cambia nada. */
export async function replaceData(db: Db, userId: string, file: SessionFile): Promise<void> {
  try {
    await db.tx(async (t) => {
      for (const table of [...TABLES].reverse()) await t.query(`delete from ${table} where user_id=$1`, [userId]);
      // Identificadores nuevos: el mismo archivo puede abrirse en dos cuentas, y ninguna referencia apunta fuera de él.
      const ids = new Map<string, Map<string, string>>();
      for (const table of TABLES) {
        const rows = file.datos[table] ?? [];
        // Se reparten antes de recorrer los renglones: una cuenta puede apuntar a otra que viene después.
        const own = new Map(rows.map((r) => [String(r.id), randomUUID() as string]));
        ids.set(table, own);
        if (!rows.length) continue;
        const known = new Set((await t.query<{ name: string }>("select column_name as name from information_schema.columns where table_schema=current_schema() and table_name=$1", [table])).map((c) => c.name));
        const columns = Object.keys(rows[0]!).filter((c) => known.has(c) && c !== "user_id");
        const clean = rows.map((row) => {
          const out: Record<string, unknown> = {};
          for (const c of columns) {
            const v = row[c] ?? null;
            if (c === "id") out.id = own.get(String(v));
            else if (REFERENCES[c] && v !== null) {
              const target = ids.get(REFERENCES[c]!)?.get(String(v));
              if (!target) throw new Error(`${table}.${c} apunta a algo que no está en el archivo`);
              out[c] = target;
            } else out[c] = v;
          }
          return out;
        });
        const list = columns.map((c) => `"${c}"`).join(", ");
        await t.query(`insert into ${table} (user_id, ${list}) select $1, ${list} from jsonb_populate_recordset(null::${table}, $2::jsonb)`, [userId, JSON.stringify(clean)]);
      }
    });
  } catch (e) {
    console.error("[Cuentas Claras] No se pudo cargar el archivo:", e instanceof Error ? e.message : e);
    throw new UserError("El archivo está incompleto o dañado. No cambiamos nada de lo que tenías.");
  }
}
