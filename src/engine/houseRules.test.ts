import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES, migrateHouseRules, validateHouseRulesPatch } from './types.ts';
import { makeGame } from './testUtils.ts';

describe('house rule defaults', () => {
  it('has the approved defaults', () => {
    expect(DEFAULT_HOUSE_RULES.requireFullSetForBuilding).toBe(true);
    expect(DEFAULT_HOUSE_RULES.maxBuildsPerTurn).toBe(1);
    expect(DEFAULT_HOUSE_RULES.evenBuilding).toBe(true);
    expect(DEFAULT_HOUSE_RULES.sellRefundPct).toBe(50);
  });

  it('applies the new defaults in a fresh game', () => {
    const s = makeGame(2);
    expect(s.houseRules.requireFullSetForBuilding).toBe(true);
    expect(s.houseRules.maxBuildsPerTurn).toBe(1);
    expect(s.houseRules.evenBuilding).toBe(true);
    expect(s.houseRules.sellRefundPct).toBe(50);
  });
});

describe('migrateHouseRules (legacy oneBuildPerTurn)', () => {
  it('migrates oneBuildPerTurn true -> maxBuildsPerTurn 1', () => {
    expect(migrateHouseRules({ oneBuildPerTurn: true }).maxBuildsPerTurn).toBe(1);
  });

  it('migrates oneBuildPerTurn false -> maxBuildsPerTurn null (unlimited)', () => {
    expect(migrateHouseRules({ oneBuildPerTurn: false }).maxBuildsPerTurn).toBe(null);
  });

  it('explicit maxBuildsPerTurn wins over the legacy flag', () => {
    expect(migrateHouseRules({ oneBuildPerTurn: true, maxBuildsPerTurn: 3 }).maxBuildsPerTurn).toBe(3);
  });

  it('falls back to defaults for non-objects and ignores invalid/unknown entries', () => {
    expect(migrateHouseRules(null)).toEqual(DEFAULT_HOUSE_RULES);
    expect(migrateHouseRules('nonsense')).toEqual(DEFAULT_HOUSE_RULES);
    const migrated = migrateHouseRules({ maxBuildsPerTurn: 0, nope: 1, sellRefundPct: 80 });
    expect(migrated.maxBuildsPerTurn).toBe(1);
    expect(migrated.sellRefundPct).toBe(80);
    expect('nope' in migrated).toBe(false);
  });
});

describe('validateHouseRulesPatch (server lobby:rules gate)', () => {
  it('accepts valid patches, including unlimited and legacy conversion', () => {
    expect(validateHouseRulesPatch({ maxBuildsPerTurn: 2 })).toEqual({ ok: true, value: { maxBuildsPerTurn: 2 } });
    expect(validateHouseRulesPatch({ maxBuildsPerTurn: null })).toEqual({ ok: true, value: { maxBuildsPerTurn: null } });
    expect(validateHouseRulesPatch({ oneBuildPerTurn: false })).toEqual({ ok: true, value: { maxBuildsPerTurn: null } });
    expect(validateHouseRulesPatch({ oneBuildPerTurn: true })).toEqual({ ok: true, value: { maxBuildsPerTurn: 1 } });
    expect(validateHouseRulesPatch({ sellRefundPct: 80, evenBuilding: false })).toEqual({
      ok: true,
      value: { sellRefundPct: 80, evenBuilding: false },
    });
  });

  it('rejects unknown keys', () => {
    const res = validateHouseRulesPatch({ evilKey: 1 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Unknown house rule "evilKey"/);
  });

  it('rejects invalid types and ranges', () => {
    for (const bad of [
      { maxBuildsPerTurn: 0 },
      { maxBuildsPerTurn: -1 },
      { maxBuildsPerTurn: 1.5 },
      { maxBuildsPerTurn: '2' },
      { sellRefundPct: 101 },
      { sellRefundPct: -5 },
      { requireFullSetForBuilding: 'yes' },
      { startingCash: 0 },
      { oneBuildPerTurn: 'yes' },
    ]) {
      expect(validateHouseRulesPatch(bad).ok).toBe(false);
    }
  });

  it('accepts only the allowed turnTimerSec values', () => {
    for (const sec of [0, 30, 60, 90, 120]) {
      expect(validateHouseRulesPatch({ turnTimerSec: sec })).toEqual({ ok: true, value: { turnTimerSec: sec } });
    }
    for (const sec of [1, 45, -30, 30.5, '60']) {
      expect(validateHouseRulesPatch({ turnTimerSec: sec }).ok).toBe(false);
    }
    // Tolerant migration drops a legacy disallowed value back to the default (off).
    expect(migrateHouseRules({ turnTimerSec: 45 }).turnTimerSec).toBe(0);
    expect(migrateHouseRules({ turnTimerSec: 60 }).turnTimerSec).toBe(60);
  });

  it('rejects non-object patches', () => {
    expect(validateHouseRulesPatch(null).ok).toBe(false);
    expect(validateHouseRulesPatch([1, 2]).ok).toBe(false);
    expect(validateHouseRulesPatch('x').ok).toBe(false);
  });
});
