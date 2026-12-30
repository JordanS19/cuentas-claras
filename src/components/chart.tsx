"use client";

import { useEffect, useRef, useState } from "react";
import { formatCompact, formatMoney } from "@/domain/money";

export interface Series { key: string; label: string; color: string; dash?: string; values: number[] }

function niceTicks(max: number): number[] {
  const rough = max / 4, mag = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= rough)!;
  const n = Math.ceil(max / step);
  return Array.from({ length: n + 1 }, (_, i) => i * step);
}

/** Líneas de proyección mes a mes. La tabla que la acompaña tiene los mismos datos. */
export function LineChart({ series, labels, title }: { series: Series[]; labels: string[]; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.max(280, e!.contentRect.width)));
    if (box.current) o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const n = labels.length, H = 280, left = 58, right = width > 520 ? 104 : 12, top = 12, bottom = 28;
  const ticks = niceTicks(Math.max(100, ...series.flatMap((s) => s.values)));
  const max = ticks.at(-1)!;
  // Se redondea: Math.pow puede variar en el último decimal entre Node y el navegador.
  const px = (v: number) => Math.round(v * 10) / 10;
  const x = (i: number) => px(left + (i / Math.max(1, n - 1)) * (width - left - right));
  const y = (v: number) => px(top + (1 - v / max) * (H - top - bottom));
  const xt = [...new Set([0, 0.25, 0.5, 0.75, 1].map((p) => Math.round(p * (n - 1))))].filter((_, i, a) => width > 520 || i % 2 === 0 || a.length < 4);
  // Etiquetas al final de cada línea, separadas al menos 15 px.
  const ends = series.map((s) => ({ s, y: y(s.values.at(-1)!) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1]!.y + 15); });
  const move = (clientX: number) => { const r = box.current!.getBoundingClientRect(); setAt(Math.min(n - 1, Math.max(0, Math.round(((clientX - r.left - left) / (width - left - right)) * (n - 1))))); };
  return (
    <figure className="chart">
      <ul className="legend">{series.map((s) => <li key={s.key}><svg width="22" height="8" aria-hidden><line x1="0" x2="22" y1="4" y2="4" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash} /></svg>{s.label}</li>)}</ul>
      <div ref={box} className="plot" tabIndex={0} role="img" aria-label={`${title}. Al final: ${series.map((s) => `${s.label}, ${formatMoney(s.values.at(-1)!)}`).join("; ")}.`}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onFocus={() => setAt((v) => v ?? n - 1)}
        onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); setAt((v) => Math.min(n - 1, Math.max(0, (v ?? 0) + d))); } }}>
        <svg width={width} height={H} aria-hidden>
          {ticks.map((t) => <g key={t}><line x1={left} x2={width - right} y1={y(t)} y2={y(t)} className="grid" /><text x={left - 8} y={y(t) + 4} textAnchor="end">{formatCompact(t)}</text></g>)}
          {xt.map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{labels[i]}</text>)}
          {series.map((s) => <polyline key={s.key} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeDasharray={s.dash} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />)}
          {width > 520 && ends.map((e) => <text key={e.s.key} x={width - right + 8} y={e.y + 4}>{e.s.label}</text>)}
          {at !== null && <g><line x1={x(at)} x2={x(at)} y1={top} y2={H - bottom} className="cross" />{series.map((s) => <circle key={s.key} cx={x(at)} cy={y(s.values[at]!)} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />)}</g>}
        </svg>
        {at !== null && (
          <div className="tip" style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}>
            <small>{labels[at]}</small>
            {series.map((s) => <div key={s.key}><i style={{ background: s.color }} /><b className="num">{formatMoney(s.values[at]!)}</b> {s.label}</div>)}
          </div>
        )}
      </div>
    </figure>
  );
}
