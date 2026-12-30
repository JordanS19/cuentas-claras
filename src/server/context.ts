import type { ISODate } from "@/domain/dates";
import type { Db } from "./db";

/** Todo servicio recibe quién pregunta y qué día es para esa persona. */
export interface Ctx { db: Db; userId: string; today: ISODate }

export const inTx = <T>(ctx: Ctx, fn: (ctx: Ctx) => Promise<T>) => ctx.db.tx((db) => fn({ ...ctx, db }));
