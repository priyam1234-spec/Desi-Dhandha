import { useState } from 'react';
import { DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import type { GameOverResult, GameState, PlayerId } from '../engine/types.ts';
import { Z_INDEX } from '../render3d/overlapLayout.ts';
import { NetWorthChart } from './NetWorthChart.tsx';
import {
  computeAwards,
  displayName,
  gameOverReasonDetail,
  gameOverReasonText,
  winnerTitle,
} from './results.ts';
import { shareOrDownloadResult } from './shareCard.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((token) => [token.id, token.emoji]));

function AwardNames({ state, ids, viewerId }: { state: GameState; ids: PlayerId[]; viewerId: PlayerId }) {
  return (
    <>
      {ids.map((id, index) => {
        const player = state.players.find((entry) => entry.id === id);
        return (
          <span key={id}>
            {index > 0 ? ' & ' : ''}
            <span className="font-semibold text-white/90">{displayName(state, id, viewerId)}</span>
            {player ? ` ${TOKEN_EMOJI[player.tokenId] ?? ''}` : ''}
          </span>
        );
      })}
    </>
  );
}

export function GameResults({
  state,
  result,
  viewerId,
  online,
  spectator,
  onRematch,
  onPlayAgain,
  onLeave,
  onViewBoard,
}: {
  state: GameState;
  result: GameOverResult;
  viewerId: PlayerId;
  online: boolean;
  spectator: boolean;
  onRematch?: () => void;
  onPlayAgain?: () => void;
  onLeave: () => void;
  onViewBoard: () => void;
}) {
  const [sharing, setSharing] = useState<'idle' | 'working' | 'shared' | 'downloaded' | 'error'>('idle');
  const winners = result.winnerIds
    .map((id) => state.players.find((player) => player.id === id))
    .filter((player): player is NonNullable<typeof player> => Boolean(player));
  const awards = computeAwards(state, result.standings);
  const title = winnerTitle(state, result, viewerId);
  const detail = gameOverReasonDetail(result.reason);
  const waitingForHost = online && (spectator || !onRematch);

  const share = async () => {
    setSharing('working');
    try {
      const outcome = await shareOrDownloadResult(state, result);
      if (outcome === 'cancelled') setSharing('idle');
      else setSharing(outcome);
    } catch {
      setSharing('error');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Final results"
      className="fixed inset-0 flex flex-col bg-[#05050a]/45"
      style={{ zIndex: Z_INDEX.modal }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="animate-modal-in mx-auto w-full max-w-3xl space-y-3 px-2 pb-4 pt-3 sm:px-4 sm:py-4">
          <div className="panel-opaque overflow-hidden p-4 sm:p-6">
            <div className="text-center">
              <div className="flex justify-center gap-1 text-4xl sm:text-5xl">
                {winners.length > 0 ? (
                  winners.map((player) => (
                    <span key={player.id} aria-hidden="true">
                      {TOKEN_EMOJI[player.tokenId] ?? '🏆'}
                    </span>
                  ))
                ) : (
                  <span aria-hidden="true">🏆</span>
                )}
              </div>
              <h2 className="mt-2 font-display text-2xl font-extrabold leading-tight text-gold sm:text-4xl">{title}</h2>
              <p className="mt-1 text-sm font-semibold text-white/75">{gameOverReasonText(result.reason)}</p>
              {detail ? <p className="mt-0.5 text-xs text-white/50">{detail}</p> : null}
            </div>
          </div>

          <section className="panel-opaque p-3 sm:p-4" aria-labelledby="final-standings-title">
            <div className="flex items-end justify-between gap-2">
              <div>
                <h3 id="final-standings-title" className="text-[11px] font-bold uppercase tracking-widest text-white/45">
                  Final standings
                </h3>
                <p className="text-[11px] text-white/40">Net worth, cash, properties and buildings</p>
              </div>
              {result.standings.length > 3 ? <span className="text-[10px] text-white/40">Top {result.standings.length}</span> : null}
            </div>

            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-0 table-fixed text-left text-[11px] sm:text-sm">
                <thead className="text-[9px] uppercase tracking-wider text-white/35 sm:text-[10px]">
                  <tr>
                    <th className="w-7 pb-1 text-right font-semibold">#</th>
                    <th className="pb-1 pl-1 font-semibold">Player</th>
                    <th className="w-16 pb-1 text-right font-semibold sm:w-20">Net</th>
                    <th className="w-14 pb-1 text-right font-semibold sm:w-20">Cash</th>
                    <th className="w-9 pb-1 text-right font-semibold" title="Properties">
                      Props
                    </th>
                    <th className="w-9 pb-1 text-right font-semibold" title="Buildings">
                      Bldgs
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {result.standings.map((standing) => {
                    const player = state.players.find((entry) => entry.id === standing.playerId);
                    return (
                      <tr key={standing.playerId} className={standing.eliminated ? 'text-white/40' : 'text-white/85'}>
                        <td className="py-1.5 text-right font-bold tabular-nums text-white/55">{standing.rank}</td>
                        <td className="min-w-0 py-1.5 pl-1">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {player ? (
                              <span
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs"
                                style={{ backgroundColor: `${player.color}33`, border: `1px solid ${player.color}` }}
                                aria-hidden="true"
                              >
                                {TOKEN_EMOJI[player.tokenId] ?? '●'}
                              </span>
                            ) : null}
                            <span className="min-w-0 whitespace-normal break-words leading-tight">
                              {player ? displayName(state, player.id, viewerId) : 'Player'}
                              {standing.eliminated ? ' · eliminated' : ''}
                            </span>
                          </span>
                        </td>
                        <td className="py-1.5 text-right font-bold tabular-nums text-emerald-300">{formatMoney(standing.netWorth)}</td>
                        <td className="py-1.5 text-right tabular-nums text-white/70">{formatMoney(standing.cash)}</td>
                        <td className="py-1.5 text-right tabular-nums text-white/70">{standing.propertyCount}</td>
                        <td className="py-1.5 text-right tabular-nums text-white/70">{standing.buildingCount}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {awards.length > 0 ? (
            <section className="grid grid-cols-3 gap-2" aria-label="Fun awards">
              {awards.map((award) => (
                <div key={award.id} className="panel-opaque min-w-0 p-2">
                  <div className="text-[9px] font-bold uppercase leading-tight tracking-wider text-white/40 sm:text-[10px]">
                    <span aria-hidden="true">{award.emoji}</span> {award.title}
                  </div>
                  <div className="mt-0.5 text-xs leading-tight text-white/75 sm:text-sm">
                    <AwardNames state={state} ids={award.playerIds} viewerId={viewerId} />
                  </div>
                  <div className="text-[10px] leading-tight text-white/45">{award.detail}</div>
                </div>
              ))}
            </section>
          ) : null}

          <section className="panel-opaque p-3 sm:p-4" aria-labelledby="net-worth-title">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h3 id="net-worth-title" className="text-[11px] font-bold uppercase tracking-widest text-white/45">
                Net worth by round
              </h3>
              <span className="text-[10px] text-white/35">One snapshot per completed round</span>
            </div>
            <div className="mt-2">
              <NetWorthChart state={state} viewerId={viewerId} />
            </div>
          </section>
        </div>
      </div>

      <footer className="shrink-0 border-t border-white/10 bg-[#05050a]/60 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-md sm:px-4">
        <div className="mx-auto w-full max-w-3xl space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="btn-primary w-full text-sm"
              onClick={() => void share()}
              disabled={sharing === 'working'}
            >
              {sharing === 'working'
                ? 'Preparing card…'
                : sharing === 'shared'
                  ? 'Shared!'
                  : sharing === 'downloaded'
                    ? 'Downloaded!'
                    : sharing === 'error'
                      ? 'Could not share — try again'
                      : 'Share result'}
            </button>
            {waitingForHost ? (
              <p className="flex items-center justify-center rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-center text-sm text-white/60">
                Waiting for host…
              </p>
            ) : online ? (
              <button type="button" className="btn-primary w-full text-sm" onClick={onRematch}>
                Rematch
              </button>
            ) : (
              <button type="button" className="btn-primary w-full text-sm" onClick={onPlayAgain}>
                Play again
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-ghost w-full text-xs" onClick={onViewBoard}>
              View board
            </button>
            <button type="button" className="btn-ghost w-full text-xs" onClick={onLeave}>
              Leave
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
