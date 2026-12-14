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
import { BOARD_TILES, COLOR_GROUPS, formatMoney } from '../data/boardData.ts';
import type { BoardTile, TileIcon } from '../data/boardData.ts';
import type { GameEvent, GameState, Player } from '../engine/types.ts';
import { prefersReducedMotion } from '../ui/motion.ts';
import { BOARD_UNITS, sideFor, tileIndexToPosition } from './layout.ts';
import { BOARD_CAMERA_FOV_DEG, cameraPositionForAspect } from './camera.ts';
import { tileLabelLines } from './tileLabels.ts';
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
  switch (tile.type) {
    case 'PROPERTY':
      return '#eee3c8';
    case 'RAILWAY':
      return '#ddd5c2';
    case 'UTILITY':
      return '#d3e2ee';
    case 'TAX':
      return '#e9dcbc';
    case 'CHANCE':
      return '#f4b95a';
    case 'COMMUNITY_CHEST':
      return '#8fc1dd';
    case 'GO':
      return '#b3382e';
    case 'JAIL':
      return '#9aa0a8';
    case 'FREE_PARKING':
      return '#3f7d4e';
    case 'GO_TO_JAIL':
      return '#33475e';
  }
}

function tileStripColor(tile: BoardTile): string | null {
  if (tile.type === 'PROPERTY') return COLOR_GROUPS[tile.colorGroup].hex;
  if (tile.type === 'RAILWAY') return '#6b7280';
  if (tile.type === 'UTILITY') return '#3b82a0';
  return null;
}

/** Draws the whole board face into a canvas and wraps it in a CanvasTexture. */
function createBoardTexture(state: GameState, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = size / BOARD_UNITS;
  const playerById = new Map(state.players.map((p) => [p.id, p]));

  ctx.fillStyle = '#101018';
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
    const ink = darkText ? '#2a2118' : '#f5efe2';
    const localW = rw;
    const localH = rh;

    ctx.fillStyle = tileBackground(tile);
    ctx.fillRect(rx, ry, rw, rh);

    ctx.save();
    ctx.translate(rx + rw / 2, ry + rh / 2);

    const strip = tileStripColor(tile);
    const isSideStrip = side === 'left' || side === 'right';
    const stripH = isSideStrip || isCorner ? 0 : localH * 0.22;
    const stripW = isSideStrip && !isCorner ? localW * 0.16 : 0;
    if (strip && !isCorner) {
      ctx.fillStyle = strip;
      if (side === 'bottom') ctx.fillRect(-localW / 2, localH / 2 - stripH, localW, stripH);
      else if (side === 'top') ctx.fillRect(-localW / 2, -localH / 2, localW, stripH);
      else if (side === 'left') ctx.fillRect(-localW / 2, -localH / 2, stripW, localH);
      else ctx.fillRect(localW / 2 - stripW, -localH / 2, stripW, localH);
    }

    if (ps.mortgaged) {
      ctx.fillStyle = 'rgba(45,45,45,0.42)';
      ctx.fillRect(-localW / 2, -localH / 2, localW, localH);
    }

    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const zoneTopY = -localH / 2 + (side === 'top' && !isCorner ? stripH + localH * 0.05 : localH * 0.04);
    const zoneBottomY = localH / 2 - (side === 'bottom' && !isCorner ? stripH + localH * 0.05 : localH * 0.04);
    const zoneH = Math.max(1, zoneBottomY - zoneTopY);
    const zoneCenterX = side === 'left' && !isCorner ? stripW / 2 : side === 'right' && !isCorner ? -stripW / 2 : 0;
    const maxTextW = (localW - stripW) * 0.9;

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
      const priceFontPx = fitFont(ctx, priceText, maxTextW * 0.82, minDim * 0.17);
      ctx.font = `700 ${priceFontPx}px system-ui, sans-serif`;
      ctx.fillText(priceText, zoneCenterX, zoneTopY + zoneH * (tile.icon ? 0.84 : 0.68));
    }

    if (ps.buildings > 0) {
      const sq = Math.min(localW, localH) * 0.11;
      const gap = sq * 1.35;
      const count = ps.buildings === 5 ? 1 : ps.buildings;
      const each = ps.buildings === 5 ? sq * 2 : sq;
      const total = ps.buildings === 5 ? sq * 2 : gap * (count - 1) + sq;
      ctx.fillStyle = ps.buildings === 5 ? '#c0392b' : '#2e7d46';
      if (isCorner || side === 'bottom') {
        const y = -localH / 2 + sq * 0.35;
        for (let i = 0; i < count; i++) ctx.fillRect(-total / 2 + i * gap, y, each, sq);
      } else if (side === 'top') {
        const y = localH / 2 - sq * 1.35;
        for (let i = 0; i < count; i++) ctx.fillRect(-total / 2 + i * gap, y, each, sq);
      } else if (side === 'left') {
        const x = localW / 2 - sq * 1.35;
        for (let i = 0; i < count; i++) ctx.fillRect(x, -total / 2 + i * gap, sq, each);
      } else {
        const x = -localW / 2 + sq * 0.35;
        for (let i = 0; i < count; i++) ctx.fillRect(x, -total / 2 + i * gap, sq, each);
      }
      ctx.fillStyle = ink;
    }

    if (ps.mortgaged) {
      const r = Math.min(localW, localH) * 0.16;
      const bx = -localW / 2 + r * 1.15;
      const by = localH / 2 - r * 1.15;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = '#8f2d26';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,245,245,0.8)';
      ctx.lineWidth = Math.max(1, r * 0.14);
      ctx.stroke();
      ctx.font = `800 ${r * 1.15}px system-ui, sans-serif`;
      ctx.fillStyle = '#fff5f5';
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
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineWidth = Math.max(1, r * 0.18);
        ctx.stroke();
        ctx.font = `800 ${r * 1.1}px system-ui, sans-serif`;
        ctx.fillStyle = '#16130f';
        ctx.fillText((owner.name || '?').charAt(0).toUpperCase(), localW / 2 - r * 1.15, -localH / 2 + r * 1.15);
        ctx.fillStyle = ink;
      }
    }

    ctx.restore();

    // Tile outline + owner frame (unrotated, so the frame follows the rect).
    ctx.strokeStyle = 'rgba(20,16,10,0.5)';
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
  ctx.fillStyle = '#152a20';
  ctx.fillRect(centreStart, centreStart, centreSize, centreSize);
  ctx.strokeStyle = 'rgba(242,193,78,0.35)';
  ctx.lineWidth = Math.max(2, scale * 0.05);
  ctx.strokeRect(centreStart, centreStart, centreSize, centreSize);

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
const BOARD_TOP_Y = 0.185;
const TOKEN_BASE_Y = BOARD_TOP_Y + 0.18;
const SHADOW_Y = 0.192;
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
            onContextLost?.();
          },
          { once: true },
        );
      }}
      onError={() => onContextLost?.()}
      style={{ width: '100%', height: '100%' }}
    >
      <ambientLight intensity={0.9} />
      <directionalLight position={[6, 12, 4]} intensity={1.15} />
      <CameraRig />
      <DemandRefresh signature={signature} />
      <group>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[BOARD_UNITS + 0.5, 0.35, BOARD_UNITS + 0.5]} />
          <meshStandardMaterial color="#2b2119" roughness={0.85} metalness={0} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.185, 0]}>
          <planeGeometry args={[BOARD_UNITS, BOARD_UNITS]} />
          <meshStandardMaterial map={texture} roughness={0.9} metalness={0} />
        </mesh>
      </group>
      <Tokens state={state} events={events} eventBatchId={eventBatchId} />
    </Canvas>
  );
}
