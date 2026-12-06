import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui";
import { borrowRateAt, type RateModel } from "@/domain/market";
import { useMarket, useRateModel } from "@/queries";

const H = 220;
const PAD = { t: 12, r: 12, b: 26, l: 40 };
const STEPS = 100;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const apy = (r: number) => Math.expm1(r);
const fmtRate = (x: number) => `${(x * 100).toFixed(2)}%`;
const pct = (x: number) => `${(x * 100).toFixed(x >= 0.1 ? 0 : 1)}%`;

function Chart({ model, utilization }: { model: RateModel; utilization: number }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState<number | null>(null);

  const pts = Array.from({ length: STEPS + 1 }, (_, i) => {
    const u = i / STEPS;
    const b = borrowRateAt(model, u);
    return { u, borrow: apy(b) };
  });
  const maxY = Math.max(...pts.map((p) => p.borrow)) * 1.05;
  const iw = Math.max(w - PAD.l - PAD.r, 1);
  const ih = H - PAD.t - PAD.b;
  const x = (u: number) => PAD.l + u * iw;
  const y = (v: number) => PAD.t + ih - (v / maxY) * ih;
  const path = () => pts.map((p, i) => `${i ? "L" : "M"}${x(p.u).toFixed(1)},${y(p.borrow).toFixed(1)}`).join("");
  const kink = model.optimal.toNumber();
  const at = (u: number) => {
    const b = borrowRateAt(model, u);
    return { u, borrow: apy(b) };
  };
  const cur = at(utilization);
  const sel = hover === null ? cur : at(hover);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.min(Math.max((e.clientX - r.left - PAD.l) / iw, 0), 1));
  };

  return (
    <div ref={ref} className="w-full min-w-0">
      <div className="mb-3 grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="stat-label">Utilization</p>
          <p className="tabular-nums">{pct(sel.u)}</p>
        </div>
        <div>
          <p className="stat-label">Borrow APY</p>
          <p className="tabular-nums">{fmtRate(sel.borrow)}</p>
        </div>
      </div>
      {w > 0 && (
        <svg
          width={w}
          height={H}
          role="img"
          aria-label="Interest rate model: borrow APY against utilization"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          className="block touch-pan-y select-none"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={PAD.l + iw} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-line" strokeWidth={1} />
              <text x={PAD.l - 8} y={y(t) + 3} textAnchor="end" fontSize={10} fill="currentColor" className="text-fog">
                {pct(t)}
              </text>
            </g>
          ))}
          {[0, 0.5, 1].map((u) => (
            <text key={u} x={x(u)} y={H - 8} textAnchor={u === 0 ? "start" : u === 1 ? "end" : "middle"} fontSize={10} fill="currentColor" className="text-fog">
              {pct(u)}
            </text>
          ))}
          <rect x={x(kink)} y={PAD.t} width={x(1) - x(kink)} height={ih} fill="currentColor" className="text-ivory" opacity={0.035} />
          <line x1={x(kink)} x2={x(kink)} y1={PAD.t} y2={PAD.t + ih} stroke="currentColor" className="text-fog" strokeDasharray="3 3" />
          <text x={x(kink) - 6} y={PAD.t + 10} textAnchor="end" fontSize={10} fill="currentColor" className="text-fog">
            Optimal {pct(kink)}
          </text>
          <path d={path()} fill="none" stroke="currentColor" className="text-lime" strokeWidth={1.5} />
          <line x1={x(cur.u)} x2={x(cur.u)} y1={y(0)} y2={y(cur.borrow)} stroke="currentColor" className="text-fog" strokeWidth={1} />
          <circle cx={x(cur.u)} cy={y(cur.borrow)} r={4} fill="currentColor" className="text-lime" />
          {hover !== null && (
            <>
              <line x1={x(sel.u)} x2={x(sel.u)} y1={PAD.t} y2={PAD.t + ih} stroke="currentColor" className="text-slate-soft" />
              <circle cx={x(sel.u)} cy={y(sel.borrow)} r={3} fill="currentColor" className="text-lime" />
            </>
          )}
        </svg>
      )}
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-fog">
        <span>● Current utilization {pct(cur.u)}</span>
      </div>
    </div>
  );
}

export function RateModelCard() {
  const { data: model } = useRateModel();
  const { data: market } = useMarket();
  if (!model || !market) return null;
  return (
    <Card title="Interest rate model">
      <Chart model={model} utilization={market.utilization.toNumber()} />
      <p className="mt-4 text-xs text-slate-soft">
        Borrow rates rise gently until the {pct(model.optimal.toNumber())} optimal utilization, then sharply to pull liquidity back into the pool.
      </p>
    </Card>
  );
}
