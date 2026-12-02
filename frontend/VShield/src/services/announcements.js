/**
 * Announcements from the backend: the template gallery and the roll-outs
 * (GET/POST /announcements), plus the user lists a roll-out goes to.
 *
 * The Announcement screens were written against two sample files
 * (AnnouncementData.json, UserDLsData.json) and read them outside React, so
 * the latest rows are kept in live objects of the same shape
 * ({ announcement: [] } and { savedUserLists, syncedDistributionLists }),
 * updated in place; useAnnouncementData() loads them and re-renders.
 */
import { useCallback, useEffect, useState } from 'react';

import { api } from './api.js';
import { currentActor } from './identity.js';
import { formatDateTime } from '../shared/dateTime.js';

export const announcementTemplatesLive = { announcement: [] };
export const userListsLive = { savedUserLists: [], syncedDistributionLists: [] };

// What the screens' drafts carry that is never stored with a roll-out.
const NOT_STORED = new Set(['loadedData', 'stats', 'campaignId', 'publishedAt', 'submittedForApprovalAt', 'approvalStatus', 'status', 'editingRolloutId']);

function put(target, rows) {
  target.splice(0, target.length, ...rows);
}

/** A user list from the API in the shape the sample file had. */
export function splitUserLists(rows) {
  const lists = Array.isArray(rows) ? rows : [];
  return {
    savedUserLists: lists
      .filter((l) => l && l.listType !== 'SYNCED')
      .map((l) => ({ ...l, id: l.userListId || l.id, name: l.name || l.userListName || '' })),
    syncedDistributionLists: lists
      .filter((l) => l && l.listType === 'SYNCED')
      .map((l) => ({ ...l, dlId: l.dlId || l.userListId, dlName: l.dlName || l.name || '' })),
  };
}

/** Templates and user lists, read together; both live objects are refreshed. */
export async function loadAnnouncementData({ client = api } = {}) {
  const [templates, lists] = await Promise.all([client.announcements.list('TEMPLATE'), client.userLists.list()]);
  put(announcementTemplatesLive.announcement, Array.isArray(templates) ? templates : []);
  const split = splitUserLists(lists);
  put(userListsLive.savedUserLists, split.savedUserLists);
  put(userListsLive.syncedDistributionLists, split.syncedDistributionLists);
  return announcementTemplatesLive.announcement;
}

/**
 * The id the next announcement of a kind ('TEMPLATE' or 'ROLLOUT') will get,
 * for showing on the wizards: "ANC-00012", or '' until it is known (or when
 * it can't be read). Someone else may still take it first: the server draws
 * the real one when it is saved.
 */
export function useNextAnnouncementId(kind, { client = api } = {}) {
  const [nextId, setNextId] = useState('');
  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => client.announcements.nextIds())
      .then((ids) => {
        if (active) setNextId(String(ids?.[kind] || ''));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [kind, client]);
  return nextId;
}

/** A new template from the Create Announcement form. */
export async function publishTemplate(formData, { actor = currentActor(), client = api } = {}) {
  const fields = Object.fromEntries(Object.entries(formData || {}).filter(([k]) => !NOT_STORED.has(k)));
  const row = await client.announcements.create({ ...fields, kind: 'TEMPLATE', actor });
  announcementTemplatesLive.announcement.unshift(row);
  return row;
}

/**
 * Changes to an existing template (the card's Edit). Its id and kind stay as
 * they are; the API lets only its creator change it.
 */
export async function updateTemplate(id, formData, { actor = currentActor(), client = api } = {}) {
  const KEEP_OUT = new Set([...NOT_STORED, 'announcementId', 'announcementScenarioId', 'kind', 'createdBy', 'createdAt', 'updatedAt']);
  const fields = Object.fromEntries(Object.entries(formData || {}).filter(([k]) => !KEEP_OUT.has(k)));
  const row = await client.announcements.update(id, { ...fields, actor });
  const live = announcementTemplatesLive.announcement;
  const at = live.findIndex((a) => (a.announcementId || a.announcementScenarioId) === id);
  if (row && at >= 0) live.splice(at, 1, row);
  return row;
}

/**
 * A roll-out from the Roll Out wizard: published (`submit` 'approve') or sent
 * for approval ('request'). Only the chosen list's id and name are kept.
 */
export async function saveRollout(draft, submit, list, { actor = currentActor(), client = api } = {}) {
  const fields = Object.fromEntries(Object.entries(draft || {}).filter(([k]) => !NOT_STORED.has(k)));
  return client.announcements.create({
    ...fields,
    kind: 'ROLLOUT',
    submit,
    actor,
    selectedListId: list?.id || fields.selectedListId || '',
    selectedListName: list?.name || fields.selectedListName || '',
    recipientCount: Number(list?.totalUsers) || 0,
  });
}

// "10/12/2026 09:00 AM": how the History page's cards read a time (local).
const pad2 = (n) => String(n).padStart(2, '0');
export function historyTime(value) {
  if (!value) return '';
  const d = new Date(value); // a datetime-local "2026-10-12T09:00" reads as local time
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours() % 12 || 12;
  return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()} ${pad2(h)}:${pad2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

// "Ana Rao <ana@x>" reads "Ana Rao"; a bare address stays as it is
const personName = (v) => String(v || '').replace(/\s*<[^>]*>\s*$/, '').trim() || String(v || '');
// "Ana Rao <ana@x>" -> "ana@x" (Requests & Approvals matches people by address)
const personEmail = (v) => {
  const m = /<([^>]+)>/.exec(String(v || ''));
  return (m ? m[1] : String(v || '')).trim().toLowerCase();
};

const HISTORY_STATUS = { APPROVED: 'Published', SENDING: 'Published', SENT: 'Published', PENDING_APPROVAL: 'Pending', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

/**
 * A roll-out from the API in the shape the History page was written against
 * (AnnouncementMasterData.json). One that ends when sent (no end time) ends
 * at its start. `emails`: people as their addresses (Requests & Approvals
 * matches on them) rather than their names.
 */
export function fromRollout(r, { emails = false } = {}) {
  const who = emails ? personEmail : personName;
  const start = historyTime(r.announcementStartTime);
  return {
    announcementId: r.announcementId,
    AnnouncementStatus: HISTORY_STATUS[r.status] || r.status || '',
    AnnouncementTitle: r.announcementCampaignTitle || r.announcementScenarioName || r.announcementId,
    AnnouncementDescription: r.announcementCampaignDescription || r.announcementDescription || '',
    AnnouncementTemplateID: r.announcementScenarioId || '',
    AnnouncementStartType: 'Scenario',
    AnnouncementStartTime: start,
    AnnouncementEndTime: historyTime(r.announcementEndTime) || start,
    // the real instants (epoch ms) the server keeps, for when it starts and ends
    startMs: r.startAt ? Date.parse(r.startAt) : null,
    endMs: r.endAt ? Date.parse(r.endAt) : r.startAt ? Date.parse(r.startAt) : null,
    AnnouncementAutoEndPostCompletion: r.autoEndPostSending ? 'Yes' : 'No',
    TestAnnouncement: r.isAnnouncementTestCampaign ? 'Yes' : 'No',
    AnnouncementReasonForCancel: r.status === 'CANCELLED' ? r.cancelReason || 'Cancelled' : 'NA',
    AnnouncementCancelledBy: r.cancelledBy || '',
    AnnouncementCreatedBy: who(r.createdBy),
    AnnouncementCreatorEmail: personEmail(r.createdBy),
    AnnouncementCreationDate: historyTime(r.createdAt),
    AnnouncementLastModified: historyTime(r.updatedAt || r.createdAt),
    'AnnouncementApproved/RejectedBy': who(r.approvedBy || r.rejectedBy),
    AnnouncementNotificationMessage: r.decisionComments || null,
    AnnouncementSenderName: r.announcementSenderName || '',
    AnnouncementSenderEmailID: r.announcementSenderEmailId || '',
    AnnouncementEmailSubject: r.announcementEmailSubject || '',
    AnnouncementEmailBody: r.announcementEmailBody || '',
    AnnouncementUserListID: r.selectedListName || r.selectedListId || '',
    AnnouncementRecipientGroupType: r.selectedListName ? 'User List' : '',
    AnnouncementTrainingPathID: r.trainingPathId || 'NA',
  };
}

const OUTCOME_STATUS = { APPROVED: 'Scheduled', SENDING: 'Sending', SENT: 'Sent', FAILED: 'Failed', CANCELLED: 'Cancelled' };
const ANSWER = { yes: 'Yes', no: 'No' };
// Acknowledged may also be "not yet": sent, unanswered, and the roll-out still open.
const ACK_ANSWER = { ...ANSWER, 'not yet': 'Not Yet' };

/**
 * GET /announcements/{id}/outcome in the shape View Analytics was written
 * against (AnnouncementOutcomeData.json): one row per person, each answer
 * "Yes", "No" or "N/A" (not known: acknowledged before it was sent to them,
 * Acknowledge also "Not Yet" while the roll-out is open,
 * trained when the roll-out links no training).
 */
export function toAnalyticsOutcome(o) {
  if (!o || !Array.isArray(o.rows)) return null;
  return {
    AnnouncementID: o.announcementId,
    AnnouncementName: o.title || o.announcementId,
    AnnouncementCurrentStatus: OUTCOME_STATUS[o.status] || o.status || '',
    AnnouncementLastDataRefreshTime: o.refreshedAt ? formatDateTime(o.refreshedAt) : '',
    AnnouncementRecipientListID: o.listId || '',
    AnnouncementRecipientListName: o.listName || '',
    AnnouncementDetails: o.rows.map((r) => ({
      EmailIDs: r.email,
      SuccessfullySent: ANSWER[r.sent] || 'N/A',
      Acknowledge: ACK_ANSWER[r.acknowledged] || 'N/A',
      Trained: ANSWER[r.trained] || 'N/A',
    })),
  };
}

/** The roll-outs for the History page, from GET /announcements?kind=ROLLOUT. */
export function useRollouts({ client = api } = {}) {
  const [state, setState] = useState({ loading: true, error: null, items: [] });
  // put a roll-out the API returned (after an action) in place of its card
  const replace = useCallback((row) => setState((s) => ({ ...s, items: s.items.map((x) => (x.announcementId === row.announcementId ? fromRollout(row) : x)) })), []);
  useEffect(() => {
    let active = true;
    client.announcements
      .list('ROLLOUT')
      .then((rows) => active && setState({ loading: false, error: null, items: (Array.isArray(rows) ? rows : []).map(fromRollout) }))
      .catch((error) => {
        console.error('Could not load the announcement roll-outs', error);
        if (active) setState({ loading: false, error, items: [] });
      });
    return () => {
      active = false;
    };
  }, [client]);
  return { ...state, replace };
}

// A stored roll-out's fields that are the server's, never a draft's.
const ROLLOUT_SERVER_FIELDS = ['announcementId', 'kind', 'status', 'createdAt', 'createdBy', 'updatedAt', 'approvedBy', 'approvedAt',
  'rejectedBy', 'rejectedAt', 'decisionComments', 'expiresAt', 'cancelledBy', 'cancelledAt', 'cancelReason'];

/** A rejected roll-out as a Roll Out wizard draft, to change and resend (its id rides along). */
export function draftFromRollout(row) {
  const draft = Object.fromEntries(Object.entries(row || {}).filter(([k]) => !ROLLOUT_SERVER_FIELDS.includes(k)));
  return { ...draft, editingRolloutId: row?.announcementId || '' };
}

/**
 * A changed roll-out from the wizard (the creator editing a rejected one):
 * saved in place, which the API sends for approval again.
 */
export async function updateRollout(id, draft, list, { actor = currentActor(), client = api } = {}) {
  const fields = Object.fromEntries(Object.entries(draft || {}).filter(([k]) => !NOT_STORED.has(k) && !ROLLOUT_SERVER_FIELDS.includes(k)));
  return client.announcements.update(id, {
    ...fields,
    actor,
    selectedListId: list?.id || fields.selectedListId || '',
    selectedListName: list?.name || fields.selectedListName || '',
    recipientCount: Number(list?.totalUsers) || Number(fields.recipientCount) || 0,
  });
}

/** Load the templates and lists for a component; it re-renders once they are in. */
export function useAnnouncementData() {
  const [state, setState] = useState({ loading: true, error: null, version: 0 });
  useEffect(() => {
    let active = true;
    loadAnnouncementData()
      .then(() => {
        if (active) setState((s) => ({ loading: false, error: null, version: s.version + 1 }));
      })
      .catch((error) => {
        console.error('Could not load announcements', error);
        if (active) setState((s) => ({ ...s, loading: false, error }));
      });
    return () => {
      active = false;
    };
  }, []);
  return { templates: announcementTemplatesLive.announcement, ...state };
}
