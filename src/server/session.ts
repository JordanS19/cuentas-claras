import "server-only";
import type { Captured } from "@/domain/balance";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { todayIn } from "@/domain/dates";
import type { Ctx } from "./context";
import { getDb } from "./db";
import { listAccounts } from "./services/accounts";
import { createSession, destroySession, sessionUser } from "./services/auth";
import { cardStatuses } from "./services/cards";
import { listCategories } from "./services/categories";
import { listGoals } from "./services/goals";
import { processDue } from "./services/recurrences";
import { saveSession } from "./session-files";

const COOKIE = "sesion";

export async function openSession(userId: string) {
  const { token, maxAge } = await createSession(await getDb(), userId);
  // En localhost no hay HTTPS; en producción define COOKIE_SECURE=true.
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge, secure: process.env.COOKIE_SECURE === "true" });
}
export async function closeSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await destroySession(await getDb(), token);
  jar.delete(COOKIE);
}

export const currentUser = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? sessionUser(await getDb(), token) : null;
});

/** Exige sesión y pone al día los movimientos programados antes de leer datos. */
export const requireCtx = cache(async (): Promise<Ctx> => {
  const user = await currentUser();
  if (!user) redirect("/entrar");
  const ctx = { db: await getDb(), userId: user.id, today: todayIn(user.time_zone) };
  if (await processDue(ctx)) await saveSession(ctx.db, ctx.userId);
  return ctx;
});

export const getAccounts = cache(async () => listAccounts(await requireCtx()));
export const getCards = cache(async () => cardStatuses(await requireCtx(), await getAccounts()));
export const getGoals = cache(async () => listGoals(await requireCtx()));

export interface FormOptions {
  today: string; lastAccountId: string;
  categories: { id: string; name: string; type: string }[];
  accounts: { id: string; name: string; type: string; currency: string; payFromId: string | null;
    /** Crédito que le queda a una tarjeta (o saldo de los vales) y su próxima fecha límite, si se conocen. */
    available: number | null; nextDue: string | null;
    /** Categorías que pagan los vales; vacío en las demás cuentas. */
    voucherCategories: string[];
    /** Último saldo capturado; null si la cuenta está archivada. */
    captured: Captured | null }[];
  goals: { id: string; name: string }[];
}
export const getFormOptions = cache(async (): Promise<FormOptions> => {
  const ctx = await requireCtx();
  const [categories, accounts, goals, last] = await Promise.all([
    listCategories(ctx), getAccounts(), getGoals(),
    ctx.db.query<{ id: string }>("select account_id as id from movements where user_id=$1 and deleted_at is null and type='gasto' and origin='manual' order by created_at desc limit 1", [ctx.userId]),
  ]);
  const cards = await getCards();
  return {
    today: ctx.today, lastAccountId: last[0]?.id ?? "",
    categories: categories.map(({ id, name, type }) => ({ id, name, type })),
    accounts: accounts.map(({ id, name, type, currency, payFromId, voucherCategories, cash, captured }) => { const card = cards.find((c) => c.id === id); return { id, name, type, currency, payFromId, available: card?.available ?? (type === "vales" ? cash : null), nextDue: card?.nextDue ?? null, voucherCategories, captured }; }),
    goals: goals.filter((g) => !g.linkedAccountId).map(({ id, name }) => ({ id, name })),
  };
});
