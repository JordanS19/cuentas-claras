import Link from "next/link";
import { Title } from "@/components/bits";
import { ImportForm } from "@/components/import-form";
import { MovementForm } from "@/components/movement-form";
import { MovementList } from "@/components/movement-list";
import { RecurrenceForm } from "@/components/recurrence-form";
import { MovementViews } from "@/components/summary-bits";
import { Modal } from "@/components/ui";
import { addDays, formatDate } from "@/domain/dates";
import { formatMoney } from "@/domain/money";
import { forecast } from "@/server/services/forecast";
import { type Movement, type MovementFilter, countMovements, listMovements } from "@/server/services/movements";
import { getAccounts, getFormOptions, requireCtx } from "@/server/session";

export const metadata = { title: "Movimientos" };
const PAGE = 50, KEYS = ["desde", "hasta", "tipo", "categoria", "cuenta", "buscar", "vales"];
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams, q = (k: string) => (typeof raw[k] === "string" ? raw[k] : "");
  const ctx = await requireCtx(), options = await getFormOptions();
  const filter: MovementFilter = { from: q("desde"), to: q("hasta"), type: q("tipo"), categoryId: q("categoria"), accountId: q("cuenta"), text: q("buscar"), noVouchers: q("vales") === "no" };
  const page = Math.max(1, Math.trunc(Number(q("pagina"))) || 1);
  const [items, count, ahead] = await Promise.all([listMovements(ctx, filter, PAGE, (page - 1) * PAGE), countMovements(ctx, filter), forecast(ctx, addDays(ctx.today, 60), await getAccounts())]);
  const active = Object.values(filter).some(Boolean), advanced = Boolean(filter.from || filter.to || filter.categoryId || filter.accountId || filter.noVouchers);
  const query = (extra: Record<string, string>) => new URLSearchParams(Object.entries({ ...Object.fromEntries(KEYS.map((k) => [k, q(k)])), ...extra }).filter(([, v]) => v)).toString();
  const days: { date: string; items: Movement[] }[] = [];
  for (const m of items) { if (days.at(-1)?.date !== m.date) days.push({ date: m.date, items: [] }); days.at(-1)!.items.push(m); }
  return (
    <>
      <Title title="Movimientos" actions={<><Modal trigger="Mover dinero" title="Mover dinero" className="button quiet"><MovementForm options={options} type="traspaso" /></Modal><Modal trigger="Agregar ingreso" title="Agregar ingreso" className="button quiet"><MovementForm options={options} type="ingreso" /></Modal><Modal trigger="Agregar gasto" title="Agregar gasto"><MovementForm options={options} type="gasto" /></Modal></>}>{count.toLocaleString("en-US")} {count === 1 ? "movimiento" : "movimientos"}{active ? ` con estos filtros${filter.noVouchers ? ", sin compras con vales" : ""}` : ""}</Title>
      <MovementViews current="lista" />
      <form className="filters" key={query({})}>
        <div className="search inline" style={{ flexWrap: "nowrap" }}><input type="search" name="buscar" aria-label="Buscar movimientos" defaultValue={filter.text} placeholder="Buscar: despensa, concierto…" /><button className="button quiet">Buscar</button></div>
        <nav className="inline" aria-label="Tipo de movimiento">{[["", "Todos"], ["gasto", "Gastos"], ["ingreso", "Ingresos"], ["traspaso", "Traspasos"]].map(([v, l]) => <Link key={l} className="chip" href={`/movimientos?${query({ tipo: v! })}`} aria-current={(filter.type ?? "") === v ? "true" : undefined} scroll={false}>{l}</Link>)}</nav>
        {filter.type && <input type="hidden" name="tipo" value={filter.type} />}
        {filter.noVouchers && <input type="hidden" name="vales" value="no" />}
        <details open={advanced}><summary>Más filtros</summary><div className="fields four">
          <label>Desde<input type="date" name="desde" defaultValue={filter.from} /></label><label>Hasta<input type="date" name="hasta" defaultValue={filter.to} /></label>
          <label>Categoría<select name="categoria" defaultValue={filter.categoryId}><option value="">Todas</option>{options.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Cuenta<select name="cuenta" defaultValue={filter.accountId}><option value="">Todas</option>{options.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></div>
          <div className="inline"><button className="button quiet">Aplicar filtros</button>{active && <Link href="/movimientos">Quitar filtros</Link>}</div></details>
      </form>
      <div className="mosaic" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ flex: "2.2 1 22rem" }}>
          {days.map((d) => { const spent = d.items.reduce((s, m) => s + (m.type === "gasto" ? m.amount : 0), 0); return <section key={d.date} className="day"><div className="split"><h2>{d.date === ctx.today ? "Hoy" : d.date === addDays(ctx.today, -1) ? "Ayer" : formatDate(d.date, "long")}</h2>{spent > 0 && <span className="muted num">Gastaste {formatMoney(spent)}</span>}</div><MovementList movements={d.items} options={options} dates={false} /></section>; })}
          {!items.length && <p className="empty">{active ? <>Ningún movimiento coincide. <Link href="/movimientos">Quitar filtros</Link></> : "Aún no hay movimientos. Agrega tu primer gasto o ingreso."}</p>}
          {count > PAGE && <nav className="inline" aria-label="Páginas">{page > 1 && <Link className="button quiet" href={`?${query({ pagina: String(page - 1) })}`}>Más recientes</Link>}<span>Página {page} de {Math.ceil(count / PAGE)}</span>{page * PAGE < count && <Link className="button quiet" href={`?${query({ pagina: String(page + 1) })}`}>Más antiguos</Link>}</nav>}
        </div>
        <div className="stack" style={{ flex: "1 1 18rem" }}>
          <section className="tile lilac"><h2>Lo que sigue</h2>{ahead.items.length ? ahead.items.slice(0, 5).map((i, k) => <div key={k} className="split"><span><strong>{i.title}</strong><br />{formatDate(i.date)}</span><strong className="num">{i.amount > 0 ? "+" : ""}{formatMoney(i.amount)}</strong></div>) : <p>Programa tu renta, suscripciones o sueldo y se registrarán solos en su fecha.</p>}<div className="inline"><Link className="button quiet" href="/programados">Ver calendario</Link><Modal trigger="Programar" title="Programar movimiento" className="button quiet"><RecurrenceForm options={options} /></Modal></div></section>
          <section className="tile dark"><h2>Exportar e importar</h2><p>Descarga {active ? "los movimientos que ves, ya filtrados" : "todos tus movimientos"}, para Excel o Google Sheets. O trae los que tengas en otro archivo.</p><div className="inline"><a className="button quiet" href={`/movimientos/exportar?${query({})}`} download>Descargar CSV</a><Modal trigger="Importar CSV" title="Importar movimientos" className="button quiet"><ImportForm accounts={options.accounts.filter((a) => a.type !== "inversion" && a.type !== "vales" && a.currency === "MXN").map(({ id, name }) => ({ id, name }))} /></Modal></div></section>
        </div>
      </div>
    </>
  );
}
