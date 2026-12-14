import { useEffect, useRef } from 'react';
import { DESI_TOKENS } from '../data/boardData.ts';
import type { GameState } from '../engine/types.ts';
import type { FeedEntry } from './eventText.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((t) => [t.id, t.emoji]));

export const TONE: Record<FeedEntry['tone'], string> = {
  neutral: 'text-white/70',
  good: 'text-emerald-300',
  bad: 'text-red-300',
  jail: 'text-amber-300',
};

interface TurnGroup {
  header: FeedEntry | null;
  entries: FeedEntry[];
}

/** Split the feed at TURN_STARTED markers (the only entries that carry a playerId). */
function groupByTurn(feed: FeedEntry[]): TurnGroup[] {
  const groups: TurnGroup[] = [];
  let current: TurnGroup | null = null;
  for (const entry of feed) {
    if (entry.playerId) {
      current = { header: entry, entries: [] };
      groups.push(current);
    } else {
      if (!current) {
        current = { header: null, entries: [] };
        groups.push(current);
      }
      current.entries.push(entry);
    }
  }
  return groups;
}

export function ActivityFeed({ feed, state, bare = false }: { feed: FeedEntry[]; state: GameState; bare?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [feed.length]);

  const groups = groupByTurn(feed);
  const lastGroup = groups.length - 1;

  return (
    <div className={bare ? 'flex h-full min-h-0 flex-col' : 'panel flex h-full min-h-0 flex-col p-2'}>
      {!bare && <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-white/40">Activity</div>}
      <div ref={ref} className="min-h-[80px] flex-1 space-y-2 overflow-y-auto pr-1 text-[11px] leading-snug">
        {feed.length === 0 && <div className="text-white/30">Roll the dice to begin…</div>}
        {groups.map((group, gi) => {
          const headerId = group.header?.playerId;
          const player = headerId ? state.players.find((p) => p.id === headerId) : undefined;
          const isLatest = gi === lastGroup;
          return (
            <div key={group.header?.id ?? `intro-${gi}`} className="animate-feed-in">
              {group.header && (
                <div
                  className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide ${isLatest ? '' : 'opacity-60'}`}
                  style={{ color: player?.color ?? 'rgba(255,255,255,0.6)' }}
                >
                  {player && <span className="text-sm leading-none">{TOKEN_EMOJI[player.tokenId] ?? '🔘'}</span>}
                  <span className="truncate">{group.header.text}</span>
                </div>
              )}
              {group.entries.length > 0 && (
                <div className={`mt-0.5 space-y-0.5 border-l-2 pl-2 ${isLatest ? 'border-white/25' : 'border-white/10'}`}>
                  {group.entries.map((entry) => (
                    <div key={entry.id} className={`${TONE[entry.tone]} ${entry.tone === 'bad' ? 'font-semibold' : ''}`}>
                      {entry.text}
                      {entry.autoPlayed ? (
                        <span className="ml-1.5 rounded-full border border-amber-300/40 bg-amber-500/20 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-amber-200">
                          ⏱ Auto-played
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
