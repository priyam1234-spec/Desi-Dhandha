import { useEffect, useRef, useState } from 'react';
import { playSound } from '../utils/soundEffects.ts';

const SIZE = 52;
const HALF = SIZE / 2;
const SETTLE_MS = 1300;
const BADGE_HOLD_MS = 900;

const pipLayout: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

type Face = { value: number; transform: string };

const FACES: Face[] = [
  { value: 2, transform: `translateZ(${HALF}px)` },
  { value: 5, transform: `rotateY(180deg) translateZ(${HALF}px)` },
  { value: 3, transform: `rotateY(90deg) translateZ(${HALF}px)` },
  { value: 4, transform: `rotateY(-90deg) translateZ(${HALF}px)` },
  { value: 1, transform: `rotateX(-90deg) translateZ(${HALF}px)` },
  { value: 6, transform: `rotateX(90deg) translateZ(${HALF}px)` },
];

const SETTLED: Record<number, string> = {
  1: 'rotateX(90deg)',
  2: 'rotateX(0deg)',
  3: 'rotateY(-90deg)',
  4: 'rotateY(90deg)',
  5: 'rotateY(180deg)',
  6: 'rotateX(-90deg)',
};

const ROTATIONS = new Map<number, { x: number; y: number }>();
for (let value = 1; value <= 6; value += 1) {
  const transform = SETTLED[value];
  const x = /rotateX\((-?\d+)deg\)/.exec(transform);
  const y = /rotateY\((-?\d+)deg\)/.exec(transform);
  ROTATIONS.set(value, { x: x ? Number(x[1]) : 0, y: y ? Number(y[1]) : 0 });
}

function rotationFor(value: number): { x: number; y: number } {
  return ROTATIONS.get(value) ?? { x: 0, y: 0 };
}

function forwardDelta(from: number, to: number): number {
  return (((to - from) % 360) + 360) % 360;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function DieFace({ value, transform }: Face) {
  return (
    <div className="dice-face" style={{ width: SIZE, height: SIZE, transform }} aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={pipLayout[value]?.includes(i) ? 'dice-pip' : ''} />
      ))}
    </div>
  );
}

function Die({
  value,
  index,
  spinToken,
  animated,
}: {
  value: number;
  index: number;
  spinToken: number;
  animated: boolean;
}) {
  const duration = index === 0 ? 1100 : 1300;
  const [rot, setRot] = useState(() => rotationFor(value));
  const [moving, setMoving] = useState(false);
  const [air, setAir] = useState(false);
  const rotRef = useRef(rot);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (spinToken === 0) return;
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];

    if (!animated) {
      const target = rotationFor(value);
      rotRef.current = target;
      setMoving(false);
      setRot(target);
      setAir(false);
      return;
    }

    const from = rotRef.current;
    const target = rotationFor(value);
    const x = from.x + 360 * (1 + index + Math.floor(Math.random() * 2)) + forwardDelta(from.x, target.x);
    const y = from.y + 360 * (1 + index + Math.floor(Math.random() * 2)) + forwardDelta(from.y, target.y);

    setMoving(false);
    setRot(from);
    setAir(true);
    const raf = window.requestAnimationFrame(() => {
      setMoving(true);
      setRot({ x, y });
    });

    const down = window.setTimeout(() => setAir(false), Math.max(0, duration - 340));
    const land = window.setTimeout(() => {
      setMoving(false);
      const settled = rotationFor(value);
      rotRef.current = settled;
      setRot(settled);
      setAir(false);
    }, duration + 30);
    timers.current.push(down, land);

    return () => {
      window.cancelAnimationFrame(raf);
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
    };
  }, [spinToken, value, animated, duration, index]);

  return (
    <div className="dice-scene" style={{ width: SIZE, height: SIZE }}>
      <span
        className="dice-shadow"
        aria-hidden="true"
        style={{ opacity: air ? 0.2 : 0.5, transform: `scale(${air ? 0.72 : 1})` }}
      />
      <div className="dice-tilt">
        <div
          className="dice-pop"
          style={{
            transform: air ? 'translateY(-7px) scale(1.06)' : 'translateY(0) scale(1)',
            transition: animated ? `transform ${air ? Math.round(duration * 0.35) : 320}ms ease-out` : 'none',
          }}
        >
          <div
            className="dice-cube"
            style={{
              width: SIZE,
              height: SIZE,
              transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`,
              transition: moving ? `transform ${duration}ms cubic-bezier(0.2, 0.7, 0.3, 1)` : 'none',
            }}
          >
            {FACES.map((face) => (
              <DieFace key={face.value} value={face.value} transform={face.transform} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Dice({ dice, rollKey }: { dice: [number, number] | null; rollKey: string }) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState<[number, number]>(dice ?? [1, 1]);
  const [dimmed, setDimmed] = useState(dice === null);
  const [landed, setLanded] = useState(true);
  const [spin, setSpin] = useState({ token: 0, animated: false });
  const latestDice = useRef(dice);
  const timers = useRef<number[]>([]);
  const first = useRef(true);
  const soundFirst = useRef(true);
  const settleAt = useRef(0);

  useEffect(() => {
    latestDice.current = dice;
  }, [dice]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const next = latestDice.current;
    if (next) {
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
      setDisplay(next);
      setDimmed(false);
      setLanded(false);
      const animated = !reduced;
      setSpin((prev) => ({ token: prev.token + 1, animated }));
      const settle = Date.now() + (animated ? SETTLE_MS : 0);
      settleAt.current = settle;
      const id = window.setTimeout(() => {
        setLanded(true);
        if (!latestDice.current) {
          const hold = window.setTimeout(() => {
            setDisplay([1, 1]);
            setDimmed(true);
          }, BADGE_HOLD_MS);
          timers.current.push(hold);
        }
      }, Math.max(0, settle - Date.now()) + 30);
      timers.current.push(id);
      return;
    }

    if (!reduced && Date.now() < settleAt.current + BADGE_HOLD_MS) return;
    setDisplay([1, 1]);
    setDimmed(true);
    setLanded(true);
    setSpin((prev) => ({ token: prev.token + 1, animated: false }));
  }, [rollKey, reduced]);

  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    },
    [],
  );

  useEffect(() => {
    if (soundFirst.current) {
      soundFirst.current = false;
      return;
    }
    if (latestDice.current) playSound('dice');
  }, [rollKey]);

  const showDoubles = !dimmed && landed && display[0] === display[1];

  return (
    <div className="flex flex-col items-center gap-0.5">
      <div
        className={`flex items-center justify-center gap-5 transition-opacity duration-300 ${dimmed ? 'opacity-50' : ''}`}
        role="img"
        aria-label={`Dice ${display[0]} and ${display[1]}`}
      >
        <Die value={display[0]} index={0} spinToken={spin.token} animated={spin.animated} />
        <Die value={display[1]} index={1} spinToken={spin.token} animated={spin.animated} />
      </div>
      <span
        className={`text-[9px] font-extrabold uppercase tracking-widest text-gold ${
          showDoubles ? 'animate-pop' : 'invisible'
        }`}
      >
        Doubles!
      </span>
    </div>
  );
}
