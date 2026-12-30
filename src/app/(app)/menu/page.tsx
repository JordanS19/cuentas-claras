import Link from "next/link";
import { Title } from "@/components/bits";
import { requireCtx } from "@/server/session";
export const metadata = { title: "Menú" };
const ITEMS = [["/presupuestos", "Presupuestos", "Tus límites y cuánto te queda"], ["/inversiones", "Inversiones", "Valor, ganancia y proyección"], ["/programados", "Movimientos programados", "Lo que viene y tu punto más bajo"], ["/calculadora", "Calculadora de neto", "De tu sueldo bruto, cuánto te queda"], ["/ajustes", "Ajustes", "Categorías, cuenta y datos"]] as const;
export default async function Page() {
  await requireCtx();
  return <><Title title="Menú" /><nav className="menu" aria-label="Más secciones">{ITEMS.map(([href, name, text]) => <Link key={href} href={href}><strong>{name}</strong><span className="muted">{text}</span></Link>)}</nav></>;
}
