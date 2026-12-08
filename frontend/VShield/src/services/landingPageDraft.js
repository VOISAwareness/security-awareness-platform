/**
 * landingPageDraft — the pure rules of the landing page designer's drafts,
 * as scenarioDraft.js is for scenarios: what a draft holds, what counts as
 * work, how two drafts compare, and what its card shows. No React or DOM, so
 * it runs under `node --test`.
 *
 * Stored shape of one draft: { version, savedAt, activeTab: 0, formData, edit? }
 *   formData: { pageName, pageDescription, html }
 *   edit:     { scenarioId, mode, name, ownership?, baseline? } when it edits a
 *             saved page (scenarioId holds the page's LandingPageID; the field
 *             name is the shared draft kit's). mode is how Save stores it:
 *             'copy' (a template or someone else's page: a new page of your
 *             own), 'revision' (your published page) or 'update' (your draft).
 */
import { contentFingerprint } from './resumePrompt.js';

export const LANDING_PAGE_DRAFT_VERSION = 1;
// The designer is one screen.
export const LANDING_PAGE_STEPS = ['Design'];

const FORM_FIELDS = ['pageName', 'pageDescription', 'html'];
const EDIT_MODES = new Set(['copy', 'revision', 'update']);

const text = (value) => (typeof value === 'string' ? value : '');

/** The serialisable part of the designer's form: its three fields, as text. */
export function toDraftFormData(formData = {}) {
  const out = {};
  for (const field of FORM_FIELDS) {
    const value = text(formData?.[field]);
    if (value) out[field] = value;
  }
  return out;
}

/** What an edit draft records about the page it edits, or null. */
export function parseEdit(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const scenarioId = text(raw.scenarioId).trim();
  if (!scenarioId || !EDIT_MODES.has(raw.mode)) return null;
  const edit = { scenarioId, mode: raw.mode, name: text(raw.name).trim() };
  if (text(raw.ownership)) edit.ownership = raw.ownership;
  if (text(raw.baseline)) edit.baseline = raw.baseline;
  return edit;
}

const withEdit = (draft, raw) => {
  const edit = parseEdit(raw);
  return edit ? { ...draft, edit } : draft;
};

// The kit passes the step too; the designer has one, so it is always 0.
export function buildDraft(formData, activeTab, now = new Date(), edit = null) {
  void activeTab;
  return withEdit(
    { version: LANDING_PAGE_DRAFT_VERSION, savedAt: now.toISOString(), activeTab: 0, formData: toDraftFormData(formData) },
    edit
  );
}

/** A stored value back into a draft, or null if it is missing, foreign or from another schema. */
export function parseDraft(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== LANDING_PAGE_DRAFT_VERSION) return null;
  if (!raw.formData || typeof raw.formData !== 'object' || Array.isArray(raw.formData)) return null;
  return withEdit(
    { version: raw.version, savedAt: text(raw.savedAt), activeTab: 0, formData: toDraftFormData(raw.formData) },
    raw.edit
  );
}

/** A fingerprint of a form's content, to tell whether an edit changed anything. */
export function formFingerprint(formData) {
  return contentFingerprint(toDraftFormData(formData));
}

/**
 * True when the draft holds work worth offering back ("Continue your landing
 * page?"): an edit once it differs from the page as it opened; a new page once
 * it has a name, a description or a design beyond the blank one (`defaults`).
 */
export function isMeaningfulDraft(draft, defaults = {}) {
  if (!draft || !draft.formData) return false;
  if (draft.edit) return !draft.edit.baseline || formFingerprint(draft.formData) !== draft.edit.baseline;
  return FORM_FIELDS.some((field) => {
    const value = text(draft.formData[field]).trim();
    return value !== '' && value !== text(defaults[field]).trim();
  });
}

/** A draft back into { formData, activeTab, edit? } for the designer. */
export function fromDraft(draft) {
  const restored = { formData: { pageName: '', pageDescription: '', html: '', ...toDraftFormData(draft?.formData) }, activeTab: 0 };
  const edit = parseEdit(draft?.edit);
  return edit ? { ...restored, edit } : restored;
}

export function draftFingerprint(draft) {
  return `0.${formFingerprint(draft?.formData || {})}`;
}

/** Does `draft` hold exactly what is already `stored`? */
export function sameDraftContent(draft, stored) {
  if (!draft || !stored) return false;
  return formFingerprint(draft.formData) === formFingerprint(stored.formData);
}

/** Which version of a draft's content "Continue your landing page?" was asked about. */
export function landingPageContentVersion(draft) {
  return contentFingerprint(draft ? toDraftFormData(draft.formData) : null);
}

/** What the resume prompt and the Drafts tab show about a draft. */
export function draftSummary(draft) {
  const form = draft?.formData || {};
  const summary = {
    name: text(form.pageName).trim() || 'Untitled landing page',
    scenarioId: '',
    description: text(form.pageDescription).trim(),
    step: 1,
    stepCount: LANDING_PAGE_STEPS.length,
    stepName: LANDING_PAGE_STEPS[0],
    savedAt: draft?.savedAt || '',
    cover: '',
    coverSource: '',
    needsCoverReattach: false,
  };
  const edit = parseEdit(draft?.edit);
  return edit
    ? { ...summary, scenarioId: edit.scenarioId, editing: { scenarioId: edit.scenarioId, mode: edit.mode, name: edit.name || summary.name } }
    : summary;
}
