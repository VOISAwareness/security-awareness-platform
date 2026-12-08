/**
 * scenarioDraftList — the browser half of scenario drafts: every unpublished
 * scenario a person has saved, so "Start new" keeps the one they were on
 * (listed under Scenarios → Drafts), the way campaign drafts stay under
 * Start New Campaign → Drafts.
 *
 * Drafts live on the server (scenarioDraftSync.js), so they follow the person
 * to any browser. Every change is also written here at once, and stays here
 * until the server has confirmed that exact content: what this browser lists
 * is the work not sent yet, so closing the tab or going offline loses nothing.
 *
 * Per signed-in person, in this browser (see draftStore.js):
 *   voisshield_scenario_drafts:<email>        { version: 2, drafts: { [draftId]: draft } }, not sent yet
 *   voisshield_active_scenario_draft:<email>  the draftId they were last working on (in this browser)
 *   voisshield_scenario_draft_revs:<email>    { [draftId]: { rev, saves, at } }, see draftSyncState()
 *   voisshield_scenario_draft_deletes:<email> [draftId, ...] deleted here, the server not told yet
 * Each draft is scenarioDraft.js's shape ({ version, savedAt, activeTab, formData, edit? }).
 * An edit of a saved scenario (Scenarios → Edit) is a draft too, one per
 * scenario: its `edit` names the scenario, and Edit on it again reopens it.
 * The one-draft key used before (voisshield_scenario_draft:<email>) is moved in
 * on first read and becomes the active draft. Like every draft kept before
 * drafts were on the server, it is simply not sent yet (rev 0).
 *
 * Only the author's own work is stored; templates are never written.
 */
import { createDraftList } from './draftKit/draftList.js';
import {
  ACTIVE_SCENARIO_DRAFT_KEY,
  SCENARIO_DRAFT_DELETES_KEY,
  SCENARIO_DRAFT_KIND,
  SCENARIO_DRAFT_REVS_KEY,
  SCENARIO_DRAFTS_KEY,
} from './scenarioDraftKind.js';

export { ACTIVE_SCENARIO_DRAFT_KEY, SCENARIO_DRAFT_DELETES_KEY, SCENARIO_DRAFT_REVS_KEY, SCENARIO_DRAFTS_KEY };

// The scenario editor's instance of the shared kit; scenarioDraftSync.js and
// the others are built on this same one.
export const scenarioDraftList = createDraftList(SCENARIO_DRAFT_KIND);

export const {
  newDraftId,
  listScenarioDrafts,
  getScenarioDraft,
  findEditDraft,
  removeEditDrafts,
  saveScenarioDraft,
  removeScenarioDraft,
  dropSentScenarioDraft,
  getActiveScenarioDraftId,
  setActiveScenarioDraftId,
  draftSyncState,
  setDraftBaseRev,
  recordDraftSave,
  forgetDraftSync,
  pendingDraftDeletes,
  isDeletePending,
  addPendingDelete,
  clearPendingDelete,
  inProgressScenarioDraft,
  scenarioDraftToOffer,
  deferredScenarioDraft,
  decideScenarioEditorOpening,
  scenarioEditorOpening,
} = scenarioDraftList;
