import type { Account } from "@/server/services/accounts";
import type { Goal } from "@/server/services/goals";
import type { InvestmentAccount } from "@/server/services/investments";
import type { Choice } from "./quick-forms";

/** Opciones para los formularios cortos, a partir de los datos ya cargados. */
const spendable = (a: Account) => ["debito", "efectivo", "ahorro"].includes(a.type);
const debt = (a: Account) => a.type === "tarjeta" || a.type === "prestamo";
export const cashChoices = (list: Account[]): Choice[] => list.filter(spendable).map((a) => ({ id: a.id, name: a.name, cents: a.cash, currency: a.currency }));
export const sourceChoices = (list: Account[]): Choice[] => list.filter((a) => spendable(a) && a.currency === "MXN").map((a) => ({ id: `a:${a.id}`, name: a.name, cents: a.cash }));
export const debtChoices = (list: Account[]): Choice[] => list.filter((a) => debt(a) && a.currency === "MXN").map((a) => ({ id: `a:${a.id}`, name: a.name, cents: -a.cash, from: a.payFromId ? `a:${a.payFromId}` : undefined }));
/** Aportar a una meta vinculada es aportar a su cuenta de inversión. Solo en pesos: otra moneda pide capturar cuánto llegó. */
export const goalChoices = (list: Goal[]): Choice[] => list.filter((g) => !g.linkedAccount || g.linkedAccount.currency === "MXN").map((g) => ({ id: g.linkedAccountId ? `a:${g.linkedAccountId}` : `g:${g.id}`, name: g.name, cents: g.balance }));
export const positionChoices = (list: InvestmentAccount[]): Choice[] => list.flatMap((a) => a.openPositions.map((p) => ({ id: p.id, name: p.instrument, cents: p.value, currency: a.currency })));
/** Con qué se puede pagar una deuda: dinero en pesos u otra tarjeta de crédito. */
const paying = (a: Account) => (spendable(a) || a.type === "tarjeta") && a.currency === "MXN" && !a.archived;
export const payingChoices = (list: Account[], except?: string) => list.filter((a) => paying(a) && a.id !== except).map(({ id, name, type }) => ({ id, name, credit: type === "tarjeta" }));
export const paymentSources = (list: Account[]): Choice[] => list.filter(paying).map((a) => ({ id: `a:${a.id}`, name: a.name, cents: a.cash, debt: a.type === "tarjeta" }));
