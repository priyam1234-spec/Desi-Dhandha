import { afterEach, describe, expect, it, vi } from 'vitest';

const trackMock = vi.hoisted(() => vi.fn(() => undefined));

vi.mock('@vercel/analytics', () => ({
  track: trackMock,
}));

import { trackEvent } from './analytics.ts';

describe('trackEvent', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    trackMock.mockClear();
  });

  it('swallows errors thrown by the analytics client', () => {
    trackMock.mockImplementation(() => {
      throw new Error('analytics unavailable');
    });
    // Simulate a production build so the wrapper actually calls through.
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => trackEvent('local_game_started', { players: 2, bots: 0 })).not.toThrow();
    expect(trackMock).toHaveBeenCalledWith('local_game_started', { players: 2, bots: 0 });
  });

  it('does nothing in tests by default', () => {
    trackEvent('online_room_created');
    expect(trackMock).not.toHaveBeenCalled();
  });

  it('does nothing for events outside the allowlist', () => {
    vi.stubEnv('NODE_ENV', 'production');
    trackEvent('chat_message_sent', { text: 'hello' });
    expect(trackMock).not.toHaveBeenCalled();
  });
});
