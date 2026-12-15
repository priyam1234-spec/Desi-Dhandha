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

export function paintShareCard(ctx: CanvasRenderingContext2D, state: GameState, result: GameOverResult): void {
  const background = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  background.addColorStop(0, '#0b120d');
  background.addColorStop(0.55, '#172718');
  background.addColorStop(1, '#30210f');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  ctx.fillStyle = 'rgba(242, 193, 78, 0.08)';
  ctx.beginPath();
  ctx.arc(940, 140, 300, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(74, 222, 128, 0.06)';
  ctx.beginPath();
  ctx.arc(80, 1200, 360, 0, Math.PI * 2);
  ctx.fill();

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
