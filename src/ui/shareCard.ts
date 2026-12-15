import { DESI_TOKENS, formatMoney } from '../data/boardData.ts';
import { AUTHOR_NAME, GAME_NAME } from '../config/credits.ts';
import { GAME_LINK } from '../config/site.ts';
import type { GameOverResult, GameState, PlayerId } from '../engine/types.ts';
import { gameOverReasonText } from './results.ts';

const TOKEN_EMOJI: Record<string, string> = Object.fromEntries(DESI_TOKENS.map((token) => [token.id, token.emoji]));
const CARD_W = 1080;
const CARD_H = 1350;

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  weight: string,
  family = 'sans-serif',
): number {
  let size = startSize;
  do {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  } while (size > 16);
  return size;
}

function playerName(state: GameState, id: PlayerId): string {
  return state.players.find((player) => player.id === id)?.name ?? 'Player';
}

function winnerText(state: GameState, result: GameOverResult): string {
  const names = result.winnerIds.map((id) => playerName(state, id));
  if (names.length === 0) return 'Game over';
  if (names.length === 1) return `${names[0]} wins!`;
  if (names.length === 2) return `${names[0]} & ${names[1]} tie!`;
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]} tie!`;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One skyline block sitting on the baseline; optional dome + finial like the in-game backdrop. */
function skylineBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  width: number,
  height: number,
  baseline: number,
  dome = false,
): void {
  ctx.fillRect(x, baseline - height, width, height);
  if (dome) {
    ctx.beginPath();
    ctx.arc(x + width / 2, baseline - height, width * 0.32, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(x + width / 2 - 2, baseline - height - width * 0.32 - 12, 4, 14);
  }
}

function fireworkBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rng: () => number,
  colors: string[],
): void {
  const rays = 14;
  for (let i = 0; i < rays; i++) {
    const angle = (i / rays) * Math.PI * 2 + rng() * 0.3;
    const len = 55 + rng() * 45;
    const x = cx + Math.cos(angle) * len;
    const y = cy + Math.sin(angle) * len;
    ctx.strokeStyle = colors[i % colors.length];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * 14, cy + Math.sin(angle) * 14);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Festival-night city backdrop painted on the card, echoing the in-game
 * Backdrop scene: starry navy sky, faint gold mandala, fireworks, fairy
 * lights, and far/near skyline silhouettes with lit windows along the bottom.
 * Deterministic (fixed seed) so every share renders the same scene.
 */
function paintBackdrop(ctx: CanvasRenderingContext2D): void {
  const rng = mulberry32(20261215);

  const base = ctx.createRadialGradient(CARD_W / 2, 160, 80, CARD_W / 2, 160, 1500);
  base.addColorStop(0, '#23232e');
  base.addColorStop(0.55, '#101016');
  base.addColorStop(1, '#000000');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  const glow = ctx.createLinearGradient(0, 980, 0, CARD_H);
  glow.addColorStop(0, 'rgba(242,193,78,0)');
  glow.addColorStop(1, 'rgba(242,193,78,0.14)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 980, CARD_W, CARD_H - 980);

  // Stars
  for (let i = 0; i < 110; i++) {
    const x = rng() * CARD_W;
    const y = rng() * 1080;
    const r = 1 + rng() * 2.2;
    ctx.fillStyle = rng() > 0.75 ? `rgba(242,193,78,${0.25 + rng() * 0.4})` : `rgba(245,241,230,${0.15 + rng() * 0.45})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Faint mandala behind the trophy, like the backdrop's centre medallion.
  const mx = CARD_W / 2;
  const my = 292;
  ctx.strokeStyle = 'rgba(242,193,78,0.10)';
  ctx.lineWidth = 2;
  for (const r of [250, 194, 126, 54]) {
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(242,193,78,0.06)';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(mx + Math.cos(a) * 54, my + Math.sin(a) * 54);
    ctx.lineTo(mx + Math.cos(a) * 250, my + Math.sin(a) * 250);
    ctx.stroke();
  }

  // Fireworks
  fireworkBurst(ctx, 205, 225, rng, ['rgba(242,193,78,0.85)', 'rgba(74,222,128,0.8)']);
  fireworkBurst(ctx, 880, 185, rng, ['rgba(244,114,182,0.85)', 'rgba(242,193,78,0.8)']);

  // Fairy-light string sagging across the top.
  const p0 = { x: -20, y: 150 };
  const p1 = { x: CARD_W / 2, y: 275 };
  const p2 = { x: CARD_W + 20, y: 130 };
  ctx.strokeStyle = 'rgba(242,193,78,0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
  ctx.stroke();
  for (let i = 1; i < 24; i++) {
    const t = i / 24;
    const x = (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x;
    const y = (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y;
    ctx.fillStyle = 'rgba(242,193,78,0.75)';
    ctx.beginPath();
    ctx.arc(x, y + 7, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Skyline silhouettes along the bottom (far layer softer, near layer solid).
  const baseline = CARD_H;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  const far: Array<[number, number, number, boolean]> = [
    [36, 47, 57, false], [108, 34, 39, false], [189, 36, 51, true], [270, 47, 69, true],
    [360, 40, 45, false], [450, 43, 63, true], [540, 36, 33, false], [621, 47, 57, false],
    [720, 41, 48, false], [810, 49, 72, true], [909, 47, 39, false], [999, 36, 60, false],
  ];
  for (const [x, w, h, dome] of far) skylineBlock(ctx, x, w, h, baseline, dome);

  ctx.fillStyle = '#000000';
  const near: Array<[number, number, number, boolean]> = [
    [18, 36, 88, false], [207, 32, 110, false], [414, 32, 77, false], [612, 36, 99, false],
    [936, 41, 121, false], [999, 45, 77, false],
    [90, 81, 176, true], [279, 90, 154, true], [468, 108, 143, true],
  ];
  for (const [x, w, h, dome] of near) skylineBlock(ctx, x, w, h, baseline, dome);
  // Twin minaret-like towers flanking the middle near block.
  ctx.fillRect(272, baseline - 235, 10, 235);
  ctx.fillRect(361, baseline - 235, 10, 235);
  ctx.beginPath();
  ctx.arc(277, baseline - 240, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(366, baseline - 240, 8, 0, Math.PI * 2);
  ctx.fill();

  // Lit windows in the near skyline.
  ctx.fillStyle = 'rgba(242,193,78,0.8)';
  for (const [x, w, h] of near) {
    for (let i = 0; i < 9; i++) {
      const wx = x + 6 + rng() * Math.max(1, w - 14);
      const wy = baseline - h + 10 + rng() * Math.max(1, h - 24);
      ctx.globalAlpha = 0.35 + rng() * 0.5;
      ctx.fillRect(wx, wy, 5, 7);
    }
  }
  ctx.globalAlpha = 1;
}

export function paintShareCard(ctx: CanvasRenderingContext2D, state: GameState, result: GameOverResult): void {
  paintBackdrop(ctx);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f2c14e';
  const titleSize = fitText(ctx, GAME_NAME, 930, 46, '800');
  ctx.font = `800 ${titleSize}px sans-serif`;
  ctx.fillText(GAME_NAME, CARD_W / 2, 104);

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '600 24px sans-serif';
  ctx.fillText('FINAL RESULT', CARD_W / 2, 148);

  ctx.font = '96px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillText('🏆', CARD_W / 2, 316);

  ctx.fillStyle = '#f6e7bd';
  const winSize = fitText(ctx, winnerText(state, result), 930, 72, '900');
  ctx.font = `900 ${winSize}px sans-serif`;
  ctx.fillText(winnerText(state, result), CARD_W / 2, 428);

  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = '500 31px sans-serif';
  ctx.fillText(gameOverReasonText(result.reason), CARD_W / 2, 482);

  const { gameMode, roundLimit } = state.houseRules;
  const modeText = gameMode === 'quick' ? (roundLimit ? `Quick · ${roundLimit} rounds` : 'Quick') : 'Classic';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 25px sans-serif';
  ctx.fillText(modeText, CARD_W / 2, 526);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(242, 193, 78, 0.95)';
  ctx.font = '800 26px sans-serif';
  ctx.fillText('FINAL STANDINGS', 100, 572);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.font = '600 22px sans-serif';
  ctx.fillText('TOP 3', 980, 572);

  const rows = result.standings.slice(0, 3);
  rows.forEach((standing, index) => {
    const player = state.players.find((entry) => entry.id === standing.playerId);
    const y = 610 + index * 142;
    ctx.fillStyle = index === 0 ? 'rgba(242,193,78,0.16)' : 'rgba(255,255,255,0.06)';
    roundedRect(ctx, 84, y, 912, 118, 28);
    ctx.fill();
    if (player) {
      ctx.strokeStyle = player.color;
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = index === 0 ? '#f2c14e' : 'rgba(255,255,255,0.62)';
    ctx.font = '900 44px sans-serif';
    ctx.fillText(String(standing.rank), 146, y + 73);

    ctx.font = '46px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.fillText(player ? (TOKEN_EMOJI[player.tokenId] ?? '●') : '●', 228, y + 76);

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const nameSize = fitText(ctx, player?.name ?? 'Player', 430, 38, '800');
    ctx.font = `800 ${nameSize}px sans-serif`;
    ctx.fillText(player?.name ?? 'Player', 286, y + 53);
    ctx.fillStyle = 'rgba(255,255,255,0.48)';
    ctx.font = '500 23px sans-serif';
    ctx.fillText(`${standing.propertyCount} props · ${standing.buildingCount} buildings`, 286, y + 88);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#7ee7a8';
    const netText = formatMoney(standing.netWorth);
    const netSize = fitText(ctx, netText, 320, 38, '900');
    ctx.font = `900 ${netSize}px sans-serif`;
    ctx.fillText(netText, 954, y + 50);
    const cashText = `${formatMoney(standing.cash)} cash`;
    const cashSize = fitText(ctx, cashText, 320, 22, '500');
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = `500 ${cashSize}px sans-serif`;
    ctx.fillText(cashText, 954, y + 86);
  });

  const footerY = rows.length >= 3 ? 1154 : Math.min(940, 610 + rows.length * 142 + 90);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(100, footerY);
  ctx.lineTo(980, footerY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '600 26px sans-serif';
  const displayLink = GAME_LINK.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  ctx.fillText(`Play free: ${displayLink}`, CARD_W / 2, footerY + 54);
  ctx.fillStyle = 'rgba(242,193,78,0.82)';
  ctx.font = '600 22px sans-serif';
  ctx.fillText(`Made by ${AUTHOR_NAME}`, CARD_W / 2, footerY + 94);
}

export async function renderShareCard(state: GameState, result: GameOverResult): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare the share card');
  paintShareCard(ctx, state, result);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not render the share card');
  return blob;
}

function download(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'desi-dhandha-result.png';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function shareOrDownloadResult(
  state: GameState,
  result: GameOverResult,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderShareCard(state, result);
  const file = new File([blob], 'desi-dhandha-result.png', { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
    share?: (data?: ShareData) => Promise<void>;
  };
  const canShareFile =
    typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }));
  if (canShareFile) {
    try {
      await nav.share({ files: [file], title: GAME_NAME, text: 'Our Desi Dhandha result' });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob);
  return 'downloaded';
}
