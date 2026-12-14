import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../data/boardData.ts';
import { prefersReducedMotion } from './motion.ts';

const COUNT_MS = 600;

export function AnimatedCash({ value, className = '' }: { value: number; className?: string }) {
  const prev = useRef(value);
  const shown = useRef(value);
  const raf = useRef<number | null>(null);
  const [displayed, setDisplayed] = useState(value);
  const [delta, setDelta] = useState(0);

  useEffect(() => {
    const diff = value - prev.current;
    prev.current = value;
    const reduced = prefersReducedMotion();
    let deltaTimer: number | undefined;
    if (diff !== 0 && !reduced) {
      setDelta(diff);
      deltaTimer = window.setTimeout(() => setDelta(0), 1500);
    }

    if (raf.current !== null) {
      window.cancelAnimationFrame(raf.current);
      raf.current = null;
    }

    const from = shown.current;
    if (reduced || from === value) {
      if (reduced) setDelta(0);
      shown.current = value;
      setDisplayed(value);
      return () => {
        if (deltaTimer !== undefined) window.clearTimeout(deltaTimer);
      };
    }

    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (value - from) * eased);
      shown.current = next;
      setDisplayed(next);
      if (t < 1) {
        raf.current = window.requestAnimationFrame(tick);
        return;
      }
      shown.current = value;
      setDisplayed(value);
      raf.current = null;
    };
    raf.current = window.requestAnimationFrame(tick);

    return () => {
      if (raf.current !== null) {
        window.cancelAnimationFrame(raf.current);
        raf.current = null;
      }
      if (deltaTimer !== undefined) window.clearTimeout(deltaTimer);
    };
  }, [value]);

  return (
    <span className="relative inline-block">
      <span key={value} className={`animate-cash-flash inline-block tabular-nums ${className}`}>
        {formatMoney(displayed)}
      </span>
      {delta !== 0 && (
        <span
          key={`${value}-${delta}`}
          className={`animate-pop pointer-events-none absolute -right-1 -top-4 whitespace-nowrap text-[10px] font-extrabold ${
            delta > 0 ? 'text-emerald-300' : 'text-red-300'
          }`}
        >
          {delta > 0 ? '+' : '−'}
          {formatMoney(Math.abs(delta))}
        </span>
      )}
    </span>
  );
}
