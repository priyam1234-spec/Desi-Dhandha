/**
 * 3D dice for the optional 3D board. Two rounded cubes with pip discs (no
 * image assets), tumbling on a scripted path to the exact faces from the
 * engine's DICE event. Read-only like the rest of Board3D: it consumes
 * events + the shared DiceQueue gate and never dispatches actions.
 *
 * Frame work happens in refs/useFrame only (no per-frame React state);
 * geometries/materials/texture are disposed on unmount.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { CanvasTexture, CircleGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { GameEvent, GameState } from '../engine/types.ts';
import { prefersReducedMotion } from '../ui/motion.ts';
import { playSound } from '../utils/soundEffects.ts';
import {
  FACE_NORMALS,
  DiceQueue,
  buildTumblePlan,
  diceRollKey,
  effectiveDiceValues,
  interpolateTumble,
  orientationForFace,
  parseDiceOverride,
} from './diceAnimation.ts';
import type { ActiveDiceRoll, DiceRollRequest, DiceValues, TumblePlan } from './diceAnimation.ts';

const DIE_SIZE = 0.84;
const DIE_X = 0.62;
/** Far-centre of the felt (felt spans -4.5..4.5), above the HTML centre panel. */
const DICE_Z = -3.4;
// Mirrors Board3D tile constants: slab top 0.175 + tile box 0.12 + 0.002 offset.
const BOARD_TOP_Y = 0.297;
const DICE_REST_Y = BOARD_TOP_Y + DIE_SIZE / 2;
const BOUNCE_HEIGHT = 0.48;
const PIP_SPACING = 0.21;

const PIP_LAYOUT: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

type Vec3 = [number, number, number];

/** Face basis (u, v, outward normal) per value; opposites sum to 7. */
const FACES: Array<{ value: number; normal: Vec3; u: Vec3; v: Vec3 }> = [
  { value: 1, normal: FACE_NORMALS[1], u: [1, 0, 0], v: [0, 0, 1] },
  { value: 6, normal: FACE_NORMALS[6], u: [1, 0, 0], v: [0, 0, -1] },
  { value: 2, normal: FACE_NORMALS[2], u: [1, 0, 0], v: [0, 1, 0] },
  { value: 5, normal: FACE_NORMALS[5], u: [-1, 0, 0], v: [0, 1, 0] },
  { value: 3, normal: FACE_NORMALS[3], u: [0, 0, -1], v: [0, 1, 0] },
  { value: 4, normal: FACE_NORMALS[4], u: [0, 0, 1], v: [0, 1, 0] },
];

function buildDie(initialFace: number): Group {
  const group = new Group();
  const body = new Mesh(
    new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, 0.1),
    new MeshStandardMaterial({ color: 0xf5efdd, roughness: 0.35, metalness: 0 }),
  );
  group.add(body);

  const pipGeometry = new CircleGeometry(0.085, 20);
  const pipMaterial = new MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.5, metalness: 0 });
  const zAxis = new Vector3(0, 0, 1);
  for (const face of FACES) {
    const normal = new Vector3(...face.normal);
    const quaternion = new Quaternion().setFromUnitVectors(zAxis, normal);
    for (const index of PIP_LAYOUT[face.value] ?? []) {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const a = (col - 1) * PIP_SPACING;
      const b = (row - 1) * PIP_SPACING;
      const pip = new Mesh(pipGeometry, pipMaterial);
      pip.position.set(
        face.normal[0] * (DIE_SIZE / 2 + 0.004) + face.u[0] * a + face.v[0] * b,
        face.normal[1] * (DIE_SIZE / 2 + 0.004) + face.u[1] * a + face.v[1] * b,
        face.normal[2] * (DIE_SIZE / 2 + 0.004) + face.u[2] * a + face.v[2] * b,
      );
      pip.quaternion.copy(quaternion);
      group.add(pip);
    }
  }

  const settled = orientationForFace(initialFace);
  group.rotation.set(settled[0], settled[1], settled[2]);
  return group;
}

/** Small generated "Doubles!" label texture (no external image files). */
function createDoublesTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.roundRect(66, 18, 380, 92, 46);
  ctx.fillStyle = 'rgba(8, 8, 12, 0.78)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#f2c14e';
  ctx.stroke();
  ctx.font = '800 58px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f2c14e';
  ctx.fillText('Doubles!', 256, 66);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export interface Dice3DProps {
  state: GameState;
  events: GameEvent[];
  eventBatchId: number;
  /** Shared gate: Board3D advances tokens only while this queue is idle. */
  queue: DiceQueue;
}

export function Dice3D({ state, events, eventBatchId, queue }: Dice3DProps) {
  const invalidate = useThree((s) => s.invalidate);

  const override = useMemo<DiceValues | null>(() => {
    if (typeof window === 'undefined' || !import.meta.env.DEV) return null;
    return parseDiceOverride(window.location.search, {
      dev: true,
      hostname: window.location.hostname,
    });
  }, []);

  const dieGroups = useMemo(() => {
    const resting = queue.getRestingValues();
    return [buildDie(resting[0]), buildDie(resting[1])];
  }, [queue]);

  const doublesTexture = useMemo(createDoublesTexture, []);

  const currentValuesRef = useRef<DiceValues>([...queue.getRestingValues()] as DiceValues);
  const planRef = useRef<TumblePlan | null>(null);
  const processedBatchRef = useRef(eventBatchId);
  const sequenceRef = useRef(0);
  const bounceRefs = useRef<Array<Group | null>>([null, null]);
  const shadowRefs = useRef<Array<Mesh | null>>([null, null]);
  const spriteMaterialRef = useRef<SpriteMaterial | null>(null);

  const applyResting = useCallback(
    (values: DiceValues) => {
      currentValuesRef.current = values;
      dieGroups.forEach((group, i) => {
        const settled = orientationForFace(values[i]);
        group.rotation.set(settled[0], settled[1], settled[2]);
      });
      bounceRefs.current.forEach((group) => group?.position.set(0, 0, 0));
    },
    [dieGroups],
  );

  const handleStarted = useCallback((roll: ActiveDiceRoll) => {
    planRef.current = buildTumblePlan(currentValuesRef.current, roll.values);
    playSound('dice');
  }, []);

  const handleSettled = useCallback(
    (roll: DiceRollRequest) => {
      planRef.current = null;
      applyResting(roll.values);
    },
    [applyResting],
  );

  const skip = useCallback(() => {
    if (!queue.isBusy()) return;
    const result = queue.skip();
    result.settled.forEach(handleSettled);
    result.started.forEach(handleStarted);
    invalidate();
  }, [queue, handleSettled, handleStarted, invalidate]);

  // Consume each event batch at most once (first render / rejoin batches are
  // pre-marked processed, so the current dice appear at rest, no animation).
  useEffect(() => {
    if (eventBatchId <= processedBatchRef.current) return;
    processedBatchRef.current = eventBatchId;
    const reduced = document.hidden || prefersReducedMotion();
    let sawDice = false;
    let lastValues: DiceValues = [1, 1];
    let lastDoubles = false;
    for (const event of events) {
      // UTILITY_RENT re-rolls rent privately and never updates lastDice, so
      // (like the 2D dice) it must not retrigger the throw or the gate.
      if (event.type !== 'DICE' || (event.purpose !== 'MOVE' && event.purpose !== 'JAIL')) continue;
      sawDice = true;
      const values = effectiveDiceValues(event.dice, override);
      lastValues = values;
      lastDoubles = values[0] === values[1];
      if (!reduced) {
        sequenceRef.current += 1;
        const started = queue.enqueue({
          id: diceRollKey(state.turnNumber, state.currentIdx, state.turn.doubles, event.dice, sequenceRef.current),
          values,
          doubles: lastDoubles,
        });
        if (started) handleStarted(started);
      }
    }
    if (reduced && sawDice) {
      queue.snap(lastValues, lastDoubles);
      planRef.current = null;
      applyResting(lastValues);
    }
    if (queue.isBusy()) invalidate();
  }, [state, events, eventBatchId, queue, override, handleStarted, applyResting, invalidate]);

  // Tap-to-skip, recognised on pointer-UP (not down) so camera drags and
  // pinches on the board never skip the throw: a skip fires only for a
  // single-pointer tap that stayed within 10px/600ms, did not land on a
  // board tile, and was not part of a camera gesture (Board3D flags those
  // via data-camera-gesture on the picking layer; its React pointerup
  // handler runs before this window listener and clears the flags after).
  // (The mesh onPointerDown below still skips instantly on a direct dice tap.)
  useEffect(() => {
    const active = new Set<number>();
    let multiPointer = false;
    let down: { id: number; x: number; y: number; time: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      active.add(e.pointerId);
      if (active.size > 1) {
        multiPointer = true;
        down = null;
        return;
      }
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, time: performance.now() };
    };
    const onPointerUp = (e: PointerEvent) => {
      active.delete(e.pointerId);
      const wasMulti = multiPointer;
      if (active.size === 0) multiPointer = false;
      if (!down || down.id !== e.pointerId) return;
      const start = down;
      down = null;
      if (wasMulti) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
      if (performance.now() - start.time > 600) return;
      const layer =
        e.target instanceof Element ? e.target.closest<HTMLElement>('[data-board-pick]') : null;
      if (layer?.dataset.tileHit === '1' || layer?.dataset.cameraGesture === '1') return;
      if (queue.isBusy()) skip();
    };
    const onPointerCancel = (e: PointerEvent) => {
      active.delete(e.pointerId);
      if (active.size === 0) multiPointer = false;
      if (down?.id === e.pointerId) down = null;
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [queue, skip]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || !queue.isBusy()) return;
      const target = queue.getActive()?.values ?? queue.getRestingValues();
      queue.snap(target, target[0] === target[1]);
      planRef.current = null;
      applyResting(target);
      invalidate();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [queue, applyResting, invalidate]);

  useEffect(() => {
    return () => {
      dieGroups.forEach((group) =>
        group.traverse((child) => {
          if (child instanceof Mesh) {
            child.geometry.dispose();
            const material = child.material;
            if (Array.isArray(material)) material.forEach((m) => m.dispose());
            else material.dispose();
          }
        }),
      );
      doublesTexture.dispose();
    };
  }, [dieGroups, doublesTexture]);

  useFrame((_, delta) => {
    if (document.hidden) return;
    const result = queue.advance(delta * 1000);
    result.settled.forEach(handleSettled);
    result.started.forEach(handleStarted);

    const active = queue.getActive();
    const plan = planRef.current;
    let bounce = 0;
    if (active && plan) {
      const progress =
        active.phase === 'pause' || active.durationMs <= 0
          ? 1
          : Math.min(1, active.phaseElapsedMs / active.durationMs);
      for (let i = 0; i < 2; i += 1) {
        const euler = interpolateTumble(plan.dice[i], progress);
        dieGroups[i].rotation.set(euler[0], euler[1], euler[2]);
      }
      if (active.phase === 'tumbling') bounce = Math.sin(Math.PI * Math.min(1, progress)) * BOUNCE_HEIGHT;
    }
    bounceRefs.current.forEach((group) => group?.position.set(0, bounce, 0));
    shadowRefs.current.forEach((mesh) => {
      if (!mesh) return;
      const scale = Math.max(0.55, 1 - bounce * 0.45);
      mesh.scale.set(scale, scale, scale);
    });
    const showDoubles = (!active || active.phase === 'pause') && queue.getRestingDoubles();
    if (spriteMaterialRef.current) spriteMaterialRef.current.opacity = showDoubles ? 0.95 : 0;

    if (queue.isBusy() || result.settled.length > 0 || result.started.length > 0) invalidate();
  });

  return (
    <group>
      {([-1, 1] as const).map((side, i) => (
        <mesh
          key={`shadow-${i}`}
          ref={(mesh) => {
            shadowRefs.current[i] = mesh;
          }}
          rotation-x={-Math.PI / 2}
          position={[side * DIE_X, BOARD_TOP_Y + 0.008, DICE_Z]}
          renderOrder={1}
        >
          <circleGeometry args={[0.62, 24]} />
          <meshBasicMaterial color={0x000000} transparent opacity={0.38} depthWrite={false} />
        </mesh>
      ))}
      {([-1, 1] as const).map((side, i) => (
        <group
          key={`die-${i}`}
          ref={(group) => {
            bounceRefs.current[i] = group;
          }}
        >
          <primitive
            object={dieGroups[i]}
            position={[side * DIE_X, DICE_REST_Y, DICE_Z]}
            onPointerDown={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              skip();
            }}
          />
        </group>
      ))}
      <sprite position={[0, BOARD_TOP_Y + 1.45, DICE_Z]} scale={[2.0, 0.5, 1]}>
        <spriteMaterial ref={spriteMaterialRef} map={doublesTexture} transparent opacity={0} depthWrite={false} />
      </sprite>
    </group>
  );
}
