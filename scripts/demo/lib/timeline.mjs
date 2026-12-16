function round3(value) {
  return Math.round(value * 1000) / 1000;
}

/**
 * Turns a validated storyboard into a timeline:
 * - every scene except the last has a clip of durationSec + transitionSec
 *   (the extra tail is consumed by the outgoing crossfade);
 * - the last scene (end card) clip lasts exactly its durationSec;
 * - xfade offsets are the cumulative scene start times;
 * - captions fade in/out inside the scene and clear before its outgoing fade;
 * - total video duration equals the sum of scene durations.
 */
export function buildTimeline(storyboard) {
  const { scenes, transitionSec, captionFadeSec, fps } = storyboard;
  let cursor = 0;
  const items = [];
  const captions = [];

  for (let index = 0; index < scenes.length; index++) {
    const scene = scenes[index];
    const isLast = index === scenes.length - 1;
    const startSec = round3(cursor);
    const endSec = round3(startSec + scene.durationSec);
    const clipSec = round3(isLast ? scene.durationSec : scene.durationSec + transitionSec);
    cursor = endSec;
    const item = {
      id: scene.id,
      index,
      startSec,
      endSec,
      durationSec: scene.durationSec,
      clipSec,
      isLast,
      isEnd: isLast,
      caption: scene.caption,
    };
    items.push(item);

    if (scene.caption) {
      const capStart = startSec;
      const capEnd = isLast ? endSec - 0.1 : round3(endSec - transitionSec);
      const span = capEnd - capStart;
      const fadeIn = round3(Math.min(captionFadeSec, span / 4));
      const fadeOut = round3(Math.min(captionFadeSec, span / 4));
      captions.push({
        sceneId: scene.id,
        index,
        text: scene.caption,
        startSec: capStart,
        endSec: capEnd,
        fadeInSec: fadeIn,
        fadeOutSec: fadeOut,
        fadeOutStartSec: round3(capEnd - fadeOut),
      });
    }
  }

  const totalSec = round3(cursor);
  const offsets = items.slice(1).map((item) => item.startSec);

  return {
    fps,
    transitionSec,
    totalSec,
    items,
    captions,
    offsets,
    clips: items.map((item) => ({
      sceneId: item.id,
      durationSec: item.clipSec,
      isEnd: item.isEnd,
    })),
  };
}

/** Human-readable schedule used by logs and tests. */
export function describeTimeline(timeline) {
  return timeline.items
    .map((item) => {
      const range = `${item.startSec.toFixed(2)}s-${item.endSec.toFixed(2)}s`;
      return `${item.id.padEnd(8)} ${range} (clip ${item.clipSec.toFixed(2)}s)${item.caption ? ` - ${item.caption}` : ''}`;
    })
    .join('\n');
}
