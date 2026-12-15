import { DESI_TOKENS } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import { OWNABLE_TILE_IDS } from '../engine/rent.ts';
import type { GameState, PlayerId } from '../engine/types.ts';
import { AnimatedCash } from './AnimatedCash.tsx';
import { TurnTimerCountdown } from './TurnTimerCountdown.tsx';
import type { TurnTimerView } from './turnTimer.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

export function PlayerPanel({
  state,
  viewerId,
  onOpen,
  turnTimer = null,
}: {
  state: GameState;
  viewerId: PlayerId;
  onOpen: (id: PlayerId) => void;
  /** AFK turn-timer view (online only); the timed player's row shows the countdown. */
  turnTimer?: TurnTimerView | null;
}) {
  const order = state.players;

  return (
    <div className="panel flex flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-bold uppercase tracking-widest text-white/40">Players</div>
        <div className="flex items-center gap-2 text-[10px] text-white/40">
          <span>
            {state.houseRules.roundLimit !== null ? (
              <>
                Round <span className="font-bold text-white">{state.round}</span> of{' '}
                {state.houseRules.roundLimit}
              </>
            ) : (
              <>
                Turn <span className="font-bold text-white">{state.turnNumber}</span>
              </>
            )}
          </span>
          <span>🏠 {state.houseSupply}</span>
          <span>🏨 {state.hotelSupply}</span>
        </div>
      </div>

      <div className="flex max-h-[42dvh] flex-col gap-1 overflow-y-auto overscroll-contain pr-1 lg:max-h-[36dvh]">
        {order.map((p) => {
          const owned = OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === p.id).length;
          const turnIdx = order.findIndex((x) => x.id === p.id);
          const isTurn = state.players[state.currentIdx].id === p.id;
          const showYou = p.id === viewerId && !p.isBot && p.name.trim().toLowerCase() !== 'you';
          const isSelf = p.id === viewerId;
          const rowClass = `rounded-xl border px-2 py-2 text-left ${
            isTurn ? 'pulse-ring border-gold/70 bg-gold/10' : 'border-white/10 bg-black/20'
          } ${p.bankrupt ? 'opacity-40' : ''} ${
            isSelf ? 'cursor-default' : 'transition duration-200 hover:-translate-y-0.5 hover:bg-white/10 active:scale-[0.98]'
          }`;
          const row = (
            <>
              <div className="flex items-center justify-between gap-1">
                <span className="flex min-w-0 items-center gap-1">
                  <span className="text-lg">{TOKEN_EMOJI[p.tokenId] ?? '🔘'}</span>
                  <span className="truncate text-sm font-semibold" style={{ color: p.color }} title={`${p.name} (${colorName(p.color)})`}>
                    {p.name}
                    {showYou ? ' (you)' : ''}
                  </span>
                </span>
                <span className="text-[10px] text-white/40">#{turnIdx + 1}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs">
                <AnimatedCash value={p.cash} className="font-bold text-gold" />
                <span className="text-white/50">
                  {owned} prop{owned !== 1 ? 's' : ''}{p.inJail ? ' · 🚔' : ''}
                  {p.bankrupt ? ' · OUT' : ''}
                </span>
              </div>
              <div className="h-1 w-full bg-black/30 rounded-full overflow-hidden">
                <div className="h-full" style={{ width: '100%', background: p.color }} />
              </div>
              <TurnTimerCountdown view={turnTimer} playerId={p.id} totalSec={state.houseRules.turnTimerSec} />
              <div className="mt-1 flex gap-[2px]">
                {OWNABLE_TILE_IDS.filter((id) => state.props[id].ownerId === p.id)
                  .slice(0, 12)
                  .map((id) => (
                    <span
                      key={id}
                      className="animate-pop h-1.5 w-1.5 rounded-full"
                      style={{ background: state.props[id].mortgaged ? '#666' : p.color }}
                    />
                  ))}
              </div>
            </>
          );
          return isSelf ? (
            <div key={p.id} className={rowClass} aria-label={`${p.name} (you)`}>
              {row}
            </div>
          ) : (
            <button key={p.id} onClick={() => onOpen(p.id)} className={rowClass}>
              {row}
            </button>
          );
        })}
      </div>
    </div>
  );
}