/**
 * useCardPage — what a landing page card draws, on V3 as today.
 *
 * Today's API sends each page's HTML with the list, and a card draws the page
 * itself. A V3 list carries no HTML (D1): a card shows the page's preview
 * picture (made when the page is saved, #448). A page with no picture yet
 * (every copied page, until it is next saved) is read in full when its card
 * comes into view, and the card draws it as today, so the catalogue looks
 * the same. -> the row to draw from (`ref` is the card's picture box).
 */
import { useEffect, useState } from 'react';
import { cachedFullLandingPage, needsFull } from './fullRecord.js';

export function useCardPage(item, ref) {
  const lacking = needsFull('landingPage', item) && !item?.previewImageUrl;
  const id = item?.LandingPageID ?? item?.landingPageId;
  const version = item?.version;
  const [opened, setOpened] = useState(null);
  useEffect(() => {
    if (!lacking) return undefined;
    let active = true;
    let watcher = null;
    const load = () =>
      cachedFullLandingPage(item)
        .then((page) => active && setOpened(page))
        .catch(() => {}); // the card stays plain; Preview and Edit say why
    const box = ref?.current;
    if (box && typeof IntersectionObserver !== 'undefined') {
      watcher = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          watcher.disconnect();
          load();
        }
      });
      watcher.observe(box);
    } else {
      load();
    }
    return () => {
      active = false;
      watcher?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lacking, id, version]);
  return lacking && opened ? opened : item;
}
