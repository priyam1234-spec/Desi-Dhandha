import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnimatedCash } from './AnimatedCash.tsx';

// Node test env (no jsdom): effects do not run under renderToStaticMarkup, so
// this locks only the initial-render contract — the formatted value is shown
// immediately and no delta badge is present before any change.
describe('AnimatedCash initial render', () => {
  it('shows the formatted value with no delta badge', () => {
    const html = renderToStaticMarkup(<AnimatedCash value={1500} />);
    expect(html).toContain('₹1,500');
    expect(html).not.toContain('+₹');
    expect(html).not.toContain('−₹');
  });
});
