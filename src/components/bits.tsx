import { formatDate } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import type { Budget } from "@/server/services/budgets";

export function Meter({ percent, label, tone = "" }: { percent: number; label: string; tone?: string }) {
  const p = Math.min(100, Math.max(0, percent));
  return <div className={`meter ${tone}`} role="progressbar" aria-label={label} aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-valuetext={formatPercent(percent, 0)}><span style={{ width: `${p}%` }} /></div>;
}
export function BudgetLine({ b }: { b: Budget }) {
  const tone = b.percent >= 100 ? "over" : b.percent >= 80 ? "near" : "";
  return (
    <div className="grow">
      <div className="split"><strong>{b.name}</strong><span className="num">{formatMoney(b.spent)} de {formatMoney(b.limit)}</span></div>
      <Meter percent={b.percent} label={`Presupuesto de ${b.name}`} tone={tone} />
      <div className="split"><small>{formatPercent(b.percent, 0)} usado</small><small className={tone === "over" && b.remaining < 0 ? "negative" : ""}>{b.remaining >= 0 ? `Quedan ${formatMoney(b.remaining)}` : `Te pasaste por ${formatMoney(-b.remaining)}`}</small></div>
    </div>
  );
}
export function AsOf({ date, stale }: { date: string; stale: boolean }) {
  return <small>Al {formatDate(date)}{stale && <span className="tag warn">Desactualizado</span>}</small>;
}
export function Gain({ cents, currency, base }: { cents: number; currency?: string; base?: number }) {
  return <span className={`num ${cents > 0 ? "positive" : cents < 0 ? "negative" : ""}`}>{cents > 0 ? "+" : ""}{formatMoney(cents, currency)}{base ? ` (${formatPercent((cents / base) * 100)})` : ""}</span>;
}
export const STATUS_TONE: Record<string, string> = { completa: "good", "a tiempo": "good", atrasada: "warn", vencida: "bad" };
