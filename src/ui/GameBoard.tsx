import { useEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { DESI_TOKENS } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import type { GameState, Player } from '../engine/types.ts';
import { Tile } from './Tile.tsx';
import { markFirstHop, markRollStart, TOKEN_ROLL_WAIT_MS, useReducedMotion } from './motion.ts';
import { playSound } from '../utils/soundEffects.ts';
import { tokens, withAlpha } from '../theme/tokens.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

// Corner tiles are 1.5x the size of a normal tile (weights of the 11 grid tracks).
const CORNER = 1.5;
const TOTAL = 9 + 2 * CORNER;

function cellFor(tileId: number): { row: number; col: number } {
  if (tileId <= 10) return { row: 11, col: 11 - tileId };
  if (tileId <= 20) return { row: 21 - tileId, col: 1 };
  if (tileId <= 30) return { row: 1, col: tileId - 19 };
  return { row: tileId - 29, col: 11 };
}

/** Center of grid track i (1..11) as a fraction of the usable board size. */
function trackCenter(i: number): number {
  const before = i === 1 ? 0 : CORNER + (i - 2);
  const w = i === 1 || i === 11 ? CORNER : 1;
  return (before + w / 2) / TOTAL;
}

function tileCenter(tileId: number): { left: string; top: string } {
  const { row, col } = cellFor(tileId);
  // 26px = 2*3px padding + 10 gaps * 2px
  return {
    left: `calc(3px + ${trackCenter(col)} * (100% - 26px) + ${col - 1} * 2px)`,
    top: `calc(3px + ${trackCenter(row)} * (100% - 26px) + ${row - 1} * 2px)`,
  };
}

/** Size of a tile as CSS lengths, using the same track weights as tileCenter (corners are wider). */
function tileSize(tileId: number): { width: string; height: string } {
  const { row, col } = cellFor(tileId);
  const wOf = (i: number) => (i === 1 || i === 11 ? CORNER : 1);
  return {
    width: `calc(${(wOf(col) / TOTAL).toFixed(4)} * (100% - 26px) + 2px)`,
    height: `calc(${(wOf(row) / TOTAL).toFixed(4)} * (100% - 26px) + 2px)`,
  };
}

/** Half of a 1.5-track edge tile, in cqw — the distance from the tile centre to the board's edge. */
const EDGE = 6.25;

type EdgeAnchor = { dx: number; dy: number; axis: 'x' | 'y'; inX: number; inY: number };

/**
 * Tokens straddle the board's OUTER edge: their centre sits on the border line
 * so half hangs off the board and the other half only overlaps the outer strip,
 * never the city name or price in the middle of the tile.
 * Offsets are in cqw (% of board width) so they scale with the board.
 */
function tileAnchor(tileId: number): EdgeAnchor {
  if (tileId === 0) return { dx: EDGE, dy: EDGE, axis: 'x', inX: -1, inY: -1 };
  if (tileId === 10) return { dx: -EDGE, dy: EDGE, axis: 'x', inX: 1, inY: -1 };
  if (tileId === 20) return { dx: -EDGE, dy: -EDGE, axis: 'x', inX: 1, inY: 1 };
  if (tileId === 30) return { dx: EDGE, dy: -EDGE, axis: 'x', inX: -1, inY: 1 };
  if (tileId < 10) return { dx: 0, dy: EDGE, axis: 'x', inX: 0, inY: -1 }; // bottom
  if (tileId < 20) return { dx: -EDGE, dy: 0, axis: 'y', inX: 1, inY: 0 }; // left
  if (tileId < 30) return { dx: 0, dy: -EDGE, axis: 'y', inX: 0, inY: 1 }; // top
  return { dx: EDGE, dy: 0, axis: 'y', inX: -1, inY: 0 }; // right
}

/** 2-column grid: columns run along the outer edge, extra rows step inward. */
function tokenGrid(slot: number, count: number, anchor: EdgeAnchor): { dx: number; dy: number } {
  if (count <= 1) return { dx: 0, dy: 0 };
  const step = 2.9;
  const col = slot % 2;
  const row = Math.floor(slot / 2);
  const along = (col - 0.5) * step;
  const across = row * step;
  return {
    dx: (anchor.axis === 'x' ? along : 0) + anchor.inX * across,
    dy: (anchor.axis === 'y' ? along : 0) + anchor.inY * across,
  };
}

function AnimatedToken({
  player,
  slot,
  count,
  isCurrent,
  diceKey,
  reduced,
}: {
  player: Player;
  slot: number;
  count: number;
  isCurrent: boolean;
  diceKey: string;
  reduced: boolean;
}) {
  const target = player.position;
  const posRef = useRef(target);
  const targetRef = useRef(target);
  const [pos, setPos] = useState(target);
  const [stepMs, setStepMs] = useState(120);
  const lastDiceKey = useRef(diceKey);
  const rollStartedAt = useRef<number | null>(null);
  const rollPending = useRef(false);

  useEffect(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const start = posRef.current;
    const targetChanged = target !== targetRef.current;
    targetRef.current = target;

    const isNewRoll = diceKey !== 'none' && diceKey !== lastDiceKey.current;
    if (isNewRoll) {
      lastDiceKey.current = diceKey;
      rollStartedAt.current = now;
      rollPending.current = isCurrent;
      markRollStart(diceKey);
    } else if (diceKey === 'none') {
      lastDiceKey.current = diceKey;
      rollStartedAt.current = null;
      rollPending.current = false;
    }

    if (start === target) return;

    const causedByRoll =
      targetChanged && isCurrent && rollPending.current && rollStartedAt.current !== null;
    if (causedByRoll) rollPending.current = false;

    if (reduced) {
      posRef.current = target;
      setPos(target);
      playSound('step');
      if (causedByRoll) markFirstHop(diceKey);
      return;
    }

    const forward = (target - start + 40) % 40;
    const backward = (start - target + 40) % 40;
    const dir = forward <= backward ? 1 : -1;
    const steps = Math.min(forward, backward);
    // Faster hop for long moves, slightly slower for short ones.
    const delay = steps > 8 ? 90 : 130;
    setStepMs(delay);
    let firstHopLogged = false;
    let interval: number | undefined;
    const begin = () => {
      interval = window.setInterval(() => {
        if (!firstHopLogged) {
          firstHopLogged = true;
          if (causedByRoll) markFirstHop(diceKey);
        }
        posRef.current = (posRef.current + dir + 40) % 40;
        setPos(posRef.current);
        playSound('step');
        if (posRef.current === target && interval !== undefined) window.clearInterval(interval);
      }, delay);
    };
    const wait = causedByRoll
      ? Math.max(0, TOKEN_ROLL_WAIT_MS - (now - (rollStartedAt.current ?? now)))
      : 0;
    const waitId = window.setTimeout(begin, wait);
    return () => {
      window.clearTimeout(waitId);
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [target, diceKey, reduced, isCurrent]);

  const { left, top } = tileCenter(pos);
  const anchor = tileAnchor(pos);
  const grid = tokenGrid(slot, count, anchor);
  const dx = anchor.dx + grid.dx;
  const dy = anchor.dy + grid.dy;
  const size = 'clamp(10px, 2.6cqw, 24px)';

  return (
    <span
      className="pointer-events-none absolute z-20 flex items-center justify-center rounded-full leading-none"
      style={{
        left,
        top,
        width: size,
        height: size,
        fontSize: 'clamp(7px, 1.3cqw, 14px)',
        background: 'rgba(0,0,0,0.92)',
        boxShadow: `0 0 0 2px ${player.color}, 0 3px 8px rgba(0,0,0,0.7)${
          isCurrent ? `, 0 0 12px 3px ${withAlpha(tokens.colors.gold, 0.85)}` : ''
        }`,
        transform: `translate(calc(-50% + ${dx}cqw), calc(-50% + ${dy}cqw))`,
        transition: `left ${stepMs}ms linear, top ${stepMs}ms linear, transform ${stepMs}ms linear`,
      }}
      title={`${player.name} (${colorName(player.color)})`}
    >
      {TOKEN_EMOJI[player.tokenId] ?? '🔘'}
    </span>
  );
}

export function GameBoard({
  state,
  heatmap,
  showGroupLabels = false,
  selectedTileId,
  chaosHighlight = null,
  onSelect,
  diceKey,
  containerRef,
  center,
  overlay,
  className,
}: {
  state: GameState;
  heatmap: boolean;
  showGroupLabels?: boolean;
  selectedTileId: number | null;
  /** Tiles affected by the active/recent chaos event (engine-derived ids). */
  chaosHighlight?: { tileIds: number[]; emoji: string } | null;
  onSelect: (tileId: number) => void;
  diceKey: string;
  containerRef?: Ref<HTMLDivElement>;
  center: ReactNode;
  overlay?: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const alive = state.players.filter((p) => !p.bankrupt);
  const currentId = state.players[state.currentIdx]?.id;
  const currentPos = state.players[state.currentIdx]?.position;
  const counts = new Map<number, number>();
  const slots = new Map<string, number>();
  for (const p of alive) {
    const slot = counts.get(p.position) ?? 0;
    slots.set(p.id, slot);
    counts.set(p.position, slot + 1);
  }

  const tracks = `minmax(0, ${CORNER}fr) repeat(9, minmax(0, 1fr)) minmax(0, ${CORNER}fr)`;

  // The board is always a square that fits the screen: as wide as the column,
  // but never taller than the viewport minus the header/padding (~130px).
  return (
    <div
      ref={containerRef}
      className={`relative mx-auto${className ? ` ${className}` : ''}`}
      style={{
        width: 'min(100%, calc(100dvh - 130px))',
        aspectRatio: '1 / 1',
        containerType: 'inline-size',
      }}
    >
      <div
        className="animate-board-in grid h-full w-full gap-[2px] rounded-xl bg-feltdark/80 p-[3px] shadow-2xl"
        style={{
          gridTemplateColumns: tracks,
          gridTemplateRows: tracks,
          border: `1px solid ${withAlpha(tokens.colors.goldTrim, 0.6)}`,
        }}
      >
        {Array.from({ length: 40 }, (_, id) => {
          const { row, col } = cellFor(id);
          return (
            <div key={id} style={{ gridRow: row, gridColumn: col }} className="min-h-0 min-w-0">
              <Tile
                tileId={id}
                state={state}
                heatmap={heatmap}
                showGroupLabels={showGroupLabels}
                onSelect={onSelect}
                style={selectedTileId === id ? { outline: `2px solid ${tokens.colors.gold}`, outlineOffset: '1px' } : undefined}
              />
            </div>
          );
        })}
        <div
          className="flex min-h-0 flex-col overflow-hidden rounded-lg p-2 sm:p-3"
          style={{
            gridRow: '2 / 11',
            gridColumn: '2 / 11',
            backgroundColor: withAlpha(tokens.texture.felt, 0.94),
            backgroundImage: `radial-gradient(circle at 50% 35%, ${withAlpha(tokens.colors.gold, 0.08)}, transparent 65%), var(--board-texture)`,
            boxShadow: 'inset 0 0 40px rgba(0,0,0,0.6)',
          }}
        >
          {center}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-0 z-20">
        {chaosHighlight?.tileIds.map((tileId) => (
          <div
            key={`chaos:${tileId}`}
            aria-hidden="true"
            className={`chaos-tile-glow ${reduced ? 'chaos-tile-glow-static' : ''}`}
            style={{
              left: tileCenter(tileId).left,
              top: tileCenter(tileId).top,
              width: tileSize(tileId).width,
              height: tileSize(tileId).height,
              transform: 'translate(-50%, -50%)',
            }}
          >
            <span
              className="absolute -left-1 -top-1 flex h-[1.25em] w-[1.25em] items-center justify-center rounded-full bg-black/85 leading-none ring-1 ring-[var(--gold)]"
              style={{ fontSize: 'clamp(9px, 2.4cqw, 18px)' }}
            >
              {chaosHighlight.emoji}
            </span>
          </div>
        ))}
        {currentPos !== undefined && (
          <div
            key={`${currentId}:${currentPos}`}
            className="animate-pulse absolute rounded-[6px] border-[3px] border-gold"
            style={{
              left: tileCenter(currentPos).left,
              top: tileCenter(currentPos).top,
              width: tileSize(currentPos).width,
              height: tileSize(currentPos).height,
              transform: 'translate(-50%, -50%)',
              boxShadow: `0 0 12px 2px ${withAlpha(tokens.colors.gold, 0.55)}`,
            }}
          />
        )}
        {alive.map((p) => (
          <AnimatedToken
            key={p.id}
            player={p}
            slot={slots.get(p.id) ?? 0}
            count={counts.get(p.position) ?? 1}
            isCurrent={p.id === currentId}
            diceKey={diceKey}
            reduced={reduced}
          />
        ))}
      </div>

      {overlay}
    </div>
  );
}