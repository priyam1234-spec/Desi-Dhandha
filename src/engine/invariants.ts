import { HOTEL_SUPPLY, HOUSE_SUPPLY } from '../data/boardData.ts';
import { startingCashFor } from './gameModes.ts';
import { OWNABLE_TILE_IDS } from './rent.ts';
import type { GameState } from './types.ts';

/** Returns a list of broken invariants; empty means the state is consistent. Used by tests and the simulator. */
export function checkInvariants(s: GameState): string[] {
  const errs: string[] = [];

  // Money is conserved: only the Bank creates or destroys cash, and bankFlow tracks it.
  const totalCash = s.players.reduce((n, p) => n + p.cash, 0);
  const expected = s.players.length * startingCashFor(s.houseRules.gameMode) + s.bankFlow;
  if (totalCash !== expected) errs.push(`Money not conserved: players hold ${totalCash}, expected ${expected}`);
  for (const p of s.players) {
    if (p.cash < 0) errs.push(`${p.name} has negative cash (${p.cash})`);
    if (p.bankrupt && p.cash !== 0) errs.push(`${p.name} is bankrupt but holds cash`);
    if (p.position < 0 || p.position > 39) errs.push(`${p.name} has invalid position ${p.position}`);
  }

  // Building supply matches the board.
  let houses = 0;
  let hotels = 0;
  for (const id of OWNABLE_TILE_IDS) {
    const ps = s.props[id];
    if (ps.buildings === 5) hotels += 1;
    else houses += ps.buildings;
    if (ps.buildings > 0 && ps.mortgaged) errs.push(`Tile ${id} is mortgaged with buildings`);
    if (ps.buildings > 0 && !ps.ownerId) errs.push(`Tile ${id} has buildings but no owner`);
    if (ps.ownerId && s.players.find((p) => p.id === ps.ownerId)?.bankrupt) errs.push(`Tile ${id} owned by a bankrupt player`);
    if (!ps.ownerId && ps.mortgaged) errs.push(`Tile ${id} is unowned but mortgaged`);
  }
  if (s.houseSupply !== HOUSE_SUPPLY - houses) errs.push(`House supply ${s.houseSupply} but ${houses} on board`);
  if (s.hotelSupply !== HOTEL_SUPPLY - hotels) errs.push(`Hotel supply ${s.hotelSupply} but ${hotels} on board`);

  // Every card is in exactly one place: draw pile, discard pile, or a player's hand.
  const seen = new Map<string, number>();
  const see = (id: string) => seen.set(id, (seen.get(id) ?? 0) + 1);
  for (const d of Object.values(s.decks)) [...d.draw, ...d.discard].forEach(see);
  s.players.forEach((p) => p.jailCards.forEach(see));
  for (const id of Object.keys(s.cards)) {
    if (seen.get(id) !== 1) errs.push(`Card ${id} is in ${seen.get(id) ?? 0} places`);
  }

  if (s.phase.kind === 'DEBT' && s.debtQueue.length === 0) errs.push('DEBT phase with an empty debt queue');
  if (s.phase.kind === 'AUCTION' && !s.auction) errs.push('AUCTION phase without an auction');
  if (s.phase.kind === 'AWAIT_BUY' && s.props[s.phase.tileId].ownerId) errs.push('AWAIT_BUY on an owned tile');
  return errs;
}
