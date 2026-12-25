import {useEffect, useId, useRef, useState} from 'react';

export function LiquidHeart({on, pop}: {on: boolean; pop?: boolean}) {
  const clipId = useId().replace(/:/g, '');
  const d =
    'M16 28C7 21.5 2 15.5 2 10 2 6 5 3 8.8 3 11.8 3 14.5 4.6 16 7.3 17.5 4.6 20.2 3 23.2 3 27 3 30 6 30 10 30 15.5 25 21.5 16 28z';
  const w = 'q8 -4 16 0 t16 0 t16 0 t16 0 t16 0 t16 0 V40 H-32z';

  return (
    <svg
      className={`heart${on ? ' on' : ''}${pop ? ' pop' : ''}`}
      viewBox="0 0 32 31"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <path d={d} />
        </clipPath>
      </defs>
      <path className="hb" d={d} />
      <g clipPath={`url(#${clipId})`}>
        <g className="liq">
          <path className="w2" d={`M-32 6 ${w}`} />
          <path className="w1" d={`M-32 4 ${w}`} />
        </g>
      </g>
    </svg>
  );
}

export function ScoreRing({score}: {score: number}) {
  const [display, setDisplay] = useState(score);
  const gradId = useId().replace(/:/g, '');

  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 900);
      setDisplay(Math.round(score * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [score]);

  const circumference = 276.5;
  const offset = circumference * (1 - display / 100);

  return (
    <span className="ring">
      <svg viewBox="0 0 100 100" width="108" height="108" aria-label={`Score ${score} out of 100`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#b0f8a8" />
            <stop offset="1" stopColor="#61f251" />
          </linearGradient>
        </defs>
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke="currentColor"
          strokeOpacity=".14"
          strokeWidth="6"
        />
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <b>{display}</b>
    </span>
  );
}

export function SquashSwitch({
  checked,
  onToggle,
  labelledBy,
}: {
  checked: boolean;
  onToggle: () => void;
  labelledBy: string;
}) {
  const [press, setPress] = useState(false);

  return (
    <button
      type="button"
      className={`sw${press ? ' press' : ''}`}
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      onClick={onToggle}
      onPointerDown={() => setPress(true)}
      onPointerUp={() => setPress(false)}
      onPointerLeave={() => setPress(false)}
      onPointerCancel={() => setPress(false)}
    >
      <span className="k" />
    </button>
  );
}

export function HoldButton({
  className,
  label,
  onConfirm,
  onShortRelease,
  ms = 1100,
  disabled,
}: {
  className: string;
  label: string;
  onConfirm: () => void;
  onShortRelease: () => void;
  ms?: number;
  disabled?: boolean;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);
  const activeRef = useRef(false);
  const rafRef = useRef(0);
  const t0Ref = useRef(0);
  const [holding, setHolding] = useState(false);
  const [done, setDone] = useState(false);

  const C = 2 * Math.PI * 9;

  const stop = (completed: boolean) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    cancelAnimationFrame(rafRef.current);
    setHolding(false);
    if (ringRef.current) ringRef.current.style.strokeDashoffset = String(C);
    btnRef.current?.style.setProperty('--hp', '0');
    if (completed) {
      setDone(true);
      window.setTimeout(() => setDone(false), 900);
      onConfirm();
    } else {
      onShortRelease();
    }
  };

  const begin = () => {
    if (disabled || activeRef.current) return;
    activeRef.current = true;
    setHolding(true);
    t0Ref.current = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0Ref.current) / ms);
      if (ringRef.current) ringRef.current.style.strokeDashoffset = String(C * (1 - p));
      btnRef.current?.style.setProperty('--hp', String(p));
      if (p >= 1) {
        stop(true);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <button
      ref={btnRef}
      type="button"
      disabled={disabled}
      className={`${className} hold${holding ? ' holding' : ''}${done ? ' done' : ''}`}
      onPointerDown={(e) => {
        if (e.button > 0) return;
        begin();
      }}
      onPointerUp={() => stop(false)}
      onPointerLeave={() => stop(false)}
      onPointerCancel={() => stop(false)}
      onBlur={() => stop(false)}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          begin();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') stop(false);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="hr" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle className="hb" cx="12" cy="12" r="9" />
        <circle
          ref={ringRef}
          className="hp"
          cx="12"
          cy="12"
          r="9"
          strokeDasharray={C}
          strokeDashoffset={C}
        />
      </svg>
      <span>{label}</span>
    </button>
  );
}
