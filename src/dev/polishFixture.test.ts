import { describe, expect, it } from 'vitest';
import { createPolishFixture } from './polishFixture.ts';

describe('polish fixture', () => {
  it('puts both tokens on one tile with a mortgaged property and buildings', () => {
    const { config, state } = createPolishFixture();
    expect(config.seats).toHaveLength(2);
    expect(state.players[0].position).toBe(state.players[1].position);
    expect(state.props[5]).toMatchObject({ mortgaged: true, buildings: 0 });
    expect(state.props[39]?.buildings).toBe(5);
    expect(state.props[11]?.buildings).toBeGreaterThan(0);
    expect(state.props[31]?.buildings).toBe(3);
    expect(state.props[34]?.buildings).toBe(2);
    expect(state.props[24]).toMatchObject({ ownerId: 'you', mortgaged: false, buildings: 4 });
    expect(state.players.every((p) => !p.isBot)).toBe(true);
  });

  it('adds a buy prompt and an auction variant behind the panel param', () => {
    const search = (globalThis as { window?: { location: { search: string } } }).window?.location.search;
    const withPanel = (value: string) => {
      (globalThis as { window?: unknown }).window = { location: { search: value } };
      try {
        return createPolishFixture();
      } finally {
        if (search === undefined) {
          delete (globalThis as { window?: unknown }).window;
        } else {
          (globalThis as { window?: unknown }).window = { location: { search } };
        }
      }
    };

    const buy = withPanel('?panel=buy');
    expect(buy.state.phase).toEqual({ kind: 'AWAIT_BUY', tileId: 39 });
    expect(buy.state.props[39]).toMatchObject({ ownerId: null, buildings: 0 });
    expect(buy.state.players[buy.state.currentIdx]?.position).toBe(39);

    const auction = withPanel('?panel=auction');
    expect(auction.state.phase).toEqual({ kind: 'AUCTION' });
    expect(auction.state.auction?.tileId).toBe(39);
    expect(auction.state.props[39]).toMatchObject({ ownerId: null, buildings: 0 });

    const thana = withPanel('?panel=thana');
    expect(thana.state.phase).toEqual({ kind: 'AWAIT_ROLL' });
    expect(thana.state.players[0]).toMatchObject({ position: 10, inJail: true, jailTurns: 0 });
    expect(thana.state.players[1]).toMatchObject({ position: 6, inJail: false });
    expect(thana.state.currentIdx).toBe(0);

    const tokens = withPanel('?panel=tokens');
    const owners = new Set(Object.values(tokens.state.props).map((p) => p.ownerId).filter(Boolean));
    expect(owners.size).toBeGreaterThanOrEqual(3);
    expect(tokens.state.props[24]).toMatchObject({ ownerId: 'Extra2', mortgaged: true });
  });
});
