/**
 * Pure 3D-dice logic: face orientations, tumble planning and the roll queue
 * that gates token movement. No three.js and no DOM here — Dice3D renders
 * from this, and the tests drive it without WebGL.
 *
 * The engine's DICE event is the only source of truth for the result. A
 * tumble plan only chooses how many extra full turns each die makes; the
 * final orientation is always the precomputed one for the rolled face, so
 * randomness can change the path but never the outcome.
 */

export type DiceValues = [number, number];
export type Euler3 = [number, number, number];

export const DICE_TUMBLE_BASE_MS = 1150;
export const DICE_TUMBLE_RANDOM_MS = 250;
export const DICE_PAUSE_MS = 150;

/**
 * Outward normal of each face value on the cube (local space):
 * 1 top (+Y) opposite 6, 2 front (+Z) opposite 5, 3 right (+X) opposite 4.
 * Opposite faces sum to 7.
 */
export const FACE_NORMALS: Record<number, Euler3> = {
  1: [0, 1, 0],
  6: [0, -1, 0],
  2: [0, 0, 1],
  5: [0, 0, -1],
  3: [1, 0, 0],
  4: [-1, 0, 0],
};

/**
 * Euler rotation (radians, single axis) that puts each face on top (+Y):
 * 1: identity, 6: flip front-to-back, 2/5: pitch ∓90°, 3/4: roll ±90°.
 */
export const FINAL_ORIENTATION: Record<number, Euler3> = {
  1: [0, 0, 0],
  6: [Math.PI, 0, 0],
  2: [-Math.PI / 2, 0, 0],
  5: [Math.PI / 2, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
};

export function normalizeFace(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(6, Math.max(1, Math.round(value)));
}

export function orientationForFace(face: number): Euler3 {
  return FINAL_ORIENTATION[normalizeFace(face)] ?? [0, 0, 0];
}

/** Values shown at rest before any roll has animated (rejoin / first render). */
export function initialDiceValues(lastDice: DiceValues | null, override: DiceValues | null): DiceValues {
  if (override) return override;
  if (lastDice) return [normalizeFace(lastDice[0]), normalizeFace(lastDice[1])];
  return [1, 1];
}

export function effectiveDiceValues(values: DiceValues, override: DiceValues | null): DiceValues {
  if (override) return override;
  return [normalizeFace(values[0]), normalizeFace(values[1])];
}

/**
 * Dev-only `?dice=3,3` override. The Board3D call site is gated behind
 * `import.meta.env.DEV`, so this never runs (and is tree-shaken out of) the
 * production bundle. Display only: it never changes engine state. Invalid
 * values are ignored.
 */
export function parseDiceOverride(
  search: string,
  env: { dev: boolean; hostname: string },
): DiceValues | null {
  const isLocalhost = env.hostname === 'localhost' || env.hostname === '127.0.0.1' || env.hostname === '::1';
  if (!env.dev && !isLocalhost) return null;
  let raw: string | null;
  try {
    raw = new URLSearchParams(search).get('dice');
  } catch {
    return null;
  }
  if (!raw) return null;
  const match = /^([1-6]),([1-6])$/.exec(raw);
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

/**
 * Roll identity mirroring the 2D rollKey (GameScreen): turn + player +
 * doubles count + values, plus a monotonic sequence so even a theoretically
 * identical consecutive roll gets a fresh key. Never keyed on values alone.
 */
export function diceRollKey(
  turnNumber: number,
  currentIdx: number,
  doubles: number,
  values: DiceValues,
  sequence: number,
): string {
  return `${turnNumber}-${currentIdx}-${doubles}-${values[0]}-${values[1]}#${sequence}`;
}

export interface DieTumble {
  from: Euler3;
  to: Euler3;
}

export interface TumblePlan {
  dice: [DieTumble, DieTumble];
}

/**
 * Build a tumble plan from the currently displayed faces to the target
 * faces. Each die ends at its exact final orientation plus whole extra
 * turns (random path only). `from` is the previous face's settled
 * orientation, so consecutive rolls continue from where the dice rest.
 */
export function buildTumblePlan(
  fromValues: DiceValues,
  toValues: DiceValues,
  rng: () => number = Math.random,
): TumblePlan {
  const makeDie = (fromFace: number, toFace: number): DieTumble => {
    const from = orientationForFace(fromFace);
    const final = orientationForFace(toFace);
    const spinsX = 1 + Math.floor(rng() * 2); // 1–2 extra full turns
    const spinsY = 1 + Math.floor(rng() * 2);
    const spinsZ = rng() < 0.5 ? 0 : 1;
    return {
      from,
      to: [
        final[0] + Math.PI * 2 * spinsX,
        final[1] + Math.PI * 2 * spinsY,
        final[2] + Math.PI * 2 * spinsZ,
      ],
    };
  };
  return {
    dice: [makeDie(fromValues[0], toValues[0]), makeDie(fromValues[1], toValues[1])],
  };
}

export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - (1 - clamped) ** 3;
}

/** Euler at eased progress `t` (0..1) along one die's tumble. */
export function interpolateTumble(die: DieTumble, t: number): Euler3 {
  const eased = easeOutCubic(t);
  return [
    die.from[0] + (die.to[0] - die.from[0]) * eased,
    die.from[1] + (die.to[1] - die.from[1]) * eased,
    die.from[2] + (die.to[2] - die.from[2]) * eased,
  ];
}

export interface DiceRollRequest {
  /** Unique per roll event (see diceRollKey); identical values still animate. */
  id: string;
  values: DiceValues;
  doubles: boolean;
}

export interface ActiveDiceRoll extends DiceRollRequest {
  durationMs: number;
  pauseMs: number;
  /** Elapsed ms inside the current phase (`tumbling` or `pause`). */
  phaseElapsedMs: number;
  phase: 'tumbling' | 'pause';
}

export interface DiceAdvanceResult {
  started: ActiveDiceRoll[];
  settled: DiceRollRequest[];
}

export interface EnqueueOptions {
  /** Reduced motion / hidden tab: snap straight to the result (0ms). */
  reduced?: boolean;
}

/**
 * FIFO queue of dice animations that also acts as the token-movement gate:
 * `isBusy()` is true from enqueue until the throw settles plus the short
 * pause, and Board3D only advances tokens while it is false. Rolls that
 * never enter this queue (card moves, jail, teleports) never wait.
 */
export class DiceQueue {
  private pending: Array<DiceRollRequest & { reduced?: boolean }> = [];
  private active: (DiceRollRequest & { durationMs: number; pauseMs: number; phaseElapsedMs: number; phase: 'tumbling' | 'pause' }) | null = null;
  private resting: DiceValues;
  private restingDoubles = false;
  private readonly seenIds = new Set<string>();

  constructor(
    initialValues: DiceValues = [1, 1],
    private readonly rng: () => number = Math.random,
    initialDoubles = false,
  ) {
    this.resting = [normalizeFace(initialValues[0]), normalizeFace(initialValues[1])];
    this.restingDoubles = initialDoubles;
  }

  isBusy(): boolean {
    return this.active !== null || this.pending.length > 0;
  }

  getActive(): ActiveDiceRoll | null {
    return this.active;
  }

  getRestingValues(): DiceValues {
    return this.resting;
  }

  getRestingDoubles(): boolean {
    return this.restingDoubles;
  }

  /**
   * Queue a roll. Returns the started roll when it becomes active
   * immediately, `undefined` when queued behind another roll (or when this
   * id was already seen). Reduced rolls get zero duration/pause.
   */
  enqueue(roll: DiceRollRequest, options: EnqueueOptions = {}): ActiveDiceRoll | undefined {
    if (this.seenIds.has(roll.id)) return undefined;
    this.seenIds.add(roll.id);
    const values: DiceValues = [normalizeFace(roll.values[0]), normalizeFace(roll.values[1])];
    const request: DiceRollRequest = { id: roll.id, values, doubles: values[0] === values[1] };
    if (this.active) {
      this.pending.push({ ...request, reduced: options.reduced });
      return undefined;
    }
    this.active = {
      ...request,
      durationMs: options.reduced ? 0 : DICE_TUMBLE_BASE_MS + this.rng() * DICE_TUMBLE_RANDOM_MS,
      pauseMs: options.reduced ? 0 : DICE_PAUSE_MS,
      phaseElapsedMs: 0,
      phase: 'tumbling',
    };
    return this.active;
  }

  /** Advance by `ms`, starting/settling rolls as their timers elapse. */
  advance(ms: number): DiceAdvanceResult {
    const result: DiceAdvanceResult = { started: [], settled: [] };
    let remaining = Math.max(0, ms);
    // Loops at most once per phase transition plus queued rolls.
    for (let guard = 0; guard < 1000; guard += 1) {
      if (!this.active) {
        const next = this.pending.shift();
        if (!next) break;
        this.active = {
          ...next,
          durationMs: next.reduced ? 0 : DICE_TUMBLE_BASE_MS + this.rng() * DICE_TUMBLE_RANDOM_MS,
          pauseMs: next.reduced ? 0 : DICE_PAUSE_MS,
          phaseElapsedMs: 0,
          phase: 'tumbling',
        };
        result.started.push(this.active);
        continue;
      }
      const phaseLimit = this.active.phase === 'tumbling' ? this.active.durationMs : this.active.pauseMs;
      const leftMs = phaseLimit - this.active.phaseElapsedMs;
      if (remaining < leftMs) {
        this.active.phaseElapsedMs += remaining;
        remaining = 0;
        break;
      }
      remaining -= leftMs;
      if (this.active.phase === 'tumbling') {
        this.settleActive(result.settled);
        if (this.active.pauseMs <= 0) {
          this.active = null;
        } else {
          this.active.phase = 'pause';
          this.active.phaseElapsedMs = 0;
        }
      } else {
        this.active = null;
      }
      if (remaining <= 0 && this.active?.phase === 'pause') break;
    }
    return result;
  }

  /**
   * Finish the current animation at once: settle the active roll (dropping
   * any remaining pause) and start the next queued roll, if any.
   */
  skip(): DiceAdvanceResult {
    const result: DiceAdvanceResult = { started: [], settled: [] };
    if (!this.active) return result;
    if (this.active.phase === 'tumbling') this.settleActive(result.settled);
    this.active = null;
    const next = this.pending.shift();
    if (next) {
      this.active = {
        ...next,
        durationMs: next.reduced ? 0 : DICE_TUMBLE_BASE_MS + this.rng() * DICE_TUMBLE_RANDOM_MS,
        pauseMs: next.reduced ? 0 : DICE_PAUSE_MS,
        phaseElapsedMs: 0,
        phase: 'tumbling',
      };
      result.started.push(this.active);
    }
    return result;
  }

  /** Hard-set the resting faces, discarding queued animation (rejoin/refresh). */
  snap(values: DiceValues, doubles?: boolean): void {
    this.resting = [normalizeFace(values[0]), normalizeFace(values[1])];
    this.restingDoubles = doubles ?? this.resting[0] === this.resting[1];
    this.pending = [];
    this.active = null;
    this.seenIds.clear();
  }

  private settleActive(settled: DiceRollRequest[]): void {
    if (!this.active) return;
    this.resting = this.active.values;
    this.restingDoubles = this.active.doubles;
    settled.push({ id: this.active.id, values: this.active.values, doubles: this.active.doubles });
  }
}
