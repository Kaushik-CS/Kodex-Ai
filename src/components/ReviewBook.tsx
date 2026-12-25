import {useCallback, useEffect, useRef, useState} from 'react';
import type {ReviewSection} from '../shared/kodex.ts';
import SectionContent from './SectionContent.tsx';

interface ReviewBookProps {
  sections: ReviewSection[];
  shownCount: number;
  activeSectionIndex: number;
  streaming: boolean;
  view: 'book' | 'list';
  follow: boolean;
  spread: number;
  onSpreadChange: (sp: number) => void;
  onUserFlip: () => void;
  onJumpLine: (line: number) => void;
  onCopy: (text: string) => void;
  reducedMotion: boolean;
}

export default function ReviewBook({
  sections,
  shownCount,
  activeSectionIndex,
  streaming,
  view,
  follow,
  spread,
  onSpreadChange,
  onUserFlip,
  onJumpLine,
  onCopy,
  reducedMotion,
}: ReviewBookProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bookRef = useRef<HTMLDivElement | null>(null);
  const ribRef = useRef<HTMLDivElement | null>(null);

  const [flipState, setFlipState] = useState<{
    dir: 1 | -1;
    from: number;
    to: number;
    deg: number;
    animating: boolean;
    dragging: boolean;
  } | null>(null);

  const [underSide, setUnderSide] = useState<'l' | 'r' | null>(null);
  const busyRef = useRef(false);
  const spreadRef = useRef(spread);
  const totalRef = useRef(1);

  const totalSpreads = Math.max(1, Math.ceil(shownCount / 2));
  spreadRef.current = spread;
  totalRef.current = totalSpreads;

  // Auto-follow newly streamed pages when enabled
  useEffect(() => {
    if (!streaming || !follow || busyRef.current) return;
    const target = Math.max(0, Math.ceil(shownCount / 2) - 1);
    if (target > spreadRef.current) {
      onSpreadChange(target);
    }
  }, [shownCount, streaming, follow, onSpreadChange]);

  const swayRibbon = () => {
    const rib = ribRef.current;
    if (!rib || reducedMotion) return;
    rib.classList.remove('sw');
    void rib.offsetWidth;
    rib.classList.add('sw');
  };

  const turn = useCallback(
    (dir: 1 | -1) => {
      const target = spreadRef.current + dir;
      if (busyRef.current || target < 0 || target >= totalRef.current) return;
      onUserFlip();
      if (reducedMotion) {
        onSpreadChange(target);
        return;
      }
      busyRef.current = true;
      const from = spreadRef.current;
      setUnderSide(dir === 1 ? 'r' : 'l');
      setFlipState({
        dir,
        from,
        to: target,
        deg: dir === 1 ? 0 : -180,
        animating: false,
        dragging: false,
      });

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setFlipState((prev) =>
            prev ? {...prev, animating: true, deg: dir === 1 ? -180 : 0} : null,
          );
          swayRibbon();
        });
      });

      window.setTimeout(() => {
        onSpreadChange(target);
        setFlipState(null);
        setUnderSide(null);
        busyRef.current = false;
      }, 820);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onSpreadChange, onUserFlip, reducedMotion],
  );

  // Horizontal trackpad wheel & touch swipe gesture (respecting wide <pre> scrolling first)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || view !== 'book') return;

    let acc = 0;
    let dir: 0 | 1 | -1 = 0;
    let p = 0;
    let lock = false;
    let sx = 0;
    let sy = 0;
    let touching = false;
    let axis = '';
    let idle: number | undefined;
    let quiet: number | undefined;
    let dragFrom = 0;
    let dragTo = 0;

    const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

    const scrollsX = (t: EventTarget | null, dx: number) => {
      const node = t as HTMLElement | null;
      const pre = node?.closest?.('pre');
      if (!pre || pre.scrollWidth <= pre.clientWidth + 1) return false;
      return dx > 0
        ? pre.scrollLeft + pre.clientWidth < pre.scrollWidth - 1
        : pre.scrollLeft > 0;
    };

    const begin = (d: 1 | -1) => {
      const target = spreadRef.current + d;
      if (busyRef.current || target < 0 || target >= totalRef.current) return false;
      dragFrom = spreadRef.current;
      dragTo = target;
      onUserFlip();
      setFlipState({
        dir: d,
        from: dragFrom,
        to: dragTo,
        deg: d === 1 ? 0 : -180,
        animating: false,
        dragging: true,
      });
      return true;
    };

    const move = (progress: number) => {
      if (!dir) return;
      const deg = dir === 1 ? -180 * progress : -180 + 180 * progress;
      setFlipState((prev) => (prev ? {...prev, deg, animating: false, dragging: true} : null));
    };

    const finish = (complete: boolean) => {
      window.clearTimeout(idle);
      if (dir) {
        const finalDir = dir;
        const target = complete ? dragTo : dragFrom;
        busyRef.current = true;
        setFlipState((prev) =>
          prev
            ? {
                ...prev,
                animating: true,
                dragging: false,
                deg: complete ? (finalDir === 1 ? -180 : 0) : finalDir === 1 ? 0 : -180,
              }
            : null,
        );
        if (complete) swayRibbon();
        window.setTimeout(() => {
          onSpreadChange(target);
          setFlipState(null);
          busyRef.current = false;
        }, 420);
      }
      dir = 0;
      acc = 0;
      p = 0;
    };

    const drive = (dx: number, distance: number) => {
      if (!dir) {
        if (Math.abs(dx) < 10) return;
        const d: 1 | -1 = dx > 0 ? 1 : -1;
        if (!begin(d)) return;
        dir = d;
      }
      p = clamp((dx * dir) / distance);
      move(p);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      if (!dir && !lock && scrollsX(e.target, e.deltaX)) return;
      e.preventDefault();
      window.clearTimeout(quiet);
      quiet = window.setTimeout(() => {
        lock = false;
      }, 180);
      if (lock) return;
      acc += e.deltaX * (e.deltaMode === 1 ? 16 : 1);
      drive(acc, 320);
      window.clearTimeout(idle);
      if (!dir) {
        idle = window.setTimeout(() => {
          acc = 0;
        }, 200);
        return;
      }
      if (p >= 0.6) {
        finish(true);
        lock = true;
        return;
      }
      idle = window.setTimeout(() => finish(p > 0.22), 140);
    };

    const middle = (e: TouchEvent): [number, number] => {
      let x = 0;
      let y = 0;
      for (let i = 0; i < e.touches.length; i++) {
        x += e.touches[i].clientX;
        y += e.touches[i].clientY;
      }
      return [x / e.touches.length, y / e.touches.length];
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 2 || dir) return;
      [sx, sy] = middle(e);
      touching = true;
      axis = '';
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touching) return;
      const [x, y] = middle(e);
      const dx = sx - x;
      const dy = sy - y;
      if (!axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (axis === 'y') return;
      if (!dir && scrollsX(e.target, dx)) return;
      e.preventDefault();
      drive(dx, Math.max(220, el.clientWidth * 0.48));
    };

    const onTouchEnd = () => {
      if (!touching) return;
      touching = false;
      axis = '';
      if (dir) finish(p > 0.25);
    };

    el.addEventListener('wheel', onWheel, {passive: false});
    el.addEventListener('touchstart', onTouchStart, {passive: true});
    el.addEventListener('touchmove', onTouchMove, {passive: false});
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);

    return () => {
      window.clearTimeout(idle);
      window.clearTimeout(quiet);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, onSpreadChange, onUserFlip]);

  const renderPage = (index: number, isRight: boolean) => {
    const s = sections[index];
    const visible = s && index < shownCount;
    return (
      <div className="pg">
        {visible && (
          <>
            <h2>{s.title}</h2>
            <SectionContent
              body={s.body}
              isStreaming={streaming && index === activeSectionIndex}
              onJumpLine={onJumpLine}
              onCopy={onCopy}
            />
          </>
        )}
        <span className="n m" style={isRight ? {right: 14} : {left: 14}}>
          {index + 1}
        </span>
      </div>
    );
  };

  if (view === 'list') {
    return (
      <div className="list" id="list">
        {sections.slice(0, Math.max(1, shownCount)).map((s, idx) => (
          <div key={s.title} className="pg" id={`list-sec-${idx}`}>
            <h2>{s.title}</h2>
            <SectionContent
              body={s.body}
              isStreaming={streaming && idx === activeSectionIndex}
              onJumpLine={onJumpLine}
              onCopy={onCopy}
            />
          </div>
        ))}
      </div>
    );
  }

  const pr = spread / Math.max(1, totalSpreads - 1);
  const leftIdx =
    flipState && flipState.dir === -1 ? 2 * flipState.to : 2 * spread;
  const rightIdx =
    flipState && flipState.dir === 1 ? 2 * flipState.to + 1 : 2 * spread + 1;

  const leafFrontIdx =
    flipState && flipState.dir === 1
      ? 2 * flipState.from + 1
      : flipState
        ? 2 * flipState.to + 1
        : 0;
  const leafBackIdx =
    flipState && flipState.dir === 1
      ? 2 * flipState.to
      : flipState
        ? 2 * flipState.from
        : 0;

  return (
    <div className="stage" id="stage" ref={stageRef}>
      <div className="glowb" />
      <div
        className={`book${flipState?.dragging ? ' drag' : ''}`}
        id="book"
        ref={bookRef}
        tabIndex={0}
        aria-label="Review book. Use the left and right arrow keys to turn pages."
        style={
          {
            '--lw': `${(3 + 11 * pr).toFixed(1)}px`,
            '--rw': `${(3 + 11 * (1 - pr)).toFixed(1)}px`,
          } as React.CSSProperties
        }
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            turn(1);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            turn(-1);
          }
        }}
        onPointerMove={(e) => {
          const el = bookRef.current;
          if (!el) return;
          const r = el.getBoundingClientRect();
          el.style.setProperty('--mx', `${e.clientX - r.left}px`);
          el.style.setProperty('--my', `${e.clientY - r.top}px`);
        }}
      >
        <div className={`half l${underSide === 'l' ? ' under' : ''}`} id="L">
          {renderPage(leftIdx, false)}
        </div>
        <div className={`half r${underSide === 'r' ? ' under' : ''}`} id="R">
          {renderPage(rightIdx, true)}
        </div>
        <div className="spine" />
        <div className="rib" id="rib" ref={ribRef} />
        <button
          type="button"
          className="peel r"
          id="peelR"
          aria-label="Next pages"
          tabIndex={-1}
          hidden={spread >= totalSpreads - 1}
          onClick={() => turn(1)}
        />
        <button
          type="button"
          className="peel l"
          id="peelL"
          aria-label="Previous pages"
          tabIndex={-1}
          hidden={spread === 0}
          onClick={() => turn(-1)}
        />
        <div
          className="leaf"
          id="leaf"
          style={
            flipState
              ? {
                  display: 'block',
                  transform: `rotateY(${flipState.deg}deg)`,
                  transition: flipState.animating
                    ? flipState.dragging
                      ? 'none'
                      : 'transform .8s cubic-bezier(.45,.05,.25,1)'
                    : 'none',
                }
              : {display: 'none'}
          }
        >
          <div className="f" id="lf">
            {flipState && renderPage(leafFrontIdx, true)}
          </div>
          <div className="f b" id="lb">
            {flipState && renderPage(leafBackIdx, false)}
          </div>
        </div>
      </div>

      <div className="pager">
        <button
          type="button"
          id="prev"
          disabled={spread === 0 || Boolean(flipState)}
          onClick={() => turn(-1)}
        >
          Prev
        </button>
        <div className="dots" id="dots">
          {Array.from({length: totalSpreads}).map((_, i) => (
            <button
              key={i}
              type="button"
              className={i === spread ? 'on' : ''}
              aria-label={`Go to spread ${i + 1}`}
              onClick={() => {
                if (i === spread || busyRef.current) return;
                onUserFlip();
                onSpreadChange(i);
              }}
            />
          ))}
        </div>
        <button
          type="button"
          id="next"
          disabled={spread >= totalSpreads - 1 || Boolean(flipState)}
          onClick={() => turn(1)}
        >
          Next
        </button>
      </div>
      <p className="swipehint" id="swh">
        Pages {2 * spread + 1}–{Math.min(2 * spread + 2, shownCount)} of {shownCount}. Swipe with
        two fingers, or use the arrow keys.
      </p>
    </div>
  );
}
