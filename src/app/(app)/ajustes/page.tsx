import { archiveCategoryAction, deleteUserAction, logoutAction, saveCategoryAction } from "@/app/actions";
import { Title } from "@/components/bits";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { type Category, listCategories } from "@/server/services/categories";
import { currentUser, requireCtx } from "@/server/session";
export const metadata = { title: "Ajustes" };
export default async function Page() {
  const ctx = await requireCtx(), user = await currentUser(), all = await listCategories(ctx, true);
  const chip = (c: Category) => <Modal key={c.id} title={c.name} className="chip" label={`Editar ${c.name}`} trigger={<><i className="dot" style={{ background: c.color }} />{c.name}</>}>
    {!c.archived && <ActionForm action={saveCategoryAction}><input type="hidden" name="id" value={c.id} /><label>Nombre<input name="name" required maxLength={40} defaultValue={c.name} /></label><label>Color<input type="color" name="color" defaultValue={c.color} /></label></ActionForm>}
    <div className="danger-zone"><ActionButton action={archiveCategoryAction} fields={{ id: c.id, archived: String(!c.archived) }}>{c.archived ? "Reactivar categoría" : "Archivar categoría"}</ActionButton></div></Modal>;
  const group = (type: "gasto" | "ingreso", title: string) => <><h3>{title}</h3><div className="inline">{all.filter((c) => c.type === type && !c.archived).map(chip)}</div></>;
  const old = all.filter((c) => c.archived);
  return (
    <>
      <Title title="Ajustes">Tus categorías, tu cuenta y tus datos.</Title>
      <div className="mosaic">
        <section className="tile" style={{ flex: "1.5 1 22rem" }}><div className="head"><h2>Categorías</h2><Modal trigger="Agregar categoría" title="Agregar categoría"><ActionForm action={saveCategoryAction} submit="Guardar categoría"><fieldset className="chips"><legend>Tipo</legend>{[["gasto", "Gasto"], ["ingreso", "Ingreso"]].map(([v, l], i) => <label key={v}><input type="radio" name="type" value={v} defaultChecked={i === 0} /><span>{l}</span></label>)}</fieldset><label>Nombre<input name="name" required maxLength={40} autoFocus /></label><label>Color<input type="color" name="color" defaultValue="#c9b6ff" /></label></ActionForm></Modal></div>
          <p className="muted">Toca una para cambiar su nombre o color, o para archivarla. Tu historial se conserva.</p>{group("gasto", "Gastos")}{group("ingreso", "Ingresos")}{old.length > 0 && <details><summary>Archivadas</summary><div className="inline">{old.map(chip)}</div></details>}</section>
        <section className="tile"><h2>Tu cuenta</h2><ul className="rows">
          <li><div className="grow"><strong>Correo</strong><span className="muted">{user!.email}</span></div></li>
          <li><div className="grow"><strong>Zona horaria</strong><span className="muted">{user!.time_zone.replace(/_/g, " ")}</span></div></li>
          <li><div className="grow"><strong>Tus movimientos</strong><span className="muted">Todos, en un archivo CSV</span></div><a className="button quiet" href="/movimientos/exportar" download>Descargar</a></li>
          <li><div className="grow"><strong>Sesión</strong><span className="muted">Abierta en este equipo</span></div><form action={logoutAction}><button className="button quiet">Cerrar sesión</button></form></li></ul></section>
      </div>
      <section className="tile dark"><div className="head"><span style={{ flex: "1 1 16rem" }}><strong>Eliminar mi cuenta</strong><br />Borra tus movimientos, presupuestos, metas e inversiones. No se puede deshacer.</span><Modal trigger="Eliminar cuenta y datos" title="Eliminar cuenta y datos" className="button quiet warn"><ActionForm action={deleteUserAction} submit="Eliminar todo" danger><p>Se borra todo y no se puede deshacer.</p><label>Confirma tu contraseña<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm></Modal></div></section>
    </>
  );
}
