import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { getTile } from '../data/boardData.ts';
import { makeGame, own, P } from '../engine/testUtils.ts';
import { MutatorChips } from './MutatorChips.tsx';
import { MutatorPicker } from './MutatorPicker.tsx';

describe('MutatorChips', () => {
  it('renders nothing without active mutators', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off' } });
    expect(renderToStaticMarkup(<MutatorChips state={s} />)).toBe('');
  });

  it('shows mutator chips, the jackpot pot and the hot tile', () => {
    const s = makeGame(2, {
      houseRules: { chaosLevel: 'off', mutators: ['free-parking-jackpot', 'rent-rush', 'hot-property'] },
    });
    s.freeParkingPot = 250;
    own(s, 6, P(0));
    s.hotPropertyTileId = 6;
    const html = renderToStaticMarkup(<MutatorChips state={s} />);
    expect(html).toContain('Free Parking Jackpot');
    expect(html).toContain('Rent Rush');
    expect(html).toContain('Hot Property');
    expect(html).toContain('Pot ₹250');
    expect(html).toContain(`Hot: ${getTile(6).name}`);
  });

  it('omits the hot chip when the hot tile is mortgaged', () => {
    const s = makeGame(2, { houseRules: { chaosLevel: 'off', mutators: ['hot-property'] } });
    own(s, 6, P(0), 0, true);
    s.hotPropertyTileId = 6;
    const html = renderToStaticMarkup(<MutatorChips state={s} />);
    expect(html).toContain('Hot Property');
    expect(html).not.toContain(`Hot: ${getTile(6).name}`);
  });
});

describe('MutatorPicker', () => {
  it('renders the optional section with a checkbox and description per mutator', () => {
    const html = renderToStaticMarkup(<MutatorPicker value={['rent-rush']} onChange={() => undefined} />);
    expect(html).toContain('Mutators (optional)');
    for (const name of [
      'Free Parking Jackpot',
      'Random Starting Deals',
      'Rent Rush',
      'Hot Property',
      'Underdog Boost',
    ]) {
      expect(html).toContain(name);
    }
    expect(html).toContain('Land on Free Parking to collect it all');
    expect(html).toContain('checked');
  });
});
