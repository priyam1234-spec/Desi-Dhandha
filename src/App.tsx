import { useEffect, useState } from 'react';
import type { LocalConfig } from './ui/types.ts';
import { ConnectionBanner } from './ui/ConnectionBanner.tsx';
import { GameScreen } from './ui/GameScreen.tsx';
import { Lobby } from './ui/Lobby.tsx';
import { OnlineLobby } from './ui/OnlineLobby.tsx';
import { Backdrop } from './ui/Backdrop.tsx';
import { useLocalGame } from './ui/useLocalGame.ts';
import { loadSession, useOnlineGame } from './net/useOnlineGame.ts';
import { loadMutePreference, playSound, unlockAudio } from './utils/soundEffects.ts';

type Screen = 'menu' | 'local-setup' | 'local-game' | 'online';

function Menu({ onLocal, onOnline }: { onLocal: () => void; onOnline: () => void }) {
  return (
    <div className="mx-auto flex min-h-[80vh] max-w-2xl flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="text-6xl">🎲🛺</div>
      <div>
        <h1 className="font-display text-4xl font-extrabold tracking-tight text-gold sm:text-6xl">Desi Dhandha</h1>
        <p className="mt-1 text-sm uppercase tracking-[0.3em] text-white/50">Chaos Edition</p>
      </div>
      <p className="max-w-md text-sm text-white/60">
        Indian cities, Hinglish cards, meme sound cues. Buy sets, build havelis, dodge Income Tax and bankrupt your
        friends.
      </p>
      <div className="flex w-full max-w-sm flex-col gap-2">
        <button className="btn-primary px-6 py-3 text-base" onClick={onLocal}>
          Play here — hot-seat & bots
        </button>
        <button className="btn-ghost px-6 py-3 text-base" onClick={onOnline}>
          Online multiplayer
        </button>
      </div>
      <div className="max-w-md text-[11px] text-white/35">
        Development build. “Monopoly” is a Hasbro trademark; art, names and sounds here are original placeholders.
      </div>
    </div>
  );
}

function LocalGame({ config, onExit }: { config: LocalConfig; onExit: () => void }) {
  const { state, feed, error, dispatch, thinking } = useLocalGame(config, onExit);
  const currentId = state.players[state.currentIdx].id;
  const debtorId = state.phase.kind === 'DEBT' ? state.debtQueue[0]?.debtorId : undefined;
  const viewerId = debtorId ?? currentId;

  return (
    <GameScreen
      state={state}
      feed={feed}
      error={error}
      dispatch={dispatch}
      thinking={thinking}
      viewerId={viewerId}
      allowAll
      title="Desi Dhandha — Local"
      onExit={onExit}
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
        error={online.error}
        dispatch={online.dispatch}
        thinking={false}
        viewerId={online.playerId ?? ''}
        allowAll={false}
        title={`Room ${online.lobby?.code ?? ''}`}
        spectator={online.role === 'spectator'}
        spectatorCount={online.lobby?.spectators ?? 0}
        banner={<ConnectionBanner connected={online.connected} lobby={online.lobby} snapAt={online.snapAt} />}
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
      />
    );
  }

  return <OnlineLobby online={online} onBack={onBack} />;
}

export default function App() {
  // If this browser was in an online room (refresh, closed tab), go straight back to it.
  const [screen, setScreen] = useState<Screen>(() => (loadSession() ? 'online' : 'menu'));
  const [config, setConfig] = useState<LocalConfig | null>(null);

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
      {screen === 'menu' && <Menu onLocal={() => setScreen('local-setup')} onOnline={() => setScreen('online')} />}
      {screen === 'local-setup' && (
        <Lobby
          onBack={() => setScreen('menu')}
          onStart={(c) => {
            setConfig(c);
            setScreen('local-game');
          }}
        />
      )}
      {screen === 'local-game' && config && (
        <LocalGame
          config={config}
          onExit={() => {
            setConfig(null);
            setScreen('menu');
          }}
        />
      )}
      {screen === 'online' && <OnlineMode onBack={() => setScreen('menu')} />}
    </>
  );
}
