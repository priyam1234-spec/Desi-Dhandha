/**
 * Pure state machine for WebGL context loss in the 3D view.
 *
 * Flow: `active` (3D shown) --LOST--> `lost` --FALLBACK--> `fallback` (2D
 * shown) --RESTORED--> `offered` (2D shown + "Back to 3D" offered)
 * --BACK_TO_3D--> `active`. The view never switches back to 3D by itself:
 * `offered` only becomes `active` on the explicit BACK_TO_3D event (user
 * tap). Unexpected events are no-ops, so duplicate lost/restored signals
 * (or a restore racing the unmount) can never corrupt the flow.
 *
 * Framework-free and DOM-free like the rest of `render3d`'s pure modules,
 * so it runs headless in unit tests. `GameScreen` owns the machine state;
 * `Board3D` only reports lost/restored.
 */

export type ContextLossState = 'active' | 'lost' | 'fallback' | 'offered';

export type ContextLossEvent = 'LOST' | 'FALLBACK' | 'RESTORED' | 'BACK_TO_3D' | 'DISMISS';

export const INITIAL_CONTEXT_STATE: ContextLossState = 'active';

/** Advance the machine. Unknown/invalid transitions return the state unchanged. */
export function reduceContextLoss(state: ContextLossState, event: ContextLossEvent): ContextLossState {
  switch (state) {
    case 'active':
      return event === 'LOST' ? 'lost' : state;
    case 'lost':
      // FALLBACK is dispatched by the parent as soon as it swaps to 2D.
      return event === 'FALLBACK' ? 'fallback' : state;
    case 'fallback':
      return event === 'RESTORED' ? 'offered' : state;
    case 'offered':
      if (event === 'BACK_TO_3D') return 'active';
      if (event === 'DISMISS') return 'fallback';
      return state;
    default:
      return state;
  }
}

/** True only in `offered`: 2D is showing and "Back to 3D" may be offered. */
export function canGoBackTo3D(state: ContextLossState): boolean {
  return state === 'offered';
}

/** True while the 3D view is (or is about to be) the visible board. */
export function is3DActive(state: ContextLossState): boolean {
  return state === 'active';
}
