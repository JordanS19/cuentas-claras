import Link from "next/link";
import { formatMoney } from "@/domain/money";
import type { MonthlyMargin } from "@/server/services/goals";

/** Compara lo que piden las metas con lo que queda al mes, y enseña la cuenta. */
export function MarginNote({ margin: m, needed }: { margin: MonthlyMargin | null; needed: number }) {
  if (needed <= 0) return null;
  if (!m) return <p className="hint">Programa tu sueldo y tus gastos fijos en <Link href="/programados">el calendario</Link> y te decimos si te alcanza para tus metas.</p>;
  const over = needed > m.cents;
  return (
    <div className={over ? "note warn" : "note"}>
      <strong>{m.cents <= 0 ? "Hoy no te queda dinero al mes para tus metas." : over ? `Es más de lo que te queda al mes, unos ${formatMoney(m.cents)}.` : `Te alcanza: te quedan unos ${formatMoney(m.cents)} al mes.`}</strong>{over && " Considera mover fechas o bajar montos."}
      <br /><small>{formatMoney(m.income)} de ingresos menos {formatMoney(m.expenses)} de gastos{m.loans > 0 && <> y {formatMoney(m.loans)} de préstamos</>}. {m.source === "programado" ? <>Es lo que tienes <Link href="/programados">programado</Link>, sin tus gastos del día a día. Con 3 meses completos usaremos lo que registres.</> : <>Es el promedio de lo que registraste en {m.months === 1 ? "tu último mes cerrado" : `tus últimos ${m.months} meses cerrados`}. Si algo falta ahí, el número sale mal: <Link href="/movimientos">revísalo</Link>.</>}</small>
    </div>
  );
}
