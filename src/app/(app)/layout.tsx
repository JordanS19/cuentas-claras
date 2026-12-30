import Link from "next/link";
import type { ReactNode } from "react";
import { dismissAlertAction } from "@/app/actions";
import { Brand } from "@/components/bits";
import { ActionButton, BottomNav, Tabs } from "@/components/ui";
import { pendingAlerts } from "@/server/services/budgets";
import { requireCtx } from "@/server/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const alerts = await pendingAlerts(await requireCtx());
  return (
    <>
      <a className="skip" href="#contenido">Ir al contenido</a>
      <header className="top"><Brand /><Tabs /><Link href="/ajustes" className="only-small">Ajustes</Link></header>
      <main id="contenido">
        {alerts.map((a) => (
          <div key={a.categoryId + a.threshold} className="alert" role="status">
            <span>{a.threshold === 100 ? `Llegaste al 100% de tu presupuesto de ${a.name}.` : `Ya usaste 80% o más de tu presupuesto de ${a.name}.`} <Link href="/presupuestos">Ver presupuestos</Link></span>
            <ActionButton action={dismissAlertAction} fields={{ categoryId: a.categoryId, threshold: String(a.threshold) }} label={`Cerrar aviso de ${a.name}`}>Cerrar</ActionButton>
          </div>
        ))}
        {children}
      </main>
      <BottomNav />
    </>
  );
}
