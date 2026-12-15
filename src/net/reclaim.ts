import type { ReclaimInfo } from './protocol.ts';

/**
 * Pure state machine for the name-reclaim prompt:
 * idle -> offered (server said RECLAIMABLE) -> taking -> done | failed.
 * "Join with another name" (DISMISS) returns to idle without any server call.
 */
export type ReclaimState =
  | { kind: 'idle' }
  | { kind: 'offered'; code: string; info: ReclaimInfo }
  | { kind: 'taking'; code: string; info: ReclaimInfo }
  | { kind: 'done' }
  | { kind: 'failed'; code: string; info: ReclaimInfo; message: string };

export type ReclaimEvent =
  | { type: 'OFFER'; code: string; info: ReclaimInfo }
  | { type: 'TAKE' }
  | { type: 'SUCCESS' }
  | { type: 'FAIL'; message: string }
  | { type: 'DISMISS' };

export const initialReclaimState: ReclaimState = { kind: 'idle' };

export function reclaimReducer(state: ReclaimState, event: ReclaimEvent): ReclaimState {
  switch (event.type) {
    case 'OFFER':
      return { kind: 'offered', code: event.code, info: event.info };
    case 'TAKE':
      return state.kind === 'offered' || state.kind === 'failed'
        ? { kind: 'taking', code: state.code, info: state.info }
        : state;
    case 'SUCCESS':
      return state.kind === 'taking' ? { kind: 'done' } : state;
    case 'FAIL':
      return state.kind === 'taking'
        ? { kind: 'failed', code: state.code, info: state.info, message: event.message }
        : state;
    case 'DISMISS':
      return { kind: 'idle' };
  }
}
