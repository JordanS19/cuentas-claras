import { UserError } from "@/domain/money";
import type { Ctx } from "../context";

export type CategoryType = "gasto" | "ingreso";
export interface Category { id: string; name: string; type: CategoryType; color: string; archived: boolean }

const g = (name: string, color: string) => ({ name, color, type: "gasto" as const });
const i = (name: string, color: string) => ({ name, color, type: "ingreso" as const });
export const DEFAULT_CATEGORIES = [
  g("Vivienda", "#8F74DD"), g("Supermercado", "#C9B6FF"), g("Restaurantes", "#FFB38A"), g("Transporte", "#FFD3BB"),
  g("Servicios", "#7FB4E8"), g("Salud", "#F08FB0"), g("Educación", "#A9D6B8"), g("Entretenimiento", "#FF8F6B"),
  g("Suscripciones", "#B59CF2"), g("Ropa", "#E7A6E0"), g("Deudas", "#D9A066"), g("Otros", "#A79FC2"),
  i("Sueldo", "#FFB38A"), i("Freelance", "#C9B6FF"), i("Otros ingresos", "#A79FC2"),
];

export function listCategories({ db, userId }: Ctx, includeArchived = false) {
  return db.query<Category>(
    `select id, name, type, color, archived_at is not null as archived from categories
      where user_id=$1 and ($2 or archived_at is null) order by type, (name like 'Otros%'), lower(name)`, [userId, includeArchived]);
}

function clean(name: string, color: string) {
  const n = name.trim();
  if (!n || n.length > 40) throw new UserError("El nombre debe tener entre 1 y 40 caracteres.");
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new UserError("Elige un color válido.");
  return n;
}
async function assertFree({ db, userId }: Ctx, name: string, type: string, except: string | null) {
  const [dup] = await db.query<{ archived: boolean }>(
    "select archived_at is not null as archived from categories where user_id=$1 and type=$2 and lower(name)=lower($3) and id is distinct from $4::uuid", [userId, type, name, except]);
  if (dup) throw new UserError(dup.archived ? "Ya existe esa categoría, pero está archivada. Puedes reactivarla." : "Ya existe una categoría con ese nombre.");
}

export async function createCategory(ctx: Ctx, input: { name: string; type: CategoryType; color: string }) {
  const name = clean(input.name, input.color);
  await assertFree(ctx, name, input.type, null);
  await ctx.db.query("insert into categories (user_id, name, type, color) values ($1,$2,$3,$4)", [ctx.userId, name, input.type, input.color]);
}
export async function updateCategory(ctx: Ctx, id: string, input: { name: string; color: string }) {
  const name = clean(input.name, input.color);
  const [c] = await ctx.db.query<{ type: string }>("select type from categories where id=$1 and user_id=$2", [id, ctx.userId]);
  if (!c) throw new UserError("No encontramos esa categoría.");
  await assertFree(ctx, name, c.type, id);
  await ctx.db.query("update categories set name=$3, color=$4 where id=$1 and user_id=$2", [id, ctx.userId, name, input.color]);
}
export async function setCategoryArchived({ db, userId }: Ctx, id: string, archived: boolean) {
  if (archived) {
    const [r] = await db.query("select 1 from recurrences where user_id=$1 and category_id=$2 and active", [userId, id]);
    if (r) throw new UserError("Un movimiento programado usa esta categoría. Páusalo o cámbialo antes de archivarla.");
  }
  await db.query("update categories set archived_at = case when $3 then now() end where id=$1 and user_id=$2", [id, userId, archived]);
}
