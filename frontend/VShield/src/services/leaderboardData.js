/**
 * The Leaderboard's My Campaigns boards and Big Picture from the backend.
 *
 * My Campaigns reads GET /insights/campaigns (useCampaignsView): the sent
 * campaigns, and one campaign's board ranked on the server by the same
 * rules as `campaignBoard` below, a page at a time.
 *
 * The Big Picture reads GET /insights/board (backend/insights-api): every
 * sent campaign and everyone's points today with what they did with each email.
 *
 * `fromBoardApi` names each event's campaign, so bigPicture() can read the
 * people as they are; `campaignBoard` ranks one campaign's recipients by the
 * points that campaign gave them; `ongoing` picks the campaigns still open.
 */
import { useEffect, useState } from 'react';

import { api } from './api.js';
import { levelFor } from './levels.js';

const POINTS = { Reported: 80, Clicked: -30, Compromised: -50 };
export const pointsOf = (rules, key) => (Number.isFinite(rules?.[key]) ? rules[key] : POINTS[key]);

const initialsOf = (name) => String(name || '?').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';

/** GET /insights/board's data as the Leaderboard reads it. */
export function fromBoardApi(data) {
  const d = data && typeof data === 'object' ? data : {};
  const campaigns = (Array.isArray(d.campaigns) ? d.campaigns : []).filter((c) => c && c.id);
  const people = (Array.isArray(d.people) ? d.people : []).map((p) => ({
    key: String(p.key),
    name: p.name || '',
    email: '',
    dept: p.dept || 'Unassigned',
    points: Number(p.points) || 0,
    events: (Array.isArray(p.events) ? p.events : [])
      .filter((e) => Array.isArray(e) && campaigns[e[0]])
      .map(([i, at, clicked, reported, gave]) => ({ campaign: campaigns[i].id, type: campaigns[i].type, at: Number(at), clicked: Boolean(clicked), reported: Boolean(reported), gave: Boolean(gave) })),
  }));
  return { asOf: Number.isFinite(d.asOf) ? d.asOf : Date.now(), you: d.you == null ? null : String(d.you), campaigns, people };
}

/** The campaigns still open at `asOf` (sending, or not yet ended), newest first. */
export function ongoing(board) {
  return board.campaigns.filter((c) => c.status === 'SENDING' || (Number.isFinite(c.endsAt) && c.endsAt > board.asOf));
}

/** The pairs bigPicture() takes for the campaigns. */
export const pictureItems = (board) => board.campaigns.map((campaign) => ({ campaign }));

/**
 * One campaign's board: its recipients ranked by the points it gave them
 * (a report earns, a click and details given cost, by the live rules), each
 * with their overall level, in the shape the Leaderboard's boards take.
 */
export function campaignBoard(board, campaignId, rules = {}) {
  const all = board.people
    .map((p) => ({ p, e: p.events.find((x) => x.campaign === campaignId) }))
    .filter((x) => x.e)
    .map(({ p, e }) => ({
      p,
      score: (e.reported ? pointsOf(rules, 'Reported') : 0) + (e.clicked ? pointsOf(rules, 'Clicked') : 0) + (e.gave ? pointsOf(rules, 'Compromised') : 0),
    }))
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name) || a.p.key.localeCompare(b.p.key))
    .map(({ p, score }, i) => ({
      rank: i + 1,
      key: p.key,
      name: p.name,
      dept: p.dept,
      initials: initialsOf(p.name),
      pts: score.toLocaleString('en-US'),
      points: score,
      move: 0,
      levelId: levelFor(p.points)?.id || null,
      overall: p.points,
      you: p.key === board.you,
    }));
  return {
    podium: { first: all[0] || null, second: all[1] || null, third: all[2] || null },
    rows: all.slice(3),
    total: all.length,
    youRank: all.find((r) => r.you)?.rank ?? null,
    sample: false,
  };
}

/** The live rules as GET /insights/campaigns' `pts`: [Reported, Clicked, Compromised]. */
export const rulePoints = (rules = {}) => ['Reported', 'Clicked', 'Compromised'].map((k) => pointsOf(rules, k));

const boardRow = (r) => (r && r.key != null ? {
  rank: Number(r.rank) || 0,
  key: String(r.key),
  name: r.name || '',
  dept: r.dept || 'Unassigned',
  initials: initialsOf(r.name),
  pts: (Number(r.points) || 0).toLocaleString('en-US'),
  points: Number(r.points) || 0,
  move: 0,
  levelId: levelFor(Number(r.overall) || 0)?.id || null,
  overall: Number(r.overall) || 0,
  you: Boolean(r.you),
} : null);

/**
 * GET /insights/campaigns' data: { asOf, campaigns, board }, the board in
 * `campaignBoard`'s shape (podium, this page's rows, total, youRank) with
 * the page, the viewer's row (`you`), the one above (`above`) and the
 * departments ranked ({ rank, name, avg, n }).
 */
export function fromCampaignsApi(data) {
  const d = data && typeof data === 'object' ? data : {};
  const campaigns = (Array.isArray(d.campaigns) ? d.campaigns : []).filter((c) => c && c.id);
  const b = d.board && typeof d.board === 'object' ? d.board : null;
  const podium = Array.isArray(b?.podium) ? b.podium.map(boardRow) : [];
  return {
    asOf: Number.isFinite(d.asOf) ? d.asOf : Date.now(),
    campaigns,
    board: b && {
      campaign: b.campaign ?? null,
      podium: { first: podium[0] || null, second: podium[1] || null, third: podium[2] || null },
      rows: (Array.isArray(b.rows) ? b.rows : []).map(boardRow).filter(Boolean),
      total: Number(b.total) || 0,
      youRank: Number.isFinite(b.youRank) ? b.youRank : null,
      you: boardRow(b.you),
      above: boardRow(b.above),
      depts: (Array.isArray(b.depts) ? b.depts : []).map((x) => ({ rank: Number(x.rank) || 0, name: String(x.name ?? ''), avg: Number(x.avg) || 0, n: Number(x.n) || 0 })),
      page: Number(b.page) || 0,
      pages: Math.max(1, Number(b.pages) || 1),
      sample: false,
    },
  };
}

/**
 * My Campaigns for `role` and `viewer`: { status, view }. While the next
 * page or campaign loads, the last answer stays (status 'loading').
 */
export function useCampaignsView(role, viewer, query, enabled = true) {
  const key = JSON.stringify([role, viewer, query]);
  const [state, setState] = useState({ key: null, status: 'loading', view: null });
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    api.insights.campaigns(role, viewer, query)
      .then((data) => { if (live) setState({ key, status: 'ready', view: fromCampaignsApi(data) }); })
      .catch(() => { if (live) setState((s) => ({ ...s, key, status: 'failed' })); });
    return () => { live = false; };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { ...state, status: 'loading' };
}

/** The board for `role` (and `viewer`, to find their own row): { status, board, error }. */
export function useBoardData(role, viewer, enabled = true) {
  const [state, setState] = useState({ status: 'loading', board: null, error: null });
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    api.insights.board(role, viewer)
      .then((data) => { if (live) setState({ status: 'ready', board: fromBoardApi(data), error: null }); })
      .catch((error) => { if (live) setState({ status: 'failed', board: null, error }); });
    return () => { live = false; };
  }, [role, viewer, enabled]);
  return state;
}
