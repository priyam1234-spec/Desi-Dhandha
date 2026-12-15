// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { RuleSwitch, Switch } from './Switch.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Harness({
  initial = false,
  disabled = false,
  hint,
  onToggle,
}: {
  initial?: boolean;
  disabled?: boolean;
  hint?: string;
  onToggle?: (checked: boolean) => void;
}) {
  const [checked, setChecked] = useState(initial);
  return (
    <RuleSwitch
      label="Test rule"
      description="A description"
      checked={checked}
      onChange={(next) => {
        setChecked(next);
        onToggle?.(next);
      }}
      disabled={disabled}
      hint={hint}
    />
  );
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(node: React.ReactNode): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

function switchButton(): HTMLButtonElement {
  const el = container!.querySelector<HTMLButtonElement>('[role="switch"]');
  if (!el) throw new Error('switch not rendered');
  return el;
}

function knobOf(button: HTMLButtonElement): HTMLSpanElement {
  const knob = [...button.querySelectorAll('span')].find(
    (s) => s.className.includes('h-4') && s.className.includes('w-4'),
  );
  if (!knob) throw new Error('knob not rendered');
  return knob;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  container?.remove();
  container = null;
});

describe('RuleSwitch', () => {
  it('off: knob left with an Off label and aria-checked=false', () => {
    render(<Harness />);
    const button = switchButton();
    expect(button.getAttribute('aria-checked')).toBe('false');
    expect(button.textContent).toContain('Off');
    expect(button.textContent).not.toContain('On');
    const knob = knobOf(button);
    expect(knob.className).not.toContain('translate-x-5');
    expect(knob.className).toContain('bg-ink');
    expect(knob.className).not.toContain('bg-ink/50');
  });

  it('click turns on: knob right, aria-checked=true and an On label', () => {
    const seen: boolean[] = [];
    render(<Harness onToggle={(c) => seen.push(c)} />);
    const button = switchButton();
    act(() => {
      button.click();
    });
    expect(seen).toEqual([true]);
    expect(button.getAttribute('aria-checked')).toBe('true');
    expect(button.textContent).toContain('On');
    expect(knobOf(button).className).toContain('translate-x-5');
    expect(knobOf(button).className).toContain('bg-gold');
    // and back off again
    act(() => {
      button.click();
    });
    expect(seen).toEqual([true, false]);
    expect(button.getAttribute('aria-checked')).toBe('false');
    expect(button.textContent).toContain('Off');
  });

  it('Space and Enter toggle from the keyboard', () => {
    const seen: boolean[] = [];
    render(<Harness onToggle={(c) => seen.push(c)} />);
    const button = switchButton();
    act(() => {
      button.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    });
    expect(seen).toEqual([true]);
    act(() => {
      button.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(seen).toEqual([true, false]);
    expect(button.getAttribute('aria-checked')).toBe('false');
  });

  it('disabled blocks clicks and keyboard, and shows the hint', () => {
    const seen: boolean[] = [];
    render(<Harness disabled hint="Host controls this" onToggle={(c) => seen.push(c)} />);
    const button = switchButton();
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain('Host controls this');
    act(() => {
      button.click();
      button.dispatchEvent(new window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
      button.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(seen).toEqual([]);
    expect(button.getAttribute('aria-checked')).toBe('false');
  });

  it('labels the switch with its visible label text', () => {
    render(<Harness />);
    const button = switchButton();
    const labelId = button.getAttribute('aria-labelledby');
    expect(labelId).toBeTruthy();
    expect(document.getElementById(labelId!)?.textContent).toContain('Test rule');
  });
});

describe('Switch (bare pill)', () => {
  it('toggles with an accessible name and On/Off text', () => {
    function PillHarness() {
      const [checked, setChecked] = useState(false);
      return <Switch checked={checked} onChange={setChecked} label="Sound effects" />;
    }
    render(<PillHarness />);
    const button = switchButton();
    expect(button.getAttribute('aria-label')).toBe('Sound effects');
    expect(button.textContent).toContain('Off');
    act(() => {
      button.click();
    });
    expect(button.getAttribute('aria-checked')).toBe('true');
    expect(button.textContent).toContain('On');
    expect(knobOf(button).className).toContain('translate-x-5');
  });
});
