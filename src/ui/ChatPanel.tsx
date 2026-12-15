import { useCallback, useEffect, useRef, useState } from 'react';
import { colorName } from '../data/colorNames.ts';
import type { ChatMessage } from '../net/protocol.ts';

const MAX_LENGTH = 200;
const NEAR_BOTTOM_PX = 32;
const COUNTER_FROM = 170;

function timeLabel(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ChatPanel({
  messages,
  selfId,
  mutedSenders,
  onMute,
  onUnmute,
  onSend,
  connected,
  rateLimited,
}: {
  messages: ChatMessage[];
  selfId: string | null;
  mutedSenders: ReadonlySet<string>;
  onMute: (id: string) => void;
  onUnmute: (id: string) => void;
  onSend: (text: string) => Promise<boolean>;
  connected: boolean;
  rateLimited: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const [hasNew, setHasNew] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    atBottomRef.current = true;
    setHasNew(false);
  }, []);

  useEffect(() => {
    if (atBottomRef.current) scrollToBottom();
    else if (messages.length > 0) setHasNew(true);
  }, [messages.length, scrollToBottom]);

  useEffect(() => {
    scrollToBottom();
  }, [scrollToBottom]);

  const disabled = !connected || rateLimited;
  const canSend = !disabled && !sending && text.trim().length > 0;

  const submit = async () => {
    const body = text.trim();
    if (!body || disabled || sending) return;
    setSending(true);
    try {
      const ok = await onSend(body);
      if (ok) setText('');
    } catch {
      /* keep the text so the player can retry */
    } finally {
      setSending(false);
    }
  };

  const hint = rateLimited
    ? "Slow down — max 5 messages per 10s."
    : !connected
      ? 'Reconnecting…'
      : null;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div
        ref={listRef}
        role="log"
        aria-label="Chat messages"
        className="min-h-[80px] flex-1 space-y-1 overflow-y-auto pr-1 text-[11px]"
        onScroll={(e) => {
          const el = e.currentTarget;
          const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
          atBottomRef.current = near;
          if (near) setHasNew(false);
        }}
      >
        {messages.length === 0 && <div className="text-white/30">No messages yet. Say hi!</div>}
        {messages.map((message) => {
          if (message.role === 'system') {
            return (
              <div key={message.id} className="py-0.5 text-center">
                <span className="text-[11px] italic text-white/45">{message.text}</span>
              </div>
            );
          }
          const own = message.senderId === selfId;
          const displayName = own ? 'You' : message.name;
          const muted = !own && mutedSenders.has(message.senderId);
          const tone = colorName(message.color);

          if (muted) {
            return (
              <div key={message.id} className="py-0.5">
                <button
                  type="button"
                  className="text-[11px] text-white/40 underline decoration-dotted hover:text-white/70"
                  aria-label={`Muted message from ${message.name} (${tone}). Show`}
                  onClick={() => onUnmute(message.senderId)}
                >
                  Muted message. Show
                </button>
              </div>
            );
          }

          return (
            <div key={message.id} className="group py-0.5">
              <div className="flex items-baseline gap-1">
                <span
                  className="max-w-[45%] truncate text-[11px] font-bold"
                  style={{ color: message.color }}
                  aria-label={`${displayName}${message.role === 'spectator' ? ' (spectator)' : ''}, ${tone}`}
                >
                  {displayName}
                </span>
                {own && <span className="rounded bg-white/10 px-1 text-[9px] uppercase tracking-wide text-white/60">You</span>}
                {message.role === 'spectator' && (
                  <span className="rounded bg-sky-500/15 px-1 text-[9px] uppercase tracking-wide text-sky-200">Watching</span>
                )}
                <time
                  dateTime={new Date(message.at).toISOString()}
                  className="ml-auto shrink-0 text-[9px] text-white/35 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                  title={new Date(message.at).toLocaleString()}
                >
                  {timeLabel(message.at)}
                </time>
                {!own && (
                  <button
                    type="button"
                    className="shrink-0 text-[9px] text-white/35 hover:text-white/80"
                    aria-label={`Mute ${message.name} (${tone})`}
                    onClick={() => onMute(message.senderId)}
                  >
                    Mute
                  </button>
                )}
              </div>
              <div className="whitespace-pre-wrap break-words text-white/80">{message.text}</div>
            </div>
          );
        })}
      </div>

      {hasNew && (
        <button
          type="button"
          className="absolute bottom-16 left-1/2 -translate-x-1/2 rounded-full border border-gold/40 bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-gold shadow"
          onClick={() => scrollToBottom(true)}
        >
          New messages
        </button>
      )}

      <form
        className="mt-1 flex shrink-0 flex-col gap-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex items-center gap-1">
          <input
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_LENGTH))}
            maxLength={MAX_LENGTH}
            placeholder={disabled ? (rateLimited ? 'Slow down…' : 'Reconnecting…') : 'Message the table…'}
            aria-label="Chat message"
            disabled={disabled}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-[11px] text-white placeholder:text-white/30 focus:border-gold/60 focus:outline-none disabled:opacity-50"
          />
          <button type="submit" className="btn-ghost !px-2 !py-1 text-[11px]" disabled={!canSend}>
            Send
          </button>
        </div>
        <div className="flex min-h-[12px] items-center justify-between text-[9px]">
          <span className="text-amber-300/90" role={hint ? 'status' : undefined}>
            {hint}
          </span>
          {text.length >= COUNTER_FROM && (
            <span className={text.length >= MAX_LENGTH ? 'text-amber-300' : 'text-white/40'}>
              {text.length}/{MAX_LENGTH}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
