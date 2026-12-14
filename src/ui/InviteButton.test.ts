import { describe, expect, it } from 'vitest';
import { buildInviteLink, buildWhatsAppUrl } from './InviteButton.tsx';

describe('buildInviteLink', () => {
  it('builds a ?room= link from the origin and code', () => {
    expect(buildInviteLink('VTBW', 'https://example.com')).toBe('https://example.com/?room=VTBW');
  });

  it('does not double the slash when the origin ends with one', () => {
    expect(buildInviteLink('VTBW', 'https://example.com/')).toBe('https://example.com/?room=VTBW');
  });
});

describe('buildWhatsAppUrl', () => {
  it('encodes the code and link into the wa.me text parameter', () => {
    const link = buildInviteLink('VTBW', 'https://example.com');
    const url = buildWhatsAppUrl('VTBW', link);
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const text = decodeURIComponent(url.slice('https://wa.me/?text='.length));
    expect(text).toContain('VTBW');
    expect(text).toContain(link);
  });
});
