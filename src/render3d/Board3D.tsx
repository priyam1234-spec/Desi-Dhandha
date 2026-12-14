/**
 * Optional 3D board (react-three-fiber). Read-only view: it takes the engine
 * GameState as a prop (same prop GameBoard gets) and never dispatches actions.
 * The whole board face — tile colours, names, prices, ownership, buildings,
 * mortgages — is drawn into ONE CanvasTexture from boardData (no drei <Text>,
 * no CDN fonts). Player tokens are pawn-style pieces positioned from
 * state (with a fake ground shadow). Loaded lazily via React.lazy so the 2D bundle stays small.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BOARD_TILES, formatMoney } from '../data/boardData.ts';
import type { BoardTile, TileIcon } from '../data/boardData.ts';
import type { GameEvent, GameState, Player } from '../engine/types.ts';
import { prefersReducedMotion } from '../ui/motion.ts';
import { BOARD_UNITS, sideFor, tileIndexToPosition } from './layout.ts';
import { BOARD_CAMERA_FOV_DEG, cameraPositionForAspect } from './camera.ts';
import { tileLabelLines } from './tileLabels.ts';
import { groupColors, groupMarkers, tokens, withAlpha } from '../theme/tokens.ts';
import { TokenTracker } from './tokenAnimation.ts';
import type { TokenRenderState } from './tokenAnimation.ts';

const ICON_GLYPH: Record<TileIcon, string> = {
  go: '★',
  jail: '🔒',
  parking: '🅿️',
  police: '🚔',
  chance: '❓',
  chest: '🎁',
  train: '🚆',
  bulb: '💡',
  tap: '💧',
  tax: '🧾',
  luxury: '💎',
};

function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startPx: number): number {
  let px = startPx;
  ctx.font = `700 ${px}px system-ui, sans-serif`;
  while (px > 8 && ctx.measureText(text).width > maxWidth) {
    px -= 2;
    ctx.font = `700 ${px}px system-ui, sans-serif`;
  }
  return px;
}

function tileBackground(tile: BoardTile): string {
  return tokens.texture.byType[tile.type];
}

function tileStripColor(tile: BoardTile): string | null {
  if (tile.type === 'PROPERTY') return groupColors[tile.colorGroup];
  if (tile.type === 'RAILWAY') return tokens.texture.railwayStrip;
  if (tile.type === 'UTILITY') return tokens.texture.utilityStrip;
  return null;
}

// Band marker text is dark on the light groups, ivory on the dark ones (mirrors 2D Tile).
const MARKER_DARK_TEXT_GROUPS = new Set(['LIGHT_BLUE', 'YELLOW', 'ORANGE']);

/** Traces a rounded-rectangle path (no reliance on ctx.roundRect). */
function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

/** Pentagon house glyph pointing toward `angle` (canvas rotation). Ivory fill, dark outline layer behind. */
function drawHouseGlyph(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, angle: number): void {
  const pts: [number, number][] = [
    [0, -0.5],
    [0.5, -0.05],
    [0.34, 0.5],
    [-0.34, 0.5],
    [-0.5, -0.05],
  ];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  for (const [fill, s] of [
    [tokens.texture.houseOutline, size * 1.22],
    [tokens.texture.house, size],
  ] as const) {
    ctx.beginPath();
    pts.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px * s, py * s);
      else ctx.lineTo(px * s, py * s);
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.restore();
}

/** One wider hotel block: dark body, gold edge, roof pointing toward `angle`. */
function drawHotelGlyph(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  angle: number,
): void {
  const pts: [number, number][] = [
    [0, -0.5 * height],
    [0.5 * width, -0.08 * height],
    [0.42 * width, 0.5 * height],
    [-0.42 * width, 0.5 * height],
    [-0.5 * width, -0.08 * height],
  ];
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.fillStyle = tokens.texture.hotel;
  ctx.fill();
  ctx.strokeStyle = tokens.colors.goldTrim;
  ctx.lineWidth = Math.max(1.5, height * 0.12);
  ctx.stroke();
  ctx.restore();
}

/** Draws the whole board face into a canvas and wraps it in a CanvasTexture. */
function createBoardTexture(state: GameState, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = size / BOARD_UNITS;
  const playerById = new Map(state.players.map((p) => [p.id, p]));

  ctx.fillStyle = tokens.texture.canvas;
  ctx.fillRect(0, 0, size, size);

  for (const tile of BOARD_TILES) {
    const pos = tileIndexToPosition(tile.id);
    const rx = (pos.x + BOARD_UNITS / 2 - pos.width / 2) * scale;
    const ry = (pos.z + BOARD_UNITS / 2 - pos.depth / 2) * scale;
    const rw = pos.width * scale;
    const rh = pos.depth * scale;
    const ps = state.props[tile.id] ?? { ownerId: null, mortgaged: false, buildings: 0 };
    const side = sideFor(tile.id);
    const isCorner = tile.id === 0 || tile.id === 10 || tile.id === 20 || tile.id === 30;
    const darkText = !(tile.type === 'GO' || tile.type === 'FREE_PARKING' || tile.type === 'GO_TO_JAIL');
    const ink = darkText ? tokens.tile.text : tokens.tile.textLight;
    const localW = rw;
    const localH = rh;

    ctx.fillStyle = tileBackground(tile);
    ctx.fillRect(rx, ry, rw, rh);

    // Subtle deterministic grain so tiles don't read as flat fills.
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    const dot = Math.max(1.5, scale * 0.02);
    for (let i = 0; i < 42; i++) {
      const r1 = Math.abs(Math.sin(tile.id * 127.1 + i * 311.7) * 43758.5453) % 1;
      const r2 = Math.abs(Math.sin(tile.id * 269.5 + i * 183.3) * 28001.8384) % 1;
      ctx.fillStyle = i % 2 === 0 ? withAlpha(tokens.tile.text, 0.045) : withAlpha(tokens.tile.textLight, 0.05);
      ctx.fillRect(rx + r1 * rw, ry + r2 * rh, dot, dot);
    }
    ctx.restore();

    ctx.save();
    ctx.translate(rx + rw / 2, ry + rh / 2);

    const strip = tileStripColor(tile);
    const isSideStrip = side === 'left' || side === 'right';
    // Fixed-size band on the INNER edge (toward board centre, matching 2D Tile);
    // it never thickens for buildings — those sit on a neutral strip beside it.
    const bandT = isCorner ? 0 : isSideStrip ? localW * 0.24 : localH * 0.26;
    const buildT =
      !isCorner && ps.buildings > 0 ? (isSideStrip ? localW * 0.2 : localH * 0.2) : 0;
    if (strip && !isCorner) {
      ctx.fillStyle = strip;
      if (side === 'bottom') ctx.fillRect(-localW / 2, -localH / 2, localW, bandT);
      else if (side === 'top') ctx.fillRect(-localW / 2, localH / 2 - bandT, localW, bandT);
      else if (side === 'left') ctx.fillRect(localW / 2 - bandT, -localH / 2, bandT, localH);
      else ctx.fillRect(-localW / 2, -localH / 2, bandT, localH);

      // Bevel: bright line inside the band, shadow line on its body-side edge.
      ctx.lineWidth = Math.max(1.5, scale * 0.025);
      const bevel = (pts: [number, number][], style: string) => {
        ctx.strokeStyle = style;
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();
      };
      const hi = 'rgba(255, 255, 255, 0.35)';
      const sh = 'rgba(0, 0, 0, 0.28)';
      const hw = localW / 2;
      const hh = localH / 2;
      const bo = Math.max(2, scale * 0.03);
      if (side === 'bottom') {
        bevel([[-hw, -hh + bo], [hw, -hh + bo]], hi);
        bevel([[-hw, -hh + bandT], [hw, -hh + bandT]], sh);
      } else if (side === 'top') {
        bevel([[-hw, hh - bo], [hw, hh - bo]], hi);
        bevel([[-hw, hh - bandT], [hw, hh - bandT]], sh);
      } else if (side === 'left') {
        bevel([[hw - bo, -hh], [hw - bo, hh]], hi);
        bevel([[hw - bandT, -hh], [hw - bandT, hh]], sh);
      } else {
        bevel([[-hw + bo, -hh], [-hw + bo, hh]], hi);
        bevel([[-hw + bandT, -hh], [-hw + bandT, hh]], sh);
      }

      // Group marker text inside the band (property tiles only).
      if (tile.type === 'PROPERTY') {
        const marker = groupMarkers[tile.colorGroup];
        ctx.fillStyle = MARKER_DARK_TEXT_GROUPS.has(tile.colorGroup) ? tokens.tile.text : tokens.tile.textLight;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (!isSideStrip) {
          const cy = side === 'bottom' ? -hh + bandT / 2 : hh - bandT / 2;
          const px = fitFont(ctx, marker, localW * 0.8, bandT * 0.58);
          ctx.font = `800 ${px}px system-ui, sans-serif`;
          ctx.fillText(marker, 0, cy);
        } else {
          const cx = side === 'left' ? hw - bandT / 2 : -hw + bandT / 2;
          const px = Math.min(fitFont(ctx, marker, localH * 0.8, bandT * 0.66), bandT * 0.66);
          ctx.font = `800 ${px}px system-ui, sans-serif`;
          ctx.save();
          ctx.translate(cx, 0);
          ctx.rotate(side === 'left' ? -Math.PI / 2 : Math.PI / 2);
          ctx.fillText(marker, 0, 0);
          ctx.restore();
        }
        ctx.fillStyle = ink;
      }
    }

    // Neutral building strip next to the band, with ivory houses / dark+gold hotel.
    if (buildT > 0 && tile.type === 'PROPERTY') {
      ctx.fillStyle = tokens.tile.buildingStrip;
      if (side === 'bottom') ctx.fillRect(-localW / 2, -localH / 2 + bandT, localW, buildT);
      else if (side === 'top') ctx.fillRect(-localW / 2, localH / 2 - bandT - buildT, localW, buildT);
      else if (side === 'left') ctx.fillRect(localW / 2 - bandT - buildT, -localH / 2, buildT, localH);
      else ctx.fillRect(-localW / 2 + bandT, -localH / 2, buildT, localH);
      ctx.strokeStyle = withAlpha(tokens.tile.text, 0.2);
      ctx.lineWidth = Math.max(1, scale * 0.02);
      ctx.strokeRect(
        side === 'bottom' ? -localW / 2 : side === 'top' ? -localW / 2 : side === 'left' ? localW / 2 - bandT - buildT : -localW / 2 + bandT,
        side === 'bottom' ? -localH / 2 + bandT : side === 'top' ? localH / 2 - bandT - buildT : -localH / 2,
        isSideStrip ? buildT : localW,
        isSideStrip ? localH : buildT,
      );

      const angle = side === 'bottom' ? 0 : side === 'top' ? Math.PI : side === 'left' ? Math.PI / 2 : -Math.PI / 2;
      const stripLen = (isSideStrip ? localH : localW) * 0.9;
      const stripCx = side === 'bottom' || side === 'top' ? 0 : side === 'left' ? localW / 2 - bandT - buildT / 2 : -localW / 2 + bandT + buildT / 2;
      const stripCy = side === 'bottom' ? -localH / 2 + bandT + buildT / 2 : side === 'top' ? localH / 2 - bandT - buildT / 2 : 0;
      if (ps.buildings === 5) {
        drawHotelGlyph(ctx, stripCx, stripCy, Math.min(stripLen * 0.72, buildT * 2.4), buildT * 0.82, angle);
      } else {
        const n = ps.buildings;
        const size = Math.min(buildT * 0.88, stripLen / Math.max(1, n * 1.15));
        const step = n > 1 ? (stripLen - size) / (n - 1) : 0;
        for (let i = 0; i < n; i++) {
          const along = n > 1 ? -stripLen / 2 + size / 2 + i * step : 0;
          drawHouseGlyph(ctx, isSideStrip ? stripCx : along, isSideStrip ? along : stripCy, size, angle);
        }
      }
    }

    // Gold inset on corner tiles.
    if (isCorner) {
      const inset = Math.min(localW, localH) * 0.055;
      ctx.strokeStyle = withAlpha(tokens.colors.goldTrim, 0.9);
      ctx.lineWidth = Math.max(2, scale * 0.05);
      ctx.strokeRect(-localW / 2 + inset, -localH / 2 + inset, localW - inset * 2, localH - inset * 2);
    }

    if (ps.mortgaged) {
      ctx.fillStyle = tokens.texture.mortgagedDim;
      ctx.fillRect(-localW / 2, -localH / 2, localW, localH);
    }

    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const zoneTopY = -localH / 2 + localH * 0.04 + (!isCorner && side === 'bottom' ? bandT + buildT : 0);
    const zoneBottomY = localH / 2 - localH * 0.04 - (!isCorner && side === 'top' ? bandT + buildT : 0);
    const zoneH = Math.max(1, zoneBottomY - zoneTopY);
    const zoneCenterX =
      !isCorner && side === 'left' ? -(bandT + buildT) / 2 : !isCorner && side === 'right' ? (bandT + buildT) / 2 : 0;
    const bodyW = localW - (isSideStrip && !isCorner ? bandT + buildT : 0);
    const maxTextW = bodyW * 0.9;

    const lines = tileLabelLines(tile.name);
    const minDim = Math.min(localW, localH);
    let nameFontPx = minDim * (lines.length > 1 ? 0.23 : 0.24);
    for (const line of lines) nameFontPx = Math.min(nameFontPx, fitFont(ctx, line, maxTextW, nameFontPx));
    // Cap the name block height so a two-line name never runs into the icon/price rows.
    const maxNameBlockH = zoneH * (tile.icon ? 0.42 : 0.6);
    let lineH = nameFontPx * 1.14;
    let nameBlockH = lineH * lines.length;
    if (nameBlockH > maxNameBlockH) {
      nameFontPx *= maxNameBlockH / nameBlockH;
      lineH = nameFontPx * 1.14;
      nameBlockH = lineH * lines.length;
    }
    ctx.font = `700 ${nameFontPx}px system-ui, sans-serif`;
    const nameCenterY = zoneTopY + zoneH * 0.06 + nameBlockH / 2;
    const nameBottomY = nameCenterY + nameBlockH / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, zoneCenterX, nameCenterY - nameBlockH / 2 + lineH * (i + 0.5));
    });

    if (tile.icon) {
      const limitY = zoneTopY + zoneH * 0.8;
      const iconPx = Math.max(6, Math.min(localH * 0.3, zoneH * 0.34, (limitY - nameBottomY) * 1.5));
      const iconY = Math.min(limitY - iconPx * 0.4, nameBottomY + iconPx * 0.62);
      ctx.font = `${iconPx}px system-ui, sans-serif`;
      ctx.fillText(ICON_GLYPH[tile.icon], zoneCenterX, iconY);
    }

    const priceText = 'price' in tile ? formatMoney(tile.price) : tile.type === 'TAX' ? formatMoney(tile.amount) : null;
    if (priceText) {
      const priceFontPx = fitFont(ctx, priceText, maxTextW * 0.7, minDim * 0.17);
      ctx.font = `700 ${priceFontPx}px system-ui, sans-serif`;
      const textW = ctx.measureText(priceText).width;
      const pillW = textW + priceFontPx * 1.1;
      const pillH = priceFontPx * 1.55;
      const pillCx = zoneCenterX;
      const pillCy = zoneTopY + zoneH * (tile.icon ? 0.86 : 0.7);
      roundedRectPath(ctx, pillCx - pillW / 2, pillCy - pillH / 2, pillW, pillH, pillH / 2);
      ctx.fillStyle = withAlpha(ink === tokens.tile.text ? tokens.tile.text : tokens.tile.textLight, 0.08);
      ctx.fill();
      ctx.strokeStyle = withAlpha(ink === tokens.tile.text ? tokens.tile.text : tokens.tile.textLight, 0.22);
      ctx.lineWidth = Math.max(1, priceFontPx * 0.08);
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.fillText(priceText, pillCx, pillCy);
    }

    // Buildings are drawn on the neutral strip above (next to the band).

    if (ps.mortgaged) {
      const r = Math.min(localW, localH) * 0.16;
      const bx = -localW / 2 + r * 1.15;
      const by = localH / 2 - r * 1.15;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = tokens.texture.mortgagedBadge;
      ctx.fill();
      ctx.strokeStyle = tokens.texture.mortgagedBadgeStroke;
      ctx.lineWidth = Math.max(1, r * 0.14);
      ctx.stroke();
      ctx.font = `800 ${r * 1.15}px system-ui, sans-serif`;
      ctx.fillStyle = tokens.texture.mortgagedBadgeText;
      ctx.fillText('M', bx, by);
      ctx.fillStyle = ink;
    }

    // Owner chip: coloured disc with the player's initial.
    if (ps.ownerId) {
      const owner = playerById.get(ps.ownerId);
      if (owner) {
        const r = Math.min(localW, localH) * 0.12;
        ctx.beginPath();
        ctx.arc(localW / 2 - r * 1.15, -localH / 2 + r * 1.15, r, 0, Math.PI * 2);
        ctx.fillStyle = owner.color;
        ctx.fill();
        ctx.strokeStyle = tokens.texture.ownerChipStroke;
        ctx.lineWidth = Math.max(1, r * 0.18);
        ctx.stroke();
        ctx.font = `800 ${r * 1.1}px system-ui, sans-serif`;
        ctx.fillStyle = tokens.texture.ownerChipText;
        ctx.fillText((owner.name || '?').charAt(0).toUpperCase(), localW / 2 - r * 1.15, -localH / 2 + r * 1.15);
        ctx.fillStyle = ink;
      }
    }

    ctx.restore();

    // Tile outline + owner frame (unrotated, so the frame follows the rect).
    ctx.strokeStyle = tokens.texture.outline;
    ctx.lineWidth = Math.max(1, scale * 0.03);
    ctx.strokeRect(rx, ry, rw, rh);
    if (ps.ownerId) {
      const owner = playerById.get(ps.ownerId);
      if (owner) {
        ctx.strokeStyle = owner.color;
        ctx.lineWidth = Math.max(2, scale * 0.09);
        const inset = ctx.lineWidth / 2 + 1;
        ctx.strokeRect(rx + inset, ry + inset, rw - inset * 2, rh - inset * 2);
      }
    }
  }

  // Centre felt.
  const centreStart = 1.5 * scale;
  const centreSize = 9 * scale;
  ctx.fillStyle = tokens.texture.felt;
  ctx.fillRect(centreStart, centreStart, centreSize, centreSize);

  // Faint jaali lattice + vignette over the felt.
  ctx.save();
  ctx.beginPath();
  ctx.rect(centreStart, centreStart, centreSize, centreSize);
  ctx.clip();
  const jaaliStep = scale * 0.55;
  ctx.strokeStyle = withAlpha(tokens.colors.goldTrim, 0.14);
  ctx.lineWidth = Math.max(1, scale * 0.015);
  ctx.beginPath();
  for (let d = -centreSize; d <= centreSize; d += jaaliStep) {
    ctx.moveTo(centreStart + d, centreStart);
    ctx.lineTo(centreStart + d + centreSize, centreStart + centreSize);
    ctx.moveTo(centreStart + d + centreSize, centreStart);
    ctx.lineTo(centreStart + d, centreStart + centreSize);
  }
  ctx.stroke();
  ctx.fillStyle = withAlpha(tokens.colors.goldTrim, 0.17);
  const dotR = Math.max(1.2, scale * 0.032);
  for (let gx = centreStart + jaaliStep; gx < centreStart + centreSize; gx += jaaliStep) {
    for (let gy = centreStart + jaaliStep; gy < centreStart + centreSize; gy += jaaliStep) {
      ctx.beginPath();
      ctx.arc(gx, gy, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const vigCx = centreStart + centreSize / 2;
  const vigCy = centreStart + centreSize / 2;
  const vig = ctx.createRadialGradient(vigCx, vigCy, centreSize * 0.18, vigCx, vigCy, centreSize * 0.72);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.62, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.3)');
  ctx.fillStyle = vig;
  ctx.fillRect(centreStart, centreStart, centreSize, centreSize);
  ctx.restore();

  ctx.strokeStyle = withAlpha(tokens.colors.goldTrim, 0.35);
  ctx.lineWidth = Math.max(2, scale * 0.05);
  ctx.strokeRect(centreStart, centreStart, centreSize, centreSize);
  const innerInset = scale * 0.14;
  ctx.strokeStyle = withAlpha(tokens.colors.goldTrim, 0.18);
  ctx.lineWidth = Math.max(1.5, scale * 0.03);
  ctx.strokeRect(
    centreStart + innerInset,
    centreStart + innerInset,
    centreSize - innerInset * 2,
    centreSize - innerInset * 2,
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Signature of everything the texture/tokens depend on (regen only then). */
function boardSignature(state: GameState): string {
  let sig = state.players.map((p) => `${p.id}:${p.color}`).join(',');
  sig += '|';
  for (let id = 0; id < 40; id++) {
    const ps = state.props[id];
    if (ps && (ps.ownerId || ps.mortgaged || ps.buildings > 0)) sig += `${id}:${ps.ownerId ?? ''}:${ps.mortgaged ? 1 : 0}:${ps.buildings};`;
  }
  sig += `|${state.players.map((p) => p.position).join(',')}`;
  return sig;
}

const TOKEN_RADIUS = 0.23;
// Raised tile boxes sit on the slab (top at 0.175); the printed face plane lies on their tops.
const TILE_BOX_HEIGHT = 0.12;
const TILE_BOX_CENTER_Y = 0.175 + TILE_BOX_HEIGHT / 2;
const BOARD_TOP_Y = 0.175 + TILE_BOX_HEIGHT + 0.002;
const TOKEN_BASE_Y = BOARD_TOP_Y + 0.18;
const SHADOW_Y = BOARD_TOP_Y + 0.007;
const HOP_HEIGHT = 0.3;
const EMPTY_EVENTS: GameEvent[] = [];

function tokenWorldPosition(tile: number, playerIndex: number): { x: number; z: number } {
  const pos = tileIndexToPosition(tile);
  const maxOx = Math.max(0, pos.width / 2 - TOKEN_RADIUS - 0.07);
  const maxOz = Math.max(0, pos.depth / 2 - TOKEN_RADIUS - 0.07);
  const i = ((playerIndex % 6) + 6) % 6;
  let ox = 0;
  let oz = 0;
  if (pos.width >= pos.depth) {
    ox = ((i % 3) - 1) * maxOx;
    oz = (Math.floor(i / 3) - 0.5) * 2 * maxOz;
  } else {
    ox = (i % 2 === 0 ? -1 : 1) * maxOx;
    oz = (Math.floor(i / 2) - 1) * maxOz;
  }
  // Cluster tokens in the tile body: shrink the grid toward the centre and
  // shift off the inner band/building strip so the name row stays readable.
  const SPREAD = 0.55;
  ox *= SPREAD;
  oz *= SPREAD;
  const isCornerTile = pos.width >= 1.5 && pos.depth >= 1.5;
  if (isCornerTile) {
    ox += (pos.x > 0 ? 1 : -1) * 0.2;
    oz += (pos.z > 0 ? 1 : -1) * 0.2;
  } else {
    const side = sideFor(tile);
    if (side === 'bottom') oz += 0.24;
    else if (side === 'top') oz -= 0.24;
    else if (side === 'left') ox -= 0.28;
    else ox += 0.28;
  }
  const limX = Math.max(0, pos.width / 2 - TOKEN_RADIUS - 0.02);
  const limZ = Math.max(0, pos.depth / 2 - TOKEN_RADIUS - 0.02);
  ox = Math.min(limX, Math.max(-limX, ox));
  oz = Math.min(limZ, Math.max(-limZ, oz));
  return { x: pos.x + ox, z: pos.z + oz };
}

function tokenRenderPosition(
  renderState: TokenRenderState | undefined,
  fallbackTile: number,
  playerIndex: number,
): [number, number, number] {
  if (!renderState || renderState.kind === 'idle') {
    const world = tokenWorldPosition(renderState?.toTile ?? fallbackTile, playerIndex);
    return [world.x, TOKEN_BASE_Y, world.z];
  }
  const from = tokenWorldPosition(renderState.fromTile, playerIndex);
  const to = tokenWorldPosition(renderState.toTile, playerIndex);
  const t = renderState.progress;
  const eased = renderState.kind === 'arc' ? t * t * (3 - 2 * t) : t;
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const height =
    renderState.kind === 'arc' ? Math.min(1.6, Math.max(0.6, 0.5 + distance * 0.08)) : HOP_HEIGHT;
  return [
    from.x + (to.x - from.x) * eased,
    TOKEN_BASE_Y + Math.sin(Math.PI * t) * height,
    from.z + (to.z - from.z) * eased,
  ];
}

/** Builds one player token (pawn-like stacked primitive + fake shadow disc). Kept behind a factory so a GLB model can replace the primitive later. */
export function createTokenMesh(player: Pick<Player, 'color'>): THREE.Group {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.35, metalness: 0.05 });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, TOKEN_RADIUS, 0.18, 24), material);
  base.position.y = -0.09;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.2, 20), material);
  stem.position.y = 0.08;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 16), material);
  head.position.y = 0.24;
  head.scale.y = 0.85;

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.3, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  shadow.name = 'token-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = SHADOW_Y - TOKEN_BASE_Y;
  shadow.renderOrder = 1;

  group.add(base, stem, head, shadow);
  group.userData.shadow = shadow;
  return group;
}

function disposeTokenMesh(mesh: THREE.Group): void {
  mesh.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      const material = child.material;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material.dispose();
    }
  });
}

function applyTokenPositions(
  meshes: ReadonlyMap<string, THREE.Group>,
  tracker: TokenTracker,
  players: readonly Player[],
): void {
  players.forEach((player, index) => {
    const mesh = meshes.get(player.id);
    if (!mesh) return;
    const [x, y, z] = tokenRenderPosition(tracker.getRenderState(player.id), player.position, index);
    mesh.position.set(x, y, z);
    const shadow = mesh.userData.shadow as THREE.Mesh | undefined;
    if (shadow) {
      shadow.position.y = SHADOW_Y - y;
      const lift = Math.max(0, y - TOKEN_BASE_Y);
      const s = Math.max(0.62, 1 - lift * 0.22);
      shadow.scale.set(s, s, s);
    }
  });
}

function Tokens({ state, events, eventBatchId }: { state: GameState; events: GameEvent[]; eventBatchId: number }) {
  const invalidate = useThree((s) => s.invalidate);
  const trackerRef = useRef<TokenTracker | null>(null);
  if (!trackerRef.current) trackerRef.current = new TokenTracker(state.players);
  const processedBatchRef = useRef(eventBatchId);
  const latestPlayersRef = useRef(state.players);
  latestPlayersRef.current = state.players;
  const meshCacheRef = useRef(new Map<string, THREE.Group>());

  const visiblePlayers = state.players.filter((p) => !p.bankrupt);
  const meshes = new Map<string, THREE.Group>();
  for (const player of visiblePlayers) {
    const key = `${player.id}:${player.color}`;
    let mesh = meshCacheRef.current.get(key);
    if (!mesh) {
      mesh = createTokenMesh(player);
      meshCacheRef.current.set(key, mesh);
    }
    meshes.set(player.id, mesh);
  }

  useEffect(() => {
    const tracker = trackerRef.current!;
    if (eventBatchId > processedBatchRef.current) {
      processedBatchRef.current = eventBatchId;
      if (document.hidden || prefersReducedMotion()) {
        tracker.snapToState(state.players);
      } else {
        tracker.applyEvents(events, state.cards);
      }
    }
    tracker.syncToState(state.players);
    applyTokenPositions(meshes, tracker, state.players);
    if (tracker.hasActiveAnimations()) invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, events, eventBatchId, invalidate]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      trackerRef.current?.snapToState(latestPlayersRef.current);
      invalidate();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [invalidate]);

  useEffect(() => {
    const cache = meshCacheRef.current;
    return () => {
      trackerRef.current?.clear();
      cache.forEach(disposeTokenMesh);
      cache.clear();
    };
  }, []);

  useFrame((_, delta) => {
    const tracker = trackerRef.current;
    if (!tracker) return;
    if (tracker.hasActiveAnimations() && !document.hidden) {
      tracker.advance(delta * 1000);
    }
    applyTokenPositions(meshes, tracker, state.players);
    if (tracker.hasActiveAnimations()) invalidate();
  });

  return (
    <group>
      {visiblePlayers.map((player) => {
        const mesh = meshes.get(player.id)!;
        const index = state.players.findIndex((p) => p.id === player.id);
        const tile = trackerRef.current?.getCurrentTile(player.id) ?? player.position;
        const world = tokenWorldPosition(tile, index);
        return <primitive key={player.id} object={mesh} position={[world.x, TOKEN_BASE_Y, world.z]} />;
      })}
    </group>
  );
}

/** Re-render a demand-frameloop canvas whenever the visible board state changes. */
function DemandRefresh({ signature }: { signature: string }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [signature, invalidate]);
  return null;
}

function CameraRig() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const perspective = camera as THREE.PerspectiveCamera;
    perspective.fov = BOARD_CAMERA_FOV_DEG;
    perspective.position.set(...cameraPositionForAspect(aspect));
    perspective.lookAt(0, 0, 0);
    perspective.updateProjectionMatrix();
    invalidate();
  }, [camera, size, invalidate]);
  return null;
}

export interface Board3DProps {
  state: GameState;
  /** Raw events from the latest action/snapshot, for token animation. */
  events?: GameEvent[];
  /** Monotonically increasing batch id; each batch is processed at most once. */
  eventBatchId?: number;
  /** Use a 1536px texture instead of 2048px (small screens). */
  smallScreen?: boolean;
  /** Called when the WebGL context is lost so the parent can fall back to 2D. */
  onContextLost?: () => void;
}

export default function Board3D({
  state,
  events = EMPTY_EVENTS,
  eventBatchId = 0,
  smallScreen = false,
  onContextLost,
}: Board3DProps) {
  const stateRef = useRef(state);
  stateRef.current = state;
  const signature = useMemo(() => boardSignature(state), [state]);
  const size = smallScreen ? 1536 : 2048;

  const texture = useMemo(
    () => createBoardTexture(stateRef.current, size),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, size],
  );

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  // Raised tile boxes: three shared geometries (wide/tall/corner) + one shared
  // material per tile type, so ~40 tiles cost ~40 draw calls and no extra programs.
  const tileBoxes = useMemo(() => {
    const GAP = 0.05;
    const geoWide = new THREE.BoxGeometry(1.5 - GAP, TILE_BOX_HEIGHT, 1 - GAP);
    const geoTall = new THREE.BoxGeometry(1 - GAP, TILE_BOX_HEIGHT, 1.5 - GAP);
    const geoCorner = new THREE.BoxGeometry(1.5 - GAP, TILE_BOX_HEIGHT, 1.5 - GAP);
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    for (const [type, color] of Object.entries(tokens.texture.byType)) {
      materials.set(type, new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0 }));
    }
    const fallback = new THREE.MeshStandardMaterial({ color: tokens.texture.slab, roughness: 0.85, metalness: 0 });
    return { geoWide, geoTall, geoCorner, materials, fallback };
  }, []);

  useEffect(() => {
    return () => {
      tileBoxes.geoWide.dispose();
      tileBoxes.geoTall.dispose();
      tileBoxes.geoCorner.dispose();
      tileBoxes.materials.forEach((m) => m.dispose());
      tileBoxes.fallback.dispose();
    };
  }, [tileBoxes]);

  // Ignore context-lost/teardown events fired while unmounting (e.g. after the
  // user deliberately toggles back to 2D), so no spurious error banner appears.
  const disposedRef = useRef(false);
  useEffect(() => {
    return () => {
      disposedRef.current = true;
    };
  }, []);

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      shadows={false}
      camera={{ position: cameraPositionForAspect(1), fov: BOARD_CAMERA_FOV_DEG, near: 0.5, far: 120 }}
      onCreated={(s) => {
        s.camera.lookAt(0, 0, 0);
        s.gl.domElement.addEventListener(
          'webglcontextlost',
          (e) => {
            e.preventDefault();
            if (!disposedRef.current) onContextLost?.();
          },
          { once: true },
        );
      }}
      onError={() => {
        if (!disposedRef.current) onContextLost?.();
      }}
      style={{ width: '100%', height: '100%' }}
    >
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#fff2df', tokens.texture.felt, 0.35]} />
      <directionalLight position={[-6, 14, 7]} color="#ffd9a0" intensity={1.2} />
      <CameraRig />
      <DemandRefresh signature={signature} />
      <group>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[BOARD_UNITS + 0.5, 0.35, BOARD_UNITS + 0.5]} />
          <meshStandardMaterial color={tokens.texture.slab} roughness={0.85} metalness={0} />
        </mesh>
        {BOARD_TILES.map((tile) => {
          const p = tileIndexToPosition(tile.id);
          const geometry =
            p.width >= 1.5 && p.depth >= 1.5 ? tileBoxes.geoCorner : p.width > p.depth ? tileBoxes.geoWide : tileBoxes.geoTall;
          return (
            <mesh
              key={tile.id}
              geometry={geometry}
              material={tileBoxes.materials.get(tile.type) ?? tileBoxes.fallback}
              position={[p.x, TILE_BOX_CENTER_Y, p.z]}
            />
          );
        })}
        <mesh rotation-x={-Math.PI / 2} position={[0, BOARD_TOP_Y, 0]}>
          <planeGeometry args={[BOARD_UNITS, BOARD_UNITS]} />
          <meshStandardMaterial map={texture} roughness={0.9} metalness={0} />
        </mesh>
      </group>
      <Tokens state={state} events={events} eventBatchId={eventBatchId} />
    </Canvas>
  );
}
