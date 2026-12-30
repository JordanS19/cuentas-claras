import { formatDate } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import type { CardStatus } from "@/server/services/cards";
import { Meter } from "./bits";

const day = (d: string) => formatDate(d).replace(/ \d{4}$/, "");
/** Una frase con lo que toca pagar, o null si faltan fechas. */
export function cardDue(c: CardStatus): string | null {
  if (c.pending?.overdue) return `Tu pago venció el ${day(c.pending.due)}: faltan ${formatMoney(c.pending.amount!, c.currency)}`;
  if (c.pending) return c.pending.amount === null ? `Paga a más tardar el ${day(c.pending.due)}` : `Paga ${formatMoney(c.pending.amount, c.currency)} a más tardar el ${day(c.pending.due)}`;
  if (c.nextDue) return c.nextCut ? `Nada por pagar del último corte. Próxima fecha límite: ${day(c.nextDue)}` : `Fecha límite de pago: ${day(c.nextDue)}`;
  return null;
}
export function CreditMeter({ card: c }: { card: CardStatus }) {
  if (c.limit === null || c.available === null) return null;
  return <div style={{ display: "grid", gap: ".375rem" }}><div className="split"><span>{c.available >= 0 ? <>Te quedan <strong className="num">{formatMoney(c.available, c.currency)}</strong> de crédito</> : <strong className="hot">Pasaste tu límite por {formatMoney(-c.available, c.currency)}</strong>}</span><span className="muted num">Límite {formatMoney(c.limit, c.currency)}</span></div><Meter percent={c.used!} tone={c.used! >= 100 ? "over" : ""} label={`Crédito usado de ${c.name}`} /><small>Usas {formatPercent(c.used!, 0)} de tu límite</small></div>;
}
