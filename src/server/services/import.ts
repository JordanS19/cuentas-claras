import type { ISODate } from "@/domain/dates";
import { type CsvMovement, plain, readMovements } from "@/domain/csv";
import { UserError } from "@/domain/money";
import { type Ctx, inTx } from "../context";
import { listAccounts } from "./accounts";
import { evaluateBudgets } from "./budgets";
import { listCategories } from "./categories";

/** Excel en español suele guardar CSV en Windows-1252; si no es UTF-8 válido se lee así. */
export function decodeText(bytes: Uint8Array): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}

interface Ready {
  type: string; amount_cents: number; received_cents: number | null; date: ISODate; category: string | null; category_id: string | null;
  account_id: string | null; to_account_id: string | null; goal_id: string | null; from_goal_id: string | null; description: string; merchant: string; payment_method: string;
}
export interface ImportSummary {
  add: number; duplicates: number; errors: { line: number; message: string }[]; newCategories: string[];
  /** Cuentas del archivo que no existen aquí; esos movimientos entran sin cuenta. */
  unknownAccounts: string[]; withoutAccount: number; from: ISODate | null; to: ISODate | null;
}

const key = (m: Omit<Ready, "received_cents" | "payment_method" | "category">) =>
  JSON.stringify([m.date, m.type, m.amount_cents, m.category_id, m.account_id, m.to_account_id, m.goal_id, m.from_goal_id, m.description, m.merchant]);

async function plan(ctx: Ctx, text: string, defaultAccountId: string | null) {
  const { rows, errors } = readMovements(text);
  const [accounts, categories, goals, existing] = await Promise.all([
    listAccounts(ctx, true), listCategories(ctx, true),
    ctx.db.query<{ id: string; name: string; linked: string | null }>("select id, name, linked_account_id as linked from goals where user_id=$1 and deleted_at is null", [ctx.userId]),
    ctx.db.query<Parameters<typeof key>[0]>("select date, type, amount_cents, category_id, account_id, to_account_id, goal_id, from_goal_id, description, merchant from movements where user_id=$1 and deleted_at is null", [ctx.userId]),
  ]);
  const byName = <T extends { name: string }>(list: T[], name: string) => list.find((x) => plain(x.name) === plain(name));
  const active = [...accounts].sort((a, b) => Number(a.archived) - Number(b.archived));
  const usable = (a: (typeof accounts)[number] | undefined) => a && a.currency === "MXN" && a.type !== "inversion";
  const fallback = accounts.find((a) => a.id === defaultAccountId && usable(a))?.id ?? null;
  const unknown = new Set<string>(), fresh = new Map<string, { name: string; type: string }>();
  const seen = new Map<string, number>();
  for (const m of existing) seen.set(key(m), (seen.get(key(m)) ?? 0) + 1);

  const ready: Ready[] = [];
  let duplicates = 0;
  const place = (name: string) => {
    if (!name) return { account: undefined, goal: undefined };
    const account = byName(active, name), goal = account ? undefined : byName(goals, name);
    if (!account && !goal) throw new UserError(`No existe la cuenta o meta «${name}». Agrégala primero.`);
    if (goal?.linked) return { account: accounts.find((a) => a.id === goal.linked), goal: undefined };
    return { account, goal };
  };
  const resolve = (r: CsvMovement): Ready => {
    const base = { type: r.type, amount_cents: r.amount, received_cents: null, date: r.date, category: null, category_id: null, account_id: null, to_account_id: null, goal_id: null, from_goal_id: null, description: r.description, merchant: r.merchant, payment_method: r.paymentMethod };
    if (r.type !== "traspaso") {
      if (r.currency !== "MXN") throw new UserError("Los gastos e ingresos deben estar en pesos.");
      const wanted = r.type === "gasto" ? r.from : r.to, account = wanted ? byName(active, wanted) : undefined;
      if (account && !usable(account)) throw new UserError(`«${account.name}» no recibe gastos ni ingresos: es de inversión o de otra moneda.`);
      if (wanted && !account) unknown.add(wanted);
      const voucher = account ?? accounts.find((a) => a.id === (wanted ? null : fallback));
      const name = r.category || (r.type === "gasto" ? "Otros" : "Otros ingresos"), category = byName(categories.filter((c) => c.type === r.type), name);
      if (r.type === "gasto" && voucher?.type === "vales" && !(category && voucher.voucherCategories.includes(category.id))) throw new UserError(`«${voucher.name}» es de vales y no paga «${name}».`);
      if (!category) fresh.set(`${r.type}:${plain(name)}`, { name, type: r.type });
      return { ...base, category: name, category_id: category?.id ?? null, account_id: account?.id ?? (wanted ? null : fallback) };
    }
    const from = place(r.from), to = place(r.to);
    if (!to.account && !to.goal) throw new UserError("Falta a dónde llegó el traspaso.");
    if ((from.account ?? from.goal)?.id === (to.account ?? to.goal)?.id) throw new UserError("El origen y el destino son iguales.");
    if (!r.from && !to.goal && to.account?.type !== "inversion") throw new UserError("Falta de dónde salió el traspaso.");
    if (from.account?.type === "vales" || to.account?.type === "vales") throw new UserError("El dinero de los vales no se puede mover a otra cuenta.");
    const cTo = to.account?.currency ?? "MXN", cFrom = from.account?.currency ?? (from.goal ? "MXN" : cTo);
    if (cFrom !== cTo && !r.received) throw new UserError(`Falta el «Monto recibido» en ${cTo}.`);
    return { ...base, received_cents: cFrom !== cTo ? r.received : null, account_id: from.account?.id ?? null, from_goal_id: from.goal?.id ?? null, to_account_id: to.account?.id ?? null, goal_id: to.goal?.id ?? null };
  };
  for (const r of rows) {
    try {
      const m = resolve(r), k = key(m), left = seen.get(k) ?? 0;
      // Dos movimientos idénticos en el archivo son válidos; solo se omiten los que ya están aquí.
      if (left > 0) { seen.set(k, left - 1); duplicates++; } else ready.push(m);
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      errors.push({ line: r.line, message: e.message });
    }
  }
  const dates = ready.map((m) => m.date).sort();
  const used = [...fresh.values()].filter((c) => ready.some((m) => m.type === c.type && !m.category_id && plain(m.category!) === plain(c.name)));
  const summary: ImportSummary = { add: ready.length, duplicates, errors: errors.sort((a, b) => a.line - b.line), newCategories: used.map((c) => c.name), unknownAccounts: [...unknown], withoutAccount: ready.filter((m) => m.type !== "traspaso" && !m.account_id).length, from: dates[0] ?? null, to: dates.at(-1) ?? null };
  return { ready, used, summary };
}

export const previewImport = async (ctx: Ctx, text: string, account: string | null) => (await plan(ctx, text, account)).summary;

/** Todo o nada: si algo falla no queda ningún movimiento a medias. */
export function importMovements(ctx: Ctx, text: string, account: string | null): Promise<ImportSummary> {
  return inTx(ctx, async (c) => {
    const { ready, used, summary } = await plan(c, text, account);
    if (!ready.length) throw new UserError("No hay movimientos nuevos que importar.");
    const ids = new Map<string, string>();
    for (const cat of used) {
      const [row] = await c.db.query<{ id: string }>("insert into categories (user_id, name, type, color) values ($1,$2,$3,'#A79FC2') returning id", [c.userId, cat.name, cat.type]);
      ids.set(`${cat.type}:${plain(cat.name)}`, row!.id);
    }
    // Al revés: el archivo va del más nuevo al más viejo, y así se conserva el orden de captura.
    const rows = ready.reverse().map(({ category, ...m }) => ({ ...m, category_id: m.category_id ?? (category ? ids.get(`${m.type}:${plain(category)}`) : null) }));
    await c.db.query(
      `insert into movements (user_id, type, amount_cents, received_cents, date, category_id, account_id, to_account_id, goal_id, from_goal_id, description, merchant, payment_method, origin)
       select $1, type, amount_cents, received_cents, date, category_id, account_id, to_account_id, goal_id, from_goal_id, description, merchant, payment_method, 'importacion'
         from jsonb_populate_recordset(null::movements, $2::jsonb)`, [c.userId, JSON.stringify(rows)]);
    await evaluateBudgets(c);
    return summary;
  });
}
