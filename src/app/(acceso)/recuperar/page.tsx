import Link from "next/link";
import { requestResetAction } from "@/app/actions";
import { ActionForm } from "@/components/ui";
export const metadata = { title: "Recuperar acceso" };
export default function Page() {
  return <><h1>Recupera tu acceso</h1><p>Esta versión local no manda correos: el enlace aparece en la terminal donde corre la app.</p><ActionForm action={requestResetAction} submit="Generar enlace">
    <label>Correo<input type="email" name="email" autoComplete="email" required /></label></ActionForm><p><Link href="/entrar">Volver a iniciar sesión</Link></p></>;
}
