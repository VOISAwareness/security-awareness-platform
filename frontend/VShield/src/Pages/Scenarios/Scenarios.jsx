import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import {
  Plus,
  Pencil,
  RotateCcw,
  Copy,
  Globe,
  Trash2,
  X,
  ExternalLink,
  Eye,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { useUserType } from "../../UserTypeContext/UserTypeContext";
import Toast from "../../GlobalComponents/Toast";
import scenarioData from "./ScenariosData.json";
import { api } from "../../services/api";
import { fullScenario } from "../../services/fullRecord";
import { currentActor } from "../../services/identity";
import {
  DELETE_KINDS,
  PUBLISH_KINDS,
  cardActions,
  clonePayload,
  scenariosForViewer,
} from "../../services/scenarioOwnership";
import { TYPE_NAMES } from "../../services/campaignTypes";
import {
  MOTIVATORS,
  TARGET_AUDIENCES,
  namesOf,
} from "../../services/scenarioOptions";
import DraftDialog from "../../GlobalComponents/DraftDialog";
import { setActiveScenarioDraftId } from "../../services/scenarioDraftList";
import {
  canSyncDrafts,
  deleteScenarioDraftEverywhere,
  editedScenarioIds,
  inProgressAmong,
  keptScenarioDrafts,
  loadScenarioDraftsTab,
  removeEditDraftsEverywhere,
  resolveInProgress,
  scenarioDraftsUnavailable,
} from "../../services/scenarioDraftSync";
import { markAsked, wasAsked } from "../../services/resumePrompt";
import DraftCards from "../../GlobalComponents/DraftCards";
import VisibilityLabel from "../../GlobalComponents/VisibilityLabel";
import draftArt from "../../assets/DraftImages/EmailBodyDraftImage.webp";
import ScenarioCardBody from "../../GlobalComponents/ScenarioCardBody";
import ViewTabs from "../../GlobalComponents/ViewTabs";
import {
  GalleryFilters,
  GallerySearch,
  GallerySortButton,
} from "../../GlobalComponents/GalleryToolbar";
import {
  draftCreatedAt,
  sortByCreated,
  toggleOption,
} from "../../shared/gallery";
import { SCENARIO_DRAFT_DEFAULTS } from "./scenarioDraftDefaults";
import PageLoading from "../../GlobalComponents/PageLoading";
import { PAGE_SCALE } from "../../shared/SharedStyles";
import { coverImageUrl, useCovers } from "../../services/coverCatalogue";

import Overlay from "../../GlobalComponents/Overlay";
import EmailBodyPreviewModal from "../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal";
// Covers come from the catalogue (services/coverCatalogue.js), the one
// source of truth for them; useCovers() below reads it.
const getScenarioImage = coverImageUrl;

// Same palette used in ChooseAScenario
const DIFFICULTY_THEMES = {
  Low: {
    bgLight: "#CEFBEA",
    bgDark: "#0D271E",
    border: "#A8F5D8",
    borderDark: "#174A37",
    btnBg: "bg-[#B6F5DC] hover:bg-[#A0EFCF] dark:bg-[#12382A]",
    btnBorder: "border-[#73D8B0] dark:border-[#1F5C44]",
    btnText: "text-slate-900 dark:text-emerald-100",
    accent: "#16A34A",
  },
  Medium: {
    bgLight: "#FFEFCE",
    bgDark: "#2E200C",
    border: "#FFE19C",
    borderDark: "#4A3414",
    btnBg: "bg-[#FFE4AC] hover:bg-[#FEDC94] dark:bg-[#402D12]",
    btnBorder: "border-[#F8C86A] dark:border-[#5C411A]",
    btnText: "text-slate-900 dark:text-amber-100",
    accent: "#D97706",
  },
  High: {
    bgLight: "#ECE8FF",
    bgDark: "#22193E",
    border: "#D8D0FF",
    borderDark: "#392C63",
    btnBg: "bg-[#DDD5FF] hover:bg-[#CDC1FF] dark:bg-[#322359]",
    btnBorder: "border-[#B8A7FF] dark:border-[#4B3B7A]",
    btnText: "text-slate-900 dark:text-purple-100",
    accent: "#7C3AED",
  },
};

// Order the themes rotate through by card position, so neighboring cards
// never land on the same background even if they share an intensityColor
const THEME_CYCLE = ["Low", "Medium", "High"];

// Intensity dot color map (for the small dot on the card, independent of the theme)
const INTENSITY_COLORS = {
  yellow: "#f5b942",
  red: "#e60000",
  green: "#22c55e",
};

// =========================================================================
// 🎛️ SCALE CONTROL VARIABLES
// =========================================================================
const VarOverallRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Poppins:wght@600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@700;800;900&display=swap');
  
  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Vodafone', 'Montserrat', 'Plus Jakarta Sans', sans-serif;
    font-weight: 900;
  }

  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important; }
`;

// -----------------------------------------------------
// Filter Data
// -----------------------------------------------------

// The app's one list of campaign types (services/campaignTypes.js).
const campaignTypes = TYPE_NAMES;

// The motivators and target audiences, from the same lists the builder
// offers (services/scenarioOptions.js), so a filter finds what was saved.
const emotions = namesOf(MOTIVATORS);

const targetAudiences = namesOf(TARGET_AUDIENCES);

// The viewer's own rows (scenarioOwnership.js), for "Created by Me".
const MY_OWNERSHIPS = new Set(["mine", "myCopy", "myRevision"]);

// The levels a scenario is given (a scenario without one shows as Medium).
const difficulties = ["Low", "Medium", "High"];

// The narrowest a card may be; both tabs use it, so a draft card is the size
// of the scenario cards beside it (both are 270px tall).
const SCENARIO_CARD_MIN_WIDTH = 240;

// Search by ID first: people mostly look a scenario up by its SC- number.
const SEARCH_MODES = [
  { id: "id", label: "Search by ID", placeholder: "Type a scenario ID" },
  {
    id: "title",
    label: "Search by Title",
    placeholder: "Type a scenario title",
  },
];

// =====================================================
// Main Scenario Page
// =====================================================

const Scenarios = () => {
  // Read the cover catalogue so coverImageUrl() can resolve the covers
  // these cards show (services/coverCatalogue.js).
  useCovers();

  const [search, setSearch] = useState("");

  const [selectedCampaignTypes, setSelectedCampaignTypes] = useState([]);
  const [selectedEmotions, setSelectedEmotions] = useState([]);
  const [selectedAudiences, setSelectedAudiences] = useState([]);
  const [selectedDifficulties, setSelectedDifficulties] = useState([]);
  const [mineOnly, setMineOnly] = useState(false);
  const [unpublishedOnly, setUnpublishedOnly] = useState(false);
  const [searchMode, setSearchMode] = useState(SEARCH_MODES[0].id);
  // Newest first; the Sort button flips it.
  const [sortDirection, setSortDirection] = useState("desc");
  const [detailModalItem, setDetailModalItem] = useState(null);
  const [previewEmailHtml, setPreviewEmailHtml] = useState(null);
  const navigate = useNavigate();

  // Who is looking: the list holds what they may see (their own copies and
  // pending edits standing in for what they replace), and Edit / Delete act as
  // them. Client-asserted until sign-in exists (identity.js).
  const [viewer] = useState(() => currentActor());

  // ---------------------------------------------------
  // Drafts: the author's unpublished scenarios (saved by the editor as they
  // work, on the server, so they are listed in any browser; see
  // scenarioDraftSync.js). Coming back here with one in progress asks, like
  // Start New Campaign, whether to pick it up or start a new one; either way it
  // stays under Drafts. It is asked once per draft: Continue or Start new
  // answers it, and only a change to it since then asks again. Closing it is
  // "not now": not asked again here, but asked once more when a new scenario
  // is started (resumePrompt.js). Which one is in progress, and what was
  // asked, is remembered in this browser.
  // ---------------------------------------------------
  // Coming back from the editor (its Back button) lands on the tab it was
  // opened from, without asking about the scenario just left.
  const location = useLocation();
  const [arrival] = useState(() => location.state || {});
  const [view, setView] = useState(
    arrival.view === "drafts" ? "drafts" : "all",
  ); // 'all' | 'drafts'
  // "Save as draft" in the editor lands here on Drafts, saying so.
  const [savedNotice, setSavedNotice] = useState(arrival.savedDraft || "");
  const clearSavedNotice = useCallback(() => setSavedNotice(""), []);
  // Used once: a reload of this page is an ordinary visit again.
  useEffect(() => {
    if (location.state)
      navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);
  // The drafts kept in this browser show at once; the server's list (read
  // once a visit) is merged in when it arrives, and anything still waiting in
  // this browser is then sent. Without the server, this browser's drafts are
  // what is listed.
  const [drafts, setDrafts] = useState(() =>
    keptScenarioDrafts(viewer, SCENARIO_DRAFT_DEFAULTS),
  );
  const [draftsLoading, setDraftsLoading] = useState(
    () => canSyncDrafts(viewer) && !scenarioDraftsUnavailable(),
  );
  // The server's list was read on this visit (so Edit need not read it again).
  const [draftsListed, setDraftsListed] = useState(false);
  // The one in progress: { id, summary, version } (version: its content, as
  // "Continue your scenario?" remembers it).
  const [inProgress, setInProgress] = useState(() =>
    inProgressAmong(drafts, viewer, SCENARIO_DRAFT_DEFAULTS),
  );
  const notAskedYet = (found) =>
    Boolean(found?.version) && !wasAsked("scenario", found.id, found.version);
  const [resumePromptOpen, setResumePromptOpen] = useState(
    () => !arrival.fromEditor && notAskedYet(inProgress),
  );
  // Asked about on arrival only: decided once, from this browser's drafts when
  // the one in progress is among them, else once the server's list is in.
  const promptDecidedRef = useRef(Boolean(arrival.fromEditor || inProgress));
  useEffect(() => {
    let active = true;
    const apply = async ({ items, ok }) => {
      const found = await resolveInProgress(
        items,
        viewer,
        api,
        SCENARIO_DRAFT_DEFAULTS,
      );
      if (!active) return;
      setDrafts(items);
      setInProgress(found);
      setDraftsLoading(false);
      setDraftsListed(ok);
      if (!promptDecidedRef.current) {
        promptDecidedRef.current = true;
        if (notAskedYet(found)) setResumePromptOpen(true);
      }
    };
    const { listed, sent } = loadScenarioDraftsTab({
      api,
      actor: viewer,
      defaults: SCENARIO_DRAFT_DEFAULTS,
    });
    listed
      .then(apply)
      .then(() => sent)
      .then(apply);
    return () => {
      active = false;
    };
  }, [viewer]);
  const inProgressInfo = inProgress ? inProgress.summary : null;
  // Whatever the answer, this draft (as it is now) has been asked about.
  const answerResumePrompt = () => {
    if (inProgress) markAsked("scenario", inProgress.id, inProgress.version);
    setResumePromptOpen(false);
  };
  // Closing it (✕, Esc, a click outside) answers it too, as on Start New
  // Campaign: the draft stays under Drafts and isn't asked about again, here
  // or in the editor, until its content changes.
  const notNowResumePrompt = answerResumePrompt;

  const continueDraft = (id, from = "drafts") =>
    navigate(`/new-scenario?draft=${encodeURIComponent(id)}`, {
      state: { from },
    });
  // "Start new" files the scenario in progress under Drafts for good: it is no
  // longer the one in progress, so coming back here does not ask about it again.
  const startNewScenario = () => {
    setActiveScenarioDraftId("");
    navigate("/new-scenario", { state: { startFresh: true } });
  };
  // Gone at once here; the server is told now, or at the next visit.
  const deleteDraft = (id) => {
    const item = drafts.find((d) => d.id === id);
    deleteScenarioDraftEverywhere(api, id, viewer, {
      listed: Boolean(item?.listed),
    });
    setDrafts((list) => list.filter((d) => d.id !== id));
    if (inProgress?.id === id) setInProgress(null);
  };
  // Drafts take the same rotating card colours as the templates. Every draft
  // shows the one draft art: a cover picked in the builder appears only once
  // the scenario is saved and leaves the Drafts tab.
  const draftItems = drafts.map((d, i) => {
    const info = d.summary;
    return {
      ...info,
      id: d.id,
      code: info.scenarioId,
      // An unfinished edit is named by the scenario it edits.
      title: info.editing ? `Editing: ${info.editing.name}` : info.name,
      inProgress: d.id === inProgress?.id,
      theme: DIFFICULTY_THEMES[THEME_CYCLE[i % THEME_CYCLE.length]],
      image: draftArt,
      photo: "",
    };
  });
  // The same search (by ID or by title) and creation-date sort as the
  // scenarios; a draft's creation date is read from its id.
  const searchText = search.trim().toLowerCase();
  const visibleDrafts = sortByCreated(
    searchText
      ? draftItems.filter((d) =>
          String((searchMode === "id" ? d.code : d.title) || "")
            .toLowerCase()
            .includes(searchText),
        )
      : draftItems,
    {
      dateOf: (d) => draftCreatedAt(d.id, d.savedAt),
      idOf: (d) => d.code || d.id,
      direction: sortDirection,
    },
  );
  const userContext = useUserType?.() || {};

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

  const [rawScenarios, setRawScenarios] = useState([]);
  const [scenariosLoading, setScenariosLoading] = useState(true);
  // Bumped after a delete, to read the list again.
  const [listVersion, setListVersion] = useState(0);
  // Card actions in flight, keyed by scenarioId (never by list position: the
  // list reloads after every delete, and a position may then hold another
  // scenario). An open "Yes / No" confirmation, the deletes under way, and a
  // refused one's message.
  const [confirmId, setConfirmId] = useState(null);
  const [busyIds, setBusyIds] = useState({});
  const [cardError, setCardError] = useState(null); // { id, message }

  useEffect(() => {
    let active = true;
    const apply = (rows) => {
      if (!active) return;
      setScenariosLoading(false);
      // An older API sends every row, unannotated: keep what this person may see.
      const visible = scenariosForViewer(rows, viewer);
      // A DynamoDB scan is unordered and the cover fallback below is
      // index-based, so pin the order before it reaches the grid.
      setRawScenarios(
        [...visible].sort((a, b) =>
          String(a.scenarioId || "").localeCompare(String(b.scenarioId || "")),
        ),
      );
      // A confirmation or message about a scenario no longer listed goes with it.
      const listed = (id) =>
        visible.some((row) => String(row?.scenarioId) === id);
      setConfirmId((id) => (id && listed(id) ? id : null));
      setCardError((error) => (error && listed(error.id) ? error : null));
    };
    api.scenarios
      .list({ viewer })
      .then(apply)
      // Falling back to the bundled data keeps the screen usable if the API is
      // unreachable, which is also how ChooseAScenario behaves.
      .catch((e) => {
        console.error("Failed to load scenarios", e);
        apply(scenarioData?.scenarios || []);
      });
    return () => {
      active = false;
    };
  }, [viewer, listVersion]);

  // Cards are keyed by scenarioId (the table's key), so a card, and anything
  // open on it, stays with its scenario when the list reloads; the index only
  // stands in for a row without one (bundled fallback data). `_row` is the row
  // as the API sent it, for the editor (the display defaults below must never
  // be saved back).
  const scenariosList = rawScenarios.map((s, idx) => ({
    ...s,
    _row: s,
    _key: s.scenarioId ? `sc:${s.scenarioId}` : `row:${idx}`,
    difficulty: s.difficulty || "Medium",
    CreatedOn: s.CreatedOn || s.createdDate || "2-Jan-26",
    CoverImageID:
      s.CoverImageID || `CovImg-${String(idx + 1).padStart(3, "0")}.png`,
  }));

  // ---------------------------------------------------
  // Filters, then the search (by ID or by name), then the sort
  // ---------------------------------------------------
  // One of the person's own scenarios with unsaved changes shows in one place
  // only: under Drafts as "Editing: <name>", not also here. It is back in this
  // list once the edit is saved or its draft deleted. A template (or someone
  // else's shared scenario) always stays here: its edit is a new version.
  const editingIds = useMemo(() => editedScenarioIds(drafts), [drafts]);

  const filteredScenarios = useMemo(() => {
    let listed = scenariosList.filter(
      (scenario) => !editingIds.has(String(scenario.scenarioId)),
    );

    // Created by Me: the viewer's own scenarios, copies and pending changes.
    // Not Published Yet: those still waiting on Publish (their card offers it).
    if (mineOnly || unpublishedOnly) {
      listed = listed.filter((scenario) => {
        const actions = cardActions(scenario._row, viewer);
        if (mineOnly && !MY_OWNERSHIPS.has(actions.ownership)) return false;
        if (unpublishedOnly && !actions.publishKind) return false;
        return true;
      });
    }

    // Empty selection = no filter applied for that row (show everything)
    if (selectedCampaignTypes.length > 0) {
      listed = listed.filter((scenario) =>
        selectedCampaignTypes.includes(scenario.campaignType),
      );
    }

    if (selectedEmotions.length > 0) {
      listed = listed.filter((scenario) =>
        selectedEmotions.includes(scenario.motivator),
      );
    }

    if (selectedAudiences.length > 0) {
      listed = listed.filter((scenario) =>
        selectedAudiences.includes(scenario.targetAudience),
      );
    }

    if (selectedDifficulties.length > 0) {
      listed = listed.filter((scenario) =>
        selectedDifficulties.includes(scenario.difficulty),
      );
    }

    const searchText = search.trim().toLowerCase();
    if (searchText) {
      listed = listed.filter((scenario) =>
        String(
          (searchMode === "id"
            ? scenario.scenarioId
            : scenario.scenarioName || scenario.title) || "",
        )
          .toLowerCase()
          .includes(searchText),
      );
    }

    return sortByCreated(listed, {
      // The row's own date: the card's "2-Jan-26" stand-in is display only.
      dateOf: (scenario) =>
        scenario._row.CreatedOn || scenario._row.createdDate,
      idOf: (scenario) => scenario.scenarioId,
      direction: sortDirection,
    });
  }, [
    search,
    searchMode,
    sortDirection,
    mineOnly,
    unpublishedOnly,
    viewer,
    scenariosList,
    editingIds,
    selectedCampaignTypes,
    selectedEmotions,
    selectedAudiences,
    selectedDifficulties,
  ]);

  // ---------------------------------------------------
  // Card actions, per who owns the scenario (scenarioOwnership.js):
  // Edit opens the editor on it (a template or someone else's shared scenario
  // is saved as the viewer's own copy; their own shared one as a pending edit);
  // Delete / Reset to original / Discard changes remove the viewer's own row
  // after an inline "Yes / No".
  // ---------------------------------------------------
  // An unfinished edit of this scenario, if any, is reopened by the editor.
  // A scenario with one on the server is listed under Drafts instead, so when
  // the server's list was read here, the editor need not look for one there.
  // A template stays listed while an edit of it is unfinished, so Edit on it
  // reopens that draft (the newest, should there be two) rather than start
  // another. Otherwise a new edit: takenIds is what an edited version of a
  // template must not be called (every scenario listed here, and the
  // drafts'), so the editor can give it a new ID at once; editChecked says
  // the drafts were read here and hold no unfinished edit of it.
  const handleEdit = (scenario) => {
    const sid = String(scenario.scenarioId);
    const unfinished = drafts
      .filter((d) => String(d.summary?.editing?.scenarioId || "") === sid)
      .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
    if (unfinished) {
      continueDraft(unfinished.id, "all");
      return;
    }
    const takenIds = [
      ...rawScenarios.map((row) => row?.scenarioId),
      ...drafts.map((d) => d.summary?.scenarioId),
    ]
      .filter(Boolean)
      .map(String);
    navigate(`/new-scenario?edit=${encodeURIComponent(sid)}`, {
      state: {
        row: scenario._row,
        from: "all",
        editChecked: draftsListed,
        takenIds,
      },
    });
  };

  const handleDelete = async (scenario) => {
    const id = String(scenario.scenarioId);
    setConfirmId(null);
    setCardError(null);
    setBusyIds((busy) => ({ ...busy, [id]: true }));
    try {
      await api.scenarios.remove(id, viewer);
      // An unfinished edit of it has nothing left to save onto: deleted here
      // and on the server (which keeps no link between the two).
      removeEditDraftsEverywhere(api, id, drafts, viewer);
      const editsIt = (d) =>
        String(d.summary?.editing?.scenarioId || "") === id;
      setDrafts((list) => list.filter((d) => !editsIt(d)));
      if (
        inProgress &&
        drafts.some((d) => d.id === inProgress.id && editsIt(d))
      )
        setInProgress(null);
      setListVersion((v) => v + 1);
    } catch (error) {
      setCardError({
        id,
        message: error?.message || "Couldn't remove this scenario.",
      });
    } finally {
      setBusyIds((busy) => {
        const rest = { ...busy };
        delete rest[id];
        return rest;
      });
    }
  };

  // A card's Publish / Clone: one at a time per card, "Working…" meanwhile,
  // and a failure shown on the card (and in the details pop-up).
  const runCardAction = async (scenario, action, failure) => {
    const id = String(scenario.scenarioId);
    setConfirmId(null);
    setCardError(null);
    setBusyIds((busy) => ({ ...busy, [id]: true }));
    try {
      await action();
    } catch (error) {
      setCardError({ id, message: error?.message || failure });
    } finally {
      setBusyIds((busy) => {
        const rest = { ...busy };
        delete rest[id];
        return rest;
      });
    }
  };

  // Publish a draft for everyone, or put unpublished changes live (the
  // revision's own id). The list is read again to show the result.
  const handlePublish = (scenario) =>
    runCardAction(
      scenario,
      async () => {
        await api.scenarios.publish(String(scenario.scenarioId), viewer);
        setDetailModalItem(null);
        setListVersion((v) => v + 1);
      },
      "Couldn't publish this scenario.",
    );

  // Clone: the same content and name as a new draft of the viewer's own,
  // with no link back to the original, opened straight in the editor.
  const handleClone = (scenario) =>
    runCardAction(
      scenario,
      async () => {
        // On V3 a list row has no email: the clone is made from the full one.
        const made = await api.scenarios.create(
          clonePayload(await fullScenario(scenario._row), viewer),
        );
        const newId = String(made?.scenarioId || "");
        if (!newId) throw new Error("The clone was not given an ID.");
        setDetailModalItem(null);
        navigate(`/new-scenario?edit=${encodeURIComponent(newId)}`, {
          state: { from: "all" },
        });
      },
      "Couldn't clone this scenario.",
    );

  // Someone else's scenario (or a template) isn't edited: its card opens its
  // details, where Clone makes a draft of the viewer's own.
  // On V3 the email is read when the details open (list rows have none).
  const openDetails = async (scenario, themeKey, theme, cardIndex) => {
    const card = { _themeKey: themeKey, _theme: theme, _cardIndex: cardIndex };
    setDetailModalItem({ ...scenario, ...card });
    try {
      const opened = await fullScenario(scenario);
      if (opened === scenario) return;
      setDetailModalItem((shown) =>
        shown && shown.scenarioId === scenario.scenarioId ? { ...opened, ...card } : shown,
      );
    } catch {
      setDetailModalItem(null);
      setCardError({ id: String(scenario.scenarioId), message: "Couldn't open this scenario. Try again." });
    }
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
      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-full overflow-hidden"
      >
        {/* ================================================= */}
        {/* PAGE HEADER */}
        {/* ================================================= */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase">
              Scenario
            </h1>
          </div>
          {/* All scenarios | Drafts */}
          <ViewTabs
            variant="header"
            ariaLabel="Scenarios view"
            isDark={isDark}
            value={view}
            onChange={setView}
            tabs={[
              { id: "all", label: "All Scenarios" },
              { id: "drafts", label: "Drafts", count: drafts.length },
            ]}
          />
        </div>

        {/* ================================================= */}
        {/* UNIFIED CONTENT SHELL — one continuous white/dark
            background starting at the toolbar and wrapping
            the grid + filter panel together (previously the
            grid's <main> carried its own separate background) */}
        {/* ================================================= */}
        <div
          className={`relative w-full flex-1 min-h-0 rounded-xl border transition-colors duration-300 overflow-hidden p-4 sm:p-5 flex flex-col gap-3 ${
            isDark
              ? "bg-[#15161a] border-white/10 shadow-xl"
              : "bg-white border-slate-200 shadow-sm"
          }`}
        >
          {/* The scenarios, or the drafts, are on their way from the server
            (a scenario with an unfinished edit is listed under Drafts only, so
            the scenarios wait for the drafts too). */}
          <PageLoading
            show={
              view === "all" ? scenariosLoading || draftsLoading : draftsLoading
            }
            isDark={isDark}
          />

          {/* ================================================= */}
          {/* TOOLBAR */}
          {/* ================================================= */}
          {/* Create New, search, sort and Filters, right-aligned in that
              order; Filters (its panel floats over the cards) on the All
              Scenarios tab only. */}
          <div className="relative z-30 flex flex-wrap items-center justify-end gap-2.5 flex-shrink-0 -mt-2">
            <Link to="/new-scenario">
              <button
                type="button"
                className={`h-[30px] pl-3 pr-2.5 rounded-lg text-[10px] font-voda font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer ${
                  isDark
                    ? "bg-white text-[#0B1121] hover:bg-slate-200"
                    : "bg-[#06080D] text-white hover:bg-slate-800"
                }`}
              >
                CREATE NEW
                <span
                  className={`w-[18px] h-[18px] rounded-md flex items-center justify-center ${
                    isDark ? "bg-[#0B1121]/10" : "bg-white/15"
                  }`}
                >
                  <Plus className="w-3 h-3" strokeWidth={3} />
                </span>
              </button>
            </Link>

            <GallerySearch
              value={search}
              onChange={setSearch}
              modes={SEARCH_MODES}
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
              <>
                <GalleryFilters
                  isDark={isDark}
                  onClearAll={() => {
                    setMineOnly(false);
                    setUnpublishedOnly(false);
                    setSelectedCampaignTypes([]);
                    setSelectedEmotions([]);
                    setSelectedAudiences([]);
                    setSelectedDifficulties([]);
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
                    {
                      id: "campaign",
                      title: "Campaign Type",
                      options: campaignTypes,
                      selected: selectedCampaignTypes,
                      onChange: (o) =>
                        setSelectedCampaignTypes((s) => toggleOption(s, o)),
                      accent: "#e60000",
                    },
                    {
                      id: "motivator",
                      title: "Motivator",
                      options: emotions,
                      selected: selectedEmotions,
                      onChange: (o) =>
                        setSelectedEmotions((s) => toggleOption(s, o)),
                      accent: "#7C3AED",
                    },
                    {
                      id: "audience",
                      title: "Target Audience",
                      options: targetAudiences,
                      selected: selectedAudiences,
                      onChange: (o) =>
                        setSelectedAudiences((s) => toggleOption(s, o)),
                      accent: "#16A34A",
                    },
                    {
                      id: "difficulty",
                      title: "Difficulty",
                      options: difficulties,
                      selected: selectedDifficulties,
                      onChange: (o) =>
                        setSelectedDifficulties((s) => toggleOption(s, o)),
                      accent: "#F59E0B",
                    },
                  ]}
                />
              </>
            )}
          </div>

          {/* ================================================= */}
          {/* CONTENT + FILTER */}
          {/* ================================================= */}
          <div className="flex flex-col lg:flex-row items-stretch gap-3.5 w-full flex-1 min-h-0">
            {/* ================================================= */}
            {/* SCENARIO GRID (card design lifted from ChooseAScenario, no stepper) */}
            {/* ================================================= */}
            <div className="flex-1 min-w-0 flex flex-col">
              <main className="relative flex-1 rounded-[8px] overflow-hidden flex flex-col">
                {/* Keyed by the view: switching tabs fades the new view in. */}
                <div
                  key={view}
                  className="vs-view-fade flex-1 min-h-0 flex flex-col"
                >
                  {view === "drafts" ? (
                    <>
                      <DraftCards
                        items={visibleDrafts}
                        isDark={isDark}
                        onContinue={(id) => continueDraft(id)}
                        onDelete={deleteDraft}
                        minCardWidth={SCENARIO_CARD_MIN_WIDTH}
                        emptyText="A scenario you start and leave before saving is kept here."
                      />
                    </>
                  ) : filteredScenarios.length === 0 ? (
                    <div
                      className={`h-[250px] flex items-center justify-center font-bold text-sm ${
                        isDark ? "text-white" : "text-[#0B1121]"
                      }`}
                    >
                      No scenarios found.
                    </div>
                  ) : (
                    <div
                      style={{
                        gridTemplateColumns: `repeat(auto-fill, minmax(${SCENARIO_CARD_MIN_WIDTH}px, 1fr))`,
                      }}
                      className="flex-1 min-h-0 overflow-y-auto pr-3 grid gap-4 content-start [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-md"
                    >
                      {filteredScenarios.map((scenario, cardIndex) => {
                        const dotColor =
                          INTENSITY_COLORS[scenario.intensityColor] ||
                          INTENSITY_COLORS.yellow;
                        const themeKey =
                          THEME_CYCLE[cardIndex % THEME_CYCLE.length];
                        const theme = DIFFICULTY_THEMES[themeKey];
                        const resolvedImageSrc = getScenarioImage(
                          scenario.CoverImageID,
                        );
                        const actions = cardActions(scenario._row, viewer);
                        const removal = actions.deleteKind
                          ? DELETE_KINDS[actions.deleteKind]
                          : null;
                        const confirming = confirmId === scenario.scenarioId;
                        const error =
                          cardError?.id === scenario.scenarioId
                            ? cardError.message
                            : "";

                        return (
                          <div
                            onClick={() =>
                              actions.canEdit
                                ? handleEdit(scenario)
                                : openDetails(
                                    scenario,
                                    themeKey,
                                    theme,
                                    cardIndex,
                                  )
                            }
                            title={
                              actions.canEdit
                                ? "Click to edit"
                                : "Click to view. Clone makes a draft of your own."
                            }
                            key={scenario._key}
                            data-scenario-id={scenario.scenarioId}
                            data-ownership={actions.ownership}
                            style={{
                              backgroundColor: isDark
                                ? theme.bgDark
                                : theme.bgLight,
                              borderColor: isDark
                                ? theme.borderDark
                                : theme.border,
                            }}
                            className="
      relative
      rounded-3xl
      border
      transition-all
      duration-150
      overflow-hidden
      select-none
      w-full
      h-[270px]
      shadow-2xs
      hover:shadow-md
      hover:-translate-y-0.5
      p-4
      cursor-pointer
    "
                          >
                            {/* ================================================= */}
                            {/* TOP ROW — ID LEFT + CLONE RIGHT */}
                            {/* ================================================= */}
                            <div className="flex items-center justify-between mb-1.5 z-10">
                              {/* Scenario ID */}
                              <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-bold bg-white/80 dark:bg-black/50 shadow-2xs text-slate-900 dark:text-white">
                                <span
                                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                                  style={{ backgroundColor: dotColor }}
                                />
                                <span className="whitespace-nowrap">
                                  {scenario.scenarioId}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                {/* Published (no Publish left to do) is for all. */}
                                <VisibilityLabel
                                  forAll={!actions.publishKind}
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openDetails(
                                      scenario,
                                      themeKey,
                                      theme,
                                      cardIndex,
                                    );
                                  }}
                                  className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                                  title="View Full Scenario Details"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 stroke-[2.2]" />
                                </button>
                              </div>
                            </div>

                            {/* ================================================= */}
                            {/* CONTENT */}
                            {/* ================================================= */}
                            <ScenarioCardBody
                              name={scenario.scenarioName}
                              description={scenario.description}
                              type={scenario.campaignType}
                              byline={actions.badge}
                              bylineHint={actions.badgeHint}
                            />

                            {/* ================================================= */}
                            {/* IMAGE — BOTTOM RIGHT */}
                            {/* ================================================= */}
                            {resolvedImageSrc && (
                              <div className="absolute -right-[10%] -bottom-[10%] w-[135px] h-[135px] pointer-events-none select-none flex items-center justify-center overflow-hidden">
                                <img
                                  src={resolvedImageSrc}
                                  alt={scenario.scenarioName}
                                  className="w-full h-full object-contain object-bottom-right"
                                  loading="eager"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                />
                              </div>
                            )}

                            {/* ================================================= */}
                            {/* BOTTOM ACTIONS — EDIT + DELETE (per ownership)    */}
                            {/* ================================================= */}
                            {/* Deleting a shared scenario takes it away from everyone: say so first. */}
                            {confirming && removal?.warning && !error && (
                              <div
                                role="note"
                                className="absolute left-4 right-4 bottom-[46px] z-20 px-2 py-1 rounded-lg bg-amber-50 dark:bg-[#2B2210] text-[9.5px] font-bold leading-snug text-amber-800 dark:text-amber-200 shadow-2xs"
                              >
                                {removal.warning}
                              </div>
                            )}
                            {error && (
                              <div
                                role="alert"
                                className="absolute left-4 right-4 bottom-[46px] z-20 flex items-start gap-1.5 px-2 py-1 rounded-lg bg-white/90 dark:bg-black/60 text-[9.5px] font-bold text-[#E60000] dark:text-[#FF8A8A] shadow-2xs"
                              >
                                <span className="flex-1 leading-snug">
                                  {error}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setCardError(null)}
                                  aria-label="Dismiss"
                                  className="flex-shrink-0 cursor-pointer text-slate-500 hover:text-slate-900 dark:hover:text-white"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                            {/* Wraps rather than run past the card on a narrow one (the card clips).
                              A click on a button here stays here: the card's own click opens the
                              editor, which Delete (and its Yes / No) must not do. */}
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute left-4 right-4 bottom-4 flex flex-wrap items-center gap-1.5 z-20 text-[9.5px] font-bold pointer-events-none [&>*]:pointer-events-auto"
                            >
                              {busyIds[scenario.scenarioId] ? (
                                <span className="h-[26px] flex items-center text-slate-700 dark:text-slate-300">
                                  Working…
                                </span>
                              ) : confirming && removal ? (
                                <>
                                  <span className="text-slate-800 dark:text-slate-200">
                                    {removal.confirm}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(scenario)}
                                    className="h-[26px] px-2 rounded-lg bg-[#E60000] hover:bg-[#cc0000] text-white cursor-pointer shadow-2xs whitespace-nowrap"
                                  >
                                    {removal.yes}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmId(null)}
                                    className="h-[26px] px-2 rounded-lg border bg-white/90 dark:bg-black/40 border-black/10 dark:border-white/15 text-slate-800 dark:text-slate-200 cursor-pointer"
                                  >
                                    No
                                  </button>
                                </>
                              ) : (
                                <>
                                  {/* Publish / Publish changes — the viewer's drafts and unpublished changes */}
                                  {actions.publishKind && (
                                    <button
                                      type="button"
                                      onClick={() => handlePublish(scenario)}
                                      title={
                                        PUBLISH_KINDS[actions.publishKind].hint
                                      }
                                      className="h-[26px] px-2 rounded-lg bg-[#8ED973] hover:bg-[#7DC862] text-white text-[9.5px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                                    >
                                      <Globe className="w-3 h-3" />
                                      {PUBLISH_KINDS[actions.publishKind].label}
                                    </button>
                                  )}

                                  {/* Clone — on someone else's scenario or a template (own ones: in the details pop-up) */}
                                  {!actions.canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => handleClone(scenario)}
                                      title="Make a draft of your own with the same content. The original stays as it is."
                                      className={`h-[26px] px-2 rounded-lg text-[9.5px] font-bold flex items-center justify-center gap-1 border transition-colors cursor-pointer whitespace-nowrap ${theme.btnBg} ${theme.btnBorder} ${theme.btnText}`}
                                    >
                                      <Copy className="w-3 h-3" />
                                      Clone
                                    </button>
                                  )}

                                  {/* Delete / Reset to original / Discard changes — own rows only */}
                                  {removal && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCardError(null);
                                        setConfirmId(scenario.scenarioId);
                                      }}
                                      className="
            h-[26px]
            px-2
            rounded-lg
            bg-[#e60000]
            hover:bg-[#cc0000]
            text-white
            text-[9.5px]
            font-bold
            flex
            items-center
            justify-center
            gap-1
            transition-colors
            cursor-pointer
            whitespace-nowrap
          "
                                    >
                                      {actions.deleteKind === "delete" ||
                                      actions.deleteKind === "deleteShared" ? (
                                        <Trash2 className="w-3 h-3" />
                                      ) : (
                                        <RotateCcw className="w-3 h-3" />
                                      )}
                                      {removal.label}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </main>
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
                  const themeKey =
                    detailModalItem._themeKey ||
                    (detailModalItem._cardIndex != null
                      ? THEME_CYCLE[
                          detailModalItem._cardIndex % THEME_CYCLE.length
                        ]
                      : detailModalItem.difficulty);
                  const modalTheme =
                    detailModalItem._theme ||
                    DIFFICULTY_THEMES[themeKey] ||
                    DIFFICULTY_THEMES[detailModalItem.difficulty] ||
                    DIFFICULTY_THEMES.Low;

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
                        <h3 className="text-xl font-black tracking-tight text-slate-950 dark:text-white">
                          {detailModalItem.scenarioName}
                        </h3>
                        <p className="text-[12px] font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                          <strong>Description: </strong>
                          {detailModalItem.description}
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
                            <span>{detailModalItem.senderName}</span>
                          </div>
                          <div>
                            <strong>Training Id: </strong>
                            <span className="font-mono-tech">
                              {detailModalItem.trainingId || "None"}
                            </span>
                          </div>
                          <div className="sm:col-span-2">
                            <strong>Email Subject: </strong>
                            <span>{detailModalItem.emailSubject}</span>
                          </div>
                        </div>

                        {/* Preview Email Body + what this viewer may do with it */}
                        <div className="pt-1 flex flex-wrap items-center gap-2">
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
                          {(() => {
                            const item = detailModalItem;
                            const can = cardActions(item._row, viewer);
                            const id = String(item.scenarioId);
                            const busy = Boolean(busyIds[id]);
                            const button =
                              "px-3 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
                            const plain = `${button} bg-white/90 dark:bg-black/60 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-white/15 hover:bg-white`;
                            return (
                              <>
                                {can.canEdit && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setDetailModalItem(null);
                                      handleEdit(item);
                                    }}
                                    className={plain}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>Edit</span>
                                  </button>
                                )}
                                {can.canClone && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleClone(item)}
                                    title="Make a draft of your own with the same content. The original stays as it is."
                                    className={plain}
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Clone</span>
                                  </button>
                                )}
                                {can.publishKind && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handlePublish(item)}
                                    title={PUBLISH_KINDS[can.publishKind].hint}
                                    className={`${button} bg-[#8ED973] hover:bg-[#7DC862] text-white`}
                                  >
                                    <Globe className="w-3.5 h-3.5" />
                                    <span>
                                      {busy
                                        ? PUBLISH_KINDS[can.publishKind].busy
                                        : PUBLISH_KINDS[can.publishKind].label}
                                    </span>
                                  </button>
                                )}
                                {can.deleteKind && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      // Asked on the card, as there.
                                      setDetailModalItem(null);
                                      setCardError(null);
                                      setConfirmId(item.scenarioId);
                                    }}
                                    className={`${button} bg-[#E60000] hover:bg-[#cc0000] text-white`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>
                                      {DELETE_KINDS[can.deleteKind].label}
                                    </span>
                                  </button>
                                )}
                                {cardError?.id === id && (
                                  <span
                                    role="alert"
                                    className="basis-full text-[11px] font-semibold text-[#b00000] dark:text-[#ff8080]"
                                  >
                                    {cardError.message}
                                  </span>
                                )}
                              </>
                            );
                          })()}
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
                  (typeof previewEmailHtml === "object" &&
                  previewEmailHtml !== null
                    ? previewEmailHtml.theme
                    : null) ||
                  (detailModalItem &&
                    (detailModalItem._theme ||
                      DIFFICULTY_THEMES[detailModalItem._themeKey] ||
                      DIFFICULTY_THEMES[
                        detailModalItem._cardIndex != null
                          ? THEME_CYCLE[
                              detailModalItem._cardIndex % THEME_CYCLE.length
                            ]
                          : detailModalItem.difficulty
                      ])) ||
                  DIFFICULTY_THEMES.Low;

                const rawHtml =
                  typeof previewEmailHtml === "object" &&
                  previewEmailHtml !== null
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
                    onClose={() => setPreviewEmailHtml(null)}
                  />
                );
              })()}
          </div>
        </div>
      </div>

      {/* A scenario in progress: pick it up, or start a new one. The ✕, Esc
          or a click outside closes it for now: the draft stays under Drafts,
          and the question comes back when a new scenario is started. */}
      <DraftDialog
        open={resumePromptOpen && Boolean(inProgressInfo)}
        isDark={isDark}
        title={
          inProgressInfo?.editing
            ? `Continue editing ${inProgressInfo.editing.name}?`
            : "Continue your scenario?"
        }
        body={`${
          inProgressInfo?.editing
            ? "You have unsaved changes to this scenario. Pick up where you left off, or start a new scenario. Your changes stay under Scenarios → Drafts either way."
            : "You have a scenario in progress. Pick up where you left off, or start a new one. Your saved scenario stays under Scenarios → Drafts either way."
        }${
          inProgressInfo?.needsCoverReattach
            ? " Its uploaded cover image could not be kept, so choose a cover from the catalogue again."
            : ""
        }`}
        detail={
          inProgressInfo ? (
            <>
              <span className="block">{inProgressInfo.name}</span>
              <span className="block mt-0.5 font-medium opacity-80">
                Saved at step {inProgressInfo.step} of{" "}
                {inProgressInfo.stepCount}: {inProgressInfo.stepName}
              </span>
            </>
          ) : null
        }
        primaryLabel="Continue"
        onPrimary={() => {
          answerResumePrompt();
          continueDraft(inProgress.id, "all");
        }}
        secondaryLabel="Start new"
        onSecondary={() => {
          answerResumePrompt();
          startNewScenario();
        }}
        onClose={notNowResumePrompt}
        onDismiss={notNowResumePrompt}
      />
    </>
  );
};

export default Scenarios;
