/**
 * The landing page designer's kind of draft, for the shared draft kit
 * (draftKit/), as scenarioDraftKind.js is for scenarios. Its drafts live in
 * the same server table as scenario drafts, under their own routes
 * (/landing-page-drafts) and ids ("LD-").
 */
import {
  LANDING_PAGE_DRAFT_VERSION,
  buildDraft,
  draftFingerprint,
  draftSummary,
  fromDraft,
  isMeaningfulDraft,
  landingPageContentVersion,
  parseDraft,
  sameDraftContent,
} from './landingPageDraft.js';

export const LANDING_PAGE_DRAFT_KIND = {
  resumeKind: 'landingPage',
  idPrefix: 'LD-',
  legacyDraftId: '',
  untitled: 'Untitled landing page',
  keys: {
    legacy: '',
    list: 'voisshield_landing_page_drafts',
    active: 'voisshield_active_landing_page_draft',
    revs: 'voisshield_landing_page_draft_revs',
    deletes: 'voisshield_landing_page_draft_deletes',
  },
  version: LANDING_PAGE_DRAFT_VERSION,
  buildDraft,
  draftFingerprint,
  draftSummary,
  fromDraft,
  isMeaningfulDraft,
  parseDraft,
  sameDraftContent,
  contentVersion: landingPageContentVersion,
  endpoints: (client) => client.landingPageDrafts,
};
