import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate, formatShortMonth } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import type { Budget } from "@/server/services/budgets";

export function Brand() {
  return <Link href="/" className="brand"><svg width="26" height="26" viewBox="0 0 26 26" aria-hidden><rect width="26" height="26" rx="6" fill="#ffb38a" /><path d="M6 8h14M6 16h14M6 20h14" stroke="#241a3d" strokeWidth="2.2" /></svg>Cuentas Claras</Link>;
}
export function Title({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <div className="title"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="inline">{actions}</div>}</div>;
}
export function Meter({ percent, label, tone = "" }: { percent: number; label: string; tone?: string }) {
  const p = Math.min(100, Math.max(0, percent));
  return <div className={`meter ${tone}`} role="progressbar" aria-label={label} aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-valuetext={formatPercent(percent, 0)}><span style={{ width: `${p}%` }} /></div>;
}
export function Ring({ percent, size = 84 }: { percent: number; size?: number }) {
  const around = 2 * Math.PI * 32, p = Math.min(100, Math.max(0, percent));
  return <svg className="ring" width={size} height={size} viewBox="0 0 76 76" role="img" aria-label={`${formatPercent(percent, 0)} de avance`}><circle cx="38" cy="38" r="32" /><circle cx="38" cy="38" r="32" strokeDasharray={`${((around * p) / 100).toFixed(1)} ${around.toFixed(1)}`} transform="rotate(-90 38 38)" /><text x="38" y="43" textAnchor="middle">{formatPercent(p, 0)}</text></svg>;
}
export function Tube({ b }: { b: Budget }) {
  // Con poco relleno la etiqueta queda sobre el fondo oscuro; con más, sobre el color.
  return <span className={`tube${b.percent >= 100 ? " over" : ""}${b.percent >= 22 ? " dark-label" : ""}`} role="img" aria-label={`${formatPercent(b.percent, 0)} usado`} style={{ display: "block" }}><i style={{ height: `${Math.min(100, b.percent)}%` }} /><b>{formatPercent(b.percent, 0)}</b></span>;
}
export const budgetRest = (b: Budget) => (b.remaining < 0 ? `${formatMoney(-b.remaining)} de más` : `Quedan ${formatMoney(b.remaining)}`);
export function AsOf({ date, stale }: { date: string; stale: boolean }) {
  return <small>Al {formatDate(date)}{stale && <span className="tag warn">Actualízalo</span>}</small>;
}
export function Gain({ cents, currency, base }: { cents: number; currency?: string; base?: number }) {
  return <span className={`num ${cents > 0 ? "positive" : ""}`}>{cents > 0 ? "+" : ""}{formatMoney(cents, currency)}{base ? ` (${formatPercent((cents / base) * 100)})` : ""}</span>;
}
export const STATUS_TONE: Record<string, string> = { completa: "", "a tiempo": "", atrasada: "warn", vencida: "bad" };
export function Status({ status }: { status: string }) {
  return <span className={`tag ${STATUS_TONE[status]}`}>{status[0]!.toUpperCase() + status.slice(1)}</span>;
}
/** Patrimonio mes a mes. La escala no empieza en cero: muestra el cambio, no la proporción. */
export function WorthLine({ points }: { points: { date: string; total: number }[] }) {
  const values = points.map((p) => p.total), lo = Math.min(...values), hi = Math.max(...values), pad = Math.max(1, (hi - lo) * 0.18);
  const x = (i: number) => Math.round(8 + (i / (points.length - 1)) * 616), y = (v: number) => Math.round(142 - ((v - lo + pad) / (hi - lo + 2 * pad)) * 134);
  const last = points.at(-1)!;
  return (
    <svg className="worthline" viewBox="0 0 632 176" role="img" aria-label={`Patrimonio: ${points.map((p) => `${formatDate(p.date)}, ${formatMoney(p.total)}`).join("; ")}`}>
      <path className="grid" d="M0 8H632M0 75H632M0 142H632" /><polyline points={points.map((p, i) => `${x(i)},${y(p.total)}`).join(" ")} /><circle cx={x(points.length - 1)} cy={y(last.total)} r="5" fill="#ffb38a" />
      {points.map((p, i) => <text key={p.date} x={x(i)} y="168" textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}>{i === points.length - 1 ? "hoy" : formatShortMonth(p.date).slice(0, 3)}</text>)}
    </svg>
  );
}
