import { DESI_TOKENS } from '../data/boardData.ts';
import { createRng } from '../engine/rng.ts';
import { createGame } from '../engine/setup.ts';
import type { GameState } from '../engine/types.ts';
import type { LocalConfig } from '../ui/types.ts';
import { tokens } from '../theme/tokens.ts';

/**
 * Hand-built state for deterministic visual checks of the board views.
 * Dev-only: loaded by App.tsx via dynamic import behind `import.meta.env.DEV`
 * when the URL has `?fixture=polish`, so it stays out of the production bundle.
 *
 * Shows, in one frame: two tokens sharing a tile (Panaji (Goa), bottom row),
 * a mortgaged property (Chennai Central Railway Station), a hotel
 * (Mumbai), houses (Ludhiana, Electric Company), houses on the green
 * group (Kolkata, Bengaluru) and houses on the top row (Jaipur). Both
 * seats are human so the state never advances on its own.
 */
export function createPolishFixture(): { config: LocalConfig; state: GameState } {
  const config: LocalConfig = {
    seats: [
      { id: 'you', name: 'You', tokenId: DESI_TOKENS[0].id, color: tokens.playerColors[0], isBot: false, level: 'BALANCED' },
      { id: 'guest', name: 'Guest', tokenId: DESI_TOKENS[1].id, color: tokens.playerColors[1], isBot: false, level: 'BALANCED' },
    ],
  };
  const { state } = createGame(
    {
      players: config.seats.map((s) => ({ id: s.id, name: s.name, tokenId: s.tokenId, color: s.color, isBot: s.isBot })),
      keepOrder: true,
    },
    createRng(42),
  );

  const fixture = structuredClone(state);
  const [you, guest] = fixture.players;
  you.position = 6;
  guest.position = 6;
  you.cash = 840;
  guest.cash = 430;

  fixture.props[5] = { ownerId: guest.id, mortgaged: true, buildings: 0 };
  fixture.props[39] = { ownerId: you.id, mortgaged: false, buildings: 5 };
  fixture.props[11] = { ownerId: you.id, mortgaged: false, buildings: 2 };
  fixture.props[12] = { ownerId: you.id, mortgaged: false, buildings: 3 };
  fixture.props[31] = { ownerId: you.id, mortgaged: false, buildings: 3 };
  fixture.props[34] = { ownerId: you.id, mortgaged: false, buildings: 2 };
  fixture.props[24] = { ownerId: you.id, mortgaged: false, buildings: 4 };
  fixture.houseSupply = Math.max(0, fixture.houseSupply - 14);
  fixture.hotelSupply = Math.max(0, fixture.hotelSupply - 1);

  // Decision-panel variants for visual checks:
  // ?fixture=polish&panel=auction|debt|trade|buy|thana
  // Token-placement variant: ?fixture=polish&panel=tokens
  const panel =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('panel') : null;
  if (panel === 'auction') {
    fixture.props[39] = { ownerId: null, mortgaged: false, buildings: 0 };
    fixture.phase = { kind: 'AUCTION' };
    fixture.auction = { tileId: 39, highBid: 50, highBidderId: guest.id, passed: [] };
    fixture.auctionQueue = [];
  } else if (panel === 'buy') {
    // Buy prompt on an unowned property (Mumbai, tile 39): "you" just landed
    // there and must decide Buy/Pass.
    fixture.props[39] = { ownerId: null, mortgaged: false, buildings: 0 };
    you.position = 39;
    fixture.currentIdx = 0;
    fixture.phase = { kind: 'AWAIT_BUY', tileId: 39 };
  } else if (panel === 'thana') {
    // Promo beat: "You" is in Thana at the start of their turn, so the 3D
    // token sits on the corner and Roll dice / Pay bail are both available.
    you.position = 10;
    you.inJail = true;
    you.jailTurns = 0;
    guest.position = 6;
    fixture.currentIdx = 0;
    fixture.phase = { kind: 'AWAIT_ROLL' };
  } else if (panel === 'debt') {
    fixture.phase = { kind: 'DEBT' };
    fixture.debtQueue = [{ debtorId: you.id, payments: [{ to: 'BANK', amount: 200 }], reason: 'RENT' }];
    you.cash = 120;
  } else if (panel === 'trade') {
    fixture.phase = { kind: 'AWAIT_END' };
    fixture.tradeOffer = {
      id: 1,
      fromId: guest.id,
      toId: you.id,
      giveTileIds: [5],
      getTileIds: [11],
      giveCash: 50,
      getCash: 0,
      giveJailCardIds: [],
      getJailCardIds: [],
      clearMortgages: false,
    };
  } else if (panel === 'tokens') {
    // 3D token-placement checks: three tokens share Panaji (Goa) (tile 6,
    // bottom row); one token each on Ludhiana (11, left), a top-row tile
    // (24) and Bengaluru (34, right) so no side's name hides under a token.
    const extra = (id: string, tokenIdx: number, position: number) => ({
      id,
      name: id,
      tokenId: DESI_TOKENS[tokenIdx].id,
      color: tokens.playerColors[tokenIdx],
      isBot: false,
      cash: 600,
      position,
      inJail: false,
      jailTurns: 0,
      jailCards: [] as string[],
      bankrupt: false,
      interestDebt: 0,
    });
    fixture.players.push(
      extra('Extra1', 2, 6),
      extra('Extra2', 3, 11),
      extra('Extra3', 4, 24),
      extra('Extra4', 5, 34),
    );
    // Owner-colour checks: Extra1/Extra2 give the board 4 owners (plus the
    // base fixture's mortgaged Guest railway and Extra2's mortgaged tile).
    fixture.props[21] = { ownerId: 'Extra1', mortgaged: false, buildings: 0 };
    fixture.props[22] = { ownerId: 'Extra1', mortgaged: false, buildings: 0 };
    fixture.props[24] = { ownerId: 'Extra2', mortgaged: true, buildings: 0 };
  }

  return { config, state: fixture };
}
