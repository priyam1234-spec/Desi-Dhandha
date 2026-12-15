import { useEffect, useState } from 'react';
import type { LobbySnapshot } from '../net/protocol.ts';

export function ConnectionBanner({
  connected,
  lobby,
  snapAt,
  onRetry,
}: {
  connected: boolean;
  lobby: LobbySnapshot | null;
  snapAt: number;
  onRetry?: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const msgs: string[] = [];
  if (!connected) {
    msgs.push('Connection lost. Reconnecting…');
  } else if (lobby) {
    const elapsed = Math.floor((now - snapAt) / 1000);
    for (const p of lobby.players) {
      if (p.awaySecs != null) {
        msgs.push(`${p.name} lost connection. A bot takes over in ${Math.max(0, p.awaySecs - elapsed)}s.`);
      } else if (p.botCover) {
        msgs.push(`A bot is playing for ${p.name} until they rejoin.`);
      }
    }
  }
  if (msgs.length === 0) return null;

  return (
    <div className="mb-2 space-y-1" role="status">
      {msgs.map((m) => (
        <div
          key={m}
          className="flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-center text-xs font-semibold text-amber-100"
        >
          <span className="flex-1">{m}</span>
          {!connected && onRetry ? (
            <button type="button" className="btn-ghost min-h-8 shrink-0 !px-2 text-[11px]" onClick={onRetry}>
              Try now
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}