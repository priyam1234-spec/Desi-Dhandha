import { useEffect, useRef, useState } from 'react';
import { DESI_CARDS } from '../data/boardData.ts';
import type { FeedEntry } from './eventText.ts';

const SHUFFLE_MS = 1200;

export function CardDrawModal({ entry, onClose }: { entry: FeedEntry; onClose: () => void }) {
  const card = entry.card;
  const [revealed, setRevealed] = useState(false);
  const [shuffleTitle, setShuffleTitle] = useState(card?.title ?? '');
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!card) return;
    const titles = DESI_CARDS.filter((c) => c.deck === card.deck).map((c) => c.title);
    const nextTitle = () => titles[Math.floor(Math.random() * titles.length)] ?? card.title;

    setRevealed(false);
    setShuffleTitle(nextTitle());
    const shuffle = window.setInterval(() => setShuffleTitle(nextTitle()), 100);
    const reveal = window.setTimeout(() => {
      setRevealed(true);
      window.clearInterval(shuffle);
    }, SHUFFLE_MS);

    return () => {
      window.clearInterval(shuffle);
      window.clearTimeout(reveal);
    };
  }, [card, entry.id]);

  useEffect(() => {
    if (!revealed) return;
    const timer = window.setTimeout(() => onCloseRef.current(), 5500);
    return () => window.clearTimeout(timer);
  }, [revealed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!card) return null;

  const isChance = card.deck === 'CHANCE';
  const deckLabel = isChance ? 'Chance' : 'Community Chest';
  const icon = isChance ? '❓' : '🎁';
  const accentBorder = isChance ? 'border-amber-400/70' : 'border-sky-400/70';
  const accentBg = isChance ? 'from-amber-500/30 to-amber-950/50' : 'from-sky-500/30 to-indigo-950/50';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-xs" style={{ perspective: '900px' }} onClick={(e) => e.stopPropagation()}>
        {!revealed ? (
          <div className="flex flex-col items-center gap-3">
            <div
              className={`animate-card-shuffle flex h-56 w-40 flex-col items-center justify-center rounded-2xl border-2 bg-gradient-to-br ${accentBorder} ${accentBg} shadow-2xl`}
            >
              <span className="text-5xl drop-shadow">{icon}</span>
              <span className="mt-3 text-[10px] font-bold uppercase tracking-[0.25em] text-white/70">{deckLabel}</span>
            </div>
            <div className="text-center">
              <div className="text-sm font-semibold text-gold">Shuffling the deck…</div>
              <div key={shuffleTitle} className="animate-pop mt-1 max-w-[16rem] truncate text-xs text-white/50">
                {shuffleTitle}
              </div>
            </div>
          </div>
        ) : (
          <div className={`animate-card-reveal panel-opaque overflow-hidden border ${accentBorder}`}>
            <div className={`flex items-center justify-between gap-2 bg-gradient-to-r px-3 py-2 ${accentBg}`}>
              <span className="text-xs font-bold uppercase tracking-widest text-white/80">{deckLabel}</span>
              <span className="text-xl">{icon}</span>
            </div>
            <div className="p-4">
              <h3 className="text-base font-extrabold leading-tight text-gold">{card.title}</h3>
              <p className="mt-2 text-sm leading-snug text-white/80">{card.text}</p>
              <button className="btn-primary mt-4 w-full" onClick={onClose}>
                OK
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
