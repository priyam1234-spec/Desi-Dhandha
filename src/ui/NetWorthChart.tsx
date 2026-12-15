import { CURRENCY_SYMBOL, DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import type { GameState, PlayerId } from '../engine/types.ts';
import { netWorthSeries } from './results.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((token) => [token.id, token.emoji]));

export function NetWorthChart({ state, viewerId }: { state: GameState; viewerId: PlayerId }) {
  const points = netWorthSeries(state);
  const finalValues = points.at(-1)?.values ?? {};
  const width = 640;
  const height = 260;
  const pad = { left: 48, right: 28, top: 18, bottom: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  let max = 1;
  for (const point of points) {
    for (const player of state.players) max = Math.max(max, point.values[player.id] ?? 0);
  }
  max = Math.max(1, Math.ceil((max * 1.08) / 100) * 100);
  const x = (index: number) => (points.length <= 1 ? pad.left + plotW / 2 : pad.left + (index / (points.length - 1)) * plotW);
  const y = (value: number) => pad.top + plotH - (Math.max(0, value) / max) * plotH;
  const labelEvery = Math.max(1, Math.ceil(points.length / 7));
  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.round(max * fraction));
  const leader = [...state.players].sort(
    (a, b) => (finalValues[b.id] ?? 0) - (finalValues[a.id] ?? 0),
  )[0];
  const summary = leader
    ? `Net worth chart across ${points.length} snapshot${points.length === 1 ? '' : 's'} (${points[0]?.label ?? 'Final'} to ${points.at(-1)?.label ?? 'Final'}). ${leader.name} finished highest at ${formatMoney(finalValues[leader.id] ?? 0)}.`
    : 'Net worth chart.';

  return (
    <div>
      <div className="overflow-hidden rounded-xl border border-white/10 bg-black/25 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Net worth by round for every player"
          className="h-auto w-full"
        >
          {gridValues.map((value) => (
            <g key={`grid-${value}`}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(value)}
                y2={y(value)}
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="1"
              />
              <text x={pad.left - 6} y={y(value) + 3} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.45)">
                {value >= 1000 ? `${CURRENCY_SYMBOL}${Math.round(value / 100) / 10}k` : `${CURRENCY_SYMBOL}${value}`}
              </text>
            </g>
          ))}

          {points.map((point, index) =>
            index % labelEvery === 0 || index === points.length - 1 ? (
              <text
                key={`label-${point.label}-${index}`}
                x={x(index)}
                y={height - 14}
                textAnchor="middle"
                fontSize="10"
                fill={point.final ? '#f2c14e' : 'rgba(255,255,255,0.5)'}
              >
                {point.label}
              </text>
            ) : null,
          )}

          {state.players.map((player) => {
            const coords = points.map((point, index) => ({
              cx: x(index),
              cy: y(point.values[player.id] ?? 0),
            }));
            const d = coords.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.cx},${point.cy}`).join(' ');
            const lastPoint = coords[coords.length - 1];
            return (
              <g key={player.id}>
                {coords.length > 1 ? (
                  <path d={d} fill="none" stroke={player.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                ) : null}
                {lastPoint ? (
                  <>
                    <circle cx={lastPoint.cx} cy={lastPoint.cy} r="5" fill={player.color} stroke="#111" strokeWidth="2" />
                    <text x={lastPoint.cx} y={lastPoint.cy - 9} textAnchor="middle" fontSize="16">
                      {TOKEN_EMOJI[player.tokenId] ?? '●'}
                    </text>
                  </>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="sr-only">{summary}</p>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {state.players.map((player) => (
          <span key={player.id} className="inline-flex items-center gap-1 text-[11px] text-white/65">
            <span className="h-2 w-2 rounded-full" style={{ background: player.color }} aria-hidden="true" />
            <span>{TOKEN_EMOJI[player.tokenId] ?? '●'}</span>
            <span className="max-w-28 truncate">
              {player.id === viewerId && !player.isBot ? 'You' : player.name}
            </span>
            <span className="font-semibold text-white/80">{formatMoney(finalValues[player.id] ?? 0)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
