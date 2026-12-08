/**
 * The landing page designer's drafts: the shared draft kit (draftKit/) built
 * for landing pages, with the same rules as scenario drafts (scenarioDraftList,
 * scenarioDraftSync, scenarioDraftSender, useScenarioDraft): every change kept
 * in this browser at once and sent to the server a few seconds later, so a
 * draft follows its author to any device; "Continue your landing page?" asked
 * once per draft; conflicts kept as a separate draft, never lost.
 */
import { createDraftList } from './draftKit/draftList.js';
import { createDraftSenderKit } from './draftKit/draftSender.js';
import { createDraftSync } from './draftKit/draftSync.js';
import { createUseDraft } from './draftKit/useDraft.js';
import { LANDING_PAGE_DRAFT_KIND } from './landingPageDraftKind.js';

export const landingPageDraftList = createDraftList(LANDING_PAGE_DRAFT_KIND);
export const landingPageDraftSync = createDraftSync(LANDING_PAGE_DRAFT_KIND, landingPageDraftList);
const landingPageDraftSender = createDraftSenderKit(LANDING_PAGE_DRAFT_KIND, landingPageDraftSync);

export const {
  getActiveScenarioDraftId: getActiveLandingPageDraftId,
  setActiveScenarioDraftId: setActiveLandingPageDraftId,
  scenarioEditorOpening: landingPageEditorOpening,
} = landingPageDraftList;

export const {
  canSyncDrafts: canSyncLandingPageDrafts,
  deleteScenarioDraftEverywhere: deleteLandingPageDraftEverywhere,
  editedScenarioIds: editedLandingPageIds,
  inProgressAmong: landingPageInProgressAmong,
  keptScenarioDrafts: keptLandingPageDrafts,
  loadScenarioDraftsTab: loadLandingPageDraftsTab,
  loadScenarioEditorOpening: loadLandingPageEditorOpening,
  openingNeedsServer: landingPageOpeningNeedsServer,
  removeEditDraftsEverywhere: removeLandingPageEditDraftsEverywhere,
  resolveInProgress: resolveLandingPageInProgress,
  scenarioDraftsUnavailable: landingPageDraftsUnavailable,
  CONFLICT_NOTICE: LANDING_PAGE_CONFLICT_NOTICE,
} = landingPageDraftSync;

export const { useScenarioDraft: useLandingPageDraft } = createUseDraft(
  LANDING_PAGE_DRAFT_KIND,
  landingPageDraftList,
  landingPageDraftSync,
  landingPageDraftSender
);
