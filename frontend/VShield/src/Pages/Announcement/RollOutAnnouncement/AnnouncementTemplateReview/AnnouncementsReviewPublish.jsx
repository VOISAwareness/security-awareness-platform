import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import Toast from "../../../../GlobalComponents/Toast";
import {
  Check,
  Calendar,
  Eye,
  Send,
  X,
  Users,
  CheckCircle2,
} from "lucide-react";
import { announcementTemplatesLive, saveRollout, updateRollout, useAnnouncementData, userListsLive } from "../../../../services/announcements";
// Templates and user lists from the backend (services/announcements.js),
// kept in objects shaped like the sample files they replace.
const announcamentScenariosJsonData = announcementTemplatesLive;
const userDLsJson = userListsLive;
import { wantsTrainingPath } from "../../../../services/announcementActions";
import { expiryText, rolloutMissing, rolloutSteps, stepNumber } from "../../../../services/announcementTraining";
import initialLandingCatalogues from "../../../LandingPageCatalogue/LandingPageCatalogues.json";
import gamificationCardLogo from "../../../../assets/GamificationCardLogoStartNewCamapignScreen.png";
import { PAGE_SCALE } from '../../../../shared/SharedStyles';
import { formatDateTime as formatAppDateTime } from '../../../../shared/dateTime';
import EmailBodyPreviewModal from "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal";

// =========================================================================
// 🎛️ SCALE & THEME CONSTANTS (STRICTLY PRESERVED & MATCHED TO CAMPAIGN EMAIL)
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

  /* Custom Slim Light Scrollbar */
  .custom-light-scrollbar {
    scrollbar-width: thin;
    scrollbar-color: #CBD5E1 transparent;
  }
  .custom-light-scrollbar::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .custom-light-scrollbar::-webkit-scrollbar-track {
    background: transparent;
  }
  .custom-light-scrollbar::-webkit-scrollbar-thumb {
    background-color: #CBD5E1;
    border-radius: 9999px;
  }
  .custom-light-scrollbar::-webkit-scrollbar-thumb:hover {
    background-color: #94A3B8;
  }
  .dark .custom-light-scrollbar {
    scrollbar-color: rgba(255, 255, 255, 0.25) transparent;
  }
  .dark .custom-light-scrollbar::-webkit-scrollbar-thumb {
    background-color: rgba(255, 255, 255, 0.25);
  }
`;

const AnnouncementsReviewPublish = () => {
  // Templates and user lists from the backend (services/announcements.js).
  useAnnouncementData();
  const navigate = useNavigate();
  const userContext = useUserType?.() || {};
  const userRole = userContext?.user?.role || "";
  const canPublish = userRole === "Admin" || userRole === "Campaign Manager";

  const containerRef = useRef(null);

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

  // Read saved draft from previous steps
  const [draft] = useState(() => {
    try {
      const stored = localStorage.getItem(
        "voisshield_active_announcement_draft",
      );
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  // Changing a rejected roll-out (from Requests & Approvals' Edit), not a new one
  const editingId = draft.editingRolloutId || "";

  // Step 3 (Attach Training Path) is in the wizard when the email's On-Click
  // attaches a path; this is then step 4.
  const needsTraining = wantsTrainingPath(draft.announcementEmailBody);
  const CURRENT_STEP_NUMBER = stepNumber("review", needsTraining);
  const trainingSummary =
    draft.training === "Yes"
      ? [
        `${draft.trainingPathAttached}${draft.trainingPathName ? ` · ${draft.trainingPathName}` : ""}`,
        draft.mandatory === "Yes" ? "Mandatory" : "Not Mandatory",
        `Expires: ${expiryText(draft)}`,
      ]
      : null;

  // Base background for L-shapes
  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";

  // Scenario fallback data: none on Start Complete Fresh, so an empty field
  // stays empty rather than showing (and sending) a template's text.
  const isStartFresh =
    draft.announcementScenarioId === "start-fresh" ||
    Boolean(draft.isStartFresh);
  const matchedScenario = isStartFresh
    ? {}
    : (announcamentScenariosJsonData?.announcement || []).find(
      (s) => s.announcementScenarioId === draft.announcementScenarioId,
    ) ||
    announcamentScenariosJsonData?.announcement?.[0] ||
    {};

  // Selected values

  const scenarioId =
    draft.announcementScenarioId ||
    matchedScenario?.announcementScenarioId ||
    "ANC-001";
  const scenarioName =
    draft.announcementScenarioName ||
    matchedScenario?.announcementScenarioName ||
    "";
  const campaignTitle =
    draft.announcementCampaignTitle ||
    scenarioName ||
    "Major Campaign August 26";
  const campaignDescription =
    draft.announcementCampaignDescription ||
    matchedScenario?.announcementCampaignDescription ||
    "HR Pulse engagement check impersonating the internal VOIS Spirit Team inviting staff to participate in quarterly workplace sentiment evaluations.";
  const acknowledgedPoints =
    draft?.announcementAcknowledged ??
    matchedScenario?.announcementAcknowledged ??
    50;
  // Date Settings
  // UK time with BST / GMT (shared/dateTime.js)
  const formatDateTime = (dtStr, fallback) => (dtStr ? formatAppDateTime(dtStr) || dtStr : fallback);

  const startTimeDisplay = formatDateTime(
    draft.announcementStartTime,
    "09/08/2026 2:00 PM",
  );
  const endTimeDisplay = formatDateTime(
    draft.announcementEndTime,
    "09/15/2026 2:00 PM",
  );

  // Sender & Email
  const senderName =
    draft.announcementSenderName ||
    matchedScenario?.announcementSenderName ||
    "Vodafone Password Notification";
  const senderEmailId =
    draft.announcementSenderEmailId ||
    matchedScenario?.announcementSenderEmailId ||
    "no-reply.vodafonepasswordnotification.com";
  const emailSubject =
    draft.announcementEmailSubject ||
    matchedScenario?.announcementEmailSubject ||
    "@UserName, your Vodafone account password has expired";
  const emailBody =
    draft.announcementEmailBody ||
    matchedScenario?.announcementEmailBody ||
    "<p>Dear Employee, please verify your credentials immediately to prevent mailbox disruption.</p>";

  // Recipient List
  const allAvailableLists = [
    ...(userDLsJson?.savedUserLists || []).map((l) => ({
      id: l.id,
      name: l.name,
      subText: l.dlId || l.description || "",
      type: l.type || "Bulk Upload",
      totalUsers:
        l.totalUsers !== undefined
          ? l.totalUsers
          : l.users
            ? l.users.length
            : 0,
      hookRate: l.aggregatedHookRate || "0%",
      reportRate: l.aggregatedReportRate || "0%",
      users: l.users || [],
    })),
    ...(userDLsJson?.syncedDistributionLists || []).map((l) => ({
      id: l.dlId,
      name: l.dlName,
      subText: l.dlId || l.description || "",
      type: "Distribution List",
      totalUsers:
        l.totalUsers !== undefined
          ? l.totalUsers
          : l.members
            ? l.members.length
            : 0,
      hookRate: l.aggregatedHookRate || "0%",
      reportRate: l.aggregatedReportRate || "0%",
      users: l.members || [],
    })),
  ];

  const activeUserList = draft.loadedData ||
    allAvailableLists.find((l) => l.id === draft.selectedListId) ||
    allAvailableLists[0] || {
    id: "ul-001",
    name: "VOIS Egypt & India Core Delivery DL",
    subText: "dl-phishingcampaignvoisshield@vodafone.com",
    type: "Distribution List",
    totalUsers: 1420,
    hookRate: "12%",
    reportRate: "68%",
    users: [],
  };

  /* Truncate Description Preview Text with fixed width */

  const descriptionRef = useRef(null);
  const [isDescriptionTruncated, setIsDescriptionTruncated] = useState(false);

  useEffect(() => {
    const element = descriptionRef.current;
    if (!element) return;

    const checkTruncation = () => {
      setIsDescriptionTruncated(
        element.scrollWidth > element.clientWidth + 1
      );
    };

    checkTruncation();

    const observer = new ResizeObserver(checkTruncation);
    observer.observe(element);

    return () => observer.disconnect();
  }, [campaignDescription]);

  /*Truncate Title Priview text with fixed width  */

  const titleRef = useRef(null);
  const [isTitleTruncated, setIsTitleTruncated] = useState(false);

  useEffect(() => {
    const element = titleRef.current;
    if (!element) return;

    const checkTruncation = () => {
      setIsTitleTruncated(
        element.scrollWidth > element.clientWidth + 1
      );
    };

    checkTruncation();

    const observer = new ResizeObserver(checkTruncation);
    observer.observe(element);

    return () => observer.disconnect();
  }, [campaignTitle]);

  /*Truncate Sender Name Priview text with fixed width  */

  const senderRef = useRef(null);
  const [isSenderNameTruncated, setIsSenderNameTruncated] = useState(false);

  useEffect(() => {
    const element = senderRef.current;
    if (!element) return;

    const checkTruncation = () => {
      setIsSenderNameTruncated(
        element.scrollWidth > element.clientWidth + 1
      );
    };

    checkTruncation();

    const observer = new ResizeObserver(checkTruncation);
    observer.observe(element);

    return () => observer.disconnect();
  }, [senderName]);

  /*Truncate Email Subject Priview text with fixed width  */

  const emailSubjectRef = useRef(null);
  const [isEmailSubjectTruncated, setIsEmailSubjectTruncated] = useState(false);

  useEffect(() => {
    const element = emailSubjectRef.current;
    if (!element) return;

    const checkTruncation = () => {
      setIsEmailSubjectTruncated(
        element.scrollWidth > element.clientWidth + 1
      );
    };

    checkTruncation();

    const observer = new ResizeObserver(checkTruncation);
    observer.observe(element);

    return () => observer.disconnect();
  }, [emailSubject]);

  // Landing Page
  const landingCatalogues = (() => {
    try {
      const stored = localStorage.getItem("voisshield_landing_pages");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      return initialLandingCatalogues?.landingPages || [];
    } catch {
      return initialLandingCatalogues?.landingPages || [];
    }
  })();

  const landingPageId =
    draft.landingPageId || matchedScenario?.landingPageId || "LP-001";
  const matchedLanding =
    landingCatalogues.find(
      (c) => (c.LandingPageID || c.landingPageId || c.id) === landingPageId,
    ) ||
    landingCatalogues[0] ||
    {};

  // Modals
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showUserListModal, setShowUserListModal] = useState(false);
  const [publishSuccessModal, setPublishSuccessModal] = useState(false);
  const [saveSuccessModal, setSaveSuccessModal] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  // Stepper list
  const stepsList = rolloutSteps(needsTraining);

  // Publish the roll-out, or send it for approval: saved to the backend.
  const [publishError, setPublishError] = useState("");
  const [publishErrorTitle, setPublishErrorTitle] = useState("Publish Failed");

  const submitRollout = async (submit) => {
    if (isPublishing) return;
    // Every required field, even when a step was opened directly.
    const missing = rolloutMissing(draft, needsTraining);
    if (missing) {
      setPublishErrorTitle("Input Required");
      setPublishError(missing.message);
      return;
    }
    setPublishErrorTitle("Publish Failed");
    if (needsTraining && draft.training !== "Yes") {
      setPublishError("Attach the training path first (step 3: Attach Training Path).");
      return;
    }
    setIsPublishing(true);
    setPublishError("");
    try {
      // a rejected roll-out being changed is saved in place, which sends it
      // for approval again; anything else is a new roll-out
      if (editingId) await updateRollout(editingId, draft, activeUserList);
      else await saveRollout(draft, submit, activeUserList);
      if (submit === "approve" && !editingId) setPublishSuccessModal(true);
      else setSaveSuccessModal(true);
    } catch (error) {
      console.error("Failed to save the announcement:", error);
      setPublishError(`Couldn't save the announcement: ${error?.message || "error"}`);
    } finally {
      setIsPublishing(false);
    }
  };

  // Publish Announcement
  const handlePublishCampaign = () => submitRollout("approve");

  // Send Announcement for Approval
  const handleSaveCampaign = () => submitRollout("request");

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: VODAFONE_FONT_STYLE }} />
      {publishError && (
        <Toast
          message={publishError}
          type="error"
          title={publishErrorTitle}
          onClose={() => setPublishError("")}
        />
      )}

      {/* Screen Shell */}
      <div
        ref={containerRef}
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-full overflow-hidden"
      >
        {/* ========================================================================= */}
        {/* ── 1. TOP HEADER BAR: "Start New Campaign" (MATCHED EXACTLY)              */}
        {/* ========================================================================= */}
        <div
          className={`w-full h-[38px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${isDark
            ? "bg-white text-black border-white/10"
            : "bg-[#000000] text-white border-black/10"
            }`}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-[14px] font-voda font-bold tracking-tight text-white dark:text-black uppercase">
              ROLLOUT NEW ANNOUNCEMENT
            </h1>
          </div>
          <div className="text-[13px] font-voda font-bold text-white/85 dark:text-black/85"></div>
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN CONTAINER WITH DOCKED STEPPER STRIP & FIXED FOOTER             */}
        {/* ========================================================================= */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${isDark
            ? "bg-[#0F1015] border-white/10"
            : "bg-white border-slate-200"
            }`}
        >
          {/* ── DOCKED CONTINUOUS STEPPER STRIP ── */}
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none cursor-default ${isDark
                ? "border-white/10 bg-[#12141A]"
                : "border-slate-200/90 bg-white"
              }`}
          >
            {stepsList.map((step) => {
              const isCompleted = step.step < CURRENT_STEP_NUMBER;
              const isCurrent = step.step === CURRENT_STEP_NUMBER;
              const isFilled = step.step <= CURRENT_STEP_NUMBER;

              // Allow navigating to previous steps
              // only from Review & Publish.
              const canGoBack = isCompleted && Boolean(step.path);

              return (
                <button
                  key={step.id}
                  type="button"
                  disabled={!canGoBack}
                  aria-label={
                    canGoBack
                      ? `Go to step ${step.step}: ${step.titleLine1} ${step.titleLine2}`
                      : undefined
                  }
                  title={
                    canGoBack
                      ? `Go back to ${step.titleLine1} ${step.titleLine2}`
                      : undefined
                  }
                  onClick={() => {
                    if (canGoBack) {
                      navigate(step.path);
                    }
                  }}
                  className={`flex-1 flex items-center justify-center gap-2.5 px-4 h-full transition-colors duration-200 select-none ${canGoBack
                      ? "cursor-pointer hover:opacity-90"
                      : "cursor-default"
                    } ${isFilled
                      ? "bg-black dark:bg-white text-white dark:text-black"
                      : "bg-transparent"
                    }`}
                >
                  {/* Step Icon */}
                  {isCompleted ? (
                    <div className="w-6 h-6 rounded-full bg-[#8ED973] dark:bg-[#74D054] text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  ) : isCurrent ? (
                    <div className="w-6 h-6 rounded-full bg-white dark:bg-black text-black dark:text-white font-bold flex items-center justify-center text-[11px] flex-shrink-0 shadow-2xs">
                      {step.step}
                    </div>
                  ) : (
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 ${isDark ? "bg-white text-black" : "bg-black text-white"
                        }`}
                    >
                      {step.step}
                    </div>
                  )}

                  {/* Step Label */}
                  <div
                    className={`flex flex-col text-left leading-tight text-[11.5px] font-bold ${isCompleted
                        ? "text-[#8ED973] dark:text-[#74D054]"
                        : isCurrent
                          ? "text-white dark:text-black"
                          : isDark
                            ? "text-white opacity-85"
                            : "text-slate-900 opacity-85"
                      }`}
                  >
                    <span>{step.titleLine1}</span>
                    <span>{step.titleLine2}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ========================================================================= */}
          {/* ── 3. WORKSPACE: STRICT 2x2 GRID (STANDARDIZED FONT HIERARCHY)           */}
          {/* ========================================================================= */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-light-scrollbar p-3 flex flex-col">
            <div className="w-full flex-1 grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 🌟 ROW 1, COL 1: SCENARIO & CAMPAIGN DETAILS                   */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col h-full min-h-0">
                {/* 1. Isolated Soft Purple Capsule (#ECE8FF) */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${isDark
                    ? "bg-[#251C3D] text-purple-100"
                    : "bg-[#ECE8FF] text-slate-900"
                    }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Announcement &amp;
                      <br />
                      Template
                      <br />
                      Details
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    Chosen announcement and template details filled are
                    displayed here
                  </p>
                </div>

                {/* 2. Inner Arc Fillet */}
                <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* 3. Top-Right Arm of L-Shape Container */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10 -ml-2"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Announcement Template
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-600 dark:text-slate-400">
                    Announcement Template ID
                  </span>
                  <div
                    className={`w-full h-7 px-2.5 rounded-xl flex items-center shadow-2xs text-[10.5px] font-mono-tech font-bold ${isDark
                      ? "bg-[#15161A] text-white"
                      : "bg-white text-slate-900"
                      }`}
                  >
                    {scenarioId}
                  </div>
                </div>

                {/* 4. Continuous Bottom Base */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full flex-1 min-h-0 rounded-tl-xl rounded-b-lg p-3 flex flex-col justify-between gap-2 z-10"
                >
                  {/* Scenario Name */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                      Announcement Name
                    </label>
                    <div
                      className={`w-full min-h-[34px] px-3 py-1.5 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium leading-snug ${isDark
                        ? "bg-[#15161A] text-white"
                        : "bg-white text-slate-900"
                        }`}
                    >
                      {scenarioName}
                    </div>
                  </div>

                  {/* Campaign Details Header & Title */}
                  <div className="flex flex-col gap-1 ">
                    <h4 className="text-[12.5px] font-voda font-bold text-slate-900 dark:text-white mt-0.5">
                      Announcement Details
                    </h4>

                    <label className="text-[11.5px] font-bold text-slate-700 dark:text-slate-300">
                      Announcement Title
                    </label>

                    <div className="relative group w-full min-w-0 z-30">

                      {/* Campaign Title Field */}
                      <div
                        className={`w-full h-7 px-3 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                          }`}
                      >
                        <span
                          ref={titleRef}
                          className="block w-full min-w-0 truncate"
                        >
                          {campaignTitle || "NA"}
                        </span>
                      </div>

                      {/* Tooltip only when title is truncated */}
                      {isTitleTruncated && campaignTitle && (
                        <div
                          className="
        absolute
      top-full
      right-0
      pt-1.5
      hidden
      group-hover:block
      w-full
      min-w-[220px]
      max-w-sm
      overflow-visible
      "
                        >
                          <div
                            className={`h-auto max-h-[150px] overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[10.5px] font-mono-tech shadow-xl border
        [&::-webkit-scrollbar]:w-1.5
        [&::-webkit-scrollbar-thumb]:bg-slate-300
        [&::-webkit-scrollbar-thumb]:rounded-md
        ${isDark
                                ? "bg-[#1E2028] text-white border-slate-700"
                                : "bg-black text-white border-slate-700"
                              }`}
                          >
                            {campaignTitle}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ANNOUNCEMENT DESCRIPTION */}
                  <div className="flex flex-col gap-1 flex-1 min-h-0">
                    <label className="text-[11.5px] font-bold text-slate-700 dark:text-slate-300">
                      Announcement Description
                    </label>

                    <div className="relative group w-full min-w-0">

                      {/* Description Field */}
                      <div
                        className={`w-full h-7 px-3 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                          }`}
                      >
                        <span
                          ref={descriptionRef}
                          className="block w-full min-w-0 truncate"
                        >
                          {campaignDescription || "NA"}
                        </span>
                      </div>

                      {/* Tooltip only when text is truncated */}
                      {isDescriptionTruncated && campaignDescription && (
                        <div
                          className="
        absolute
      top-full
      right-0
      pt-1.5
      hidden
      group-hover:block
      w-full
      min-w-[220px]
      max-w-sm
      overflow-visible
      "
                        >
                          <div
                            className={`h-auto max-h-[150px] overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[10.5px] font-mono-tech shadow-xl border
        [&::-webkit-scrollbar]:w-1.5
        [&::-webkit-scrollbar-thumb]:bg-slate-300
        [&::-webkit-scrollbar-thumb]:rounded-md
        ${isDark
                                ? "bg-[#1E2028] text-white border-slate-700"
                                : "bg-black text-white border-slate-700"
                              }`}
                          >
                            {campaignDescription}
                          </div>
                        </div>
                      )}
                    </div>

                  </div>
                </div>
              </div>

              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 🌟 ROW 1, COL 2: DATE & GAMIFICATION SETTINGS                 */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col h-full min-h-0">
                {/* 1. Isolated Soft Pink/Lilac Capsule */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${isDark
                    ? "bg-[#3D1E3A] text-pink-100"
                    : "bg-[#F4D6F4] text-slate-900"
                    }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Date &amp;
                      <br />
                      Acknowledged
                      <br />
                      Points
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    Campaign's start and end date along with Gamification points
                    has been displayed here
                  </p>
                </div>

                {/* 2. Inner Arc Fillet */}
                <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* 3. Top-Right Arm of L-Shape Container */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10 -ml-2"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Date &amp; Time Settings
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-600 dark:text-slate-400">
                    Start Time
                  </span>
                  <div
                    className={`w-full h-7 px-3 rounded-xl flex items-center justify-between shadow-2xs text-[10.5px] font-medium ${isDark
                      ? "bg-[#15161A] text-white"
                      : "bg-white text-slate-900"
                      }`}
                  >
                    <span className="truncate pr-1">{startTimeDisplay}</span>
                    <Calendar className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                  </div>
                </div>

                {/* 4. Continuous Bottom Base */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full flex-1 min-h-0 rounded-tl-xl rounded-b-lg p-3 flex flex-col justify-between gap-2 z-10"
                >
                  {/* End Time */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-bold text-slate-700 dark:text-slate-300">
                      End Time
                    </span>
                    <div
                      className={`w-full h-7 px-3 rounded-xl flex items-center justify-between shadow-2xs text-[10.5px] font-medium ${isDark
                        ? "bg-[#15161A] text-white"
                        : "bg-white text-slate-900"
                        }`}
                    >
                      <span className="truncate pr-1">{endTimeDisplay}</span>
                      <Calendar className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                    </div>
                  </div>


                  {/* Gamification Points 3D Card */}
                  <div
                    className="relative w-full rounded-2xl p-3.5 text-white overflow-hidden shadow-xs select-none min-h-[140px] flex-1"
                    style={{
                      background:
                        "linear-gradient(135deg, #7E87C8 0%, #A294D8 50%, #C9A9E8 100%)",
                    }}
                  >
                    <div>
                      <h4 className="text-[13.5px] font-voda font-bold tracking-tight leading-tight">
                        Acknowledged
                        <br />
                        Points
                      </h4>
                    </div>

                    {/* Points Pills 2x3 Grid */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
                      <span className="px-4 py-1 rounded-full bg-white/20 backdrop-blur-xs text-white text-[12px] font-bold shadow-2xs">
                        Acknowledged: {acknowledgedPoints}
                      </span>
                      {/* The training step's choice: the path, Mandatory or not, its expiry */}
                      {trainingSummary &&
                        trainingSummary.map((line) => (
                          <span
                            key={line}
                            className="max-w-[80%] truncate px-3 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-white text-[10.5px] font-bold shadow-2xs"
                            title={line}
                          >
                            {line}
                          </span>
                        ))}
                    </div>

                    {/* 3D Asset pinned in bottom right */}
                    <div className="absolute -right-[3%] -bottom-[4%] w-[125px] h-[120px] pointer-events-none select-none flex items-center justify-center z-0">
                      <img
                        src={
                          gamificationCardLogo ||
                          "/assets/GamificationCardLogoStartNewCamapignScreen.png"
                        }
                        alt="Gamification Controller"
                        className="w-full h-full object-contain filter drop-shadow-md"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 🌟 ROW 2, COL 1: EMAIL ID & RECIPIENT LIST                     */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col h-full min-h-0">
                {/* 1. Isolated Black Capsule */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${isDark ? "bg-white text-black" : "bg-black text-white"
                    }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Email ID &amp;
                      <br />
                      Recipient
                      <br />
                      List
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    Phishing Email ID details and Recipient List has been
                    displayed here
                  </p>
                </div>

                {/* 2. Inner Arc Fillet */}
                <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* 3. Top-Right Arm of L-Shape Container */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10 -ml-2"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Sender Details
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-600 dark:text-slate-400">
                    Sender Name
                  </span>

                  <div className="relative group w-full min-w-0 z-30">
                    {/* Sender Name Field */}
                    <div
                      className={`w-full h-7 px-3 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium truncate ${isDark
                        ? "bg-[#15161A] text-white"
                        : "bg-white text-slate-900"
                        }`}
                    >
                      <span ref={senderRef} className="truncate w-full">
                        {senderName || "NA"}
                      </span>
                    </div>


                    {isSenderNameTruncated && senderName && (
                      <div
                        className="
      absolute
      top-full
      right-0
      pt-1.5
      hidden
      group-hover:block
      w-full
      min-w-[220px]
      max-w-sm
      overflow-visible
    "
                      >
                        <div
                          className={`max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[10.5px] font-mono-tech shadow-xl border
        [&::-webkit-scrollbar]:w-1.5
        [&::-webkit-scrollbar-thumb]:bg-slate-300
        [&::-webkit-scrollbar-thumb]:rounded-md
        ${isDark
                              ? "bg-[#1E2028] text-white border-slate-700"
                              : "bg-black text-white border-slate-700"
                            }`}
                        >
                          {senderName}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. Continuous Bottom Base */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full flex-1 min-h-0 rounded-tl-xl rounded-b-lg p-3 flex flex-col justify-between gap-2"
                >
                  {/* Sender Email ID */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                      Sender Email ID
                    </label>
                    <div
                      className={`w-full h-7 px-3 rounded-xl flex items-center shadow-2xs text-[10.5px] font-mono-tech truncate ${isDark
                        ? "bg-[#15161A] text-white"
                        : "bg-white text-slate-900"
                        }`}
                    >
                      {senderEmailId}
                    </div>
                  </div>

                  {/* Email Subject */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                      Email Subject
                    </label>

                    <div className="relative group w-full min-w-0">
                      {/* Email Subject Field */}
                      <div
                        className={`w-full min-h-[34px] px-3 py-1.5 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium leading-snug ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                          }`}
                      >
                        <span ref={emailSubjectRef} className="truncate w-full">
                          {emailSubject || "NA"}
                        </span>
                      </div>

                      {/* Email Subject Tooltip */}
                      {isEmailSubjectTruncated && emailSubject && (
                        <div
                          className="
          absolute
          top-full
          right-0
          pt-1.5
          hidden
          group-hover:block
          z-50
          w-full
          min-w-[220px]
          max-w-sm
        "
                        >
                          <div
                            className={`max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[10.5px] font-mono-tech shadow-xl border min-h-0 content-start
            [&::-webkit-scrollbar]:w-1.5
            [&::-webkit-scrollbar-thumb]:bg-slate-300
            dark:[&::-webkit-scrollbar-thumb]:bg-white/10
            [&::-webkit-scrollbar-thumb]:rounded-md
            ${isDark
                                ? "bg-[#1E2028] text-white border-slate-700"
                                : "bg-black text-white border-slate-700"
                              }`}
                          >
                            {emailSubject}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Email Body Interactive Preview Bar */}
                  <div
                    onClick={() => setShowEmailModal(true)}
                    className="w-full h-9 px-3 rounded-xl bg-black dark:bg-[#121418] text-white flex items-center justify-between cursor-pointer hover:bg-black/90 active:scale-[0.99] transition-all shadow-xs"
                    title="Click to view rendered email payload"
                  >
                    <div className="flex flex-col text-left leading-tight">
                      <span className="text-[10px] font-bold">Email Body</span>
                      <span className="text-[8px] text-white/70">
                        Click here to view full email body
                      </span>
                    </div>
                    <Eye className="w-3.5 h-3.5 text-white/80" />
                  </div>

                  {/* Recipient List Box */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                        Recipient List
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowUserListModal(true)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black hover:bg-black/80 text-white text-[8.5px] font-bold transition-all cursor-pointer shadow-2xs"
                      >
                        <span>View Full List</span>
                        <Eye className="w-2.5 h-2.5" />
                      </button>
                    </div>

                    <div
                      className={`w-full px-2.5 py-2 rounded-xl shadow-2xs flex flex-col justify-between gap-1 ${isDark
                        ? "bg-[#15161A] text-white"
                        : "bg-white text-slate-900"
                        }`}
                    >
                      {/* the list and its id */}
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <h5 className="text-[10.5px] font-bold leading-tight truncate">
                          {activeUserList.name}
                        </h5>
                        <span className="flex-shrink-0 text-[8.5px] font-mono-tech font-bold text-slate-500 dark:text-slate-400">
                          {activeUserList.id}
                        </span>
                      </div>

                      {/* its address or note, and its type */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-white/5 min-w-0">
                        <span className="text-[8.5px] font-mono-tech text-slate-500 dark:text-slate-400 truncate">
                          {activeUserList.subText}
                        </span>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                          <span className="text-[8.5px] font-medium text-slate-700 dark:text-slate-300">
                            {activeUserList.type}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* ── 4. PERMANENT STICKY DOCKED FOOTER                                     */}
          {/* ========================================================================= */}
          <div
            className={`w-full px-5 py-2.5 border-t flex items-center justify-end gap-2.5 flex-shrink-0 z-30 transition-colors shadow-xs ${isDark
              ? "bg-[#0F1015] border-white/10"
              : "bg-white border-slate-100"
              }`}
          >
            <button
              type="button"
              onClick={() => navigate(needsTraining ? "/announcements/training" : "/announcements/email")}
              className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center tracking-wider"
            >
              PREVIOUS
            </button>
            <button
              type="button"
              disabled={isPublishing}
              onClick={canPublish && !editingId ? handlePublishCampaign : handleSaveCampaign}
              className="px-5 h-[24px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3 h-3 stroke-[2.5]" />
              <span>
                {isPublishing
                  ? "PROCESSING..."
                  : canPublish && !editingId
                    ? "PUBLISH ANNOUNCEMENT"
                    : "SEND FOR APPROVAL"}
              </span>
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 🌟 MODAL 1: SIMULATED EMAIL BODY PREVIEW                               */}
        {/* ========================================================================= */}
       <EmailBodyPreviewModal
          open={showEmailModal}
          variant="client"
          html={emailBody}
          senderName={senderName}
          senderEmail={senderEmailId}
          subject={emailSubject}
          isDark={isDark}
          onClose={() => setShowEmailModal(false)}
        />

        {/* ========================================================================= */}
        {/* ── 🌟 MODAL 3: RECIPIENT LIST AUDIENCE DETAILS MODAL                      */}
        {/* ========================================================================= */}
        {showUserListModal &&
          typeof document !== "undefined" &&
          createPortal(
            <div className="fixed inset-0 z-[2147483646] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
              <div className="w-full max-w-2xl bg-white dark:bg-[#181A20] rounded-2xl overflow-hidden shadow-2xl border border-white/15 flex flex-col">
                <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between bg-slate-100 dark:bg-[#121418]">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#E60000]" />
                    <span className="text-xs font-voda font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                      Audience List: {activeUserList.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowUserListModal(false)}
                    className="p-1 rounded-lg text-slate-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 flex flex-col gap-4 text-left">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="py-2.5 px-2 rounded-xl bg-[#FFD6DE] dark:bg-[#2E181D] text-slate-900 dark:text-rose-100 flex flex-col items-center justify-center text-center">
                      <span className="text-[9px] font-semibold opacity-85">
                        Total Recipients
                      </span>
                      <span className="text-[20px] font-voda font-bold mt-0.5">
                        {activeUserList.totalUsers}
                      </span>
                    </div>
                    <div className="py-2.5 px-2 rounded-xl bg-[#FFD6DE] dark:bg-[#2E181D] text-slate-900 dark:text-rose-100 flex flex-col items-center justify-center text-center">
                      <span className="text-[9px] font-semibold opacity-85">
                        Aggregated Hook Rate
                      </span>
                      <span className="text-[20px] font-voda font-bold mt-0.5">
                        {activeUserList.hookRate}
                      </span>
                    </div>
                    <div className="py-2.5 px-2 rounded-xl bg-[#FFD6DE] dark:bg-[#2E181D] text-slate-900 dark:text-rose-100 flex flex-col items-center justify-center text-center">
                      <span className="text-[9px] font-semibold opacity-85">
                        Aggregated Report Rate
                      </span>
                      <span className="text-[20px] font-voda font-bold mt-0.5">
                        {activeUserList.reportRate}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex flex-col gap-1">
                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                      Distribution Identifier
                    </span>
                    <span className="text-[11px] font-mono-tech font-bold text-slate-900 dark:text-white">
                      {activeUserList.subText || activeUserList.id}
                    </span>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 MODAL 4: PUBLISH SUCCESS CONFIRMATION                               */}
        {/* ========================================================================= */}
        {publishSuccessModal &&
          typeof document !== "undefined" &&
          createPortal(
            <div className="fixed inset-0 z-[2147483647] bg-black/85 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-200">
              <div className="w-full max-w-md bg-white dark:bg-[#181A20] rounded-3xl p-6 text-center flex flex-col items-center gap-4 shadow-2xl border border-white/20 animate-in zoom-in-95 duration-200">
                <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner">
                  <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-xl font-voda font-bold text-slate-900 dark:text-white tracking-tight">
                    Announcement Campaign Launched!
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Your phishing simulation campaign{" "}
                    <strong title={campaignTitle}>
                      &ldquo;
                      {campaignTitle?.length > 30
                        ? `${campaignTitle.slice(0, 30).trimEnd()}...`
                        : campaignTitle}
                      &rdquo;
                    </strong>{" "}
                    has been successfully scheduled and published.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(
                      "voisshield_active_announcement_draft",
                    );
                    navigate("/announcements");
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer"
                >
                  Return to Announcements Page
                </button>
              </div>
            </div>,
            document.body,
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 MODAL 4: PUBLISH SUCCESS CONFIRMATION                               */}
        {/* ========================================================================= */}
        {saveSuccessModal &&
          typeof document !== "undefined" &&
          createPortal(
            <div className="fixed inset-0 z-[2147483647] bg-black/85 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-200">
              <div className="w-full max-w-md bg-white dark:bg-[#181A20] rounded-3xl p-6 text-center flex flex-col items-center gap-4 shadow-2xl border border-white/20 animate-in zoom-in-95 duration-200">
                <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-inner">
                  <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-xl font-voda font-bold text-slate-900 dark:text-white tracking-tight">
                    Announcement Campaign Saved!
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Your phishing simulation campaign{" "}
                    <strong title={campaignTitle}>
                      &ldquo;
                      {campaignTitle?.length > 30
                        ? `${campaignTitle.slice(0, 30).trimEnd()}...`
                        : campaignTitle}
                      &rdquo;
                    </strong>{" "}
                    has been successfully save and pending for Approval.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem(
                      "voisshield_active_announcement_draft",
                    );
                    navigate(editingId ? "/announcements/approvals" : "/campaigns");
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer"
                >
                  {editingId ? "Return to Requests & Approvals" : "Return to Campaigns History"}
                </button>
              </div>
            </div>,
            document.body,
          )}
      </div>
    </>
  );
};

export default AnnouncementsReviewPublish;
