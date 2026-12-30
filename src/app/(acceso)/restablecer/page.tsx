import { resetAction } from "@/app/actions";
import { ActionForm } from "@/components/ui";
export const metadata = { title: "Nueva contraseña", referrer: "no-referrer" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return <><h1>Elige una contraseña nueva</h1><ActionForm action={resetAction} submit="Guardar contraseña"><input type="hidden" name="token" value={token} />
    <label>Contraseña nueva<input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>Al menos 10 caracteres.</small></label></ActionForm></>;
}
