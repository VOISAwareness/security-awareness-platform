import { useMemo, useState, useEffect } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  X,
  ExternalLink,
  Eye,
  ArrowRight,
  NotebookPen,
  Megaphone,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { useUserType } from "../../UserTypeContext/UserTypeContext";
import {
  announcementTemplatesLive,
  useAnnouncementData,
} from "../../services/announcements";
import { TYPE_NAMES } from "../../services/campaignTypes";
import { TARGET_AUDIENCES, namesOf } from "../../services/scenarioOptions";
import { api } from "../../services/api";
import { currentActor } from "../../services/identity";
import DraftDialog from "../../GlobalComponents/DraftDialog";
import { Toast } from "../../GlobalComponents/Toast";
import { coverImageUrl, useCovers } from "../../services/coverCatalogue";
import Overlay from '../../GlobalComponents/Overlay';
import FittedPageFrame from "../Scenarios/CreateNewScenario/EmailDetailsTab/FittedPageFrame";
import ScenarioCardBody from "../../GlobalComponents/ScenarioCardBody";
import { PAGE_SCALE } from "../../shared/SharedStyles";
import {
  GalleryFilters,
  GallerySearch,
  GallerySortButton,
} from "../../GlobalComponents/GalleryToolbar";
import { sortByCreated, toggleOption } from "../../shared/gallery";
import startFreshImage from "../../assets/ChooseAScenarioStartFresh.png";

// The roll-out steps read this id as "no template" (as Start Campaign does).
const START_FRESH_ID = "start-fresh";
// Templates and user lists from the backend (services/announcements.js),
// kept in objects shaped like the sample files they replace.
const AnnouncamentScenariosJsonData = announcementTemplatesLive;

// Covers come from the catalogue (services/coverCatalogue.js), the one
// source of truth for them; useCovers() below reads it.
const getScenarioImage = coverImageUrl;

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

// -----------------------------------------------------
// Filter Data
// -----------------------------------------------------

// The type of email and the audience, from the lists the scenario and
// template builders offer (services/scenarioOptions.js). Announcements
// carry no motivator, so there is no motivator filter.
const campaignTypes = TYPE_NAMES;

const targetAudiences = namesOf(TARGET_AUDIENCES);

// Search by ID first, as on the Scenarios gallery.
const SEARCH_MODES = [
  { id: "id", label: "Search by ID", placeholder: "Type a template ID" },
  { id: "title", label: "Search by Title", placeholder: "Type a template title" },
];

// The narrowest a card may be: the same as the Scenarios gallery, so the
// cards there and here share one size (both are 270px tall).
const ANNOUNCEMENT_CARD_MIN_WIDTH = 240;

const CARD_BACKGROUND_THEMES = [
  {
    bgLight: "#F4D5D2",
    borderLight: "#D99A95",
    bgDark: "#382124",
    borderDark: "#78434A",
  },
  {
    bgLight: "#E5E7EB",
    borderLight: "#C4C8CF",
    bgDark: "#25272D",
    borderDark: "#484C55",
  },
];

// =====================================================
// Main Scenario Page
// =====================================================

const Announcement = () => {
  // Read the cover catalogue so coverImageUrl() can resolve the covers
  // these cards show (services/coverCatalogue.js).
  useCovers();

  // Templates and user lists from the backend (services/announcements.js).
  useAnnouncementData();
  const [search, setSearch] = useState("");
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
  // nothing ticked: every template shows until a filter is chosen
  const [selectedCampaignTypes, setSelectedCampaignTypes] = useState([]);
  const [selectedAudiences, setSelectedAudiences] = useState([]);
  const [searchMode, setSearchMode] = useState(SEARCH_MODES[0].id);
  // Newest first; the Sort button flips it.
  const [sortDirection, setSortDirection] = useState("desc");

  // Selected State
  const [detailModalItem, setDetailModalItem] = useState(null);
  const [detailModalCardTheme, setDetailModalCardTheme] = useState(null);
  const [previewEmailHtml, setPreviewEmailHtml] = useState(null);
  const navigate = useNavigate();
  const userContext = useUserType?.() || {};

  // Theme check
  const [isDark, setIsDark] = useState(() => {
    if (typeof document !== "undefined") {
      return (
        document.documentElement.classList.contains("dark") ||
        !!userContext.isDark
      );
    }
    return !!userContext.isDark;
  });

  useEffect(() => {
    if (typeof userContext.isDark === "boolean") {
      setIsDark(userContext.isDark);
    }
  }, [userContext.isDark]);

  useEffect(() => {
    const checkDark = () => {
      const hasDarkClass = document.documentElement.classList.contains("dark");
      setIsDark(hasDarkClass || !!userContext.isDark);
    };
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, [userContext.isDark]);

  // Read scenarios from scenarioData.json, keep original index for a stable key
  // (two entries currently share id "PH-001", so id alone isn't unique)
  const scenariosList = (AnnouncamentScenariosJsonData?.announcement || []).map(
    (s, idx) => ({
      ...s,
      _key: `${s.id}-${idx}`,
      _createdAt: s.createdAt || s.announcementCreatedOn || s.createdDate,
      announcementDifficulty: s.announcementDifficulty || "Medium",
      announcementCreatedOn:
        s.announcementCreatedOn || s.createdDate || "2-Jan-26",
      announcementCoverImageID:
        s.announcementCoverImageID ||
        `CovImg-${String(idx + 1).padStart(3, "0")}.png`,
    }),
  );

  const [selectedScenarioId, setSelectedScenarioId] = useState(() => {
    try {
      const draft = localStorage.getItem(
        "voisshield_active_announcement_draft",
      );
      return draft
        ? JSON.parse(draft)?.announcementScenarioId ||
            scenariosList[0]?.announcementScenarioId
        : scenariosList[0]?.announcementScenarioId;
    } catch {
      return scenariosList[0]?.announcementScenarioId;
    }
  });

  // ---------------------------------------------------
  // Search (by ID or by title), the ticked filters, then creation order
  // ---------------------------------------------------
  const filteredAnnouncements = useMemo(() => {
    const searchText = search.trim().toLowerCase();
    const listed = scenariosList.filter(
      (scenario) =>
        // the ticked filters: a template shows when it is one of them
        (!selectedCampaignTypes.length ||
          selectedCampaignTypes.includes(scenario.announcementCampaignType)) &&
        (!selectedAudiences.length ||
          selectedAudiences.includes(scenario.announcementTargetAudience)) &&
        (!searchText ||
          String(
            (searchMode === "id"
              ? scenario.announcementScenarioId || scenario.announcementId
              : scenario.announcementScenarioName) || "",
          )
            .toLowerCase()
            .includes(searchText)),
    );
    return sortByCreated(listed, {
      // the row's own date: the card's "2-Jan-26" stand-in is display only
      dateOf: (scenario) => scenario._createdAt,
      idOf: (scenario) =>
        scenario.announcementScenarioId || scenario.announcementId,
      direction: sortDirection,
    });
  }, [
    search,
    searchMode,
    sortDirection,
    scenariosList,
    selectedCampaignTypes,
    selectedAudiences,
  ]);

  // ---------------------------------------------------
  // Use announcement scenario
  // ---------------------------------------------------
  const handleUseScenario = (scenario) => {
    setSelectedScenarioId(scenario.announcementScenarioId);

    try {
      const existingDraft = localStorage.getItem(
        "voisshield_active_announcement_draft",
      );
      const draftObj = existingDraft ? JSON.parse(existingDraft) : {};

      const updatedDraft = {
        ...draftObj,
        editingRolloutId: undefined, // a new roll-out, never a left-over edit
        isStartFresh: false,
        announcementScenarioId: scenario.announcementScenarioId,
        announcementScenarioName: scenario.announcementScenarioName,
        announcementCampaignTitle:
          draftObj.announcementCampaignTitle ||
          scenario.announcementScenarioName,
        announcementCampaignDescription:
          draftObj.announcementCampaignDescription ||
          scenario.announcementCampaignDescription,
        announcementCampaignType: scenario.announcementCampaignType,
        announcementTargetAudience: scenario.announcementTargetAudience,
        announcementDifficulty: scenario.announcementDifficulty,
        announcementSenderEmailId: scenario.announcementSenderEmailId,
        announcementSenderName: scenario.announcementSenderName,
        announcementEmailSubject: scenario.announcementEmailSubject,
        announcementEmailBody: scenario.announcementEmailBody || "",
        announcementCoverImageID: scenario.announcementCoverImageID,
      };

      localStorage.setItem(
        "voisshield_active_announcement_draft",
        JSON.stringify(updatedDraft),
      );
    } catch (e) {
      console.error(e);
    }

    if (detailModalItem) setDetailModalItem(null);
    navigate("/announcements/details");
  };

  // ---------------------------------------------------
  // Start Complete Fresh: a roll-out from no template. The steps read
  // "start-fresh" as a blank start (no template's sender, subject, email or
  // description is filled in); anything a template put in the draft is cleared.
  // ---------------------------------------------------
  const handleStartFresh = () => {
    try {
      const existingDraft = localStorage.getItem(
        "voisshield_active_announcement_draft",
      );
      const draftObj = existingDraft ? JSON.parse(existingDraft) : {};
      const freshDraft = {
        ...draftObj,
        editingRolloutId: undefined, // a new roll-out, never a left-over edit
        isStartFresh: true,
        announcementScenarioId: START_FRESH_ID,
        announcementScenarioName: "Start Fresh",
        announcementCampaignTitle: undefined,
        announcementCampaignDescription: undefined,
        announcementCampaignType: undefined,
        announcementTargetAudience: undefined,
        announcementDifficulty: undefined,
        announcementSenderEmailId: undefined,
        announcementSenderName: undefined,
        announcementEmailSubject: undefined,
        announcementEmailBody: undefined,
        announcementAcknowledged: undefined,
        announcementCoverImageID: undefined,
      };
      localStorage.setItem(
        "voisshield_active_announcement_draft",
        JSON.stringify(freshDraft),
      );
    } catch (e) {
      console.error(e);
    }
    navigate("/announcements/details");
  };

  // ---------------------------------------------------
  // Card actions — wire these up to your real edit/clone/delete flows
  // ---------------------------------------------------
  // Edit opens the template form filled in with this template (the stored
  // row, not the card's display defaults); saving there updates it.
  const handleEdit = (scenario) => {
    const id = scenario.announcementId || scenario.announcementScenarioId;
    const row =
      AnnouncamentScenariosJsonData.announcement.find(
        (a) => (a.announcementId || a.announcementScenarioId) === id,
      ) || scenario;
    navigate("/new-announcement", { state: { editTemplate: row } });
  };

  // Delete asks first in the app's own dialog (as the recipient lists do),
  // then removes the template and says how it went in a toast. The API lets
  // its creator, an Admin or a Campaign Manager delete it, and says so otherwise.
  const [deleting, setDeleting] = useState(null); // the template asked about
  const [toast, setToast] = useState(null);
  const [, setRemoved] = useState(0); // re-render once the live list changes
  const handleDelete = (scenario) => setDeleting(scenario);
  const confirmDelete = () => {
    const target = deleting;
    const id = target.announcementId || target.announcementScenarioId || target.id;
    const name = target.announcementScenarioName || id;
    setDeleting(null);
    api.announcements
      .remove(id, currentActor(), userContext.user?.role)
      .then(() => {
        const live = AnnouncamentScenariosJsonData.announcement;
        const at = live.findIndex((a) => (a.announcementId || a.announcementScenarioId || a.id) === id);
        if (at >= 0) live.splice(at, 1);
        setRemoved((n) => n + 1);
        if (detailModalItem && (detailModalItem.announcementId || detailModalItem.announcementScenarioId) === id) setDetailModalItem(null);
        setToast({ type: "success", title: "Announcement deleted", message: `"${name}" was deleted.` });
      })
      .catch((err) => {
        console.error("Failed to delete announcement", err);
        setToast({ type: "error", title: "Couldn't delete the announcement", message: err?.message || "Please try again." });
      });
  };

  return (
    <>
      <style>{VODAFONE_FONT_STYLE}</style>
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
              Announcement Templates
            </h1>
          </div>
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
          {/* ================================================= */}
          {/* TOOLBAR */}
          {/* ================================================= */}
          {/* Announcements and Requests & Approvals on the left; Create New,
              search, sort and Filters (its panel floats over the cards)
              right-aligned in that order, as on the Scenarios gallery. */}
          <div className="relative z-30 flex flex-wrap items-center justify-between gap-2.5 flex-shrink-0 -mt-2">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate("/announcements/history")}
                className={`h-[30px] pl-3 pr-2.5 rounded-lg text-[10px] font-voda font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer ${
                  isDark
                    ? "bg-white text-[#0B1121] hover:bg-slate-200"
                    : "bg-[#06080D] text-white hover:bg-slate-800"
                }`}
              >
                ANNOUNCEMENTS
                <span
                  className={`w-[18px] h-[18px] rounded-md flex items-center justify-center ${
                    isDark ? "bg-[#0B1121]/10" : "bg-white/15"
                  }`}
                >
                  <Megaphone className="w-3 h-3" strokeWidth={3} />
                </span>
              </button>

              <Link to="/announcements/approvals">
                <button
                  type="button"
                  className={`h-[30px] pl-3 pr-2.5 rounded-lg text-[10px] font-voda font-bold uppercase tracking-wider flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer ${
                    isDark
                      ? "bg-white text-[#0B1121] hover:bg-slate-200"
                      : "bg-[#A83D43] text-white hover:bg-[#8F3036]"
                  }`}
                >
                  Requests & Approvals
                  <span
                    className={`w-[18px] h-[18px] rounded-md flex items-center justify-center ${
                      isDark ? "bg-[#0B1121]/10" : "bg-white/15"
                    }`}
                  >
                    <NotebookPen className="w-3 h-3" strokeWidth={3} />
                  </span>
                </button>
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Link to="/new-announcement">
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

              <GalleryFilters
                isDark={isDark}
                onClearAll={() => {
                  setSelectedCampaignTypes([]);
                  setSelectedAudiences([]);
                }}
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
                    id: "audience",
                    title: "Target Audience",
                    options: targetAudiences,
                    selected: selectedAudiences,
                    onChange: (o) =>
                      setSelectedAudiences((s) => toggleOption(s, o)),
                    accent: "#16A34A",
                  },
                ]}
              />
            </div>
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
                <div
                    style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${ANNOUNCEMENT_CARD_MIN_WIDTH}px, 1fr))` }}
                    className="flex-1 min-h-0 overflow-y-auto pr-3 grid gap-4 content-start [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-md">
                    {/* START FRESH CARD: first in the gallery, as on Start
                        Campaign step 1; search and filters leave it in place. */}
                    <div
                      onClick={handleStartFresh}
                      className={`relative p-4 rounded-3xl border transition-all duration-150 cursor-pointer flex flex-col justify-between overflow-hidden select-none w-full h-[270px] shadow-2xs hover:shadow-md ${
                        isDark
                          ? "bg-white text-black border-slate-200"
                          : "bg-black text-white border-black/20"
                      }`}
                    >
                      {/* Top Bar: "No Template Needed" Badge with Green Dot */}
                      <div className="flex items-center justify-between mb-1.5 z-10">
                        <div
                          className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[9px] font-bold shadow-2xs ${
                            isDark ? "bg-black/95 text-white/90" : "bg-white/95 text-black/90"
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
                          className={`text-[9.5px] font-medium line-clamp-8 leading-relaxed ${
                            isDark ? "text-black/80" : "text-white/80"
                          }`}
                        >
                          <strong className={isDark ? "text-black" : "text-white"}>
                            Description:{" "}
                          </strong>
                          Start with a completely blank announcement without a predefined template. Write your own sender details, subject and message, then choose who receives it and whether a training path is attached.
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
                          className={`px-3.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                            isDark
                              ? "bg-black/95 hover:bg-black/90 text-white border-black/20"
                              : "bg-white/95 hover:bg-white/90 text-black border-white/20"
                          }`}
                        >
                          <span>Let's Go</span>
                          <ArrowRight className="w-3 h-3 stroke-[2.5]" />
                        </button>
                      </div>

                      {/* 3D Asset: attached to the walls, cropped ~5% bottom and right */}
                      <div className="absolute -right-[5%] -bottom-[5%] w-[115px] h-[115px] pointer-events-none select-none flex items-center justify-center overflow-hidden">
                        <img
                          src={startFreshImage}
                          alt="Start Fresh"
                          className="w-full h-full object-contain filter drop-shadow-md"
                          loading="eager"
                        />
                      </div>
                    </div>

                    {filteredAnnouncements.length === 0 && (
                      <div
                        className={`h-[270px] flex items-center justify-center font-bold text-sm ${
                          isDark ? "text-white" : "text-[#0B1121]"
                        }`}
                      >
                        No announcements found.
                      </div>
                    )}

                    {filteredAnnouncements.map((scenario, cardIndex) => {
                      const dotColor =
                        INTENSITY_COLORS[scenario.intensityColor] ||
                        INTENSITY_COLORS.yellow;

                      // Six background colors, rotating by visible card position.
                      const cardBackgroundTheme =
                        CARD_BACKGROUND_THEMES[
                          cardIndex % CARD_BACKGROUND_THEMES.length
                        ];

                      const isOddCard = cardIndex % 2 === 0;

                      // Button colors follow the alternating card background.
                      const cardButtonTheme = isOddCard
                        ? {
                            // Muted red cards
                            lightBg: "#A83D43",
                            lightHover: "#8F3036",
                            lightText: "#7E292F",
                            lightBorder: "#A83D43",

                            darkBg: "#C65A60",
                            darkHover: "#D66B70",
                            darkText: "#F2B7BA",
                            darkBorder: "#C65A60",
                          }
                        : {
                            // Cool grey cards
                            lightBg: "#414854",
                            lightHover: "#303640",
                            lightText: "#30343B",
                            lightBorder: "#414854",

                            darkBg: "#596273",
                            darkHover: "#687488",
                            darkText: "#D6DAE1",
                            darkBorder: "#788396",
                          };

                      const resolvedImageSrc = getScenarioImage(
                        scenario.announcementCoverImageID,
                      );

                      return (
                        <div
                          key={scenario._key}
                          style={{
                            backgroundColor: isDark
                              ? cardBackgroundTheme.bgDark
                              : cardBackgroundTheme.bgLight,

                            borderColor: isDark
                              ? cardBackgroundTheme.borderDark
                              : cardBackgroundTheme.borderLight,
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
      p-4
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
                              <span>{scenario.announcementScenarioId}</span>
                            </div>

                            <div className="flex items-center gap-1 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                              <span>
                                Created on: {scenario.announcementCreatedOn}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailModalItem(scenario);
                                  setDetailModalCardTheme(cardBackgroundTheme);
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
                            name={scenario.announcementScenarioName}
                            description={scenario.announcementDescription}
                            type={scenario.announcementCampaignType}
                          />

                          {/* ================================================= */}
                          {/* IMAGE — BOTTOM RIGHT */}
                          {/* ================================================= */}
                          {resolvedImageSrc && (
                            <div className="absolute -right-[10%] -bottom-[10%] w-[135px] h-[135px] pointer-events-none select-none flex items-center justify-center overflow-hidden">
                              <img
                                src={resolvedImageSrc}
                                alt={scenario.announcementScenarioName}
                                className="w-full h-full object-contain object-bottom-right"
                                loading="eager"
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                            </div>
                          )}

                          {/* ================================================= */}
                          {/* BOTTOM ACTIONS — EDIT + DELETE */}
                          {/* ================================================= */}
                          <div className="absolute left-4 bottom-4 flex items-center gap-1.5 z-20">
                            {/* Edit */}
                            {/* Edit */}
                            <button
                              type="button"
                              aria-label={`Edit ${scenario.announcementScenarioName || "announcement"}`}
                              title="Edit"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEdit(scenario);
                              }}
                              className={`
    h-[26px]
    px-2
    rounded-xl
    text-[9.5px]
    font-bold
    flex
    items-center
    justify-center
    gap-1
    border
    transition-colors
    cursor-pointer
    ${isDark ? "bg-white/5 hover:bg-white/10" : "bg-white/60 hover:bg-white/90"}
  `}
                              style={{
                                color: isDark
                                  ? cardButtonTheme.darkText
                                  : cardButtonTheme.lightText,
                                borderColor: isDark
                                  ? cardButtonTheme.darkBorder
                                  : cardButtonTheme.lightBorder,
                              }}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>

                            {/* Delete */}
                            <button
                              type="button"
                              aria-label={`Delete ${scenario.announcementScenarioName || "announcement"}`}
                              title="Delete"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete(scenario);
                              }}
                              className="
          h-[26px]
          px-2
          rounded-xl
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
        "
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUseScenario(scenario);
                              }}
                              className={`
    h-[26px]
    px-1
    rounded-xl
    border
    text-[10px]
    font-bold
    transition-all
    cursor-pointer
    flex
    items-center
    gap-2
    shadow-2xs
    hover:scale-105
    active:scale-95
    z-10
  `}
                              style={{
                                backgroundColor: isDark
                                  ? cardButtonTheme.darkBg
                                  : cardButtonTheme.lightBg,
                                borderColor: isDark
                                  ? cardButtonTheme.darkBorder
                                  : cardButtonTheme.lightBorder,
                                color: "#FFFFFF",
                              }}
                            >
                              <span>Use This</span>
                              <ArrowRight className="w-3 h-4 stroke-[2.5]" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
              </main>
            </div>
            {/* ========================================================================= */}
            {/* ── 🌟 FULL SCENARIO SPECIFICATIONS MODAL                                 */}
            {/* ========================================================================= */}
            {detailModalItem && (
              <Overlay onClose={() => { setDetailModalItem(null); setPreviewEmailHtml(null); }} className="bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
                {(() => {
                  const difficultyTheme =
                    DIFFICULTY_THEMES[detailModalItem.announcementDifficulty] ||
                    DIFFICULTY_THEMES.Low;

                  const modalCardTheme =
                    detailModalCardTheme || CARD_BACKGROUND_THEMES[0];

                  return (
                    <div
                      style={{
                        backgroundColor: isDark
                          ? modalCardTheme.bgDark
                          : modalCardTheme.bgLight,
                        borderColor: isDark
                          ? modalCardTheme.borderDark
                          : modalCardTheme.border,
                      }}
                      className="w-full max-w-3xl rounded-[18px] border-2 p-6 sm:p-7 relative overflow-hidden shadow-2xl flex flex-col gap-4 text-slate-900 dark:text-white animate-in fade-in zoom-in-95 duration-150"
                    >
                      {/* Top Bar: Pill Badge (Left) + Go Back Button (Right) */}
                      <div className="flex items-center justify-between">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-white/90 dark:bg-black/60 shadow-2xs text-slate-900 dark:text-white">
                          <span className="w-2 h-2 rounded-full bg-[#E60000]" />
                          <span>{detailModalItem.announcementScenarioId}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setDetailModalItem(null);
                            setDetailModalCardTheme(null);
                          }}
                          className="px-4 py-1.5 rounded-xl bg-slate-500/80 hover:bg-slate-600 text-white font-bold text-xs uppercase cursor-pointer transition-colors"
                        >
                          Go Back
                        </button>
                      </div>

                      {/* Title & Description */}
                      <div className="flex flex-col gap-1">
                        <h3 className="text-xl font-black tracking-tight text-slate-950 dark:text-white">
                          {detailModalItem.announcementScenarioName}
                        </h3>
                        <p className="text-[12px] font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                          <strong>Description: </strong>
                          {detailModalItem.announcementDescription}
                        </p>
                        <div className="text-[11px] font-bold text-slate-800 dark:text-slate-300 mt-0.5">
                          Created on: {detailModalItem.announcementCreatedOn}
                        </div>
                      </div>

                      <div className="w-full h-px bg-slate-400/30 dark:bg-white/10" />

                      {/* 2x2 Specifications Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-6 text-[12px] font-medium text-slate-800 dark:text-slate-200">
                        <div>
                          <strong>Campaign Type: </strong>
                          <span>
                            {detailModalItem.announcementCampaignType}
                          </span>
                        </div>

                        <div>
                          <strong>Target Audience: </strong>
                          <span>
                            {detailModalItem.announcementTargetAudience}
                          </span>
                        </div>
                        <div>
                          <strong>Difficulty: </strong>
                          <span
                            className={`font-bold ${difficultyTheme.diffTextColor}`}
                          >
                            {detailModalItem.announcementDifficulty}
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
                              {detailModalItem.announcementSenderEmailId}
                            </span>
                          </div>
                          <div>
                            <strong>Landing Page Id: </strong>
                            <span className="font-mono-tech">
                              {detailModalItem.announcementLandingPageId ||
                                "LP-001"}
                            </span>
                          </div>
                          <div>
                            <strong>Sender Name: </strong>
                            <span>
                              {detailModalItem.announcementSenderName}
                            </span>
                          </div>
                          <div>
                            <strong>Training Id: </strong>
                            <span className="font-mono-tech">
                              {detailModalItem.announcementTrainingId ||
                                "TP-005"}
                            </span>
                          </div>
                          <div className="sm:col-span-2">
                            <strong>Email Subject: </strong>
                            <span>
                              {detailModalItem.announcementEmailSubject}
                            </span>
                          </div>
                        </div>

                        {/* Preview Email Body Button */}
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewEmailHtml(
                                detailModalItem.announcementEmailBody,
                              )
                            }
                            className="px-3 py-1 rounded-lg bg-white/90 dark:bg-black/60 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-white/15 text-[10.5px] font-bold flex items-center gap-1.5 hover:bg-white shadow-2xs cursor-pointer"
                          >
                            <span>Preview Email Body</span>
                            <Eye className="w-3.5 h-3.5" />
                          </button>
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
            {previewEmailHtml && (
              <Overlay onClose={() => setPreviewEmailHtml(null)} className="bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
                <div className="w-full max-w-2xl bg-white dark:bg-[#181A20] rounded-2xl overflow-hidden shadow-2xl border border-white/20 flex flex-col">
                  <div className="px-5 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between bg-slate-100 dark:bg-[#121418]">
                    <span className="text-xs font-bold text-slate-900 dark:text-white uppercase">
                      Simulated Email Payload Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewEmailHtml(null)}
                      className="p-1 rounded text-slate-400 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="p-4 bg-black/5 dark:bg-black/40">
                    {/* the email in a sealed frame: its own styles can't reach the
                        app, nothing in it runs, and sample values fill the fx */}
                    <div className="h-[60vh] rounded-xl overflow-hidden border border-slate-200 bg-white shadow-xs">
                      <FittedPageFrame html={String(previewEmailHtml || "")} title="Email preview" background="#ffffff" />
                    </div>
                  </div>
                </div>
              </Overlay>
            )}
          </div>
        </div>
      </div>

      <DraftDialog
        open={Boolean(deleting)}
        isDark={isDark}
        tone="danger"
        title="Delete this announcement?"
        body="It will be removed from the gallery for everyone, and this action can't be undone."
        detail={
          deleting && (
            <div className="flex flex-col items-center gap-2 font-normal text-center">
              {/* the template on one line: its id, its name, its type */}
              <div className="w-full flex items-center justify-center gap-2 min-w-0">
                <span className="flex-shrink-0 px-2 py-0.5 rounded-full bg-white dark:bg-black/40 border border-black/5 dark:border-white/10 text-[9.5px] font-bold font-mono flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                  {deleting.announcementScenarioId || deleting.announcementId}
                </span>
                <span className="min-w-0 truncate text-[13px] font-bold font-voda leading-snug" title={deleting.announcementScenarioName}>
                  {deleting.announcementScenarioName}
                </span>
              </div>
              <div className="w-full grid grid-cols-2 pt-2 mt-0.5 border-t border-black/5 dark:border-white/10 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="flex items-center justify-center gap-1.5 border-r border-black/5 dark:border-white/10 min-w-0">
                  <Megaphone className="w-3.5 h-3.5 flex-shrink-0 text-[#E60000]" />
                  <span className="truncate">{deleting.announcementCampaignType || "Announcement"}</span>
                </span>
                <span className="flex items-center justify-center min-w-0">
                  <span className="truncate">{deleting.announcementTargetAudience || "All users"}</span>
                </span>
              </div>
            </div>
          )
        }
        primaryLabel="Delete"
        onPrimary={confirmDelete}
        secondaryLabel="Cancel"
        onSecondary={() => setDeleting(null)}
      />

      {toast && (
        <Toast message={toast.message} type={toast.type} title={toast.title} duration={3500} onClose={() => setToast(null)} />
      )}
    </>
  );
};

export default Announcement;
