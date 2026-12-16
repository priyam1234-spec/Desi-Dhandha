// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { HowToPlayModal } from './HowToPlayModal.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(node: React.ReactNode): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  container?.remove();
  container = null;
});

describe('HowToPlayModal', () => {
  it('renders no dialog when closed', () => {
    render(<HowToPlayModal open={false} onClose={() => undefined} />);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('explains the full turn, economy, trading, chaos and timer rules', () => {
    render(<HowToPlayModal open onClose={() => undefined} />);
    const text = document.body.textContent ?? '';
    for (const heading of [
      'Aim and setup',
      'Roll, move and GO',
      'Buy, pass or auction',
      'Rent and colour sets',
      'Build and sell',
      'Mortgage and debt',
      'Kismat, Chanda and Thana',
      'Trading',
      'Chaos and mutators',
      'House rules and timers',
    ]) {
      expect(text).toContain(heading);
    }
    expect(text).toContain('Three doubles in a row send you straight to Thana');
    expect(text).toContain('Bidding opens at M10');
    expect(text).toContain('32 houses and 12 hotels');
    expect(text).toContain('mortgage value plus 10% interest');
    expect(text).toContain('After three failed turns you must pay or use a card');
    expect(text).toContain('expires after 60 seconds');
    expect(text).toContain('Chaos level Off, Mild, Medium or Wild');
    expect(text).toContain('After two automatic turns in a row, a bot covers your seat');
  });
});
