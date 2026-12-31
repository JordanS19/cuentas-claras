"use client";
import { setBudgetAction } from "@/app/actions";
import { formatMonth } from "@/domain/dates";
import { centsToInput } from "@/domain/money";
import type { FormOptions } from "@/server/session";
import { AmountField } from "./quick-forms";
import { ActionForm } from "./ui";
export function BudgetForm({ month, options, taken = [], category, limit, single = false }: { month: string; options?: FormOptions; taken?: string[]; category?: string; limit?: number; single?: boolean }) {
  const free = options?.categories.filter((c) => c.type === "gasto" && !taken.includes(c.id)) ?? [], name = formatMonth(month).toLowerCase();
  if (!category && !free.length) return <p>Todas tus categorías ya tienen un límite en {name}.</p>;
  return (
    <ActionForm action={setBudgetAction} submit={limit ? "Guardar límite" : "Guardar presupuesto"}>
      <input type="hidden" name="month" value={month} />
      {category ? <input type="hidden" name="categoryId" value={category} /> : <fieldset className="chips"><legend>Categoría</legend>{free.map((c) => <label key={c.id}><input type="radio" name="categoryId" value={c.id} required /><span>{c.name}</span></label>)}</fieldset>}
      <AmountField name="limit" label="¿Cuál es tu límite al mes?" value={limit ? centsToInput(limit) : undefined} />
      <fieldset className="chips"><legend>¿Para cuándo?</legend>{[["siempre", `Cada mes, desde ${name}`], ["mes", `Solo ${name}`]].map(([v, l]) => <label key={v}><input type="radio" name="scope" value={v} defaultChecked={(v === "mes") === single} /><span>{l}</span></label>)}</fieldset>
      <p className="hint">«Cada mes» se repite solo y reemplaza los límites de los meses siguientes. Los meses anteriores no cambian, y lo que no uses no se acumula.</p>
    </ActionForm>
  );
}
