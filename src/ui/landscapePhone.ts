import { useEffect, useState } from 'react';

/** Landscape phones: short viewport height and phone-width range (below the
 *  desktop `lg` layout), e.g. 844x390, 667x375 and 932x430 devices. The CSS
 *  media query in `index.css` uses the same bounds; keep them in sync. */
export const LANDSCAPE_PHONE_MAX_HEIGHT_PX = 500;
export const LANDSCAPE_PHONE_MAX_WIDTH_PX = 1023;

export const LANDSCAPE_PHONE_MEDIA =
  `(orientation: landscape) and (max-height: ${LANDSCAPE_PHONE_MAX_HEIGHT_PX}px) ` +
  `and (max-width: ${LANDSCAPE_PHONE_MAX_WIDTH_PX}px)`;

export function isLandscapePhoneViewport(widthPx: number, heightPx: number): boolean {
  return (
    widthPx > heightPx &&
    heightPx > 0 &&
    heightPx <= LANDSCAPE_PHONE_MAX_HEIGHT_PX &&
    widthPx <= LANDSCAPE_PHONE_MAX_WIDTH_PX
  );
}

export function useLandscapePhone(): boolean {
  const [landscape, setLandscape] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : isLandscapePhoneViewport(window.innerWidth, window.innerHeight),
  );
  useEffect(() => {
    const update = () => setLandscape(isLandscapePhoneViewport(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return landscape;
}
