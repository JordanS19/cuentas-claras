import { archiveCategoryAction, deleteUserAction, demoAction, loadFileAction, logoutAction, restoreCopyAction, saveCategoryAction } from "@/app/actions";
import { Title } from "@/components/bits";
import { ImportForm } from "@/components/import-form";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { formatDate, todayIn } from "@/domain/dates";
import { type Category, listCategories } from "@/server/services/categories";
import { currentUser, getFormOptions, requireCtx } from "@/server/session";
import { DEMO_EMAIL, LOCAL, lastSaved, listCopies, sessionPath } from "@/server/session-files";
export const metadata = { title: "Ajustes" };
export default async function Page() {
  const ctx = await requireCtx(), user = await currentUser(), all = await listCategories(ctx, true);
  const { accounts } = await getFormOptions(), demo = user!.email === DEMO_EMAIL, auto = LOCAL && !demo;
  const [saved, copies] = auto ? await Promise.all([lastSaved(user!.email), listCopies(user!.email, ctx.today)]) : [null, []];
  const when = saved && `${todayIn(user!.time_zone, saved) === ctx.today ? "hoy" : formatDate(todayIn(user!.time_zone, saved))} a las ${saved.toLocaleTimeString("en-GB", { timeZone: user!.time_zone, hour: "2-digit", minute: "2-digit" })}`;
  const warning = auto ? "Reemplaza todo lo que tienes ahora. Antes se guarda una copia, por si quieres regresar." : "Reemplaza todo lo que tienes ahora.";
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
          <li><div className="grow"><strong>Sesión</strong><span className="muted">Abierta en este equipo</span></div><form action={logoutAction}><button className="button quiet">Cerrar sesión</button></form></li></ul></section>
      </div>
      <section className="tile"><h2>Tus datos</h2>
        {auto && <p>{when ? <>Se guardan solos en esta computadora con cada cambio. Último guardado: <strong>{when}</strong>.</> : "Todavía no existe el archivo de tu sesión. Revisa la terminal: puede que no haya permiso para escribir en la carpeta."}<br /><small className="path">{sessionPath(user!.email)}</small></p>}
        <ul className="rows">
          <li><div className="grow"><strong>Archivo de sesión</strong><span className="muted">Todo: cuentas, movimientos, presupuestos, metas e inversiones. No está cifrado.</span></div><div className="inline"><a className="button quiet" href="/ajustes/sesion" download>Descargar sesión</a>
            <Modal trigger="Cargar sesión" title="Cargar un archivo de sesión" className="button quiet"><ActionForm action={loadFileAction} submit="Reemplazar con este archivo" busy="Cargando…"><p>{warning}</p><label>Archivo<input type="file" name="file" accept=".json,application/json" required /></label></ActionForm></Modal></div></li>
          <li><div className="grow"><strong>Movimientos en CSV</strong><span className="muted">Llévalos a Excel o Google Sheets, o trae los de tu banco</span></div><div className="inline"><a className="button quiet" href="/movimientos/exportar" download>Exportar movimientos</a><Modal trigger="Importar movimientos" title="Importar movimientos" className="button quiet"><ImportForm accounts={accounts.filter((a) => a.type !== "inversion" && a.type !== "vales" && a.currency === "MXN").map(({ id, name }) => ({ id, name }))} /></Modal></div></li>
          {copies.length > 0 && <li><div className="grow"><strong>Copias anteriores</strong><span className="muted">Una por día de los últimos 30 días de uso, y otra antes de cada carga o importación</span></div><Modal trigger="Ver copias" title="Copias anteriores" className="button quiet"><p>{warning}</p><ul className="rows">{copies.map((c) => <li key={c.name}><div className="grow"><strong>{formatDate(c.day)}</strong><span className="muted">{c.label}</span></div><ActionButton className="button quiet" action={restoreCopyAction} fields={{ name: c.name }} label={`Regresar a la copia del ${formatDate(c.day)}, ${c.label}`}>Regresar a esta</ActionButton></li>)}</ul></Modal></li>}
          <li><div className="grow"><strong>Datos ficticios</strong><span className="muted">{demo ? "Vuelve a empezar con el ejemplo original" : "Para probar sin tocar tu cuenta, ábrelos desde la pantalla de inicio de sesión"}</span></div><Modal trigger={demo ? "Reiniciar ejemplo" : "Cargarlos aquí"} title="Cargar datos ficticios" className="button quiet"><ActionForm action={demoAction} submit="Reemplazar con datos ficticios" busy="Cargando…"><p>{warning}</p></ActionForm></Modal></li>
        </ul></section>
      {!demo && <section className="tile dark"><div className="head"><span style={{ flex: "1 1 16rem" }}><strong>Eliminar mi cuenta</strong><br />Borra tus datos, el archivo de tu sesión y sus copias. No se puede deshacer.</span><Modal trigger="Eliminar cuenta y datos" title="Eliminar cuenta y datos" className="button quiet warn"><ActionForm action={deleteUserAction} submit="Eliminar todo" danger><p>Se borra todo y no se puede deshacer.</p><label>Confirma tu contraseña<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm></Modal></div></section>}
    </>
  );
}
