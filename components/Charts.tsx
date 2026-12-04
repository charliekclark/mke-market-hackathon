"use client";
import { useMemo, useRef, useState } from "react";

const W = 560, H = 240, M = { t: 12, r: 16, b: 28, l: 56 };

function niceTicks(min: number, max: number, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const step0 = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= step0)!;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}

export type Series = { name: string; color: string; points: { x: string; y: number | null }[] };

/** Line chart with crosshair + tooltip. x is an ISO date or label shared across series. */
export function LineChart({ series, format, xFormat = (x) => x, zeroBased = false }: {
  series: Series[]; format: (v: number) => string; xFormat?: (x: string) => string; zeroBased?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const xs = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort(), [series]);
  const vals = series.flatMap((s) => s.points.map((p) => p.y)).filter((v): v is number => v !== null);
  if (!xs.length || !vals.length) return <div className="empty">No data loaded yet.</div>;
  const ticks = niceTicks(zeroBased ? 0 : Math.min(...vals), Math.max(...vals));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const sx = (i: number) => M.l + (i / Math.max(xs.length - 1, 1)) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - ((v - y0) / (y1 - y0)) * (H - M.t - M.b);
  const xi = new Map(xs.map((x, i) => [x, i]));
  const every = Math.ceil(xs.length / 6);

  const onMove = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - M.l) / (W - M.l - M.r)) * (xs.length - 1));
    setHover(Math.max(0, Math.min(xs.length - 1, i)));
  };

  return (
    <div className="chart">
      {series.length > 1 && (
        <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      )}
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img">
        <g className="grid">{ticks.map((t) => <line key={t} x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} />)}</g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={M.l - 8} y={sy(t) + 4} textAnchor="end">{format(t)}</text>)}
          {xs.map((x, i) => (i % every === 0 ? <text key={x} x={sx(i)} y={H - 8} textAnchor="middle">{xFormat(x)}</text> : null))}
        </g>
        {series.map((s) => {
          const d = s.points.filter((p) => p.y !== null).map((p, k) => `${k ? "L" : "M"}${sx(xi.get(p.x)!)},${sy(p.y!)}`).join("");
          return <path key={s.name} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />;
        })}
        {hover !== null && (
          <g>
            <line x1={sx(hover)} x2={sx(hover)} y1={M.t} y2={H - M.b} stroke="var(--line-strong)" />
            {series.map((s) => {
              const p = s.points.find((q) => q.x === xs[hover]);
              return p?.y != null ? <circle key={s.name} cx={sx(hover)} cy={sy(p.y)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} /> : null;
            })}
          </g>
        )}
        <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} fill="transparent" />
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${(sx(hover) / W) * 100}%`, top: `${(M.t / H) * 100}%` }}>
          <b>{xFormat(xs[hover])}</b>
          {series.map((s) => {
            const p = s.points.find((q) => q.x === xs[hover]);
            return <div key={s.name}>{series.length > 1 ? `${s.name}: ` : ""}{p?.y != null ? format(p.y) : "—"}</div>;
          })}
        </div>
      )}
    </div>
  );
}

/** Vertical bars; with several series they stack (2px surface gap between segments). */
export function BarChart({ labels, series, format }: { labels: string[]; series: Series[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!labels.length) return <div className="empty">No data loaded yet.</div>;
  const totals = labels.map((l) => series.reduce((a, s) => a + (s.points.find((p) => p.x === l)?.y ?? 0), 0));
  const ticks = niceTicks(0, Math.max(...totals, 1));
  const y1 = ticks[ticks.length - 1];
  const band = (W - M.l - M.r) / labels.length;
  const bw = Math.min(48, band * 0.62);
  const sy = (v: number) => H - M.b - (v / y1) * (H - M.t - M.b);
  const bx = (i: number) => M.l + i * band + (band - bw) / 2;

  return (
    <div className="chart">
      {series.length > 1 && (
        <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} onMouseLeave={() => setHover(null)} role="img">
        <g className="grid">{ticks.map((t) => <line key={t} x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} />)}</g>
        <g className="axis">
          {ticks.map((t) => <text key={t} x={M.l - 8} y={sy(t) + 4} textAnchor="end">{format(t)}</text>)}
          {labels.map((l, i) => <text key={l} x={bx(i) + bw / 2} y={H - 8} textAnchor="middle">{l}</text>)}
        </g>
        {labels.map((l, i) => {
          let acc = 0;
          const segs = series.map((s, k) => {
            const v = s.points.find((p) => p.x === l)?.y ?? 0;
            const yTop = sy(acc + v), yBot = sy(acc);
            acc += v;
            const isTop = k === series.length - 1 || series.slice(k + 1).every((q) => !(q.points.find((p) => p.x === l)?.y));
            const h = Math.max(0, yBot - yTop - (k > 0 ? 2 : 0));
            if (h <= 0) return null;
            const r = isTop ? Math.min(4, h) : 0;
            const x = bx(i), y = yTop, w = bw;
            const d = `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
            return <path key={s.name} d={d} fill={s.color} opacity={hover === null || hover === i ? 1 : 0.55} />;
          });
          return (
            <g key={l} onMouseEnter={() => setHover(i)}>
              {segs}
              <rect x={M.l + i * band} y={M.t} width={band} height={H - M.t - M.b} fill="transparent" />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${((bx(hover) + bw / 2) / W) * 100}%`, top: `${(sy(totals[hover]) / H) * 100}%` }}>
          <b>{labels[hover]}</b>
          {[...series].reverse().map((s) => <div key={s.name}>{series.length > 1 ? `${s.name}: ` : ""}{format(s.points.find((p) => p.x === labels[hover])?.y ?? 0)}</div>)}
          {series.length > 1 && <div>Total: {format(totals[hover])}</div>}
        </div>
      )}
    </div>
  );
}
