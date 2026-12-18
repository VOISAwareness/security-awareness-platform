import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { api } from "../../services/api";
import { actorFor } from "../../services/identity";
import { GAMIFICATION_EVENTS, eventName } from "../../services/gamificationPoints";
import { campaignPoints, canEditPoints, pointsNow, pointsOpen } from "../../services/campaignPoints";
import { useGamificationRules } from "../../services/useGamificationRules";
import Toast from "../../GlobalComponents/Toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  Mail,
  MousePointer,
  AlertTriangle,
  ShieldCheck,
  GraduationCap,
  Award,
  ArrowLeft,
} from "lucide-react";
import gamificationJsonData from "./GamificationData.json";
import { PAGE_SCALE } from '../../shared/SharedStyles';

// =========================================================================
// 🎛️ SCALE CONTROL & BRAND CONSTANTS
// =========================================================================

// 🌟 DEDICATED SCALE CONTROL FOR THE 6 GALLERY ITEMS (0.85 = 85%, 0.88 = 88%, etc.)
const VarGamificationGalleryItemsScale = 1.15;

const VarOverallRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@700;800;900&family=JetBrains+Mono:wght@500;600;700&display=swap');
  
  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Montserrat', 'Plus Jakarta Sans', sans-serif;
    font-weight: 900;
  }
  .font-mono-tech {
    font-family: 'JetBrains Mono', monospace;
  }
  .rounded-3xl { border-radius: ${Math.round(24 * VarOverallRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(18 * VarOverallRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important; }
`;

// Helper to format today's date matching "01-Aug-2026" / "1-Aug-26" pattern
const getFormattedTodayDate = (value) => {
  // a saved time (ISO), else today
  const parsed = value ? new Date(value) : null;
  const d = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const day = String(d.getDate()).padStart(2, "0");
  const month = months[d.getMonth()];
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
};

// Base UI Configuration merged with dynamic columns from GamificationData.json
const BASE_RULES_CONFIG = [
  {
    id: "opened",
    title: "OPENED",
    description: `Triggered when a recipient \nopens the simulated \nphishing email`,
    currentPoints: 0,
    tagBg: "#f9e9bc", // Soft Amber/Yellow
    icon: Mail,
    lastModified: "01-Aug-2026",
  },
  {
    id: "clicked",
    title: "CLICKED",
    description: `Triggered when a recipient \nclicks a suspicious link \nin the email`,
    currentPoints: -30,
    tagBg: "#fbbfbf", // Soft Coral/Salmon
    icon: MousePointer,
    lastModified: "01-Aug-2026",
  },
  {
    id: "compromised",
    title: "COMPROMISED",
    description: `Triggered when a recipient \nsubmits credentials or downloads \nattachments`,
    currentPoints: -50,
    tagBg: "#fc8888", // Soft Crimson/Red
    icon: AlertTriangle,
    lastModified: "01-Aug-2026",
  },
  {
    id: "reported",
    title: "REPORTED",
    description: `Triggered when a recipient \nreports the simulated \nphishing email`,
    currentPoints: 80,
    tagBg: "#f3e7fd", // Soft Lavender/Purple
    icon: ShieldCheck,
    lastModified: "01-Aug-2026",
  },
  {
    id: "trained",
    title: "TRAINED",
    description: `Triggered when a recipient \ncompletes assigned mandatory \ntraining`,
    currentPoints: 30,
    tagBg: "#d0fbdf", // Soft Mint/Green
    icon: GraduationCap,
    lastModified: "01-Aug-2026",
  },
  {
    id: "evaluated",
    title: "EVALUATED",
    description: `Triggered when a recipient \npasses the post-training \nevaluation assessment`,
    currentPoints: 30,
    tagBg: "#defcf3", // Soft Cyan/Teal
    icon: Award,
    lastModified: "01-Aug-2026",
  },
];

// Merge rule rows (PointsAssigned, LastModifiedOn, ModifiedBy) into the cards.
// The saved rules come from the API; the bundled JSON only fills the cards
// until it answers.
const buildElements = (rows) =>
  BASE_RULES_CONFIG.map((item) => {
    const jsonRow = (rows || []).find(
      (row) =>
        row?.EventOperation?.trim().toLowerCase() === item.id.toLowerCase(),
    );

    return {
      ...item,
      currentPoints:
        jsonRow && jsonRow.PointsAssigned !== undefined
          ? Number(jsonRow.PointsAssigned)
          : item.currentPoints,
      lastModified:
        jsonRow && jsonRow.LastModifiedOn
          ? jsonRow.LastModifiedOn
          : item.lastModified,
      modifiedBy: jsonRow ? jsonRow.ModifiedBy : "",
    };
  });

const INITIAL_GAMIFICATION_DATA = buildElements(gamificationJsonData);

// A campaign's own points as rule rows, for the same cards: what the page
// shows when the campaign wizard opens it for one campaign.
const campaignRows = (campaign, enginePoints) => {
  const { points } = campaignPoints(campaign, enginePoints);
  const at = campaign?.pointsModifiedAt ? getFormattedTodayDate(campaign.pointsModifiedAt) : undefined;
  return GAMIFICATION_EVENTS.filter((name) => points[name] !== null).map((name) => ({
    EventOperation: name,
    PointsAssigned: points[name],
    LastModifiedOn: at,
    ModifiedBy: campaign?.pointsModifiedBy || "",
  }));
};

// =========================================================================
// 🌟 2-SECOND TODDLE ANIMATED LOGO BADGE (INITIAL + ON HOVER)
// =========================================================================
const AnimatedLogoBadge = ({ icon: Icon, tagBg, isDark, animTriggerKey }) => {
  return (
    <motion.div
      key={animTriggerKey}
      initial={{ rotate: 0, scale: 1, y: 0 }}
      animate={{
        rotate: [0, -14, 12, -8, 6, -2, 0],
        scale: [1, 1.15, 0.97, 1.09, 0.99, 1],
        y: [0, -3.5, 2, -1.5, 1, 0],
      }}
      transition={{
        duration: 2,
        ease: [0.22, 1, 0.36, 1],
        times: [0, 0.18, 0.38, 0.58, 0.76, 0.9, 1],
      }}
      className="relative flex items-center justify-center w-8 h-8 rounded-lg shadow-xs flex-shrink-0"
      style={{
        backgroundColor: isDark ? "rgba(255,255,255,0.06)" : "#FFFFFF",
        border: isDark
          ? "1px solid rgba(255,255,255,0.12)"
          : "1px solid rgba(0,0,0,0.07)",
      }}
    >
      {/* Ambient background glow matching card theme */}
      <div
        className="absolute inset-0 rounded-lg opacity-40 blur-[3px]"
        style={{ backgroundColor: tagBg }}
      />
      <Icon
        className="w-4 h-4 relative z-10"
        style={{ color: isDark ? "#FFFFFF" : "#1E2026" }}
        strokeWidth={2.3}
      />
    </motion.div>
  );
};

// As a pop-up over the campaign wizard (GamificationPointsPopup): `campaignId`
// for that campaign's own points (none: the engine's defaults), `onClose` for
// its Done button, `onSaved` with the points as saved, so the wizard shows them.
const GamificationEngine = ({ campaignId: campaignIdProp = null, onClose = null, onSaved = null } = {}) => {
  const { isDark, user } = useUserType?.() || { isDark: false };
  const [elements, setElements] = useState(INITIAL_GAMIFICATION_DATA);
  const navigate = useNavigate();
  const location = useLocation();
  // Set when another screen (the campaign wizard) sent the user here.
  const returnTo = location.state?.returnTo || null;
  const { rows: loadedRules, version: loadedVersion, points: enginePoints, error: engineError } =
    useGamificationRules({ withVersion: true });
  // Opened from the campaign wizard for one campaign: the same cards, for that
  // campaign's own points (services/campaignPoints.js). Saved on the campaign
  // (PUT /campaigns/{id}/points), never in the Gamification Engine, so no other
  // campaign changes. Without a campaign: the engine, the defaults new
  // campaigns start with.
  const campaignId = campaignIdProp || location.state?.campaignId || null;
  const [campaign, setCampaign] = useState(null);
  const [campaignError, setCampaignError] = useState(null);
  useEffect(() => {
    if (!campaignId) return undefined;
    let live = true;
    api.campaigns
      .get(campaignId)
      .then((row) => {
        if (live) setCampaign(row || null);
      })
      .catch((e) => {
        if (live) setCampaignError(e);
      });
    return () => {
      live = false;
    };
  }, [campaignId]);
  const mayEdit = campaignId
    ? Boolean(campaign) && canEditPoints(campaign, { role: user?.role, actor: actorFor(user) })
    : true;
  const loadError = campaignId ? campaignError : engineError;
  // The rules as last read (loaded, or handed back by a refused change) and
  // their version, sent back with each change: a change someone else saved
  // meanwhile is never overwritten (409 RULES_CHANGED).
  const [freshRules, setFreshRules] = useState(null);
  const ownRows = useMemo(
    () => (campaign ? campaignRows(campaign, enginePoints) : null),
    // enginePoints is a new object each render; the engine's rows are what matter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [campaign, loadedRules],
  );
  const savedRules = campaignId ? ownRows : freshRules || loadedRules;
  const [rulesVersion, setRulesVersion] = useState(null);
  const version = rulesVersion ?? loadedVersion ?? undefined;
  const [savingId, setSavingId] = useState(null);

  // Per-card hover animation trigger counters (Initial value 0 triggers 2-second animation on mount)
  const [hoverKeys, setHoverKeys] = useState(() =>
    INITIAL_GAMIFICATION_DATA.reduce(
      (acc, item) => ({ ...acc, [item.id]: 0 }),
      {},
    ),
  );

  // Editable draft values for input steppers
  const [draftInputs, setDraftInputs] = useState(() =>
    INITIAL_GAMIFICATION_DATA.reduce(
      (acc, item) => ({ ...acc, [item.id]: item.currentPoints }),
      {},
    ),
  );

  const [toastMessage, setToastMessage] = useState("");
  const [toastIsError, setToastIsError] = useState(false);

  const showToast = (message, isError = false) => {
    setToastIsError(isError);
    setToastMessage(message);
  };

  // Replace the bundled defaults with the saved rules once they load. Runs
  // only when the API answers, so it never overwrites what is being typed.
  useEffect(() => {
    if (!savedRules) return;
    const next = buildElements(savedRules);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from the API response
    setElements(next);
    setDraftInputs(
      next.reduce(
        (acc, item) => ({ ...acc, [item.id]: item.currentPoints }),
        {},
      ),
    );
  }, [savedRules]);

  // Trigger animation once per hover
  const handleCardMouseEnter = (id) => {
    setHoverKeys((prev) => ({
      ...prev,
      [id]: (prev[id] || 0) + 1,
    }));
  };

  // Handle Steppers
  const handleStep = (id, delta) => {
    setDraftInputs((prev) => ({
      ...prev,
      [id]: (Number(prev[id]) || 0) + delta,
    }));
  };

  // Handle Direct Input Change
  const handleInputChange = (id, val) => {
    setDraftInputs((prev) => ({
      ...prev,
      [id]: val,
    }));
  };

  // One card's new points for this campaign: its whole set, against the
  // version read. If someone else saved first, theirs are shown instead.
  const saveCampaignPoint = async (id, val, target) => {
    const points = Object.fromEntries(
      elements.map((item) => [eventName(item.id), Number(item.currentPoints)]),
    );
    points[eventName(id)] = val;
    setSavingId(id);
    try {
      const saved = await api.campaigns.setPoints(campaignId, {
        points,
        pointsVersion: Number(campaign?.pointsVersion) || 0,
        actor: actorFor(user),
        role: user?.role || "",
      });
      setCampaign((prev) => ({ ...(prev || {}), ...saved }));
      onSaved?.(saved);
      showToast(`Updated ${target?.title} to ${val > 0 ? `+${val}` : val} points for this campaign`);
    } catch (e) {
      const now = pointsNow(e);
      if (now) {
        setCampaign((prev) => ({ ...(prev || {}), ...now }));
        onSaved?.(now);
      }
      showToast(e?.message || `Could not update ${target?.title}`, true);
    } finally {
      setSavingId(null);
    }
  };

  // Save the new points for one rule. The server stamps the date and who
  // changed it; the card shows what was actually saved.
  const handleUpdate = async (id) => {
    const target = elements.find((e) => e.id === id);
    const val = Number(draftInputs[id]);
    if (draftInputs[id] === "" || !Number.isInteger(val)) {
      showToast(`Enter a whole number of points for ${target?.title}`, true);
      return;
    }

    if (campaignId) {
      await saveCampaignPoint(id, val, target);
      return;
    }
    setSavingId(id);
    try {
      const answer = await api.gamificationRules.update(
        eventName(id),
        val,
        actorFor(user),
        version,
      );
      // { data: the rule, version } (an older API: the rule itself)
      const saved = answer && typeof answer === "object" && "data" in answer ? answer.data : answer;
      if (Number.isInteger(answer?.version)) setRulesVersion(answer.version);
      const points = Number(saved?.PointsAssigned ?? val);
      setElements((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                currentPoints: points,
                lastModified: saved?.LastModifiedOn || getFormattedTodayDate(),
                modifiedBy: saved?.ModifiedBy || item.modifiedBy,
              }
            : item,
        ),
      );
      showToast(
        `Updated ${target?.title} to ${points > 0 ? `+${points}` : points} points`,
      );
    } catch (e) {
      const now = e?.status === 409 ? e?.payload : null;
      if (now && Array.isArray(now.data)) {
        // someone else saved first: show the rules as they are now
        setFreshRules(now.data);
        if (Number.isInteger(now.version)) setRulesVersion(now.version);
      }
      showToast(e?.message || `Could not update ${target?.title}`, true);
    } finally {
      setSavingId(null);
    }
  };

  // Inner L-Container background color matching theme
  const containerBg = isDark ? "#202127" : "#EEF2F6";

  return (
    <>
      <style>{VODAFONE_FONT_STYLE}</style>

      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3.5 -mt-2 select-none font-sans flex flex-col gap-3 h-full"
      >
        {/* ========================================================================= */}
        {/* ── 1. TOP FULL-WIDTH SECTION BAR: "GAMIFICATION ENGINE" ───────────────── */}
        {/* ========================================================================= */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase">
              {campaignId
                ? `GAMIFICATION POINTS${campaign?.campaignTitle ? ` · ${campaign.campaignTitle}` : ""}`
                : "GAMIFICATION ENGINE"}
            </h1>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                isDark
                  ? "bg-[#0B1121] text-white hover:bg-black"
                  : "bg-white text-[#06080D] hover:bg-slate-100"
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              Done
            </button>
          ) : returnTo && (
            <button
              type="button"
              onClick={() => navigate(returnTo)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                isDark
                  ? "bg-[#0B1121] text-white hover:bg-black"
                  : "bg-white text-[#06080D] hover:bg-slate-100"
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to campaign
            </button>
          )}
        </div>

        {loadError && (
          <div className="w-full px-4 py-2 rounded-xl text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-400/20">
            Could not load the saved scores ({loadError.message}). Showing the
            default scores; updates may not save.
          </div>
        )}

        <div
          data-testid="points-scope"
          className={`w-full px-4 py-2 rounded-xl text-[11px] font-semibold border ${
            isDark ? "bg-white/5 text-white/85 border-white/10" : "bg-slate-50 text-slate-700 border-slate-200"
          }`}
        >
          {!campaignId
            ? "Default points: every new campaign starts with these. Campaigns already created keep their own points."
            : !campaign
              ? "Loading this campaign's points…"
              : mayEdit
                ? "These points are for this campaign only. Everyone in it earns them; the Gamification Engine and other campaigns are not changed. They are fixed once the campaign is approved."
                : pointsOpen(campaign)
                  ? "Only this campaign's creator, an Admin or a Campaign Manager can change its points."
                  : "These points are fixed: the campaign has been approved or rejected."}
        </div>

        {/* ========================================================================= */}
        {/* ── 2. LARGE WRAPPER CONTAINER (WHITE IN LIGHT / BLACK IN DARK) ────────── */}
        {/* ========================================================================= */}
        <div
          className={`w-full p-4 sm:p-5 rounded-2xl border transition-all duration-300 flex-1 min-h-0 flex flex-col ${
            isDark
              ? "bg-[#15161A] border-white/10 text-white shadow-xl"
              : "bg-white border-slate-200 text-slate-900 shadow-sm"
          }`}
        >
          {/* ── 6 SEAMLESS L-SHAPED BENTO ITEMS (Controlled via VarGamificationGalleryItemsScale) ── */}
          <div
            style={{ zoom: VarGamificationGalleryItemsScale }}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 lg:grid-rows-2 gap-4 w-full flex-1 min-h-0"
          >
            {elements.map((item) => {
              const currentPointsDisplay =
                item.currentPoints > 0
                  ? `+${item.currentPoints}`
                  : item.currentPoints;

              return (
                <div
                  key={item.id}
                  onMouseEnter={() => handleCardMouseEnter(item.id)}
                  className="relative w-full flex flex-col transition-all duration-300"
                >
                  {/* ── TOP TIER: [Left Floating Pill] + [Right L-Head]. The card fills its
                      grid row; the extra height is shared 4:3 between this tier and the
                      shelf below, and each spreads its content instead of stretching it. ── */}
                  <div className="flex items-stretch w-full flex-[4] min-h-[100px]">
                    {/* 1. Left Colored Tag Pill */}
                    <div
                      className="relative overflow-hidden w-[40%] rounded-lg p-2.5 sm:p-3 mb-2 flex flex-col justify-start flex-shrink-0 mr-2.5 shadow-2xs"
                      style={{ backgroundColor: item.tagBg }}
                    >
                      <div className="relative z-10">
                        <h3 className="text-[13.5px] font-bold font-voda uppercase tracking-tight text-black leading-tight">
                          {item.title}
                        </h3>
                        <p className="text-[9px] font-normal text-black/85 leading-snug mt-1.5 whitespace-pre-line">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    {/* 2. Right L-Head (Continuous with Bottom Shelf) */}
                    <div
                      className={`flex-1 rounded-t-lg rounded-tr-lg p-3 flex flex-col justify-between relative ${
                        isDark ? "text-white" : "text-slate-900"
                      }`}
                      style={{ backgroundColor: containerBg }}
                    >
                      {/* Top Header Row with Title + Toddle Animated Logo */}
                      <div className="flex items-start justify-between">
                        <h4 className="text-[12.5px] -mt-1 font-bold font-voda uppercase tracking-tight leading-tight">
                          CURRENT
                          <br />
                          POINTS
                        </h4>

                        {/* 🌟 Animated Logo Badge (Runs on mount & on hover) */}
                        <AnimatedLogoBadge
                          icon={item.icon}
                          tagBg={item.tagBg}
                          isDark={isDark}
                          animTriggerKey={hoverKeys[item.id]}
                        />
                      </div>

                      {/* The points, in the middle of the panel */}
                      <div className="flex-1 flex items-center">
                        <div className="text-[24px] sm:text-[30px] font-bold font-voda leading-none">
                          {currentPointsDisplay}
                        </div>
                      </div>

                      <p
                        className={`text-[8px] font-normal leading-tight ${isDark ? "text-slate-400" : "text-slate-500"}`}
                      >
                        Last Modified on: {item.lastModified}
                      </p>

                      {/* 🌟 Concave Arc Fillet smoothly rounding the L-junction */}
                      <svg
                        className="absolute -bottom-px -left-[14px] w-[14px] h-[14px] pointer-events-none z-20 overflow-visible"
                        viewBox="0 0 14 14"
                        fill="none"
                      >
                        <path
                          d="M 0,14 A 14,14 0 0 0 14,0 V 14 H 0 Z"
                          fill={isDark ? "#202127" : "#f1f3f7"}
                        />
                      </svg>
                    </div>
                  </div>

                  {/* ── BOTTOM TIER: Continuous L-Shelf Underneath ── */}
                  <div
                    className="w-full p-3 flex-[3] min-h-[100px] rounded-lg rounded-tl-lg flex flex-col items-center justify-center gap-2.5 -mt-px"
                    style={{ backgroundColor: containerBg }}
                  >
                    {/* Compact Input Pill with Steppers [- | +] */}
                    <div
                      className={`w-full max-w-[220px] px-2.5 py-1 rounded-lg border flex items-center justify-between shadow-2xs ${
                        isDark
                          ? "bg-[#292B35] border-white/10 text-white"
                          : "bg-white border-slate-200 text-slate-900"
                      }`}
                    >
                      {/* Numeric Value Input */}
                      <input
                        type="number"
                        value={draftInputs[item.id] ?? ""}
                        onChange={(e) =>
                          handleInputChange(item.id, e.target.value)
                        }
                        className="bg-transparent font-bold text-[13px] text-center w-20 -ml-5 outline-none"
                      />

                      {/* Right Stepper [- | +] */}
                      <div
                        className={`px-2 py-0.5 rounded-md flex items-center gap-2 font-bold text-[11px] select-none ${
                          isDark
                            ? "bg-white/10 text-slate-200"
                            : "bg-[#EEF2F6] text-slate-700"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleStep(item.id, -5)}
                          className="hover:text-red-500 cursor-pointer transition-colors px-0.5 font-bold leading-none"
                          title="Decrease 5 pts"
                        >
                          –
                        </button>
                        <span className="opacity-30">|</span>
                        <button
                          type="button"
                          onClick={() => handleStep(item.id, 5)}
                          className="hover:text-green-500 cursor-pointer transition-colors px-0.5 font-bold leading-none"
                          title="Increase 5 pts"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    {/* Compact UPDATE Button */}
                    <button
                      type="button"
                      onClick={() => handleUpdate(item.id)}
                      disabled={savingId === item.id || !mayEdit}
                      className={`w-full max-w-[120px] h-8 sm:h-10 md:h-6 rounded-lg text-[9px] font-bold uppercase tracking-wider transition-all cursor-pointer shadow-xs active:scale-98 flex items-center justify-center disabled:opacity-60 disabled:cursor-wait ${
                        isDark
                          ? "bg-[#32353E] hover:bg-[#3D404A] text-white border border-white/10"
                          : "bg-[#373A40] hover:bg-[#25272B] text-white"
                      }`}
                    >
                      {savingId === item.id ? "SAVING…" : "UPDATE"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 3. TOAST CONFIRMATION NOTIFICATION ─────────────────────────────────── */}
        {/* ========================================================================= */}
        {toastMessage && (
          <Toast
            message={toastMessage}
            type={toastIsError ? "error" : "success"}
            duration={toastIsError ? 4000 : 2500}
            onClose={() => setToastMessage("")}
          />
        )}
      </div>
    </>
  );
};

export default GamificationEngine;
