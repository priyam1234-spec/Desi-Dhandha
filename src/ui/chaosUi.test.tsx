import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COLOR_GROUPS, formatMoney, getTile, RAILWAY_TILE_IDS, UTILITY_TILE_IDS } from '../data/boardData.ts';
import type { ColorGroup } from '../data/boardData.ts';
import { COASTAL_TILE_IDS } from '../engine/chaos.ts';
import { calcRent, goSalaryFor } from '../engine/index.ts';
import { makeGame, own } from '../engine/testUtils.ts';
import type { ChaosEventId, GameState } from '../engine/types.ts';
import { BuyDeedCard } from './BuyDeedCard.tsx';
import { DeedPreview } from './DeedPreview.tsx';
import { ChaosBanner } from './GameScreen.tsx';
import { TipBody } from './Tile.tsx';
import { describeEvent } from './eventText.ts';

function setActive(s: GameState, eventId: ChaosEventId, groupId: ColorGroup | null = null, roundsRemaining = 2): void {
  s.chaos = { ...s.chaos, active: { eventId, groupId, roundsRemaining } };
}

function pid(s: GameState, index: number): string {
  return s.players[index].id;
}

describe('ChaosBanner', () => {
  it('renders nothing without an active event', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    expect(renderToStaticMarkup(<ChaosBanner state={s} />)).toBe('');
  });

  it('shows emoji, name, description and rounds remaining', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(s, 'monsoon', null, 2);
    const html = renderToStaticMarkup(<ChaosBanner state={s} />);
    expect(html).toContain('Monsoon');
    expect(html).toContain('Coastal city rents are halved.');
    expect(html).toContain('2 rounds left');
  });

  it('names the festival group and uses the singular for one round', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(s, 'festival-rush', 'RED', 1);
    const html = renderToStaticMarkup(<ChaosBanner state={s} />);
    expect(html).toContain(COLOR_GROUPS.RED.label);
    expect(html).toContain('1 round left');
    expect(html).not.toContain('1 rounds left');
  });

  it('has a 44px chaos guide button', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(s, 'monsoon', null, 2);
    const html = renderToStaticMarkup(<ChaosBanner state={s} />);
    expect(html).toContain('aria-label="Chaos events guide"');
    expect(html).toContain('h-11');
    expect(html).toContain('w-11');
  });
});

describe('ChaosGuideList', () => {
  it('renders every event generated from the defs with duration tags', async () => {
    const { CHAOS_EVENT_LIST } = await import('../engine/chaos.ts');
    const { ChaosGuideList } = await import('./ChaosGuide.tsx');
    const html = renderToStaticMarkup(<ChaosGuideList />);
    for (const def of CHAOS_EVENT_LIST) {
      expect(html, def.id).toContain(def.name);
    }
    expect(html).toContain('Instant');
    expect(html).toContain('2 rounds');
    expect(html).toContain('Wrong Platform');
  });
});

describe('deed cards under chaos', () => {
  const cases: Array<{
    eventId: ChaosEventId;
    groupId?: ColorGroup | null;
    setup: (s: GameState) => number;
  }> = [
    { eventId: 'monsoon', setup: (s) => { own(s, COASTAL_TILE_IDS[0], pid(s, 0)); return COASTAL_TILE_IDS[0]; } },
    { eventId: 'ipl-season', setup: (s) => { own(s, RAILWAY_TILE_IDS[0], pid(s, 0)); return RAILWAY_TILE_IDS[0]; } },
    { eventId: 'startup-boom', setup: (s) => { const id = COLOR_GROUPS.GREEN.tileIds[0]; own(s, id, pid(s, 0)); return id; } },
    { eventId: 'festival-rush', groupId: 'RED', setup: (s) => { const id = COLOR_GROUPS.RED.tileIds[0]; own(s, id, pid(s, 0)); return id; } },
    { eventId: 'recession', setup: (s) => { own(s, 1, pid(s, 0)); return 1; } },
    { eventId: 'construction-boom', setup: (s) => { own(s, 6, pid(s, 0), 2); return 6; } },
    { eventId: 'bonus-salary', setup: (s) => { own(s, 1, pid(s, 0)); return 1; } },
  ];

  for (const { eventId, groupId, setup } of cases) {
    it(`shows the engine rent under ${eventId}`, () => {
      const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
      const tileId = setup(s);
      setActive(s, eventId, groupId ?? null);
      const expected = formatMoney(calcRent(s, tileId, 0));
      expect(renderToStaticMarkup(<BuyDeedCard tileId={tileId} state={s} viewerId={pid(s, 0)} />)).toContain(expected);
      expect(renderToStaticMarkup(<DeedPreview tileId={tileId} state={s} />)).toContain(expected);
    });
  }

  it('shows the chaos note on an affected deed', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(s, 'monsoon');
    const html = renderToStaticMarkup(<DeedPreview tileId={COASTAL_TILE_IDS[0]} state={s} />);
    expect(html).toContain('Monsoon: Coastal city rents are halved.');
  });

  it('scales utility dice multipliers in a heatwave and zeroes them in a power cut', () => {
    const heat = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(heat, UTILITY_TILE_IDS[0], pid(heat, 0));
    own(heat, UTILITY_TILE_IDS[1], pid(heat, 0));
    setActive(heat, 'heatwave');
    expect(calcRent(heat, UTILITY_TILE_IDS[0], 8)).toBe(160);
    const heatHtml = renderToStaticMarkup(<BuyDeedCard tileId={UTILITY_TILE_IDS[0]} state={heat} viewerId={pid(heat, 0)} />);
    expect(heatHtml).toContain('8× dice');
    expect(heatHtml).toContain('20× dice');
    expect(heatHtml).toContain('Heatwave');

    const cut = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(cut, UTILITY_TILE_IDS[0], pid(cut, 0));
    setActive(cut, 'power-cut', null, 1);
    expect(calcRent(cut, UTILITY_TILE_IDS[0], 8)).toBe(0);
    expect(renderToStaticMarkup(<DeedPreview tileId={UTILITY_TILE_IDS[0]} state={cut} />)).toContain('0× dice');
  });

  it('shows chaos-adjusted rents for the wave 2 timed events, matching engine rent', () => {
    const tourist = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const lightBlue = COLOR_GROUPS.LIGHT_BLUE.tileIds[0];
    own(tourist, lightBlue, pid(tourist, 0));
    setActive(tourist, 'tourist-boom');
    const touristHtml = renderToStaticMarkup(<BuyDeedCard tileId={lightBlue} state={tourist} viewerId={pid(tourist, 0)} />);
    expect(touristHtml).toContain(formatMoney(calcRent(tourist, lightBlue, 0)));
    expect(touristHtml).toContain('Tourist Boom');

    const dhamaka = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(dhamaka, 1, pid(dhamaka, 0));
    setActive(dhamaka, 'double-dhamaka', null, 1);
    const dhamakaHtml = renderToStaticMarkup(<TipBody tile={getTile(1)} state={dhamaka} />);
    expect(dhamakaHtml).toContain(formatMoney(calcRent(dhamaka, 1, 0)));
    expect(dhamakaHtml).toContain('Double Dhamaka');

    const freeze = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(freeze, 1, pid(freeze, 0));
    setActive(freeze, 'rent-freeze', null, 1);
    expect(calcRent(freeze, 1, 0)).toBe(0);
    const freezeHtml = renderToStaticMarkup(<DeedPreview tileId={1} state={freeze} />);
    expect(freezeHtml).toContain('Rent Freeze');

    const premiere = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const yellow = COLOR_GROUPS.YELLOW.tileIds[0];
    own(premiere, yellow, pid(premiere, 0));
    setActive(premiere, 'bollywood-premiere');
    expect(renderToStaticMarkup(<TipBody tile={getTile(yellow)} state={premiere} />)).toContain(
      formatMoney(calcRent(premiere, yellow, 0)),
    );
  });

  it('shows chaos-adjusted rents in tile hover tips', () => {
    const monsoon = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(monsoon, 39, pid(monsoon, 0));
    setActive(monsoon, 'monsoon');
    const monsoonHtml = renderToStaticMarkup(<TipBody tile={getTile(39)} state={monsoon} />);
    expect(monsoonHtml).toContain(formatMoney(calcRent(monsoon, 39, 0)));
    expect(monsoonHtml).toContain('Monsoon: Coastal city rents are halved.');

    const ipl = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(ipl, RAILWAY_TILE_IDS[0], pid(ipl, 0));
    setActive(ipl, 'ipl-season');
    expect(renderToStaticMarkup(<TipBody tile={getTile(RAILWAY_TILE_IDS[0])} state={ipl} />)).toContain(
      formatMoney(calcRent(ipl, RAILWAY_TILE_IDS[0], 0)),
    );

    const heat = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    own(heat, UTILITY_TILE_IDS[0], pid(heat, 0));
    own(heat, UTILITY_TILE_IDS[1], pid(heat, 0));
    setActive(heat, 'heatwave');
    const heatHtml = renderToStaticMarkup(<TipBody tile={getTile(UTILITY_TILE_IDS[0])} state={heat} />);
    expect(heatHtml).toContain('8× dice');
    expect(heatHtml).toContain('20× dice');
  });
});

describe('chaos feed entries', () => {
  it('announces timed starts with the festival group and ends', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const started = describeEvent(
      { type: 'CHAOS_STARTED', eventId: 'festival-rush', groupId: 'RED', durationRounds: 2 },
      s,
      0,
    );
    expect(started?.text).toContain('Festival Rush');
    expect(started?.text).toContain(COLOR_GROUPS.RED.label);
    expect(started?.text).toContain('2 rounds');
    expect(started?.sound).toBe('card');

    const ended = describeEvent({ type: 'CHAOS_ENDED', eventId: 'monsoon' }, s, 1);
    expect(ended?.text).toContain('Monsoon has ended.');
  });

  it('summarizes instant results and suppresses the underlying CHAOS payments', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const diwali = describeEvent(
      {
        type: 'CHAOS_INSTANT',
        eventId: 'diwali-bonus',
        results: [
          { playerId: pid(s, 0), amount: 100 },
          { playerId: pid(s, 1), amount: 100 },
        ],
      },
      s,
      0,
    );
    expect(diwali?.text).toContain(`+${formatMoney(100)}`);
    expect(diwali?.tone).toBe('good');
    expect(diwali?.sound).toBe('card');

    const raid = describeEvent(
      { type: 'CHAOS_INSTANT', eventId: 'raid', results: [{ playerId: pid(s, 0), amount: 0 }] },
      s,
      1,
    );
    expect(raid?.text).toContain('raided to Thana.');
    expect(raid?.tone).toBe('jail');
    expect(raid?.sound).toBe('jail');

    expect(
      describeEvent({ type: 'PAYMENT', from: 'BANK', to: pid(s, 0), amount: 100, reason: 'CHAOS' }, s, 2),
    ).toBeNull();
  });

  it('reports the doubled GO salary under Bonus Salary moves', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(s, 'bonus-salary');
    const moved = describeEvent(
      { type: 'MOVED', playerId: pid(s, 0), from: 38, to: 1, passedGo: true },
      s,
      0,
    );
    expect(moved?.text).toContain(`+${formatMoney(goSalaryFor(s))}`);
    expect(goSalaryFor(s)).toBeGreaterThan(200);
  });

  it('reports the halved GO salary under Salary Strike moves', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    setActive(s, 'salary-strike');
    expect(goSalaryFor(s)).toBe(100);
    const moved = describeEvent({ type: 'MOVED', playerId: pid(s, 0), from: 38, to: 1, passedGo: true }, s, 0);
    expect(moved?.text).toContain(`+${formatMoney(100)}`);
  });

  it('describes wave 2 instant events: kitty pot, jugaad free unmortgage, platform swap', () => {
    const s = makeGame(3, { houseRules: { chaosLevel: 'off' } });
    const kitty = describeEvent(
      {
        type: 'CHAOS_INSTANT',
        eventId: 'kitty-party',
        results: [
          { playerId: pid(s, 0), amount: -20 },
          { playerId: pid(s, 1), amount: -20 },
          { playerId: pid(s, 2), amount: -20 },
          { playerId: pid(s, 1), amount: 60 },
        ],
      },
      s,
      0,
    );
    expect(kitty?.text).toContain('takes the');
    expect(kitty?.text).toContain(formatMoney(60));

    const jugaad = describeEvent(
      { type: 'CHAOS_INSTANT', eventId: 'jugaad-fix', results: [{ playerId: pid(s, 0), amount: 0, tileId: 1 }] },
      s,
      1,
    );
    expect(jugaad?.text).toContain(getTile(1).name);
    expect(jugaad?.text).toContain('unmortgaged, free');

    s.players[0].position = 20;
    s.players[1].position = 5;
    const swap = describeEvent(
      {
        type: 'CHAOS_INSTANT',
        eventId: 'wrong-platform',
        results: [
          { playerId: pid(s, 0), amount: 0, toPosition: 20 },
          { playerId: pid(s, 1), amount: 0, toPosition: 5 },
        ],
      },
      s,
      2,
    );
    expect(swap?.text).toContain('swapped places');
    expect(swap?.text).toContain(getTile(20).name);
    expect(swap?.text).toContain(getTile(5).name);
  });

  it('describes a chaos jail release', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    const left = describeEvent({ type: 'LEFT_JAIL', playerId: pid(s, 0), how: 'CHAOS' }, s, 0);
    expect(left?.text).toContain('(chaos)');
    expect(left?.tone).toBe('good');
  });
});

