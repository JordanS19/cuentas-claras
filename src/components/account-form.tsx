"use client";
import { useState } from "react";
import { createAccountAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import { ActionForm } from "./ui";

export function RateField({ type, value }: { type: string; value?: number | null }) {
  const debt = type === "tarjeta" || type === "prestamo";
  if (!debt && type !== "debito" && type !== "ahorro") return null;
  return <label>{debt ? "Tasa de interés anual, en % (opcional)" : "Rendimiento anual, en % (opcional)"}<input name="annualRate" inputMode="decimal" placeholder={debt ? "45.5" : "7"} defaultValue={value ?? ""} /><small>{debt ? "Viene en tu estado de cuenta o contrato, sin IVA. Escribe 0 si es sin intereses." : "Si tu dinero genera intereses y lo puedes usar cuando quieras, como una nómina en CETES."}</small></label>;
}
type PaySource = { id: string; name: string; credit: boolean };
/** De dónde sale el dinero para pagar una deuda. */
export function PayFromField({ sources, value }: { sources: PaySource[]; value?: string | null }) {
  if (!sources.length) return <p className="hint">Cuando agregues una cuenta de débito, aquí podrás elegir de dónde sale el dinero para pagarla.</p>;
  return <label>¿Con qué cuenta la pagas?<select name="payFromId" defaultValue={value ?? ""}><option value="">Sin elegir</option>{sources.map((a) => <option key={a.id} value={a.id}>{a.name}{a.credit ? " (tarjeta de crédito)" : ""}</option>)}</select><small>De ahí saldrá el dinero al anotar o programar un pago. No agregues la deuda también en esa cuenta.</small></label>;
}
/** Límite y fechas de una tarjeta. */
export function CardFields({ limit, cutDay, dueDay }: { limit?: number | null; cutDay?: number | null; dueDay?: number | null }) {
  return <><label>Límite de crédito (opcional)<input name="creditLimit" inputMode="decimal" placeholder="30000" defaultValue={limit ? centsToInput(limit) : ""} /></label>
    <div className="pair"><label>Día de corte<input name="cutDay" type="number" min={1} max={31} placeholder="12" defaultValue={cutDay ?? ""} /></label><label>Día límite de pago<input name="dueDay" type="number" min={1} max={31} placeholder="2" defaultValue={dueDay ?? ""} /></label></div>
    <small>Son días del mes y vienen en tu estado de cuenta. Con los dos calculamos cuánto pagar y para cuándo.</small></>;
}
/** Qué se puede comprar con los vales. */
export function VoucherFields({ categories, value }: { categories: { id: string; name: string }[]; value?: string[] }) {
  return <><fieldset className="chips"><legend>¿Qué puedes pagar con ellos?</legend>{categories.map((c) => <label key={c.id}><input type="checkbox" name="voucherCategoryId" value={c.id} defaultChecked={value ? value.includes(c.id) : c.name === "Supermercado"} /><span>{c.name}</span></label>)}</fieldset>
    <p className="hint">Solo aparecerán al anotar gastos de estas categorías. No cuentan como dinero disponible ni como patrimonio.</p></>;
}
export function AccountForm({ type: initial = "debito", sources = [], categories = [] }: { type?: string; sources?: PaySource[]; categories?: { id: string; name: string }[] }) {
  const [type, setType] = useState(initial);
  const debt = type === "tarjeta" || type === "prestamo";
  return (
    <ActionForm action={createAccountAction} submit="Agregar cuenta">
      <label>Tipo<select name="type" value={type} onChange={(e) => setType(e.target.value)}><option value="debito">Débito</option><option value="efectivo">Efectivo</option><option value="ahorro">Ahorro</option><option value="inversion">Inversión</option>{categories.length > 0 && <option value="vales">Vales de despensa</option>}<option value="tarjeta">Tarjeta de crédito</option><option value="prestamo">Préstamo</option></select></label>
      <label>Nombre<input name="name" required maxLength={60} autoFocus placeholder={type === "efectivo" ? "Cartera" : debt ? "Tarjeta" : type === "inversion" ? "Portafolio" : type === "vales" ? "Vales" : "Nómina"} /></label>
      <label>Institución (opcional)<input name="institution" maxLength={60} list="instituciones" /></label>
      <datalist id="instituciones">{["Inbursa", "Nu", "Mercado Pago", "GBM", "Cetesdirecto", "BBVA", "Banamex", "Santander", "Banorte", "Edenred", "Sí Vale", "Pluxee"].map((x) => <option key={x} value={x} />)}</datalist>
      <div className="pair"><label>{debt ? "Cuánto debes hoy" : type === "inversion" ? "Efectivo sin invertir" : "Saldo de hoy"}<input name="balance" inputMode="decimal" placeholder="0.00" /></label>
        {type === "vales" ? <input type="hidden" name="currency" value="MXN" /> : <label>Moneda<select name="currency"><option>MXN</option><option>USD</option><option>EUR</option></select></label>}</div>
      {type === "vales" && <VoucherFields categories={categories} />}
      <RateField key={debt ? "d" : "r"} type={type} />
      {type === "tarjeta" && <CardFields />}
      {debt && <PayFromField sources={sources} />}
      {type === "inversion" && <p className="hint">Después agregas tus posiciones (fondos, acciones, CETES) con su costo y valor. Si puedes usar el dinero cuando quieras, mejor elige Débito y pon su rendimiento.</p>}
    </ActionForm>
  );
}
