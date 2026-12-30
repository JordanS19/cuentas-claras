import Link from "next/link";
import { loginAction } from "@/app/actions";
import { ActionForm } from "@/components/ui";
export const metadata = { title: "Iniciar sesión" };
export default function Page() {
  return <><h1>Inicia sesión</h1><ActionForm action={loginAction} submit="Iniciar sesión">
    <label>Correo<input type="email" name="email" autoComplete="email" required /></label>
    <label>Contraseña<input type="password" name="password" autoComplete="current-password" required /></label></ActionForm>
    <p><Link href="/recuperar">Olvidé mi contraseña</Link></p><p>¿Aún no tienes cuenta? <Link href="/registro">Crea una</Link></p></>;
}
