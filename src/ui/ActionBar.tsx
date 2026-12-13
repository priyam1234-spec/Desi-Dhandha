import { useMemo, useState } from 'react';
import { AUCTION_MIN_INCREMENT, AUCTION_START_BID, JAIL_BAIL, formatMoney, getTile } from '../data/boardData.ts';
import type { OwnableTile } from '../data/boardData.ts';
import { getLegalActions } from '../engine/legal.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { BuyDeedCard } from './BuyDeedCard.tsx';

function minBidFor(state: GameState): number {
  const au = state.auction;
  if (!au) return AUCTION_START_BID;
  return au.highBidderId ? au.highBid + AUCTION_MIN_INCREMENT : AUCTION_START_BID;
}

function AuctionPanel({
  state,
  viewerId,
  allowAll,
  dispatch,
}: {
  state: GameState;
  viewerId: PlayerId;
  allowAll: boolean;
  dispatch: (a: Action) => void;
}) {
  const au = state.auction!;
  const [amount, setAmount] = useState<number>(minBidFor(state));
  const min = minBidFor(state);
  const tile = getTile(au.tileId);
  const bidders = state.players.filter((p) => !p.bankrupt);
  const viewers = allowAll ? bidders : bidders.filter((p) => p.id === viewerId);

  const submitBid = (playerId: PlayerId) => {
    dispatch({ type: 'BID', playerId, amount: Math.max(min, Math.floor(amount || min)) });
  };

  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="font-bold text-gold">Auction: {tile.name}</div>
      <div className="text-white/60">
        High bid{' '}
        <span key={au.highBid} className="animate-pop inline-block font-semibold text-gold">
          {formatMoney(au.highBid)}
        </span>{' '}
        by {au.highBidderId ? state.players.find((p) => p.id === au.highBidderId)?.name : '—'} · min raise {formatMoney(min)}
      </div>
      <div className="flex items-center gap-1">
        <input
          type="number"
          value={amount}
          min={min}
          step={AUCTION_MIN_INCREMENT}
          onChange={(e) => setAmount(Number(e.target.value))}
          className="w-20 rounded-lg border border-white/20 bg-black/40 px-2 py-1 text-white"
        />
        <button className="btn-ghost !px-2 !py-1" onClick={() => setAmount(min)}>
          Min
        </button>
        <button className="btn-ghost !px-2 !py-1" onClick={() => setAmount(min + 50)}>
          +50
        </button>
      </div>
      <div className="max-h-32 space-y-1 overflow-y-auto">
        {viewers.map((p) => {
          const passed = au.passed.includes(p.id);
          const isHigh = au.highBidderId === p.id;
          const legal = getLegalActions(state, p.id);
          const canBid = legal.some((a) => a.type === 'BID');
          return (
            <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1">
              <span className="truncate">
                <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
                {p.name} · {formatMoney(p.cash)}
                {isHigh ? ' 👑' : passed ? ' (passed)' : ''}
              </span>
              {!passed && !isHigh && (
                <span className="flex shrink-0 gap-1">
                  <button className="btn-primary !px-2 !py-1" disabled={!canBid} onClick={() => submitBid(p.id)}>
                    Bid
                  </button>
                  <button className="btn-ghost !px-2 !py-1" onClick={() => dispatch({ type: 'AUCTION_PASS', playerId: p.id })}>
                    Pass
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <button className="btn-ghost self-end !py-1 text-[11px]" onClick={() => dispatch({ type: 'END_AUCTION', playerId: viewerId })}>
        End auction now
      </button>
    </div>
  );
}

export function ActionBar({
  state,
  viewerId,
  allowAll,
  dispatch,
  locked = false,
}: {
  state: GameState;
  viewerId: PlayerId;
  allowAll: boolean;
  dispatch: (a: Action) => void;
  thinking: boolean;
  locked?: boolean;
}) {
  const ph = state.phase;
  const current = state.players[state.currentIdx];
  const viewer = state.players.find((p) => p.id === viewerId);
  const isCur = current.id === viewerId;
  const legal = useMemo(() => (viewer ? getLegalActions(state, viewerId) : []), [state, viewerId]);
  const has = (t: Action['type']) => legal.some((a) => a.type === t);
  const canAct = isCur && (allowAll || viewerId === current.id);

  const row = 'flex min-h-[52px] w-full flex-wrap items-center justify-center gap-2';
  const primary = `btn-primary w-full max-w-[220px]${isCur ? ' primary-pulse' : ''}`;
  const secondary = 'btn-ghost !py-2';
  const hint = (
    <kbd
      aria-hidden="true"
      className="ml-2 hidden rounded border border-black/30 px-1 py-px text-[9px] font-bold uppercase tracking-wider opacity-60 lg:inline-block"
    >
      Space
    </kbd>
  );

  if (ph.kind === 'GAME_OVER') return <div className={row} />;

  if (ph.kind === 'AUCTION') {
    return <AuctionPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatch} />;
  }

  if (ph.kind === 'DEBT') {
    const debtor = state.players.find((p) => p.id === state.debtQueue[0]?.debtorId);
    const canDebtAct = allowAll || debtor?.id === viewerId;
    if (!debtor) return null;
    return (
      <div className="space-y-2 text-xs">
        <div className="font-bold text-red-300">
          {debtor.name} must raise {formatMoney(state.debtQueue[0].payments.reduce((n, p) => n + p.amount, 0))}
        </div>
        <div className="text-white/60">Sell buildings or mortgage in the property panel, then declare bankruptcy only if truly stuck.</div>
        {canDebtAct && (
          <button className="btn-danger w-full" onClick={() => dispatch({ type: 'DECLARE_BANKRUPTCY', playerId: debtor.id })}>
            Declare bankruptcy
          </button>
        )}
      </div>
    );
  }

  if (ph.kind === 'AWAIT_BUY') {
    const tile = getTile(ph.tileId) as OwnableTile;
    if (!canAct) return <div className={row} />;
    return (
      <div className="flex w-full flex-col items-center gap-2">
        <div className={row}>
          <button
            className={primary}
            disabled={locked || !has('BUY')}
            onClick={() => dispatch({ type: 'BUY', playerId: current.id })}
          >
            Buy {formatMoney(tile.price)}
            {hint}
          </button>
          <button className={secondary} disabled={locked} onClick={() => dispatch({ type: 'PASS_BUY', playerId: current.id })}>
            Pass → Auction
          </button>
        </div>
        <BuyDeedCard tileId={ph.tileId} state={state} viewerId={viewerId} />
      </div>
    );
  }

  if (ph.kind === 'AWAIT_ROLL') {
    if (!canAct) return <div className={row} />;
    return (
      <div className={row}>
        <button
          className={primary}
          disabled={locked || !has('ROLL_DICE')}
          onClick={() => dispatch({ type: 'ROLL_DICE', playerId: current.id })}
        >
          🎲 Roll dice
          {hint}
        </button>
        {current.inJail && has('PAY_BAIL') && (
          <button className={secondary} disabled={locked} onClick={() => dispatch({ type: 'PAY_BAIL', playerId: current.id })}>
            Pay bail {formatMoney(JAIL_BAIL)}
          </button>
        )}
        {current.inJail && has('USE_JAIL_CARD') && (
          <button className={secondary} disabled={locked} onClick={() => dispatch({ type: 'USE_JAIL_CARD', playerId: current.id })}>
            Use jail card
          </button>
        )}
      </div>
    );
  }

  if (ph.kind === 'AWAIT_END') {
    if (!canAct) return <div className={row} />;
    return (
      <div className={row}>
        <button
          className={primary}
          disabled={locked || !has('END_TURN')}
          onClick={() => dispatch({ type: 'END_TURN', playerId: current.id })}
        >
          End turn ➡️
          {hint}
        </button>
      </div>
    );
  }

  return <div className={row} />;
}
