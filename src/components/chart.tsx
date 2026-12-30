"use client";

import { useEffect, useRef, useState } from "react";
import { formatCompact, formatMoney } from "@/domain/money";

export interface Series { key: string; label: string; dash?: string; values: number[] }

function niceTicks(max: number): number[] {
  const rough = max / 4, mag = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= rough)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Proyección mes a mes: líneas en el color del texto y, detrás, el rango entre escenarios. */
export function LineChart({ series, band, labels, title }: { series: Series[]; band?: { label: string; low: number[]; high: number[] }; labels: string[]; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.max(240, e!.contentRect.width)));
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const n = labels.length, H = 250, left = 58, right = 10, top = 12, bottom = 28;
  const ticks = niceTicks(Math.max(100, ...series.flatMap((s) => s.values), ...(band?.high ?? [])));
  const max = ticks.at(-1)!;
  // Se redondea: Math.pow puede variar en el último decimal entre Node y el navegador.
  const px = (v: number) => Math.round(v * 10) / 10;
  const x = (i: number) => px(left + (i / Math.max(1, n - 1)) * (width - left - right));
  const y = (v: number) => px(top + (1 - v / max) * (H - top - bottom));
  const path = (v: number[]) => v.map((c, i) => `${x(i)},${y(c)}`).join(" ");
  const back = (v: number[]) => v.map((c, i) => `${x(i)},${y(c)}`).reverse().join(" ");
  const xt = [...new Set((width > 420 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]).map((p) => Math.round(p * (n - 1))))];
  const move = (clientX: number) => { const r = box.current!.getBoundingClientRect(); setAt(Math.min(n - 1, Math.max(0, Math.round(((clientX - r.left - left) / (width - left - right)) * (n - 1))))); };
  return (
    <figure className="chart">
      <ul className="legend">
        {series.map((s) => <li key={s.key}><svg width="24" height="8" aria-hidden><line x1="0" x2="24" y1="4" y2="4" stroke="currentColor" strokeWidth={s.dash ? 2 : 3.5} strokeDasharray={s.dash} /></svg>{s.label}</li>)}
        {band && <li><svg width="24" height="12" aria-hidden><rect width="24" height="12" rx="3" fill="#8f74dd" fillOpacity=".5" /></svg>{band.label}</li>}
      </ul>
      <div ref={box} className="plot" tabIndex={0} role="img" aria-label={`${title}. Al final: ${series.map((s) => `${s.label}, ${formatMoney(s.values.at(-1)!)}`).join("; ")}. Usa las flechas para recorrerla.`}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onFocus={() => setAt((v) => v ?? n - 1)}
        onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((v) => Math.min(n - 1, Math.max(0, (v ?? 0) + d))); } }}>
        <svg width={width} height={H} aria-hidden>
          {ticks.map((t) => <g key={t}><line x1={left} x2={width - right} y1={y(t)} y2={y(t)} className="grid" /><text x={left - 8} y={y(t) + 4} textAnchor="end">{formatCompact(t)}</text></g>)}
          {xt.map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{labels[i]}</text>)}
          {band && <polygon points={`${path(band.high)} ${back(band.low)}`} fill="#8f74dd" fillOpacity=".45" />}
          {series.map((s) => <polyline key={s.key} fill="none" stroke="currentColor" strokeWidth={s.dash ? 2 : 3.5} strokeLinejoin="round" strokeDasharray={s.dash} points={path(s.values)} />)}
          {at !== null && <g><line x1={x(at)} x2={x(at)} y1={top} y2={H - bottom} className="cross" />{series.map((s) => <circle key={s.key} cx={x(at)} cy={y(s.values[at]!)} r="5" fill="currentColor" />)}</g>}
        </svg>
        {at !== null && <div className="tip" style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}><small>{labels[at]}</small>{series.map((s) => <div key={s.key}><b className="num">{formatMoney(s.values[at]!)}</b> {s.label.toLowerCase()}</div>)}</div>}
      </div>
    </figure>
  );
}
