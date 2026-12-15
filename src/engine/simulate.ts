import { getTile } from '../data/boardData.ts';
import type { OwnableTile } from '../data/boardData.ts';
import { checkInvariants } from './invariants.ts';
import { getLegalActions } from './legal.ts';
import { reduce } from './reduce.ts';
import { createRng } from './rng.ts';
import { createGame } from './setup.ts';
import type { Action, GameState, HouseRules, PlayerId, Rng } from './types.ts';

export interface SimResult {
  state: GameState;
  steps: number;
  finished: boolean;
  violations: string[];
  /** Counts of every action type that was applied, so tests can confirm coverage. */
  actionCounts: Record<string, number>;
}

const pick = <T>(items: T[], rng: Rng): T => items[rng.int(items.length)];

/** A deliberately dumb-but-legal policy: it exists to stress the engine, not to play well. */
function chooseAction(s: GameState, rng: Rng): Action {
  const ph = s.phase;
  const cur = s.players[s.currentIdx];

  if (ph.kind === 'AUCTION') {
    const options = s.players.flatMap((p) => getLegalActions(s, p.id)).filter((a) => a.type === 'BID' || a.type === 'AUCTION_PASS');
    const bids = options.filter((a) => a.type === 'BID');
    // Mostly pass so auctions end quickly; sometimes someone bids the minimum.
    if (bids.length > 0 && rng.int(100) < 25) return pick(bids, rng);
    const passes = options.filter((a) => a.type === 'AUCTION_PASS');
    return passes.length > 0 ? pick(passes, rng) : { type: 'END_AUCTION', playerId: cur.id };
  }

  const actor: PlayerId = ph.kind === 'DEBT' ? s.debtQueue[0].debtorId : cur.id;
  const legal = getLegalActions(s, actor);
  const of = (t: Action['type']) => legal.filter((a) => a.type === t);
  const player = s.players.find((p) => p.id === actor)!;

  if (ph.kind === 'DEBT') {
    const sells = of('SELL_BUILDING');
    if (sells.length) return pick(sells, rng);
    const mortgages = of('MORTGAGE');
    if (mortgages.length) return pick(mortgages, rng);
    return of('DECLARE_BANKRUPTCY')[0];
  }
  if (ph.kind === 'AWAIT_BUY') {
    const price = (getTile(ph.tileId) as OwnableTile).price;
    const buy = of('BUY')[0];
    if (buy && (player.cash - price >= 200 || rng.int(100) < 40)) return buy;
    return of('PASS_BUY')[0];
  }

  // AWAIT_ROLL / AWAIT_END: some property management, occasionally odd moves to exercise edge paths.
  const roll = rng.int(100);
  if (player.cash > 600 && roll < 40) {
    const builds = of('BUILD');
    if (builds.length) return pick(builds, rng);
  }
  if (player.cash > 500 && roll < 60) {
    const un = of('UNMORTGAGE');
    if (un.length) return pick(un, rng);
  }
  if (roll >= 97) {
    const odd = [...of('SELL_BUILDING'), ...of('MORTGAGE')];
    if (odd.length) return pick(odd, rng);
  }
  if (ph.kind === 'AWAIT_ROLL' && player.inJail && roll < 30) {
    const out = [...of('PAY_BAIL'), ...of('USE_JAIL_CARD')];
    if (out.length) return pick(out, rng);
  }
  return ph.kind === 'AWAIT_ROLL' ? of('ROLL_DICE')[0] : of('END_TURN')[0];
}

export function playRandomGame(
  seed: number,
  opts: { players?: number; maxSteps?: number; houseRules?: Partial<HouseRules>; trackStats?: boolean } = {},
): SimResult {
  const rng = createRng(seed);
  const n = opts.players ?? 4;
  const { state: initial } = createGame(
    {
      players: Array.from({ length: n }, (_, i) => ({
        id: `p${i + 1}`,
        name: `P${i + 1}`,
        tokenId: 'auto',
        color: '#888888',
      })),
      houseRules: opts.houseRules,
    },
    rng,
  );

  let state = initial;
  const violations: string[] = [];
  const actionCounts: Record<string, number> = {};
  const maxSteps = opts.maxSteps ?? 20000;
  let steps = 0;

  while (state.phase.kind !== 'GAME_OVER' && steps < maxSteps && violations.length === 0) {
    const action = chooseAction(state, rng);
    const result = reduce(state, action, rng, { trackStats: opts.trackStats });
    if (result.error) {
      violations.push(`Step ${steps}: legal action ${JSON.stringify(action)} was rejected: ${result.error}`);
      break;
    }
    state = result.state;
    actionCounts[action.type] = (actionCounts[action.type] ?? 0) + 1;
    steps += 1;
    for (const v of checkInvariants(state)) violations.push(`Step ${steps} after ${action.type}: ${v}`);
  }
  return { state, steps, finished: state.phase.kind === 'GAME_OVER', violations, actionCounts };
}
