import Link from "next/link";
import { loginAction, openDemoAction } from "@/app/actions";
import { ActionForm, TimeZoneField } from "@/components/ui";
import { LOCAL } from "@/server/session-files";
export const metadata = { title: "Iniciar sesión" };
export default function Page() {
  return <><h1>Inicia sesión</h1><ActionForm action={loginAction} submit="Iniciar sesión">
    <label>Correo<input type="email" name="email" autoComplete="email" required /></label>
    <label>Contraseña<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm>
    <p><Link href="/recuperar">Olvidé mi contraseña</Link></p><p>¿Aún no tienes cuenta? <Link href="/registro">Crea una</Link></p>
    <section className="other-ways"><h2>Otras formas de entrar</h2><Link className="button quiet" href="/abrir">Abrir un archivo de sesión</Link>
      {LOCAL && <ActionForm action={openDemoAction} submit="Probar con datos ficticios" busy="Preparando…" quiet><TimeZoneField /></ActionForm>}</section></>;
}
