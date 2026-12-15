import { useEffect, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import type { LocalConfig } from './ui/types.ts';
import type { GameState } from './engine/types.ts';
import { ConnectionBanner } from './ui/ConnectionBanner.tsx';
import { GameScreen } from './ui/GameScreen.tsx';
import { Lobby } from './ui/Lobby.tsx';
import { OnlineLobby } from './ui/OnlineLobby.tsx';
import { Backdrop } from './ui/Backdrop.tsx';
import { Home } from './ui/Home.tsx';
import { useLocalGame } from './ui/useLocalGame.ts';
import { loadSession, useOnlineGame } from './net/useOnlineGame.ts';
import { loadMutePreference, playSound, unlockAudio } from './utils/soundEffects.ts';
import { trackEvent } from './utils/analytics.ts';
import { initialScreenForSearch } from './utils/roomCode.ts';

type Screen = 'menu' | 'local-setup' | 'local-game' | 'online';

function LocalGame({ config, onExit, onPlayAgain, fixtureState }: { config: LocalConfig; onExit: () => void; onPlayAgain: () => void; fixtureState?: GameState }) {
  const { state, feed, events, eventBatchId, error, dispatch, thinking } = useLocalGame(config, onExit, fixtureState);

  useEffect(() => {
    if (fixtureState) return;
    trackEvent('local_game_started', {
      players: config.seats.length,
      bots: config.seats.filter((seat) => seat.isBot).length,
    });
  }, [config, fixtureState]);
  const currentId = state.players[state.currentIdx].id;
  const debtorId = state.phase.kind === 'DEBT' ? state.debtQueue[0]?.debtorId : undefined;
  const viewerId = debtorId ?? currentId;

  return (
    <GameScreen
      state={state}
      feed={feed}
      events={events}
      eventBatchId={eventBatchId}
      error={error}
      dispatch={dispatch}
      thinking={thinking}
      viewerId={viewerId}
      allowAll
      title="Desi Dhandha — Local"
      onExit={onExit}
      onPlayAgain={onPlayAgain}
    />
  );
}

function OnlineMode({ onBack }: { onBack: () => void }) {
  const online = useOnlineGame();

  // Renders GameScreen when the game has started AND we have state — for players OR spectators.
  // Spectators have no playerId, so we key off state, not playerId.
  if (online.state) {
    return (
      <GameScreen
        state={online.state}
        feed={online.feed}
        events={online.events}
        eventBatchId={online.eventBatchId}
        error={online.error}
        dispatch={online.dispatch}
        thinking={false}
        viewerId={online.playerId ?? ''}
        allowAll={false}
        title={`Room ${online.lobby?.code ?? ''}`}
        spectator={online.role === 'spectator'}
        spectatorCount={online.lobby?.spectators ?? 0}
        banner={
          <>
            <ConnectionBanner connected={online.connected} lobby={online.lobby} snapAt={online.snapAt} onRetry={online.retryNow} />
            {online.backNotice ? (
              <div role="status" className="mb-2 flex items-center gap-2 rounded-lg border border-emerald-300/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-100">
                <span className="flex-1 text-center">{online.backNotice}</span>
                <button type="button" className="btn-ghost min-h-8 w-8 shrink-0 !p-0 text-emerald-100" onClick={online.clearBackNotice} aria-label="Dismiss">
                  ✕
                </button>
              </div>
            ) : null}
          </>
        }
        onExit={() => {
          online.leave();
          onBack();
        }}
        reactions={online.reactions}
        onReact={online.react}
        chat={online.chat}
        selfChatId={online.selfChatId}
        mutedChatSenders={online.mutedSenders}
        chatUnread={online.unreadChat}
        chatConnected={online.connected}
        chatRateLimited={online.chatRateLimited}
        onSendChat={online.sendChat}
        onMuteChat={online.muteSender}
        onUnmuteChat={online.unmuteSender}
        onChatVisibilityChange={online.setChatVisible}
        turnTimer={online.turnTimerView}
        auctionTimer={online.auctionTimerView}
        botCover={!!online.playerId && !!online.lobby?.players.find((p) => p.id === online.playerId)?.botCover}
        onReclaimSeat={online.reclaimSeat}
        isHost={!!online.playerId && online.lobby?.hostId === online.playerId}
        onRematch={online.rematch}
      />
    );
  }

  return <OnlineLobby online={online} onBack={onBack} />;
}

export default function App() {
  // If this browser was in an online room (refresh, closed tab), go straight back to it.
  const [screen, setScreen] = useState<Screen>(() => {
    let search = '';
    try {
      search = window.location.search;
    } catch {
      search = '';
    }
    return initialScreenForSearch(search, Boolean(loadSession()));
  });
  const [config, setConfig] = useState<LocalConfig | null>(null);
  const [localGameKey, setLocalGameKey] = useState(0);
  const [fixture, setFixture] = useState<{ config: LocalConfig; state: GameState } | null>(null);

  // Dev-only visual-check fixtures (?fixture=polish|gameover|chaos): dynamically
  // imported behind import.meta.env.DEV so they stay out of the production bundle.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const fixtureName = new URLSearchParams(window.location.search).get('fixture');
    if (fixtureName !== 'polish' && fixtureName !== 'gameover' && fixtureName !== 'chaos') return;
    let live = true;
    void (async () => {
      const created =
        fixtureName === 'gameover'
          ? (await import('./dev/gameOverFixture.ts')).createGameOverFixture()
          : fixtureName === 'chaos'
            ? (await import('./dev/chaosFixture.ts')).createChaosFixture(new URLSearchParams(window.location.search).get('chaos'))
            : (await import('./dev/polishFixture.ts')).createPolishFixture();
      if (!live) return;
      setFixture(created);
      setConfig(created.config);
      setScreen('local-game');
    })();
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    loadMutePreference();
    const unlock = () => unlockAudio();
    // Global click feedback for buttons/links (kept subtle; skipped when disabled).
    const click = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest('button, a[href], [role="button"]');
      if (!el) return;
      if (el instanceof HTMLButtonElement && el.disabled) return;
      if (el.getAttribute('aria-disabled') === 'true') return;
      playSound('click');
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('pointerdown', click);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('pointerdown', click);
    };
  }, []);

  const backdropVariant = screen === 'menu' || screen === 'local-setup' ? 'menu' : 'game';

  return (
    <>
      <Backdrop variant={backdropVariant} />
      {screen === 'menu' && <Home onLocal={() => setScreen('local-setup')} onOnline={() => setScreen('online')} />}
      {screen === 'local-setup' && (
        <Lobby
          onBack={() => setScreen('menu')}
          onStart={(c) => {
            setFixture(null);
            setConfig(c);
            setScreen('local-game');
          }}
        />
      )}
      {screen === 'local-game' && config && (
        <LocalGame
          key={localGameKey}
          config={config}
          fixtureState={fixture?.state}
          onPlayAgain={() => setLocalGameKey((key) => key + 1)}
          onExit={() => {
            setConfig(null);
            setScreen('menu');
          }}
        />
      )}
      {screen === 'online' && <OnlineMode onBack={() => setScreen('menu')} />}
      <Analytics />
    </>
  );
}
