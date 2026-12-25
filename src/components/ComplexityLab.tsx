import {useState} from 'react';
import type {ComplexityClass} from '../shared/kodex.ts';

interface ComplexityLabProps {
  detectedClass: ComplexityClass;
}

const CLASSES: Array<[ComplexityClass, (n: number) => number, string]> = [
  ['O(1)', () => 1, '#6b7f75'],
  ['O(log n)', (n) => Math.log2(n + 1), '#6d9bc3'],
  ['O(n)', (n) => n, '#61f251'],
  ['O(n log n)', (n) => n * Math.log2(n + 1), '#c9a45c'],
  ['O(n²)', (n) => n * n, '#ef6b6b'],
];

function fmt(x: number): string {
  if (x >= 1e15) return `${(x / 1e15).toFixed(1)}Q`;
  if (x >= 1e12) return `${(x / 1e12).toFixed(1)}T`;
  if (x >= 1e9) return `${(x / 1e9).toFixed(1)}B`;
  if (x >= 1e6) return `${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e3) return `${(x / 1e3).toFixed(1)}K`;
  return String(Math.round(x));
}

function dur(s: number): string {
  if (s < 1e-3) return 'under a millisecond';
  if (s < 1) return `${Math.round(s * 1000)} ms`;
  if (s < 60) return `${s.toFixed(1)} seconds`;
  if (s < 3600) return `${(s / 60).toFixed(1)} minutes`;
  if (s < 86400) return `${(s / 3600).toFixed(1)} hours`;
  if (s < 31557600) return `${(s / 86400).toFixed(1)} days`;
  return `${(s / 31557600).toLocaleString(undefined, {maximumFractionDigits: 1})} years`;
}

export default function ComplexityLab({detectedClass}: ComplexityLabProps) {
  const [exp, setExp] = useState(3);
  const [logScale, setLogScale] = useState(false);

  const N = Math.round(Math.pow(10, exp));
  const W = 560;
  const H = 280;
  const L = 46;
  const pw = W - L - 14;
  const ph = H - 40;
  const top = 12;

  const ymax = logScale ? N * N : 4 * N;
  const lx = Math.log10(N) || 1;
  const ly = Math.log10(ymax) || 1;

  const X = (n: number) =>
    logScale ? L + (Math.log10(n) / lx) * pw : L + ((n - 1) / (N - 1 || 1)) * pw;

  const Y = (v: number) => {
    const safeV = Math.max(v, 1);
    return logScale
      ? top + ph - (Math.log10(safeV) / ly) * ph
      : top + ph - (Math.min(safeV, ymax) / ymax) * ph;
  };

  let detectedOps = N;
  const curves = CLASSES.map(([label, fn, color]) => {
    const mine = label === detectedClass;
    const pts: string[] = [];
    for (let i = 0; i <= 90; i++) {
      const n = logScale ? Math.pow(N, i / 90) : 1 + ((N - 1) * i) / 90;
      const v = fn(n);
      if (!logScale && v > ymax) {
        pts.push(`${X(n).toFixed(1)},${top}`);
        break;
      }
      pts.push(`${X(n).toFixed(1)},${Y(v).toFixed(1)}`);
    }
    const ops = fn(N);
    if (mine) detectedOps = ops;
    return {label, color, mine, ops, points: pts.join(' ')};
  });

  const quadOps = N * N;

  return (
    <div id="lab" className="lab">
      <div className="sth" style={{marginBottom: 4}}>
        <b />
        Complexity
      </div>
      <p className="labs">Compare how operation counts grow with input size.</p>
      <div className="labc">
        <div className="labl">
          <label htmlFor="nsl">
            Input size n = <b id="nv" className="m">{N.toLocaleString()}</b>
          </label>
          <input
            type="range"
            id="nsl"
            min="1"
            max="9"
            step="0.05"
            value={exp}
            onChange={(e) => setExp(Number(e.target.value))}
          />
          <button
            type="button"
            className="lk"
            onClick={() => setLogScale((v) => !v)}
          >
            {logScale ? 'Switch to linear scale' : 'Switch to log scale'}
          </button>
        </div>

        <svg
          id="lsvg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Growth curves of common complexity classes"
        >
          {[0, 1, 2, 3, 4].map((g) => {
            const gy = top + (ph * g) / 4;
            const tick = logScale
              ? fmt(Math.pow(10, ly * (1 - g / 4)))
              : fmt(ymax * (1 - g / 4));
            return (
              <g key={g}>
                <line
                  x1={L}
                  x2={W - 14}
                  y1={gy}
                  y2={gy}
                  stroke="currentColor"
                  strokeOpacity=".1"
                />
                <text
                  x={L - 6}
                  y={gy + 3}
                  fill="currentColor"
                  fillOpacity=".55"
                  fontSize="10"
                  textAnchor="end"
                >
                  {tick}
                </text>
              </g>
            );
          })}
          <text
            x={W - 14}
            y={H - 8}
            fill="currentColor"
            fillOpacity=".55"
            fontSize="10"
            textAnchor="end"
          >
            input size n →
          </text>
          <text x={L} y={H - 8} fill="currentColor" fillOpacity=".55" fontSize="10">
            1
          </text>
          {curves.map((c) => (
            <polyline
              key={c.label}
              fill="none"
              stroke={c.color}
              strokeWidth={c.mine ? 3 : 1.75}
              strokeOpacity={c.mine ? 1 : 0.65}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={c.points}
            />
          ))}
        </svg>

        <div id="lrows">
          {curves.map((c) => (
            <div key={c.label} className={`lr${c.mine ? ' mine' : ''}`}>
              <i style={{background: c.color}} />
              <span className="m">
                {c.label}
                {c.mine && <span className="tagy">Your code</span>}
              </span>
              <b>{fmt(c.ops)}</b>
            </div>
          ))}
        </div>
      </div>

      <p className="ins">
        At n = {N.toLocaleString()}, your {detectedClass} code needs about {fmt(detectedOps)}{' '}
        operations, roughly {dur(detectedOps / 1e9)} at a billion operations per second. A
        nested-loop O(n²) approach would need about {fmt(quadOps)}, or {dur(quadOps / 1e9)}.
      </p>
    </div>
  );
}
