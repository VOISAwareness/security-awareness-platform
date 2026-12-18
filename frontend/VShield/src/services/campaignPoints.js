/**
 * A campaign's own points: what each action is worth in this campaign.
 *
 * Every campaign gets its own copy of the Gamification Engine's points when it
 * is created (campaigns-api, `pointsRules`), and everyone in it is scored with
 * that copy (points-engine). Changing the Gamification Engine later, or another
 * campaign's points, never changes this campaign's. Its creator, an Admin or a
 * Campaign Manager may change the copy until the campaign is approved or
 * rejected (PUT /campaigns/{id}/points), against the `pointsVersion` they read,
 * so two people never overwrite each other unseen.
 *
 * Pure helpers, so `node --test` can cover them.
 */
import { GAMIFICATION_EVENTS } from './gamificationPoints.js';

export const POINTS_LIMIT = 1000; // the API's (shared/v3_progress.POINTS_LIMIT)
export const POINTS_EDITORS = ['Admin', 'Campaign Manager']; // any campaign; a creator, their own

const asNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value));

/**
 * The points this campaign is scored with: { points: {Opened: 0, ...}, own,
 * version }. `own` is false for a campaign made before campaigns had their own
 * copy: it shows the engine's points (`enginePoints`), which it takes when it
 * is submitted.
 */
export function campaignPoints(campaign, enginePoints = {}) {
  const own = campaign?.pointsRules;
  if (own && typeof own === 'object' && !Array.isArray(own)) {
    const points = Object.fromEntries(
      GAMIFICATION_EVENTS.map((name) => {
        const n = asNumber(own[name]);
        return [name, Number.isFinite(n) ? n : null];
      }),
    );
    return { points, own: true, version: Number(campaign.pointsVersion) || 0 };
  }
  const points = Object.fromEntries(GAMIFICATION_EVENTS.map((name) => [name, enginePoints?.[name] ?? null]));
  return { points, own: false, version: 0 };
}

/** Whether the campaign's points may still change: until it is approved or rejected. */
export function pointsOpen(campaign) {
  const status = campaign?.status || 'DRAFT';
  if (status === 'DRAFT' || status === 'PENDING_APPROVAL') return true;
  return status === 'REJECTED' && campaign?.changesRequested === true;
}

/** Whether this person may change the campaign's points now. */
export function canEditPoints(campaign, { role, actor } = {}) {
  if (!pointsOpen(campaign)) return false;
  if (POINTS_EDITORS.includes(role)) return true;
  const creator = String(campaign?.createdBy || '').trim().toLowerCase();
  return Boolean(creator) && creator === String(actor || '').trim().toLowerCase();
}

/**
 * The typed values -> { points, problem }: every action a whole number within
 * +/-POINTS_LIMIT (the API refuses anything else).
 */
export function readPoints(values) {
  const points = {};
  for (const name of GAMIFICATION_EVENTS) {
    const raw = values?.[name];
    const text = String(raw ?? '').trim();
    const n = Number(text);
    if (text === '' || !Number.isInteger(n)) return { points: null, problem: `${name}: enter a whole number` };
    if (Math.abs(n) > POINTS_LIMIT) {
      return { points: null, problem: `${name}: between -${POINTS_LIMIT} and ${POINTS_LIMIT}` };
    }
    points[name] = n;
  }
  return { points, problem: null };
}

/** The points a refused change hands back (409 POINTS_CHANGED: as they are now), or null. */
export function pointsNow(error) {
  const now = error?.status === 409 ? error?.payload?.data : null;
  return now && typeof now === 'object' && now.pointsRules ? now : null;
}
