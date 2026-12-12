import { useState, useRef, useEffect } from "react";
import { useUserType } from "../../../UserTypeContext/UserTypeContext";
import Toast from "../../../GlobalComponents/Toast";
import ReviewPublishDashboard from "./ReviewPublishTab/ReviewPublishDashboard";
import { api } from "../../../services/api";
import { fullScenario, needsFull } from "../../../services/fullRecord";
import {
  catalogueCoverName,
  landingPageChoice,
  toEditFormData,
  toStoredScenario,
} from "../../../services/scenarioMapper";
import {
  formFingerprint,
  fromDraft,
  reusableCoverKey,
  withUniqueCoverName,
} from "../../../services/scenarioDraft";
import { scenarioEditorOpening } from "../../../services/scenarioDraftList";
import {
  loadScenarioEditorOpening,
  openingNeedsServer,
  readScenarioDraftItems,
} from "../../../services/scenarioDraftSync";
import { useScenarioDraft } from "../../../services/useScenarioDraft";
import { currentActor } from "../../../services/identity";
import {
  canOpenForEdit,
  conflictMessage,
  editContext,
  existingVersionId,
  idLockHint,
  nextScenarioId,
  refreshEdit,
  refreshNotice,
  rowToEdit,
  savedAudience,
  toSavePayload,
} from "../../../services/scenarioOwnership";
import DraftDialog from "../../../GlobalComponents/DraftDialog";
import SaveDraftButton from "../../../GlobalComponents/SaveDraftButton";
import PageLoading from "../../../GlobalComponents/PageLoading";
import initialLandingCatalogues from "../../LandingPageCatalogue/LandingPageCatalogues.json";
import {
  trainingSnapshot,
  useTrainingCatalog,
} from "../../../services/trainingCatalog";
import { coverSnapshot, loadCovers } from "../../../services/coverCatalogue";
import {
  DEFAULT_EMAIL_BODY,
  SCENARIO_DRAFT_DEFAULTS,
} from "../scenarioDraftDefaults";
import AttachOutcomesTab from "./AttachOutcomesTab/AttachOutcomesTab";
import EmailDetailsTab from "./EmailDetailsTab/EmailDetailsTab";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import ScenarioDetailsTab from "./ScenarioDetailsTab/ScenarioDetailsTab";
import { Check, CheckCircle2, AlertTriangle } from "lucide-react";
import {SCENARIO_STEPS} from './ScenarioConstants';
import { PAGE_SCALE } from '../../../shared/SharedStyles';
import { formatDateTime } from '../../../shared/dateTime';
import { simulationProblem } from '../../../services/simulationPages';

// ============================================================
// SCALE / DESIGN VARIABLES
// ============================================================
const VarScenarioScale = 0.94;

const VarOverallScenarioRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Poppins:wght@600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@700;800;900&display=swap');

  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Montserrat', sans-serif;
    font-weight: 900;
  }
  .font-mono-tech {
    font-family: 'JetBrains Mono', monospace;
  }
  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallScenarioRoundednessScale)}px !important; }
`;

const stepIndexFromPath = (path) => {
  const found = SCENARIO_STEPS.findIndex((step) => step.path === path);
  return found >= 0 ? found : null;
};

// ============================================================
// TAB HEADER (Docked Stepper Strip style — matches ChooseAScenario.jsx)
// NOTE: This now renders *inside* the shared white/dark shell in
// NewScenario's main return, so it no longer carries its own
// border/rounded-corner/background — only a bottom divider.
// ============================================================
const ScenarioTabs = ({ activeTab, onTabChange }) => {
  const steps = SCENARIO_STEPS.map((step) =>
    step.id === 3
      ? { ...step, titleLine2: "Save" }
      : step,
  );

  // On Review & Save the whole scenario is on one screen, so the steps behind
  // are the natural way back to whatever needs another look: clicking one goes
  // straight there, rather than BACK three times. Earlier steps keep the old
  // rule -- forward is NEXT, and only once the step is satisfied.
  const canReturnToStep = activeTab === SCENARIO_STEPS.length - 1;

  return (
    <div
      className="
        w-full
        h-12
        flex
        items-stretch
        border-slate-200
        dark:border-white/10
        select-none
      "
    >
      {steps.map((step) => {
        const isCurrent = activeTab === step.id;
        const isCompleted = activeTab > step.id;
        const isReturnable = canReturnToStep && isCompleted;

        return (
          <button
            key={step.id}
            type="button"
            disabled={!isCurrent && !isReturnable}
            title={
              isReturnable
                ? `Back to ${step.titleLine1} ${step.titleLine2}`
                : undefined
            }
            onClick={() => {
              // Going forward is NEXT's job; this only ever moves back, from
              // Review & Save to a step already behind it.
              if (isCurrent || isReturnable) {
                onTabChange(step.id);
              }
            }}
            className={`
              flex-1
              flex
              items-center
              justify-center
              gap-3
              px-4
              py-3
              transition-all

              ${
                isCurrent
                  ? `
                    bg-[#06080D]
                    dark:bg-white
                    text-white
                    dark:text-black
                    shadow-sm
                    cursor-default
                  `
                  : `
                    ${isReturnable ? "cursor-pointer hover:opacity-80" : "cursor-not-allowed"}
                    ${
                      isCompleted
                        ? "dark:bg-white bg-black text-[#8ED973] dark:text-[#74D054]"
                        : ""
                    }
                  `
              }
            `}
          >
            <div
              className={`
                w-6
                h-6
                rounded-full
                flex
                items-center
                justify-center
                text-[11px]
                font-black
                flex-shrink-0
                transition-colors

                ${
                  isCurrent
                    ? "bg-white dark:bg-black text-black dark:text-white"
                    : isCompleted
                      ? "bg-[#8ED973] text-white"
                      : "bg-slate-900 text-white dark:bg-white dark:text-black"
                }
              `}
            >
              {isCompleted && !isCurrent ? (
                <Check className="w-3 h-3 stroke-[3]" />
              ) : (
                step.id + 1
              )}
            </div>

            <div className="flex flex-col text-left leading-tight text-[11px] font-bold tracking-tight">
              <span>{step.titleLine1}</span>
              <span>{step.titleLine2}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
};

// ============================================================
// EDITING A SAVED SCENARIO
// ============================================================
// The wizard's form for a stored scenario, with the cover, landing page and
// training path picked again from the catalogues the wizard offers.
const editPrefill = (row) =>
  toEditFormData(row, {
    coverImages: coverSnapshot(),
    landingPages: initialLandingCatalogues?.landingPages || [],
    trainingPaths: trainingSnapshot().paths,
    trainingQuizzes: trainingSnapshot().quizzes,
  });

// The form an edit opens with. Editing a template (or someone else's shared
// scenario) makes a new scenario: it never carries the original's ID, but the
// next free one when the ids already taken are known (`takenIds`), else none
// yet (see giveCopyItsOwnId).
const editForm = (row, viewer, takenIds = null) => {
  const form = editPrefill(row);
  if (editContext(row, viewer).mode !== "copy") return form;
  return { ...form, scenarioId: takenIds ? nextScenarioId(takenIds) : "" };
};

// The ids an edited version's new ID must not take: every scenario this
// person can see, and their drafts' (another edit may already have one).
async function takenScenarioIds(viewer) {
  const [rows, drafts] = await Promise.all([
    api.scenarios.list({ viewer }).catch(() => []),
    readScenarioDraftItems(api, viewer).catch(() => []),
  ]);
  return [
    ...(Array.isArray(rows) ? rows.map((row) => row?.scenarioId) : []),
    ...drafts.map((item) => item?.summary?.scenarioId),
  ]
    .filter(Boolean)
    .map(String);
}

// An edited version of a template whose form still has the template's ID, or
// none (a draft begun before versions had IDs of their own): the ID to give it.
const needsOwnId = (edit, form) => {
  if (edit?.mode !== "copy") return false;
  const id = String(form?.scenarioId || "").trim();
  return !id || id === String(edit.scenarioId);
};


// Opened by address (a reload before the first change, or a link): the row as
// this person's list holds it, annotated with its ownership. When their
// pending edit stands in for it, that is what they edit, never the original
// again; a template opens as itself (each edit of it is a new version). Only a row their list
// doesn't hold at all is read directly, and only opened if they could see it.
async function loadScenarioToEdit(scenarioId, viewer) {
  const rows = await api.scenarios.list({ viewer }).catch(() => null);
  const listed = rowToEdit(rows, scenarioId, viewer);
  // On V3 a list row has no email: the editor opens the full scenario.
  if (listed) return fullScenario(listed);
  const row = await api.scenarios.get(scenarioId);
  if (!canOpenForEdit(row, viewer))
    throw new Error("it isn't one of the scenarios you can see");
  return row;
}

// An edit checked against the person's list as it is now (an edit draft can
// be days old; see refreshEdit), or null when the list can't be read, in which
// case the edit is saved as it stands.
async function checkEditTarget(edit, viewer) {
  if (!edit) return null;
  const rows = await api.scenarios.list({ viewer }).catch(() => null);
  return Array.isArray(rows) ? refreshEdit(edit, rows, viewer) : null;
}

// ============================================================
// MAIN COMPONENT
// ============================================================
// `opening`: which draft this editor works on (scenarioEditorOpening's
// result), resolved before its first render so the form can start from it
const ScenarioEditor = ({ opening }) => {
  const { isDark } = useUserType?.() || {
    isDark: false,
  };

  // ?draft=<id> (Scenarios → Drafts) opens that draft; ?edit=<scenarioId>
  // (Scenarios → Edit) opens the unfinished edit of that scenario, or starts
  // one; otherwise a new one, with the scenario in progress offered back first
  // unless the author just chose "Start new" or was already asked about it.
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const routeParams = useParams();
  const [viewer] = useState(() => currentActor());
  const [draftOpening] = useState(opening);
  const [openedDraft] = useState(() =>
    draftOpening.resume ? fromDraft(draftOpening.resume) : null,
  );
  // A new edit (nothing saved for it yet): the scenario to edit, handed over by
  // the Scenarios list, or fetched below when the editor was reloaded or linked.
  const [editRequest] = useState(() => {
    const scenarioId = searchParams.get("edit") || "";
    if (!scenarioId || draftOpening.resume) return null;
    const row = location.state?.row;
    const takenIds = Array.isArray(location.state?.takenIds)
      ? location.state.takenIds
      : null;
    return {
      scenarioId,
      row: row && String(row.scenarioId) === scenarioId ? row : null,
      takenIds,
    };
  });
  // The scenario handed over can open at once, unless it is a template whose
  // new version's ID needs the scenario list first (opened by address).
  // On V3 the list's row has no email body or browser page: it is read in
  // full first (below), so the editor never opens, or saves, an empty email.
  const [editRowReady] = useState(
    () =>
      Boolean(editRequest?.row) &&
      !needsFull("scenario", editRequest.row) &&
      (editContext(editRequest.row, viewer).mode !== "copy" ||
        Boolean(editRequest.takenIds)),
  );
  // Which Scenarios tab opened the editor, for BACK on the first step. Read
  // before the address is rewritten (below), which drops the history state.
  const [openedFrom] = useState(() =>
    location.state?.from === "drafts" ? "drafts" : "all",
  );

  const [activeTab, setActiveTab] = useState(
    () => stepIndexFromPath(routeParams.step) ?? (openedDraft?.activeTab ?? 0),
  );
  const [errorMsg, setErrorMsg] = useState("");
  // Kept separate from errorMsg on purpose. A validation hint is transient and
  // self-dismisses; a failed save means nothing was written, so it has to stay
  // on screen until the author dismisses it.
  const [saveError, setSaveError] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishSuccessModal, setPublishSuccessModal] = useState(false);
  // What was just saved, for the success pop-up's "Publish now":
  // { id, kind: 'publish' | 'publishChanges', status: 'idle' | 'busy' | 'done', error }.
  const [savedForPublish, setSavedForPublish] = useState(null);
  // Saved, but the new cover of a copy / revision could not be added after it.
  const [coverWarning, setCoverWarning] = useState("");

  // ==========================================================
  // AUTO DISMISS VALIDATION TOAST
  // ==========================================================
  useEffect(() => {
    if (!errorMsg) {
      return;
    }

    const timer = setTimeout(() => {
      setErrorMsg("");
    }, 4000);

    return () => clearTimeout(timer);
  }, [errorMsg]);

  // ==========================================================
  // FORM DATA
  // ==========================================================
  const [formData, setFormData] = useState(() => ({
    // --------------------------------------------------------
    // Scenario Details
    // --------------------------------------------------------
    scenarioId: "",
    scenarioName: "",
    description: "",
    type: "",
    targetAudience: "",
    motivator: "",
    difficulty: "",

    // --------------------------------------------------------
    // Email Details
    // --------------------------------------------------------
    emailId: "",
    senderName: "",
    emailSubject: "",
    emailBody: DEFAULT_EMAIL_BODY,
    // Optional page 2: the fake browser page an email element can open.
    browserPageHtml: "",
    // --------------------------------------------------------
    // Cover Image
    // --------------------------------------------------------
    coverImageSource: "",
    coverImage: null,
    coverImageName: "",
    coverImagePreview: "",
    // An upload goes to storage as soon as it is chosen (the File itself can't
    // be kept in a saved draft). Its key, the scenario id it was uploaded for,
    // and a small data-URL thumbnail are what the draft keeps instead.
    coverImageKey: "",
    coverImageKeyScenarioId: "",
    coverImageThumbnail: "",
    // Set on resume when an upload never reached storage: the file's name, so
    // the Attach Outcomes step can ask for it again.
    coverImageReattach: "",

    // --------------------------------------------------------
    // Landing Page
    // --------------------------------------------------------
    landingPageSource: "",
    landingPageContent: null,
    landingPagePreviewImage: "",

    coverLandingImageName: "",
    coverLandingPagePreview: "",
    selectedLandingCatalogueImageId: null,

    // Training Path
    trainingSource: "",
    trainingPathId: null,
    trainingPathCode: "",
    trainingPathName: "",
    trainingPathVideos: 0,
    trainingPathDuration: "",
    trainingPathQuestions: 0,
    trainingPathCertificate: false,
    individualTraining: {
      videos: [],
      quiz: null,
      certificate: null,
    },
    selectedTrainingPath: null,
    // --------------------------------------------------------
    // Outcome Details
    // --------------------------------------------------------
    primaryOutcome: "",
    expectedBehaviour: "",
    outcomeDescription: "",
    outcomeRichText: "",
    outcomeSource: "",
    // A draft opened from Scenarios → Drafts.
    ...(openedDraft?.formData || {}),
    // Or the scenario being edited, as the Scenarios list handed it over.
    ...(editRowReady
      ? editForm(editRequest.row, viewer, editRequest.takenIds)
      : {}),
  }));

  // ==========================================================
  // EDIT MODE (Scenarios → Edit)
  // `edit` = { scenarioId, mode, name, ownership, baseline }: what is being
  // edited and how Save stores it (scenarioOwnership.js) — a copy of a template
  // or of someone else's shared scenario, a pending revision of the author's
  // own shared one, or an update of their own. Null for a new scenario.
  // baseline fingerprints the form as it opened, so the edit only becomes a
  // draft (Scenarios → Drafts) once something in it changes.
  // ==========================================================
  const [edit, setEdit] = useState(() => {
    if (openedDraft?.edit) return openedDraft.edit;
    if (!editRowReady) return null;
    return {
      ...editContext(editRequest.row, viewer),
      baseline: formFingerprint(formData),
    };
  });
  const [editLoading, setEditLoading] = useState(() =>
    Boolean(editRequest && !editRowReady),
  );
  // Set when the scenario can't be opened for editing: the editor then shows
  // only that, never a blank "Create new" form a Publish could save as new.
  const [openError, setOpenError] = useState("");
  // What changed about the scenario since this edit began (shared meanwhile,
  // replaced by the person's own version, gone), from refreshEdit.
  const [editNotice, setEditNotice] = useState("");

  // The blank form, kept to lay a fetched scenario over (the form is covered
  // while it loads, so nothing typed can be lost).
  const [blankForm] = useState(formData);
  useEffect(() => {
    if (!editRequest || editRowReady) return undefined;
    let active = true;
    (editRequest.row
      ? fullScenario(editRequest.row)
      : loadScenarioToEdit(editRequest.scenarioId, viewer)
    )
      .then(async (row) => {
        // A template's new version needs the ids already taken for its own.
        const takenIds =
          editContext(row, viewer).mode === "copy"
            ? await takenScenarioIds(viewer)
            : null;
        // The cover catalogue too: editForm matches the stored cover against
        // it to show which one was chosen. Failing to read it only costs the
        // preview — the stored CoverImageID is carried either way.
        await loadCovers().catch(() => []);
        return { row, takenIds };
      })
      .then(({ row, takenIds }) => {
        if (!active) return;
        const next = { ...blankForm, ...editForm(row, viewer, takenIds) };
        setFormData(next);
        setEdit({
          ...editContext(row, viewer),
          baseline: formFingerprint(next),
        });
      })
      .catch((error) => {
        if (active)
          setOpenError(
            `${editRequest.scenarioId}: ${error?.message || "not found"}.`,
          );
      })
      .finally(() => {
        if (active) setEditLoading(false);
      });
    return () => {
      active = false;
    };
  }, [editRequest, editRowReady, blankForm, viewer]);

  // The cover catalogue is read from the API, so a form built synchronously
  // (the Scenarios list handing a row straight over) can be laid out before it
  // has arrived. Name the scenario's cover once it does. Only the fields that
  // say WHICH catalogue cover this is are filled; nothing the author has since
  // chosen is touched, and a form that already shows a cover is left alone.
  useEffect(() => {
    let active = true;
    loadCovers()
      .then((covers) => {
        if (!active || !covers.length) return;
        setFormData((previous) => {
          if (previous.coverImageSource || previous.coverImagePreview) return previous;
          const key = String(previous.CoverImageID || "");
          const match = covers.find((cover) => catalogueCoverName(cover.image) === key);
          if (!match) return previous;
          return {
            ...previous,
            coverImageSource: "catalogue",
            selectedCatalogueImageId: match.id,
            coverImageName: match.title || key,
            coverImagePreview: match.image,
          };
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // A draft of a template's edit begun before versions had IDs of their own
  // still carries the template's ID (or none): it gets its own new one, once
  // the ids already taken are read. One the author typed is never replaced.
  const giveCopyItsOwnId = (originalId) => {
    takenScenarioIds(viewer).then((takenIds) => {
      const id = nextScenarioId(takenIds);
      setFormData((previous) => {
        const current = String(previous.scenarioId || "").trim();
        return !current || current === String(originalId)
          ? { ...previous, scenarioId: id }
          : previous;
      });
    });
  };

  // An edit draft reopened is checked against the list as it is now, so Save
  // uses the right mode (a scenario shared meanwhile takes a pending revision)
  // and the author hears what changed.
  useEffect(() => {
    if (!openedDraft?.edit) return undefined;
    let active = true;
    checkEditTarget(openedDraft.edit, viewer).then((checked) => {
      if (!active || !checked) return;
      setEdit(checked.edit);
      setEditNotice(refreshNotice(checked));
    });
    if (needsOwnId(openedDraft.edit, openedDraft.formData))
      giveCopyItsOwnId(openedDraft.edit.scenarioId);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the draft this editor opened on
  }, [openedDraft, viewer]);

  // ==========================================================
  // DRAFT SAVE / RESUME
  // The form above is saved per user as the author works, so leaving the page
  // (or the browser dropping the tab) no longer loses it. On the next visit a
  // saved draft is offered back before anything is overwritten.
  // ==========================================================
  // The form as this editor opened (blank for a new scenario): what "not now"
  // goes back to when the question came back at the author's first change.
  const [openingForm] = useState(() => formData);
  const scenarioDraft = useScenarioDraft({
    formData,
    activeTab,
    defaults: SCENARIO_DRAFT_DEFAULTS,
    opening: draftOpening,
    edit,
  });

  // Keep the draft in the address (?draft=<id>), so a reload reopens the same
  // scenario. Replacing the history entry also drops a "Start new" flag. An
  // edit keeps ?edit=<scenarioId> too, for a reload before its first change.
  const editingDraftId = scenarioDraft.offer ? "" : scenarioDraft.draftId;
  const editingScenarioId = edit?.scenarioId || editRequest?.scenarioId || "";
  useEffect(() => {
    const stepPath = SCENARIO_STEPS[activeTab]?.path || SCENARIO_STEPS[0].path;
    const nextPathname = `/new-scenario/${stepPath}`;

    const query = {};
    if (editingScenarioId) query.edit = editingScenarioId;
    if (editingDraftId) query.draft = editingDraftId;
    const nextSearch = new URLSearchParams(query).toString();

    const currentSearch = location.search.replace(/^\?/, "");
    if (location.pathname === nextPathname && currentSearch === nextSearch) {
      return;
    }

    navigate(
      {
        pathname: nextPathname,
        search: nextSearch ? `?${nextSearch}` : "",
      },
      { replace: true, state: null },
    );
  }, [
    activeTab,
    editingDraftId,
    editingScenarioId,
    location.pathname,
    location.search,
    navigate,
  ]);
    

  const handleContinueDraft = () => {
    const restored = scenarioDraft.resume();
    if (!restored) {
      return;
    }
    setFormData((previous) => ({
      ...previous,
      ...restored.formData,
    }));
    setActiveTab(restored.activeTab);
    // The scenario in progress may be an unfinished edit: checked as above.
    setEdit(restored.edit || null);
    if (needsOwnId(restored.edit, restored.formData))
      giveCopyItsOwnId(restored.edit.scenarioId);
    checkEditTarget(restored.edit, viewer).then((checked) => {
      if (!checked) return;
      setEdit(checked.edit);
      setEditNotice(refreshNotice(checked));
    });
  };

  // "Start new" keeps the saved draft (Scenarios → Drafts) and carries on with a
  // new one. Closing the dialog (✕, Esc or a click outside) is "not now": the
  // draft stays as it is and the editor shows a blank form; the question comes
  // back at the first change, and closing it then also undoes that change.
  const { startNew: handleStartNewDraft } = scenarioDraft;
  const handleNotNow = () => {
    if (scenarioDraft.offerOnChange) setFormData(openingForm);
    scenarioDraft.notNow();
  };

  const draftOffer = scenarioDraft.offer;
  const offeredEdit = draftOffer?.editing || null;
  const draftSavedAt = draftOffer?.savedAt ? formatDateTime(draftOffer.savedAt) : "";

  // ==========================================================
  // COVER IMAGE UPLOAD
  // Covers are now chosen only from the image catalogue. What follows still
  // publishes a cover uploaded before that (a scenario or draft that carries a
  // stored key, or a File from an older session).
  // ==========================================================
  // The landing page created from the author's own design at publish, kept so a
  // retried publish (say the scenario ID was taken) links it instead of adding
  // a duplicate page to the catalogue.
  const createdLandingRef = useRef(null);

  // Publish reuses an earlier upload when it was made for this scenario id,
  // and only otherwise uploads the File now.
  const resolveUploadedCoverKey = async () => {
    const reusable = reusableCoverKey(formData);
    if (reusable) {
      return reusable;
    }

    if (formData.coverImage) {
      return api.scenarios.uploadCover({
        scenarioId: formData.scenarioId,
        file: withUniqueCoverName(formData.coverImage),
      });
    }

    // Resumed draft whose scenario id changed since the upload: the File is
    // gone, so keep the earlier key rather than drop the cover.
    return formData.coverImageKey || "";
  };

  // ==========================================================
  // TAB NAVIGATION + VALIDATION
  // ==========================================================
  // A phishing email is useless without a trap, and a browser page (page 2)
  // must be reachable from the email and have something to submit. Whatever
  // is wrong gates the NEXT button on the Email step and SAVE/PUBLISH.
  const simulationHint = simulationProblem(formData);
  const emailActionConfigured = !simulationHint;

  // The Next/Publish button stays green and clickable. When an On-Click is
  // still missing, clicking it shows a toast instead of advancing; other
  // problems (an empty browser page, a missing picture) keep their own text.
  const onClickStillMissing = () => {
    if (emailActionConfigured) return false;
    setErrorMsg(/On-Click/i.test(simulationHint) ? "Please configure On click!" : simulationHint);
    return true;
  };

  // Attach Outcomes (tab 2) asks for three things, and a scenario is not
  // ready for Review without all of them: the cover image its card shows, the
  // landing page the target lands on, and the training path assigned
  // afterwards. Each test is the one the step's own preview switches on, so
  // the button agrees with what is on screen rather than with a second idea
  // of "attached".
  const coverAttached = Boolean(
    formData.coverImagePreview || formData.coverImageKey,
  );
  const landingPageAttached = Boolean(
    (formData.landingPageSource === "catalogue" && formData.landingPageContent) ||
      (formData.outcomeSource === "custom" && formData.outcomeRichText),
  );
  const trainingPathAttached = Boolean(
    formData.trainingSource && formData.selectedTrainingPath,
  );

  const outcomesMissing = [
    !coverAttached && "a cover image",
    !landingPageAttached && "a landing page",
    !trainingPathAttached && "a training path",
  ].filter(Boolean);

  // "a cover image and a training path", so the button says what is left.
  const outcomesHint = outcomesMissing.length
    ? `Attach ${outcomesMissing.length > 1
        ? `${outcomesMissing.slice(0, -1).join(", ")} and ${outcomesMissing.at(-1)}`
        : outcomesMissing[0]} to continue`
    : undefined;

  // Why NEXT cannot advance, on the steps that can hold it back. Tab 2 gates
  // the button itself; tabs 1 and 3 keep their existing behaviour, where the
  // button stays clickable and answers with a toast.
  const nextHint =
    activeTab === 2
      ? outcomesHint
      : (activeTab === 1 || activeTab === 3) && !emailActionConfigured
        ? simulationHint
        : undefined;

  const goNext = () => {
    // ========================================================
    // TAB 0 - SCENARIO DETAILS VALIDATION
    // ========================================================
    if (activeTab === 0) {
      if (!formData.scenarioName.trim()) {
        setErrorMsg("Please specify a Scenario Name");
        return;
      }

      if (!formData.scenarioId.trim()) {
        setErrorMsg("Please specify a Scenario Id");
        return;
      }

      if (!formData.description.trim()) {
        setErrorMsg("Please enter a Scenario Description");
        return;
      }

      if (!formData.description.trim()) {
        setErrorMsg("Please enter a Scenario Description");
        return;
      }

      if (!formData.type.trim()) {
        setErrorMsg("Please enter a Scenario Type");
        return;
      }

      if (!formData.targetAudience.trim()) {
        setErrorMsg("Please enter a Scenario Target Audience");
        return;
      }

      if (!formData.motivator.trim()) {
        setErrorMsg("Please enter a Scenario Motivator");
        return;
      }

      if (!formData.difficulty.trim()) {
        setErrorMsg("Please enter a Scenario Difficulty");
        return;
      }

      // ==============================
      // TAB 2 - EMAIL DETAILS
      // ==============================
    }
    if (activeTab === 1) {
      if (!formData.emailId?.trim()) {
        setErrorMsg("Please select an Email ID");
        return;
      }

      if (!formData.senderName?.trim()) {
        setErrorMsg("Please specify a Sender Name");
        return;
      }

      if (!formData.emailSubject?.trim()) {
        setErrorMsg("Please specify an Email Subject");
        return;
      }

      if (!formData.emailBody?.trim()) {
        setErrorMsg("Please specify an Email Body");
        return;
      }

      if (onClickStillMissing()) {
        return;
      }
    }

    // ========================================================
    // TAB 2 - ATTACH OUTCOMES VALIDATION
    // ========================================================
    // The button is disabled while this is true; this is here for anything
    // that advances the step without it.
    if (activeTab === 2 && outcomesHint) {
      setErrorMsg(outcomesHint);
      return;
    }

    // Clear any previous validation error
    setErrorMsg("");

    // Publishing is a side effect, so it must not run inside a state updater.
    // React invokes updaters twice under StrictMode, which sent two POSTs: the
    // first saved the scenario and the second came back 409 as a duplicate id,
    // so a successful publish reported itself as a failure.
    if (activeTab >= 3) {
      if (onClickStillMissing()) {
        return;
      }
      handlePublishScenario();
      return;
    }

    setActiveTab((previous) => previous + 1);
  };

  // "Save as draft": keep the work under Scenarios → Drafts, no longer in
  // progress, and go there.
  const handleSaveAsDraft = () => {
    const parked = scenarioDraft.saveAndPark();
    if (!parked) return;
    const name = parked.editing
      ? `Editing: ${parked.editing.name}`
      : parked.name;
    navigate("/create-scenario", {
      state: { view: "drafts", fromEditor: true, savedDraft: name },
    });
  };

  // BACK on the first step leaves the editor for the Scenarios tab it was
  // opened from. Work so far is already saved (the draft flushes on unmount)
  // and stays under Scenarios → Drafts, so arriving there asks nothing.
  const goBack = () => {
    if (activeTab > 0) {
      setActiveTab((previous) => previous - 1);
      return;
    }
    navigate("/create-scenario", {
      state: { view: openedFrom, fromEditor: true },
    });
  };

  // ==========================================================
// DESIGN NEW LANDING PAGE
// Preserve the current scenario wizard URL and draft ID.
// ==========================================================
const handleDesignNewLandingPage = () => {
  const returnTo = `${location.pathname}${location.search}`;

  navigate("/landing-page-catalogue", {
    state: {
      createNew: true,
      returnToScenario: true,
      returnTo
    }
  });
};

  // ==========================================================
// ATTACH LANDING PAGE CREATED FROM CATALOGUE
// ==========================================================
useEffect(() => {
  const createdLandingPage = location.state?.createdLandingPage;

  if (
    !location.state?.landingPageCreatedFromScenario ||
    !createdLandingPage
  ) {
    return;
  }

  const landingPageId =
    createdLandingPage?.LandingPageID ||
    createdLandingPage?.landingPageId ||
    createdLandingPage?.id ||
    "";

  const landingPageName =
    createdLandingPage?.LandingPageName ||
    createdLandingPage?.landingPageName ||
    createdLandingPage?.name ||
    "";

  const landingPageContent =
    createdLandingPage?.LandingPageContent ||
    createdLandingPage?.landingPageContent ||
    createdLandingPage?.content ||
    "";

  if (!landingPageId || !landingPageContent) {
    console.error(
      "Created landing page is missing its ID or content:",
      createdLandingPage
    );
    return;
  }

  setFormData((previous) => ({
    ...previous,

    landingPageSource: "catalogue",

    landingPageContent,

    selectedLandingCatalogueImageId: landingPageId,

    landingPageId,

    outcomeSource: "",

    outcomeRichText: "",

    coverLandingImageName: landingPageName,

    coverLandingPagePreview: "",

    landingPagePreviewImage: ""
  }));

  // Consume the navigation state so the same landing page
  // is not attached again after a subsequent render or reload.
  navigate(`${location.pathname}${location.search}`, {
    replace: true,
    state: null
  });
}, [
  location.state,
  location.pathname,
  location.search,
  navigate
]);

  // ==========================================================
  // PUBLISH
  // ==========================================================
  // ==========================================================
  // PUBLISH SCENARIO
  // Same functionality as ReviewAndPublishCampaign
  // ==========================================================
  const handlePublishScenario = async () => {
    setIsPublishing(true);
    setErrorMsg("");
    setSaveError("");
    setCoverWarning("");

    try {
      // Link the landing page the author attached. A catalogue pick is linked by
      // its id and never edited (it is a shared template); a page they designed
      // or built is saved as a NEW landing page, rather than discarding their work.
      const landing = landingPageChoice(formData);
      let landingPageId = landing.id || "";
      if (landing.kind === "custom") {
        if (createdLandingRef.current?.html === landing.html) {
          landingPageId = createdLandingRef.current.id;
        } else {
          // A page of the author's own, published at once: the scenario
          // names it, and everyone who uses the scenario must be able to
          // pick it too. Only its author can change it later.
          const page = await api.landingPages.create({
            LandingPageName: `${formData.scenarioName || formData.scenarioId} landing page`,
            LandingPageDescription: `Created with scenario ${formData.scenarioId}.`,
            LandingPageContent: landing.html,
            createdBy: viewer,
          });
          landingPageId = page?.LandingPageID || "";
          if (landingPageId) {
            // Unpublished is still usable by the author; publishing can be retried from the catalogue.
            await api.landingPages.publish(landingPageId, viewer).catch((e) => console.warn("Landing page not published", e));
          }
          if (landingPageId)
            createdLandingRef.current = {
              html: landing.html,
              id: landingPageId,
            };
        }
      }

      if (edit) {
        await saveEdit(landingPageId);
        return;
      }

      let coverImageId = "";
      if (formData.coverImageSource === "upload") {
        coverImageId = await resolveUploadedCoverKey();
      } else if (formData.selectedCatalogueImageId) {
        // The picker stores the chosen cover's URL, and its file name is the
        // key the scenario row carries (CovImg-001.png) — the same name the
        // bundled catalogue's paths produced, so stored rows are unchanged.
        // The catalogue is 50 entries fetched from the API now, so there is
        // no bundled list here to look the id up in.
        coverImageId = catalogueCoverName(formData.coverImagePreview);
      }

      // A new scenario is its author's: a draft only they see until they
      // publish it (client-asserted until sign-in exists; see identity.js).
      const created = await api.scenarios.create({
        ...toStoredScenario(formData, { coverImageId, landingPageId }),
        createdBy: viewer,
      });
      const createdId = String(created?.scenarioId || formData.scenarioId || "");
      setSavedForPublish(
        createdId ? { id: createdId, kind: "publish", status: "idle", error: "" } : null,
      );
      // Published: the saved draft is done with. Cleared now rather than on
      // "Return to Dashboard", so closing the tab here can't offer it back.
      scenarioDraft.clear();
      setPublishSuccessModal(true);
    } catch (error) {
      // Never show the success modal on failure — the author would leave
      // believing the scenario was saved when nothing was written.
      console.error(
        edit
          ? "Failed to save scenario changes:"
          : "Failed to publish scenario:",
        error,
      );
      setSaveError(
        error?.message ||
          (edit
            ? "Could not save your changes. Please try again."
            : "Could not publish the scenario. Please try again."),
      );
    } finally {
      setIsPublishing(false);
    }
  };

  // ==========================================================
  // SAVE CHANGES (edit mode)
  // copy / revision: POST a new scenario the API names (copyOf / revisionOf);
  // update: PUT the author's own row. A new cover for a copy or revision is
  // uploaded under the new row's id once it exists, then saved onto it.
  // ==========================================================
  // The request for `target` ({ scenarioId, mode }), and a new cover still to
  // upload once a copy / revision exists.
  const planEditSave = async (target, landingPageId) => {
    let coverImageId; // undefined keeps the cover the scenario already has
    let newCover = null;
    if (formData.coverImageSource === "upload") {
      if (target.mode === "update") {
        coverImageId = (await resolveUploadedCoverKey()) || undefined;
      } else if (formData.coverImage) {
        newCover = formData.coverImage;
      } else if (formData.coverImageKey) {
        coverImageId = formData.coverImageKey;
      }
    } else if (formData.selectedCatalogueImageId) {
      // As above: the cover's file name comes from the URL the picker stored.
      coverImageId = catalogueCoverName(formData.coverImagePreview) || undefined;
    }
    const request = toSavePayload(formData, {
      mode: target.mode,
      row: { scenarioId: target.scenarioId },
      viewer,
      coverImageId,
      landingPageId,
    });
    return { request, newCover };
  };

  const sendEditRequest = (request) =>
    request.method === "PUT"
      ? api.scenarios.update(request.id, request.body, viewer)
      : api.scenarios.create(request.body);

  // The edit, as the list now has it; null when the list can't be read.
  const recheckEdit = async (target) => {
    const checked = await checkEditTarget(target, viewer);
    if (checked) {
      setEdit(checked.edit);
      setEditNotice(refreshNotice(checked));
    }
    return checked;
  };

  const saveEdit = async (landingPageId) => {
    // The scenario may have changed since this edit began: shared by a sent
    // campaign (saved as a pending revision now), or replaced by the person's
    // own version made elsewhere, or gone (refused, nothing written).
    let target = edit;
    const checked = await recheckEdit(edit);
    if (checked) {
      if (checked.change === "replaced" || checked.change === "gone") {
        throw new Error(refreshNotice(checked));
      }
      target = checked.edit;
    }

    let { request, newCover } = await planEditSave(target, landingPageId);
    let saved;
    try {
      saved = await sendEditRequest(request);
    } catch (error) {
      // They already have their own version of it, which may hold changes of
      // its own: this edit is never written over it.
      const existingId = existingVersionId(request, error);
      if (existingId) {
        setEditNotice(conflictMessage(existingId));
        throw new Error(conflictMessage(existingId), { cause: error });
      }
      // Shared since the check above (a PUT the API refuses with 409): save
      // it as a pending revision instead, and say so.
      if (request.method !== "PUT" || error?.status !== 409) throw error;
      const again = await recheckEdit(target);
      if (again?.change !== "nowShared") throw error;
      target = again.edit;
      ({ request, newCover } = await planEditSave(target, landingPageId));
      saved = await sendEditRequest(request);
    }
    // Saved: the edit draft is done with.
    scenarioDraft.clear();

    const savedId =
      request.method === "PUT" ? request.id : String(saved?.scenarioId || "");
    if (newCover && savedId) {
      try {
        const key = await api.scenarios.uploadCover({
          scenarioId: savedId,
          file: withUniqueCoverName(newCover),
        });
        await api.scenarios.update(savedId, { CoverImageID: key }, viewer);
      } catch (error) {
        console.error("Saved, but the new cover was not:", error);
        setCoverWarning(
          `The new cover image couldn't be added (${error?.message || "upload failed"}). Edit your version to add it again.`,
        );
      }
    }
    // Saved as unpublished changes to a published scenario, or as a draft.
    const changes = target.mode === "revision" || target.ownership === "myRevision";
    setSavedForPublish(
      savedId
        ? { id: savedId, kind: changes ? "publishChanges" : "publish", status: "idle", error: "" }
        : null,
    );
    setPublishSuccessModal(true);
  };

  // "Publish now" in the success pop-up: the draft for everyone, or the
  // unpublished changes live (the revision's own id).
  const publishSaved = async () => {
    if (!savedForPublish || savedForPublish.status === "busy") return;
    setSavedForPublish((saved) => ({ ...saved, status: "busy", error: "" }));
    try {
      await api.scenarios.publish(savedForPublish.id, viewer);
      setSavedForPublish((saved) => ({ ...saved, status: "done" }));
    } catch (error) {
      setSavedForPublish((saved) => ({
        ...saved,
        status: "idle",
        error: `Saved, but not published: ${error?.message || "please try again"}. You can publish it from its card.`,
      }));
    }
  };

  return (
    <>
      {/* ====================================================
    PUBLISH SUCCESS MODAL
==================================================== */}
      {publishSuccessModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="
      fixed
      inset-0
      z-[2147483647]
      bg-black/85
      backdrop-blur-md
      flex
      items-center
      justify-center
      p-6
      animate-in
      fade-in
      duration-200
    "
          >
            <div
              className="
        w-full
        max-w-md
        bg-white
        dark:bg-[#181A20]
        rounded-3xl
        p-6
        text-center
        flex
        flex-col
        items-center
        gap-4
        shadow-2xl
        border
        border-white/20
        animate-in
        zoom-in-95
        duration-200
      "
            >
              {/* Success Icon */}
              <div
                className="
          w-16
          h-16
          rounded-full
          bg-emerald-100
          dark:bg-emerald-950/60
          text-emerald-600
          dark:text-emerald-400
          flex
          items-center
          justify-center
          shadow-inner
        "
              >
                <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
              </div>

              {/* Message */}
              <div>
                <h3
                  className="
            text-xl
            font-voda
            font-bold
            text-slate-900
            dark:text-white
            tracking-tight
          "
                >
                  {edit ? "Saved" : "Saved as a draft"}
                </h3>

                {edit?.mode === "copy" ? (
                  // A template's edit: saved as a scenario of its own, beside it.
                  <p
                    className="
              text-xs
              text-slate-600
              dark:text-slate-300
              mt-1
              leading-relaxed
            "
                  >
                    <strong>
                      "{formData.scenarioName || edit.name || "Your version"}"
                    </strong>{" "}
                    is saved as a new scenario
                    {formData.scenarioId ? (
                      <strong>{` ${formData.scenarioId}`}</strong>
                    ) : null}
                    , listed under Scenarios. The original stays as it is.{" "}
                    {savedAudience(edit)}
                  </p>
                ) : edit ? (
                  <p
                    className="
              text-xs
              text-slate-600
              dark:text-slate-300
              mt-1
              leading-relaxed
            "
                  >
                    Your changes to
                    <strong>
                      {" "}
                      "{formData.scenarioName || edit.name || "this scenario"}"
                    </strong>{" "}
                    are saved. {savedAudience(edit)}
                  </p>
                ) : (
                  <p
                    className="
            text-xs
            text-slate-600
            dark:text-slate-300
            mt-1
            leading-relaxed
          "
                  >
                    <strong>
                      "{formData.scenarioName || "New Scenario"}"
                    </strong>{" "}
                    is saved. Only you see it until you publish it.
                  </p>
                )}
                {editNotice && (
                  <p className="mt-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300 leading-snug">
                    {editNotice}
                  </p>
                )}
                {coverWarning && (
                  <p
                    role="alert"
                    className="mt-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300 leading-snug"
                  >
                    {coverWarning}
                  </p>
                )}
              </div>

              {/* Publish now: the draft for everyone, or the changes live */}
              {savedForPublish && savedForPublish.status !== "done" && (
                <button
                  type="button"
                  onClick={publishSaved}
                  disabled={savedForPublish.status === "busy"}
                  className="w-full py-2.5 rounded-xl bg-[#8ED973] hover:bg-[#7DC862] text-white font-voda font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {savedForPublish.status === "busy"
                    ? "Publishing…"
                    : savedForPublish.kind === "publishChanges"
                      ? "Publish changes now"
                      : "Publish now"}
                </button>
              )}
              {savedForPublish?.status === "done" && (
                <p role="status" className="text-[11px] font-semibold text-[#17794a] dark:text-[#5ccb90] leading-snug">
                  {savedForPublish.kind === "publishChanges"
                    ? "Published: everyone now sees your changes."
                    : "Published: everyone can now see it and use it in campaigns."}
                </p>
              )}
              {savedForPublish?.error && (
                <p role="alert" className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 leading-snug">
                  {savedForPublish.error}
                </p>
              )}

              {/* Return Button */}
              <button
                type="button"
                onClick={() => {
                  // The scenario draft was already cleared when the publish succeeded.
                  setPublishSuccessModal(false);

                  navigate("/create-scenario");
                }}
                className="
            w-full
            py-2.5
            rounded-xl
            bg-[#8ED973]
            hover:bg-[#7ec963]
            text-white
            font-voda
            font-bold
            text-xs
            uppercase
            tracking-wider
            shadow-md
            transition-all
            cursor-pointer
          "
              >
                Return to Dashboard
              </button>
            </div>
          </div>,
          document.body,
        )}
      {/* ====================================================
          RESUME A SAVED DRAFT
      ==================================================== */}
      <DraftDialog
        open={Boolean(draftOffer)}
        isDark={isDark}
        title={
          offeredEdit
            ? `Continue editing ${offeredEdit.name}?`
            : "Continue your scenario?"
        }
        body={`${
          scenarioDraft.offerOnChange
            ? `You still have ${offeredEdit ? "unsaved changes to this scenario" : "a scenario in progress"}. Continue it, or start a new scenario with what you just entered. Your saved work stays under Scenarios → Drafts either way.`
            : offeredEdit
              ? "You have unsaved changes to this scenario. Pick up where you left off, or start a new scenario. Your changes stay under Scenarios → Drafts either way."
              : "You have a scenario in progress. Pick up where you left off, or start a new one. Your saved scenario stays under Scenarios → Drafts either way."
        }${
          draftOffer?.needsCoverReattach
            ? " Its uploaded cover image could not be kept and will need to be attached again."
            : ""
        }`}
        detail={
          draftOffer ? (
            <>
              <span className="block">{draftOffer.name}</span>
              <span className="block mt-0.5 font-medium opacity-80">
                Saved at step {draftOffer.step} of {draftOffer.stepCount}:{" "}
                {draftOffer.stepName}
                {draftSavedAt ? ` · ${draftSavedAt}` : ""}
              </span>
            </>
          ) : null
        }
        primaryLabel="Continue"
        onPrimary={handleContinueDraft}
        secondaryLabel="Start new"
        onSecondary={handleStartNewDraft}
        onClose={handleNotNow}
        onDismiss={handleNotNow}
      />
      <style>{VODAFONE_FONT_STYLE}</style>
      {/* ====================================================
    TOP-RIGHT VALIDATION TOAST
==================================================== */}
      {(saveError || errorMsg) && (
        <Toast
          message={saveError || errorMsg}
          type="error"
          title={saveError ? "Scenario Not Saved" : "Input Required"}
          onClose={() => {
            setErrorMsg("");
            setSaveError("");
          }}
        />
      )}
      {/* This work was kept as a draft of its own: someone else's save of the
          same draft (another window or device) reached the server first.
          Waits while an error toast is showing, as both sit in the same spot. */}
      {scenarioDraft.conflictNotice && !(saveError || errorMsg) && (
        <Toast
          message={scenarioDraft.conflictNotice}
          type="warning"
          title="Saved as a separate draft"
          duration={8000}
          onClose={scenarioDraft.dismissConflictNotice}
        />
      )}
      <div
        style={{
          zoom: VarScenarioScale,
        }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-full overflow-hidden"
      >
        {/* ====================================================
            PAGE HEADER
        ==================================================== */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <h1 className="text-[13.5px] font-bold tracking-tight uppercase whitespace-nowrap">
            {edit || editRequest ? "EDIT SCENARIO" : "CREATE NEW SCENARIO"}
          </h1>
        </div>

        {/* What changed about the scenario since this edit began. */}
        {edit && editNotice && (
          <div
            role="status"
            className="w-full px-4 py-2 rounded-xl border text-[11px] font-semibold leading-snug bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:border-amber-500/25"
          >
            {editNotice}
          </div>
        )}

        {/* ====================================================
            TABS + CONTENT — unified white/dark shell
            (matches DetailsAndSettings.jsx's single continuous card:
            docked stepper strip at top, content padded below,
            same background throughout, no seam/double border)
        ==================================================== */}
        <div
          className={`
            relative
            w-full
            rounded-2xl
            border
            overflow-hidden
            shadow-xs

            ${
              isDark
                ? "bg-[#0F1015] border-white/10"
                : "bg-white border-slate-200"
            }
          `}
        >
          {/* The scenario to edit is on its way from the server. */}
          <PageLoading show={editLoading} isDark={isDark} />

          {openError ? (
            // Not openable: say so, with the way back. The wizard is not
            // shown, so nothing here can be published as a new scenario.
            <div
              role="alert"
              className="w-full min-h-[400px] flex flex-col items-center justify-center gap-2 p-8 text-center"
            >
              <AlertTriangle
                className="w-8 h-8 text-[#E60000]"
                strokeWidth={2.2}
              />
              <h2
                className={`text-[15px] font-bold font-voda tracking-tight ${isDark ? "text-white" : "text-slate-900"}`}
              >
                This scenario can't be opened for editing
              </h2>
              <p
                className={`max-w-md text-[11.5px] font-medium ${isDark ? "text-slate-300" : "text-slate-600"}`}
              >
                {openError}
              </p>
              <button
                type="button"
                onClick={() =>
                  navigate("/create-scenario", {
                    state: { view: openedFrom, fromEditor: true },
                  })
                }
                className="mt-2 h-8 px-4 rounded-lg text-[11px] font-bold uppercase tracking-wide cursor-pointer bg-[#06080D] text-white hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-slate-200"
              >
                Back to Scenarios
              </button>
            </div>
          ) : (
            <>
              <ScenarioTabs
                activeTab={activeTab}
                onTabChange={setActiveTab}
              />

              <div
                className="
              w-full
              min-h-[400px]
              flex
              flex-col
              p-4
              sm:p-5
            "
              >
                {/* Scenario Details */}
                {activeTab === 0 && (
                  <ScenarioDetailsTab
                    formData={formData}
                    setFormData={setFormData}
                    setErrorMsg={setErrorMsg}
                    idLockedHint={edit ? idLockHint(edit) : ""}
                  />
                )}

                {/* Email Details */}
                {activeTab === 1 && (
                  <EmailDetailsTab
                    formData={formData}
                    setFormData={setFormData}
                    goNext={goNext}
                    goBack={goBack}
                    setErrorMsg={setErrorMsg}
                  />
                )}

                {/* Attach Outcomes */}
                {activeTab === 2 && (
                  <AttachOutcomesTab
  formData={formData}
  setFormData={setFormData}
  goNext={goNext}
  goBack={goBack}
  onDesignNewLandingPage={handleDesignNewLandingPage}
/>
                )}

                {/* Review & Save */}
                {activeTab === 3 && (
                  <ReviewPublishDashboard
                    formData={formData}
                    goNext={goNext}
                    goBack={goBack}
                  />
                )}

                {/* ====================================================
    NAVIGATION BUTTONS
    SAME DESIGN AS DetailsAndSettings
==================================================== */}
                <div
                  className="
    w-full
    flex
    items-center
    justify-end
    gap-2.5
    mt-auto
    pt-2
    border-black/5
    dark:border-white/10
  "
                >
                  <SaveDraftButton
                    onClick={handleSaveAsDraft}
                    disabled={!scenarioDraft.canSave}
                    title={
                      scenarioDraft.canSave
                        ? "Save and finish later from Scenarios → Drafts"
                        : "Nothing to save yet"
                    }
                  />

                  {/* BACK */}
                  <button
                    type="button"
                    onClick={goBack}
                    title={
                      activeTab === 0 ? "Back to Scenarios" : "Previous step"
                    }
                    className={`
      w-[90px]
      h-[24px]
      rounded-3xl
      font-voda
      font-bold
      text-[10px]
      uppercase
      transition-all
      shadow-xs
      flex
      items-center
      justify-center

      bg-[#000000]
      dark:bg-[#ffffff]
      hover:bg-black/80
      dark:hover:bg-white/80
      text-white
      dark:text-black
      cursor-pointer
    `}
                  >
                    BACK
                  </button>

                  {/* NEXT / PUBLISH */}
                  <button
                    type="button"
                    onClick={goNext}
                    disabled={
                      (activeTab === 3 && isPublishing) ||
                      (activeTab === 2 && Boolean(outcomesHint))
                    }
                    title={nextHint}
                    className={`
    ${edit && activeTab === 3 ? "min-w-[90px] px-3" : "w-[90px]"}
    h-[24px]
    rounded-3xl
    bg-[#8ED973]
    hover:bg-[#7ec963]
    text-white
    font-voda
    font-bold
    text-[10px]
    uppercase
    tracking-wider
    shadow-sm
    transition-all
    cursor-pointer
    hover:scale-[1.02]
    active:scale-95
    flex
    items-center
    justify-center
    disabled:opacity-50
    disabled:cursor-not-allowed
  `}
                  >
                    {activeTab === 3
                      ? isPublishing
                        ? "SAVING..."
                        : edit
                          ? "SAVE CHANGES"
                          : "SAVE"
                      : "NEXT"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* ====================================================
            NAVIGATION BUTTONS
        ==================================================== */}
      </div>
    </>
  );
};

// The editor's frame while the draft it opens on is read from the server.
const OpeningLoading = ({ isDark, editing }) => (
  <div
    style={{ zoom: PAGE_SCALE }}
    className="w-full max-w-[2560px] mx-auto p-3 sm:p-3 -mt-3 select-none font-sans flex flex-col gap-3"
  >
    <div
      className={`w-full h-[38px] px-5 rounded-xl border flex items-center shadow-sm ${
        isDark
          ? "bg-white text-[#0B1121] border-slate-200"
          : "bg-[#06080D] text-white border-black/10"
      }`}
    >
      <h1 className="text-[13.5px] font-bold tracking-tight uppercase whitespace-nowrap">
        {editing ? "EDIT SCENARIO" : "CREATE NEW SCENARIO"}
      </h1>
    </div>
    <div
      className={`relative w-full min-h-[420px] rounded-2xl border overflow-hidden shadow-xs ${
        isDark ? "bg-[#0F1015] border-white/10" : "bg-white border-slate-200"
      }`}
    >
      <PageLoading show isDark={isDark} />
    </div>
  </div>
);

// ============================================================
// WHICH DRAFT THE EDITOR OPENS ON
// Drafts are kept on the server (scenarioDraftSync.js), so the draft to open
// may have to be read first. When this browser holds all it takes (a copy of
// the draft, or nothing to offer back) the editor opens at once; otherwise a
// short loading state shows while it is read. Either way the editor starts
// from the resolved opening, as before.
// ============================================================
const CreateNewScenario = () => {
  const { isDark } = useUserType?.() || {
    isDark: false,
  };
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [request] = useState(() => ({
    requestedId: searchParams.get("draft") || "",
    startFresh: Boolean(location.state?.startFresh),
    editId: searchParams.get("edit") || "",
    editChecked: Boolean(location.state?.editChecked),
    defaults: SCENARIO_DRAFT_DEFAULTS,
  }));
  const [actor] = useState(() => currentActor());
  // Editing picks the scenario's training path from the catalogue, so the
  // editor opens once the catalogue is read (or failed to load).
  const { loading: trainingLoading } = useTrainingCatalog();
  const [opening, setOpening] = useState(() =>
    openingNeedsServer(request, actor)
      ? null
      : scenarioEditorOpening(request, actor),
  );

  useEffect(() => {
    if (opening) return undefined;
    let active = true;
    loadScenarioEditorOpening(request, actor, api).then((resolved) => {
      if (active) setOpening(resolved);
    });
    return () => {
      active = false;
    };
  }, [opening, request, actor]);

  if (!opening || trainingLoading)
    return <OpeningLoading isDark={isDark} editing={Boolean(request.editId)} />;
  return <ScenarioEditor opening={opening} />;
};

export default CreateNewScenario;