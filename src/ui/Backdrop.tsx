import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';

export type BackdropVariant = 'menu' | 'game';

const FW_COLORS = ['var(--gold)', 'var(--saffron)', 'var(--magenta)', 'var(--teal)'];

function BurstLayer({
  left,
  top,
  size,
  duration,
  opacity,
  delay,
  once,
}: {
  left: string;
  top: string;
  size: number;
  duration: number;
  opacity: number;
  delay?: number;
  once?: boolean;
}) {
  const dots = Array.from({ length: 11 }, (_, i) => {
    const angle = (i / 11) * Math.PI * 2;
    const dist = size * (0.75 + ((i * 7) % 5) / 10);
    return {
      tx: dist * Math.cos(angle),
      ty: dist * Math.sin(angle),
      color: FW_COLORS[i % FW_COLORS.length],
      d: (delay ?? 0) + (i % 3) * 0.05,
    };
  });
  return (
    <div className="bd-burst" style={{ left, top, opacity }}>
      <span className="bd-fw-trail" style={{ animationDelay: `${delay ?? 0}s`, animationDuration: `${duration}s`, animationIterationCount: once ? 1 : undefined }} />
      {dots.map((p, i) => (
        <span
          key={i}
          className="bd-fw-dot"
          style={{
            '--tx': `${p.tx.toFixed(1)}px`,
            '--ty': `${p.ty.toFixed(1)}px`,
            background: p.color,
            animationDelay: `${p.d}s`,
            animationDuration: `${duration}s`,
            animationIterationCount: once ? 1 : undefined,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}

const STARS = [
  { l: 6, t: 10, s: 2, d: 0, dur: 5.5 },
  { l: 15, t: 24, s: 1.5, d: 1.1, dur: 6.2 },
  { l: 24, t: 8, s: 2, d: 2.3, dur: 7.1 },
  { l: 33, t: 30, s: 1.5, d: 0.6, dur: 5.2 },
  { l: 43, t: 14, s: 2, d: 3.0, dur: 8.0 },
  { l: 54, t: 27, s: 1.5, d: 1.7, dur: 6.0 },
  { l: 63, t: 9, s: 2, d: 0.9, dur: 7.4 },
  { l: 72, t: 22, s: 1.5, d: 2.6, dur: 5.8 },
  { l: 82, t: 12, s: 2, d: 1.4, dur: 6.8 },
  { l: 91, t: 29, s: 1.5, d: 3.5, dur: 7.2 },
  { l: 3, t: 6, s: 1, d: 0.4, dur: 4.8 },
  { l: 9, t: 40, s: 2.5, d: 2.0, dur: 9.0 },
  { l: 12, t: 18, s: 1, d: 3.2, dur: 6.6 },
  { l: 18, t: 52, s: 1.5, d: 1.3, dur: 7.8 },
  { l: 21, t: 4, s: 3, d: 0.7, dur: 8.4 },
  { l: 27, t: 46, s: 1, d: 2.8, dur: 5.0 },
  { l: 30, t: 16, s: 2, d: 1.9, dur: 6.9 },
  { l: 36, t: 54, s: 1.5, d: 0.2, dur: 7.6 },
  { l: 39, t: 38, s: 2.5, d: 3.7, dur: 9.4 },
  { l: 46, t: 6, s: 1, d: 1.5, dur: 5.6 },
  { l: 49, t: 48, s: 2, d: 2.2, dur: 8.1 },
  { l: 51, t: 20, s: 1.5, d: 0.9, dur: 6.3 },
  { l: 57, t: 50, s: 1, d: 3.0, dur: 7.0 },
  { l: 60, t: 34, s: 3, d: 1.6, dur: 8.8 },
  { l: 66, t: 5, s: 2, d: 2.4, dur: 5.4 },
  { l: 69, t: 42, s: 1.5, d: 0.5, dur: 7.9 },
  { l: 75, t: 56, s: 1, d: 3.4, dur: 6.1 },
  { l: 78, t: 32, s: 2.5, d: 1.2, dur: 8.6 },
  { l: 85, t: 44, s: 1.5, d: 2.7, dur: 5.9 },
  { l: 88, t: 2, s: 2, d: 0.8, dur: 7.3 },
  { l: 94, t: 38, s: 1, d: 3.9, dur: 6.7 },
  { l: 97, t: 16, s: 2, d: 1.8, dur: 8.2 },
  { l: 1, t: 30, s: 1.5, d: 2.5, dur: 5.1 },
  { l: 5, t: 56, s: 2, d: 0.3, dur: 7.7 },
  { l: 11, t: 2, s: 1, d: 3.6, dur: 9.2 },
  { l: 17, t: 34, s: 2.5, d: 1.0, dur: 6.4 },
  { l: 23, t: 52, s: 1.5, d: 2.9, dur: 5.7 },
  { l: 29, t: 22, s: 1, d: 0.6, dur: 8.3 },
  { l: 32, t: 58, s: 2, d: 1.4, dur: 6.5 },
  { l: 38, t: 12, s: 3, d: 2.1, dur: 9.6 },
  { l: 41, t: 44, s: 1.5, d: 3.3, dur: 7.5 },
  { l: 47, t: 28, s: 2, d: 0.4, dur: 5.3 },
  { l: 53, t: 54, s: 1, d: 1.9, dur: 8.9 },
  { l: 56, t: 8, s: 2.5, d: 2.6, dur: 6.8 },
  { l: 62, t: 40, s: 1.5, d: 0.9, dur: 7.1 },
  { l: 68, t: 18, s: 2, d: 3.8, dur: 5.5 },
  { l: 71, t: 50, s: 1, d: 1.2, dur: 9.1 },
  { l: 77, t: 26, s: 2, d: 2.4, dur: 6.2 },
  { l: 80, t: 58, s: 1.5, d: 0.7, dur: 7.8 },
  { l: 84, t: 36, s: 2.5, d: 3.1, dur: 8.5 },
  { l: 90, t: 14, s: 1, d: 1.6, dur: 5.7 },
  { l: 93, t: 48, s: 2, d: 2.8, dur: 7.2 },
  { l: 96, t: 24, s: 1.5, d: 0.5, dur: 6.9 },
  { l: 99, t: 52, s: 1, d: 3.5, dur: 8.0 },
  { l: 8, t: 26, s: 2, d: 2.2, dur: 5.9 },
  { l: 35, t: 2, s: 1.5, d: 1.7, dur: 7.4 },
  { l: 50, t: 36, s: 2, d: 3.2, dur: 6.6 },
  { l: 64, t: 46, s: 1, d: 0.8, dur: 8.7 },
  { l: 74, t: 30, s: 2.5, d: 2.0, dur: 5.2 },
  { l: 87, t: 6, s: 1.5, d: 3.6, dur: 7.0 },
];

const CLOUDS = [
  { top: '16%', dur: 78, delay: -10, o: 0.4 },
  { top: '30%', dur: 104, delay: -40, o: 0.28 },
  { top: '8%', dur: 120, delay: -70, o: 0.22 },
];

const LANTERNS = [
  { l: '14%', t: '46%', dur: 18, delay: 0 },
  { l: '38%', t: '38%', dur: 22, delay: 1.5 },
  { l: '66%', t: '44%', dur: 26, delay: 3 },
  { l: '88%', t: '36%', dur: 30, delay: 4.5 },
];

const KITES = [
  { l: '20%', t: '22%', dur: 58 },
  { l: '45%', t: '14%', dur: 64 },
  { l: '62%', t: '30%', dur: 70 },
  { l: '78%', t: '18%', dur: 52 },
];

const BIRDS = [
  { l: '30%', t: '24%', dur: 38 },
  { l: '50%', t: '20%', dur: 44 },
  { l: '70%', t: '28%', dur: 40 },
  { l: '44%', t: '16%', dur: 46 },
];

const FAIRY = [
  { l: 6, t: 11 },
  { l: 20, t: 14 },
  { l: 34, t: 17 },
  { l: 48, t: 20 },
  { l: 62, t: 20 },
  { l: 76, t: 17 },
  { l: 90, t: 14 },
];

export function Backdrop({ variant }: { variant: BackdropVariant }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const game = variant === 'game';
  const stars = game ? STARS.slice(0, 8) : STARS;
  const clouds = game ? CLOUDS.slice(0, 2) : CLOUDS;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onMove = (e: MouseEvent) => {
      const x = (e.clientX / window.innerWidth) * 2 - 1;
      const y = (e.clientY / window.innerHeight) * 2 - 1;
      root.style.setProperty('--bd-par-x', x.toFixed(3));
      root.style.setProperty('--bd-par-y', y.toFixed(3));
    };
    window.addEventListener('mousemove', onMove);
    const onVis = () => root.classList.toggle('bd-paused', document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  return (
    <div ref={rootRef} aria-hidden="true" className={`bd-backdrop ${game ? 'bd-game' : 'bd-menu'}`}>
      <div className="bd-base" />
      <div className="bd-stars-static" />
      <div className="bd-glow" />

      <div className="bd-mandala-wrap">
        <svg className="bd-mandala" viewBox="0 0 400 400" fill="none">
          <circle cx="200" cy="200" r="196" stroke="var(--gold)" strokeWidth="1" />
          <circle cx="200" cy="200" r="150" stroke="var(--gold)" strokeWidth="1" />
          <circle cx="200" cy="200" r="96" stroke="var(--gold)" strokeWidth="1" />
          <circle cx="200" cy="200" r="40" stroke="var(--gold)" strokeWidth="1" />
          {Array.from({ length: 24 }, (_, i) => (
            <line key={i} x1="200" y1="200" x2="200" y2="4" stroke="var(--gold)" strokeWidth="0.8" transform={`rotate(${i * 15} 200 200)`} />
          ))}
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} d="M200 60 a14 14 0 0 1 0 28 Z" stroke="var(--gold)" strokeWidth="0.8" transform={`rotate(${i * 30} 200 200)`} />
          ))}
        </svg>
      </div>

      <div className="bd-layer bd-layer-far">
        {stars.map((s, i) => (
          <span
            key={i}
            className="bd-star"
            style={{ left: `${s.l}%`, top: `${s.t}%`, width: s.s, height: s.s, animationDelay: `${s.d}s`, animationDuration: `${s.dur}s` }}
          />
        ))}
        <div className="bd-shooting" />
        {clouds.map((c, i) => (
          <div
            key={i}
            className="bd-cloud"
            style={{ top: c.top, opacity: game ? c.o * 0.35 : c.o, animationDuration: `${c.dur}s`, animationDelay: `${c.delay}s` }}
          />
        ))}
        <div className="bd-skyline bd-skyline-far">
          <svg viewBox="0 0 1200 120" preserveAspectRatio="xMidYMax meet">
            <rect x="0" y="104" width="1200" height="16" />
            <rect x="40" y="66" width="52" height="38" />
            <rect x="120" y="78" width="38" height="26" />
            <path d="M210 104 V70 H250 V104 Z" />
            <path d="M300 104 V58 H352 V104 Z" />
            <path d="M340 58 a16 16 0 0 1 32 0 Z" />
            <rect x="400" y="74" width="44" height="30" />
            <path d="M500 104 V62 H548 V104 Z" />
            <path d="M520 62 a14 14 0 0 1 28 0 Z" />
            <rect x="600" y="82" width="40" height="22" />
            <path d="M690 104 V66 H742 V104 Z" />
            <rect x="800" y="72" width="46" height="32" />
            <path d="M900 104 V56 H954 V104 Z" />
            <path d="M920 56 a16 16 0 0 1 32 0 Z" />
            <rect x="1010" y="78" width="52" height="26" />
            <rect x="1110" y="64" width="40" height="40" />
          </svg>
        </div>
      </div>

      <div className="bd-layer bd-layer-near">
        <div className="bd-skyline bd-skyline-near">
          <svg viewBox="0 0 1200 160" preserveAspectRatio="xMidYMax meet">
            <rect x="0" y="150" width="1200" height="10" />
            <path fillRule="evenodd" d="M100 150 V70 H190 V150 Z M130 150 V105 a15 15 0 0 1 30 0 V150 Z" />
            <rect x="95" y="60" width="100" height="10" />
            <path fillRule="evenodd" d="M310 150 V80 H410 V150 Z M342 150 V105 a18 18 0 0 1 36 0 V150 Z" />
            <rect x="298" y="40" width="12" height="110" />
            <rect x="410" y="40" width="12" height="110" />
            <circle cx="304" cy="36" r="8" />
            <circle cx="416" cy="36" r="8" />
            <path d="M335 80 a25 25 0 0 1 50 0 Z" />
            <path fillRule="evenodd" d="M520 150 V85 H640 V150 Z M560 150 V100 a20 20 0 0 1 40 0 V150 Z" />
            <path d="M550 85 a30 30 0 0 1 60 0 Z" />
            <rect x="520" y="62" width="12" height="23" />
            <rect x="628" y="62" width="12" height="23" />
            <circle cx="526" cy="60" r="7" />
            <circle cx="634" cy="60" r="7" />
            <rect x="740" y="138" width="260" height="6" />
            <path d="M785 144 L795 60 H805 L815 144 Z" />
            <path d="M925 144 L935 60 H945 L955 144 Z" />
            <path d="M740 138 Q800 60 870 70 Q940 60 1000 138" fill="none" stroke="var(--skyline)" strokeWidth="4" />
            <rect x="20" y="110" width="40" height="40" />
            <rect x="230" y="100" width="35" height="50" />
            <rect x="460" y="115" width="35" height="35" />
            <rect x="680" y="105" width="40" height="45" />
            <rect x="1040" y="95" width="45" height="55" />
            <rect x="1110" y="115" width="50" height="35" />
          </svg>
        </div>
      </div>

      <div className="bd-lanterns">
        {LANTERNS.map((c, i) => (
          <span
            key={i}
            className={i >= 2 ? 'bd-lantern bd-lantern-extra' : 'bd-lantern'}
            style={{ left: c.l, top: c.t, '--dur': `${c.dur}s`, '--delay': `${c.delay}s` } as CSSProperties}
          />
        ))}
      </div>

      <div className="bd-kites">
        {KITES.map((c, i) => (
          <span key={i} className="bd-kite" style={{ left: c.l, top: c.t, '--dur': `${c.dur}s` } as CSSProperties} />
        ))}
      </div>
      <div className="bd-birds">
        {BIRDS.map((c, i) => (
          <span key={i} className="bd-bird" style={{ left: c.l, top: c.t, '--dur': `${c.dur}s` } as CSSProperties} />
        ))}
      </div>

      <div className="bd-fairy">
        <div className="bd-fairy-string" />
        {FAIRY.map((f, i) => (
          <span
            key={i}
            className="bd-fairy-bulb"
            style={{
              left: `${f.l}%`,
              bottom: `${(i % 3) * 3}px`,
              width: '2px',
              height: '2px',
              background: 'var(--gold)',
              opacity: 0.8,
              animation: 'bdFairyWave 4s ease-in-out infinite',
              animationDelay: `${i * 0.28}s`,
            } as CSSProperties}
          />
        ))}
      </div>

      <div className="bd-windows">
        {[
          { l: '10%', t: '55%', w: '36px', h: '18px' },
          { l: '35%', t: '45%', w: '32px', h: '14px' },
          { l: '65%', t: '40%', w: '34px', h: '15px' },
          { l: '90%', t: '50%', w: '28px', h: '13px' },
        ].map((c, i) => (
          <span key={i} className="bd-window" style={{ left: `${c.l}%`, top: `${c.t}%`, width: c.w, height: c.h, animationName: 'bdTwinkle', animationDelay: `${i * 0.7}s`, animationDuration: '3s', animationIterationCount: 'infinite' }} />
        ))}
      </div>

      <div className="bd-flag">
        <svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth="1.5"><path d="M12 2L9 17H3V2l13-7z"/></svg>
      </div>

      <div className="bd-smoke">
        {[
          { x: '20px', y: '100px', r: '3px' },
          { x: '120px', y: '95px', r: '3px' },
          { x: '200px', y: '85px', r: '3px' },
          { x: '280px', y: '75px', r: '3px' },
        ].map((p, i) => (
          <span key={i} className="bd-smoke-dot" style={{ left: `${p.x}%`, bottom: `${p.y}%`, width: '2px', height: '2px', background: 'rgba(242,193,78,0.3)', animation: 'bdSmokeRise 2s ease-out infinite' }} />
        ))}
      </div>

      <div className="bd-fw">
        {game ? (
          <BurstLayer left="50%" top="22%" size={14} duration={30} opacity={0.35} />
        ) : (
          <>
            <BurstLayer left="30%" top="20%" size={18} duration={9} opacity={0.9} delay={0} />
            <BurstLayer left="68%" top="16%" size={16} duration={9} opacity={0.85} delay={4.5} />
          </>
        )}
      </div>

      <div className="bd-vignette" />
    </div>
  );
}