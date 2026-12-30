import Link from "next/link";
import { MovementList } from "@/components/movement-list";
import { type MovementFilter, countMovements, listMovements } from "@/server/services/movements";
import { getFormOptions, requireCtx } from "@/server/session";

export const metadata = { title: "Movimientos" };
const PAGE = 50;
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams, q = (k: string) => (typeof raw[k] === "string" ? raw[k] : "");
  const ctx = await requireCtx(), options = await getFormOptions();
  const filter: MovementFilter = { from: q("desde"), to: q("hasta"), type: q("tipo"), categoryId: q("categoria"), accountId: q("cuenta"), text: q("buscar") };
  const page = Math.max(1, Math.trunc(Number(q("pagina"))) || 1);
  const [items, count] = await Promise.all([listMovements(ctx, filter, PAGE, (page - 1) * PAGE), countMovements(ctx, filter)]);
  const active = Object.values(filter).some(Boolean);
  const query = (extra: Record<string, string>) => new URLSearchParams({ ...Object.fromEntries(["desde", "hasta", "tipo", "categoria", "cuenta", "buscar"].map((k) => [k, q(k)]).filter(([, v]) => v)), ...extra }).toString();
  return (
    <>
      <div className="head page"><h1>Movimientos</h1><div className="inline"><Link className="button quiet" href="/programados">Programados</Link><a className="button quiet" href={`/movimientos/exportar?${query({})}`} download>Descargar CSV</a></div></div>
      <form className="filters" key={query({})}>
        <label className="wide">Buscar<input type="search" name="buscar" defaultValue={filter.text} placeholder="Descripción, comercio, categoría" /></label>
        <label>Desde<input type="date" name="desde" defaultValue={filter.from} /></label><label>Hasta<input type="date" name="hasta" defaultValue={filter.to} /></label>
        <label>Tipo<select name="tipo" defaultValue={filter.type}><option value="">Todos</option><option value="gasto">Gastos</option><option value="ingreso">Ingresos</option><option value="traspaso">Traspasos</option></select></label>
        <label>Categoría<select name="categoria" defaultValue={filter.categoryId}><option value="">Todas</option>{options.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Cuenta<select name="cuenta" defaultValue={filter.accountId}><option value="">Todas</option>{options.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <div className="inline"><button className="button quiet">Filtrar</button>{active && <Link href="/movimientos">Quitar filtros</Link>}</div>
      </form>
      {items.length ? <><p className="hint">{count.toLocaleString("es-MX")} {count === 1 ? "movimiento" : "movimientos"}</p><MovementList movements={items} options={options} /></>
        : <p className="empty">{active ? "Ningún movimiento coincide con estos filtros." : "Aún no hay movimientos. Usa «Registrar» para anotar el primero."}</p>}
      {count > PAGE && <nav className="inline pager" aria-label="Páginas">{page > 1 && <Link href={`?${query({ pagina: String(page - 1) })}`}>Más recientes</Link>}<span>Página {page} de {Math.ceil(count / PAGE)}</span>{page * PAGE < count && <Link href={`?${query({ pagina: String(page + 1) })}`}>Más antiguos</Link>}</nav>}
    </>
  );
}
