/**
 * The On-Click of an announcement email: what an element does when the
 * person clicks it. Every option registers the acknowledgement first, then:
 *
 *   ack           nothing more (a thank-you page)
 *   ack-package   assigns a package training path and opens its player
 *   ack-path      assigns a training path and opens My Training
 *   ack-myspace   opens My Space in the app
 *
 * Email clients only follow links, so each is a link. The sender
 * (backend/announcement-sender) makes {{ackLink}} each person's own
 * GET /ack/{token} address and the tracking Lambda reads `then` and `path`:
 *
 *   {{ackLink}}
 *   {{ackLink}}?then=package&path=<TrainingPathID>
 *   {{ackLink}}?then=path&path=<TrainingPathID>
 *   {{ackLink}}?then=myspace
 *
 * Pure: no DOM, unit-tested in announcementActions.test.mjs.
 */

export const ACK_LINK = '{{ackLink}}';

export const ANNOUNCEMENT_ACTIONS = [
  {
    id: 'ack',
    label: 'Only Register Acknowledgement',
    desc: 'Records that they read it, then shows a thank-you page.',
    then: '',
    needsPath: null,
  },
  {
    id: 'ack-package',
    label: 'Register Acknowledgement & Launch Training Package',
    desc: 'Records it, assigns the package path you choose and opens its player.',
    then: 'package',
    needsPath: 'package',
  },
  {
    id: 'ack-path',
    label: 'Register Acknowledgement & Attach Training Path',
    desc: 'Records it, assigns the training path you choose (due in 14 days) and opens My Training.',
    then: 'path',
    needsPath: 'any',
  },
  {
    id: 'ack-myspace',
    label: 'Register Acknowledgement & Redirect to My Space Page on Application',
    desc: 'Records it, then opens My Space in VOIS Shield.',
    then: 'myspace',
    needsPath: null,
  },
];

const BY_ID = Object.fromEntries(ANNOUNCEMENT_ACTIONS.map((a) => [a.id, a]));
const BY_THEN = Object.fromEntries(ANNOUNCEMENT_ACTIONS.map((a) => [a.then, a]));

/** The action with this id, or undefined. */
export function announcementAction(id) {
  return BY_ID[id];
}

/** Whether this data-action value is an announcement On-Click. */
export function isAnnouncementAction(id) {
  return Boolean(BY_ID[id]);
}

/** The link an action writes ('' path where it needs none). */
export function ackLink(actionId, pathId = '') {
  const action = BY_ID[actionId] || BY_ID.ack;
  if (!action.then) return ACK_LINK;
  if (!action.needsPath) return `${ACK_LINK}?then=${action.then}`;
  return `${ACK_LINK}?then=${action.then}&path=${encodeURIComponent(String(pathId || '').trim())}`;
}

const ACK_RE = /\{\{\s*ackLink\s*\}\}/i;

/**
 * What an href asks for: { action, pathId }, or null when it isn't an
 * acknowledgement link. `&amp;` (as in saved HTML) is read as `&`.
 */
export function parseAckLink(href) {
  const link = String(href || '').trim();
  const at = link.search(ACK_RE);
  if (at !== 0) return null;
  const query = link.replace(ACK_RE, '').replace(/&amp;/gi, '&').replace(/^\?/, '');
  const params = new URLSearchParams(query);
  const action = BY_THEN[(params.get('then') || '').toLowerCase()] || BY_ID.ack;
  return { action: action.id, pathId: action.needsPath ? (params.get('path') || '').trim() : '' };
}

// Every href in the HTML (double- or single-quoted).
const HREFS = /\bhref\s*=\s*("([^"]*)"|'([^']*)')/gi;

/** The acknowledgement links in the HTML, as { action, pathId }, in order. */
export function ackLinksIn(html) {
  const out = [];
  for (const match of String(html || '').matchAll(HREFS)) {
    const parsed = parseAckLink(match[2] ?? match[3]);
    if (parsed) out.push(parsed);
  }
  return out;
}

/**
 * What stops an announcement email being saved, as a message, or '' when it
 * is fine: it needs at least one acknowledgement On-Click, and each one that
 * assigns training needs its path chosen.
 */
export function announcementProblem(html) {
  const links = ackLinksIn(html);
  if (!links.length) {
    return 'Set an On-Click on at least one element (e.g. an "I acknowledge" button) so people can register their acknowledgement.';
  }
  const missing = links.find((l) => BY_ID[l.action].needsPath && !l.pathId);
  if (missing) {
    return `Choose the training path for "${BY_ID[missing.action].label}".`;
  }
  return '';
}

/** The email as the preview shows it: acknowledgement links go nowhere. */
export function previewAckHtml(html) {
  return String(html || '').replace(
    /(\bhref\s*=\s*)("[^"]*\{\{\s*ackLink\s*\}\}[^"]*"|'[^']*\{\{\s*ackLink\s*\}\}[^']*')/gi,
    '$1"#"',
  );
}
