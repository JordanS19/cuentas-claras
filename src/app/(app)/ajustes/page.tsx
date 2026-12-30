import { archiveCategoryAction, deleteUserAction, logoutAction, saveCategoryAction } from "@/app/actions";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { listCategories } from "@/server/services/categories";
import { currentUser, requireCtx } from "@/server/session";
export const metadata = { title: "Ajustes" };
export default async function Page() {
  const ctx = await requireCtx(), user = await currentUser(), all = await listCategories(ctx, true);
  const group = (type: "gasto" | "ingreso", title: string) => <section><div className="head"><h2>{title}</h2><Modal trigger="Agregar categoría" title={`Agregar categoría de ${type}`} className="button quiet"><ActionForm action={saveCategoryAction} submit="Agregar categoría"><input type="hidden" name="type" value={type} /><label>Nombre<input name="name" required maxLength={40} autoFocus /></label><label>Color<input type="color" name="color" defaultValue="#3E5C9A" /></label></ActionForm></Modal></div>
    <ul className="rows compact">{all.filter((c) => c.type === type).map((c) => <li key={c.id} className={c.archived ? "muted" : ""}><span className="swatch" style={{ background: c.color, borderColor: c.color }} aria-hidden /><span className="grow">{c.name}{c.archived && " (archivada)"}</span><div className="actions"><Modal trigger="Editar" title="Editar categoría" className="link" label={`Editar ${c.name}`}><ActionForm action={saveCategoryAction}><input type="hidden" name="id" value={c.id} /><label>Nombre<input name="name" required maxLength={40} defaultValue={c.name} /></label><label>Color<input type="color" name="color" defaultValue={c.color} /></label></ActionForm></Modal><ActionButton action={archiveCategoryAction} fields={{ id: c.id, archived: String(!c.archived) }} label={`${c.archived ? "Reactivar" : "Archivar"} ${c.name}`}>{c.archived ? "Reactivar" : "Archivar"}</ActionButton></div></li>)}</ul></section>;
  return (
    <><div className="head page"><h1>Ajustes</h1></div><div className="columns">{group("gasto", "Categorías de gasto")}{group("ingreso", "Categorías de ingreso")}</div>
      <section><h2>Tu cuenta</h2><p>{user!.email}. Zona horaria: {user!.time_zone}.</p><div className="inline"><form action={logoutAction}><button className="button quiet">Cerrar sesión</button></form>
        <Modal trigger="Eliminar cuenta y datos" title="Eliminar cuenta y datos" className="button quiet"><ActionForm action={deleteUserAction} submit="Eliminar todo" danger><p>Se borran tu cuenta, movimientos, presupuestos, metas e inversiones. No se puede deshacer.</p><label>Confirma tu contraseña<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm></Modal></div></section></>
  );
}
