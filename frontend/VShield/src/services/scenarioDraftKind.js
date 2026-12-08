/**
 * The scenario editor's kind of draft, for the shared draft kit (draftKit/):
 * its form rules (scenarioDraft.js), storage keys, id prefix and API routes.
 */
import {
  SCENARIO_DRAFT_KEY,
  SCENARIO_DRAFT_VERSION,
  buildDraft,
  draftFingerprint,
  draftSummary,
  fromDraft,
  isMeaningfulDraft,
  parseDraft,
  sameDraftContent,
} from './scenarioDraft.js';
import { scenarioContentVersion } from './resumePrompt.js';

export const SCENARIO_DRAFTS_KEY = 'voisshield_scenario_drafts';
export const ACTIVE_SCENARIO_DRAFT_KEY = 'voisshield_active_scenario_draft';
export const SCENARIO_DRAFT_REVS_KEY = 'voisshield_scenario_draft_revs';
export const SCENARIO_DRAFT_DELETES_KEY = 'voisshield_scenario_draft_deletes';

export const SCENARIO_DRAFT_KIND = {
  resumeKind: 'scenario',
  idPrefix: 'SD-',
  legacyDraftId: 'SD-saved-before',
  untitled: 'Untitled scenario',
  keys: {
    legacy: SCENARIO_DRAFT_KEY,
    list: SCENARIO_DRAFTS_KEY,
    active: ACTIVE_SCENARIO_DRAFT_KEY,
    revs: SCENARIO_DRAFT_REVS_KEY,
    deletes: SCENARIO_DRAFT_DELETES_KEY,
  },
  version: SCENARIO_DRAFT_VERSION,
  buildDraft,
  draftFingerprint,
  draftSummary,
  fromDraft,
  isMeaningfulDraft,
  parseDraft,
  sameDraftContent,
  contentVersion: scenarioContentVersion,
  endpoints: (client) => client.scenarioDrafts,
};
