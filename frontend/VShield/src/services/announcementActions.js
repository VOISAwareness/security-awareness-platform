/**
 * The On-Click of an announcement email: what an element does when the
 * person clicks it. Every option registers the acknowledgement first, then:
 *
 *   ack           nothing more (a thank-you page)
 *   ack-path      assigns the roll-out's training path and opens My Training
 *   ack-myspace   opens My Space in the app
 *   ack-courses   opens My Space at its courses ("Explore More About VOIS
 *                 Cyber Security and Awareness")
 *
 * The path is not on the link: the roll-out wizard's "Attach Training Path"
 * step chooses it (with Mandatory and its expiry) and the roll-out row keeps
 * it. Email clients only follow links, so each is a link. The sender
 * (backend/announcement-sender) makes {{ackLink}} each person's own
 * GET /ack/{token} address and the tracking Lambda reads `then`:
 *
 *   {{ackLink}}
 *   {{ackLink}}?then=path
 *   {{ackLink}}?then=myspace
 *   {{ackLink}}?then=courses
 *
 * Links saved before then may still read ?then=package&path=<id> or
 * ?then=path&path=<id>: both read as ack-path, and their path is offered as
 * the step's first choice (legacyPathIn).
 *
 * The acknowledgement's points (ack and ack-path) are set in the same
 * On-Click window and kept on the element as data-ack-points; the wizard
 * stores them on the roll-out (announcementAcknowledged), which is what the
 * points engine reads, never the email.
 *
 * Pure: no DOM, unit-tested in announcementActions.test.mjs.
 */

export const ACK_LINK = '{{ackLink}}';

export const ANNOUNCEMENT_ACTIONS = [
  {
    id: 'ack',
    label: 'Only Register Acknowledgement',
    desc: 'Records that they read it (Yes / Not Yet / No), then shows a thank-you page.',
    then: '',
    points: true,
    training: false,
  },
  {
    id: 'ack-path',
    label: 'Register Acknowledgement & Attach Training Path',
    desc: 'Records it, assigns a training path and opens My Training. You choose the path in the next step of the roll-out.',
    then: 'path',
    points: true,
    training: true,
  },
  {
    id: 'ack-myspace',
    label: 'Register Acknowledgement & Redirect to My Space Page on Application',
    desc: 'Records it, then opens My Space in VOIS Shield.',
    then: 'myspace',
    points: false,
    training: false,
  },
  {
    id: 'ack-courses',
    label: 'Register Acknowledgement & Redirect to Courses Section',
    desc: 'Records it, then opens My Space at "Explore More About VOIS Cyber Security and Awareness".',
    then: 'courses',
    points: false,
    training: false,
  },
];

const BY_ID = Object.fromEntries(ANNOUNCEMENT_ACTIONS.map((a) => [a.id, a]));
// `package` is the retired "Launch Training Package": it now attaches a path.
const BY_THEN = { ...Object.fromEntries(ANNOUNCEMENT_ACTIONS.map((a) => [a.then, a])), package: BY_ID['ack-path'] };

/** The action with this id, or undefined. */
export function announcementAction(id) {
  return BY_ID[id];
}

/** Whether this data-action value is an announcement On-Click. */
export function isAnnouncementAction(id) {
  return Boolean(BY_ID[id]);
}

/** The link an action writes. */
export function ackLink(actionId) {
  const action = BY_ID[actionId] || BY_ID.ack;
  return action.then ? `${ACK_LINK}?then=${action.then}` : ACK_LINK;
}

const ACK_RE = /\{\{\s*ackLink\s*\}\}/i;

/**
 * What an href asks for: { action, pathId }, or null when it isn't an
 * acknowledgement link. `&amp;` (as in saved HTML) is read as `&`. pathId is
 * only ever set by an older link that carried its path.
 */
export function parseAckLink(href) {
  const link = String(href || '').trim();
  const at = link.search(ACK_RE);
  if (at !== 0) return null;
  const query = link.replace(ACK_RE, '').replace(/&amp;/gi, '&').replace(/^\?/, '');
  const params = new URLSearchParams(query);
  const action = BY_THEN[(params.get('then') || '').toLowerCase()] || BY_ID.ack;
  return { action: action.id, pathId: action.training ? (params.get('path') || '').trim() : '' };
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
 * is fine: it needs at least one acknowledgement On-Click.
 */
export function announcementProblem(html) {
  if (!ackLinksIn(html).length) {
    return 'Set an On-Click on at least one element (e.g. an "I acknowledge" button) so people can register their acknowledgement.';
  }
  return '';
}

/** Whether the email's On-Click attaches a training path (the wizard's training step). */
export function wantsTrainingPath(html) {
  return ackLinksIn(html).some((l) => BY_ID[l.action].training);
}

/** The path an older link carried (?then=path&path=<id>), or ''. */
export function legacyPathIn(html) {
  return ackLinksIn(html).find((l) => l.pathId)?.pathId || '';
}

export const MAX_ACK_POINTS = 1000;
/** What an acknowledgement is worth until the author changes it. */
export const DEFAULT_ACK_POINTS = 30;

/** Whole points between 0 and MAX_ACK_POINTS (anything else reads as 0). */
export function cleanAckPoints(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(MAX_ACK_POINTS, Math.max(0, Math.trunc(n)));
}

const POINTS_ATTR = /\bdata-ack-points\s*=\s*["']?(-?\d+)/gi;

/**
 * The points an acknowledgement is worth, as the On-Click window set them
 * (data-ack-points), or null when no On-Click sets any (an older email: the
 * template's announcementAcknowledged stands). One acknowledgement scores
 * once, so should two elements differ the larger counts.
 */
export function ackPointsIn(html) {
  let best = null;
  for (const match of String(html || '').matchAll(POINTS_ATTR)) best = Math.max(best ?? 0, cleanAckPoints(match[1]));
  return best;
}

/** What the roll-out's acknowledgement is worth: the email's On-Click, else `fallback`, else 0. */
export function rolloutAckPoints(html, fallback) {
  return ackPointsIn(html) ?? cleanAckPoints(fallback);
}

/** The email as the preview shows it: acknowledgement links go nowhere. */
export function previewAckHtml(html) {
  return String(html || '').replace(
    /(\bhref\s*=\s*)("[^"]*\{\{\s*ackLink\s*\}\}[^"]*"|'[^']*\{\{\s*ackLink\s*\}\}[^']*')/gi,
    '$1"#"',
  );
}
