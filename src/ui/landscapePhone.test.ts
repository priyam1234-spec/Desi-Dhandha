import { describe, expect, it } from 'vitest';
import {
  LANDSCAPE_PHONE_MAX_HEIGHT_PX,
  LANDSCAPE_PHONE_MAX_WIDTH_PX,
  LANDSCAPE_PHONE_MEDIA,
  isLandscapePhoneViewport,
} from './landscapePhone.ts';

describe('isLandscapePhoneViewport', () => {
  it.each([
    [844, 390],
    [667, 375],
    [932, 430],
    [1023, 500],
  ])('matches landscape phone viewport %ix%i', (w, h) => {
    expect(isLandscapePhoneViewport(w, h)).toBe(true);
  });

  it.each([
    [390, 844],
    [500, 500],
    [1023, 501],
    [1024, 400],
    [1400, 400],
    [0, 0],
    [-844, 390],
  ])('rejects non-landscape-phone viewport %ix%i', (w, h) => {
    expect(isLandscapePhoneViewport(w, h)).toBe(false);
  });

  it('media query mirrors the predicate bounds', () => {
    expect(LANDSCAPE_PHONE_MEDIA).toContain('orientation: landscape');
    expect(LANDSCAPE_PHONE_MEDIA).toContain(`max-height: ${LANDSCAPE_PHONE_MAX_HEIGHT_PX}px`);
    expect(LANDSCAPE_PHONE_MEDIA).toContain(`max-width: ${LANDSCAPE_PHONE_MAX_WIDTH_PX}px`);
  });
});
