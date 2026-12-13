import { useState } from 'react';
import { DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import { colorName } from '../data/colorNames.ts';
import { BOT_LEVELS } from '../engine/bots/chooseAction.ts';
import type { BotLevel } from '../engine/bots/chooseAction.ts';
import type { Seat } from './types.ts';
import type { LocalConfig } from './types.ts';

const COLORS = ['#f2c14e', '#4ade80', '#60a5fa', '#f472b6', '#fb923c', '#a78bfa'];
const BOT_NAMES = ['Chai Bot', 'Jugaad Bot', 'Shark Seth', 'Auto Anna', 'Samosa Das'];

function defaultSeats(): Seat[] {
  return [
    { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: COLORS[0], isBot: false, level: 'BALANCED' },
    { id: 'bot-1', name: BOT_NAMES[0], tokenId: DESI_TOKENS[1].id, color: COLORS[1], isBot: true, level: 'BALANCED' },
  ];
}

function nextToken(seats: Seat[]): string {
  return DESI_TOKENS.find((t) => !seats.some((s) => s.tokenId === t.id))?.id ?? DESI_TOKENS[0].id;
}

function nextColor(seats: Seat[]): string {
  return COLORS.find((c) => !seats.some((s) => s.color === c)) ?? COLORS[0];
}

export function Lobby({ onStart, onBack }: { onStart: (config: LocalConfig) => void; onBack: () => void }) {
  const [seats, setSeats] = useState<Seat[]>(defaultSeats);
  const [requireFullSetForBuilding, setRequireFullSetForBuilding] = useState(false);
  const [oneBuildPerTurn, setOneBuildPerTurn] = useState(true);
  const [evenBuilding, setEvenBuilding] = useState(false);
  const [sellRefundPct, setSellRefundPct] = useState(80);
  const [startingCash, setStartingCash] = useState(1500);
  const [tradingAnytime, setTradingAnytime] = useState(false);

  const update = (idx: number, patch: Partial<Seat>) => {
    setSeats((old) => old.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const addSeat = () => {
    if (seats.length >= 6) return;
    const idx = seats.length;
    setSeats((old) => [
      ...old,
      {
        id: `seat-${idx + 1}`,
        name: `Player ${idx + 1}`,
        tokenId: nextToken(old),
        color: nextColor(old),
        isBot: true,
        level: 'BALANCED',
      },
    ]);
  };

  const removeSeat = (idx: number) => {
    if (seats.length <= 2) return;
    setSeats((old) => old.filter((_, i) => i !== idx));
  };

  const unique = new Set(seats.map((s) => s.tokenId)).size === seats.length;
  const canStart = seats.length >= 2 && seats.length <= 6 && unique;

  return (
    <div className="mx-auto max-w-3xl p-4">
      <div className="mb-4 flex items-center justify-between">
        <button className="btn-ghost !py-1" onClick={onBack}>
          ← Back
        </button>
        <h1 className="font-display text-2xl font-extrabold text-gold">Set up your table</h1>
        <span className="w-16" />
      </div>

      <div className="panel space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Players ({seats.length}/6)</h2>
          <button className="btn-ghost !py-1" onClick={addSeat} disabled={seats.length >= 6}>
            + Add player
          </button>
        </div>

        <div className="space-y-2">
          {seats.map((seat, idx) => (
            <div key={seat.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-black/25 p-2">
              <span className="text-2xl">{DESI_TOKENS.find((t) => t.id === seat.tokenId)?.emoji}</span>
              <input
                value={seat.name}
                onChange={(e) => update(idx, { name: e.target.value })}
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm"
                maxLength={20}
              />
              <select
                value={seat.tokenId}
                onChange={(e) => update(idx, { tokenId: e.target.value })}
                className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-xs"
              >
                {DESI_TOKENS.map((t) => (
                  <option key={t.id} value={t.id} disabled={seats.some((s, i) => i !== idx && s.tokenId === t.id)}>
                    {t.emoji} {t.name}
                  </option>
                ))}
              </select>
              <span
                className="inline-block h-3 w-3 shrink-0 rounded-full border border-white/30"
                style={{ background: seat.color }}
                role="img"
                aria-label={colorName(seat.color)}
                title={colorName(seat.color)}
              />
              <select
                value={seat.color}
                onChange={(e) => update(idx, { color: e.target.value })}
                className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-xs"
                style={{ color: seat.color }}
                aria-label={`Colour for ${seat.name}`}
                title={`Colour: ${colorName(seat.color)}`}
              >
                {COLORS.map((c) => (
                  <option key={c} value={c} disabled={seats.some((s, i) => i !== idx && s.color === c)} style={{ color: c }}>
                    {colorName(c)}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={seat.isBot} onChange={(e) => update(idx, { isBot: e.target.checked })} className="accent-yellow-400" />
                Bot
              </label>
              {seat.isBot && (
                <select
                  value={seat.level}
                  onChange={(e) => update(idx, { level: e.target.value as BotLevel })}
                  className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-xs"
                >
                  {BOT_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
              <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => removeSeat(idx)} disabled={seats.length <= 2}>
                ✕
              </button>
              <span className="w-full pl-1 text-[11px] italic text-white/40">
                {DESI_TOKENS.find((t) => t.id === seat.tokenId)?.tagline}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="panel mt-3 space-y-3 p-4">
        <h2 className="font-bold">House rules</h2>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Require full colour set
            <span className="block text-[11px] text-white/40">Off = build on any property you own (custom rule).</span>
          </span>
          <input
            type="checkbox"
            checked={requireFullSetForBuilding}
            onChange={(e) => setRequireFullSetForBuilding(e.target.checked)}
            className="h-5 w-5 accent-yellow-400"
          />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            One building per turn
            <span className="block text-[11px] text-white/40">On = place at most one house/hotel each turn (custom rule).</span>
          </span>
          <input
            type="checkbox"
            checked={oneBuildPerTurn}
            onChange={(e) => setOneBuildPerTurn(e.target.checked)}
            className="h-5 w-5 accent-yellow-400"
          />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Even building
            <span className="block text-[11px] text-white/40">Off = stack freely on any owned property (custom rule).</span>
          </span>
          <input type="checkbox" checked={evenBuilding} onChange={(e) => setEvenBuilding(e.target.checked)} className="h-5 w-5 accent-yellow-400" />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Sell refund
            <span className="block text-[11px] text-white/40">Buildings sell back at this percentage.</span>
          </span>
          <select
            value={sellRefundPct}
            onChange={(e) => setSellRefundPct(Number(e.target.value))}
            className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm"
          >
            <option value={50}>50% (standard)</option>
            <option value={80}>80% (custom)</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Starting cash</span>
          <select
            value={startingCash}
            onChange={(e) => setStartingCash(Number(e.target.value))}
            className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-sm"
          >
            {[1000, 1500, 2000].map((v) => (
              <option key={v} value={v}>
                {formatMoney(v)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>
            Trading any time
            <span className="block text-[11px] text-white/40">Off = only the player whose turn it is may propose.</span>
          </span>
          <input type="checkbox" checked={tradingAnytime} onChange={(e) => setTradingAnytime(e.target.checked)} className="h-5 w-5 accent-yellow-400" />
        </label>
      </div>

      <div className="mt-4 flex justify-end">
        <button
          className="btn-primary px-6 py-3 text-base"
          disabled={!canStart}
          onClick={() =>
            onStart({
              seats,
              houseRules: { requireFullSetForBuilding, oneBuildPerTurn, evenBuilding, sellRefundPct, startingCash, freeParkingJackpot: false },
            })
          }
        >
          Start game 🎲
        </button>
      </div>
      {!unique && <div className="mt-2 text-right text-xs text-red-300">Each player needs a unique token.</div>}
    </div>
  );
}
