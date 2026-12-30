import Link from "next/link";
import { openFileAction } from "@/app/actions";
import { ActionForm, TimeZoneField } from "@/components/ui";
export const metadata = { title: "Abrir un archivo de sesión" };
export default function Page() {
  return <><h1>Abre un archivo de sesión</h1><p>Se crea una cuenta en esta computadora con todo lo que trae el archivo. El archivo no cambia.</p><ActionForm action={openFileAction} submit="Abrir sesión" busy="Abriendo…"><TimeZoneField />
    <label>Archivo<input type="file" name="file" accept=".json,application/json" required /><small>Termina en .json. Lo descargas desde Ajustes.</small></label>
    <label>Correo (opcional)<input type="email" name="email" autoComplete="email" /><small>Si lo dejas vacío se usa el del archivo.</small></label>
    <label>Contraseña para esta computadora<input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>Al menos 10 caracteres. El archivo descargado no guarda la anterior.</small></label></ActionForm>
    <p>¿Tu cuenta ya está en esta computadora? <Link href="/entrar">Inicia sesión</Link> y carga el archivo desde Ajustes.</p></>;
}
