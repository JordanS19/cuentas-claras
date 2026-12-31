import Link from "next/link";
import { archiveAccountAction, setRateAction } from "@/app/actions";
import { AccountForm } from "@/components/account-form";
import { AsOf, Title } from "@/components/bits";
import { CreditMeter, cardDue } from "@/components/card-line";
import { debtChoices, payingChoices, paymentSources } from "@/components/choices";
import { MovementForm } from "@/components/movement-form";
import { CaptureForm, TransferForm } from "@/components/quick-forms";
import { ActionButton, ActionForm, Modal } from "@/components/ui";
import { formatMoney, formatPercent } from "@/domain/money";
import { groupedTreemap } from "@/domain/treemap";
import { ACCOUNT_TYPES, type Account, isDebt, listAccounts, listRates, monthlyInterestMxn, netWorth } from "@/server/services/accounts";
import { listInvestments } from "@/server/services/investments";
import { UnassignedNote } from "@/components/unassigned";
import { listUnassigned } from "@/server/services/unassigned";
import { getCards, getFormOptions, getGoals, requireCtx } from "@/server/session";
export const metadata = { title: "Cuentas" };

interface Tile { name: string; detail: string; cents: number; href: string; bg: string; dark: boolean }
const TONES = { invertido: [["#5b3fb0", true], ["#6f53c4", true], ["#c9b6ff", false], ["#7f64d1", true]], metas: [["#3a2c5e", true], ["#4b3b75", true], ["#574586", true]], disponible: [["#ffb38a", false], ["#ffd3bb", false], ["#ffc3a3", false]] } as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const list = (await searchParams).vista === "lista", ctx = await requireCtx(), all = await listAccounts(ctx, true), active = all.filter((a) => !a.archived);
  const [worth, rates, goals, investments, options] = await Promise.all([netWorth(ctx, active), listRates(ctx), getGoals(), listInvestments(ctx, active), getFormOptions()]);
  const have = worth.liquid + worth.goals + worth.investments, own = active.filter((a) => ["debito", "efectivo", "ahorro"].includes(a.type)), debts = active.filter((a) => isDebt(a.type)), old = all.filter((a) => a.archived);
  const foreign = [...new Set(active.map((a) => a.currency))].filter((c) => c !== "MXN");
  const tone = (g: keyof typeof TONES, tiles: Omit<Tile, "bg" | "dark">[]) => tiles.sort((a, b) => b.cents - a.cents).map((t, i) => { const [bg, dark] = TONES[g][i % TONES[g].length]!; return { item: { ...t, bg, dark } satisfies Tile, value: t.cents }; });
  const groups = [
    tone("invertido", investments.flatMap((a) => { const k = a.value && a.valueMxn ? a.valueMxn / a.value : 0, href = `/inversiones/${a.id}`; return [...a.openPositions.map((p) => ({ name: p.instrument, detail: a.name, cents: Math.round(p.value * k), href })), { name: a.openPositions.length ? "Sin invertir" : a.name, detail: a.openPositions.length ? a.name : "Inversión", cents: Math.round(a.cash * k), href }]; })),
    tone("metas", goals.filter((g) => !g.linkedAccountId).map((g) => ({ name: g.name, detail: `Llevas ${formatPercent(g.percent, 0)}`, cents: g.initialInAccount ? g.balance - g.initial : g.balance, href: `/metas/${g.id}` }))),
    tone("disponible", own.map((a) => ({ name: a.name, detail: `${a.institution || ACCOUNT_TYPES[a.type]}${a.annualRate ? `, ${formatPercent(a.annualRate, 2)} anual` : ""}`, cents: a.valueMxn ?? 0, href: `/cuentas/${a.id}` }))),
  ];
  const map = (ratio: number, cls: string) => <div className={`map ${cls}`}>{groupedTreemap(groups, ratio).map(({ item: t, ...b }) => <div key={t.href + t.name} className="block" style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }}><Link href={t.href} title={`${t.name}: ${formatMoney(t.cents)}`} aria-label={`${t.name}, ${t.detail}, ${formatMoney(t.cents)}`} style={{ "--bg": t.bg, "--ink": t.dark ? "#ffffff" : "#241a3d" } as React.CSSProperties}><span><span className="n">{t.name}</span><span className="s">{t.detail}</span></span><span className="v num">{formatMoney(t.cents)}</span></Link></div>)}</div>;
  const pay = debts.length > 0 && <Modal trigger="Anotar pago" title="Anotar pago" className="button quiet"><TransferForm targets={debtChoices(debts)} sources={paymentSources(active)} today={ctx.today} ask="¿Cuánto pagaste?" legend="¿Qué pagaste?" submit="Guardar pago" note="Pagar una deuda no es un gasto nuevo: ya lo contaste al comprar." /></Modal>;
  const interest = monthlyInterestMxn(debts), earned = monthlyInterestMxn(own);
  const loose = await listUnassigned(ctx), vouchers = active.filter((a) => a.type === "vales");
  const cards = await getCards(), due = (id: string) => { const c = cards.find((x) => x.id === id); return c && cardDue(c); };
  const cost = interest > 0 && `Unos ${formatMoney(interest)} de interés al mes si no las liquidas`;
  const sum = (l: Account[]) => l.reduce((s, a) => s + (a.valueMxn ?? 0), 0);
  const row = (a: Account) => (
    <li key={a.id}>
      <div className="grow"><Link href={a.type === "inversion" ? `/inversiones/${a.id}` : `/cuentas/${a.id}`}><strong>{a.name}</strong></Link><small>{ACCOUNT_TYPES[a.type]}{a.institution ? `, ${a.institution}` : ""}{a.annualRate !== null ? `, ${a.annualRate ? `${formatPercent(a.annualRate, 2)} anual` : "sin intereses"}` : ""}{a.payFrom ? `, se paga con ${a.payFrom}` : ""}</small>{due(a.id) && <small>{due(a.id)}</small>}</div>
      <div className="end"><strong className="num">{formatMoney(isDebt(a.type) ? -a.value : a.value, a.currency)}</strong>{a.currency !== "MXN" && a.valueMxn !== null && <small className="num">{formatMoney(a.valueMxn)} en pesos</small>}<AsOf date={a.asOf} stale={a.stale} /></div>
      {a.type === "inversion" ? <Link className="button quiet" href={`/inversiones/${a.id}`}>Ver</Link> : <Modal trigger="Actualizar" title={`Saldo de ${a.name}`} className="button quiet" label={`Actualizar saldo de ${a.name}`}><CaptureForm kind="saldo" options={[{ id: a.id, name: a.name, cents: isDebt(a.type) ? -a.cash : a.cash, currency: a.currency, debt: isDebt(a.type) }]} /></Modal>}
    </li>
  );
  const group = (title: string, items: Account[], total: number, extra?: React.ReactNode) => items.length > 0 && <section className="tile" style={{ flex: "1 1 24rem" }}><div className="split"><h2>{title}</h2><strong className="num" style={{ fontSize: "1.0625rem" }}>{formatMoney(total)}</strong></div><ul className="rows">{items.map(row)}</ul>{extra}</section>;
  return (
    <>
      <Title title="Cuentas" actions={<>{active.length > 1 && <Modal trigger="Mover dinero" title="Mover dinero" className="button quiet"><MovementForm options={options} type="traspaso" /></Modal>}<Modal trigger="Agregar cuenta" title="Agregar cuenta"><AccountForm sources={payingChoices(active)} categories={options.categories.filter((c) => c.type === "gasto")} /></Modal></>}>Tienes {formatMoney(have)}{worth.debts < 0 ? ` y debes ${formatMoney(-worth.debts)}` : ""}.</Title>
      <UnassignedNote items={loose} accounts={own.filter((a) => a.currency === "MXN").map(({ id, name, type }) => ({ id, name, type }))} />
      {worth.missingRates.length > 0 && <p className="note warn">Falta el tipo de cambio de {worth.missingRates.join(" y ")}: esas cuentas no se suman. <Link href="/cuentas?vista=lista#cambio">Capturarlo</Link></p>}
      {active.length === 0 ? <p className="empty">Agrega el dinero que tienes hoy: débito, efectivo, inversiones y también lo que debes.</p> : <>
        <nav className="inline" aria-label="Vista"><Link className="chip" href="/cuentas" aria-current={list ? undefined : "true"}>Mapa</Link><Link className="chip" href="/cuentas?vista=lista" aria-current={list ? "true" : undefined}>Lista</Link></nav>
        {!list ? <>
          <p>Cada bloque mide lo que pesa. Toca uno para ver su detalle.</p>
          {map(2.1, "wide-map")}{map(0.5, "tall")}
          <div className="key">{([["Invertido", worth.investments, "#6f53c4"], ["En metas", worth.goals, "#574586"], ["Disponible", worth.liquid, "#ffb38a"]] as const).filter((x) => x[1] > 0).map(([n, v, c]) => <span key={n}><i style={{ background: c }} />{n}, {formatPercent((v / have) * 100, 0)}</span>)}</div>
          {vouchers.length > 0 && <><h2>Vales de despensa</h2><div className="mosaic">{vouchers.map((a) => <section key={a.id} className="tile"><div className="split"><h3><Link href={`/cuentas/${a.id}`}>{a.name}</Link></h3><strong className="num">{formatMoney(a.cash)}</strong></div><p className="muted">Para {a.voucherCategories.map((id) => options.categories.find((c) => c.id === id)?.name).filter(Boolean).join(", ")}. No se suma a tu dinero.</p></section>)}</div></>}
          {cards.length > 0 && <><h2>Tarjetas de crédito</h2><div className="mosaic">{cards.map((c) => <section key={c.id} className="tile"><div className="split"><h3><Link href={`/cuentas/${c.id}`}>{c.name}</Link></h3><strong className="num">Debes {formatMoney(c.owed, c.currency)}</strong></div><CreditMeter card={c} /><p>{cardDue(c) ?? <Link href={`/cuentas/${c.id}`}>Agrega su límite y sus fechas</Link>}</p></section>)}</div></>}
          {debts.length > 0 && <section className="tile"><div className="head"><span><strong>Debes {formatMoney(-worth.debts)}</strong><br /><span className="muted">{debts.map((d) => d.name).join(", ")}{cost && <><br />{cost}</>}</span></span>{pay}</div><p>Simula cuándo terminas de pagar: {debts.map((x, i) => <span key={x.id}>{i > 0 && ", "}<Link href={`/cuentas/${x.id}#simular`}>{x.name}</Link></span>)}.</p></section>}
        </> : <div className="mosaic" style={{ alignItems: "flex-start" }}>{group("Disponible", own, worth.liquid, earned > 0 && <p className="muted">Genera unos {formatMoney(earned)} al mes, antes de impuestos.</p>)}{group("Inversiones", active.filter((a) => a.type === "inversion"), worth.investments)}{group("Vales, aparte de tu dinero", vouchers, sum(vouchers))}{group("Tarjetas de crédito", debts.filter((a) => a.type === "tarjeta"), -sum(debts.filter((a) => a.type === "tarjeta")))}{group("Préstamos", debts.filter((a) => a.type === "prestamo"), -sum(debts.filter((a) => a.type === "prestamo")))}{debts.length > 0 && <section className="tile" style={{ flex: "1 1 24rem" }}><div className="split"><h2>Debes en total</h2><strong className="num" style={{ fontSize: "1.0625rem" }}>{formatMoney(-worth.debts)}</strong></div>{cost && <p className="muted">{cost}, sin IVA.</p>}{pay && <div>{pay}</div>}</section>}
          {foreign.length > 0 && <section id="cambio" className="tile" style={{ flex: "1 1 24rem" }}><h2>Tipo de cambio</h2><ul className="rows">{foreign.map((c) => { const r = rates.find((x) => x.currency === c); return <li key={c}><div className="grow"><strong>1 {c}</strong>{r ? <AsOf date={r.as_of} stale={r.stale} /> : <small>Sin capturar</small>}</div>{r && <strong className="num">${r.rate}</strong>}<Modal trigger={r ? "Actualizar" : "Capturar"} title={`Tipo de cambio de ${c}`} className="button quiet"><ActionForm action={setRateAction} submit="Guardar tipo de cambio"><input type="hidden" name="currency" value={c} /><label className="amount">Pesos por 1 {c}<input name="rate" inputMode="decimal" required autoFocus defaultValue={r?.rate} /></label></ActionForm></Modal></li>; })}</ul></section>}</div>}
      </>}
      {old.length > 0 && <details><summary>Cuentas archivadas</summary><ul className="rows">{old.map((a) => <li key={a.id}><strong className="grow">{a.name}</strong><ActionButton action={archiveAccountAction} fields={{ id: a.id, archived: "false" }}>Reactivar</ActionButton></li>)}</ul></details>}
    </>
  );
}
