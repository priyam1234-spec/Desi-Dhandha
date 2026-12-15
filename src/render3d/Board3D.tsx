/**
 * Optional 3D board (react-three-fiber). Read-only view: it takes the engine
 * GameState as a prop (same prop GameBoard gets) and never dispatches actions.
 * The whole board face — tile colours, names, prices, ownership, buildings,
 * mortgages — is drawn into ONE CanvasTexture from boardData (no drei <Text>,
 * no CDN fonts). Player tokens are pawn-style pieces positioned from
 * state (with a fake ground shadow). Loaded lazily via React.lazy so the 2D bundle stays small.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { BoxGeometry, BufferAttribute, BufferGeometry, Camera, CanvasTexture, CircleGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3 } from 'three';
import { BOARD_TILES, formatMoney, getTile, isOwnable } from '../data/boardData.ts';
import type { BoardTile, TileIcon } from '../data/boardData.ts';
import type { GameEvent, GameState, Player } from '../engine/types.ts';
import { prefersReducedMotion, useReducedMotion } from '../ui/motion.ts';
import { BOARD_UNITS, TOKEN_FOOTPRINT_RADIUS, rotatedSideTextLayout, sideFor, tileIdAtPoint, tileIndexToPosition, tileTextZoneRectWithStrips, tokenRadiusForCount, tokenSlotPosition } from './layout.ts';
import { BOARD_CAMERA_FOV_DEG, cameraPositionForAspect } from './camera.ts';
import {
  AZIMUTH_PER_PX,
  DEFAULT_CAMERA_VIEW,
  ELEVATION_PRESETS,
  FOLLOW_PAUSE_MS,
  MAX_ELEVATION_DEG,
  MIN_ELEVATION_DEG,
  TAP_MOVE_PX,
  azimuthOf,
  cameraDistanceForView,
  cameraPositionForView,
  clampCameraView,
  classifyDragAxis,
  classifyPinchGesture,
  currentElevationPresetId,
  cycleElevationPreset,
  elevationOf,
  focusCameraViewForTile,
  followTargetPoint,
  initialDprCap,
  interpolateCameraView,
  isFitView,
  isFollowPaused,
  isTap,
  maxZoomForViewport,
  moveTargetBy,
  parseCameraSettings,
  recenterCameraView,
  rotateCameraView,
  screenDragTargetDelta,
  shouldSnapCamera,
  shouldStepDownDpr,
  stepDownDpr,
  tiltCameraView,
  zoomAboutBoardPoint,
} from './cameraControl.ts';
import type { BoardPoint, CameraViewState, CameraViewport, PinchGestureKind } from './cameraControl.ts';
import { TILE_LABEL_SHORT_MAX_CHARS, tileLabelLines, tileLabelShortForm } from './tileLabels.ts';
import { tileDisplayName } from '../utils/tileDisplayName.ts';
import { groupColors, groupMarkers, tokens, withAlpha } from '../theme/tokens.ts';
import { TokenTracker } from './tokenAnimation.ts';
import type { TokenRenderState } from './tokenAnimation.ts';
import { DiceQueue, initialDiceValues, parseDiceOverride } from './diceAnimation.ts';
import { Dice3D } from './Dice3D.tsx';
import { HOVER_DWELL_MS, describeSpecialTile, placeTip, shouldShowHoverTip } from './hoverTip.ts';
import { Z_INDEX } from './overlapLayout.ts';
import { OWNER_PLATE_Y_OFFSET, OWNER_TINT_OPACITY, ownerTintChanged, ownerTintPlates, ownerTintSignature } from './ownerTint.ts';
import {
  BUILDING_DROP_HEIGHT,
  HOUSE_DROP_MS,
  HOUSE_SHRINK_MS,
  buildingPlacements,
  buildingSignature,
  diffBuildingEvents,
} from './buildings.ts';
import type { BuildingAnimEvent, BuildingPlacement, BuildingPlacements, LockBadgePlacement } from './buildings.ts';
import { colorName } from '../data/colorNames.ts';
import { TipBody } from '../ui/Tile.tsx';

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
  if (tile.type === 'CHANCE') return tokens.texture.chanceStrip;
  if (tile.type === 'COMMUNITY_CHEST') return tokens.texture.chestStrip;
  return null;
}

// Band marker text is dark on the light groups, ivory on the dark ones (mirrors 2D Tile).
const MARKER_DARK_TEXT_GROUPS = new Set(['LIGHT_BLUE', 'YELLOW', 'ORANGE']);

/** Draws the whole board face into a canvas and wraps it in a CanvasTexture. */
function createBoardTexture(
  state: GameState,
  size: number,
  showGroupLabels = false,
  smallScreen = false,
): CanvasTexture {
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

    ctx.save();
    ctx.translate(rx + rw / 2, ry + rh / 2);

    const strip = tileStripColor(tile);
    const isSideStrip = side === 'left' || side === 'right';
    // Fixed-size band on the INNER edge (toward board centre, matching 2D Tile).
    // 3D houses/hotels are real meshes standing on the band (see Buildings
    // in this file) — the texture draws only static content.
    const bandT = isCorner ? 0 : isSideStrip ? localW * 0.18 : localH * 0.18;
    if (strip && !isCorner) {
      ctx.fillStyle = strip;
      if (side === 'bottom') ctx.fillRect(-localW / 2, -localH / 2, localW, bandT);
      else if (side === 'top') ctx.fillRect(-localW / 2, localH / 2 - bandT, localW, bandT);
      else if (side === 'left') ctx.fillRect(localW / 2 - bandT, -localH / 2, bandT, localH);
      else ctx.fillRect(-localW / 2, -localH / 2, bandT, localH);

      const hw = localW / 2;
      const hh = localH / 2;

      // Optional group marker text inside the band (property tiles only).
      if (showGroupLabels && tile.type === 'PROPERTY') {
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

    // Buildings are real 3D meshes standing on the colour band (Buildings
    // below); band + lock strip stay reserved in the text zone for every
    // property tile so mesh placement never shifts the text.

    if (ps.mortgaged) {
      ctx.fillStyle = tokens.texture.mortgagedDim;
      ctx.fillRect(-localW / 2, -localH / 2, localW, localH);
    }

    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Text zone: lane-free rect (tileTextZoneRectWithStrips) already clipped
    // by the inner colour/building strips and padding. Canvas local coords
    // map 1:1 to world offsets (x = dx * scale, y = dz * scale), so tokens
    // confined to the lane can never sit on name/price/icon text drawn here.
    const textZone = tileTextZoneRectWithStrips(tile.id, tile.type === 'PROPERTY');
    const zoneMinX = textZone.minDx * scale;
    const zoneMaxX = textZone.maxDx * scale;
    const zoneMinY = textZone.minDz * scale;
    const zoneMaxY = textZone.maxDz * scale;
    const zoneTopY = zoneMinY;
    const zoneBottomY = zoneMaxY;
    const zoneH = Math.max(1, zoneBottomY - zoneTopY);
    const zoneCenterX = (zoneMinX + zoneMaxX) / 2;
    const zoneCenterY = (zoneMinY + zoneMaxY) / 2;
    const bodyW = Math.max(1, zoneMaxX - zoneMinX);
    const maxTextW = bodyW * 0.88;

    // Tiles with a 3D short form stay on one line at full fitted size;
    // everything else wraps the shared 2D display name.
    const shortForm = tileLabelShortForm(tile.id);
    const lines = shortForm
      ? [shortForm]
      : tileLabelLines(
          tileDisplayName(tile.id),
          smallScreen ? TILE_LABEL_SHORT_MAX_CHARS : undefined,
        );
    const minDim = Math.min(localW, localH);
    const priceText = 'price' in tile ? formatMoney(tile.price) : tile.type === 'TAX' ? formatMoney(tile.amount) : null;
    const rotLayout = rotatedSideTextLayout(
      tile.id,
      tile.type === 'PROPERTY',
      Boolean(tile.icon),
      Boolean(priceText),
    );

    if (rotLayout) {
      // Left/right tiles: name/icon/price run along the zone's longer (z)
      // span as one rotated block (letter tops toward the lane/outer edge;
      // left reads bottom-to-top, right top-to-bottom) so the lane+band
      // clipped upright width doesn't crush the font. Fonts fit along the
      // span; block heights share the across budget from the layout.
      const alongPx = rotLayout.along * scale;
      let nameFontPx = minDim * (lines.length > 1 ? 0.28 : 0.29);
      for (const line of lines) nameFontPx = Math.min(nameFontPx, fitFont(ctx, line, alongPx * 0.88, nameFontPx));
      const priceFontPx = priceText
        ? Math.min(fitFont(ctx, priceText, alongPx * 0.88, minDim * 0.195), rotLayout.priceFont * scale)
        : 0;
      const iconPx = tile.icon ? Math.max(6, Math.min(rotLayout.iconSize * scale, alongPx * 0.2)) : 0;
      const gapAfterName = rotLayout.gapAfterName * scale;
      const gapAfterIcon = rotLayout.gapAfterIcon * scale;
      let lineH = nameFontPx * 1.14;
      let nameBlockH = lineH * lines.length;
      const maxNameBlockPx = rotLayout.maxNameBlock * scale;
      if (nameBlockH > maxNameBlockPx && nameBlockH > 0) {
        nameFontPx *= maxNameBlockPx / nameBlockH;
        lineH = nameFontPx * 1.14;
        nameBlockH = lineH * lines.length;
      }
      const iconBlockH = iconPx * 1.1;
      const priceBlockH = priceFontPx * 1.18;
      const totalBlockH =
        nameBlockH + gapAfterName + (iconPx ? iconBlockH : 0) + gapAfterIcon + (priceFontPx ? priceBlockH : 0);
      // The stacked block fits the across budget by construction:
      // nameBlockH ≤ maxNameBlockPx and price/icon/gaps were reserved in it.

      ctx.save();
      ctx.translate(zoneCenterX, zoneCenterY);
      ctx.rotate(rotLayout.angle);
      ctx.strokeStyle = 'rgba(8, 8, 10, 0.55)';
      ctx.lineJoin = 'round';
      ctx.font = `700 ${nameFontPx}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(1, nameFontPx * 0.07);
      lines.forEach((line, i) => {
        const y = -totalBlockH / 2 + lineH * (i + 0.5);
        ctx.strokeText(line, 0, y);
        ctx.fillText(line, 0, y);
      });
      let blockY = -totalBlockH / 2 + nameBlockH + gapAfterName;
      if (tile.icon && iconPx) {
        ctx.font = `${iconPx}px system-ui, sans-serif`;
        ctx.fillText(ICON_GLYPH[tile.icon], 0, blockY + iconBlockH / 2);
        blockY += iconBlockH + gapAfterIcon;
      }
      if (priceText && priceFontPx) {
        ctx.font = `600 ${priceFontPx}px system-ui, sans-serif`;
        ctx.fillStyle = tokens.colors.gold;
        ctx.lineWidth = Math.max(1, priceFontPx * 0.08);
        ctx.strokeText(priceText, 0, blockY + priceBlockH / 2);
        ctx.fillText(priceText, 0, blockY + priceBlockH / 2);
        ctx.fillStyle = ink;
      }
      ctx.restore();
    } else {
      let nameFontPx = minDim * (lines.length > 1 ? 0.28 : 0.29);
      for (const line of lines) nameFontPx = Math.min(nameFontPx, fitFont(ctx, line, maxTextW, nameFontPx));
      // Cap the name block height so a two-line name never runs into the icon/price rows.
      const maxNameBlockH = zoneH * (tile.icon ? 0.46 : 0.64);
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
      // Thin dark outline under the cream fill keeps the name legible where it
      // nears the coloured band or catches the light on the raised boxes.
      ctx.strokeStyle = 'rgba(8, 8, 10, 0.55)';
      ctx.lineWidth = Math.max(1, nameFontPx * 0.07);
      ctx.lineJoin = 'round';
      lines.forEach((line, i) => {
        const y = nameCenterY - nameBlockH / 2 + lineH * (i + 0.5);
        ctx.strokeText(line, zoneCenterX, y);
        ctx.fillText(line, zoneCenterX, y);
      });

      if (tile.icon) {
        const limitY = zoneTopY + zoneH * 0.8;
        const iconPx = Math.max(6, Math.min(localH * 0.3, zoneH * 0.34, (limitY - nameBottomY) * 1.5));
        const iconY = Math.min(limitY - iconPx * 0.4, nameBottomY + iconPx * 0.62);
        ctx.font = `${iconPx}px system-ui, sans-serif`;
        ctx.fillText(ICON_GLYPH[tile.icon], zoneCenterX, iconY);
      }

      if (priceText) {
        const priceFontPx = fitFont(ctx, priceText, maxTextW, minDim * 0.195);
        ctx.font = `600 ${priceFontPx}px system-ui, sans-serif`;
        ctx.fillStyle = tokens.colors.gold;
        ctx.strokeStyle = 'rgba(8, 8, 10, 0.55)';
        ctx.lineWidth = Math.max(1, priceFontPx * 0.08);
        ctx.lineJoin = 'round';
        const priceY = zoneTopY + zoneH * (tile.icon ? 0.88 : 0.78);
        ctx.strokeText(priceText, zoneCenterX, priceY);
        ctx.fillText(priceText, zoneCenterX, priceY);
        ctx.fillStyle = ink;
      }
    }

    // Buildings and the mortgage lock badge are meshes (Buildings below),
    // not texture content; the mortgaged dim above is the only texture cue.

    // Owner signal is the thin coloured frame only (drawn below, unrotated).

    ctx.restore();

    // Tile outline + owner frame (unrotated, so the frame follows the rect).
    ctx.strokeStyle = tokens.texture.outline;
    ctx.lineWidth = Math.max(1, scale * 0.03);
    ctx.strokeRect(rx, ry, rw, rh);
    if (ps.ownerId) {
      const owner = playerById.get(ps.ownerId);
      if (owner) {
        ctx.strokeStyle = owner.color;
        ctx.lineWidth = Math.max(1.5, scale * 0.055);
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

  // Gold hairline frame around the whole board face.
  const frameInset = scale * 0.045;
  ctx.strokeStyle = withAlpha(tokens.colors.goldTrim, 0.75);
  ctx.lineWidth = Math.max(1.5, scale * 0.03);
  ctx.strokeRect(frameInset, frameInset, size - frameInset * 2, size - frameInset * 2);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // Steep 65° camera: anisotropy 8 covers the grazing bottom edge texels;
  // mipmaps (explicit here) keep minification shimmer-free at fit view.
  texture.anisotropy = smallScreen ? 2 : 4;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Signature of everything the texture depends on (regen only then).
 *  Buildings are meshes now, so building counts are excluded — buying a
 *  house never redraws the board texture. Mortgage stays (texture dim). */
function boardSignature(state: GameState, showGroupLabels = false, smallScreen = false): string {
  let sig = state.players.map((p) => `${p.id}:${p.color}`).join(',');
  sig += '|';
  for (let id = 0; id < 40; id++) {
    const ps = state.props[id];
    if (ps && (ps.ownerId || ps.mortgaged)) sig += `${id}:${ps.ownerId ?? ''}:${ps.mortgaged ? 1 : 0};`;
  }
  sig += `|labels:${showGroupLabels ? 1 : 0}|small:${smallScreen ? 1 : 0}`;
  return sig;
}

const TOKEN_RADIUS = TOKEN_FOOTPRINT_RADIUS;
// Raised tile boxes sit on the slab (top at 0.175); the printed face plane lies on their tops.
const TILE_BOX_HEIGHT = 0.12;
const TILE_BOX_CENTER_Y = 0.175 + TILE_BOX_HEIGHT / 2;
const BOARD_TOP_Y = 0.175 + TILE_BOX_HEIGHT + 0.002;
const TOKEN_BASE_Y = BOARD_TOP_Y + 0.15;
const SHADOW_Y = BOARD_TOP_Y + 0.007;
// Real building/lock meshes stand just above the owner-colour plates.
const BUILDING_BASE_Y = BOARD_TOP_Y + OWNER_PLATE_Y_OFFSET + 0.003;
const LOCK_BADGE_Y = BOARD_TOP_Y + OWNER_PLATE_Y_OFFSET + 0.005;
const HOP_HEIGHT = 0.3;
const EMPTY_EVENTS: GameEvent[] = [];

interface TokenSlots {
  /** Per-player slot index among the (alive) players sharing their tile. */
  slots: Map<string, number>;
  /** Occupant count per tile (alive players whose state position is the tile). */
  counts: Map<number, number>;
  /** Authoritative state position per player. */
  positions: Map<string, number>;
}

/** Per-tile occupancy slots in player order (mirrors GameBoard's 2D slots). */
function buildTokenSlots(players: readonly Player[]): TokenSlots {
  const slots = new Map<string, number>();
  const counts = new Map<number, number>();
  const positions = new Map<string, number>();
  for (const p of players) {
    positions.set(p.id, p.position);
    if (p.bankrupt) continue;
    const slot = counts.get(p.position) ?? 0;
    slots.set(p.id, slot);
    counts.set(p.position, slot + 1);
  }
  return { slots, counts, positions };
}

/**
 * Slot/count for a token on `tile`. A player whose state position is the
 * tile uses their occupancy slot; a token hopping away from (or toward) a
 * tile it doesn't occupy yet is appended after that tile's current
 * occupants, so hop endpoints stay put while the queue drains.
 */
function resolveTokenSlot(playerId: string, tile: number, info: TokenSlots): { slot: number; count: number } {
  const occupants = info.counts.get(tile) ?? 0;
  if (info.positions.get(playerId) === tile) {
    return { slot: info.slots.get(playerId) ?? occupants, count: Math.max(1, occupants) };
  }
  return { slot: occupants, count: occupants + 1 };
}

function tokenWorldPosition(tile: number, slot: number, count: number): { x: number; z: number } {
  return tokenSlotPosition(tile, slot, count);
}

function tokenRenderPosition(
  renderState: TokenRenderState | undefined,
  fallbackTile: number,
  playerId: string,
  info: TokenSlots,
): [number, number, number] {
  const worldFor = (tile: number) => {
    const { slot, count } = resolveTokenSlot(playerId, tile, info);
    return tokenWorldPosition(tile, slot, count);
  };
  if (!renderState || renderState.kind === 'idle') {
    const world = worldFor(renderState?.toTile ?? fallbackTile);
    return [world.x, TOKEN_BASE_Y, world.z];
  }
  const from = worldFor(renderState.fromTile);
  const to = worldFor(renderState.toTile);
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
export function createTokenMesh(player: Pick<Player, 'color'>): Group {
  const group = new Group();
  const material = new MeshStandardMaterial({ color: player.color, roughness: 0.35, metalness: 0.05 });

  const base = new Mesh(new CylinderGeometry(0.14, TOKEN_RADIUS, 0.15, 24), material);
  base.position.y = -0.075;
  const stem = new Mesh(new CylinderGeometry(0.09, 0.115, 0.17, 20), material);
  stem.position.y = 0.065;
  const head = new Mesh(new SphereGeometry(0.125, 20, 16), material);
  head.position.y = 0.2;
  head.scale.y = 0.85;

  const shadow = new Mesh(
    new CircleGeometry(0.22, 24),
    new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  shadow.name = 'token-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = SHADOW_Y - TOKEN_BASE_Y;
  shadow.renderOrder = 1;

  group.add(base, stem, head, shadow);
  group.userData.shadow = shadow;
  group.userData.material = material;
  return group;
}

function disposeTokenMesh(mesh: Group): void {
  mesh.traverse((child) => {
    if (child instanceof Mesh) {
      child.geometry.dispose();
      const material = child.material;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material.dispose();
    }
  });
}

function applyTokenPositions(
  meshes: ReadonlyMap<string, Group>,
  tracker: TokenTracker,
  players: readonly Player[],
  currentId: string | undefined,
): void {
  const info = buildTokenSlots(players);
  players.forEach((player) => {
    const mesh = meshes.get(player.id);
    if (!mesh) return;
    const [x, y, z] = tokenRenderPosition(tracker.getRenderState(player.id), player.position, player.id, info);
    mesh.position.set(x, y, z);
    // Scale the pawn to its lane slot radius so 4-6 tokens on one tile stay
    // inside the lane (tokenRadiusForCount); shadow offset is counter-scaled
    // by the group scale so it stays on the board plane while hopping.
    const { count } = resolveTokenSlot(player.id, player.position, info);
    const pawnScale = tokenRadiusForCount(count) / TOKEN_FOOTPRINT_RADIUS;
    mesh.scale.setScalar(pawnScale);
    // The active player's pawn glows faintly gold so it stays easy to find
    // at the smaller token size.
    const material = mesh.userData.material as MeshStandardMaterial | undefined;
    if (material) {
      if (player.id === currentId) {
        material.emissive.set(tokens.colors.gold);
        material.emissiveIntensity = 0.38;
      } else {
        material.emissiveIntensity = 0;
      }
    }
    const shadow = mesh.userData.shadow as Mesh | undefined;
    if (shadow) {
      shadow.position.y = (SHADOW_Y - y) / pawnScale;
      const lift = Math.max(0, y - TOKEN_BASE_Y);
      const s = Math.max(0.62, 1 - lift * 0.22);
      shadow.scale.set(s, s, s);
    }
  });
}

/**
 * Focus marker for the tapped tile: a gold outline plus raised corner
 * brackets, so the focused tile is identifiable by shape as well as colour
 * (never colour alone). Static geometry — no per-frame animation, so the
 * demand frameloop still rests.
 */
function FocusHighlight({ tileId }: { tileId: number }) {
  const pos = tileIndexToPosition(tileId);
  const w = pos.width + 0.1;
  const d = pos.depth + 0.1;
  const y = BOARD_TOP_Y + 0.03;
  const bar = 0.05;
  const bracketLenX = Math.min(0.4, w * 0.36);
  const bracketLenZ = Math.min(0.4, d * 0.36);
  const bracketT = 0.09;
  const bracketY = y + 0.035;
  const corners: Array<{ sx: 1 | -1; sz: 1 | -1 }> = [
    { sx: -1, sz: -1 },
    { sx: 1, sz: -1 },
    { sx: -1, sz: 1 },
    { sx: 1, sz: 1 },
  ];
  return (
    <group position={[pos.x, 0, pos.z]}>
      {/* Outline */}
      <mesh position={[0, y, -d / 2]}>
        <boxGeometry args={[w, 0.02, bar]} />
        <meshBasicMaterial color={tokens.colors.gold} toneMapped={false} />
      </mesh>
      <mesh position={[0, y, d / 2]}>
        <boxGeometry args={[w, 0.02, bar]} />
        <meshBasicMaterial color={tokens.colors.gold} toneMapped={false} />
      </mesh>
      <mesh position={[-w / 2, y, 0]}>
        <boxGeometry args={[bar, 0.02, d]} />
        <meshBasicMaterial color={tokens.colors.gold} toneMapped={false} />
      </mesh>
      <mesh position={[w / 2, y, 0]}>
        <boxGeometry args={[bar, 0.02, d]} />
        <meshBasicMaterial color={tokens.colors.gold} toneMapped={false} />
      </mesh>
      {/* Raised corner brackets */}
      {corners.map(({ sx, sz }) => (
        <group key={`${sx}:${sz}`}>
          <mesh position={[sx * (w / 2) - sx * (bracketLenX / 2), bracketY, sz * (d / 2)]}>
            <boxGeometry args={[bracketLenX, 0.045, bracketT]} />
            <meshBasicMaterial color={tokens.colors.gold} toneMapped={false} />
          </mesh>
          <mesh position={[sx * (w / 2), bracketY, sz * (d / 2) - sz * (bracketLenZ / 2)]}>
            <boxGeometry args={[bracketT, 0.045, bracketLenZ]} />
            <meshBasicMaterial color={tokens.colors.gold} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Card-open marker for the tile whose property card is showing: a soft
 * raised gold wash over the tile plus a thin gold outline (token gold,
 * identifiable by shape, not colour alone). Static — no per-frame work —
 * and unmounted the moment the card closes (selectedTileId clears).
 */
function SelectedHighlight({ tileId }: { tileId: number }) {
  const pos = tileIndexToPosition(tileId);
  const glowW = pos.width - 0.04;
  const glowD = pos.depth - 0.04;
  const outW = pos.width + 0.02;
  const outD = pos.depth + 0.02;
  const bar = 0.05;
  const glowY = BOARD_TOP_Y + 0.012;
  const outlineY = BOARD_TOP_Y + 0.02;
  return (
    <group position={[pos.x, 0, pos.z]}>
      <mesh rotation-x={-Math.PI / 2} position={[0, glowY, 0]} renderOrder={2}>
        <planeGeometry args={[glowW, glowD]} />
        <meshBasicMaterial color={tokens.colors.gold} transparent opacity={0.22} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[0, outlineY, -outD / 2]} renderOrder={3}>
        <boxGeometry args={[outW, 0.018, bar]} />
        <meshBasicMaterial color={tokens.colors.gold} transparent opacity={0.95} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[0, outlineY, outD / 2]} renderOrder={3}>
        <boxGeometry args={[outW, 0.018, bar]} />
        <meshBasicMaterial color={tokens.colors.gold} transparent opacity={0.95} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[-outW / 2, outlineY, 0]} renderOrder={3}>
        <boxGeometry args={[bar, 0.018, outD]} />
        <meshBasicMaterial color={tokens.colors.gold} transparent opacity={0.95} toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[outW / 2, outlineY, 0]} renderOrder={3}>
        <boxGeometry args={[bar, 0.018, outD]} />
        <meshBasicMaterial color={tokens.colors.gold} transparent opacity={0.95} toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Chaos-affected tile marker: separate overlay meshes (never the board
 * texture, never in boardSignature) — a gold wash plus a raised outline.
 * Pulses by invalidating demand frames only while mounted; under reduced
 * motion it rests static. Unmounts with the highlight ids.
 */
function ChaosTileGlow({ tileId }: { tileId: number }) {
  const pos = tileIndexToPosition(tileId);
  const reduced = useReducedMotion();
  const invalidate = useThree((s) => s.invalidate);
  const material = useMemo(
    () =>
      new MeshBasicMaterial({
        color: tokens.colors.gold,
        transparent: true,
        opacity: reduced ? 0.85 : 0.6,
        toneMapped: false,
        depthWrite: false,
      }),
    // reduced is read again in useFrame; recreate only if the preference flips mid-glow
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tileId],
  );
  useEffect(() => {
    return () => material.dispose();
  }, [material]);
  useFrame(({ clock }) => {
    if (reduced) return;
    const t = clock.getElapsedTime();
    material.opacity = 0.55 + 0.3 * Math.sin(t * 3.2);
    invalidate();
  });
  const w = pos.width + 0.06;
  const d = pos.depth + 0.06;
  const bar = 0.055;
  const y = BOARD_TOP_Y + 0.028;
  return (
    <group position={[pos.x, 0, pos.z]}>
      <mesh rotation-x={-Math.PI / 2} position={[0, BOARD_TOP_Y + 0.014, 0]} renderOrder={2} material={material}>
        <planeGeometry args={[pos.width - 0.04, pos.depth - 0.04]} />
      </mesh>
      <mesh position={[0, y, -d / 2]} renderOrder={3} material={material}>
        <boxGeometry args={[w, 0.018, bar]} />
      </mesh>
      <mesh position={[0, y, d / 2]} renderOrder={3} material={material}>
        <boxGeometry args={[w, 0.018, bar]} />
      </mesh>
      <mesh position={[-w / 2, y, 0]} renderOrder={3} material={material}>
        <boxGeometry args={[bar, 0.018, d]} />
      </mesh>
      <mesh position={[w / 2, y, 0]} renderOrder={3} material={material}>
        <boxGeometry args={[bar, 0.018, d]} />
      </mesh>
    </group>
  );
}

interface ColoredGeometryPart {
  geometry: BufferGeometry;
  color: string;
}

/** Merges simple three geometries into one vertex-coloured BufferGeometry. */
function mergeColoredGeometries(parts: readonly ColoredGeometryPart[]): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const color = new Color();

  for (const part of parts) {
    const source = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    const position = source.getAttribute('position');
    const normal = source.getAttribute('normal');
    if (position && normal) {
      positions.push(...position.array);
      normals.push(...normal.array);
      color.set(part.color);
      for (let i = 0; i < position.count; i++) colors.push(color.r, color.g, color.b);
    }
    if (source !== part.geometry) source.dispose();
    part.geometry.dispose();
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.computeBoundingSphere();
  return geometry;
}

function createPitchedRoofGeometry(): BufferGeometry {
  const x = 0.105;
  const y0 = 0.12;
  const y1 = 0.195;
  const z = 0.072;
  const vertices = [
    // Front slope.
    -x, y0, z, x, y0, z, x, y1, 0,
    -x, y0, z, x, y1, 0, -x, y1, 0,
    // Back slope.
    x, y0, -z, -x, y0, -z, -x, y1, 0,
    x, y0, -z, -x, y1, 0, x, y1, 0,
    // Right gable.
    x, y0, z, x, y0, -z, x, y1, 0,
    // Left gable.
    -x, y0, -z, -x, y0, z, -x, y1, 0,
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
  geometry.computeVertexNormals();
  return geometry;
}

function createHouseGeometry(): BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new BoxGeometry(0.19, 0.12, 0.12).translate(0, 0.06, 0), color: tokens.texture.house },
    { geometry: createPitchedRoofGeometry(), color: '#dfc08a' },
  ]);
}

function createHotelGeometry(): BufferGeometry {
  const windowColor = '#2b2118';
  return mergeColoredGeometries([
    { geometry: new BoxGeometry(0.5, 0.035, 0.155).translate(0, 0.018, 0), color: '#7a521f' },
    { geometry: new BoxGeometry(0.46, 0.18, 0.14).translate(0, 0.125, 0), color: tokens.texture.hotel },
    { geometry: new BoxGeometry(0.52, 0.045, 0.155).translate(0, 0.238, 0), color: '#cf952f' },
    { geometry: new BoxGeometry(0.075, 0.075, 0.006).translate(-0.115, 0.135, 0.073), color: windowColor },
    { geometry: new BoxGeometry(0.075, 0.075, 0.006).translate(0.115, 0.135, 0.073), color: windowColor },
    { geometry: new BoxGeometry(0.07, 0.11, 0.006).translate(0, 0.09, 0.073), color: windowColor },
  ]);
}

function createLockBadgeGeometry(): BufferGeometry {
  return mergeColoredGeometries([
    { geometry: new CylinderGeometry(0.075, 0.075, 0.014, 24).translate(0, 0.007, 0), color: tokens.texture.mortgagedBadge },
    {
      geometry: new BoxGeometry(0.072, 0.012, 0.054).translate(0, 0.018, -0.018),
      color: tokens.texture.mortgagedBadgeText,
    },
    {
      geometry: new TorusGeometry(0.025, 0.007, 6, 14, Math.PI).rotateX(Math.PI / 2).translate(0, 0.021, 0.006),
      color: tokens.texture.mortgagedBadgeText,
    },
    { geometry: new BoxGeometry(0.015, 0.014, 0.015).translate(0, 0.025, -0.018), color: tokens.texture.mortgagedBadge },
  ]);
}

interface BuildingMeshes {
  houses: InstancedMesh;
  hotels: InstancedMesh;
  locks: InstancedMesh;
}

function createBuildingMeshes(): BuildingMeshes {
  const buildingMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.03 });
  const lockMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.02 });
  const propertyCount = BOARD_TILES.filter((tile) => tile.type === 'PROPERTY').length;
  const houses = new InstancedMesh(createHouseGeometry(), buildingMaterial, propertyCount * 8);
  const hotels = new InstancedMesh(createHotelGeometry(), buildingMaterial, propertyCount * 2);
  const locks = new InstancedMesh(
    createLockBadgeGeometry(),
    lockMaterial,
    BOARD_TILES.filter((tile) => isOwnable(tile)).length,
  );
  for (const mesh of [houses, hotels, locks]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
  }
  houses.renderOrder = 3;
  hotels.renderOrder = 3;
  locks.renderOrder = 4;
  return { houses, hotels, locks };
}

function disposeBuildingMeshes(meshes: BuildingMeshes): void {
  for (const mesh of [meshes.houses, meshes.hotels, meshes.locks]) {
    mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material.dispose();
  }
}

interface BuildingInstanceTransform {
  placement: BuildingPlacement;
  yOffset: number;
  scale: number;
}

interface ActiveBuildingAnimation {
  fromProps: GameState['props'];
  toProps: GameState['props'];
  fromPlacements: BuildingPlacements;
  toPlacements: BuildingPlacements;
  events: BuildingAnimEvent[];
  startedAt: number | null;
  totalMs: number;
}

const HIDDEN_BUILDING_Y_OFFSET = -10;

function buildingPlacementKey(placement: BuildingPlacement): string {
  return `${placement.tileId}:${placement.index}`;
}

function easeOutBounce(x: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;
  let t = Math.min(1, Math.max(0, x));
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
}

function buildingDropTransform(elapsedMs: number, delayMs: number): Pick<BuildingInstanceTransform, 'yOffset' | 'scale'> {
  if (elapsedMs < delayMs) return { yOffset: HIDDEN_BUILDING_Y_OFFSET, scale: 0.0001 };
  const progress = Math.min(1, (elapsedMs - delayMs) / HOUSE_DROP_MS);
  return { yOffset: BUILDING_DROP_HEIGHT * (1 - easeOutBounce(progress)), scale: 1 };
}

function buildingShrinkTransform(elapsedMs: number, delayMs: number): Pick<BuildingInstanceTransform, 'yOffset' | 'scale'> {
  if (elapsedMs < delayMs) return { yOffset: 0, scale: 1 };
  const progress = Math.min(1, (elapsedMs - delayMs) / HOUSE_SHRINK_MS);
  if (progress >= 1) return { yOffset: HIDDEN_BUILDING_Y_OFFSET, scale: 0.0001 };
  return { yOffset: 0, scale: Math.max(0.0001, 1 - progress) };
}

/**
 * Real house/hotel/lock meshes. Building changes are diffed from the last
 * settled/target state and held until the dice/token queue is idle; first
 * render, snapshots and reduced motion settle instantly.
 */
function Buildings({
  state,
  diceQueue,
  tokensBusyRef,
  invalidateRef,
}: {
  state: GameState;
  diceQueue: DiceQueue;
  tokensBusyRef: { current: boolean };
  invalidateRef: { current: () => void };
}) {
  const invalidate = useThree((s) => s.invalidate);
  const reducedMotion = useReducedMotion();
  const meshes = useMemo(createBuildingMeshes, []);
  const dummy = useMemo(() => new Object3D(), []);
  const basePropsRef = useRef(state.props);
  const targetPropsRef = useRef(state.props);
  const animationRef = useRef<ActiveBuildingAnimation | null>(null);
  const signatureRef = useRef<string | null>(null);
  const signature = buildingSignature(state.props);

  const writeInstances = useCallback(
    (
      fromPlacements: BuildingPlacements,
      toPlacements: BuildingPlacements,
      animation: ActiveBuildingAnimation | null,
      elapsedMs: number | null,
    ) => {
      const houseItems: BuildingInstanceTransform[] = toPlacements.houses.map((placement) => ({
        placement,
        yOffset: 0,
        scale: 1,
      }));
      const hotelItems: BuildingInstanceTransform[] = toPlacements.hotels.map((placement) => ({
        placement,
        yOffset: 0,
        scale: 1,
      }));

      if (animation && elapsedMs !== null) {
        const fromHouses = new Map(fromPlacements.houses.map((p) => [buildingPlacementKey(p), p]));
        const fromHotels = new Map(fromPlacements.hotels.map((p) => [buildingPlacementKey(p), p]));
        const houseItemByKey = new Map(houseItems.map((item) => [buildingPlacementKey(item.placement), item]));
        const hotelItemByKey = new Map(hotelItems.map((item) => [buildingPlacementKey(item.placement), item]));

        for (const event of animation.events) {
          if (event.kind === 'house-drop' && event.houseIndex !== undefined) {
            const item = houseItemByKey.get(`${event.tileId}:${event.houseIndex}`);
            if (item) Object.assign(item, buildingDropTransform(elapsedMs, event.delayMs));
          } else if (event.kind === 'house-shrink' && event.houseIndex !== undefined) {
            const placement = fromHouses.get(`${event.tileId}:${event.houseIndex}`);
            if (placement) houseItems.push({ placement, ...buildingShrinkTransform(elapsedMs, event.delayMs) });
          } else if (event.kind === 'hotel-drop') {
            const item = hotelItemByKey.get(`${event.tileId}:0`);
            if (item) Object.assign(item, buildingDropTransform(elapsedMs, event.delayMs));
          } else if (event.kind === 'hotel-shrink') {
            const placement = fromHotels.get(`${event.tileId}:0`);
            if (placement) hotelItems.push({ placement, ...buildingShrinkTransform(elapsedMs, event.delayMs) });
          }
        }
      }

      const writeMesh = (mesh: InstancedMesh, items: readonly BuildingInstanceTransform[], baseY: number) => {
        const capacity = Math.floor(mesh.instanceMatrix.array.length / 16);
        items.forEach((item, i) => {
          if (i >= capacity) return;
          dummy.position.set(item.placement.x, baseY + item.yOffset, item.placement.z);
          dummy.rotation.set(0, item.placement.rotationY, 0);
          dummy.scale.setScalar(item.scale);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.count = Math.min(capacity, items.length);
        mesh.instanceMatrix.needsUpdate = true;
      };

      writeMesh(meshes.houses, houseItems, BUILDING_BASE_Y);
      writeMesh(meshes.hotels, hotelItems, BUILDING_BASE_Y);
    },
    [dummy, meshes],
  );

  const writeLocks = useCallback(
    (locks: readonly LockBadgePlacement[]) => {
      locks.forEach((lock, i) => {
        dummy.position.set(lock.x, LOCK_BADGE_Y, lock.z);
        dummy.rotation.set(0, lock.rotationY, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        meshes.locks.setMatrixAt(i, dummy.matrix);
      });
      meshes.locks.count = locks.length;
      meshes.locks.instanceMatrix.needsUpdate = true;
    },
    [dummy, meshes],
  );

  const writeSettled = useCallback(
    (props: GameState['props']) => {
      const placements = buildingPlacements(props);
      writeInstances(placements, placements, null, null);
      writeLocks(placements.locks);
    },
    [writeInstances, writeLocks],
  );

  const settleToProps = useCallback(
    (props: GameState['props']) => {
      animationRef.current = null;
      basePropsRef.current = props;
      targetPropsRef.current = props;
      writeSettled(props);
      invalidateRef.current();
    },
    [invalidateRef, writeSettled],
  );

  useEffect(() => {
    if (signature === signatureRef.current) return;
    signatureRef.current = signature;
    const nextProps = state.props;

    if (reducedMotion || document.hidden) {
      settleToProps(nextProps);
      return;
    }

    if (animationRef.current) {
      basePropsRef.current = targetPropsRef.current;
      animationRef.current = null;
    }

    const events = diffBuildingEvents(basePropsRef.current, nextProps);
    targetPropsRef.current = nextProps;
    const toPlacements = buildingPlacements(nextProps);
    writeLocks(toPlacements.locks);

    if (events.length === 0) {
      basePropsRef.current = nextProps;
      writeInstances(toPlacements, toPlacements, null, null);
      invalidateRef.current();
      return;
    }

    const fromPlacements = buildingPlacements(basePropsRef.current);
    const totalMs = Math.max(
      ...events.map(
        (event) => event.delayMs + (event.kind.endsWith('drop') ? HOUSE_DROP_MS : HOUSE_SHRINK_MS),
      ),
    );
    animationRef.current = {
      fromProps: basePropsRef.current,
      toProps: nextProps,
      fromPlacements,
      toPlacements,
      events,
      startedAt: null,
      totalMs,
    };
    // Until the queue is idle, keep showing the previous settled buildings.
    writeInstances(fromPlacements, fromPlacements, null, null);
    invalidateRef.current();
  }, [invalidateRef, reducedMotion, signature, state.props, settleToProps, writeInstances, writeLocks]);

  useEffect(() => {
    if (reducedMotion && animationRef.current) settleToProps(targetPropsRef.current);
  }, [reducedMotion, settleToProps]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && animationRef.current) {
        settleToProps(targetPropsRef.current);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [settleToProps]);

  useEffect(() => () => disposeBuildingMeshes(meshes), [meshes]);

  useFrame(() => {
    const animation = animationRef.current;
    if (!animation || document.hidden) return;
    if (animation.startedAt === null) {
      if (diceQueue.isBusy() || tokensBusyRef.current) {
        invalidate();
        return;
      }
      animation.startedAt = performance.now();
    }

    const elapsedMs = performance.now() - animation.startedAt;
    if (elapsedMs >= animation.totalMs) {
      const targetProps = animation.toProps;
      animationRef.current = null;
      basePropsRef.current = targetProps;
      targetPropsRef.current = targetProps;
      writeSettled(targetProps);
      invalidate();
      return;
    }

    writeInstances(animation.fromPlacements, animation.toPlacements, animation, elapsedMs);
    invalidate();
  });

  return (
    <group>
      <primitive object={meshes.houses} />
      <primitive object={meshes.hotels} />
      <primitive object={meshes.locks} />
    </group>
  );
}

function Tokens({
  state,
  events,
  eventBatchId,
  diceQueue,
  onBusyChange,
}: {
  state: GameState;
  events: GameEvent[];
  eventBatchId: number;
  /** While the dice throw/pause runs, token segments wait (see DiceQueue). */
  diceQueue: DiceQueue;
  /** Reports dice+token animation activity so the parent can gate deeds. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const trackerRef = useRef<TokenTracker | null>(null);
  if (!trackerRef.current) trackerRef.current = new TokenTracker(state.players);
  const processedBatchRef = useRef(eventBatchId);
  const latestPlayersRef = useRef(state.players);
  latestPlayersRef.current = state.players;
  const lastBusyRef = useRef(false);
  const meshCacheRef = useRef(new Map<string, Group>());

  const visiblePlayers = state.players.filter((p) => !p.bankrupt);
  const meshes = new Map<string, Group>();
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
    applyTokenPositions(meshes, tracker, state.players, state.players[state.currentIdx]?.id);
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
    const diceBusy = diceQueue.isBusy();
    if (tracker.hasActiveAnimations() && !document.hidden && !diceBusy) {
      tracker.advance(delta * 1000);
    }
    applyTokenPositions(meshes, tracker, state.players, state.players[state.currentIdx]?.id);
    const busy = diceBusy || tracker.hasActiveAnimations();
    if (busy !== lastBusyRef.current) {
      lastBusyRef.current = busy;
      onBusyChange?.(busy);
    }
    if (busy) invalidate();
  });

  const slotInfo = buildTokenSlots(state.players);

  return (
    <group>
      {visiblePlayers.map((player) => {
        const mesh = meshes.get(player.id)!;
        const tile = trackerRef.current?.getCurrentTile(player.id) ?? player.position;
        const { slot, count } = resolveTokenSlot(player.id, tile, slotInfo);
        const world = tokenWorldPosition(tile, slot, count);
        return <primitive key={player.id} object={mesh} position={[world.x, TOKEN_BASE_Y, world.z]} />;
      })}
    </group>
  );
}

/** Re-render a demand-frameloop canvas whenever the visible board state changes. */
function DemandRefresh({ state }: { state: GameState }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [state, invalidate]);
  return null;
}

/**
 * Applies the camera-control view (target + zoom at the view's elevation,
 * 40°–88°, default 65°) to the R3F camera every rendered frame. The view
 * lives in a ref owned by Board3D; gestures/animation mutate it and
 * invalidate, so `frameloop="demand"` still rests between frames. On resize
 * the view is re-clamped against the new aspect (fit distance changed).
 * Near/far planes track the current camera distance so close zoomed views
 * at a low tilt never clip the slab and distant fits never z-fight.
 */
function CameraRig({
  cameraRef,
  viewRef,
  invalidateRef,
}: {
  cameraRef: { current: Camera | null };
  viewRef: { current: CameraViewState };
  invalidateRef: { current: () => void };
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    cameraRef.current = camera;
    invalidateRef.current = invalidate;
    const perspective = camera as PerspectiveCamera;
    perspective.fov = BOARD_CAMERA_FOV_DEG;
    perspective.updateProjectionMatrix();
  }, [camera, invalidate, cameraRef, invalidateRef]);
  useEffect(() => {
    const viewport: CameraViewport = { widthPx: Math.max(1, size.width), heightPx: Math.max(1, size.height) };
    viewRef.current = clampCameraView(viewRef.current, viewport);
    invalidate();
  }, [size, invalidate, viewRef]);
  useFrame(() => {
    const perspective = camera as PerspectiveCamera;
    const viewport: CameraViewport = { widthPx: Math.max(1, size.width), heightPx: Math.max(1, size.height) };
    const view = viewRef.current;
    perspective.position.set(...cameraPositionForView(view, viewport));
    perspective.lookAt(view.targetX, 0, view.targetZ);
    const distance = cameraDistanceForView(view, viewport);
    const near = Math.max(0.05, Math.min(1, distance * 0.02));
    const far = distance + 160;
    if (Math.abs(perspective.near - near) > 0.001 || Math.abs(perspective.far - far) > 0.01) {
      perspective.near = near;
      perspective.far = far;
      perspective.updateProjectionMatrix();
    }
  });
  return null;
}

/**
 * Adaptive DPR (Step 3): watches frame times during animations; if the
 * average stays above ~24ms for ~2s it steps the DPR ceiling down one level
 * (never raises it again this session). With `frameloop="demand"` frames
 * only occur during work, so this measures real render cost.
 */
function AdaptiveDpr({ dprCap, onStepDown }: { dprCap: number; onStepDown: (next: number) => void }) {
  const accRef = useRef<{ sumMs: number; count: number; start: number } | null>(null);
  const steppedRef = useRef(false);
  useFrame((_, delta) => {
    if (steppedRef.current) return;
    const now = performance.now();
    if (!accRef.current) accRef.current = { sumMs: 0, count: 0, start: now };
    const acc = accRef.current;
    acc.sumMs += delta * 1000;
    acc.count += 1;
    const sustained = now - acc.start;
    if (acc.count >= 30 && sustained >= 2000) {
      const avg = acc.sumMs / acc.count;
      if (shouldStepDownDpr(avg, sustained)) {
        steppedRef.current = true;
        onStepDown(stepDownDpr(dprCap));
      }
      accRef.current = { sumMs: 0, count: 0, start: now };
    }
  });
  return null;
}

export interface Board3DProps {
  state: GameState;
  /** Raw events from the latest action/snapshot, for token animation. */
  events?: GameEvent[];
  /** Monotonically increasing batch id; each batch is processed at most once. */
  eventBatchId?: number;
  /** Narrow canvas (<520px): short label forms in the texture + decision-sheet camera reset. */
  smallScreen?: boolean;
  /** Draw short group markers ("Or", "Ye", ...) inside property bands. */
  showGroupLabels?: boolean;
  /** Called when the WebGL context is lost so the parent can fall back to 2D. */
  onContextLost?: () => void;
  /** Called with a tile id when the user taps/clicks that tile in 3D (same handler as 2D). */
  onSelect?: (tileId: number) => void;
  /** Tile whose property card is open (parent-owned selection); highlighted until it clears. */
  selectedTileId?: number | null;
  /** Tiles affected by the active/recent chaos event (engine-derived ids); overlay-only glow. */
  chaosHighlightTileIds?: readonly number[];
  /** While true (e.g. a deed/modal is open), the desktop hover tooltip stays hidden. */
  suspendHover?: boolean;
  /** Reports whether the dice+token animation queue is idle (deed gating). */
  onQueueIdleChange?: (idle: boolean) => void;
  /** Reports quantized camera-view changes so overlays (centre panel) track tilt/rotation/zoom. */
  onCameraViewChange?: (view: CameraViewState) => void;
  /** "Owner colours" toggle: tint owned tiles in their owner's colour. */
  showOwnerColors?: boolean;
  /** The viewer's player id; used for "Zoom to my token". */
  viewerId?: string;
}

export default function Board3D({
  state,
  events = EMPTY_EVENTS,
  eventBatchId = 0,
  smallScreen = false,
  showGroupLabels = false,
  onContextLost,
  onSelect,
  selectedTileId = null,
  chaosHighlightTileIds = [],
  suspendHover = false,
  onQueueIdleChange,
  onCameraViewChange,
  showOwnerColors = false,
  viewerId,
}: Board3DProps) {
  const stateRef = useRef(state);
  stateRef.current = state;
  // Shared dice gate, created once from the resting faces (rejoin/first
  // render show the current dice at rest). Tokens wait while it is busy.
  const diceQueueRef = useRef<DiceQueue | null>(null);
  if (!diceQueueRef.current) {
    const override =
      typeof window === 'undefined' || !import.meta.env.DEV
        ? null
        : parseDiceOverride(window.location.search, {
            dev: true,
            hostname: window.location.hostname,
          });
    const lastDice = state.turn.lastDice;
    diceQueueRef.current = new DiceQueue(
      initialDiceValues(lastDice, override),
      Math.random,
      override ? override[0] === override[1] : lastDice ? lastDice[0] === lastDice[1] : false,
    );
  }
  const signature = useMemo(
    () => boardSignature(state, showGroupLabels, smallScreen),
    [state, showGroupLabels, smallScreen],
  );
  // One 2048px texture at every size since Phase 5: at the readability zoom
  // ceiling (~4x on a 390px canvas, DPR 3) the screen samples ~322 device
  // px per board unit vs 171 texels/unit at 2048px (~1.9x magnification —
  // soft at the extreme, but legible, and far better than 1536px's ~2.5x).
  // Readability (12px names) wins over perfect sharpness at max zoom; the
  // deed modal covers exact reading. `smallScreen` now only switches label
  // wrapping + camera behaviour.
  const size = smallScreen ? 1536 : 2048;

  const texture = useMemo(
    () => createBoardTexture(stateRef.current, size, showGroupLabels, smallScreen),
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
    const geoWide = new BoxGeometry(1.5 - GAP, TILE_BOX_HEIGHT, 1 - GAP);
    const geoTall = new BoxGeometry(1 - GAP, TILE_BOX_HEIGHT, 1.5 - GAP);
    const geoCorner = new BoxGeometry(1.5 - GAP, TILE_BOX_HEIGHT, 1.5 - GAP);
    const materials = new Map<string, MeshStandardMaterial>();
    for (const type of Object.keys(tokens.texture.byType)) {
      // Slightly lighter than the printed face so box sides/edges catch the key light.
      materials.set(type, new MeshStandardMaterial({ color: '#23232c', roughness: 0.55, metalness: 0 }));
    }
    const fallback = new MeshStandardMaterial({ color: tokens.texture.slab, roughness: 0.85, metalness: 0 });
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
  // Reset on mount: StrictMode double-mounts in dev, and without the reset the
  // guard would stay latched and a real context loss would never fall back.
  const disposedRef = useRef(false);
  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
    };
  }, []);

  // ── Tile picking + hover tooltip ──────────────────────────────
  // The canvas stays pointer-events-none; an invisible DOM layer above it
  // (below the parent HUD overlay) raycasts pointer positions onto the board
  // plane. Hover updates are pointer-event driven only: position/visibility
  // are written straight to the tooltip DOM node, and React state changes
  // only when the hovered tile changes.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const pickRef = useRef<HTMLDivElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<Camera | null>(null);
  const raycasterRef = useRef(new Raycaster());
  const boardPlaneRef = useRef(new Plane(new Vector3(0, 1, 0), -BOARD_TOP_Y));
  // ── Camera control (Phase 5): the view lives in a ref; gestures and
  // animations mutate it and invalidate the demand-frameloop canvas.
  // `zoomed` mirrors "zoom > 1" into React state only to switch the pick
  // layer's touch-action (pan-y at fit view, none when zoomed in).
  const CAMERA_STORAGE_KEY = 'dd-camera';
  const viewRef = useRef<CameraViewState>({ ...DEFAULT_CAMERA_VIEW });
  const viewLoadedRef = useRef(false);
  if (!viewLoadedRef.current) {
    viewLoadedRef.current = true;
    try {
      const raw = localStorage.getItem(CAMERA_STORAGE_KEY);
      const preset = parseCameraSettings(raw).preset;
      if (preset) {
        // Persisted preset carries zoom/target plus clamped azimuth and
        // elevation (parseCameraSettings falls back to defaults when absent).
        viewRef.current = {
          targetX: preset.targetX,
          targetZ: preset.targetZ,
          zoom: preset.zoom,
          ...(preset.azimuthRad !== undefined ? { azimuthRad: preset.azimuthRad } : {}),
          ...(preset.elevationDeg !== undefined ? { elevationDeg: preset.elevationDeg } : {}),
        };
      }
    } catch {
      // ignore invalid data
    }
  }
  const invalidateRef = useRef<() => void>(() => {});

  // Owner-colour tint plates ("Owner colours" toggle): ONE InstancedMesh
  // (+1 draw call when on, skipped when count is 0) laid 0.002 above the
  // texture plane — no texture redraws. Instance matrices/colours are
  // rewritten only when the pure signature changes (ownership, mortgage or
  // toggle), then a single demand-frame render is requested. Changes apply
  // instantly, so reduced-motion users need no special path.
  const ownerTintMesh = useMemo(() => {
    const geometry = new PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    const material = new MeshBasicMaterial({
      transparent: true,
      opacity: OWNER_TINT_OPACITY,
      depthWrite: false,
    });
    const capacity = BOARD_TILES.filter((t) => isOwnable(t)).length;
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return mesh;
  }, []);
  const ownerTintSigRef = useRef<string | null>(null);
  useEffect(() => {
    const plates = ownerTintPlates(state, showOwnerColors);
    const sig = ownerTintSignature(plates);
    if (!ownerTintChanged(ownerTintSigRef.current ?? '', sig)) return;
    ownerTintSigRef.current = sig;
    const dummy = new Object3D();
    const tint = new Color();
    plates.forEach((plate, i) => {
      dummy.position.set(plate.x, BOARD_TOP_Y + OWNER_PLATE_Y_OFFSET, plate.z);
      dummy.scale.set(plate.width, 1, plate.depth);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ownerTintMesh.setMatrixAt(i, dummy.matrix);
      ownerTintMesh.setColorAt(i, tint.set(plate.color));
    });
    ownerTintMesh.count = plates.length;
    ownerTintMesh.instanceMatrix.needsUpdate = true;
    if (ownerTintMesh.instanceColor) ownerTintMesh.instanceColor.needsUpdate = true;
    invalidateRef.current();
  }, [state, showOwnerColors, ownerTintMesh]);
  useEffect(
    () => () => {
      ownerTintMesh.geometry.dispose();
      (ownerTintMesh.material as MeshBasicMaterial).dispose();
    },
    [ownerTintMesh],
  );
  const [zoomed, setZoomed] = useState(false);
  // Toolbar tilt UI: rounded elevation (degrees) + whether the view is the
  // resting fit, mirrored from the view ref in applyView (integers/booleans
  // bail out of re-rendering once settled). The live region announces tilt
  // changes for screen readers via textContent writes (no re-render).
  const [elevationUiDeg, setElevationUiDeg] = useState(() => Math.round(elevationOf(viewRef.current)));
  const [cameraAtRest, setCameraAtRest] = useState(() => isFitView(viewRef.current));
  const tiltLiveRef = useRef<HTMLSpanElement | null>(null);
  const [focusedTileId, setFocusedTileId] = useState<number | null>(null);
  const [followMode, setFollowMode] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(CAMERA_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { follow?: unknown };
      return parsed.follow === true;
    } catch {
      return false;
    }
  });
  // Ref mirror so once-bound handlers (keyboard) persist the live follow flag.
  const followModeRef = useRef(followMode);
  followModeRef.current = followMode;
  const [dprCap, setDprCap] = useState<number>(() => initialDprCap(smallScreen));
  const [atMaxZoom, setAtMaxZoom] = useState(false);
  const animRef = useRef<{ from: CameraViewState; to: CameraViewState; start: number; raf: number } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    startDistance: number;
    startMidY: number;
    kind: PinchGestureKind;
  } | null>(null);
  /** Fit-view / orbit drag: locked dominant axis, and pan-vs-orbit mode for the current pointer. */
  const dragAxisRef = useRef<'x' | 'y' | null>(null);
  const dragModeRef = useRef<'pan' | 'orbit'>('pan');
  const tiltDraggedRef = useRef(false);
  const lastPanRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onCameraViewChangeRef = useRef(onCameraViewChange);
  onCameraViewChangeRef.current = onCameraViewChange;
  const suspendHoverRef = useRef(suspendHover);
  suspendHoverRef.current = suspendHover;
  const [hoverTileId, setHoverTileId] = useState<number | null>(null);
  const hoverTileIdRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const downRef = useRef<{ x: number; y: number; time: number; tileId: number | null; diceBusy: boolean; orbitOnly: boolean } | null>(null);
  const dwellTimerRef = useRef<number | null>(null);
  const dwellCandidateRef = useRef<{ tileId: number; since: number } | null>(null);
  const cancelDwell = () => {
    if (dwellTimerRef.current !== null) {
      window.clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
    dwellCandidateRef.current = null;
  };
  // Dice/token queue activity: mirrored into React state only so the parent
  // can gate the 3D deed card; the ref keeps hover checks synchronous.
  const queueBusyRef = useRef(false);
  const [queueIdle, setQueueIdle] = useState(true);
  const handleTokensBusy = useCallback((busy: boolean) => {
    queueBusyRef.current = busy;
    setQueueIdle(!busy);
  }, []);
  const onQueueIdleRef = useRef(onQueueIdleChange);
  onQueueIdleRef.current = onQueueIdleChange;
  useEffect(() => {
    onQueueIdleRef.current?.(queueIdle);
  }, [queueIdle]);

  const pickBoardPoint = (clientX: number, clientY: number): BoardPoint | null => {
    const wrap = wrapRef.current;
    const camera = cameraRef.current;
    if (!wrap || !camera) return null;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    raycasterRef.current.setFromCamera(ndc, camera);
    const point = new Vector3();
    if (!raycasterRef.current.ray.intersectPlane(boardPlaneRef.current, point)) return null;
    return { x: point.x, z: point.z };
  };

  const pickTile = (clientX: number, clientY: number): number | null => {
    const point = pickBoardPoint(clientX, clientY);
    return point ? tileIdAtPoint(point.x, point.z) : null;
  };

  const getCameraViewport = (): CameraViewport => {
    const rect = wrapRef.current?.getBoundingClientRect();
    return {
      widthPx: Math.max(1, rect?.width ?? 1),
      heightPx: Math.max(1, rect?.height ?? 1),
    };
  };

  // Report quantized view changes upward (centre panel tracks the board):
  // elevation to 2°, azimuth ~1.7°, zoom 0.1, target 0.25 units — fine
  // enough to follow drags smoothly, coarse enough to avoid a parent
  // re-render per pointermove.
  const lastReportedCameraKeyRef = useRef<string | null>(null);
  const reportCameraView = (view: CameraViewState) => {
    const key = [
      Math.round(elevationOf(view) / 2),
      Math.round(azimuthOf(view) / 0.03),
      Math.round(view.zoom / 0.1),
      Math.round(view.targetX / 0.25),
      Math.round(view.targetZ / 0.25),
    ].join('|');
    if (key === lastReportedCameraKeyRef.current) return;
    lastReportedCameraKeyRef.current = key;
    onCameraViewChangeRef.current?.({ ...view });
  };

  const applyView = (next: CameraViewState) => {
    const viewport = getCameraViewport();
    const clamped = clampCameraView(next, viewport);
    viewRef.current = clamped;
    setZoomed(clamped.zoom > 1.001);
    setAtMaxZoom(
      clamped.zoom >= maxZoomForViewport(viewport, { elevationDeg: elevationOf(clamped) }) - 1e-9,
    );
    setElevationUiDeg(Math.round(elevationOf(clamped)));
    setCameraAtRest(isFitView(clamped));
    reportCameraView(clamped);
    invalidateRef.current();
  };

  // Report the initial (loaded) view once so overlays start aligned.
  useEffect(() => {
    reportCameraView(clampCameraView(viewRef.current, getCameraViewport()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Persist follow mode + the current (or given) preset view, tilt included. */
  const persistCameraSettings = (preset?: CameraViewState) => {
    try {
      localStorage.setItem(
        CAMERA_STORAGE_KEY,
        JSON.stringify({ follow: followModeRef.current, preset: preset ?? viewRef.current }),
      );
    } catch {
      // storage unavailable — settings just won't persist
    }
  };

  /** Announce the tilt to screen readers ("Tilt 45 degrees"), polite priority. */
  const announceTilt = (elevationDeg: number) => {
    const el = tiltLiveRef.current;
    if (!el) return;
    el.textContent = '';
    window.requestAnimationFrame(() => {
      el.textContent = `Tilt ${Math.round(elevationDeg)} degrees`;
    });
  };

  const cancelViewAnimation = () => {
    if (animRef.current) {
      cancelAnimationFrame(animRef.current.raf);
      animRef.current = null;
    }
  };

  /** Ease the camera to a view; snaps under reduced motion. */
  const animateViewTo = (to: CameraViewState, durationMs = 380) => {
    cancelViewAnimation();
    // Camera easing hides any hover card (and cancels a pending dwell).
    cancelDwell();
    if (tipRef.current) tipRef.current.style.opacity = '0';
    if (hoverTileIdRef.current !== null) {
      hoverTileIdRef.current = null;
      setHoverTileId(null);
    }
    const viewport = getCameraViewport();
    const target = clampCameraView(to, viewport);
    persistCameraSettings(target);
    if (shouldSnapCamera(prefersReducedMotion(), document.hidden) || durationMs <= 0) {
      applyView(target);
      return;
    }
    const from = { ...viewRef.current };
    const start = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / durationMs);
      if (t >= 1) {
        animRef.current = null;
        applyView(target);
        return;
      }
      applyView(interpolateCameraView(from, target, t));
      animRef.current = { from, to: target, start, raf: requestAnimationFrame(tick) };
    };
    animRef.current = { from, to: target, start, raf: requestAnimationFrame(tick) };
  };

  const resetCameraView = () => {
    setFocusedTileId(null);
    setFollowMode(false);
    animateViewTo({ ...DEFAULT_CAMERA_VIEW }, 500);
  };

  // Auto-reset to the fit view when a decision sheet opens (buy / auction /
  // debt / trade) on small screens: the sheet needs the whole board context
  // back, and a zoomed camera behind it is just disorienting. The deed
  // preview from a tap is deliberately NOT a reset trigger — tap-to-focus
  // zooms first, then the same deed modal as 2D opens over it.
  const resetViewRef = useRef(resetCameraView);
  resetViewRef.current = resetCameraView;
  const decisionOpenRef = useRef(false);
  useEffect(() => {
    const open =
      state.phase.kind === 'AWAIT_BUY' ||
      state.phase.kind === 'DEBT' ||
      state.auction !== null ||
      state.tradeOffer !== null;
    const wasOpen = decisionOpenRef.current;
    decisionOpenRef.current = open;
    if (open && !wasOpen && smallScreen) resetViewRef.current();
  }, [state, smallScreen]);

  // Follow mode (default off): ease the camera to the current player's
  // token whenever the state changes (move/turn change). Manual gestures
  // pause following for 4 seconds, then it resumes without turning off.
  const followPauseRef = useRef(0);
  const pauseFollow = () => {
    followPauseRef.current = performance.now() + FOLLOW_PAUSE_MS;
  };
  useEffect(() => {
    if (!followMode) return;
    if (isFollowPaused(followPauseRef.current, performance.now())) return;
    const point = followTargetPoint(state.players, state.currentIdx);
    if (!point) return;
    const viewport = getCameraViewport();
    const target = recenterCameraView(viewRef.current, point, viewport);
    const current = viewRef.current;
    if (
      Math.abs(target.targetX - current.targetX) < 0.01 &&
      Math.abs(target.targetZ - current.targetZ) < 0.01
    ) {
      return;
    }
    animateViewTo(target, 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, followMode]);

  // Persist camera settings (follow mode + last preset view).
  useEffect(() => {
    try {
      localStorage.setItem(
        CAMERA_STORAGE_KEY,
        JSON.stringify({ follow: followMode, preset: viewRef.current }),
      );
    } catch {
      // storage unavailable — settings just won't persist
    }
  }, [followMode]);

  const hideTip = () => {
    if (tipRef.current) tipRef.current.style.opacity = '0';
  };

  const clearHover = () => {
    cancelDwell();
    hideTip();
    if (hoverTileIdRef.current !== null) {
      hoverTileIdRef.current = null;
      setHoverTileId(null);
    }
    if (pickRef.current) pickRef.current.style.cursor = 'default';
  };

  const hoverBlocked = () =>
    suspendHoverRef.current ||
    stateRef.current.phase.kind === 'AWAIT_BUY' ||
    queueBusyRef.current ||
    (diceQueueRef.current?.isBusy() ?? false) ||
    animRef.current !== null ||
    draggingRef.current ||
    pointersRef.current.size > 0 ||
    document.hidden;

  const moveTip = (clientX: number, clientY: number) => {
    const tip = tipRef.current;
    const wrap = wrapRef.current;
    if (!tip || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const tw = tip.offsetWidth || 220;
    const th = tip.offsetHeight || 170;
    // The hover card flips to the other side of the tile rather than
    // covering the camera toolbar (toolbar rect in canvas-wrap coords).
    const toolbarEl = toolbarRef.current;
    const toolbarRect = toolbarEl?.getBoundingClientRect();
    const { left, top } = placeTip({
      pointerX: x,
      pointerY: y,
      tipWidth: tw,
      tipHeight: th,
      viewportWidth: rect.width,
      viewportHeight: rect.height,
      avoidRect: toolbarRect
        ? {
            x: toolbarRect.left - rect.left,
            y: toolbarRect.top - rect.top,
            width: toolbarRect.width,
            height: toolbarRect.height,
          }
        : undefined,
    });
    tip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    tip.style.opacity = '1';
  };

  // Desktop hover: a single window pointermove listener (so moving onto the
  // parent HUD overlay — e.g. over the Buy/Pass buttons — hides the tooltip
  // instead of leaving it stale). Mouse only; touch never shows it.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      if (pointersRef.current.size > 0) {
        hideTip();
        cancelDwell();
        return;
      }
      if (e.target !== pickRef.current) {
        clearHover();
        return;
      }
      if (hoverBlocked()) {
        hideTip();
        cancelDwell();
        return;
      }
      const id = pickTile(e.clientX, e.clientY);
      if (id === null) {
        clearHover();
        return;
      }
      if (pickRef.current) pickRef.current.style.cursor = 'pointer';
      if (hoverTileIdRef.current === id) {
        moveTip(e.clientX, e.clientY);
        return;
      }
      // Dwell: the card appears only after the pointer rests on the tile
      // for ~150ms (moving within the tile does not restart the timer).
      if (dwellCandidateRef.current?.tileId !== id) {
        cancelDwell();
        hideTip();
        const since = performance.now();
        dwellCandidateRef.current = { tileId: id, since };
        dwellTimerRef.current = window.setTimeout(() => {
          dwellTimerRef.current = null;
          const cand = dwellCandidateRef.current;
          if (!cand || cand.tileId !== id) return;
          if (
            !shouldShowHoverTip({
              pointerType: 'mouse',
              dragging: pointersRef.current.size > 0 || draggingRef.current,
              cameraAnimating: animRef.current !== null,
              queueBusy: queueBusyRef.current || (diceQueueRef.current?.isBusy() ?? false),
              suspended: suspendHoverRef.current,
              documentHidden: document.hidden,
              dwellMs: performance.now() - cand.since,
            })
          ) {
            return;
          }
          hoverTileIdRef.current = id;
          setHoverTileId(id);
          const last = lastPointerRef.current;
          if (last) moveTip(last.x, last.y);
        }, HOVER_DWELL_MS);
      }
    };
    const onDown = () => {
      hideTip();
      cancelDwell();
    };
    const onVisibility = () => {
      if (document.hidden) clearHover();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelDwell();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // Event-driven handlers read only refs/stable setters (see refs above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a hover-tile change re-renders the tooltip content, re-place it at
  // the last pointer position (the ref was fresh/empty during pointermove).
  useEffect(() => {
    if (hoverTileId === null || hoverBlocked()) {
      hideTip();
      return;
    }
    const last = lastPointerRef.current;
    if (last) moveTip(last.x, last.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoverTileId]);

  // ── Gestures on the pick layer ────────────────────────────────
  // At the fit view a drag orbits (dominant-axis locked: horizontal
  // rotates, vertical tilts — mouse only; one-finger touch vertical stays
  // page scroll). Zoomed in, left-drag/one-finger pans while right-drag or
  // Shift+left-drag orbits. Two fingers classify as pinch-zoom or
  // midpoint-tilt per gesture, wheel zooms about the cursor, double-tap/
  // click resets. A press that stays within TAP_MOVE_PX/TAP_TIME_MS is a
  // tap and selects the tile (step 3 also focuses it); anything else is a
  // camera gesture and must never select. dataset flags on the pick layer
  // tell Dice3D's tap-to-skip listener about tile taps and camera gestures.
  const DOUBLE_TAP_MS = 320;
  const DOUBLE_TAP_PX = 48;
  /** Drag distance → tilt: degrees per vertical pixel in an orbit/tilt drag. */
  const TILT_DEG_PER_PX = 0.15;

  const markCameraGesture = () => {
    if (pickRef.current) pickRef.current.dataset.cameraGesture = '1';
  };

  const clearGestureFlagsSoon = () => {
    window.setTimeout(() => {
      if (pickRef.current && pointersRef.current.size === 0) {
        pickRef.current.dataset.cameraGesture = '';
        pickRef.current.dataset.tileHit = '';
      }
    }, 0);
  };

  const onPickDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    cancelViewAnimation();
    const isMouse = e.pointerType === 'mouse';
    // Left button (or touch) starts a gesture; the right button starts an
    // orbit drag when zoomed (context menu is suppressed on the pick layer).
    if (isMouse && e.button !== 0 && e.button !== 2) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture unsupported — window listeners still see the gesture */
    }
    const tileId = pickTile(e.clientX, e.clientY);
    // Dice3D's tap-to-skip reads this: tile taps must not skip the throw.
    if (pickRef.current) {
      pickRef.current.dataset.tileHit = tileId !== null ? '1' : '';
      if (pointersRef.current.size === 1) pickRef.current.dataset.cameraGesture = '';
    }
    if (pointersRef.current.size === 2) {
      downRef.current = null;
      draggingRef.current = true;
      pauseFollow();
      lastPanRef.current = null;
      markCameraGesture();
      const [a, b] = [...pointersRef.current.values()];
      if (a && b) {
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        pinchRef.current = { distance, midX, midY, startDistance: distance, startMidY: midY, kind: 'undecided' };
      }
      return;
    }
    if (pointersRef.current.size > 2) return;
    // Single-pointer mode: orbit (rotate/tilt, dominant-axis locked) at the
    // fit view for any pointer, and for mouse right-drag / Shift+left-drag
    // when zoomed; otherwise pan (zoomed left-drag / one-finger touch).
    dragAxisRef.current = null;
    tiltDraggedRef.current = false;
    dragModeRef.current =
      isMouse && (e.button === 2 || e.shiftKey)
        ? 'orbit'
        : viewRef.current.zoom > 1.001
          ? 'pan'
          : 'orbit';
    downRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      tileId,
      diceBusy: diceQueueRef.current?.isBusy() ?? false,
      // Right-button / Shift orbit presses are camera-only, never taps.
      orbitOnly: isMouse && (e.button === 2 || e.shiftKey),
    };
    lastPanRef.current = { x: e.clientX, y: e.clientY };
    draggingRef.current = false;
  };

  const onPickMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      if (!a || !b) return;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const prev = pinchRef.current;
      // Classify once per gesture: dominant pinch-distance change zooms,
      // dominant vertical midpoint travel tilts; neither acts until decided.
      const kind = classifyPinchGesture({
        pinchChangePx: distance - prev.startDistance,
        midpointVerticalPx: midY - prev.startMidY,
        locked: prev.kind,
      });
      const viewport = getCameraViewport();
      if (kind === 'tilt') {
        const dMidY = midY - prev.midY;
        if (dMidY !== 0) {
          // Dragging the midpoint up tilts toward top-down, down lowers.
          applyView(tiltCameraView(viewRef.current, -dMidY * TILT_DEG_PER_PX, viewport));
          tiltDraggedRef.current = true;
          markCameraGesture();
          clearHover();
        }
      } else if (kind === 'pinch' && prev.distance > 0 && distance > 0) {
        const anchor =
          pickBoardPoint(prev.midX, prev.midY) ?? { x: viewRef.current.targetX, z: viewRef.current.targetZ };
        applyView(zoomAboutBoardPoint(viewRef.current, anchor, distance / prev.distance, viewport));
        markCameraGesture();
        clearHover();
      }
      pinchRef.current = { ...prev, distance, midX, midY, kind };
      return;
    }
    if (pointersRef.current.size !== 1) return;
    const down = downRef.current;
    if (!draggingRef.current && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_MOVE_PX) {
      draggingRef.current = true;
      pauseFollow();
      markCameraGesture();
      clearHover();
    }
    if (draggingRef.current && lastPanRef.current) {
      const dx = e.clientX - lastPanRef.current.x;
      const dy = e.clientY - lastPanRef.current.y;
      if (dx !== 0 || dy !== 0) {
        const viewport = getCameraViewport();
        const view = viewRef.current;
        if (dragModeRef.current === 'orbit') {
          // Dominant-axis lock from total travel: horizontal rotates the
          // azimuth, vertical tilts. One-finger touch at the fit view never
          // tilts (vertical stays page scroll under touch-action: pan-y);
          // mouse orbit and two-finger gestures own the vertical axis.
          if (dragAxisRef.current === null && down) {
            dragAxisRef.current = classifyDragAxis(e.clientX - down.x, e.clientY - down.y);
          }
          if (dragAxisRef.current === 'x') {
            if (dx !== 0) applyView(rotateCameraView(view, dx * AZIMUTH_PER_PX, viewport));
          } else if (dragAxisRef.current === 'y') {
            const touchAtFit = e.pointerType !== 'mouse' && view.zoom <= 1.001;
            if (!touchAtFit && dy !== 0) {
              applyView(tiltCameraView(view, -dy * TILT_DEG_PER_PX, viewport));
              tiltDraggedRef.current = true;
            }
          }
        } else {
          applyView(moveTargetBy(view, screenDragTargetDelta(dx, dy, view, viewport), viewport));
        }
      }
    }
    lastPanRef.current = { x: e.clientX, y: e.clientY };
  };

  const onPickUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 1 && pinchRef.current) {
      // Pinch released into a one-finger pan: continue panning, never tap.
      pinchRef.current = null;
      draggingRef.current = true;
      dragModeRef.current = 'pan';
      dragAxisRef.current = null;
      markCameraGesture();
      const [remaining] = [...pointersRef.current.values()];
      lastPanRef.current = remaining ? { ...remaining } : null;
      downRef.current = null;
      return;
    }
    if (pointersRef.current.size > 0) return;
    pinchRef.current = null;
    lastPanRef.current = null;
    const wasDragging = draggingRef.current;
    draggingRef.current = false;
    const down = downRef.current;
    downRef.current = null;
    clearGestureFlagsSoon();
    if (wasDragging) {
      // Gesture ended: persist the final view (tilt included) and announce
      // the tilt once, rather than on every drag move.
      persistCameraSettings();
      if (tiltDraggedRef.current) announceTilt(elevationOf(viewRef.current));
    }
    dragAxisRef.current = null;
    tiltDraggedRef.current = false;
    if (!down || wasDragging || down.diceBusy || down.orbitOnly) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (!isTap(moved, performance.now() - down.time)) return;
    const now = performance.now();
    const lastTap = lastTapRef.current;
    if (
      lastTap &&
      now - lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX
    ) {
      lastTapRef.current = null;
      resetCameraView();
      return;
    }
    lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
    const id = pickTile(e.clientX, e.clientY);
    if (id !== null && (down.tileId === null || id === down.tileId)) {
      clearHover();
      // Tap-to-focus: ease to the tile at readable zoom, highlight it, and
      // open the same deed preview the 2D board opens (parent's onSelect).
      setFocusedTileId(id);
      animateViewTo(focusCameraViewForTile(id, getCameraViewport(), undefined, elevationOf(viewRef.current)));
      onSelectRef.current?.(id);
    }
  };

  const onPickCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      pinchRef.current = null;
      draggingRef.current = false;
      dragAxisRef.current = null;
      tiltDraggedRef.current = false;
      lastPanRef.current = null;
      downRef.current = null;
      clearGestureFlagsSoon();
    }
  };

  const onPickDoubleClick = () => {
    resetCameraView();
  };

  // Wheel/trackpad zoom about the cursor (native non-passive listener so
  // the page does not scroll/zoom away while interacting with the board).
  // Handlers read only refs, so they are bound once.
  useEffect(() => {
    const el = pickRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelViewAnimation();
      pauseFollow();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      const anchor =
        pickBoardPoint(e.clientX, e.clientY) ?? { x: viewRef.current.targetX, z: viewRef.current.targetZ };
      applyView(zoomAboutBoardPoint(viewRef.current, anchor, factor, getCameraViewport()));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard camera controls (desktop): Left/Right rotate, Up/Down tilt
  // (PageUp/PageDown larger tilt steps), +/- zoom, 0 resets everything
  // (including tilt). Only active when the canvas wrapper or its camera
  // buttons are focused, and never while typing in an
  // input/textarea/contentEditable.
  useEffect(() => {
    const wrap = rootRef.current;
    if (!wrap) return;
    const isTyping = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
    };
    const isFocusedWithin = () => {
      const ae = document.activeElement;
      return ae === wrap || (ae instanceof Node && wrap.contains(ae));
    };
    const onKey = (e: KeyboardEvent) => {
      if (isTyping() || !isFocusedWithin()) return;
      const viewport = getCameraViewport();
      const view = viewRef.current;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        pauseFollow();
        const step = 0.09;
        applyView(rotateCameraView(view, e.key === 'ArrowRight' ? step : -step, viewport));
      } else if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown'
      ) {
        e.preventDefault();
        pauseFollow();
        cancelViewAnimation();
        const big = e.key === 'PageUp' || e.key === 'PageDown';
        const towardTopDown = e.key === 'ArrowUp' || e.key === 'PageUp';
        const stepDeg = big ? 15 : 5;
        applyView(tiltCameraView(view, towardTopDown ? stepDeg : -stepDeg, viewport));
        announceTilt(elevationOf(viewRef.current));
        persistCameraSettings();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        pauseFollow();
        applyView(zoomAboutBoardPoint(view, { x: view.targetX, z: view.targetZ }, 1.2, viewport));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        pauseFollow();
        applyView(zoomAboutBoardPoint(view, { x: view.targetX, z: view.targetZ }, 1 / 1.2, viewport));
      } else if (e.key === '0') {
        e.preventDefault();
        resetCameraView();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => cancelViewAnimation, []);

  const hoverTile = hoverTileId !== null ? getTile(hoverTileId) : null;
  const hoverPs = hoverTile ? state.props[hoverTile.id] : null;
  const hoverOwner = hoverPs?.ownerId ? state.players.find((p) => p.id === hoverPs.ownerId) : null;
  const hoverBuildings = hoverPs?.buildings ?? 0;
  const hoverBuildingsLabel =
    hoverBuildings === 5
      ? 'Hotel'
      : hoverBuildings === 1
        ? '1 house'
        : hoverBuildings > 1
          ? `${hoverBuildings} houses`
          : 'No buildings';

  const zoomCameraByButton = (factor: number) => {
    const view = viewRef.current;
    animateViewTo(
      zoomAboutBoardPoint(view, { x: view.targetX, z: view.targetZ }, factor, getCameraViewport()),
    );
  };
  // Tilt buttons: one eased ~5° step per press (~250ms; snaps instantly
  // under reduced motion via animateViewTo), hold to repeat every ~80ms.
  // The pointerdown step suppresses the ensuing click so a press applies
  // exactly once; keyboard activation (click without pointerdown) steps too.
  const tiltByButton = (deltaDeg: number) => {
    const view = viewRef.current;
    const elev = elevationOf(view);
    if (deltaDeg > 0 && elev >= MAX_ELEVATION_DEG) return;
    if (deltaDeg < 0 && elev <= MIN_ELEVATION_DEG) return;
    pauseFollow();
    const target = tiltCameraView(view, deltaDeg, getCameraViewport());
    animateViewTo(target, 250);
    announceTilt(elevationOf(target));
  };
  const cycleViewPreset = () => {
    pauseFollow();
    const target = cycleElevationPreset(viewRef.current, getCameraViewport());
    animateViewTo(target, 250);
    announceTilt(elevationOf(target));
  };
  const tiltHoldRef = useRef<{ delay: number; interval: number | null } | null>(null);
  const tiltClickSuppressedRef = useRef(false);
  const stopTiltHold = () => {
    const hold = tiltHoldRef.current;
    if (!hold) return;
    window.clearTimeout(hold.delay);
    if (hold.interval !== null) window.clearInterval(hold.interval);
    tiltHoldRef.current = null;
  };
  useEffect(
    () => () => {
      const hold = tiltHoldRef.current;
      if (hold) {
        window.clearTimeout(hold.delay);
        if (hold.interval !== null) window.clearInterval(hold.interval);
      }
    },
    [],
  );
  const tiltButtonHandlers = (deltaDeg: number) => ({
    onPointerDown: () => {
      tiltByButton(deltaDeg);
      tiltClickSuppressedRef.current = true;
      stopTiltHold();
      const delay = window.setTimeout(() => {
        const interval = window.setInterval(() => tiltByButton(deltaDeg), 80);
        if (tiltHoldRef.current) tiltHoldRef.current.interval = interval;
      }, 300);
      tiltHoldRef.current = { delay, interval: null };
    },
    onPointerUp: stopTiltHold,
    onPointerLeave: stopTiltHold,
    onPointerCancel: stopTiltHold,
    onClick: () => {
      if (tiltClickSuppressedRef.current) {
        tiltClickSuppressedRef.current = false;
        return;
      }
      tiltByButton(deltaDeg);
    },
  });
  const currentPresetLabel =
    ELEVATION_PRESETS.find(
      (p) => p.id === currentElevationPresetId({ targetX: 0, targetZ: 0, zoom: 1, elevationDeg: elevationUiDeg }),
    )?.label ?? 'Default';
  const cameraButtonClass =
    'flex h-10 min-w-11 items-center justify-center gap-1 rounded-full border border-white/25 bg-black/55 px-2 text-lg font-bold leading-none text-white shadow backdrop-blur-sm transition hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-default disabled:opacity-40';

  return (
    <div ref={rootRef} className="relative flex h-full w-full flex-col">
      <div ref={wrapRef} className="relative min-h-0 flex-1">
      <div className="pointer-events-none absolute inset-0" style={{ zIndex: Z_INDEX.canvas }}>
        <Canvas
          frameloop="demand"
          dpr={[1, dprCap]}
          shadows={false}
          gl={{
            antialias: !(smallScreen && typeof window !== 'undefined' && window.devicePixelRatio >= 1.5),
            powerPreference: smallScreen ? 'default' : 'high-performance',
          }}
          camera={{ position: cameraPositionForAspect(1), fov: BOARD_CAMERA_FOV_DEG, near: 0.5, far: 120 }}
          onCreated={(s) => {
            s.camera.lookAt(0, 0, 0);
            // Dev-only perf probe (tree-shaken in prod): lets fixture checks
            // read renderer.info.render calls/triangles via CDP.
            if (import.meta.env.DEV) {
              (window as unknown as { __board3dGl?: typeof s.gl }).__board3dGl = s.gl;
            }
            s.gl.domElement.addEventListener(
              'webglcontextlost',
              (e) => {
                e.preventDefault();
                if (!disposedRef.current) onContextLost?.();
              },
              { once: true },
            );
            s.gl.domElement.addEventListener(
              'webglcontextrestored',
              () => {
                s.invalidate();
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
          <CameraRig cameraRef={cameraRef} viewRef={viewRef} invalidateRef={invalidateRef} />
          <AdaptiveDpr dprCap={dprCap} onStepDown={(next) => setDprCap(next)} />
          <DemandRefresh state={state} />
          <group>
            <mesh position={[0, 0, 0]}>
              <boxGeometry args={[BOARD_UNITS + 0.5, 0.35, BOARD_UNITS + 0.5]} />
              <meshStandardMaterial color={tokens.texture.slab} roughness={0.85} metalness={0} />
            </mesh>
            {BOARD_TILES.map((tile) => {
              const p = tileIndexToPosition(tile.id);
              const geometry =
                p.width >= 1.5 && p.depth >= 1.5
                  ? tileBoxes.geoCorner
                  : p.width > p.depth
                    ? tileBoxes.geoWide
                    : tileBoxes.geoTall;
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
            <primitive object={ownerTintMesh} />
          </group>
          {focusedTileId !== null && <FocusHighlight tileId={focusedTileId} />}
          {selectedTileId !== null &&
            Number.isInteger(selectedTileId) &&
            selectedTileId >= 0 &&
            selectedTileId <= 39 && <SelectedHighlight tileId={selectedTileId} />}
          {[...new Set(chaosHighlightTileIds.filter((id) => Number.isInteger(id) && id >= 0 && id <= 39))].map((id) => (
            <ChaosTileGlow key={id} tileId={id} />
          ))}
          <Tokens state={state} events={events} eventBatchId={eventBatchId} diceQueue={diceQueueRef.current} onBusyChange={handleTokensBusy} />
          <Dice3D state={state} events={events} eventBatchId={eventBatchId} queue={diceQueueRef.current} />
          <Buildings state={state} diceQueue={diceQueueRef.current} tokensBusyRef={queueBusyRef} invalidateRef={invalidateRef} />
        </Canvas>
      </div>
      {/* Invisible picking layer: taps/clicks select tiles, mouse hover shows
          the tooltip, drags/pinches/wheel drive the camera. touch-action is
          pan-y at the fit view (vertical page scroll still works and cancels
          the gesture via pointercancel; horizontal drags rotate) and none
          once zoomed in (the board captures every move). Two fingers are
          classified per gesture: pinch-zoom or vertical-travel tilt.
          Right-drag orbits and the context menu is suppressed here. */}
      <div
        ref={pickRef}
        data-board-pick="true"
        className="absolute inset-0"
        style={{ touchAction: zoomed ? 'none' : 'pan-y' }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={onPickDown}
        onPointerMove={onPickMove}
        onPointerUp={onPickUp}
        onPointerCancel={onPickCancel}
        onPointerLeave={clearHover}
        onDoubleClick={onPickDoubleClick}
      />
      {/* Camera controls: one compact horizontal row centred directly below
          the canvas (top-full of the canvas wrap, over the reserved spacer
          strip) — outside the board footprint and the centre panel, so it
          can never cover deed values, action buttons, tiles or the hover
          card. Text labels show at >=1280px viewports; below 1024px this is
          the slim phone row (see toolbarPlacement in overlapLayout.ts). */}
      <div
        ref={toolbarRef}
        className="absolute left-1/2 top-[calc(100%+2px)] flex -translate-x-1/2 flex-row items-center gap-1.5 whitespace-nowrap"
        style={{ zIndex: Z_INDEX.toolbar }}
        role="group"
        aria-label="3D board camera controls"
      >
        <button
          type="button"
          className={cameraButtonClass}
          aria-label="Zoom in"
          title="Zoom in"
          disabled={atMaxZoom}
          onClick={() => zoomCameraByButton(1.35)}
        >
          <span aria-hidden="true">+</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">Zoom in</span>
        </button>
        <button
          type="button"
          className={cameraButtonClass}
          aria-label="Zoom out"
          title="Zoom out"
          disabled={!zoomed}
          onClick={() => zoomCameraByButton(1 / 1.35)}
        >
          <span aria-hidden="true">−</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">Zoom out</span>
        </button>
        {/* Tilt up/down are desktop/tablet-only (>=640px): on phones the
            cycling View button below is the tilt control, keeping the slim
            row inside 360px (plus two-finger tilt on the canvas itself). */}
        <button
          type="button"
          className="hidden h-11 min-w-11 items-center justify-center gap-1 rounded-full border border-white/25 bg-black/55 px-2 text-lg font-bold leading-none text-white shadow backdrop-blur-sm transition hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 min-[640px]:flex aria-disabled:cursor-default aria-disabled:opacity-40"
          aria-label="Tilt up"
          title="Tilt up"
          aria-disabled={elevationUiDeg >= MAX_ELEVATION_DEG}
          {...tiltButtonHandlers(5)}
        >
          <span aria-hidden="true">▲</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">Tilt up</span>
        </button>
        <button
          type="button"
          className="hidden h-11 min-w-11 items-center justify-center gap-1 rounded-full border border-white/25 bg-black/55 px-2 text-lg font-bold leading-none text-white shadow backdrop-blur-sm transition hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 min-[640px]:flex aria-disabled:cursor-default aria-disabled:opacity-40"
          aria-label="Tilt down"
          title="Tilt down"
          aria-disabled={elevationUiDeg <= MIN_ELEVATION_DEG}
          {...tiltButtonHandlers(-5)}
        >
          <span aria-hidden="true">▼</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">Tilt down</span>
        </button>
        <button
          type="button"
          className={cameraButtonClass.replace('h-10', 'h-11')}
          aria-label="Cycle camera view preset (Low, Default, Top)"
          title={`Camera view: ${currentPresetLabel} — activate to cycle Low / Default / Top`}
          onClick={cycleViewPreset}
        >
          <span aria-hidden="true">◐</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">View · {currentPresetLabel}</span>
        </button>
        <button
          type="button"
          className={cameraButtonClass}
          aria-label="Reset view"
          title="Reset view"
          disabled={cameraAtRest && !followMode}
          onClick={resetCameraView}
        >
          <span aria-hidden="true">⟲</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">Reset</span>
        </button>
        <button
          type="button"
          className={`${cameraButtonClass} ${followMode ? 'bg-amber-500/80 hover:bg-amber-500/90' : ''}`}
          aria-label="Follow current player"
          aria-pressed={followMode}
          title="Follow current player"
          onClick={() => setFollowMode((on) => !on)}
        >
          <span aria-hidden="true">◎</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">Follow</span>
        </button>
        <button
          type="button"
          className={cameraButtonClass}
          aria-label="Zoom to my token"
          title="Zoom to my token"
          onClick={() => {
            const me = viewerId ? state.players.find((p) => p.id === viewerId) : null;
            if (me && !me.bankrupt) {
              animateViewTo(
                focusCameraViewForTile(me.position, getCameraViewport(), undefined, elevationOf(viewRef.current)),
              );
            }
          }}
        >
          <span aria-hidden="true">🎯</span>
          <span className="hidden text-xs font-semibold min-[1280px]:inline">My token</span>
        </button>
      </div>
      {/* Polite announcements for tilt changes (buttons, presets, keys). */}
      <span ref={tiltLiveRef} className="sr-only" role="status" aria-live="polite" />
      {hoverTile && (
        <div ref={tipRef} className="tile-tooltip" style={{ left: 0, top: 0, zIndex: Z_INDEX.hoverCard }} role="tooltip">
          <div className="font-display text-[13px] font-bold leading-tight text-gold">{hoverTile.name}</div>
          <TipBody tile={hoverTile} state={state} />
          {describeSpecialTile(hoverTile, state) && <div className="mt-1 text-white/70">{describeSpecialTile(hoverTile, state)}</div>}
          {hoverTile.type === 'PROPERTY' && <div className="mt-1 text-white/80">Buildings: {hoverBuildingsLabel}</div>}
          {isOwnable(hoverTile) && (
            <div className="mt-1 border-t border-white/10 pt-1 text-white/80">
              {hoverOwner
                ? `Owner: ${hoverOwner.name.charAt(0).toUpperCase()} · ${hoverOwner.name} · ${colorName(hoverOwner.color)}`
                : 'Unowned'}
              {hoverPs?.mortgaged ? ' · Mortgaged' : ''}
            </div>
          )}
        </div>
      )}
      </div>
      {/* Reserved strip below the canvas: the camera toolbar row centres
          itself here (absolute top-full of the canvas wrap above). */}
      <div className="h-12 shrink-0" aria-hidden="true" />
    </div>
  );
}
