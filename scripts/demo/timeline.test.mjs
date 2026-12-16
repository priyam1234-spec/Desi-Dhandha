import { describe, expect, it } from 'vitest';
import { loadStoryboard, validateStoryboard } from './lib/storyboard.mjs';
import { buildTimeline, describeTimeline } from './lib/timeline.mjs';

function tinyStoryboard() {
  return validateStoryboard({
    title: 'T',
    tagline: 'Tag',
    author: 'A',
    siteUrl: 'https://example.com',
    fps: 30,
    transitionSec: 0.3,
    captionFadeSec: 0.25,
    formats: {
      wide: { id: 'wide', label: '16x9', width: 1920, height: 1080, viewportWidth: 1920, viewportHeight: 1080, deviceScaleFactor: 1, fileName: 'w.mp4' },
      tall: { id: 'tall', label: '9x16', width: 1080, height: 1920, viewportWidth: 540, viewportHeight: 960, deviceScaleFactor: 2, fileName: 't.mp4' },
    },
    scenes: [
      { id: 'one', durationSec: 2, caption: 'One' },
      { id: 'two', durationSec: 3, caption: 'Two' },
      { id: 'end', durationSec: 2 },
    ],
  });
}

describe('timeline', () => {
  it('computes 25s total, offsets and clip lengths for the checked-in storyboard', () => {
    const tl = buildTimeline(loadStoryboard());
    expect(tl.totalSec).toBe(25);
    expect(tl.offsets).toEqual([3, 7, 11, 15, 19, 22]);
    expect(tl.items.map((i) => i.startSec)).toEqual([0, 3, 7, 11, 15, 19, 22]);
    expect(tl.items.map((i) => i.endSec)).toEqual([3, 7, 11, 15, 19, 22, 25]);
    expect(tl.clips.map((c) => c.durationSec)).toEqual([3.3, 4.3, 4.3, 4.3, 4.3, 3.3, 3]);
    expect(tl.clips.at(-1).isEnd).toBe(true);
    expect(tl.captions).toHaveLength(6);
    expect(tl.captions.map((c) => c.sceneId)).toEqual(['home', 'sweep', 'roll', 'build', 'auction', 'friends']);
  });

  it('derives caption windows that clear before the outgoing transition', () => {
    const tl = buildTimeline(loadStoryboard());
    const first = tl.captions[0];
    expect(first.startSec).toBe(0);
    expect(first.endSec).toBe(2.7);
    expect(first.fadeInSec).toBe(0.25);
    expect(first.fadeOutSec).toBe(0.25);
    expect(first.fadeOutStartSec).toBe(2.45);

    const friends = tl.captions.find((c) => c.sceneId === 'friends');
    expect(friends.startSec).toBe(19);
    expect(friends.endSec).toBe(21.7);
    // next caption never overlaps the previous window
    for (let i = 1; i < tl.captions.length; i++) {
      expect(tl.captions[i].startSec).toBeGreaterThanOrEqual(tl.captions[i - 1].endSec);
    }
  });

  it('scales fade lengths down on short scenes', () => {
    const tl = buildTimeline(tinyStoryboard());
    expect(tl.totalSec).toBe(7);
    expect(tl.offsets).toEqual([2, 5]);
    expect(tl.clips.map((c) => c.durationSec)).toEqual([2.3, 3.3, 2]);
    const cap = tl.captions[0];
    expect(cap.startSec).toBe(0);
    expect(cap.endSec).toBe(1.7);
    expect(cap.fadeInSec).toBe(0.25);
    expect(describeTimeline(tl)).toContain('one      0.00s-2.00s');
  });
});
