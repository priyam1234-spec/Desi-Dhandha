import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { DESI_TOKENS, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import type { Action, GameState, PlayerId } from '../engine/types.ts';
import { isMuted, playSound, queueSound, setMuted } from '../utils/soundEffects.ts';
import { ActivityFeed, TONE } from './ActivityFeed.tsx';
import { ActionBar } from './ActionBar.tsx';
import { CardDrawModal } from './CardDrawModal.tsx';
import { DeedPreview } from './DeedPreview.tsx';
import { Dice } from './Dice.tsx';
import { GameBoard } from './GameBoard.tsx';
import { OpponentDrawer } from './OpponentDrawer.tsx';
import { PlayerPanel } from './PlayerPanel.tsx';
import { TradeOfferPanel } from './TradeOfferPanel.tsx';
import { MyProperties } from './MyProperties.tsx';
import type { FeedEntry } from './eventText.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

function EventToast({ feed }: { feed: FeedEntry[] }) {
  const latest = feed[feed.length - 1];
  if (!latest) return null;
  return (
    <div className="w-full max-w-[300px] text-center">
      <div
        key={latest.id}
        className={`event-toast inline-block rounded-full border border-white/15 bg-black/75 px-3 py-1 text-xs font-semibold shadow-lg backdrop-blur ${TONE[latest.tone]}`}
      >
        {latest.text}
      </div>
    </div>
  );
}

function TileList({ state, onSelect }: { state: GameState; onSelect: (id: number) => void }) {
  return (
    <div className="panel max-h-[70vh] w-full overflow-y-auto p-2 text-xs">
      {Array.from({ length: 40 }, (_, id) => {
        const tile = getTile(id);
        const ps = state.props[id];
        const owner = ps?.ownerId ? state.players.find((p) => p.id === ps.ownerId) : null;
        return (
          <button
            key={id}
            onClick={() => onSelect(id)}
            className="flex w-full items-center justify-between gap-2 border-b border-white/5 px-1 py-1 text-left hover:bg-white/5"
          >
            <span className="flex min-w-0 items-center gap-1">
              <span className="w-4 text-right text-white/30">{id}</span>
              <span className="truncate">{tile.name}</span>
              {ps?.buildings === 5 && <span>🏨</span>}
              {ps?.buildings && ps.buildings < 5 ? <span>🏠{ps.buildings}</span> : null}
              {ps?.mortgaged && <span className="text-amber-300">M</span>}
            </span>
            <span className="flex shrink-0 items-center gap-1 text-white/50">
              {isOwnable(tile) && <span>{formatMoney(tile.price)}</span>}
              {owner && <span className="inline-block h-2 w-2 rounded-full" style={{ background: owner.color }} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function GameScreen({
  state,
  feed,
  error,
  dispatch,
  thinking,
  viewerId,
  allowAll,
  title,
  onExit,
  reactions,
  onReact,
  spectator = false,
  spectatorCount = 0,
  banner,
}: {
  state: GameState;
  feed: FeedEntry[];
  error: string | null;
  dispatch: (a: Action) => void;
  thinking: boolean;
  viewerId: PlayerId;
  allowAll: boolean;
  title: string;
  onExit: () => void;
  reactions?: Array<{ id: number; playerId: string; emoji: string }>;
  onReact?: (emoji: string) => void;
  /** Watching only: no HUD, no action buttons. */
  spectator?: boolean;
  spectatorCount?: number;
  /** Shown under the header (connection / away notices). */
  banner?: ReactNode;
}) {
  const [heatmap, setHeatmap] = useState(false);
  const [listView, setListView] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [opponentId, setOpponentId] = useState<PlayerId | null>(null);
  const [activeCard, setActiveCard] = useState<FeedEntry | null>(null);
  const lastCardId = useRef<number | null>(null);

  useEffect(() => {
    const card = [...feed].reverse().find((entry) => entry.card);
    if (card && card.id !== lastCardId.current) {
      lastCardId.current = card.id;
      setActiveCard(card);
    }
  }, [feed]);

  const closeCard = useCallback(() => setActiveCard(null), []);

  // Sound effects: play a sound for each new feed entry (works for local, bots and online opponents)
  const lastSoundId = useRef<number | null>(null);
  useEffect(() => {
    const last = feed[feed.length - 1];
    if (lastSoundId.current === null) {
      // first run: don't replay history
      lastSoundId.current = last ? last.id : -1;
      return;
    }
    if (!last) return;
    const seen = lastSoundId.current;
    lastSoundId.current = last.id;
    if (last.id < seen) return;
    for (const entry of feed) {
      if (entry.id <= seen || !entry.sound) continue;
      if (entry.sound === 'turn') {
        // ping only when it's a human's turn (online: only your own turn)
        const p = state.players.find((x) => x.id === entry.playerId);
        if (!p || p.isBot || (!allowAll && p.id !== viewerId)) continue;
      }
      queueSound(entry.sound);
    }
  }, [feed, state.players, allowAll, viewerId]);

  useEffect(() => {
    if (error) playSound('error');
  }, [error]);

  const lastReactionId = useRef(0);
  useEffect(() => {
    const latest = reactions?.[reactions.length - 1];
    if (!latest || latest.id <= lastReactionId.current) return;
    lastReactionId.current = latest.id;
    playSound('react');
  }, [reactions]);

  const current = state.players[state.currentIdx];
  const phase = state.phase;
  const winner = phase.kind === 'GAME_OVER' ? state.players.find((p) => p.id === phase.winnerId) : null;
  const selectedTile = selectedTileId !== null ? getTile(selectedTileId) : null;

  const hud = spectator ? (
    <div className="panel p-3 text-sm text-white/70">
      <div className="font-display text-base font-bold text-sky-200">👀 Spectating</div>
      <p className="mt-1 text-xs">You can watch and send reactions. Tap any tile to see its details.</p>
    </div>
  ) : (
    <MyProperties state={state} viewerId={viewerId} dispatch={dispatch} onSelect={setSelectedTileId} />
  );

  const isYourTurn = current.id === viewerId;
  const turnText = isYourTurn ? 'Your turn' : `${current.name}'s turn`;

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <header className="z-20 flex shrink-0 flex-col items-center justify-between gap-2 border-b border-white/10 bg-black/60 p-2 sm:flex-row sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-lg font-extrabold tracking-tight text-gold sm:text-2xl">{title}</h1>
          {spectator && <span className="chip bg-sky-500/20 text-sky-200">👀 Spectating</span>}
          {spectatorCount > 0 && <span className="chip bg-white/10 text-white/60">👀 {spectatorCount} watching</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button className="btn-ghost !py-1" onClick={() => setHeatmap((v) => !v)}>
            {heatmap ? '🎨 Owner colors on' : '🎨 Owner colors'}
          </button>
          <button className="btn-ghost !py-1 lg:hidden" onClick={() => setListView((v) => !v)}>
            {listView ? '🔲 Board' : '📋 List'}
          </button>
          <button
            className="btn-ghost !py-1"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setMutedState(next);
              if (!next) playSound('click');
            }}
          >
            {muted ? '🔇 Muted' : '🔊 Sound'}
          </button>
          {onReact && (
            <div className="flex gap-1">
              {['👍', '😂', '😱', '🔥'].map((e) => (
                <button key={e} className="btn-ghost !px-2 !py-1" onClick={() => onReact(e)}>
                  {e}
                </button>
              ))}
            </div>
          )}
          <button className="btn-danger !py-1" onClick={onExit}>
            {spectator ? 'Stop watching' : 'Exit'}
          </button>
        </div>
      </header>

      {banner}

      <main className="grid flex-1 gap-3 p-2 sm:p-3 lg:min-h-0 lg:grid-cols-[320px_minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)]">
        {/* LEFT: My Properties */}
        <aside className="order-2 flex min-h-[300px] flex-col lg:order-1 lg:min-h-0 lg:overflow-hidden">{hud}</aside>

        {/* CENTER: Board */}
        <section className="order-1 flex min-w-0 items-center justify-center lg:order-2 lg:min-h-0">
          {listView ? (
            <TileList state={state} onSelect={setSelectedTileId} />
          ) : (
            <GameBoard
              state={state}
              heatmap={heatmap}
              selectedTileId={selectedTileId}
              onSelect={setSelectedTileId}
              overlay={undefined}
              center={
                <div className="flex h-full min-h-0 flex-col items-center gap-1 sm:gap-2">
                  <div className="hidden text-center sm:block">
                    <div className="font-display text-2xl font-extrabold tracking-wide text-gold">Desi Dhandha</div>
                    <div className="text-[10px] uppercase tracking-[0.3em] text-white/45">Chaos Edition</div>
                  </div>
                  <div
                    key={current.id}
                    className="animate-pop flex items-center gap-2 rounded-full border bg-black/30 px-3 py-0.5 text-[11px] font-semibold sm:py-1 sm:text-sm"
                    style={{ borderColor: current.color, boxShadow: `0 0 14px -2px ${current.color}` }}
                  >
                    <span className="text-sm sm:text-xl">{TOKEN_EMOJI[current.tokenId]}</span>
                    {turnText}
                  </div>
                  <EventToast feed={feed} />
                  <Dice dice={state.turn.lastDice} rolling={thinking} />
                  <div className="w-full flex-1 overflow-y-auto">
                    {spectator ? (
                      <div className="mt-2 rounded-lg bg-black/30 p-3 text-center text-xs text-white/70 sm:text-sm">
                        👀 Watching. {current.name} is playing.
                      </div>
                    ) : (
                      <>
                        <ActionBar state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatch} thinking={thinking} />
                        {state.tradeOffer && (
                          <div className="mt-2">
                            <TradeOfferPanel state={state} viewerId={viewerId} allowAll={allowAll} dispatch={dispatch} />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              }
            />
          )}
        </section>

        {/* RIGHT: Players + Activity */}
        <aside className="order-3 flex min-h-[300px] flex-col gap-3 lg:min-h-0 lg:overflow-hidden">
          <div className="flex min-h-[160px] flex-[2] flex-col lg:min-h-0">
            <PlayerPanel state={state} viewerId={viewerId} onOpen={setOpponentId} />
          </div>
          <div className="min-h-[160px] flex-[3] overflow-y-auto lg:min-h-0">
            <ActivityFeed feed={feed} state={state} />
          </div>
        </aside>
      </main>

      {selectedTileId !== null && selectedTile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setSelectedTileId(null)}>
          <div key={selectedTileId} className="animate-modal-in" onClick={(e) => e.stopPropagation()}>
            {isOwnable(selectedTile) ? (
              <DeedPreview tileId={selectedTileId} state={state} onClose={() => setSelectedTileId(null)} />
            ) : (
              <div className="panel max-w-xs p-4">
                <div className="text-lg font-bold">{selectedTile.name}</div>
                <div className="text-xs text-white/50">{selectedTile.type.replaceAll('_', ' ')}</div>
                {selectedTile.type === 'TAX' && <div className="mt-2 text-sm">Pay {formatMoney(selectedTile.amount)}.</div>}
                {selectedTile.isHomeTurf && <div className="mt-2 text-gold">🏠 Home Turf</div>}
                <button className="btn-ghost mt-3 w-full" onClick={() => setSelectedTileId(null)}>
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {activeCard && <CardDrawModal key={activeCard.id} entry={activeCard} onClose={closeCard} />}
      {opponentId && !spectator && (
        <OpponentDrawer
          state={state}
          viewerId={viewerId}
          partnerId={opponentId}
          dispatch={dispatch}
          onClose={() => setOpponentId(null)}
        />
      )}

      {winner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="animate-modal-in panel max-w-sm p-6 text-center">
            <div className="text-5xl">🏆</div>
            <h2 className="mt-2 text-2xl font-extrabold text-gold">{winner.name} wins!</h2>
            <p className="mt-1 text-sm text-white/60">Last solvent player standing. Paisa hi paisa!</p>
            <button className="btn-primary mt-4 w-full" onClick={onExit}>
              New game
            </button>
          </div>
        </div>
      )}

      <div className="pointer-events-none fixed bottom-16 right-4 z-40 flex flex-col items-end gap-1">
        {reactions?.map((r) => (
          <div key={r.id} className="reaction-float rounded-full bg-black/60 px-2 py-1 text-sm shadow">
            {r.emoji}
          </div>
        ))}
      </div>

      {error && (
        <div key={error} className="animate-toast-in fixed bottom-3 left-1/2 z-50 rounded-xl bg-red-700/90 px-3 py-2 text-xs font-semibold text-white shadow-lg">
          {error}
        </div>
      )}
    </div>
  );
}