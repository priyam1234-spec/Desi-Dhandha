import { useState } from 'react';
import type { ReactNode } from 'react';
import { DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import { BOT_LEVELS } from '../engine/bots/chooseAction.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import { GAME_MODE_PRESETS, ROUND_LIMIT_OPTIONS } from '../engine/gameModes.ts';
import type { GameMode, RoundLimit } from '../engine/gameModes.ts';
import { CHAOS_LEVELS, DEFAULT_HOUSE_RULES } from '../engine/types.ts';
import type { ChaosLevel, MutatorId } from '../engine/types.ts';
import { MutatorPicker } from './MutatorPicker.tsx';
import { SeatRow } from './SeatRow.tsx';
import { CreditFooter } from './CreditFooter.tsx';
import type { LocalConfig, Seat } from './types.ts';
import { tokens } from '../theme/tokens.ts';

const COLORS: readonly string[] = tokens.playerColors.slice(0, 6);
const BOT_NAMES = ['Chai Bot', 'Jugaad Bot', 'Shark Seth', 'Auto Anna', 'Samosa Das'];
const SEAT_LIMIT = 6;
const REFUND_OPTIONS = [50, 80];
const CHAOS_LEVEL_DESCRIPTIONS: Record<ChaosLevel, string> = {
  off: 'Off — no chaos events.',
  mild: 'Mild — an event every 4 rounds from round 3.',
  medium: 'Medium — an event every 3 rounds from round 2.',
  wild: 'Wild — an event every 2 rounds from round 2.',
};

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
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} disabled={disabled} className="sr-only" />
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
  const labelClass = 'block text-[11px] font-semibold text-ink/60 lg:sr-only';
  const fieldClass =
    'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-black/35 px-2 text-[11px] text-ink sm:px-2.5 sm:text-sm';

  return (
    <SeatRow
      avatar={token?.emoji ?? '?'}
      action={
        <button
          type="button"
          className="seat-remove btn-ghost h-11 w-11 shrink-0 !rounded-full !p-0"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Remove ${seat.name || `player ${index + 1}`}`}
          title={canRemove ? `Remove ${seat.name || `player ${index + 1}`}` : 'Keep at least 2 players'}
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
      }
      fields={
        <>
          <label className="seat-field-token block min-w-0">
            <span className={labelClass}>Token</span>
            <select
              value={seat.tokenId}
              onChange={(event) => onUpdate({ tokenId: event.target.value })}
              className={fieldClass}
              aria-label={`Token for ${seat.name || `player ${index + 1}`}`}
            >
              {DESI_TOKENS.map((item) => (
                <option
                  key={item.id}
                  value={item.id}
                  disabled={seats.some((other, otherIndex) => otherIndex !== index && other.tokenId === item.id)}
                >
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          <div className="seat-field-color min-w-0">
            <label htmlFor={`seat-color-${seat.id}`} className={labelClass}>
              Color
            </label>
            <div className="mt-1 flex items-center gap-1">
              <span
                className="h-4 w-4 shrink-0 rounded-full border border-white/30 lg:h-5 lg:w-5"
                style={{ background: seat.color }}
                role="img"
                aria-label={colorLabel(seat.color)}
                title={colorLabel(seat.color)}
              />
              <select
                id={`seat-color-${seat.id}`}
                value={seat.color}
                onChange={(event) => onUpdate({ color: event.target.value })}
                className={`${fieldClass} flex-1`}
                title={`Color: ${colorLabel(seat.color)}`}
                aria-label={`Color for ${seat.name || `player ${index + 1}`}`}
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

          <label className="seat-field-type block min-w-0">
            <span className={labelClass}>Type</span>
            <select
              value={typeValue}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'HUMAN') onUpdate({ isBot: false });
                else onUpdate({ isBot: true, level: value as BotLevel });
              }}
              className={fieldClass}
              aria-label={`Type for ${seat.name || `player ${index + 1}`}`}
            >
              <option value="HUMAN">Human</option>
              {BOT_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {botLabel(level)}
                </option>
              ))}
            </select>
          </label>
        </>
      }
    >
      <label htmlFor={`seat-name-${seat.id}`} className={labelClass}>
        Name
      </label>
      <input
        id={`seat-name-${seat.id}`}
        value={seat.name}
        onChange={(event) => onUpdate({ name: event.target.value })}
        className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-white/15 bg-black/35 px-2.5 text-sm text-ink"
        maxLength={20}
      />
      <p className="mt-1 truncate text-[11px] italic text-ink/55 lg:hidden">{token?.tagline}</p>
    </SeatRow>
  );
}

export function Lobby({ onStart, onBack }: { onStart: (config: LocalConfig) => void; onBack: () => void }) {
  const [seats, setSeats] = useState<Seat[]>(defaultSeats);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>(DEFAULT_HOUSE_RULES.gameMode);
  const [roundLimit, setRoundLimit] = useState<RoundLimit | null>(DEFAULT_HOUSE_RULES.roundLimit);
  const [requireFullSetForBuilding, setRequireFullSetForBuilding] = useState(
    DEFAULT_HOUSE_RULES.requireFullSetForBuilding,
  );
  const [maxBuildsPerTurn, setMaxBuildsPerTurn] = useState<number | null>(DEFAULT_HOUSE_RULES.maxBuildsPerTurn);
  const [evenBuilding, setEvenBuilding] = useState(DEFAULT_HOUSE_RULES.evenBuilding);
  const [sellRefundPct, setSellRefundPct] = useState(DEFAULT_HOUSE_RULES.sellRefundPct);
  const [tradingAnytime, setTradingAnytime] = useState(DEFAULT_HOUSE_RULES.tradingAnytime);
  const [chaosLevel, setChaosLevel] = useState<ChaosLevel>(DEFAULT_HOUSE_RULES.chaosLevel);
  const [mutators, setMutators] = useState<MutatorId[]>(DEFAULT_HOUSE_RULES.mutators);

  const selectMode = (mode: GameMode) => {
    const preset = GAME_MODE_PRESETS[mode];
    setGameMode(mode);
    setRoundLimit(preset.roundLimit);
    setMaxBuildsPerTurn(preset.maxBuildsPerTurn);
    setRequireFullSetForBuilding(preset.requireFullSetForBuilding);
    setEvenBuilding(preset.evenBuilding);
  };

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
    gameMode !== DEFAULT_HOUSE_RULES.gameMode,
    roundLimit !== DEFAULT_HOUSE_RULES.roundLimit,
    requireFullSetForBuilding !== DEFAULT_HOUSE_RULES.requireFullSetForBuilding,
    maxBuildsPerTurn !== DEFAULT_HOUSE_RULES.maxBuildsPerTurn,
    evenBuilding !== DEFAULT_HOUSE_RULES.evenBuilding,
    sellRefundPct !== DEFAULT_HOUSE_RULES.sellRefundPct,
    tradingAnytime !== DEFAULT_HOUSE_RULES.tradingAnytime,
    chaosLevel !== DEFAULT_HOUSE_RULES.chaosLevel,
    mutators.length > 0,
  ].filter(Boolean).length;
  const rulesSummary =
    changedRules === 0 ? 'Standard table rules' : `${changedRules} custom rule${changedRules === 1 ? '' : 's'}`;

  const startGame = () => {
    if (!canStart) return;
    onStart({
      seats,
      houseRules: {
        gameMode,
        roundLimit,
        requireFullSetForBuilding,
        maxBuildsPerTurn,
        evenBuilding,
        sellRefundPct,
        freeParkingJackpot: mutators.includes('free-parking-jackpot'),
        tradingAnytime,
        chaosLevel,
        mutators,
      },
    });
  };

  return (
    <div className="relative min-h-[100dvh] w-full overflow-x-clip">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6">
        <header className="panel p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" className="btn-ghost min-h-11 px-3 text-sm" onClick={onBack}>
              ← Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-ink/60">Local table</p>
              <h1 className="mt-0.5 font-signboard text-2xl leading-tight text-cream sm:text-3xl">Set up your table</h1>
            </div>
            <div className="flex items-center gap-2">
              <span className="chip border border-gold/30 bg-gold/10 text-gold">
                {seats.length}/{SEAT_LIMIT} players
              </span>
              <div className="hidden items-center gap-2 lg:flex">
                {startReason ? (
                  <p id="start-reason-header" role="status" className="max-w-48 text-right text-xs leading-5 text-ink/75">
                    {startReason}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="btn-primary min-h-11 px-5 text-sm"
                  disabled={!canStart}
                  aria-describedby={startReason ? 'start-reason-header' : undefined}
                  onClick={startGame}
                >
                  Start game
                </button>
              </div>
            </div>
          </div>
          <p className="mt-2 max-w-xl text-sm leading-6 text-ink/70">
            Pick seats, tokens and table rules before you roll.
          </p>
        </header>

        <section className="panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Players</h2>
              <p className="text-xs text-ink/65">Two to six seats. Add local humans or bots.</p>
            </div>
          </div>

          <div className="mt-3 space-y-2">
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
                <RuleSelect
                  label="Game mode"
                  description="Classic runs until one player is left. Quick ends after a fixed number of rounds."
                  value={gameMode}
                  onChange={(value) => selectMode(value as GameMode)}
                >
                  <option value="classic">Classic</option>
                  <option value="quick">Quick</option>
                </RuleSelect>
                {gameMode === 'quick' ? (
                  <RuleSelect
                    label="Round limit"
                    description="The player with the highest net worth at the end wins."
                    value={roundLimit ?? ROUND_LIMIT_OPTIONS[0]}
                    onChange={(value) => setRoundLimit(Number(value) as RoundLimit)}
                  >
                    {ROUND_LIMIT_OPTIONS.map((value) => (
                      <option key={value} value={value}>
                        {value} rounds
                      </option>
                    ))}
                  </RuleSelect>
                ) : null}
                {gameMode === 'quick' ? (
                  <p className="rounded-xl border border-gold/25 bg-gold/10 px-3 py-2 text-xs leading-5 text-gold sm:col-span-2">
                    Quick: about 20-30 min · {formatMoney(GAME_MODE_PRESETS[gameMode].startingCash)} starting cash · 2
                    builds per turn.
                  </p>
                ) : null}
                <RuleSwitch
                  label="Require full color set"
                  description={
                    gameMode === 'quick'
                      ? 'Off in Quick: build on any owned city.'
                      : 'On: only build after completing a set. Off: build on any owned city.'
                  }
                  checked={gameMode === 'quick' ? false : requireFullSetForBuilding}
                  onChange={setRequireFullSetForBuilding}
                  disabled={gameMode === 'quick'}
                />
                <RuleSelect
                  label="Buildings per turn"
                  description="Max houses or hotels built per turn. Unlimited = no cap."
                  value={maxBuildsPerTurn === null ? 'unlimited' : String(maxBuildsPerTurn)}
                  onChange={(value) => setMaxBuildsPerTurn(value === 'unlimited' ? null : Number(value))}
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
                    gameMode === 'quick'
                      ? 'Off in Quick: upgrade any owned city without matching its set.'
                      : 'On: build evenly across the set before upgrading.'
                  }
                  checked={gameMode === 'quick' ? false : evenBuilding}
                  onChange={setEvenBuilding}
                  disabled={gameMode === 'quick'}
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
                <RuleSwitch
                  label="Trading any time"
                  description="On: any player can propose a trade on any turn."
                  checked={tradingAnytime}
                  onChange={setTradingAnytime}
                />
                <RuleSelect
                  label="Chaos level"
                  description="Random events that shake up rent, cash and jail at the start of some rounds."
                  value={chaosLevel}
                  onChange={(value) => setChaosLevel(value as ChaosLevel)}
                >
                  {CHAOS_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {CHAOS_LEVEL_DESCRIPTIONS[level]}
                    </option>
                  ))}
                </RuleSelect>
              </div>
              <div className="mt-4">
                <MutatorPicker value={mutators} onChange={setMutators} />
              </div>
            </div>
          )}
        </section>

        <CreditFooter />

        <div className="sticky bottom-0 z-20 -mx-4 border-t border-white/10 bg-feltdark/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-2">
            {startReason ? (
              <p id="start-reason-sticky" role="status" className="text-center text-xs leading-5 text-ink/75">
                {startReason}
              </p>
            ) : null}
            <button
              type="button"
              className="btn-primary min-h-12 w-full text-base"
              disabled={!canStart}
              aria-describedby={startReason ? 'start-reason-sticky' : undefined}
              onClick={startGame}
            >
              Start game
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
