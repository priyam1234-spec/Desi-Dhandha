import { useState } from 'react';
import { AboutModal } from './AboutModal.tsx';
import { CreditFooter } from './CreditFooter.tsx';
import { HowToPlayModal } from './HowToPlayModal.tsx';
import { SettingsModal } from './SettingsModal.tsx';
import { isMuted, setMuted } from '../utils/soundEffects.ts';
import { browserSessionStorage, clearStoredSession, loadStoredSession } from '../net/sessionStore.ts';
import type { StoredSession } from '../net/sessionStore.ts';

export function Home({ onLocal, onOnline }: { onLocal: () => void; onOnline: () => void }) {
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [muted, setMutedState] = useState(isMuted);
  const [savedSession, setSavedSession] = useState<StoredSession | null>(() =>
    loadStoredSession(browserSessionStorage(), Date.now()),
  );

  const toggleMuted = () => {
    const next = !muted;
    setMuted(next);
    setMutedState(next);
  };

  return (
    <div className="relative flex min-h-[100dvh] w-full select-none flex-col overflow-x-clip">
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 pb-8 pt-12 text-center sm:px-6 sm:pb-10 sm:pt-16">
        <div className="home-enter w-full min-w-0 max-w-md">
          <div className="signboard-hang mx-auto w-full max-w-[22rem] sm:max-w-md">
            <span aria-hidden="true" className="signboard-chain left-[16%]" />
            <span aria-hidden="true" className="signboard-chain right-[16%]" />

            <div className="signboard w-full py-5 sm:py-7">
              <span aria-hidden="true" className="signboard-rivet left-3" />
              <span aria-hidden="true" className="signboard-rivet right-3" />

              <div className="flex items-center justify-center gap-3">
                <span aria-hidden="true" className="h-px w-7 bg-gold/40" />
                <p className="text-[10px] font-bold uppercase tracking-[0.32em] text-gold/90">Chaos Edition</p>
                <span aria-hidden="true" className="h-px w-7 bg-gold/40" />
              </div>

              <div className="flex h-14 items-center justify-center sm:h-[4.5rem]">
                <h1 className="signboard-title whitespace-nowrap leading-none">Desi Dhandha</h1>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-6 w-full max-w-md text-sm leading-6 text-ink/75 sm:text-base">
          Indian cities, Hinglish cards and chai-fuelled chaos. Buy sets, build havelis, dodge Income Tax and bankrupt
          your friends.
        </p>

        {savedSession ? (
          <div className="mt-6 w-full max-w-sm rounded-xl border border-gold/30 bg-gold/10 px-3 py-2 text-left" role="status">
            <p className="text-sm leading-6 text-ink">
              Return to your game in room <span className="font-bold tracking-widest">{savedSession.code}</span>
              {savedSession.name ? (
                <>
                  {' '}
                  as <span className="font-semibold">{savedSession.name}</span>
                </>
              ) : null}
              ?
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-primary min-h-11 flex-1" onClick={onOnline}>
                Rejoin
              </button>
              <button
                type="button"
                className="btn-ghost min-h-11"
                onClick={() => {
                  clearStoredSession(browserSessionStorage());
                  setSavedSession(null);
                }}
              >
                Leave
              </button>
            </div>
          </div>
        ) : null}

        <div className="mt-7 flex w-full max-w-sm flex-col gap-3">
          <button type="button" className="btn-primary min-h-12 px-6 py-3 text-base" onClick={onLocal}>
            Play here — hot-seat &amp; bots
          </button>
          <button type="button" className="btn-ghost min-h-12 px-6 py-3 text-base" onClick={onOnline}>
            Online multiplayer
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-1 text-sm text-ink/75">
          <button
            type="button"
            className="min-h-11 rounded-lg px-2 font-semibold transition hover:text-ink"
            onClick={() => setShowHowToPlay(true)}
          >
            How to play
          </button>
          <span aria-hidden="true" className="text-ink/30">
            ·
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg px-2 font-semibold transition hover:text-ink"
            onClick={() => setShowSettings(true)}
          >
            Settings
          </button>
          <span aria-hidden="true" className="text-ink/30">
            ·
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg px-2 font-semibold transition hover:text-ink"
            onClick={() => setShowAbout(true)}
          >
            <span aria-hidden="true" className="mr-1">
              ⓘ
            </span>
            About
          </button>
          <span aria-hidden="true" className="text-ink/30">
            ·
          </span>
          <button
            type="button"
            aria-pressed={muted}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 font-semibold transition hover:text-ink"
            onClick={toggleMuted}
          >
            Sound
            <span className={`chip ${muted ? 'text-ink/60' : 'bg-gold/15 text-gold'}`}>{muted ? 'Off' : 'On'}</span>
          </button>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-2xl px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-xs leading-5 text-ink/70 sm:px-6">
        <CreditFooter />
        <p className="mt-1 text-[11px] leading-5 text-ink/55">
          An independent board game inspired by Indian cities.
        </p>
      </footer>

      <HowToPlayModal open={showHowToPlay} onClose={() => setShowHowToPlay(false)} />
      <AboutModal open={showAbout} onClose={() => setShowAbout(false)} />
      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        muted={muted}
        onMutedChange={(next) => {
          setMuted(next);
          setMutedState(next);
        }}
      />
    </div>
  );
}
