/**
 * The roll-out wizard's "Attach Training Path" step and the columns it fills
 * on the roll-out row (announcements table):
 *
 *   training              "Yes" | "No"        a path is attached
 *   mandatory             "Yes" | "No" | "NA" completing it is a must (NA: no training)
 *   trainingPathAttached  "TP-00001" | ""     the path
 *   trainingExpireType    "DATE" | "DAYS" | ""
 *   trainingExpireDate    "mm/dd/yyyy" (DATE) | whole days (DAYS) | ""
 *
 * A DATE expiry is that day (the end of it, UK time); DAYS count from when
 * the person acknowledges (that is when the path is assigned to them). The
 * step appears only when the email's On-Click is "Register Acknowledgement &
 * Attach Training Path" (announcementActions.wantsTrainingPath).
 *
 * Pure: no DOM, unit-tested in announcementTraining.test.mjs.
 */
import { formatDateLabel } from './calendarDates.js';

export const MAX_EXPIRE_DAYS = 365;

const STEP = {
  details: { id: 'details', titleLine1: 'Details &', titleLine2: 'Settings', path: '/announcements/details' },
  email: { id: 'email', titleLine1: 'Announcement', titleLine2: 'Email Template', path: '/announcements/email' },
  training: { id: 'training', titleLine1: 'Attach Training', titleLine2: 'Path', path: '/announcements/training' },
  review: { id: 'review', titleLine1: 'Review &', titleLine2: 'Publish', path: '/announcements/review' },
};

/** The wizard's steps, numbered: the training step only when it is wanted. */
export function rolloutSteps(needsTraining) {
  const ids = needsTraining ? ['details', 'email', 'training', 'review'] : ['details', 'email', 'review'];
  return ids.map((id, i) => ({ ...STEP[id], step: i + 1 }));
}

/** The number of the step with this id in the wizard as it stands. */
export function stepNumber(id, needsTraining) {
  return rolloutSteps(needsTraining).find((s) => s.id === id)?.step || 0;
}

const pad2 = (n) => String(n).padStart(2, '0');

/** "2026-12-31" (a date input) -> "12/31/2026"; '' when it isn't a date. */
export function isoToUsDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}

/** "12/31/2026" -> "2026-12-31" (for a date input); '' when it isn't one. */
export function usToIsoDate(us) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(us || '').trim());
  return m ? `${m[3]}-${pad2(m[1])}-${pad2(m[2])}` : '';
}

/** The local calendar day of a Date as "2026-12-31". */
export function isoDay(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Whole days from 1 to MAX_EXPIRE_DAYS, else null. */
export function cleanExpireDays(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= MAX_EXPIRE_DAYS ? n : null;
}

/** The columns when no training is attached. */
export const NO_TRAINING = Object.freeze({
  training: 'No',
  mandatory: 'NA',
  trainingPathAttached: '',
  trainingPathName: '',
  trainingExpireType: '',
  trainingExpireDate: '',
});

/**
 * What stops the step going on, as a message, or ''. `choice`:
 * { pathId, mandatory: "Yes"|"No"|"", expireType: "DATE"|"DAYS"|"",
 *   expireDate: "yyyy-mm-dd", expireDays }, `today`: "yyyy-mm-dd".
 */
export function trainingStepProblem(choice, today) {
  const c = choice || {};
  if (!String(c.pathId || '').trim()) return 'Please select a Training Path to proceed';
  if (c.mandatory !== 'Yes' && c.mandatory !== 'No') return 'Choose whether the training is Mandatory or Not Mandatory';
  if (c.expireType === 'DATE') {
    if (!isoToUsDate(c.expireDate)) return 'Set the Training Expiration Date';
    if (today && c.expireDate < today) return 'The Training Expiration Date cannot be in the past';
    return '';
  }
  if (c.expireType === 'DAYS') {
    return cleanExpireDays(c.expireDays) ? '' : `Set the number of days to complete it (1 to ${MAX_EXPIRE_DAYS})`;
  }
  return 'Choose how the training expires: on a date, or a number of days';
}

/** The roll-out's columns for a finished choice (see trainingStepProblem). */
export function trainingFields(choice) {
  const c = choice || {};
  const date = c.expireType === 'DATE';
  return {
    training: 'Yes',
    mandatory: c.mandatory === 'Yes' ? 'Yes' : 'No',
    trainingPathAttached: String(c.pathId || '').trim(),
    trainingPathName: String(c.pathName || ''),
    trainingExpireType: date ? 'DATE' : 'DAYS',
    trainingExpireDate: date ? isoToUsDate(c.expireDate) : cleanExpireDays(c.expireDays),
  };
}

/** The step's choice as a draft holds it (to fill the step again). */
export function choiceFromDraft(draft) {
  const d = draft || {};
  if (d.training !== 'Yes') return { pathId: '', pathName: '', mandatory: '', expireType: '', expireDate: '', expireDays: '' };
  return {
    pathId: d.trainingPathAttached || '',
    pathName: d.trainingPathName || '',
    mandatory: d.mandatory === 'Yes' || d.mandatory === 'No' ? d.mandatory : '',
    expireType: d.trainingExpireType === 'DATE' || d.trainingExpireType === 'DAYS' ? d.trainingExpireType : '',
    expireDate: d.trainingExpireType === 'DATE' ? usToIsoDate(d.trainingExpireDate) : '',
    expireDays: d.trainingExpireType === 'DAYS' ? String(d.trainingExpireDate ?? '') : '',
  };
}

/** How the expiry reads: "12/31/2026" or "3 days after acknowledging"; '' for none. */
export function expiryText(fields) {
  const f = fields || {};
  if (f.trainingExpireType === 'DATE') return String(f.trainingExpireDate || '');
  if (f.trainingExpireType === 'DAYS') {
    const n = Number(f.trainingExpireDate);
    return n ? `${n} day${n === 1 ? '' : 's'} after acknowledging` : '';
  }
  return '';
}

const addDays = (isoDate, days) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + days));
};

/**
 * What the step's "Training Expiration Date will be" line says, from the
 * choice so far and the announcement's end ("2026-12-20T17:00"):
 * { text, warning }. With days, the latest it can be is that many days after
 * the end, because nobody can acknowledge after the end.
 */
export function expiryPreview(choice, endTime) {
  const c = choice || {};
  const endDay = /^\d{4}-\d{2}-\d{2}/.test(String(endTime || '')) ? String(endTime).slice(0, 10) : '';
  if (c.expireType === 'DATE' && isoToUsDate(c.expireDate)) {
    return {
      text: `${formatDateLabel(c.expireDate)} (${isoToUsDate(c.expireDate)})`,
      warning:
        endDay && c.expireDate < endDay
          ? 'This is before the announcement ends: anyone who acknowledges after it gets the training already overdue.'
          : '',
    };
  }
  const days = c.expireType === 'DAYS' ? cleanExpireDays(c.expireDays) : null;
  if (days) {
    const each = `${days} day${days === 1 ? '' : 's'} after each person acknowledges`;
    return { text: endDay ? `${each} (at the latest ${formatDateLabel(addDays(endDay, days))})` : each, warning: '' };
  }
  return { text: 'Not set yet', warning: '' };
}

// What a roll-out must have before it can be published, step by step: every
// field on Details & Settings, and on the email step the sender's address and
// name, the subject and a loaded recipient list.
const REQUIRED = [
  ['details', 'announcementCampaignTitle', 'Announcement Title'],
  ['details', 'announcementCampaignDescription', 'Announcement Description'],
  ['details', 'announcementStartTime', 'Start Time'],
  ['details', 'announcementEndTime', 'End Time'],
  ['email', 'announcementSenderEmailId', 'Sender Email ID'],
  ['email', 'announcementSenderName', 'Sender Name'],
  ['email', 'announcementEmailSubject', 'Email Subject'],
  ['email', 'selectedListId', 'Recipient list'],
];

/**
 * The first required field the draft is missing, as { step, label, message },
 * or null when nothing is.
 */
export function rolloutMissing(draft, needsTraining = false) {
  const d = draft || {};
  for (const [step, key, label] of REQUIRED) {
    if (!String(d[key] ?? '').trim()) {
      const n = stepNumber(step, needsTraining);
      const where = STEP[step];
      return {
        step: where.path,
        label,
        message: `${label} is required (step ${n}: ${where.titleLine1} ${where.titleLine2}).`,
      };
    }
  }
  return null;
}
