import fs from "node:fs/promises";
import path from "node:path";
import { PGlite, types, type Transaction } from "@electric-sql/pglite";
import { lockInstance } from "./instance-lock";
import { LOCAL, dataDir, hasSessionFiles, syncSessionFiles } from "./session-files";

/** Contrato mínimo de base de datos. Para RDS basta otra implementación sobre `pg`. */
export interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

const options = {
  parsers: {
    [types.DATE]: (v: string) => v,
    [types.INT8]: (v: string) => Number(v),
    [types.NUMERIC]: (v: string) => Number(v),
  },
};

function wrap(pg: PGlite | Transaction): Db {
  const db: Db = {
    query: async <T,>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows,
    tx: (fn) => ("transaction" in pg ? pg.transaction((t) => fn(wrap(t))) : fn(db)),
  };
  return db;
}

async function migrate(pg: PGlite) {
  await pg.exec("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const dir = path.join(process.cwd(), "db", "migrations");
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const done = new Set((await pg.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name));
  for (const name of files) {
    if (done.has(name)) continue;
    const sql = await fs.readFile(path.join(dir, name), "utf8");
    await pg.transaction(async (t) => {
      await t.exec(sql);
      await t.query("insert into schema_migrations (name) values ($1)", [name]);
    });
  }
}

/** Sin `dataDir` la base vive en memoria (pruebas). */
export async function openDb(dataDir?: string): Promise<Db> {
  if (dataDir) await fs.mkdir(path.dirname(dataDir), { recursive: true });
  const pg = await PGlite.create(dataDir ? { dataDir, ...options } : options);
  await migrate(pg);
  return wrap(pg);
}

/** Abre la base local; si está dañada la aparta (sin borrarla) y la rehace con los archivos de sesión. */
export async function openLocal(dir = dataDir()): Promise<Db> {
  const release = await lockInstance(dir);
  try {
    let db: Db;
    try {
      db = await openDb(dir);
    } catch (e) {
      if (!LOCAL || !(await hasSessionFiles())) throw e;
      const aside = `${dir}-danada-${Date.now()}`;
      console.error(`[Cuentas Claras] La base no abrió. Se guardó en ${aside} y se recuperan tus datos desde los archivos de sesión.`, e);
      await fs.rename(dir, aside);
      db = await openDb(dir);
    }
    await syncSessionFiles(db);
    return db;
  } catch (e) {
    release();
    throw e;
  }
}

// Una sola instancia por proceso, también tras la recarga en caliente de Next.
const store = globalThis as unknown as { __db?: Promise<Db> };
export function getDb(): Promise<Db> {
  store.__db ??= openLocal().catch((e) => {
    store.__db = undefined;
    throw e;
  });
  return store.__db;
}
