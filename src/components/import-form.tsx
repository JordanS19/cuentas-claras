"use client";

import { useRef, useState, useTransition } from "react";
import { importAction, previewImportAction } from "@/app/actions";
import { formatDate } from "@/domain/dates";
import type { ImportSummary } from "@/server/services/import";
import { ActionForm } from "./ui";

const n = (x: number, one: string, many: string) => `${x.toLocaleString("en-US")} ${x === 1 ? one : many}`;
/** Primero muestra qué va a entrar; nada se guarda hasta confirmar. */
export function ImportForm({ accounts }: { accounts: { id: string; name: string }[] }) {
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const fields = useRef<HTMLDivElement>(null), turn = useRef(0);
  const review = () => {
    const form = fields.current?.closest("form"), mine = ++turn.current;
    setSummary(null); setError("");
    if (!form || !(form.elements.namedItem("file") as HTMLInputElement).files?.length) return;
    const data = new FormData(form);
    start(async () => {
      const r = await previewImportAction(data);
      if (mine !== turn.current) return;
      if (r.ok) setSummary(r.summary); else setError(r.error);
    });
  };
  const s = summary;
  return (
    <ActionForm action={importAction} submit={s?.add ? `Importar ${n(s.add, "movimiento", "movimientos")}` : "Importar"} busy="Importando…" blocked={!s?.add}>
      <div ref={fields} className="form" onChange={review}>
        <label>Archivo CSV<input type="file" name="file" accept=".csv,.txt,text/csv" required /><small>El que descargas de aquí, o el de tu banco si tiene columnas de fecha y monto (o cargo y abono).</small></label>
        {accounts.length > 0 && <label>Si un movimiento no dice su cuenta, ponlo en<select name="accountId" defaultValue=""><option value="">Ninguna</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}
      </div>
      <div className="stack" role="status" aria-live="polite">
        {pending && <p>Revisando el archivo…</p>}
        {error && <p className="form-error">{error}</p>}
        {s && <div className="note"><strong>{s.add ? `Entran ${n(s.add, "movimiento", "movimientos")}` : "No hay movimientos nuevos"}</strong>{s.from && s.to && (s.from === s.to ? `, del ${formatDate(s.from)}` : `, del ${formatDate(s.from)} al ${formatDate(s.to)}`)}
          <ul>
            {s.duplicates > 0 && <li>{n(s.duplicates, "ya estaba registrado y se omite", "ya estaban registrados y se omiten")}.</li>}
            {s.newCategories.length > 0 && <li>Categorías que se agregan: {s.newCategories.join(", ")}.</li>}
            {s.unknownAccounts.length > 0 && <li>Cuentas que no tienes: {s.unknownAccounts.join(", ")}. Si quieres conservarlas, agrégalas antes de importar.</li>}
            {s.withoutAccount > 0 && <li>{n(s.withoutAccount, "entra", "entran")} sin cuenta y no cambian ningún saldo.</li>}
            {s.errors.length > 0 && <li>{n(s.errors.length, "renglón no se puede leer y se omite", "renglones no se pueden leer y se omiten")}:<ul>{s.errors.slice(0, 5).map((e) => <li key={e.line}>Renglón {e.line}: {e.message}</li>)}{s.errors.length > 5 && <li>Y {s.errors.length - 5} más.</li>}</ul></li>}
          </ul></div>}
      </div>
    </ActionForm>
  );
}
