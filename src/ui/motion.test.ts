import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getMotionPreference,
  prefersReducedMotion,
  setMotionPreference,
} from './motion.ts';

// Node test env: stub the per-device storage + matchMedia the preference
// module reads, so resolution (saved choice vs system setting) is locked.
function stubEnv({ systemReduce, saved }: { systemReduce: boolean; saved?: string }) {
  const store = new Map<string, string>();
  if (saved !== undefined) store.set('desi-dhandha-motion', saved);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('window', {
    matchMedia: (q: string) => ({ matches: systemReduce, media: q }),
    dispatchEvent: () => true,
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('motion preference resolution', () => {
  it('follows the system setting when nothing is saved', () => {
    stubEnv({ systemReduce: true });
    expect(getMotionPreference()).toBe('system');
    expect(prefersReducedMotion()).toBe(true);
    stubEnv({ systemReduce: false });
    expect(prefersReducedMotion()).toBe(false);
  });

  it('saved reduce wins over a motion-allowing system', () => {
    stubEnv({ systemReduce: false, saved: 'reduce' });
    expect(getMotionPreference()).toBe('reduce');
    expect(prefersReducedMotion()).toBe(true);
  });

  it('saved allow-motion wins over a reducing system', () => {
    stubEnv({ systemReduce: true, saved: 'motion' });
    expect(getMotionPreference()).toBe('motion');
    expect(prefersReducedMotion()).toBe(false);
  });

  it('persists per device and clearing restores following the system', () => {
    const store = stubEnv({ systemReduce: true });
    setMotionPreference('motion');
    expect(store.get('desi-dhandha-motion')).toBe('motion');
    expect(prefersReducedMotion()).toBe(false);
    setMotionPreference('system');
    expect(store.has('desi-dhandha-motion')).toBe(false);
    expect(prefersReducedMotion()).toBe(true);
  });

  it('ignores unrecognised saved values', () => {
    stubEnv({ systemReduce: false, saved: 'sometimes' });
    expect(getMotionPreference()).toBe('system');
    expect(prefersReducedMotion()).toBe(false);
  });
});
