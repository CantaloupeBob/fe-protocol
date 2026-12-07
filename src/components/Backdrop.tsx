const W = 1600;
const H = 420;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Midpoint-displacement ridge: y values across the width, `base` is the mean height, `amp` the first displacement. */
function ridge(seed: number, base: number, amp: number, rough: number, peaks: [number, number, number][] = []): number[] {
  const n = 256;
  const r = rng(seed);
  const y = new Array<number>(n + 1).fill(base);
  y[0] = base + (r() - 0.5) * amp;
  y[n] = base + (r() - 0.5) * amp;
  let a = amp;
  for (let step = n; step > 1; step /= 2) {
    for (let i = step / 2; i < n; i += step) y[i] = (y[i - step / 2]! + y[i + step / 2]!) / 2 + (r() - 0.5) * a;
    a *= rough;
  }
  // Pull a few summits up so the range has a recognisable silhouette rather than noise.
  return y.map((v, i) => {
    const x = i / n;
    return peaks.reduce((acc, [at, h, w]) => acc - h * Math.max(0, 1 - Math.abs(x - at) / w) ** 1.7, v);
  });
}

const line = (ys: number[], dy = 0) => ys.map((v, i) => `${i ? "L" : "M"}${((i / (ys.length - 1)) * W).toFixed(1)},${(v + dy).toFixed(1)}`).join("");
const shape = (ys: number[]) => `${line(ys)}L${W},${H}L0,${H}Z`;

const LAYERS = [
  { ys: ridge(7, 250, 70, 0.62, [[0.16, 95, 0.14], [0.31, 60, 0.07], [0.63, 55, 0.1], [0.9, 70, 0.12]]), fill: "#1d222b", stroke: "rgb(93 107 130 / 0.4)", strata: 0 },
  { ys: ridge(21, 300, 60, 0.64, [[0.45, 190, 0.11], [0.52, 70, 0.05], [0.78, 85, 0.09]]), fill: "#1a1e26", stroke: "rgb(154 164 178 / 0.3)", strata: 16 },
  { ys: ridge(42, 345, 50, 0.6, [[0.1, 70, 0.1], [0.27, 40, 0.06], [0.69, 60, 0.08]]), fill: "#171a21", stroke: "rgb(197 217 106 / 0.34)", strata: 11 },
  { ys: ridge(77, 390, 30, 0.58), fill: "#14171d", stroke: "rgb(236 230 218 / 0.1)", strata: 0 },
] as const;

const summit = (() => {
  const ys = LAYERS[1].ys;
  let best = 0;
  ys.forEach((v, i) => {
    if (v < ys[best]!) best = i;
  });
  return { x: (best / (ys.length - 1)) * W, y: ys[best]! };
})();

/** Decorative, fixed background: a generated ridge horizon drawn as strata lines, plus page rails. */
export function Backdrop() {
  return (
    <div aria-hidden className="backdrop">
      <div className="backdrop-rails" />
      <svg className="backdrop-ridge" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice">
        <defs>
          <radialGradient id="bd-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#c5d96a" stopOpacity="0.09" />
            <stop offset="1" stopColor="#c5d96a" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="bd-edge" x1="0" x2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.25" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.75" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="bd-fade">
            <rect width={W} height={H} fill="url(#bd-edge)" />
          </mask>
          <pattern id="bd-dither" width="5" height="5" patternUnits="userSpaceOnUse">
            <circle cx="1.25" cy="1.25" r="0.6" fill="rgb(236 230 218 / 0.08)" />
          </pattern>
        </defs>

        <circle cx={summit.x} cy={summit.y + 30} r="260" fill="url(#bd-glow)" />

        {LAYERS.map((l, i) => (
          <g key={i}>
            <path d={shape(l.ys)} fill={l.fill} />
            {i < 2 && <path d={shape(l.ys)} fill="url(#bd-dither)" />}
            {Array.from({ length: l.strata }, (_, k) => (
              <path
                key={k}
                d={line(l.ys, (k + 1) * 7)}
                fill="none"
                stroke="rgb(236 230 218)"
                strokeOpacity={0.055 * (1 - k / l.strata)}
                strokeWidth="0.8"
              />
            ))}
            <path d={line(l.ys)} fill="none" stroke={l.stroke} strokeWidth="1" mask="url(#bd-fade)" />
          </g>
        ))}

        <g className="backdrop-mark" transform={`translate(${summit.x.toFixed(1)} ${summit.y.toFixed(1)})`}>
          <line x1="0" y1="-38" x2="0" y2="-8" />
          <line x1="-4" y1="-8" x2="4" y2="-8" />
          <text x="8" y="-30">
            N 46°34′ · E 7°58′
          </text>
        </g>
      </svg>
    </div>
  );
}
