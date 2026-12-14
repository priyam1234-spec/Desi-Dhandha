import { useState } from 'react';
import type { ReactNode } from 'react';
import { DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import { BOT_LEVELS } from '../engine/bots/chooseAction.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import { DEFAULT_HOUSE_RULES } from '../engine/types.ts';
import type { LocalConfig, Seat } from './types.ts';

const COLORS = ['#f2c14e', '#4ade80', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa'];
const BOT_NAMES = ['Chai Bot', 'Jugaad Bot', 'Shark Seth', 'Auto Anna', 'Samosa Das'];
const SEAT_LIMIT = 6;
const CASH_OPTIONS = [1000, DEFAULT_HOUSE_RULES.startingCash, 2000];
const REFUND_OPTIONS = [50, DEFAULT_HOUSE_RULES.sellRefundPct];

function defaultSeats(): Seat[] {
  return [
    { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: COLORS[0], isBot: false, level: 'BALANCED' },
    { id: 'bot-1', name: BOT_NAMES[0], tokenId: DESI_TOKENS[1].id, color: COLORS[1], isBot: true, level: 'BALANCED' },
  ];
}

function nextToken(seats: Seat[]): string {
  return DESI_TOKENS.find((token) => !seats.some((seat) => seat.tokenId === token.id))?.id ?? DESI_TOKENS[0].id;
}

function nextColor(seats: Seat[]): string {
  return COLORS.find((color) => !seats.some((seat) => seat.color === color)) ?? COLORS[0];
}

function nextSeatId(seats: Seat[]): string {
  let n = seats.length + 1;
  while (seats.some((seat) => seat.id === `seat-${n}`)) n += 1;
  return `seat-${n}`;
}

function nextBotName(seats: Seat[]): string {
  return BOT_NAMES.find((name) => !seats.some((seat) => seat.name === name)) ?? `Bot ${seats.length + 1}`;
}

function botLabel(level: BotLevel): string {
  return level.charAt(0) + level.slice(1).toLowerCase();
}

function colorLabel(hex: string): string {
  const name = colorName(hex);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function RuleSwitch({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3 transition hover:bg-white/[0.04] focus-within:ring-2 focus-within:ring-gold focus-within:ring-offset-2 focus-within:ring-offset-feltdark">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink">{label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-ink/65">{description}</span>
      </span>
      <span className="relative mt-1 h-6 w-11 shrink-0">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="sr-only" />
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
  children,
}: {
  label: string;
  description: string;
  value: string | number;
  onChange: (value: string) => void;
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
        className="min-h-11 w-full rounded-lg border border-white/15 bg-black/35 px-3 text-sm text-ink"
      >
        {children}
      </select>
    </label>
  );
}

function SeatCard({
  seat,
  index,
  seats,
  onUpdate,
  onRemove,
}: {
  seat: Seat;
  index: number;
  seats: Seat[];
  onUpdate: (patch: Partial<Seat>) => void;
  onRemove: () => void;
}) {
  const token = DESI_TOKENS.find((item) => item.id === seat.tokenId);
  const canRemove = seats.length > 2;
  const typeValue = seat.isBot ? seat.level : 'HUMAN';

  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-2xl"
        >
          {token?.emoji ?? '?'}
        </span>
        <div className="min-w-0 flex-1">
          <label htmlFor={`seat-name-${seat.id}`} className="block text-[10px] font-bold uppercase tracking-[0.18em] text-ink/55">
            Name
          </label>
          <input
            id={`seat-name-${seat.id}`}
            value={seat.name}
            onChange={(event) => onUpdate({ name: event.target.value })}
            className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-black/35 px-3 text-sm text-ink"
            maxLength={20}
          />
          <p className="mt-1 truncate text-[11px] italic text-ink/55">{token?.tagline}</p>
        </div>
        <button
          type="button"
          className="btn-ghost h-11 w-11 shrink-0 !rounded-full !p-0 text-lg leading-none"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Remove ${seat.name || `player ${index + 1}`}`}
          title={canRemove ? `Remove ${seat.name || `player ${index + 1}`}` : 'Keep at least 2 players'}
        >
          ×
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="block">
          <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-ink/55">Token</span>
          <select
            value={seat.tokenId}
            onChange={(event) => onUpdate({ tokenId: event.target.value })}
            className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-black/35 px-3 text-sm text-ink"
            aria-label={`Token for ${seat.name || `player ${index + 1}`}`}
          >
            {DESI_TOKENS.map((item) => (
              <option
                key={item.id}
                value={item.id}
                disabled={seats.some((other, otherIndex) => otherIndex !== index && other.tokenId === item.id)}
              >
                {item.emoji} {item.name}
              </option>
            ))}
          </select>
        </label>

        <div>
          <label htmlFor={`seat-color-${seat.id}`} className="block text-[10px] font-bold uppercase tracking-[0.16em] text-ink/55">
            Colour
          </label>
          <div className="mt-1 flex items-center gap-2">
            <span
              className="h-5 w-5 shrink-0 rounded-full border border-white/30"
              style={{ background: seat.color }}
              role="img"
              aria-label={colorLabel(seat.color)}
              title={colorLabel(seat.color)}
            />
            <select
              id={`seat-color-${seat.id}`}
              value={seat.color}
              onChange={(event) => onUpdate({ color: event.target.value })}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-white/15 bg-black/35 px-3 text-sm text-ink"
              title={`Colour: ${colorLabel(seat.color)}`}
              aria-label={`Colour for ${seat.name || `player ${index + 1}`}`}
            >
              {COLORS.map((color) => (
                <option
                  key={color}
                  value={color}
                  disabled={seats.some((other, otherIndex) => otherIndex !== index && other.color === color)}
                >
                  {colorLabel(color)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="block">
          <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-ink/55">Type</span>
          <select
            value={typeValue}
            onChange={(event) => {
              const value = event.target.value;
              if (value === 'HUMAN') onUpdate({ isBot: false });
              else onUpdate({ isBot: true, level: value as BotLevel });
            }}
            className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-black/35 px-3 text-sm text-ink"
            aria-label={`Type for ${seat.name || `player ${index + 1}`}`}
          >
            <option value="HUMAN">Human</option>
            {BOT_LEVELS.map((level) => (
              <option key={level} value={level}>
                Bot · {botLabel(level)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function Lobby({ onStart, onBack }: { onStart: (config: LocalConfig) => void; onBack: () => void }) {
  const [seats, setSeats] = useState<Seat[]>(defaultSeats);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [requireFullSetForBuilding, setRequireFullSetForBuilding] = useState(
    DEFAULT_HOUSE_RULES.requireFullSetForBuilding,
  );
  const [oneBuildPerTurn, setOneBuildPerTurn] = useState(DEFAULT_HOUSE_RULES.oneBuildPerTurn);
  const [evenBuilding, setEvenBuilding] = useState(DEFAULT_HOUSE_RULES.evenBuilding);
  const [sellRefundPct, setSellRefundPct] = useState(DEFAULT_HOUSE_RULES.sellRefundPct);
  const [startingCash, setStartingCash] = useState(DEFAULT_HOUSE_RULES.startingCash);
  const [tradingAnytime, setTradingAnytime] = useState(DEFAULT_HOUSE_RULES.tradingAnytime);

  const updateSeat = (index: number, patch: Partial<Seat>) => {
    setSeats((old) => old.map((seat, seatIndex) => (seatIndex === index ? { ...seat, ...patch } : seat)));
  };

  const addSeat = (isBot: boolean) => {
    setSeats((old) => {
      if (old.length >= SEAT_LIMIT) return old;
      const index = old.length;
      return [
        ...old,
        {
          id: nextSeatId(old),
          name: isBot ? nextBotName(old) : `Player ${index + 1}`,
          tokenId: nextToken(old),
          color: nextColor(old),
          isBot,
          level: 'BALANCED',
        },
      ];
    });
  };

  const removeSeat = (index: number) => {
    setSeats((old) => (old.length <= 2 ? old : old.filter((_, seatIndex) => seatIndex !== index)));
  };

  const uniqueTokens = new Set(seats.map((seat) => seat.tokenId)).size === seats.length;
  const canStart = seats.length >= 2 && seats.length <= SEAT_LIMIT && uniqueTokens;
  const startReason =
    seats.length < 2
      ? 'Need at least 2 players'
      : seats.length > SEAT_LIMIT
        ? 'Maximum 6 players'
        : !uniqueTokens
          ? 'Each player needs a unique token'
          : null;

  const changedRules = [
    requireFullSetForBuilding !== DEFAULT_HOUSE_RULES.requireFullSetForBuilding,
    oneBuildPerTurn !== DEFAULT_HOUSE_RULES.oneBuildPerTurn,
    evenBuilding !== DEFAULT_HOUSE_RULES.evenBuilding,
    sellRefundPct !== DEFAULT_HOUSE_RULES.sellRefundPct,
    startingCash !== DEFAULT_HOUSE_RULES.startingCash,
    tradingAnytime !== DEFAULT_HOUSE_RULES.tradingAnytime,
  ].filter(Boolean).length;
  const rulesSummary =
    changedRules === 0 ? 'Standard table rules' : `${changedRules} custom rule${changedRules === 1 ? '' : 's'}`;

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-clip">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        <header className="panel p-4 sm:p-5">
          <button type="button" className="btn-ghost min-h-11 px-3" onClick={onBack}>
            ← Back
          </button>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-gold/90">Local table</p>
              <h1 className="mt-1 font-signboard text-2xl leading-tight text-cream sm:text-3xl">Set up your table</h1>
              <p className="mt-1 max-w-xl text-sm leading-6 text-ink/70">
                Pick seats, tokens and table rules before you roll.
              </p>
            </div>
            <span className="chip border border-gold/30 bg-gold/10 text-gold">
              {seats.length}/{SEAT_LIMIT} players
            </span>
          </div>
        </header>

        <section className="panel p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Players</h2>
              <p className="text-xs text-ink/65">Two to six seats. Add local humans or bots.</p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {seats.map((seat, index) => (
              <SeatCard
                key={seat.id}
                seat={seat}
                index={index}
                seats={seats}
                onUpdate={(patch) => updateSeat(index, patch)}
                onRemove={() => removeSeat(index)}
              />
            ))}

            {seats.length < SEAT_LIMIT && (
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  className="flex min-h-12 items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/[0.02] px-3 text-sm font-semibold text-ink/75 transition hover:border-gold/40 hover:bg-gold/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-feltdark"
                  onClick={() => addSeat(false)}
                >
                  + Add player
                </button>
                <button
                  type="button"
                  className="flex min-h-12 items-center justify-center rounded-xl border border-dashed border-white/20 bg-white/[0.02] px-3 text-sm font-semibold text-ink/75 transition hover:border-gold/40 hover:bg-gold/5 hover:text-ink focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-feltdark"
                  onClick={() => addSeat(true)}
                >
                  + Add bot
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="panel overflow-hidden">
          <button
            type="button"
            className="flex min-h-14 w-full items-center justify-between gap-4 px-4 py-3 text-left sm:px-5"
            aria-expanded={rulesOpen}
            aria-controls="house-rules"
            onClick={() => setRulesOpen((open) => !open)}
          >
            <span>
              <span className="block text-base font-bold text-ink">House rules</span>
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

          {rulesOpen && (
            <div id="house-rules" className="border-t border-white/10 px-4 py-4 sm:px-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <RuleSwitch
                  label="Require full colour set"
                  description="On: only build after completing a set. Off: build on any owned city."
                  checked={requireFullSetForBuilding}
                  onChange={setRequireFullSetForBuilding}
                />
                <RuleSwitch
                  label="One building per turn"
                  description="On: at most one house or hotel per turn."
                  checked={oneBuildPerTurn}
                  onChange={setOneBuildPerTurn}
                />
                <RuleSwitch
                  label="Even building"
                  description="On: build evenly across the set before upgrading."
                  checked={evenBuilding}
                  onChange={setEvenBuilding}
                />
                <RuleSelect
                  label="Sell refund"
                  description="Buildings sell back at 50% or 80%."
                  value={sellRefundPct}
                  onChange={(value) => setSellRefundPct(Number(value))}
                >
                  {REFUND_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}%
                    </option>
                  ))}
                </RuleSelect>
                <RuleSelect
                  label="Starting cash"
                  description="Cash each player starts with."
                  value={startingCash}
                  onChange={(value) => setStartingCash(Number(value))}
                >
                  {CASH_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {formatMoney(value)}
                    </option>
                  ))}
                </RuleSelect>
                <RuleSwitch
                  label="Trading any time"
                  description="On: any player can propose a trade on any turn."
                  checked={tradingAnytime}
                  onChange={setTradingAnytime}
                />
              </div>
            </div>
          )}
        </section>

        <footer className="flex flex-col-reverse gap-3 sm:flex-row sm:items-end sm:justify-between">
          <p className="text-xs leading-5 text-ink/65">Seats and house rules apply to this local game only.</p>
          <div className="sm:text-right">
            {startReason ? (
              <p id="start-reason" role="status" className="mb-2 text-xs leading-5 text-ink/75">
                {startReason}
              </p>
            ) : null}
            <button
              type="button"
              className="btn-primary min-h-12 w-full px-8 py-3 text-base sm:w-auto"
              disabled={!canStart}
              aria-describedby={startReason ? 'start-reason' : undefined}
              onClick={() =>
                onStart({
                  seats,
                  houseRules: {
                    requireFullSetForBuilding,
                    oneBuildPerTurn,
                    evenBuilding,
                    sellRefundPct,
                    startingCash,
                    freeParkingJackpot: DEFAULT_HOUSE_RULES.freeParkingJackpot,
                    tradingAnytime,
                  },
                })
              }
            >
              Start game
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
