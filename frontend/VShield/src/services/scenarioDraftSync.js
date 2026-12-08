/**
 * scenarioDraftSync — the server half of scenario drafts: they are kept per
 * person on the server (GET/PUT/DELETE /scenario-drafts), so they follow the
 * person to any browser or device. scenarioDraftList.js is the browser half
 * (the copy of work not sent yet, the pointer, what this browser knows of each
 * draft's server rev); useScenarioDraft.js is the editor's hook.
 *
 * Plain ESM, no React or DOM: the API client is passed in, so `node --test`
 * runs all of this against a fake.
 *
 *  - Sending: a draft is sent with the rev it is based on (baseRev; 0 = never
 *    on the server) and a fresh saveId, recorded here before it goes out. A
 *    409 DRAFT_CONFLICT is settled without dropping either version:
 *      our own save (its answer was lost)         -> saved, at current.rev
 *      an earlier save of ours from this browser  -> sent again on top of it
 *      deleted elsewhere (current null)           -> sent again as new (baseRev 0), same id
 *      someone else's newer save                  -> theirs stays; ours is saved as a NEW
 *                                                    draft id (unless both hold the same)
 *  - Requests for one draft go out one at a time, in order (queueDraftOp), so a
 *    delete never overtakes a save and two saves never race.
 *  - If the API can't be reached (offline, 5xx, 503 BUSY) everything keeps
 *    working from this browser and is sent later. A 404 where the contract
 *    has none means the routes are not deployed yet: nothing more is tried
 *    until the app is loaded again.
 *  - Drafts are kept under the person's email (`owner`, client-asserted like
 *    `viewer` / `actor` elsewhere); without an email they stay in this browser.
 */
import { createDraftSync } from './draftKit/draftSync.js';
import { SCENARIO_DRAFT_KIND } from './scenarioDraftKind.js';
import { scenarioDraftList } from './scenarioDraftList.js';

export const scenarioDraftSync = createDraftSync(SCENARIO_DRAFT_KIND, scenarioDraftList);

export const {
  resetScenarioDraftSync,
  failureKind,
  queueDraftOp,
  allDraftOpsSettled,
  serverSummary,
  draftPutBody,
  fitsKeepalive,
  fetchServerDraft,
  listServerDrafts,
  saveScenarioDraftToServer,
  settleSentCopy,
  deleteScenarioDraftEverywhere,
  mergeScenarioDrafts,
  keptScenarioDrafts,
  inProgressAmong,
  resolveInProgress,
  sendPendingScenarioDrafts,
  loadScenarioDraftsTab,
  editedScenarioIds,
  readScenarioDraftItems,
  removeEditDraftsEverywhere,
  openingNeedsServer,
  loadScenarioEditorOpening,
  KEEPALIVE_MAX_BYTES,
  RECENT_COPY_MS,
  CONFLICT_NOTICE,
  canSyncDrafts,
  scenarioDraftsUnavailable,
  isDraftBusy,
  draftOpsSettled,
  newSaveId,
} = scenarioDraftSync;
