import { track } from '@vercel/analytics';

/**
 * Privacy-friendly custom analytics. Only the events below are ever sent,
 * and only with the coarse numeric/enum properties each call site passes —
 * never names, room codes, chat text or any personal data.
 *
 * `trackEvent` is a thin wrapper that never throws and does nothing in dev
 * builds or tests.
 */

export type AnalyticsEventName =
  | 'local_game_started'
  | 'online_room_created'
  | 'online_room_joined'
  | 'online_game_started'
  | 'invite_opened'
  | 'invite_shared'
  | 'view_mode_changed'
  | 'game_finished';

export type AnalyticsProps = Record<string, string | number | boolean>;

const ALLOWED_EVENTS: ReadonlySet<string> = new Set<AnalyticsEventName>([
  'local_game_started',
  'online_room_created',
  'online_room_joined',
  'online_game_started',
  'invite_opened',
  'invite_shared',
  'view_mode_changed',
  'game_finished',
]);

function analyticsEnabled(): boolean {
  try {
    const nodeEnv =
      typeof process !== 'undefined' ? (process.env as Record<string, string | undefined>)?.NODE_ENV : undefined;
    // Explicit production (Vite replaces NODE_ENV in production builds).
    if (nodeEnv === 'production') return true;
    if (nodeEnv === 'development' || nodeEnv === 'test') return false;
    // Fallback where NODE_ENV is unavailable.
    return import.meta.env.MODE === 'production';
  } catch {
    return false;
  }
}

export function trackEvent(name: string, props?: AnalyticsProps): void {
  try {
    if (!analyticsEnabled()) return;
    if (!ALLOWED_EVENTS.has(name)) return;
    track(name, props);
  } catch {
    // Analytics must never break the game.
  }
}
