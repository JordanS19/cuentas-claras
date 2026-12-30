import Link from "next/link";
import type { ReactNode } from "react";
import { dismissAlertAction } from "@/app/actions";
import { MovementForm } from "@/components/movement-form";
import { ActionButton, Modal, Nav } from "@/components/ui";
import { pendingAlerts } from "@/server/services/budgets";
import { getFormOptions, requireCtx } from "@/server/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireCtx();
  const [options, alerts] = await Promise.all([getFormOptions(), pendingAlerts(ctx)]);
  return (
    <div className="shell">
      <a className="skip" href="#contenido">Ir al contenido</a>
      <header className="side">
        <Link href="/" className="brand">Cuentas Claras</Link>
        <Modal trigger="Registrar" title="Registrar movimiento"><MovementForm options={options} /></Modal>
        <Nav />
      </header>
      <main id="contenido">
        {alerts.map((a) => (
          <div key={a.categoryId + a.threshold} className={a.threshold === 100 ? "alert bad" : "alert"} role="status">
            <span>{a.threshold === 100 ? `Llegaste al 100% de tu presupuesto de ${a.name}.` : `Ya usaste 80% o más de tu presupuesto de ${a.name}.`} <Link href="/presupuestos">Ver presupuestos</Link></span>
            <ActionButton action={dismissAlertAction} fields={{ categoryId: a.categoryId, threshold: String(a.threshold) }} label={`Cerrar aviso de ${a.name}`}>Cerrar</ActionButton>
          </div>
        ))}
        {children}
      </main>
    </div>
  );
}
