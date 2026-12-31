import Link from "next/link";
import { type ISODate, formatMonth, formatShortMonth } from "@/domain/dates";
import { formatMoney, formatPercent } from "@/domain/money";
import type { MonthTotals } from "@/server/services/summary";

export const monthName = (d: ISODate) => formatMonth(d).split(" ")[0]!.toLowerCase();
/** Lista o resumen: las dos formas de ver los movimientos. */
export function MovementViews({ current }: { current: "lista" | "resumen" }) {
  return <nav className="inline" aria-label="Vista"><Link className="chip" href="/movimientos" aria-current={current === "lista" ? "true" : undefined}>Lista</Link><Link className="chip" href="/movimientos/resumen" aria-current={current === "resumen" ? "true" : undefined}>Resumen del mes</Link></nav>;
}
/** «$300.00 más (12%)» contra el periodo anterior. */
export function change(now: number, before: number): string {
  if (now === before) return "Igual";
  const diff = `${formatMoney(Math.abs(now - before))} ${now > before ? "más" : "menos"}`;
  return before ? `${diff} (${formatPercent((Math.abs(now - before) / before) * 100, 0)})` : diff;
}
/** Ingresos y gastos por mes. Cada par de barras abre su mes. */
export function MonthBars({ data, current, href }: { data: MonthTotals[]; current: ISODate; href: (m: ISODate) => string }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expenses]));
  const bar = (v: number, c: string) => <i className={c} style={{ height: v ? `max(3px, ${((v / max) * 100).toFixed(1)}%)` : 0 }} />;
  return (
    <figure className="chart">
      <ul className="legend"><li><i className="dot income" /> Ingresos</li><li><i className="dot expense" /> Gastos</li></ul>
      <div className="mbars">{data.map((d) => (
        <Link key={d.month} href={href(d.month)} scroll={false} aria-current={d.month === current ? "true" : undefined} aria-label={`${formatMonth(d.month)}: ingresos ${formatMoney(d.income)}, gastos ${formatMoney(d.expenses)}`}>
          <span className="pairbars">{bar(d.income, "income")}{bar(d.expenses, "expense")}</span><small>{formatShortMonth(d.month).slice(0, 3)}</small>
          <span className="tip" aria-hidden><small>{formatMonth(d.month)}</small><br /><b className="num">{formatMoney(d.income)}</b> ingresos<br /><b className="num">{formatMoney(d.expenses)}</b> gastos</span>
        </Link>))}</div>
      <details><summary>Ver como tabla</summary><div className="scroll"><table className="data"><thead><tr><th>Mes</th><th className="r">Ingresos</th><th className="r">Gastos</th><th className="r">Balance</th></tr></thead>
        <tbody>{[...data].reverse().map((d) => <tr key={d.month}><th scope="row">{formatMonth(d.month)}</th><td className="r num">{formatMoney(d.income)}</td><td className="r num">{formatMoney(d.expenses)}</td><td className="r num">{formatMoney(d.income - d.expenses)}</td></tr>)}</tbody></table></div></details>
    </figure>
  );
}
