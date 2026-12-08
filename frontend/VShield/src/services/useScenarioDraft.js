/**
 * useScenarioDraft — save/resume for the "Create new scenario" wizard.
 *
 * The wizard keeps its whole form in React state, so leaving the page (or the
 * browser discarding the tab) used to lose everything before Publish. Each
 * scenario being written is saved as its own draft, per user, on the server
 * (scenarioDraftSync.js), so it follows the person to any browser or device:
 *  - every change is written to this browser first (scenarioDraftList.js),
 *    debounced (the rich-text editors change formData on every keystroke) and
 *    flushed when the page unmounts, is hidden or is unloaded, and sent to the
 *    server a few seconds later (scenarioDraftSender.js); the copy here goes
 *    once the server has confirmed that exact content, so offline or with the
 *    server unreachable nothing is lost, and it is sent later;
 *  - coming back, the scenario in progress is offered back ("Continue your
 *    scenario?"), and nothing is written until the author decides, so the
 *    blank form can never overwrite it;
 *  - "Start new" leaves that draft as it is (Scenarios → Drafts) and starts a
 *    new one, like campaigns;
 *  - closing that dialog (✕, Esc, a click outside) means "not now": the blank
 *    form is shown, nothing is filed or saved, and the question comes back at
 *    the author's first change, before anything new is written;
 *  - the question is asked about each draft once (resumePrompt.js): either
 *    answer counts, and only a change to the form asks again (moving between
 *    tabs does not). A draft opened and left untouched is not written again,
 *    so its savedAt stays the same too;
 *  - after a successful publish the draft is removed and saving stops;
 *  - an edit of a saved scenario (Scenarios → Edit) is saved the same way,
 *    recording what it edits (`edit`), from its first actual change;
 *  - should someone else's save of the same draft (another window, another
 *    device) reach the server first, both are kept: this work becomes a new
 *    draft, which the editor carries on with (conflictNotice says so).
 *
 * Which draft the editor opens on is decided before its first render, by
 * loadScenarioEditorOpening() / scenarioEditorOpening() (an explicit
 * ?draft=<id> opens that one directly), so the form can start from it.
 *
 * Only the author's own work is stored; nothing is written to a template or
 * to the scenario being edited until Save.
 * The pure rules (what is stripped, what counts as work) live in scenarioDraft.js.
 */
import { createUseDraft } from './draftKit/useDraft.js';
import { SCENARIO_DRAFT_KIND } from './scenarioDraftKind.js';
import { scenarioDraftList } from './scenarioDraftList.js';
import { scenarioDraftSender } from './scenarioDraftSender.js';
import { scenarioDraftSync } from './scenarioDraftSync.js';

export const {
  useScenarioDraft,
  makeCoverThumbnail,
} = createUseDraft(SCENARIO_DRAFT_KIND, scenarioDraftList, scenarioDraftSync, scenarioDraftSender);
