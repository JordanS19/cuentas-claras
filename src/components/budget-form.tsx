"use client";
import { setBudgetAction } from "@/app/actions";
import { centsToInput } from "@/domain/money";
import type { FormOptions } from "@/server/session";
import { AmountField } from "./quick-forms";
import { ActionForm } from "./ui";
export function BudgetForm({ options, taken = [], category, limit }: { options?: FormOptions; taken?: string[]; category?: string; limit?: number }) {
  const free = options?.categories.filter((c) => c.type === "gasto" && !taken.includes(c.id)) ?? [];
  if (!category && !free.length) return <p>Todas tus categorías ya tienen un límite.</p>;
  return (
    <ActionForm action={setBudgetAction} submit={limit ? "Guardar límite" : "Guardar presupuesto"}>
      {category ? <input type="hidden" name="categoryId" value={category} /> : <fieldset className="chips"><legend>Categoría</legend>{free.map((c) => <label key={c.id}><input type="radio" name="categoryId" value={c.id} required /><span>{c.name}</span></label>)}</fieldset>}
      <AmountField name="limit" label="¿Cuál es tu límite al mes?" value={limit ? centsToInput(limit) : undefined} />
      <p className="hint">{limit ? "Aplica desde este mes. Los anteriores conservan su límite." : "Se repite cada mes. Lo que no uses no se acumula."}</p>
    </ActionForm>
  );
}
