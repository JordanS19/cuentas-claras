"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useId, useRef, useState, useTransition } from "react";
import { restoreMovementAction } from "@/app/actions";
import type { Action, Result } from "@/app/result";

function announce(r: Result) {
  if (r.ok ? r.message : true) window.dispatchEvent(new CustomEvent<Result>("aviso", { detail: r }));
}

export function Toaster() {
  const [toast, setToast] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    const show = (e: Event) => setToast((e as CustomEvent<Result>).detail);
    window.addEventListener("aviso", show);
    return () => window.removeEventListener("aviso", show);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.ok && toast.undoId ? 10_000 : 5_000);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {toast && (
        <div className={toast.ok ? "toast" : "toast error"}>
          <span>{toast.ok ? toast.message : toast.error}</span>
          {toast.ok && toast.undoId && (
            <button type="button" disabled={pending} onClick={() => start(async () => { const f = new FormData(); f.set("id", toast.undoId!); setToast(await restoreMovementAction(f)); })}>Deshacer</button>
          )}
        </div>
      )}
    </div>
  );
}

/** Formulario que conserva lo escrito si hay error y cierra su diálogo si todo sale bien. */
export function ActionForm({ action, children, submit = "Guardar", className = "form", danger = false }: { action: Action; children?: ReactNode; submit?: string; className?: string; danger?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <form className={className} noValidate={false} onSubmit={(e) => {
      e.preventDefault();
      if (pending) return;
      const form = e.currentTarget;
      const data = new FormData(form);
      start(async () => {
        const r = await action(data);
        if (!r) return;
        if (r.ok) { setError(""); form.reset(); form.closest("dialog")?.close(); announce(r); } else setError(r.error);
      });
    }}>
      {children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className={danger ? "button danger" : "button"} disabled={pending}>{pending ? "Guardando…" : submit}</button>
    </form>
  );
}

export function ActionButton({ action, fields, children, confirm, className = "link", label }: { action: Action; fields: Record<string, string>; children: ReactNode; confirm?: string; className?: string; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={className} disabled={pending} aria-label={label} onClick={() => {
      if (confirm && !window.confirm(confirm)) return;
      const f = new FormData();
      for (const [k, v] of Object.entries(fields)) f.set(k, v);
      start(async () => { const r = await action(f); if (r) announce(r); });
    }}>{children}</button>
  );
}

export function Modal({ trigger, title, children, className = "button", label }: { trigger: ReactNode; title: string; children: ReactNode; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => setOpen(true)}>{trigger}</button>
      {open && (
        <dialog ref={ref} aria-labelledby={titleId} onClose={() => setOpen(false)}>
          <header><h2 id={titleId}>{title}</h2><button type="button" className="close" aria-label="Cerrar" onClick={() => ref.current?.close()}>×</button></header>
          {children}
        </dialog>
      )}
    </>
  );
}

const LINKS = [["/", "Inicio"], ["/movimientos", "Movimientos"], ["/cuentas", "Cuentas"], ["/presupuestos", "Presupuestos"], ["/metas", "Metas"], ["/inversiones", "Inversiones"], ["/calculadora", "Calculadora de neto"], ["/ajustes", "Ajustes"]] as const;
export function Nav() {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (menu.current) menu.current.open = false; }, [path]);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href)) ? ("page" as const) : undefined;
  const items = LINKS.map(([href, label]) => <Link key={href} href={href} aria-current={active(href)}>{label}</Link>);
  return (
    <>
      <nav className="nav-wide" aria-label="Principal">{items}</nav>
      <details className="nav-small" ref={menu}><summary>Menú</summary><nav aria-label="Principal">{items}</nav></details>
    </>
  );
}

export function TimeZoneField() {
  const [zone, setZone] = useState("");
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  return <input type="hidden" name="timeZone" value={zone} />;
}
