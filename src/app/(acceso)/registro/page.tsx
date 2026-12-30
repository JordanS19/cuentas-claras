import Link from "next/link";
import { registerAction } from "@/app/actions";
import { ActionForm, TimeZoneField } from "@/components/ui";
export const metadata = { title: "Crear cuenta" };
export default function Page() {
  return <><h1>Crea tu cuenta</h1><p>Tus datos se guardan en esta computadora, dentro de la carpeta del proyecto.</p><ActionForm action={registerAction} submit="Crear cuenta"><TimeZoneField />
    <label>Correo<input type="email" name="email" autoComplete="email" required /></label>
    <label>Contraseña<input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>Al menos 10 caracteres.</small></label></ActionForm>
    <p>¿Ya tienes cuenta? <Link href="/entrar">Inicia sesión</Link></p></>;
}
