"use client";
import { useState } from "react";
import { createAccountAction } from "@/app/actions";
import { ActionForm } from "./ui";

export function DebtRateField({ value }: { value?: number | null }) {
  return <label>Tasa de interés anual, en % (opcional)<input name="annualRate" inputMode="decimal" placeholder="45.5" defaultValue={value ?? ""} /><small>Viene en tu estado de cuenta o contrato, sin IVA. Escribe 0 si es sin intereses.</small></label>;
}
export function AccountForm({ type: initial = "debito" }: { type?: string }) {
  const [type, setType] = useState(initial);
  const debt = type === "tarjeta" || type === "prestamo";
  return (
    <ActionForm action={createAccountAction} submit="Agregar cuenta">
      <label>Tipo<select name="type" value={type} onChange={(e) => setType(e.target.value)}><option value="debito">Débito</option><option value="efectivo">Efectivo</option><option value="ahorro">Ahorro</option><option value="inversion">Inversión</option><option value="tarjeta">Tarjeta de crédito</option><option value="prestamo">Préstamo</option></select></label>
      <label>Nombre<input name="name" required maxLength={60} autoFocus placeholder={type === "efectivo" ? "Cartera" : debt ? "Tarjeta" : type === "inversion" ? "Portafolio" : "Nómina"} /></label>
      <label>Institución (opcional)<input name="institution" maxLength={60} list="instituciones" /></label>
      <datalist id="instituciones">{["Inbursa", "Nu", "Mercado Pago", "GBM", "Cetesdirecto", "BBVA", "Banamex", "Santander", "Banorte"].map((x) => <option key={x} value={x} />)}</datalist>
      <div className="pair"><label>{debt ? "Cuánto debes hoy" : type === "inversion" ? "Efectivo sin invertir" : "Saldo de hoy"}<input name="balance" inputMode="decimal" placeholder="0.00" /></label>
        <label>Moneda<select name="currency"><option>MXN</option><option>USD</option><option>EUR</option></select></label></div>
      {debt && <DebtRateField />}
      {type === "inversion" && <p className="hint">Después agregas tus posiciones (fondos, acciones, CETES) con su costo y valor.</p>}
    </ActionForm>
  );
}
