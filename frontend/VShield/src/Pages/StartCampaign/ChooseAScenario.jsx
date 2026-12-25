import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { ExternalLink, ArrowRight, Eye, X } from "lucide-react";
import scenariosJsonData from "../Scenarios/ScenariosData.json";
import { api } from "../../services/api";
import { fullScenario } from "../../services/fullRecord";
import {
  openCampaignDraft,
  parkCampaignDraft,
  useCampaignDraft,
} from "../../services/useCampaignDraft";
import { useCampaigns } from "../../services/useCampaigns";
import { currentActor } from "../../services/identity";
import {
  cardActions,
  scenariosForViewer,
} from "../../services/scenarioOwnership";
import {
  campaignContentVersions,
  markAsked,
  wasAsked,
} from "../../services/resumePrompt";
import {
  BACK_TO_STEP_1,
  DRAFT_KIND,
  IN_WIZARD,
  START_FRESH_ID,
  draftKind,
  draftLabel,
  myCampaignDrafts,
  routeForStep,
  savedStep,
  shouldOfferResume,
  stepName,
  templatePatch,
  templatePick,
} from "../../services/campaignWizard";
import DraftDialog from "../../GlobalComponents/DraftDialog";
import Toast from "../../GlobalComponents/Toast";
import DraftCards from "../../GlobalComponents/DraftCards";
import VisibilityLabel from "../../GlobalComponents/VisibilityLabel";
import { NEUTRAL_DRAFT_THEME } from "../../GlobalComponents/draftTheme";
import ViewTabs from "../../GlobalComponents/ViewTabs";
import ScenarioCardBody from "../../GlobalComponents/ScenarioCardBody";
import chooseAScenarioStartFresh from "../../assets/ChooseAScenarioStartFresh.png";
import draftArt from "../../assets/DraftImages/EmailBodyDraftImage.webp";
import {
  GalleryFilters,
  GallerySearch,
  GallerySortButton,
} from "../../GlobalComponents/GalleryToolbar";
import { sortByCreated, toggleOption } from "../../shared/gallery";
import { TYPE_NAMES } from "../../services/campaignTypes";
import {
  MOTIVATORS,
  TARGET_AUDIENCES,
  namesOf,
} from "../../services/scenarioOptions";
import PageLoading from "../../GlobalComponents/PageLoading";
import { PAGE_SCALE } from "../../shared/SharedStyles";
import { coverImageUrl, useCovers } from "../../services/coverCatalogue";

import Overlay from "../../GlobalComponents/Overlay";
import EmailBodyPreviewModal from "../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal";
// The toolbar: the Scenarios page's search (by ID or title), creation-date
// sort and Filters. A draft card is the size of the template cards beside
// it: at least 260px wide on both tabs (both are 270px tall).
const CARD_MIN_WIDTH = 260;
const SEARCH_MODES = {
  all: [
    { id: "id", label: "Search by ID", placeholder: "Type a scenario ID" },
    {
      id: "title",
      label: "Search by Title",
      placeholder: "Type a scenario title",
    },
  ],
  drafts: [
    { id: "id", label: "Search by ID", placeholder: "Type a campaign ID" },
    {
      id: "title",
      label: "Search by Title",
      placeholder: "Type a campaign title",
    },
  ],
};
// The viewer's own rows (scenarioOwnership.js), for "Created by Me".
const MY_OWNERSHIPS = new Set(["mine", "myCopy", "myRevision"]);
const FILTER_OPTIONS = {
  campaign: TYPE_NAMES,
  motivator: namesOf(MOTIVATORS),
  audience: namesOf(TARGET_AUDIENCES),
  difficulty: ["Low", "Medium", "High"],
};
const NO_FILTERS = {
  campaign: [],
  motivator: [],
  audience: [],
  difficulty: [],
};
const searchMatches = (text, mode, id, title) =>
  !text ||
  String((mode === "id" ? id : title) || "")
    .toLowerCase()
    .includes(text);

// =========================================================================
// 🎛️ SCALE & THEME CONSTANTS (STRICTLY PRESERVED)
// =========================================================================
const VarOverallRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;600;700&display=swap');

  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Montserrat', sans-serif;
    font-weight: 900;
  }
  .font-mono-tech {
    font-family: 'JetBrains Mono', monospace;
  }
  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important; }
`;

// eslint-disable-next-line react-refresh/only-export-components
export const CAMPAIGN_STEPS = [
  {
    id: "scenario",
    step: 1,
    titleLine1: "Choose A",
    titleLine2: "Scenario",
    path: "/start-campaign",
  },
  {
    id: "details",
    step: 2,
    titleLine1: "Details &",
    titleLine2: "Settings",
    path: "/start-campaign/details",
  },
  {
    id: "email",
    step: 3,
    titleLine1: "Campaign",
    titleLine2: "Email",
    path: "/start-campaign/email",
  },
  {
    id: "landing",
    step: 4,
    titleLine1: "Landing",
    titleLine2: "Page",
    path: "/start-campaign/landing-page",
  },
  {
    id: "training",
    step: 5,
    titleLine1: "Add Training",
    titleLine2: "Path",
    path: "/start-campaign/training",
  },
  {
    id: "review",
    step: 6,
    titleLine1: "Review &",
    titleLine2: "Publish",
    path: "/start-campaign/review",
  },
];

// How each kind of card under Drafts differs: a campaign an approver sent
// back says so, with their message, and opens to be fixed and resubmitted; a
// failed send can only be deleted.
const DRAFT_CARD_EXTRAS = {
  [DRAFT_KIND.DRAFT]: () => ({}),
  [DRAFT_KIND.CHANGES]: (c) => ({
    badge: { label: "Changes requested", tone: "amber" },
    note: String(c.rejectionComments || "").trim()
      ? { label: "Approver", text: String(c.rejectionComments).trim() }
      : null,
    continueLabel: "Edit & resubmit",
  }),
  [DRAFT_KIND.FAILED]: () => ({
    badge: { label: "Send failed", tone: "rose" },
    canContinue: false,
  }),
};

// "Start Complete Fresh" goes through the same path as a scenario card.
const START_FRESH = { scenarioId: START_FRESH_ID, scenarioName: "Start Fresh" };

// Difficulty colors exact to canvas design
const DIFFICULTY_THEMES = {
  Low: {
    bgLight: "#CEFBEA",
    bgDark: "#0D271E",
    border: "#A8F5D8",
    borderDark: "#174A37",
    btnBg: "bg-[#B6F5DC] hover:bg-[#A0EFCF] dark:bg-[#12382A]",
    btnBorder: "border-[#73D8B0] dark:border-[#1F5C44]",
    btnText: "text-slate-900 dark:text-emerald-100",
    diffTextColor: "text-[#16A34A] dark:text-[#4ADE80]",
  },
  Medium: {
    bgLight: "#FFEFCE",
    bgDark: "#2E200C",
    border: "#FFE19C",
    borderDark: "#4A3414",
    btnBg: "bg-[#FFE4AC] hover:bg-[#FEDC94] dark:bg-[#402D12]",
    btnBorder: "border-[#F8C86A] dark:border-[#5C411A]",
    btnText: "text-slate-900 dark:text-amber-100",
    diffTextColor: "text-amber-600 dark:text-amber-400",
  },
  High: {
    bgLight: "#ECE8FF",
    bgDark: "#22193E",
    border: "#D8D0FF",
    borderDark: "#392C63",
    btnBg: "bg-[#DDD5FF] hover:bg-[#CDC1FF] dark:bg-[#322359]",
    btnBorder: "border-[#B8A7FF] dark:border-[#4B3B7A]",
    btnText: "text-slate-900 dark:text-purple-100",
    diffTextColor: "text-purple-600 dark:text-purple-400",
  },
};

// =========================================================================
// 🌐 DYNAMIC ASSET & AWS S3 BUCKET RESOLVER
// =========================================================================
// Covers come from the catalogue (services/coverCatalogue.js), the one
// source of truth for them; useCovers() below reads it.
const getScenarioImage = coverImageUrl;

const ChooseAScenario = () => {
  // Read the cover catalogue so coverImageUrl() can resolve the covers
  // these cards show (services/coverCatalogue.js).
  useCovers();

  const navigate = useNavigate();
  const location = useLocation();

  // ============================================================
  // STEPPER NAVIGATION
  // ============================================================

  const CURRENT_STEP_NUMBER = 1;

  const isReviewStep =
    CURRENT_STEP_NUMBER === CAMPAIGN_STEPS.length;

  const handleStepNavigation = (step) => {
    const isCompleted =
      step.step < CURRENT_STEP_NUMBER;

    if (!isReviewStep || !isCompleted) {
      return;
    }

    navigate(step.path, IN_WIZARD);
  };

  const fromWizard = Boolean(location.state?.fromWizard);
  // Back from step 2: still working on the campaign in progress (a template
  // picked here changes it). Arriving any other way, a template starts a new one.
  const editingCampaign = Boolean(location.state?.editingCampaign);
  const userContext = useUserType?.() || {};

  // The wizard draft now lives on the server; `draft` is null until it loads.
  // Writes made before then are safe: flush() waits for the load.
  // Lazy: nothing is saved until a template or Start fresh is picked, so
  // opening this page never leaves an empty draft behind.
  const {
    draft,
    loading,
    error: draftError,
    update,
    flush,
    startNew,
    campaignId,
  } = useCampaignDraft({ lazy: true });

  // ---------------------------------------------------------------------------
  // Create new | Drafts: start a campaign from a template or Start fresh, or
  // carry on with one of this person's unfinished campaigns (as listed under
  // Start New Campaign → Drafts). Same switch as the Scenarios page. Drafts with nothing
  // of the user's in them (hasProgress) are not listed: a blank one left by
  // older versions, or one only opened from a template, which the next
  // template reuses.
  // ---------------------------------------------------------------------------
  // "Save as draft" on a later step lands here on the Drafts tab, saying so.
  const [view, setView] = useState(() =>
    location.state?.view === "drafts" ? "drafts" : "all",
  ); // 'all' | 'drafts'
  const [savedNotice, setSavedNotice] = useState(
    () => location.state?.savedDraft || "",
  );
  // Used once: a reload is an ordinary visit again (and, like the other
  // in-wizard arrivals, browser Back does not ask "Continue your campaign?").
  useEffect(() => {
    if (location.state?.view || location.state?.savedDraft) {
      navigate(location.pathname, { replace: true, ...IN_WIZARD });
    }
  }, [location.state, location.pathname, navigate]);
  const clearSavedNotice = useCallback(() => setSavedNotice(""), []);
  const {
    campaigns: draftCampaigns,
    loading: draftsLoading,
    pendingAction: draftAction,
    remove: removeCampaign,
  } = useCampaigns();
  const [draftsError, setDraftsError] = useState("");
  const actorEmail = currentActor();
  // The one saved most recently first (the one in progress is put first by the cards).
  // Drafts, campaigns an approver sent back for changes, and failed sends.
  const myDrafts = myCampaignDrafts(draftCampaigns, actorEmail);
  // Open a draft on the step it was saved on, as Start New Campaign → Drafts does.
  const continueCampaignDraft = (id) => {
    const camp = myDrafts.find((c) => c.campaignId === id);
    openCampaignDraft(id);
    let route = routeForStep(savedStep(camp));
    if (route === location.pathname) {
      // Saved on this step (Choose a scenario), which is this page, so going
      // "there" would change nothing. With its scenario already chosen it goes
      // on at Details & settings; a draft stays out of Create New, which lists
      // the scenarios to pick from. Without one, its scenario is still to pick.
      if (camp?.scenarioId) {
        route = routeForStep(2);
      } else {
        setSavedNotice("");
        setView("all");
        return;
      }
    }
    navigate(route, IN_WIZARD);
  };

  const deleteCampaignDraft = async (id) => {
    setDraftsError("");
    try {
      await removeCampaign(id);
      // The draft this page was working on is gone: carry on with a fresh,
      // not-yet-saved one (it is created by the next choice).
      if (id === campaignId) await startNew();
    } catch (e) {
      setDraftsError(e?.message || "Could not delete that draft.");
    }
  };

  // Theme check
  const [domIsDark, setDomIsDark] = useState(() => {
    if (typeof document !== "undefined") {
      return document.documentElement.classList.contains("dark");
    }
    return false;
  });

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setDomIsDark(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  const isDark =
    typeof userContext.isDark === "boolean" ? userContext.isDark : domIsDark;

  // Normalise a scenario row for display. Sorted by id because a DynamoDB scan
  // returns no guaranteed order (and the cover-image fallback is index-based).
  const normaliseScenarios = (rows) =>
    [...(rows || [])]
      .sort((a, b) => String(a.scenarioId).localeCompare(String(b.scenarioId)))
      .map((s, idx) => ({
        ...s,
        difficulty: s.difficulty || "Medium",
        CreatedOn: s.CreatedOn || s.createdDate || "2-Jan-26",
        // The row's own date, for the sort ("2-Jan-26" above is display only).
        _createdOn: s.CreatedOn || s.createdDate || "",
        CoverImageID:
          s.CoverImageID || `CovImg-${String(idx + 1).padStart(3, "0")}.png`,
      }));

  // Scenarios come from the API (bundled JSON is only an offline fallback).
  const [scenariosList, setScenariosList] = useState([]);
  // Who is looking, for each card's "Published by" line.
  const [viewer] = useState(() => currentActor());
  const [scenariosLoading, setScenariosLoading] = useState(true);

  // Selected State — back from step 2, seeded from the campaign being worked on
  // once it arrives; otherwise the first scenario once the list has loaded.
  const [selectedScenarioId, setSelectedScenarioId] = useState("");

  // Seed from the draft exactly once. Set the moment the user picks a card too,
  // so a late-arriving draft never overrides a deliberate choice.
  const scenarioSeededRef = useRef(false);

  const pickScenario = (scenarioId) => {
    scenarioSeededRef.current = true;
    setSelectedScenarioId(scenarioId);
  };

  useEffect(() => {
    if (!draft || scenarioSeededRef.current) return;
    scenarioSeededRef.current = true;
    // Same defaulting as before: only a saved scenarioId wins; otherwise the
    // "first scenario in the list" fallback below stands. A campaign that is
    // not being worked on here is not what a template click continues.
    if (editingCampaign && draft.scenarioId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time seed of local state from the async draft
      setSelectedScenarioId(draft.scenarioId);
    }
  }, [draft, editingCampaign]);

  useEffect(() => {
    let active = true;
    const viewer = currentActor();
    // Every scenario the Scenarios gallery lists for this person, published
    // or not (each card says who can see it): their own unpublished ones and
    // unpublished changes too, in place of what they change.
    const apply = (rows) => {
      if (!active) return;
      setScenariosLoading(false);
      const list = normaliseScenarios(scenariosForViewer(rows, viewer));
      setScenariosList(list);
      setSelectedScenarioId((prev) => prev || list[0]?.scenarioId || "");
    };
    api.scenarios
      .list({ viewer })
      .then(apply)
      .catch(async (e) => {
        console.error("Failed to load scenarios", e);
        apply(scenariosJsonData?.scenarios || []);
      });
    return () => {
      active = false;
    };
  }, []);

  // ---------------------------------------------------
  // Toolbar: search, sort (newest first) and filters. Start Fresh is not a
  // template, so it stays first whatever is searched or filtered.
  // ---------------------------------------------------
  const [search, setSearch] = useState("");
  const [searchMode, setSearchMode] = useState("id");
  const [sortDirection, setSortDirection] = useState("desc");
  const [mineOnly, setMineOnly] = useState(false);
  const [unpublishedOnly, setUnpublishedOnly] = useState(false);
  const [filters, setFilters] = useState(NO_FILTERS);
  const searchText = search.trim().toLowerCase();

  const visibleScenarios = useMemo(() => {
    const listed = scenariosList.filter((scenario) => {
      const actions = cardActions(scenario, viewer);
      if (mineOnly && !MY_OWNERSHIPS.has(actions.ownership)) return false;
      if (unpublishedOnly && !actions.publishKind) return false;
      const picked = (key, value) =>
        !filters[key].length || filters[key].includes(value);
      return (
        picked("campaign", scenario.campaignType) &&
        picked("motivator", scenario.motivator) &&
        picked("audience", scenario.targetAudience) &&
        picked("difficulty", scenario.difficulty) &&
        searchMatches(
          searchText,
          searchMode,
          scenario.scenarioId,
          scenario.scenarioName || scenario.title,
        )
      );
    });
    return sortByCreated(listed, {
      dateOf: (scenario) => scenario._createdOn,
      idOf: (scenario) => scenario.scenarioId,
      direction: sortDirection,
    });
  }, [
    scenariosList,
    mineOnly,
    unpublishedOnly,
    filters,
    searchText,
    searchMode,
    sortDirection,
    viewer,
  ]);

  const filterSection = (id, title, accent) => ({
    id,
    title,
    accent,
    options: FILTER_OPTIONS[id],
    selected: filters[id],
    onChange: (option) =>
      setFilters((f) => ({ ...f, [id]: toggleOption(f[id], option) })),
  });

  const [detailModalItem, setDetailModalItem] = useState(null);
  const [previewEmailHtml, setPreviewEmailHtml] = useState(null);

  const findScenario = (scenarioId) =>
    scenariosList.find((s) => s.scenarioId === scenarioId) || null;

  // A draft card takes the colour of the template it came from, and the one
  // draft art the Scenarios Drafts tab shows too.
  const draftItems = myDrafts.map((c) => {
    const step = savedStep(c);
    const fresh = Boolean(c.isStartFresh) || c.scenarioId === START_FRESH_ID;
    const template = fresh ? null : findScenario(c.scenarioId);
    return {
      id: c.campaignId,
      code: c.campaignId,
      title: draftLabel(c),
      description:
        String(c.campaignDescription || "").trim() ||
        (c.scenarioName ? `Template: ${c.scenarioName}` : ""),
      savedAt: c.updatedAt || c.createdAt,
      createdAt: c.createdAt || c.updatedAt,
      step,
      stepCount: 6,
      stepName: stepName(step),
      inProgress: c.campaignId === campaignId,
      busy: draftAction === c.campaignId,
      theme: template
        ? DIFFICULTY_THEMES[template.difficulty] || DIFFICULTY_THEMES.Low
        : NEUTRAL_DRAFT_THEME,
      image: draftArt,
      ...DRAFT_CARD_EXTRAS[draftKind(c)](c),
    };
  });
  // The same search and creation-date sort as the templates.
  const visibleDrafts = sortByCreated(
    draftItems.filter((d) =>
      searchMatches(searchText, searchMode, d.code, d.title),
    ),
    {
      dateOf: (d) => d.createdAt,
      idOf: (d) => d.code,
      direction: sortDirection,
    },
  );

  // Coming back to the wizard from outside it: offer to continue the user's own
  // campaign, left part-way, rather than silently dropping them on step 1.
  // Asked once per campaign: after any answer it is simply a draft (Campaigns
  // -> Drafts), and only a change to its content since then asks again (moving
  // between steps is not a change; see resumePrompt.js). A campaign saved with
  // "Save as draft" or opened from Drafts is never asked about.
  // Closing the question (✕, Esc or a click outside) is "not now": the
  // campaign stays as it is under Drafts and is not asked about again. Picking
  // a template afterwards does not ask either: it starts a new campaign.
  const resumeVersions = useMemo(() => campaignContentVersions(draft), [draft]);
  const draftId = draft?.campaignId || "";
  const askedBefore =
    Boolean(draftId) && wasAsked("campaign", draftId, resumeVersions);
  const offerResume =
    !fromWizard && !loading && shouldOfferResume(draft) && !askedBefore;
  const resumeStep = savedStep(draft);
  const markResumeAnswered = () =>
    markAsked("campaign", draftId, resumeVersions);

  // Asked about before the wizard copied the template's landing page in:
  // remember it as it is now, so a later edit to that page is a change.
  const currentVersion = resumeVersions[0];
  useEffect(() => {
    if (askedBefore) markAsked("campaign", draftId, currentVersion);
  }, [askedBefore, draftId, currentVersion]);

  // Either choice also replaces this history entry with an in-wizard one, so
  // browser Back never asks again.
  const handleContinue = () => {
    markResumeAnswered();
    navigate(routeForStep(resumeStep), { replace: true, ...IN_WIZARD });
  };

  // The saved campaign is left exactly as it is (still a DRAFT, listed under
  // Start New Campaign -> Drafts); this user simply gets a brand-new one.
  const handleStartNew = async () => {
    markResumeAnswered();
    navigate(location.pathname, { replace: true, ...IN_WIZARD });
    pickScenario(scenariosList[0]?.scenarioId || "");
    await startNew();
  };

  // "Not now": nothing is written and the page stays as it is.
  const handleNotNow = () => {
    markResumeAnswered();
    navigate(location.pathname, { replace: true, ...IN_WIZARD });
  };

  // A template the user asked for while the draft already holds their own email,
  // landing page or training edits; confirmed in the "Replace your edits?" dialog.
  const [replaceTarget, setReplaceTarget] = useState(null);
  // A scenario that could not be opened (V3: its email is read when it is
  // picked, so a campaign never copies an empty one).
  const [openError, setOpenError] = useState("");

  // The scenario with its email body and browser page (V3 list rows have
  // none). Start Fresh has nothing to read.
  const withContent = async (scenario) => {
    if (!scenario || scenario.scenarioId === START_FRESH_ID) return scenario;
    try {
      return await fullScenario(scenario);
    } catch (e) {
      console.error(e);
      setOpenError(`Could not open ${scenario.scenarioId}. Try again.`);
      return null;
    }
  };

  // The details view shows the email: read it in full when opened.
  const openDetails = async (scenario, theme) => {
    setDetailModalItem({ ...scenario, _theme: theme });
    const opened = await withContent(scenario);
    if (!opened) {
      setDetailModalItem(null);
      return;
    }
    setDetailModalItem((shown) =>
      shown && shown.scenarioId === scenario.scenarioId ? { ...opened, _theme: theme } : shown,
    );
  };

  const goToDetails = async (fields) => {
    try {
      update({ ...fields, wizardStep: 2 });
      await flush();
    } catch (e) {
      console.error(e);
    }

    if (detailModalItem) setDetailModalItem(null);
    // Browser Back from step 2 lands here as the Back button does: no "Continue
    // your campaign?" question, and still working on this campaign.
    if (!editingCampaign)
      navigate(location.pathname, { replace: true, ...BACK_TO_STEP_1 });
    navigate("/start-campaign/details", IN_WIZARD);
  };

  // Copy the template into the user's own campaign. Templates are read-only
  // here: only the campaign draft is ever written.
  const applyTemplate = (scenario) =>
    goToDetails(
      templatePatch(scenario, draft || {}, findScenario(draft?.scenarioId)),
    );

  // "Use This" / "Let's Go" starts a new campaign from the template; a
  // campaign in progress is left as it is under Drafts. Back from step 2 it
  // changes the campaign being worked on instead: picking its own scenario
  // keeps every edit, and switching to another one replaces the email, landing
  // page and training, so it asks first when the user has changed any of them.
  const handleUseScenario = async (picked) => {
    // Until the draft is known nothing can be compared, so nothing is applied.
    if (!picked || loading) return;
    pickScenario(picked.scenarioId);
    // Its email and pages are copied into the campaign: never from a row
    // without them.
    const scenario = await withContent(picked);
    if (!scenario) return;
    const pick = templatePick({
      editing: editingCampaign,
      draft,
      scenarioId: scenario.scenarioId,
      previous: findScenario(draft?.scenarioId),
    });
    // A campaign in progress that could not be read right now is not
    // continued either: the template still starts a new one.
    const unread = !editingCampaign && !draft && Boolean(draftError);
    if (pick === "new" || unread) {
      parkCampaignDraft(draft);
      await startNew();
      await goToDetails(templatePatch(scenario, {}, null));
      return;
    }
    if (pick === "same") {
      await goToDetails({});
      return;
    }
    if (pick === "confirm") {
      setReplaceTarget(scenario);
      return;
    }
    await applyTemplate(scenario);
  };

  // Start from scratch / Start Fresh (Blank canvas: clears all template defaults)
  const handleStartFresh = () => handleUseScenario(START_FRESH);

  const handleConfirmReplace = async () => {
    const scenario = replaceTarget;
    setReplaceTarget(null);
    await applyTemplate(scenario);
  };

  // Nothing is written; the highlight goes back to the campaign's scenario.
  const handleKeepEdits = () => {
    setReplaceTarget(null);
    pickScenario(draft?.scenarioId || scenariosList[0]?.scenarioId || "");
  };

  return (
    <>
      <style>{VODAFONE_FONT_STYLE}</style>
      {/* "Save as draft" in the editor lands here on Drafts, saying so. */}
      {savedNotice && (
        <Toast
          message={`${savedNotice}. Continue it any time from its card.`}
          type="success"
          title="Saved to Drafts"
          duration={6000}
          onClose={clearSavedNotice}
        />
      )}

      {openError && (
        <Toast message={openError} type="error" title="Not opened" duration={6000} onClose={() => setOpenError("")} />
      )}

      {/* Screen Shell */}
      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-3 h-full overflow-hidden"
      >
        {/* ========================================================================= */}
        {/* ── 1. TOP HEADER BAR: "Start New Campaign"                                */}
        {/* ========================================================================= */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${isDark
            ? "bg-white text-black border-white/10"
            : "bg-[#000000] text-white border-black/10"
            }`}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase">
              Start New Campaign
            </h1>
          </div>
          {/* Create new | Drafts (same switch as the Scenarios page) */}
          <ViewTabs
            variant="header"
            ariaLabel="Start new campaign view"
            isDark={isDark}
            value={view}
            onChange={setView}
            tabs={[
              { id: "all", label: "Create New" },
              { id: "drafts", label: "Drafts", count: draftItems.length },
            ]}
          />
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN CONTAINER WITH DOCKED STEPPER STRIP                            */}
        {/* ========================================================================= */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${isDark
            ? "bg-[#0F1015] border-white/10"
            : "bg-white border-slate-200"
            }`}
        >
          {/* Covered while the view's own data is on its way: the templates and
              this person's draft (Create new), or their saved campaigns (Drafts). */}
          <PageLoading
            show={view === "all" ? scenariosLoading || loading : draftsLoading}
            isDark={isDark}
          />

          {/* ── DOCKED CONTINUOUS STEPPER STRIP ── */}
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none ${isDark
              ? "border-white/10 bg-[#12141A]"
              : "border-slate-200/90 bg-white"
              }`}
          >
            {CAMPAIGN_STEPS.map((step) => {
              const isCurrent =
                step.step === CURRENT_STEP_NUMBER;

              const isCompleted =
                step.step < CURRENT_STEP_NUMBER;

              const canNavigate =
                isReviewStep && isCompleted;

              return (
                <button
                  key={step.id}
                  type="button"
                  disabled={!canNavigate}
                  onClick={() => handleStepNavigation(step)}
                  title={
                    canNavigate
                      ? `Go back to ${step.titleLine1} ${step.titleLine2}`
                      : undefined
                  }
                  className={`flex-1 flex items-center justify-center gap-2.5 px-3 py-3 transition-opacity ${canNavigate
                      ? "cursor-pointer hover:opacity-80"
                      : "cursor-default"
                    } ${isCurrent
                      ? "bg-black dark:bg-white text-white dark:text-black"
                      : isDark
                        ? "opacity-80 text-white"
                        : "opacity-85 text-black"
                    }`}
                >
                  {/* STEP ICON */}
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black flex-shrink-0 ${isCurrent
                        ? "bg-white dark:bg-black text-black dark:text-white"
                        : isCompleted
                          ? "bg-[#8ED973] text-white"
                          : isDark
                            ? "bg-white text-black"
                            : "bg-black text-white"
                      }`}
                  >
                    {isCompleted ? (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    ) : (
                      step.step
                    )}
                  </div>

                  {/* STEP LABEL */}
                  <div className="flex flex-col text-left leading-tight text-[11px] font-bold">
                    <span>{step.titleLine1}</span>
                    <span>{step.titleLine2}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ── TOOLBAR: search, sort and (Create New only) Filters, right-aligned,
              as on the Scenarios page; the Filters panel floats over the cards. */}
          <div className="relative z-30 flex flex-wrap items-center justify-end gap-2.5 flex-shrink-0 px-4 sm:px-3 pt-3">
            <GallerySearch
              value={search}
              onChange={setSearch}
              modes={SEARCH_MODES[view]}
              mode={searchMode}
              onModeChange={setSearchMode}
              isDark={isDark}
            />
            <GallerySortButton
              direction={sortDirection}
              onToggle={() =>
                setSortDirection((d) => (d === "asc" ? "desc" : "asc"))
              }
              isDark={isDark}
            />
            {view === "all" && (
              <GalleryFilters
                isDark={isDark}
                onClearAll={() => {
                  setMineOnly(false);
                  setUnpublishedOnly(false);
                  setFilters(NO_FILTERS);
                }}
                toggles={[
                  {
                    id: "mine",
                    label: "Created by Me",
                    checked: mineOnly,
                    onChange: setMineOnly,
                  },
                  {
                    id: "unpublished",
                    label: "Not Published Yet",
                    checked: unpublishedOnly,
                    onChange: setUnpublishedOnly,
                  },
                ]}
                sections={[
                  filterSection("campaign", "Campaign Type", "#e60000"),
                  filterSection("motivator", "Motivator", "#7C3AED"),
                  filterSection("audience", "Target Audience", "#16A34A"),
                  filterSection("difficulty", "Difficulty", "#F59E0B"),
                ]}
              />
            )}
          </div>

          {/* ── 3. GALLERY CARDS: SQUARISH PROPORTIONS & RESOLVED COVER IMAGE ── */}
          {view === "all" ? (
            <>
              <div
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_MIN_WIDTH}px, 1fr))`,
                }}
                className="vs-view-fade flex-1 min-h-0 overflow-y-auto p-4 sm:p-3 pr-3 mt-1 mb-3 grid gap-4 content-start [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-md"
              >
                {/* 🌟 START FRESH CARD (FIRST IN THE GALLERY) */}
                <div
                  onClick={() => pickScenario(START_FRESH_ID)}
                  className={`relative p-4 rounded-3xl border transition-all duration-150 cursor-pointer flex flex-col justify-between overflow-hidden select-none w-full h-[270px] shadow-2xs hover:shadow-md ${isDark
                    ? "bg-white text-black border-slate-200"
                    : "bg-black text-white border-black/20"
                    } ${selectedScenarioId === START_FRESH_ID ? "ring-1 ring-[#e66565]" : ""}`}
                >
                  {/* Top Bar: "No Template Needed" Badge with Green Dot */}
                  <div className="flex items-center justify-between mb-1.5 z-10">
                    <div
                      className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[9px] font-bold shadow-2xs ${isDark
                        ? "bg-black/95 text-white/90"
                        : "bg-white/95 text-black/90"
                        }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] inline-block flex-shrink-0" />
                      <span>No Template Needed</span>
                    </div>
                  </div>

                  {/* Title & Description */}
                  <div className="flex flex-col gap-1.5 text-left z-10 max-w-[70%]">
                    <h3 className="text-[15px] font-black leading-tight tracking-tight">
                      Start Complete
                      <br />
                      Fresh
                    </h3>

                    <p
                      className={`text-[9.5px] font-medium line-clamp-8 leading-relaxed ${isDark ? "text-black/80" : "text-white/80"
                        }`}
                    >
                      <strong className={isDark ? "text-black" : "text-white"}>
                        Description:{" "}
                      </strong>
                      Start with a completely blank canvas without predefined
                      templates. Design custom phishing lures tailored to your
                      exact security needs. Take full control over sender
                      details, landing pages, and payloads.
                    </p>
                  </div>

                  {/* Bottom Left "Let's Go ->" Button */}
                  <div className="pt-2 z-10 flex items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStartFresh();
                      }}
                      className={`px-3.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs ${isDark
                        ? "bg-black/95 hover:bg-black/90 text-white border-black/20"
                        : "bg-white/95 hover:bg-white/90 text-black border-white/20"
                        }`}
                    >
                      <span>Let's Go</span>
                      <ArrowRight className="w-3 h-3 stroke-[2.5]" />
                    </button>
                  </div>

                  {/* 3D Asset: Attached to walls, cropped ~10% bottom & 10% right */}
                  <div className="absolute -right-[5%] -bottom-[5%] w-[115px] h-[115px] pointer-events-none select-none flex items-center justify-center overflow-hidden">
                    <img
                      src={
                        chooseAScenarioStartFresh ||
                        "/assets/ChooseAScenarioStartFresh.png"
                      }
                      alt="Start Fresh"
                      className="w-full h-full object-contain filter drop-shadow-md"
                      loading="eager"
                      onError={(e) => {
                        if (!e.currentTarget.dataset.retried) {
                          e.currentTarget.dataset.retried = "true";
                          e.currentTarget.src =
                            "/assets/ChooseAScenarioStartFresh.png";
                        }
                      }}
                    />
                  </div>
                </div>

                {/* SCENARIOS LIST */}
                {visibleScenarios.map((scenario) => {
                  const theme =
                    DIFFICULTY_THEMES[scenario.difficulty] ||
                    DIFFICULTY_THEMES.Low;
                  const isSelected = selectedScenarioId === scenario.scenarioId;
                  const resolvedImageSrc = getScenarioImage(
                    scenario.CoverImageID,
                  );
                  const actions = cardActions(scenario, viewer);

                  return (
                    <div
                      key={scenario.scenarioId}
                      onClick={() => pickScenario(scenario.scenarioId)}
                      style={{
                        backgroundColor: isDark ? theme.bgDark : theme.bgLight,
                        borderColor: isSelected
                          ? "#e66565"
                          : isDark
                            ? theme.borderDark
                            : theme.border,
                      }}
                      className={`relative p-4 rounded-3xl border transition-all duration-150 cursor-pointer flex flex-col overflow-hidden select-none w-full h-[270px] shadow-2xs hover:shadow-md ${isSelected ? "ring-1 ring-[#e66565]" : ""
                        }`}
                    >
                      {/* Top Bar: Pill Badge (Left) + who can see it & Expand Button (Right) */}
                      <div className="flex items-center justify-between mb-1.5 z-10">
                        {/* ID Badge with red dot */}
                        <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-bold bg-white/90 dark:bg-black/60 shadow-2xs text-slate-900 dark:text-white">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                          <span className="whitespace-nowrap">
                            {scenario.scenarioId}
                          </span>
                        </div>

                        {/* Who can see it (published: for all) & Expand Button */}
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                          <VisibilityLabel forAll={!actions.publishKind} />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetails(scenario, theme);
                            }}
                            className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                            title="View Full Scenario Details"
                          >
                            <ExternalLink className="w-3.5 h-3.5 stroke-[2.2]" />
                          </button>
                        </div>
                      </div>

                      {/* Title, description, type, who published it: the Scenarios page's card */}
                      <ScenarioCardBody
                        name={scenario.scenarioName}
                        description={scenario.description}
                        type={scenario.campaignType}
                        byline={actions.badge}
                        bylineHint={actions.badgeHint}
                      />

                      {/* Bottom Left "Use This ->" Button */}
                      <div className="mt-auto pt-2 z-10 flex items-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUseScenario(scenario);
                          }}
                          className={`px-3.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs ${theme.btnBg} ${theme.btnBorder} ${theme.btnText}`}
                        >
                          <span>Use This</span>
                          <ArrowRight className="w-3 h-3 stroke-[2.5]" />
                        </button>
                      </div>

                      {/* ── 3D Asset: Attached to walls, cropped ~10% bottom & 10% right ── */}
                      <div className="absolute -right-[10%] -bottom-[10%] w-[135px] h-[135px] pointer-events-none select-none flex items-center justify-center overflow-hidden">
                        {resolvedImageSrc && (
                          <img
                            src={resolvedImageSrc}
                            alt={scenario.scenarioName}
                            className="w-full h-full object-contain filter drop-shadow-md"
                            loading="eager"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            // No right padding here: the cards' own scroll area adds it, so the
            // drafts are exactly as wide as the template cards.
            <div className="vs-view-fade flex-1 min-h-0 flex flex-col p-4 pr-0 sm:p-3 sm:pr-0 mt-1 mb-3">
              {draftsError && (
                <span
                  role="alert"
                  className="mb-2 text-[10px] font-bold text-[#E60000]"
                >
                  {draftsError}
                </span>
              )}
              <DraftCards
                items={visibleDrafts}
                minCardWidth={CARD_MIN_WIDTH}
                loading={draftsLoading}
                isDark={isDark}
                onContinue={continueCampaignDraft}
                onDelete={deleteCampaignDraft}
                emptyText={
                  searchText && draftItems.length
                    ? "No drafts match your search."
                    : "A campaign you start and leave before submitting is kept here."
                }
              />
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* ── 🌟 FULL SCENARIO SPECIFICATIONS MODAL                                 */}
        {/* ========================================================================= */}
        {detailModalItem && (
          <Overlay
            onClose={() => {
              setDetailModalItem(null);
              setPreviewEmailHtml(null);
            }}
            className="bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            {(() => {
              const modalTheme =
                detailModalItem._theme ||
                DIFFICULTY_THEMES[detailModalItem.difficulty] ||
                DIFFICULTY_THEMES.Low;
              const modalImgSrc = getScenarioImage(
                detailModalItem.CoverImageID,
              );

              return (
                <div
                  style={{
                    backgroundColor: isDark
                      ? modalTheme.bgDark
                      : modalTheme.bgLight,
                    borderColor: isDark
                      ? modalTheme.borderDark
                      : modalTheme.border,
                  }}
                  className="w-full max-w-3xl rounded-[18px] border-2 p-6 sm:p-7 relative overflow-hidden shadow-2xl flex flex-col gap-4 text-slate-900 dark:text-white animate-in fade-in zoom-in-95 duration-150 transition-colors"
                >
                  {/* Top Bar: Pill Badge (Left) + Go Back Button (Right) */}
                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-white/90 dark:bg-black/60 shadow-2xs text-slate-900 dark:text-white">
                      <span className="w-2 h-2 rounded-full bg-[#E60000]" />
                      <span>{detailModalItem.scenarioId}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDetailModalItem(null);
                        setPreviewEmailHtml(null);
                      }}
                      className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs uppercase cursor-pointer transition-colors shadow-2xs"
                    >
                      Close
                    </button>
                  </div>

                  {/* Title & Description */}
                  <div className="flex flex-col gap-1">
                    <h3 title={detailModalItem.scenarioName} className="block w-[500px] truncate text-xl font-black tracking-tight text-slate-950 dark:text-white">
                      {detailModalItem.scenarioName}
                    </h3>

                    <p className="w-full max-w-[800px] line-clamp-2 text-[12px] font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                      <strong>
                        Description:{" "}
                      </strong>
                      <span title={detailModalItem.description}>
                        {detailModalItem.description || "NA"}
                      </span>
                    </p>
                    <div className="text-[11px] font-bold text-slate-800 dark:text-slate-300 mt-0.5">
                      Created on: {detailModalItem.CreatedOn}
                    </div>
                  </div>

                  <div className="w-full h-px bg-black/10 dark:bg-white/10" />

                  {/* 2x2 Specifications Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-6 text-[12px] font-medium text-slate-800 dark:text-slate-200">
                    <div>
                      <strong>Campaign Type: </strong>
                      <span>{detailModalItem.campaignType}</span>
                    </div>
                    <div>
                      <strong>Motivator: </strong>
                      <span>{detailModalItem.motivator || "—"}</span>
                    </div>
                    <div>
                      <strong>Target Audience: </strong>
                      <span>{detailModalItem.targetAudience}</span>
                    </div>
                    <div>
                      <strong>Difficulty: </strong>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {detailModalItem.difficulty}
                      </span>
                    </div>
                  </div>

                  {/* Email & Target Users Information Box */}
                  <div className="p-4 rounded-2xl bg-white/50 dark:bg-black/40 border border-black/5 dark:border-white/10 flex flex-col gap-2 relative z-10">
                    <h4 className="text-[13px] font-bold underline text-slate-900 dark:text-white">
                      Email & Target Users Information
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6 text-[11.5px] text-slate-700 dark:text-slate-300 font-medium">
                      <div>
                        <strong>Sender Email Id: </strong>
                        <span className="font-mono-tech">
                          {detailModalItem.senderEmailId}
                        </span>
                      </div>
                      <div>
                        <strong>Landing Page Id: </strong>
                        <span className="font-mono-tech">
                          {detailModalItem.landingPageId || "None"}
                        </span>
                      </div>
                      <div>
                        <strong>Sender Name: </strong>
                        <span className="w-[300px] block truncate" title={detailModalItem.senderName}>{detailModalItem.senderName}</span>
                      </div>
                      <div>
                        <strong>Training Id: </strong>
                        <span className="font-mono-tech">
                          {detailModalItem.trainingId || "None"}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <strong>Email Subject: </strong>
                        <span className="w-[500px] block truncate" title={detailModalItem.emailSubject}>{detailModalItem.emailSubject}</span>
                      </div>
                    </div>

                    {/* Preview Email Body Button */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewEmailHtml({
                            html: detailModalItem.emailBody,
                            theme: modalTheme,
                          })
                        }
                        className="px-3 py-1 rounded-lg bg-white/90 dark:bg-black/60 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-white/15 text-[10.5px] font-bold flex items-center gap-1.5 hover:bg-white shadow-2xs cursor-pointer"
                      >
                        <span>Preview Email Body</span>
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Bottom "Use This ->" Button & Modal Image */}
                  <div className="flex items-center justify-between pt-1 relative">
                    <button
                      type="button"
                      onClick={() => handleUseScenario(detailModalItem)}
                      className={`px-5 py-2 rounded-xl border text-[12px] font-bold transition-all cursor-pointer flex items-center gap-2 shadow-2xs ${modalTheme.btnBg} ${modalTheme.btnBorder} ${modalTheme.btnText} hover:scale-105 active:scale-95 z-10`}
                    >
                      <span>Use This</span>
                      <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                    </button>

                    {/* 3D Visual in Modal Bottom Right */}
                    <div className="absolute -right-[5%] -bottom-[15%] w-44 h-44 pointer-events-none select-none">
                      {modalImgSrc && (
                        <img
                          src={modalImgSrc}
                          alt={detailModalItem.scenarioName}
                          className="w-full h-full object-contain filter drop-shadow-xl"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </Overlay>
        )}

        {/* ========================================================================= */}
        {/* ── 🌟 SIMULATED EMAIL BODY PREVIEW POPUP MODAL                            */}
        {/* ========================================================================= */}
        {previewEmailHtml &&
          (() => {
            const previewTheme =
              (typeof previewEmailHtml === "object" && previewEmailHtml !== null
                ? previewEmailHtml.theme
                : null) ||
              (detailModalItem && detailModalItem._theme) ||
              DIFFICULTY_THEMES[detailModalItem?.difficulty] ||
              DIFFICULTY_THEMES.Low;

            const rawHtml =
              typeof previewEmailHtml === "object" && previewEmailHtml !== null
                ? previewEmailHtml.html
                : previewEmailHtml;

            return (
              <EmailBodyPreviewModal
                open
                variant="client"
                html={rawHtml || ""}
                title="Email Body Preview"
                isDark={isDark}
                theme={previewTheme}
                subject={detailModalItem?.emailSubject || ""}
                senderName={detailModalItem?.senderName || ""}
                senderEmail={detailModalItem?.senderEmailId || ""}
                initialView="pane"
                onClose={() => setPreviewEmailHtml(null)}
              />
            );
          })()}
      </div>

      <DraftDialog
        open={offerResume}
        isDark={isDark}
        title="Continue your campaign?"
        body="You have a campaign in progress. Pick up where you left off, or start a new one. Your saved campaign stays under Start New Campaign → Drafts either way."
        detail={
          <>
            <span className="block">{draftLabel(draft)}</span>
            <span className="block mt-0.5 font-medium opacity-80">
              Saved at step {resumeStep} of 6: {stepName(resumeStep)}
            </span>
          </>
        }
        primaryLabel="Continue"
        onPrimary={handleContinue}
        secondaryLabel="Start new"
        onSecondary={handleStartNew}
        onClose={handleNotNow}
        onDismiss={handleNotNow}
      />

      <DraftDialog
        open={Boolean(replaceTarget)}
        isDark={isDark}
        tone="warning"
        title="Replace your edits?"
        body="Your campaign's email, landing page and training will be replaced by the ones in this template. Your schedule and recipient list stay as they are, and the template itself is not changed."
        detail={
          replaceTarget?.scenarioId === START_FRESH_ID
            ? "Start fresh: blank email, landing page and training"
            : `Template: ${replaceTarget?.scenarioName || replaceTarget?.scenarioId || ""}`
        }
        primaryLabel="Replace with template"
        onPrimary={handleConfirmReplace}
        secondaryLabel="Keep my edits"
        onSecondary={handleKeepEdits}
      />
    </>
  );
};

export default ChooseAScenario;
