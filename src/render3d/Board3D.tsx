/**
 * Optional 3D board (react-three-fiber). Read-only view: it takes the engine
 * GameState as a prop (same prop GameBoard gets) and never dispatches actions.
 * The whole board face — tile colours, names, prices, ownership, buildings,
 * mortgages — is drawn into ONE CanvasTexture from boardData (no drei <Text>,
 * no CDN fonts). Player tokens are simple coloured cylinders positioned from
 * state. Loaded lazily via React.lazy so the 2D bundle stays small.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BOARD_TILES, COLOR_GROUPS, formatMoney } from '../data/boardData.ts';
import type { BoardTile, TileIcon } from '../data/boardData.ts';
import type { GameEvent, GameState, Player } from '../engine/types.ts';
import { prefersReducedMotion } from '../ui/motion.ts';
import { BOARD_UNITS, sideFor, tileIndexToPosition } from './layout.ts';
import type { BoardSide } from './layout.ts';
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

/** Text rotation (canvas, y-down) so tiles read correctly from the +Z camera. */
const SIDE_ANGLE: Record<BoardSide, number> = {
  bottom: 0,
  left: -Math.PI / 2,
  top: Math.PI,
  right: Math.PI / 2,
};

const CORNER_ANGLE: Record<number, number> = {
  0: 0,
  10: 0,
  20: Math.PI,
  30: Math.PI,
};

/** Local +y (strip edge) points outward on bottom/top, inward on left/right. */
const STRIP_SIGN: Record<BoardSide, 1 | -1> = { bottom: 1, top: 1, left: -1, right: -1 };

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

function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startPx: number): void {
  let px = startPx;
  ctx.font = `700 ${px}px system-ui, sans-serif`;
  while (px > 8 && ctx.measureText(text).width > maxWidth) {
    px -= 2;
    ctx.font = `700 ${px}px system-ui, sans-serif`;
  }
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
    const cx = rx + rw / 2;
    const cy = ry + rh / 2;
    const ps = state.props[tile.id] ?? { ownerId: null, mortgaged: false, buildings: 0 };
    const side = sideFor(tile.id);
    const angle = CORNER_ANGLE[tile.id] ?? SIDE_ANGLE[side];
    const stripSign = tile.id === 0 || tile.id === 10 || tile.id === 20 || tile.id === 30 ? 1 : STRIP_SIGN[side];
    const darkText = !(tile.type === 'GO' || tile.type === 'FREE_PARKING' || tile.type === 'GO_TO_JAIL');
    const ink = darkText ? '#2a2118' : '#f5efe2';

    ctx.fillStyle = tileBackground(tile);
    ctx.fillRect(rx, ry, rw, rh);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Colour strip on the outer edge (local +y scaled by stripSign).
    const strip = tileStripColor(tile);
    if (strip) {
      ctx.fillStyle = strip;
      const localH = rh;
      const h = localH * 0.24;
      const y = stripSign > 0 ? localH / 2 - h : -localH / 2;
      ctx.fillRect(-rw / 2, y, rw, h);
    }

    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Name (shrunk to fit), then icon, then price.
    const localW = rw;
    const localH = rh;
    fitFont(ctx, tile.name, localW * 0.92, Math.min(localW, localH) * 0.17);
    ctx.fillText(tile.name, 0, -localH * 0.27, localW * 0.92);

    if (tile.icon) {
      ctx.font = `${localH * 0.34}px system-ui, sans-serif`;
      ctx.fillText(ICON_GLYPH[tile.icon], 0, localH * 0.02);
    }

    if ('price' in tile) {
      fitFont(ctx, formatMoney(tile.price), localW * 0.8, localH * 0.15);
      ctx.fillText(formatMoney(tile.price), 0, localH * 0.3);
    } else if (tile.type === 'TAX') {
      fitFont(ctx, formatMoney(tile.amount), localW * 0.8, localH * 0.15);
      ctx.fillText(formatMoney(tile.amount), 0, localH * 0.3);
    }

    // Buildings: small squares along the inner edge (hotel = one red block).
    if (ps.buildings > 0) {
      const sq = localH * 0.11;
      const gap = sq * 1.35;
      const totalW = ps.buildings === 5 ? sq * 2 : gap * (ps.buildings - 1) + sq;
      ctx.fillStyle = ps.buildings === 5 ? '#c0392b' : '#2e7d46';
      const by = stripSign > 0 ? -localH / 2 + sq : localH / 2 - sq * 2;
      for (let i = 0; i < (ps.buildings === 5 ? 1 : ps.buildings); i++) {
        const w = ps.buildings === 5 ? sq * 2 : sq;
        ctx.fillRect(-totalW / 2 + i * gap, by, w, sq);
      }
      ctx.fillStyle = ink;
    }

    // Mortgaged: hatch + badge.
    if (ps.mortgaged) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-localW / 2, -localH / 2, localW, localH);
      ctx.clip();
      ctx.fillStyle = 'rgba(45,45,45,0.42)';
      ctx.fillRect(-localW / 2, -localH / 2, localW, localH);
      ctx.strokeStyle = 'rgba(30,30,30,0.5)';
      ctx.lineWidth = Math.max(1, localH * 0.02);
      for (let x = -localW; x < localW; x += localH * 0.22) {
        ctx.beginPath();
        ctx.moveTo(x, -localH / 2);
        ctx.lineTo(x + localH * 0.5, localH / 2);
        ctx.stroke();
      }
      ctx.restore();
      ctx.font = `800 ${localH * 0.16}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffd9d9';
      ctx.fillText('MORTGAGED', 0, localH * 0.18);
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

const TOKEN_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-0.24, -0.24],
  [0.24, -0.24],
  [-0.24, 0.24],
  [0.24, 0.24],
  [0, -0.24],
  [0, 0.24],
  [-0.24, 0],
  [0.24, 0],
];

const TOKEN_BASE_Y = 0.27;
const HOP_HEIGHT = 0.22;
const EMPTY_EVENTS: GameEvent[] = [];

function tokenWorldPosition(tile: number, playerIndex: number): { x: number; z: number } {
  const pos = tileIndexToPosition(tile);
  const [ox, oz] = TOKEN_OFFSETS[playerIndex % TOKEN_OFFSETS.length];
  const step = Math.min(pos.width, pos.depth);
  return { x: pos.x + ox * step, z: pos.z + oz * step };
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

/** Builds one player token. Kept behind a factory so a GLB model can replace the primitive later. */
export function createTokenMesh(player: Pick<Player, 'color'>): THREE.Group {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.19, 0.16, 20),
    new THREE.MeshStandardMaterial({ color: player.color, roughness: 0.35, metalness: 0.05 }),
  );
  group.add(mesh);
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
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    camera.lookAt(0, 0, 0);
    invalidate();
  }, [camera, invalidate]);
  return null;
}

export interface Board3DProps {
  state: GameState;
  /** Raw events from the latest action/snapshot, for token animation. */
  events?: GameEvent[];
  /** Monotonically increasing batch id; each batch is processed at most once. */
  eventBatchId?: number;
  /** Use a 1024px texture instead of 2048px (small screens). */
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
  const size = smallScreen ? 1024 : 2048;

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
      camera={{ position: [0, 14.5, 10.2], fov: 42, near: 0.1, far: 100 }}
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
