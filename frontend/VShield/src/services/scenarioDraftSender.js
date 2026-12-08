/**
 * scenarioDraftSender — when the scenario editor sends its draft to the server
 * (useScenarioDraft.js wires it to React; scenarioDraftSync.js does the
 * sending). Plain ESM: the API client and the clock are passed in, so
 * `node --test` drives it with fakes.
 *
 * The editor writes every change to this browser at once (scenarioDraftList.js),
 * so nothing is lost meanwhile. The server gets the draft:
 *  - SEND_DEBOUNCE_MS after the last change, and no later than MAX_SEND_WAIT_MS
 *    after the first change not sent yet (someone typing without a pause);
 *  - at once on a step change, on "Save as draft", on leaving the editor, and
 *    as the page closes (a keepalive request, small drafts only: the copy kept
 *    here covers the rest at the next visit);
 *  - never while it holds what the server already has;
 *  - one request at a time: changes made while one is out go after it;
 *  - after a failure not again before RETRY_MS (doubling each time), and not at
 *    all after MAX_SEND_FAILURES, until the editor is opened again.
 */
import { createDraftSenderKit } from './draftKit/draftSender.js';
import { SCENARIO_DRAFT_KIND } from './scenarioDraftKind.js';
import { scenarioDraftSync } from './scenarioDraftSync.js';

export const scenarioDraftSender = createDraftSenderKit(SCENARIO_DRAFT_KIND, scenarioDraftSync);

export const {
  createScenarioDraftSender,
  SEND_DEBOUNCE_MS,
  MAX_SEND_WAIT_MS,
  RETRY_MS,
  MAX_SEND_FAILURES,
} = scenarioDraftSender;
