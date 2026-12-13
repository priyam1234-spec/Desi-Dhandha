import { useState } from 'react';
import { DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import { BOT_LEVELS } from '../engine/bots/chooseAction.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import type { useOnlineGame } from '../net/useOnlineGame.ts';

const COLORS = ['#f2c14e', '#4ade80', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa'];

type Online = ReturnType<typeof useOnlineGame>;

export function OnlineLobby({ online, onBack }: { online: Online; onBack: () => void }) {
  const [name, setName] = useState('Player');
  const [tokenId, setTokenId] = useState(DESI_TOKENS[0].id);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const { lobby, playerId, connected, spectator, restoring, error } = online;
  const isHost = !!lobby && lobby.hostId === playerId;
  const myPlayer = lobby?.players.find((p) => p.id === playerId);
  const tokenNoticeBanner = online.tokenNotice && (
    <div className="mb-3 flex items-start justify-between gap-2 rounded-xl border border-amber-300/40 bg-amber-600/25 px-3 py-2 text-sm text-amber-100">
      <span>{online.tokenNotice}</span>
      <button className="text-amber-200/70 hover:text-white" onClick={online.clearTokenNotice} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );

  const doCreate = async () => {
    setBusy(true);
    // Color is assigned by the server by seat order; sent only to satisfy the payload shape.
    await online.createRoom(name, tokenId, COLORS[0]);
    setBusy(false);
  };
  const doJoin = async () => {
    setBusy(true);
    await online.joinRoom(code, name, tokenId, COLORS[0]);
    setBusy(false);
  };
  const doSpectate = async () => {
    setBusy(true);
    await online.spectate(code, name);
    setBusy(false);
  };

  if (!lobby && restoring) {
    return (
      <div className="mx-auto max-w-md p-4">
        <div className="panel space-y-3 p-6 text-center">
          <div className="text-4xl">🔄</div>
          <h1 className="font-display text-xl font-extrabold text-gold">Rejoining your game…</h1>
          <p className="text-sm text-white/60">
            {connected
              ? 'Getting you back to your seat.'
              : 'Connecting to the server. This can take up to a minute if it was asleep.'}
          </p>
          <button className="btn-ghost w-full" onClick={online.cancelRestore}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (!lobby) {
    return (
      <div className="mx-auto max-w-xl p-4">
        <div className="mb-4 flex items-center justify-between">
          <button className="btn-ghost !py-1" onClick={onBack}>
            ← Back
          </button>
          <h1 className="font-display text-2xl font-extrabold text-gold">Online multiplayer</h1>
          <span className={`chip ${connected ? 'bg-emerald-600/30 text-emerald-200' : 'bg-red-600/30 text-red-200'}`}>
            {connected ? 'Connected' : 'Offline'}
          </span>
        </div>

        {error && (
          <div className="mb-3 flex items-start justify-between gap-2 rounded-xl border border-red-400/30 bg-red-700/30 px-3 py-2 text-sm text-red-100">
            <span>{error}</span>
            <button className="text-red-200/70 hover:text-white" onClick={online.clearError} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}

        {tokenNoticeBanner}

        <div className="panel space-y-3 p-4">
          <div className="text-xs text-white/50">Pick your identity</div>
          <div className="flex flex-wrap gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={20}
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2 py-2 text-sm"
              placeholder="Nickname"
            />
            <select value={tokenId} onChange={(e) => setTokenId(e.target.value)} className="rounded-lg border border-white/15 bg-black/40 px-2 py-2 text-sm">
              {DESI_TOKENS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.emoji} {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-black/20 px-2 py-1 text-[11px] text-white/50">
            <span className="text-base">{DESI_TOKENS.find((t) => t.id === tokenId)?.emoji}</span>
            <span className="italic">{DESI_TOKENS.find((t) => t.id === tokenId)?.tagline}</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-black/25 p-3">
              <div className="mb-2 font-bold">Create a room</div>
              <button className="btn-primary w-full" disabled={busy || !connected} onClick={doCreate}>
                Create room
              </button>
            </div>
            <div className="rounded-xl bg-black/25 p-3">
              <div className="mb-2 font-bold">Join with a code</div>
              <div className="flex gap-2">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
                  placeholder="ABCD"
                  className="w-24 rounded-lg border border-white/15 bg-black/40 px-2 py-2 text-center font-mono text-lg tracking-widest"
                />
                <button className="btn-primary flex-1" disabled={busy || !connected || code.length !== 4} onClick={doJoin}>
                  Join
                </button>
              </div>
              <button
                className="btn-ghost mt-2 w-full !py-1 text-xs"
                disabled={busy || !connected || code.length !== 4}
                onClick={doSpectate}
              >
                👀 Just watch (spectate)
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <button className="btn-ghost !py-1" onClick={online.leave}>
          ← Leave
        </button>
        <div className="text-center">
          <div className="text-[11px] uppercase tracking-widest text-white/40">Room code</div>
          <div className="font-mono text-2xl font-extrabold tracking-[0.3em] text-gold">{lobby.code}</div>
        </div>
        <span className={`chip ${connected ? 'bg-emerald-600/30 text-emerald-200' : 'bg-red-600/30 text-red-200'}`}>
          {connected ? 'Live' : 'Reconnecting…'}
        </span>
      </div>

      {error && (
        <div className="mb-3 flex items-start justify-between gap-2 rounded-xl border border-red-400/30 bg-red-700/30 px-3 py-2 text-sm text-red-100">
          <span>{error}</span>
          <button className="text-red-200/70 hover:text-white" onClick={online.clearError} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {tokenNoticeBanner}

      <div className="panel space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">
            Players ({lobby.players.length}/6)
            {lobby.spectators > 0 && (
              <span className="ml-2 text-xs font-normal text-white/50">👀 {lobby.spectators} watching</span>
            )}
          </h2>
          {isHost && !lobby.started && (
            <div className="flex items-center gap-2">
              <select
                defaultValue=""
                className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-xs"
                onChange={(e) => online.addBot(e.target.value as BotLevel)}
              >
                <option value="">+ Add bot 🤖</option>
                {BOT_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    + {l} bot
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {spectator && (
          <div className="rounded-lg bg-sky-500/15 px-3 py-2 text-sm text-sky-100">
            👀 You're spectating. The game will appear here when the host starts it.
          </div>
        )}

        {!spectator && myPlayer && !lobby.started && (
          <div className="space-y-2">
            <div className="text-xs text-white/50">Your token</div>
            <div className="flex flex-wrap gap-2">
              {DESI_TOKENS.filter((t) => t.id !== 'auto').map((t) => {
                const takenBy = lobby.players.find((p) => p.id !== playerId && p.tokenId === t.id);
                const mine = myPlayer.tokenId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!!takenBy}
                    title={takenBy ? `Taken by ${takenBy.name}` : t.tagline}
                    aria-label={takenBy ? `${t.name} — taken by ${takenBy.name}` : t.name}
                    onClick={() => void online.setToken(t.id)}
                    className={
                      mine
                        ? 'rounded-lg border border-gold bg-gold/20 px-2 py-1 text-sm text-gold'
                        : 'rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm text-white/80 hover:border-white/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through'
                    }
                  >
                    {t.emoji} {t.name}
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] italic text-white/40">
              {DESI_TOKENS.find((t) => t.id === myPlayer.tokenId)?.tagline}
            </div>
          </div>
        )}

        <div className="space-y-2">
          {lobby.players.map((p) => (
            <div key={p.id} className="flex items-center gap-2 rounded-xl bg-black/25 p-2">
              <span className="text-xl">{DESI_TOKENS.find((t) => t.id === p.tokenId)?.emoji}</span>
              <span className="flex-1 truncate text-sm" style={{ color: p.color }} title={`${p.name} (${colorName(p.color)})`}>
                {p.name} {p.isBot ? '🤖' : ''} {p.id === playerId ? '(you)' : ''}
              </span>
              {p.isHost && <span className="chip bg-gold/20 text-gold">Host</span>}
              {p.isBot && <span className="chip bg-white/10 text-white/60">{p.level}</span>}
              {p.awaySecs !== null && <span className="chip bg-red-600/30 text-red-200">Reconnecting…</span>}
              {!p.connected && !p.isBot && p.awaySecs === null && <span className="chip bg-red-600/30 text-red-200">Away</span>}
              {isHost && !lobby.started && !p.isHost && (
                <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => online.removePlayer(p.id)}>
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>

        {isHost && !lobby.started && (
          <div className="space-y-2 border-t border-white/10 pt-3 text-sm">
            <label className="flex items-center justify-between">
              <span>Require full colour set</span>
              <input
                type="checkbox"
                checked={lobby.houseRules.requireFullSetForBuilding}
                onChange={(e) => online.setRules({ requireFullSetForBuilding: e.target.checked })}
                className="h-5 w-5 accent-yellow-400"
              />
            </label>
            <label className="flex items-center justify-between">
              <span>One building per turn</span>
              <input
                type="checkbox"
                checked={lobby.houseRules.oneBuildPerTurn}
                onChange={(e) => online.setRules({ oneBuildPerTurn: e.target.checked })}
                className="h-5 w-5 accent-yellow-400"
              />
            </label>
            <label className="flex items-center justify-between">
              <span>Even building</span>
              <input
                type="checkbox"
                checked={lobby.houseRules.evenBuilding}
                onChange={(e) => online.setRules({ evenBuilding: e.target.checked })}
                className="h-5 w-5 accent-yellow-400"
              />
            </label>
            <label className="flex items-center justify-between">
              <span>Sell refund</span>
              <select
                value={lobby.houseRules.sellRefundPct}
                onChange={(e) => online.setRules({ sellRefundPct: Number(e.target.value) })}
                className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm"
              >
                <option value={50}>50%</option>
                <option value={80}>80%</option>
              </select>
            </label>
            <label className="flex items-center justify-between">
              <span>Starting cash</span>
              <select
                value={lobby.houseRules.startingCash}
                onChange={(e) => online.setRules({ startingCash: Number(e.target.value) })}
                className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm"
              >
                {[1000, 1500, 2000].map((v) => (
                  <option key={v} value={v}>
                    {formatMoney(v)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between">
              <span>Trading any time</span>
              <input
                type="checkbox"
                checked={lobby.houseRules.tradingAnytime}
                onChange={(e) => online.setRules({ tradingAnytime: e.target.checked })}
                className="h-5 w-5 accent-yellow-400"
              />
            </label>
          </div>
        )}

        {lobby.started ? (
          <div className="text-center text-sm text-white/60">Game in progress — waiting for the board…</div>
        ) : isHost ? (
          <button className="btn-primary w-full" disabled={lobby.players.length < 2} onClick={() => void online.start()}>
            Start game 🎲
          </button>
        ) : (
          <div className="text-center text-sm text-white/50">Waiting for the host to start…</div>
        )}
      </div>
    </div>
  );
}