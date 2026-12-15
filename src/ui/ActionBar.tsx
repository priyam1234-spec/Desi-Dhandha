import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AUCTION_MIN_INCREMENT, formatMoney, getTile } from '../data/boardData.ts';
import type { OwnableTile } from '../data/boardData.ts';
import { jailBailFor } from '../engine/chaos.ts';
import { getLegalActions } from '../engine/legal.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { BuyDeedCard } from './BuyDeedCard.tsx';
import { tileColor } from './DeedPreview.tsx';
import { AUCTION_TIMER_URGENT_MS, bidDisabledReason, minimumNextBid, quickBidOptions, syncBidAmount } from './auctionBid.ts';
import { MyProperties } from './MyProperties.tsx';
import { useReducedMotion } from './motion.ts';
import { displayRemainingMs } from './turnTimer.ts';
import { playSound } from '../utils/soundEffects.ts';
import { TurnTimerCountdown } from './TurnTimerCountdown.tsx';
import type { TurnTimerView } from './turnTimer.ts';

/**
 * Thin auction-timer progress bar (rooms only). The deadline itself is
 * server-side (server/index.ts scheduleAuctionTimer) and is not in game
 * state, so this counts down locally from `auctionTimerSec`, resetting on
 * every bid/pass — an estimate, labelled in seconds.
 */
function AuctionTimer({ totalSec, resetKey }: { totalSec: number; resetKey: string }) {
  const [left, setLeft] = useState(totalSec);
  useEffect(() => {
    setLeft(totalSec);
  }, [resetKey, totalSec]);
  useEffect(() => {
    if (totalSec <= 0) return;
    const t = window.setInterval(() => setLeft((l) => Math.max(0, l - 0.25)), 250);
    return () => window.clearInterval(t);
  }, [totalSec]);
  if (totalSec <= 0) return null;
  const pct = Math.max(0, Math.min(100, (left / totalSec) * 100));
  return (
    <div className="mt-1 flex items-center gap-2" aria-label={`Auction ends in ${Math.ceil(left)} seconds`}>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-gold transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="shrink-0 text-[10px] tabular-nums text-white/60">{Math.ceil(left)}s</span>
    </div>
  );
}

/**
 * Visible auction countdown driven by the SERVER-sent deadline (skew-corrected
 * via turnTimer.ts), so it resets exactly when a new bid lands. The last 5s are
 * urgent: ⏰ icon + bold red text (never colour alone); no pulse under reduced
 * motion. `tickSound` instances (the viewer who may bid) play one tick at the
 * 5s mark; playSound honours the persisted mute.
 */
function AuctionDeadlineTimer({
  view,
  totalSec,
  tickSound = false,
}: {
  view: TurnTimerView;
  totalSec: number;
  tickSound?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const reducedMotion = useReducedMotion();
  const prevRemainingRef = useRef<number | null>(null);
  const atMs = view.deadline.atMs;
  const receivedAt = view.receivedAt;

  useEffect(() => {
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [atMs, receivedAt]);

  const remaining = displayRemainingMs(view, now);

  useEffect(() => {
    if (!tickSound) return;
    const prev = prevRemainingRef.current;
    if (prev !== null && prev > AUCTION_TIMER_URGENT_MS && remaining <= AUCTION_TIMER_URGENT_MS && remaining > 0) {
      playSound('tick');
    }
    prevRemainingRef.current = remaining;
  }, [tickSound, remaining]);

  const secs = Math.max(0, Math.ceil(remaining / 1000));
  const totalMs = totalSec * 1000;
  const pct = totalMs > 0 ? Math.max(0, Math.min(100, (remaining / totalMs) * 100)) : 0;
  const urgent = remaining <= AUCTION_TIMER_URGENT_MS && remaining > 0;

  return (
    <div
      role="timer"
      aria-label={`Auction ends in ${secs} seconds${urgent ? ' — hurry' : ''}`}
      className={`mt-1 flex items-center gap-2 ${urgent ? 'font-bold text-red-300' : 'text-white/60'}`}
    >
      <span aria-hidden="true" className={`shrink-0 text-xs ${urgent && !reducedMotion ? 'animate-pulse' : ''}`}>
        {urgent ? '⏰' : '⏳'}
      </span>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full ${urgent ? 'bg-red-400' : 'bg-gold'}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 text-[10px] tabular-nums">{urgent ? `Hurry — ${secs}s` : `${secs}s`}</span>
    </div>
  );
}

export function AuctionPanel({
  state,
  viewerId,
  allowAll,
  dispatch,
  locked = false,
  showDeed = false,
  deedExpandedDefault = false,
  auctionTimer = null,
}: {
  state: GameState;
  viewerId: PlayerId;
  allowAll: boolean;
  dispatch: (a: Action) => void;
  locked?: boolean;
  /** Show the auctioned tile's deed in a collapsible block above the bid controls. */
  showDeed?: boolean;
  /** Expand the deed block by default (wide >=1440px viewports); user toggle wins. */
  deedExpandedDefault?: boolean;
  /** Server-sent auction deadline (online only); null falls back to the local estimate. */
  auctionTimer?: TurnTimerView | null;
}) {
  const au = state.auction!;
  const min = minimumNextBid(au);
  const [amount, setAmount] = useState<number>(() => minimumNextBid(au));
  const focusedRef = useRef(false);
  const amountRef = useRef(amount);
  amountRef.current = amount;
  const prevMinRef = useRef(min);
  useEffect(() => {
    const synced = syncBidAmount(amountRef.current, prevMinRef.current, min, focusedRef.current);
    prevMinRef.current = min;
    if (synced !== amountRef.current) setAmount(synced);
  }, [min]);

  const tile = getTile(au.tileId);
  const accent = tileColor(tile) ?? 'var(--gold)';
  const bidders = state.players.filter((p) => !p.bankrupt);
  const viewer = state.players.find((p) => p.id === viewerId);
  const actionPlayers = allowAll ? bidders : bidders.filter((p) => p.id === viewerId);
  const eligible = actionPlayers.filter(
    (p) => !au.passed.includes(p.id) && p.id !== au.highBidderId,
  );
  const primary = eligible.find((p) => p.id === viewerId) ?? eligible[0] ?? viewer ?? actionPlayers[0];
  // Hotseat (allowAll): the pinned row bids for the selected bidder — click a
  // bidder row to switch (defaults to the viewer / first eligible player).
  const [selectedActorId, setSelectedActorId] = useState<PlayerId | null>(null);
  const actor =
    eligible.find((p) => p.id === selectedActorId) ?? primary;
  // Deed block: collapsed to one line by default below 1440px, expanded on
  // wider screens; a manual toggle overrides until the tile changes.
  const [deedOverride, setDeedOverride] = useState<boolean | null>(null);
  useEffect(() => {
    setDeedOverride(null);
  }, [au.tileId]);
  const deedExpanded = deedOverride ?? deedExpandedDefault;
  const reasonFor = (p: (typeof bidders)[number]) =>
    bidDisabledReason({
      amount: Math.floor(amount),
      min,
      cash: p.cash,
      passed: au.passed.includes(p.id),
      isHighBidder: au.highBidderId === p.id,
      bankrupt: p.bankrupt,
    });
  const actorReason = actor ? reasonFor(actor) : 'Waiting for bids';

  const submitBid = (playerId: PlayerId) => {
    const p = state.players.find((x) => x.id === playerId);
    if (!p || locked || reasonFor(p) !== null) return;
    dispatch({ type: 'BID', playerId, amount: Math.floor(amount) });
  };
  const passBid = (playerId: PlayerId) => {
    if (locked || au.passed.includes(playerId) || au.highBidderId === playerId) return;
    dispatch({ type: 'AUCTION_PASS', playerId });
  };

  return (
    <div className="panel-opaque flex min-h-0 flex-1 flex-col p-3 text-xs">
      <div className="shrink-0 px-2 pt-2">
        <div className="h-1 rounded-full" style={{ background: accent }} aria-hidden="true" />
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <div className="font-bold text-gold">Auction: {tile.name}</div>
        </div>
        <div className="text-white/60">
          High bid{' '}
          <span key={au.highBid} className="animate-pop inline-block font-semibold text-gold">
            {formatMoney(au.highBid)}
          </span>{' '}
          by {au.highBidderId ? state.players.find((p) => p.id === au.highBidderId)?.name : '—'}
        </div>
        <div className="text-white/60">Minimum next bid {formatMoney(min)}</div>
        {!allowAll &&
          (auctionTimer ? (
            <AuctionDeadlineTimer
              view={auctionTimer}
              totalSec={state.houseRules.auctionTimerSec}
              tickSound={actor?.id === viewerId}
            />
          ) : (
            <AuctionTimer
              totalSec={state.houseRules.auctionTimerSec}
              resetKey={`${au.tileId}:${au.highBid}:${au.highBidderId ?? ''}:${au.passed.join(',')}`}
            />
          ))}
      </div>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-1.5">
        {bidders.map((p) => {
          const passed = au.passed.includes(p.id);
          const isHigh = au.highBidderId === p.id;
          const isActor = actor?.id === p.id;
          const selectable = allowAll && !passed && !isHigh && !p.bankrupt;
          const rowContent = (
            <>
              <span className="truncate">
                <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: p.color }} />
                {p.name}
                {p.id === viewerId && !p.isBot ? ' (you)' : ''} · {formatMoney(p.cash)}
                {allowAll && isActor && !passed && !isHigh ? ' · bidding' : ''}
              </span>
              <span className="shrink-0 text-white/50">{isHigh ? '👑 high' : passed ? 'passed' : ''}</span>
            </>
          );
          return selectable ? (
            <button
              key={p.id}
              type="button"
              aria-pressed={isActor}
              title={`Bid as ${p.name}`}
              onClick={() => setSelectedActorId(p.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left ${
                isActor ? 'bg-gold/20 ring-1 ring-gold/50' : 'bg-white/5 hover:bg-white/10'
              }`}
            >
              {rowContent}
            </button>
          ) : (
            <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1">
              {rowContent}
            </div>
          );
        })}
      </div>

      {showDeed && (
        <div className="shrink-0 px-2 pb-1">
          {deedExpanded ? (
            <div>
              <BuyDeedCard tileId={au.tileId} state={state} viewerId={viewerId} forceVisible hideCashAfter wide />
              <button
                type="button"
                aria-expanded={true}
                onClick={() => setDeedOverride(false)}
                className="mt-1 w-full text-center text-[11px] font-semibold text-white/60 hover:text-white/90"
              >
                Hide rent table ▴
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setDeedOverride(true)}
              className="flex w-full items-center justify-between gap-2 rounded-lg bg-white/5 px-2 py-1 text-left font-semibold text-white/80 hover:bg-white/10"
            >
              <span className="truncate">
                {tile.name} {'price' in tile ? formatMoney(tile.price) : ''} — rent table
              </span>
              <span aria-hidden="true" className="shrink-0">▾</span>
            </button>
          )}
        </div>
      )}

      <div className="shrink-0 border-t border-white/10 px-2 py-2">
        {actor && (
          <div className="mb-1 text-right text-[11px] text-white/60">
            {actor.id === viewerId
              ? `You have ${formatMoney(actor.cash)}`
              : `${actor.name} has ${formatMoney(actor.cash)}`}
          </div>
        )}
        {actorReason && <div className="mb-1 text-[11px] font-semibold text-amber-300">{actorReason}</div>}
        {actor ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="number"
              aria-label="Bid amount"
              value={amount || ''}
              min={min}
              step={AUCTION_MIN_INCREMENT}
              onChange={(e) => setAmount(Number(e.target.value))}
              onFocus={() => {
                focusedRef.current = true;
              }}
              onBlur={() => {
                focusedRef.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && actor) {
                  e.preventDefault();
                  submitBid(actor.id);
                }
              }}
              className="min-h-11 w-20 shrink-0 rounded-lg border border-white/20 bg-black/40 px-2 py-1 text-white"
            />
            <button
              type="button"
              className="btn-ghost min-h-11 !px-2"
              onClick={() => setAmount(min)}
            >
              Min
            </button>
            {quickBidOptions(au.highBid, actor.cash).map((option) => {
              const unaffordable = !option.affordable;
              return (
                <button
                  key={option.increment}
                  type="button"
                  className="btn-ghost min-h-11 !px-2"
                  disabled={locked || unaffordable || actorReason !== null}
                  aria-label={`Bid ${formatMoney(option.amount)}`}
                  title={
                    unaffordable
                      ? `${formatMoney(option.amount)} — you have ${formatMoney(actor.cash)}`
                      : `Bid ${formatMoney(option.amount)}`
                  }
                  onClick={() => setAmount(option.amount)}
                >
                  +{option.increment}
                </button>
              );
            })}
            <button
              type="button"
              className="btn-primary min-h-11 !px-3"
              disabled={locked || actorReason !== null}
              onClick={() => submitBid(actor.id)}
            >
              Bid
            </button>
            <button
              type="button"
              className="btn-ghost min-h-11 !px-3"
              disabled={locked || au.passed.includes(actor.id) || au.highBidderId === actor.id}
              onClick={() => passBid(actor.id)}
            >
              Pass
            </button>
            {allowAll && viewer && !viewer.bankrupt && (
              <button
                type="button"
                className="btn-ghost min-h-11 !px-2"
                disabled={locked}
                onClick={() => dispatch({ type: 'END_AUCTION', playerId: viewerId })}
              >
                End now
              </button>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-white/60">Waiting for bids</div>
        )}
      </div>
    </div>
  );
}

export function DebtPanel({
  state,
  viewerId,
  allowAll,
  dispatch,
  locked = false,
  embedded = false,
  turnTimer = null,
}: {
  state: GameState;
  viewerId: PlayerId;
  allowAll: boolean;
  dispatch: (a: Action) => void;
  locked?: boolean;
  /**
   * True when this panel is the only thing on screen (mobile bottom sheet):
   * the debtor's own property controls are embedded here, because the
   * property panel behind the sheet would otherwise be unreachable and the
   * debt unpayable. On desktop the wrapped HUD already shows them.
   */
  embedded?: boolean;
  /** AFK turn-timer view (online only); rendered for the debtor. */
  turnTimer?: TurnTimerView | null;
}) {
  const debtor = state.players.find((p) => p.id === state.debtQueue[0]?.debtorId);
  if (!debtor) return null;
  const canDebtAct = allowAll || debtor?.id === viewerId;
  const total = state.debtQueue[0].payments.reduce((n, p) => n + p.amount, 0);
  return (
    <div className="panel-opaque flex min-h-0 flex-1 flex-col gap-2 p-3 text-xs">
      <TurnTimerCountdown view={turnTimer} playerId={debtor.id} totalSec={state.houseRules.turnTimerSec} />
      <div className="shrink-0 font-bold text-red-300">
        {debtor.name} must raise {formatMoney(total)}
      </div>
      <div className="shrink-0 text-white/60">
        {embedded
          ? 'Sell buildings or mortgage below, then declare bankruptcy only if truly stuck.'
          : 'Sell buildings or mortgage in the property panel, then declare bankruptcy only if truly stuck.'}
      </div>
      {embedded && (
        <div className="flex min-h-0 flex-1 flex-col">
          <MyProperties state={state} viewerId={debtor.id} dispatch={dispatch} compact />
        </div>
      )}
      {canDebtAct && (
        <div className="mt-auto shrink-0">
          <button
            type="button"
            className="btn-danger min-h-11 w-full"
            disabled={locked}
            onClick={() => dispatch({ type: 'DECLARE_BANKRUPTCY', playerId: debtor.id })}
          >
            Declare bankruptcy
          </button>
        </div>
      )}
    </div>
  );
}

export function ActionBar({
  state,
  viewerId,
  allowAll,
  dispatch,
  locked = false,
  turnTimer = null,
  auctionTimer = null,
  auctionDeedInPanel = false,
  auctionDeedExpandedDefault = false,
}: {
  state: GameState;
  viewerId: PlayerId;
  allowAll: boolean;
  dispatch: (a: Action) => void;
  thinking: boolean;
  locked?: boolean;
  /** AFK turn-timer view (online only); countdown shows for whoever must act. */
  turnTimer?: TurnTimerView | null;
  /** Server-sent auction deadline (online only), passed through to the auction panel. */
  auctionTimer?: TurnTimerView | null;
  /** 3D centre panel: show the collapsible auction deed above the bid row. */
  auctionDeedInPanel?: boolean;
  /** Expand the auction deed by default on wide (>=1440px) viewports. */
  auctionDeedExpandedDefault?: boolean;
}) {
  const ph = state.phase;
  const current = state.players[state.currentIdx];
  const isCur = current.id === viewerId;
  const legal = useMemo(
    () => (state.players.some((p) => p.id === viewerId) ? getLegalActions(state, viewerId) : []),
    [state, viewerId],
  );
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
    return <AuctionPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatch} locked={locked} showDeed={auctionDeedInPanel} deedExpandedDefault={auctionDeedExpandedDefault} auctionTimer={auctionTimer} />;
  }

  if (ph.kind === 'DEBT') {
    return (
      <DebtPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatch} locked={locked} turnTimer={turnTimer} />
    );
  }

  // Countdown sits above the buttons: for the current player, the debtor
  // (handled above), or a trade recipient who must respond. The viewer's own
  // instance owns the 5s tick sound.
  const timerBar = (
    <TurnTimerCountdown view={turnTimer} playerId={viewerId} totalSec={state.houseRules.turnTimerSec} tickSound />
  );
  const wrap = (node: ReactNode) => (
    <div className="flex w-full flex-col items-center gap-1">
      {timerBar}
      {node}
    </div>
  );

  if (ph.kind === 'AWAIT_BUY') {
    const tile = getTile(ph.tileId) as OwnableTile;
    if (!canAct) return wrap(<div className={row} />);
    return wrap(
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
      </div>,
    );
  }

  if (ph.kind === 'AWAIT_ROLL') {
    if (!canAct) return wrap(<div className={row} />);
    return wrap(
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
            Pay bail {formatMoney(jailBailFor(state))}
          </button>
        )}
        {current.inJail && has('USE_JAIL_CARD') && (
          <button className={secondary} disabled={locked} onClick={() => dispatch({ type: 'USE_JAIL_CARD', playerId: current.id })}>
            Use Thana card
          </button>
        )}
      </div>,
    );
  }

  if (ph.kind === 'AWAIT_END') {
    if (!canAct) return wrap(<div className={row} />);
    return wrap(
      <div className={row}>
        <button
          className={primary}
          disabled={locked || !has('END_TURN')}
          onClick={() => dispatch({ type: 'END_TURN', playerId: current.id })}
        >
          End turn ➡️
          {hint}
        </button>
      </div>,
    );
  }

  return wrap(<div className={row} />);
}
