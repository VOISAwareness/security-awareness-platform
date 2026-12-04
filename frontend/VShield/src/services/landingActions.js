/**
 * The On-Click of a landing page (Landing Page Catalogue): what an element
 * does when the phished person clicks it. There is one option:
 *
 *   my-training   opens their My Training page in the app
 *
 * The landing page is served by the tracking Lambda, on its own domain, so
 * the link is a placeholder the Lambda fills in with the app's address
 * (backend/tracking link_training, which also reads the older /my-training
 * and #training links):
 *
 *   {{trainingLink}}
 *
 * Pages saved by the earlier catalogue editor marked their training buttons
 * data-action="training" with a /my-training (or the app's absolute
 * .../my-training) link; adoptLegacyTrainingLinks reads those as this
 * On-Click when such a page is opened on the canvas.
 *
 * A template or element never arrives with an On-Click: the author sets it.
 * Pure, except adoptLegacyTrainingLinks (DOM); unit-tested in
 * landingActions.test.mjs.
 */

export const TRAINING_LINK = '{{trainingLink}}';

export const LANDING_ACTIONS = [
  {
    id: 'my-training',
    label: 'Redirect to My Training Page',
    desc: 'Opens the person’s My Training page in VOIS Shield, where the training this campaign assigns waits for them.',
    points: false,
    training: false,
  },
];

const BY_ID = Object.fromEntries(LANDING_ACTIONS.map((a) => [a.id, a]));

/** The action with this id, or undefined. */
export function landingAction(id) {
  return BY_ID[id];
}

/** Whether this data-action value is a landing page On-Click. */
export function isLandingAction(id) {
  return Boolean(BY_ID[id]);
}

/** The link an action writes. */
export function landingLink() {
  return TRAINING_LINK;
}

const TRAINING_RE = /^\{\{\s*trainingLink\s*\}\}$/i;

/** What an href asks for: { action }, or null when it isn't a My Training On-Click. */
export function parseLandingLink(href) {
  return TRAINING_RE.test(String(href || '').trim()) ? { action: 'my-training' } : null;
}

const HREFS = /\bhref\s*=\s*("([^"]*)"|'([^']*)')/gi;

/** How many My Training On-Click links the page has. */
export function trainingLinksIn(html) {
  let count = 0;
  for (const match of String(html || '').matchAll(HREFS)) {
    if (parseLandingLink(match[2] ?? match[3])) count += 1;
  }
  return count;
}

/** The page as a preview shows it: the My Training links go to the app's My Training. */
export function previewLandingHtml(html, appUrl = '') {
  const target = `${String(appUrl || '').replace(/\/+$/, '')}/my-training`;
  return String(html || '').replace(/\{\{\s*trainingLink\s*\}\}/gi, target);
}

// A link the earlier editor wrote for its training buttons.
const LEGACY_TRAINING_HREF = (href) => {
  const h = String(href || '').trim();
  if (!h || h === '#' || h === '#training') return true;
  try {
    return new URL(h, 'https://x.invalid').pathname.replace(/\/+$/, '') === '/my-training';
  } catch {
    return false;
  }
};

/**
 * A page from the earlier catalogue editor, its training buttons
 * (data-action="training") made this editor's On-Click: {{trainingLink}},
 * data-action="my-training". Anything else is left as it is. DOM.
 */
export function adoptLegacyTrainingLinks(html) {
  const source = String(html || '');
  if (!/data-action\s*=\s*["']training["']/i.test(source) || typeof document === 'undefined') return source;
  const box = document.createElement('div');
  box.innerHTML = source;
  box.querySelectorAll('[data-action="training"]').forEach((el) => {
    const anchors = el.tagName === 'A' ? [el] : [...el.querySelectorAll('a')];
    const own = el.getAttribute('data-url');
    if (!anchors.length && !LEGACY_TRAINING_HREF(own)) return;
    if (anchors.some((a) => !LEGACY_TRAINING_HREF(a.getAttribute('href')))) return;
    el.setAttribute('data-action', 'my-training');
    el.setAttribute('data-url', TRAINING_LINK);
    anchors.forEach((a) => {
      a.setAttribute('href', TRAINING_LINK);
      a.setAttribute('data-action', 'my-training');
      a.removeAttribute('onclick');
      a.removeAttribute('target');
    });
  });
  return box.innerHTML;
}
