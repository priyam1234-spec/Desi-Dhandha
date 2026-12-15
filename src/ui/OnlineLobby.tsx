import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { DESI_TOKENS, TURN_TIMER_VALUES_SEC, formatMoney } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import { BOT_LEVELS } from '../engine/bots/chooseAction.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import { GAME_MODE_PRESETS, ROUND_LIMIT_OPTIONS } from '../engine/gameModes.ts';
import type { GameMode, RoundLimit } from '../engine/gameModes.ts';
import { CHAOS_LEVELS, DEFAULT_HOUSE_RULES } from '../engine/types.ts';
import type { ChaosLevel } from '../engine/types.ts';
import type { LobbyPlayer } from '../net/protocol.ts';
import { ERR_DUPLICATE_NAME_ACTIVE, ERR_RECLAIMABLE, ROOM_NOT_FOUND_ERROR } from '../net/protocol.ts';
import type { useOnlineGame } from '../net/useOnlineGame.ts';
import { SeatRow } from './SeatRow.tsx';
import { MutatorPicker } from './MutatorPicker.tsx';
import { CreditFooter } from './CreditFooter.tsx';
import { CheckIcon, CopyIcon, InviteButton } from './InviteButton.tsx';
import { normalizeRoomCode, ROOM_CODE_LENGTH, roomCodeFromLocation } from '../utils/roomCode.ts';
import { tokens } from '../theme/tokens.ts';

const COLORS: readonly string[] = tokens.playerColors.slice(0, 6);
const SEAT_LIMIT = 6;
const REFUND_OPTIONS = [50, 80];
const CHAOS_LEVEL_DESCRIPTIONS: Record<ChaosLevel, string> = {
  off: 'Off — no chaos events.',
  mild: 'Mild — an event every 4 rounds from round 3.',
  medium: 'Medium — an event every 3 rounds from round 2.',
  wild: 'Wild — an event every 2 rounds from round 2.',
};

type EntryAction = 'create' | 'join' | 'spectate' | null;

type Online = ReturnType<typeof useOnlineGame>;

function colorLabel(hex: string | null | undefined): string {
  const name = colorName(hex);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function botLabel(level: BotLevel): string {
  return level.charAt(0) + level.slice(1).toLowerCase();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

async function copyText(text: string): Promise<boolean> {
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (copied) return true;

  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
  }
}

function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  );
}

function StatusDot({ connected }: { connected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`h-2.5 w-2.5 shrink-0 rounded-full ${connected ? 'bg-emerald-400' : 'bg-red-400'}`}
    />
  );
}

function TokenNotice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="flex items-start justify-between gap-2 rounded-xl border border-amber-300/40 bg-amber-600/25 px-3 py-2 text-sm text-amber-100"
    >
      <span>{text}</span>
      <button
        type="button"
        className="-my-2 -mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg text-amber-200/80 hover:text-white"
        onClick={onDismiss}
        aria-label="Dismiss token notice"
      >
        ✕
      </button>
    </div>
  );
}

function ErrorNotice({
  message,
  onRetry,
  onLeave,
  leaveLabel = 'Back',
}: {
  message: string;
  onRetry: () => void;
  onLeave?: () => void;
  leaveLabel?: string;
}) {
  return (
    <div role="alert" className="panel border-red-400/30 p-3 text-sm text-red-100">
      <p className="flex gap-2">
        <span aria-hidden="true" className="font-bold text-red-200">
          !
        </span>
        <span>{message}</span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-ghost min-h-11 px-3 text-xs" onClick={onRetry}>
          Try again
        </button>
        {onLeave ? (
          <button type="button" className="btn-ghost min-h-11 px-3 text-xs" onClick={onLeave}>
            {leaveLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function RuleSwitch({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 transition hover:bg-white/[0.04] focus-within:ring-2 focus-within:ring-gold focus-within:ring-offset-2 focus-within:ring-offset-feltdark">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-ink/65">{description}</span>
      </span>
      <span className="relative mt-1 h-6 w-11 shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          disabled={disabled}
          className="sr-only"
        />
        <span
          aria-hidden="true"
          className={`absolute inset-0 rounded-full border transition ${
            checked ? 'border-gold/60 bg-gold/25' : 'border-white/15 bg-black/30'
          }`}
        />
        <span
          aria-hidden="true"
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full transition-transform ${
            checked ? 'translate-x-5 bg-gold' : 'bg-ink/50'
          }`}
        />
      </span>
    </label>
  );
}

function RuleSelect({
  label,
  description,
  value,
  onChange,
  disabled = false,
  children,
}: {
  label: string;
  description: string;
  value: string | number;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 flex-col gap-2 rounded-xl border border-white/10 bg-black/20 p-3">
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-ink/65">{description}</span>
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-h-11 w-full rounded-lg border border-white/15 bg-black/35 px-3 text-sm text-ink"
      >
        {children}
      </select>
    </label>
  );
}

function PlayerSeat({
  player,
  meId,
  canKick,
  onKick,
}: {
  player: LobbyPlayer;
  meId: string | null;
  canKick: boolean;
  onKick: () => void;
}) {
  const token = DESI_TOKENS.find((item) => item.id === player.tokenId);
  const reconnecting = player.awaySecs !== null;
  const away = !player.isBot && (reconnecting || !player.connected);
  const status = player.isBot ? 'Connected' : reconnecting ? 'Reconnecting…' : player.connected ? 'Connected' : 'Away';
  const name = player.name || 'Player';

  return (
    <SeatRow
      avatar={token?.emoji ?? '?'}
      className="online-seat-row"
      action={
        canKick ? (
          <button
            type="button"
            className="btn-ghost h-11 w-11 shrink-0 !rounded-full !p-0 text-ink/75"
            onClick={onKick}
            aria-label={`Remove ${name}`}
            title={`Remove ${name}`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18" />
              <path d="M8 6V4h8v2" />
              <path d="M19 6l-1 14H6L5 6" />
              <path d="M10 11v5M14 11v5" />
            </svg>
          </button>
        ) : undefined
      }
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          className="min-w-0 truncate text-sm font-semibold"
          style={{ color: player.color }}
          title={`${name} — ${colorLabel(player.color)}`}
        >
          {name}
        </span>
        {player.isHost ? <span className="chip border border-gold/30 bg-gold/10 text-gold">Host</span> : null}
        {player.id === meId ? <span className="chip border border-sky-300/30 bg-sky-500/15 text-sky-100">You</span> : null}
        {player.isBot ? <span className="chip bg-white/10 text-ink/70">{botLabel(player.level)} bot</span> : null}
        {player.botCover ? <span className="chip bg-amber-500/15 text-amber-100">Bot covering</span> : null}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-5 text-ink/65">
        <span className="inline-flex items-center gap-1.5">
          <StatusDot connected={!away} />
          <span>{status}</span>
        </span>
        <span aria-hidden="true">·</span>
        <span>{colorLabel(player.color)} seat</span>
      </div>
    </SeatRow>
  );
}

export function OnlineLobby({ online, onBack }: { online: Online; onBack: () => void }) {
  const [name, setName] = useState('Player');
  const [tokenId, setTokenId] = useState(DESI_TOKENS[0].id);
  const [code, setCode] = useState(roomCodeFromLocation);
  const [pending, setPending] = useState<EntryAction>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const copiedTimer = useRef<number | null>(null);
  const [linkPromptDismissed, setLinkPromptDismissed] = useState(false);

  const { lobby, playerId, connected, spectator, restoring, error, state, roomUnavailable } = online;
  const isHost = !!lobby && lobby.hostId === playerId;
  const myPlayer = lobby?.players.find((player) => player.id === playerId);
  const busy = pending !== null;
  const visibleError = localError ?? error;

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const clearEntryErrors = () => {
    setLocalError(null);
    setCodeError(null);
    online.clearError();
  };

  const copyCode = async () => {
    if (!lobby) return;
    const ok = await copyText(lobby.code);
    if (ok) {
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
    } else {
      setLocalError('Could not copy. Select the room code and copy it manually.');
    }
  };

  const doCreate = async () => {
    setLocalError(null);
    setCodeError(null);
    online.clearError();
    setPending('create');
    try {
      await online.createRoom(name.trim() || 'Player', tokenId, COLORS[0]);
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  const doJoin = async () => {
    const joinCode = normalizeRoomCode(code);
    setLocalError(null);
    if (joinCode.length !== ROOM_CODE_LENGTH) {
      setCodeError(`Enter the ${ROOM_CODE_LENGTH}-character room code`);
      codeRef.current?.focus();
      return;
    }
    online.clearError();
    setCodeError(null);
    setPending('join');
    try {
      const urlCode = roomCodeFromLocation();
      const via = urlCode && urlCode === joinCode ? 'link' : 'code';
      const result = await online.joinRoom(joinCode, name.trim() || 'Player', tokenId, COLORS[0], via);
      if (!result.ok && result.code === ERR_RECLAIMABLE) {
        // The reclaim panel (from hook state) asks "Is this you?" — no raw codes shown.
        online.clearError();
      } else if (!result.ok && result.code === ERR_DUPLICATE_NAME_ACTIVE) {
        setLocalError('That name is taken in this room. Pick another name.');
        online.clearError();
        nameRef.current?.focus();
        nameRef.current?.select();
      } else if (!result.ok && result.error !== ROOM_NOT_FOUND_ERROR) {
        setCodeError(result.error ?? 'Could not join room');
        online.clearError();
        codeRef.current?.focus();
      }
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  const doSpectate = async () => {
    const joinCode = normalizeRoomCode(code);
    setLocalError(null);
    if (joinCode.length !== ROOM_CODE_LENGTH) {
      setCodeError(`Enter the ${ROOM_CODE_LENGTH}-character room code`);
      codeRef.current?.focus();
      return;
    }
    online.clearError();
    setCodeError(null);
    setPending('spectate');
    try {
      await online.spectate(joinCode, name.trim() || 'Spectator');
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  if (!lobby && restoring) {
    return (
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-md items-center p-4">
        <div className="panel w-full space-y-4 p-6 text-center" role="status" aria-live="polite">
          <Spinner className="mx-auto h-8 w-8 text-gold" />
          <div>
            <h1 className="font-signboard text-2xl leading-tight text-cream">Rejoining your game…</h1>
            <p className="mt-2 text-sm leading-6 text-ink/70">
              {connected
                ? 'Restoring your seat and catching up with the table.'
                : 'Connecting to the server. This can take a minute if it was asleep.'}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button type="button" className="btn-primary min-h-12 w-full" onClick={() => online.retryNow()}>
              Try now
            </button>
            <button
              type="button"
              className="btn-ghost min-h-11 w-full"
              onClick={() => {
                online.cancelRestore();
                onBack();
              }}
            >
              Leave
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!lobby && roomUnavailable) {
    return (
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-md items-center p-4">
        <div className="panel w-full space-y-4 p-6 text-center" role="alert">
          <div>
            <h1 className="font-signboard text-2xl leading-tight text-cream">This room is no longer available</h1>
            <p className="mt-2 text-sm leading-6 text-ink/70">
              The table may have been closed or the server restarted. Start a new game to keep playing.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary min-h-12 w-full"
            onClick={online.dismissRoomUnavailable}
          >
            Start a new game
          </button>
          <button type="button" className="btn-quiet min-h-11 w-full" onClick={onBack}>
            Back to menu
          </button>
        </div>
      </div>
    );
  }

  if (!lobby) {
    const token = DESI_TOKENS.find((item) => item.id === tokenId);
    const saved = online.savedSession;
    const urlCode = roomCodeFromLocation();
    const showLinkPrompt =
      !!saved && urlCode.length === ROOM_CODE_LENGTH && urlCode !== saved.code && !linkPromptDismissed;
    const rs = online.reclaimState;
    const reclaimPanel =
      rs.kind === 'offered' || rs.kind === 'taking' || rs.kind === 'failed' ? (
        <div className="rounded-xl border border-amber-300/40 bg-amber-600/20 px-3 py-2" role="alert">
          <p className="text-sm text-ink">
            <span className="font-semibold">{rs.info.name}</span> is already in this room but disconnected. Is
            this you?
          </p>
          <p className="mt-1 text-xs leading-5 text-ink/70">
            Seat:{' '}
            {(() => {
              const seatToken = DESI_TOKENS.find((t) => t.id === rs.info.tokenId);
              return seatToken ? `${seatToken.emoji} ${seatToken.name}` : 'their token';
            })()}{' '}
            · {rs.info.colorName} seat · Room {rs.code}
          </p>
          {rs.kind === 'failed' ? <p className="mt-1 text-xs leading-5 text-red-200">{rs.message}</p> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary min-h-11 flex-1"
              disabled={rs.kind === 'taking'}
              onClick={() => void online.takeBackSeat()}
            >
              {rs.kind === 'taking' ? 'Taking back…' : 'Take back my seat'}
            </button>
            <button type="button" className="btn-ghost min-h-11" onClick={online.dismissReclaim}>
              Join with another name
            </button>
          </div>
        </div>
      ) : null;
    return (
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-2xl flex-col gap-3 p-4 sm:p-6">
        <header className="panel p-4">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-ghost min-h-11 px-3 text-sm" onClick={onBack}>
              ← Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-ink/65">Online table</p>
              <h1 className="mt-0.5 font-signboard text-2xl leading-tight text-cream sm:text-3xl">
                Online multiplayer
              </h1>
            </div>
            <span
              className={`chip border ${
                connected
                  ? 'border-emerald-300/30 bg-emerald-600/20 text-emerald-100'
                  : 'border-red-300/30 bg-red-600/20 text-red-100'
              }`}
            >
              {connected ? 'Connected' : 'Offline'}
            </span>
          </div>
          <p className="mt-2 max-w-xl text-sm leading-6 text-ink/70">
            Create a table or join with a room code. Pick your name and token before you sit down.
          </p>
        </header>

        <div className="panel space-y-4 p-4">
          {!connected ? (
            <div role="status" className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2">
              <Spinner className="h-4 w-4 text-gold" />
              <div>
                <p className="text-sm font-semibold text-ink">Reconnecting…</p>
                <p className="text-xs leading-5 text-ink/65">Create and join unlock as soon as the server is back.</p>
              </div>
            </div>
          ) : null}

          {visibleError ? (
            <ErrorNotice message={visibleError} onRetry={clearEntryErrors} onLeave={onBack} />
          ) : null}

          {online.tokenNotice ? (
            <TokenNotice text={online.tokenNotice} onDismiss={online.clearTokenNotice} />
          ) : null}

          {saved && !online.restoring ? (
            <div className="rounded-xl border border-gold/30 bg-gold/10 px-3 py-2" role="status">
              <p className="text-sm leading-6 text-ink">
                Return to your game in room <span className="font-bold tracking-widest">{saved.code}</span>
                {saved.name ? (
                  <>
                    {' '}
                    as <span className="font-semibold">{saved.name}</span>
                  </>
                ) : null}
                ?
              </p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="btn-primary min-h-11 flex-1" onClick={() => online.resumeSavedSession()}>
                  Rejoin
                </button>
                <button type="button" className="btn-ghost min-h-11" onClick={() => online.forgetSavedSession()}>
                  Leave
                </button>
              </div>
            </div>
          ) : null}

          {showLinkPrompt && saved ? (
            <div className="rounded-xl border border-amber-300/40 bg-amber-600/20 px-3 py-2" role="alert">
              <p className="text-sm leading-6 text-ink">
                You have a saved game in room <span className="font-bold tracking-widest">{saved.code}</span>, but
                this link opens room <span className="font-bold tracking-widest">{urlCode}</span>. Switch rooms?
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary min-h-11 flex-1"
                  onClick={() => {
                    online.forgetSavedSession();
                    setCode(urlCode);
                    setLinkPromptDismissed(true);
                  }}
                >
                  Open room {urlCode}
                </button>
                <button
                  type="button"
                  className="btn-ghost min-h-11"
                  onClick={() => {
                    setLinkPromptDismissed(true);
                    online.resumeSavedSession();
                  }}
                >
                  Stay in room {saved.code}
                </button>
              </div>
            </div>
          ) : null}

          {reclaimPanel}

          <div>
            <div className="text-xs font-semibold text-ink/70">Your name and token</div>
            <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
              <label className="block min-w-0">
                <span className="sr-only">Your name</span>
                <input
                  ref={nameRef}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={20}
                  className="min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-black/35 px-3 text-sm text-ink"
                  placeholder="Nickname"
                  autoComplete="nickname"
                />
              </label>
              <label className="block min-w-0">
                <span className="sr-only">Your token</span>
                <select
                  value={tokenId}
                  onChange={(event) => setTokenId(event.target.value)}
                  className="min-h-11 w-full rounded-xl border border-white/15 bg-black/35 px-3 text-sm text-ink"
                >
                  {DESI_TOKENS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.emoji} {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-2 flex items-center gap-2 rounded-xl bg-black/20 px-3 py-2 text-xs text-ink/65">
              <span className="text-base">{token?.emoji}</span>
              <span className="italic">{token?.tagline}</span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-xl border border-white/10 bg-black/25 p-3" aria-labelledby="create-room-title">
              <h2 id="create-room-title" className="text-sm font-bold text-ink">
                Create a room
              </h2>
              <p className="mt-1 text-xs leading-5 text-ink/65">Start a table and invite friends with the code.</p>
              <button
                type="button"
                className="btn-primary mt-3 min-h-12 w-full"
                disabled={busy || !connected}
                onClick={() => void doCreate()}
              >
                {pending === 'create' ? (
                  <>
                    <Spinner /> Creating…
                  </>
                ) : (
                  'Create room'
                )}
              </button>
            </section>

            <section className="rounded-xl border border-white/10 bg-black/25 p-3" aria-labelledby="join-room-title">
              <h2 id="join-room-title" className="text-sm font-bold text-ink">
                Join a room
              </h2>
              <p className="mt-1 text-xs leading-5 text-ink/65">Enter the {ROOM_CODE_LENGTH}-character code from your host.</p>
              <div className="mt-3 flex gap-2">
                <input
                  ref={codeRef}
                  value={code}
                  onChange={(event) => {
                    setCode(normalizeRoomCode(event.target.value));
                    setCodeError(null);
                  }}
                  onPaste={(event) => {
                    event.preventDefault();
                    setCode(normalizeRoomCode(event.clipboardData.getData('text')));
                    setCodeError(null);
                  }}
                  maxLength={ROOM_CODE_LENGTH}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={!!codeError}
                  aria-describedby={codeError ? 'room-code-error' : undefined}
                  placeholder="BCDFGH"
                  className={`min-h-12 w-36 rounded-xl border bg-black/35 px-2 text-center font-mono text-lg tracking-[0.18em] text-ink ${
                    codeError ? 'border-red-400/60' : 'border-white/15'
                  }`}
                />
                <button
                  type="button"
                  className="btn-primary min-h-12 flex-1"
                  disabled={busy || !connected}
                  onClick={() => void doJoin()}
                >
                  {pending === 'join' ? (
                    <>
                      <Spinner /> Joining…
                    </>
                  ) : (
                    'Join'
                  )}
                </button>
              </div>
              {codeError ? (
                <p
                  id="room-code-error"
                  className="mt-2 flex items-start gap-2 rounded-lg border border-red-400/30 bg-red-700/20 px-2 py-1.5 text-xs leading-5 text-red-100"
                >
                  <span aria-hidden="true" className="font-bold text-red-200">
                    !
                  </span>
                  <span>{codeError}</span>
                </p>
              ) : null}
              <button
                type="button"
                className="btn-ghost mt-2 min-h-12 w-full text-xs"
                disabled={busy || !connected}
                onClick={() => void doSpectate()}
              >
                {pending === 'spectate' ? (
                  <>
                    <Spinner /> Opening…
                  </>
                ) : (
                  'Watch as spectator'
                )}
              </button>
            </section>
          </div>
        </div>

        <CreditFooter className="pb-[max(0.5rem,env(safe-area-inset-bottom))]" />
      </div>
    );
  }

  const startReason = !connected
    ? 'Reconnecting to the server'
    : lobby.players.length < 2
      ? 'Need at least 2 players'
      : null;
  const canStart = !startReason;
  const openSeats = Math.max(0, SEAT_LIMIT - lobby.players.length);
  const changedRules = [
    lobby.houseRules.gameMode !== DEFAULT_HOUSE_RULES.gameMode,
    lobby.houseRules.roundLimit !== DEFAULT_HOUSE_RULES.roundLimit,
    lobby.houseRules.requireFullSetForBuilding !== DEFAULT_HOUSE_RULES.requireFullSetForBuilding,
    lobby.houseRules.maxBuildsPerTurn !== DEFAULT_HOUSE_RULES.maxBuildsPerTurn,
    lobby.houseRules.evenBuilding !== DEFAULT_HOUSE_RULES.evenBuilding,
    lobby.houseRules.sellRefundPct !== DEFAULT_HOUSE_RULES.sellRefundPct,
    lobby.houseRules.tradingAnytime !== DEFAULT_HOUSE_RULES.tradingAnytime,
    lobby.houseRules.turnTimerSec !== DEFAULT_HOUSE_RULES.turnTimerSec,
    lobby.houseRules.chaosLevel !== DEFAULT_HOUSE_RULES.chaosLevel,
    (lobby.houseRules.mutators?.length ?? 0) > 0,
  ].filter(Boolean).length;
  const selectMode = (mode: GameMode) => {
    const preset = GAME_MODE_PRESETS[mode];
    void online.setRules({
      gameMode: mode,
      roundLimit: preset.roundLimit,
      maxBuildsPerTurn: preset.maxBuildsPerTurn,
      requireFullSetForBuilding: preset.requireFullSetForBuilding,
      evenBuilding: preset.evenBuilding,
    });
  };
  const rulesSummary =
    changedRules === 0 ? 'Standard table rules' : `${changedRules} custom rule${changedRules === 1 ? '' : 's'}`;

  const header = (
    <header className="panel p-4">
      <div className="flex items-center gap-2 sm:gap-3">
        <button type="button" className="btn-quiet min-h-11 shrink-0 px-3 text-sm" onClick={online.leave}>
          ← Leave
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold leading-4 text-ink/65">Waiting room</p>
          <div className="mt-0.5 flex items-center gap-2">
            <h1 className="shrink-0 whitespace-nowrap font-signboard text-lg leading-tight text-cream sm:text-2xl">
              Room
            </h1>
            <button
              type="button"
              className="btn-ghost min-h-11 shrink-0 px-3"
              aria-label={`Copy room code ${lobby.code}`}
              onClick={() => void copyCode()}
            >
              {copied ? (
                <>
                  <CheckIcon className="h-[18px] w-[18px] shrink-0 text-emerald-300" />
                  <span className="text-sm font-semibold text-emerald-200">Copied</span>
                </>
              ) : (
                <>
                  <span className="whitespace-nowrap font-signboard text-xl leading-none tracking-[0.14em] text-gold sm:text-2xl">
                    {lobby.code}
                  </span>
                  <CopyIcon className="h-[18px] w-[18px] shrink-0 text-ink/60" />
                </>
              )}
            </button>
          </div>
        </div>
        <span
          title={connected ? 'Live' : 'Reconnecting…'}
          className={`chip shrink-0 border ${
            connected
              ? 'border-emerald-300/30 bg-emerald-600/20 text-emerald-100'
              : 'border-red-300/30 bg-red-600/20 text-red-100'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${connected ? 'bg-emerald-400' : 'bg-red-400'}`}
          />
          <span className="hidden min-[480px]:inline">{connected ? 'Live' : 'Reconnecting…'}</span>
          <span className="sr-only">{connected ? 'Live' : 'Reconnecting…'}</span>
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <InviteButton code={lobby.code} className="w-full sm:w-[240px]" />
      </div>
    </header>
  );

  if (lobby.started && !state) {
    return (
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-md items-center p-4">
        <div className="panel w-full space-y-4 p-6 text-center" role="status" aria-live="polite">
          <Spinner className="mx-auto h-8 w-8 text-gold" />
          <div>
            <h1 className="font-signboard text-2xl leading-tight text-cream">Game in progress</h1>
            <p className="mt-2 text-sm leading-6 text-ink/70">
              {connected ? 'Waiting for the board…' : 'Reconnecting to the room…'}
            </p>
            <p className="mt-1 text-xs text-ink/60">Room {lobby.code}</p>
          </div>
          <button type="button" className="btn-quiet min-h-12 w-full" onClick={online.leave}>
            Leave room
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-clip">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6">
        {header}

        {!connected ? (
          <div role="status" aria-live="polite" className="panel flex items-center gap-3 p-3">
            <Spinner className="h-5 w-5 shrink-0 text-gold" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">Reconnecting…</p>
              <p className="text-xs leading-5 text-ink/65">Your seat is saved. We will sync as soon as the server returns.</p>
            </div>
            <button type="button" className="btn-ghost min-h-11 shrink-0 text-xs" onClick={() => online.retryNow()}>
              Try now
            </button>
          </div>
        ) : null}

        {online.backNotice ? (
          <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-300/40 bg-emerald-600/20 px-3 py-2 text-sm text-emerald-100">
            <span className="flex-1">{online.backNotice}</span>
            <button type="button" className="btn-ghost min-h-11 w-11 shrink-0 !p-0 text-emerald-100" onClick={online.clearBackNotice} aria-label="Dismiss">
              ✕
            </button>
          </div>
        ) : null}

        {visibleError ? (
          <ErrorNotice
            message={visibleError}
            onRetry={() => {
              online.clearError();
              setLocalError(null);
            }}
            onLeave={() => {
              online.leave();
              onBack();
            }}
            leaveLabel="Leave"
          />
        ) : null}

        {online.tokenNotice ? <TokenNotice text={online.tokenNotice} onDismiss={online.clearTokenNotice} /> : null}

        <section className="panel p-4" aria-labelledby="online-players-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="online-players-title" className="text-base font-bold text-ink">
                Players <span className="text-sm font-semibold text-ink/65">{lobby.players.length}/{SEAT_LIMIT}</span>
              </h2>
              {lobby.spectators > 0 ? <p className="mt-0.5 text-xs text-ink/65">{lobby.spectators} watching</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="hidden items-center gap-2 lg:flex">
                {isHost ? (
                  <>
                    {startReason ? (
                      <p id="online-start-header" role="status" className="max-w-44 text-right text-xs leading-5 text-ink/75">
                        {startReason}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="btn-primary min-h-12 px-5 text-sm disabled:opacity-40"
                      disabled={!canStart}
                      aria-describedby={startReason ? 'online-start-header' : undefined}
                      onClick={() => void online.start()}
                    >
                      Start game
                    </button>
                  </>
                ) : (
                  <p className="max-w-48 text-right text-sm leading-5 text-ink/70">Waiting for host to start…</p>
                )}
              </div>
            </div>
          </div>

          {spectator ? (
            <div className="mt-3 rounded-xl bg-sky-500/15 px-3 py-2 text-sm text-sky-100">
              You&apos;re spectating. The board will appear when the host starts the game.
            </div>
          ) : null}

          {!spectator && myPlayer && !lobby.started ? (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-ink/70">Your token</div>
                <span className="text-xs text-ink/65">{colorLabel(myPlayer.color)} seat</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DESI_TOKENS.filter((item) => item.id !== 'auto').map((item) => {
                  const takenBy = lobby.players.find((player) => player.id !== playerId && player.tokenId === item.id);
                  const mine = myPlayer.tokenId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!!takenBy}
                      title={takenBy ? `Taken by ${takenBy.name}` : item.tagline}
                      aria-label={takenBy ? `${item.name} — taken by ${takenBy.name}` : item.name}
                      onClick={() => void online.setToken(item.id)}
                      className={
                        mine
                          ? 'min-h-11 rounded-xl border border-gold bg-gold/20 px-2 py-1 text-sm text-gold'
                          : 'min-h-11 rounded-xl border border-white/15 bg-black/40 px-2 py-1 text-sm text-ink/80 hover:border-white/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through'
                      }
                    >
                      {item.emoji} {item.name}
                    </button>
                  );
                })}
              </div>
              <div className="text-[11px] italic leading-5 text-ink/60">
                {DESI_TOKENS.find((item) => item.id === myPlayer.tokenId)?.tagline}
              </div>
            </div>
          ) : null}

          <div className="mt-3 space-y-2">
            {lobby.players.map((player) => (
              <PlayerSeat
                key={player.id}
                player={player}
                meId={playerId}
                canKick={isHost && !lobby.started && !player.isHost}
                onKick={() => void online.removePlayer(player.id)}
              />
            ))}
            {!lobby.started && openSeats > 0 ? (
              <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-dashed border-white/20 px-3 py-2">
                <span className="text-sm font-semibold text-ink/70">
                  <span aria-hidden="true">+</span> {openSeats} open seat{openSeats === 1 ? '' : 's'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <InviteButton code={lobby.code} variant="link" />
                  {isHost ? (
                    <select
                      value=""
                      onChange={(event) => {
                        if (event.target.value) void online.addBot(event.target.value as BotLevel);
                      }}
                      disabled={!connected}
                      aria-label="Add a bot"
                      className="min-h-12 rounded-xl border border-white/15 bg-black/35 px-3 text-sm text-ink"
                    >
                      <option value="">+ Add bot</option>
                      {BOT_LEVELS.map((level) => (
                        <option key={level} value={level}>
                          {botLabel(level)} bot
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <section className="panel overflow-hidden pb-20 lg:pb-0" aria-labelledby="online-rules-title">
          <button
            type="button"
            className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left sm:px-5"
            aria-expanded={rulesOpen}
            aria-controls="online-house-rules"
            onClick={() => setRulesOpen((open) => !open)}
          >
            <span>
              <span id="online-rules-title" className="block text-base font-bold text-ink">
                House rules
              </span>
              <span className="mt-0.5 block text-xs text-ink/65">
                {rulesOpen ? 'Tap to hide the rule details.' : rulesSummary}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/5 text-lg text-ink/80"
            >
              {rulesOpen ? '−' : '+'}
            </span>
          </button>

          {rulesOpen ? (
            <div id="online-house-rules" className="border-t border-white/10 px-4 py-4 sm:px-5">
              {isHost ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <RuleSelect
                    label="Game mode"
                    description="Classic runs until one player is left. Quick ends after a fixed number of rounds."
                    value={lobby.houseRules.gameMode}
                    onChange={(value) => selectMode(value as GameMode)}
                    disabled={!connected}
                  >
                    <option value="classic">Classic</option>
                    <option value="quick">Quick</option>
                  </RuleSelect>
                  {lobby.houseRules.gameMode === 'quick' ? (
                    <RuleSelect
                      label="Round limit"
                      description="The player with the highest net worth at the end wins."
                      value={lobby.houseRules.roundLimit ?? ROUND_LIMIT_OPTIONS[0]}
                      onChange={(value) => void online.setRules({ roundLimit: Number(value) as RoundLimit })}
                      disabled={!connected}
                    >
                      {ROUND_LIMIT_OPTIONS.map((value) => (
                        <option key={value} value={value}>
                          {value} rounds
                        </option>
                      ))}
                    </RuleSelect>
                  ) : null}
                  {lobby.houseRules.gameMode === 'quick' ? (
                    <p className="rounded-xl border border-gold/25 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold sm:col-span-2">
                      Quick: about 20-30 min · {formatMoney(GAME_MODE_PRESETS.quick.startingCash)} starting cash · 2 builds
                      per turn.
                    </p>
                  ) : null}
                  <RuleSwitch
                    label="Require full color set"
                    description={
                      lobby.houseRules.gameMode === 'quick'
                        ? 'Off in Quick: build on any owned city.'
                        : 'On: only build after completing a set. Off: build on any owned city.'
                    }
                    checked={lobby.houseRules.requireFullSetForBuilding}
                    onChange={(checked) => void online.setRules({ requireFullSetForBuilding: checked })}
                    disabled={!connected || lobby.houseRules.gameMode === 'quick'}
                  />
                  <RuleSelect
                    label="Buildings per turn"
                    description="Max houses or hotels built per turn. Unlimited = no cap."
                    value={lobby.houseRules.maxBuildsPerTurn === null ? 'unlimited' : String(lobby.houseRules.maxBuildsPerTurn)}
                    onChange={(value) =>
                      void online.setRules({ maxBuildsPerTurn: value === 'unlimited' ? null : Number(value) })
                    }
                    disabled={!connected}
                  >
                    {[1, 2, 3].map((value) => (
                      <option key={value} value={value}>
                        {value} per turn
                      </option>
                    ))}
                    <option value="unlimited">Unlimited</option>
                  </RuleSelect>
                  <RuleSwitch
                    label="Even building"
                    description={
                      lobby.houseRules.gameMode === 'quick'
                        ? 'Off in Quick: upgrade any owned city without matching its set.'
                        : 'On: build evenly across the set before upgrading.'
                    }
                    checked={lobby.houseRules.evenBuilding}
                    onChange={(checked) => void online.setRules({ evenBuilding: checked })}
                    disabled={!connected || lobby.houseRules.gameMode === 'quick'}
                  />
                  <RuleSelect
                    label="Sell refund"
                    description="Buildings sell back at 50% or 80%."
                    value={lobby.houseRules.sellRefundPct}
                    onChange={(value) => void online.setRules({ sellRefundPct: Number(value) })}
                    disabled={!connected}
                  >
                    {REFUND_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value}%
                      </option>
                    ))}
                  </RuleSelect>
                  <RuleSwitch
                    label="Trading any time"
                    description="On: any player can propose a trade on any turn."
                    checked={lobby.houseRules.tradingAnytime}
                    onChange={(checked) => void online.setRules({ tradingAnytime: checked })}
                    disabled={!connected}
                  />
                  <RuleSelect
                    label="Chaos level"
                    description="Random events that shake up rent, cash and jail at the start of some rounds."
                    value={lobby.houseRules.chaosLevel}
                    onChange={(value) => void online.setRules({ chaosLevel: value as ChaosLevel })}
                    disabled={!connected}
                  >
                    {CHAOS_LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {CHAOS_LEVEL_DESCRIPTIONS[level]}
                      </option>
                    ))}
                  </RuleSelect>
                  <RuleSelect
                    label="Turn timer"
                    description="Online only: auto-play a player who takes longer than this. Two auto-plays in a row hand the seat to a bot until the player reclaims it."
                    value={lobby.houseRules.turnTimerSec}
                    onChange={(value) => void online.setRules({ turnTimerSec: Number(value) })}
                    disabled={!connected}
                  >
                    {TURN_TIMER_VALUES_SEC.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec === 0 ? 'Off' : `${sec}s`}
                      </option>
                    ))}
                  </RuleSelect>
                  <div className="sm:col-span-2">
                    <MutatorPicker
                      value={lobby.houseRules.mutators ?? []}
                      onChange={(next) => void online.setRules({ mutators: next })}
                      disabled={!connected}
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <p className="mb-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs leading-5 text-ink/70">
                    Only the host can change rules.
                  </p>
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {[
                      { label: 'Game mode', value: lobby.houseRules.gameMode === 'quick' ? 'Quick' : 'Classic' },
                      ...(lobby.houseRules.gameMode === 'quick'
                        ? [{ label: 'Round limit', value: `${lobby.houseRules.roundLimit ?? 0} rounds` }]
                        : []),
                      {
                        label: 'Require full color set',
                        value: lobby.houseRules.requireFullSetForBuilding ? 'On' : 'Off',
                      },
                      {
                        label: 'Buildings per turn',
                        value: lobby.houseRules.maxBuildsPerTurn === null ? 'Unlimited' : `${lobby.houseRules.maxBuildsPerTurn} per turn`,
                      },
                      { label: 'Even building', value: lobby.houseRules.evenBuilding ? 'On' : 'Off' },
                      { label: 'Sell refund', value: `${lobby.houseRules.sellRefundPct}%` },
                      { label: 'Trading any time', value: lobby.houseRules.tradingAnytime ? 'On' : 'Off' },
                      {
                        label: 'Chaos level',
                        value:
                          lobby.houseRules.chaosLevel.charAt(0).toUpperCase() + lobby.houseRules.chaosLevel.slice(1),
                      },
                      {
                        label: 'Turn timer',
                        value: lobby.houseRules.turnTimerSec === 0 ? 'Off' : `${lobby.houseRules.turnTimerSec}s`,
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2"
                      >
                        <dt className="text-sm text-ink/75">{item.label}</dt>
                        <dd className="shrink-0 text-sm font-semibold text-ink">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3">
                    <MutatorPicker value={lobby.houseRules.mutators ?? []} onChange={() => undefined} disabled />
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>

        <CreditFooter />

        <div className="sticky bottom-0 z-20 -mx-4 border-t border-white/10 bg-feltdark/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
            {isHost ? (
              <>
                {startReason ? (
                  <p id="online-start-sticky" role="status" className="text-center text-xs leading-5 text-ink/75">
                    {startReason}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="btn-primary min-h-12 w-full text-base"
                  disabled={!canStart}
                  aria-describedby={startReason ? 'online-start-sticky' : undefined}
                  onClick={() => void online.start()}
                >
                  Start game
                </button>
              </>
            ) : (
              <p className="py-1 text-center text-sm text-ink/70">Waiting for host to start…</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
