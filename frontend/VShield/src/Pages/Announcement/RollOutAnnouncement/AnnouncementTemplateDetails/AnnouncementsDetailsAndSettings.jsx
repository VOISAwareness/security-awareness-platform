import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import { Check } from "lucide-react";
import Toast from "../../../../GlobalComponents/Toast";
import {
  announcementTemplatesLive,
  useAnnouncementData,
  useNextAnnouncementId,
} from "../../../../services/announcements";
// Templates and user lists from the backend (services/announcements.js),
// kept in objects shaped like the sample files they replace.
const AnnouncamentScenariosJsonData = announcementTemplatesLive;
import gamificationCardLogo from "../../../../assets/GamificationCardLogoStartNewCamapignScreen.png";
import { PAGE_SCALE } from "../../../../shared/SharedStyles";
import { rolloutAckPoints, wantsTrainingPath } from "../../../../services/announcementActions";
import { rolloutSteps } from "../../../../services/announcementTraining";
import DateTimeField from "../../../../GlobalComponents/DateTimeField";
import { isAfter } from "../../../../services/calendarDates";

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

  /* 3D Flip Card Utilities */
  .perspective-1000 {
    perspective: 1000px;
    -webkit-perspective: 1000px;
  }
  .transform-style-preserve-3d {
    transform-style: preserve-3d;
    -webkit-transform-style: preserve-3d;
  }
  .backface-hidden {
    backface-visibility: hidden !important;
    -webkit-backface-visibility: hidden !important;
  }
  .rotate-y-180 {
    transform: rotateY(180deg);
    -webkit-transform: rotateY(180deg);
  }
`;

const CURRENT_STEP_NUMBER = 1; // Step 1: Details & Settings

const AnnouncementsDetailsAndSettings = () => {
  // Templates and user lists from the backend (services/announcements.js).
  useAnnouncementData();
  const navigate = useNavigate();
  // The id the roll-out will be published under (ANC-00001), shown read-only.
  const nextRolloutId = useNextAnnouncementId("ROLLOUT");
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

  // Read saved draft from step 1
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

  // Base L-shape container color
  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";

  // The email as it stands (the draft's, else the chosen template's): its
  // On-Click sets the acknowledgement's points and whether a training path
  // is attached (step 3). The points are set in the On-Click, not here.
  const isStartFresh =
    draft.announcementScenarioId === "start-fresh" ||
    draft.announcementScenarioName === "Start Fresh" ||
    Boolean(draft.isStartFresh);
  const chosenTemplate = (AnnouncamentScenariosJsonData?.announcement || []).find(
    (s) => s.announcementScenarioId === draft.announcementScenarioId,
  );
  const emailBody =
    draft.announcementEmailBody ?? (isStartFresh ? "" : chosenTemplate?.announcementEmailBody || "");
  const acknowledgedPoints = rolloutAckPoints(
    emailBody,
    draft.announcementAcknowledged ?? chosenTemplate?.announcementAcknowledged,
  );

  // Prevent scenario names and descriptions from populating here (Start Fresh or Scenario Chosen -> Always empty by default)
  const allScenarioTitles = new Set(
    [
      "Start Fresh",
      draft.announcementScenarioName,
      ...(AnnouncamentScenariosJsonData?.announcement || []).map(
        (s) => s.announcementScenarioName,
      ),
    ].filter(Boolean),
  );

  const allScenarioDescs = new Set(
    [
      draft.announcementDescription,
      ...(AnnouncamentScenariosJsonData?.announcement || []).map(
        (s) => s.announcementDescription,
      ),
    ].filter(Boolean),
  );

  // Form Fields: ALWAYS empty with placeholder "Type Here"
  const [announcementCampaignTitle, setAnnouncementCampaignTitle] = useState(
    draft.announcementCampaignTitle &&
      !allScenarioTitles.has(draft.announcementCampaignTitle)
      ? draft.announcementCampaignTitle
      : "",
  );
  const [announcementCampaignDescription, setAnnouncementCampaignDescription] =
    useState(
      draft.announcementCampaignDescription &&
        !allScenarioDescs.has(draft.announcementCampaignDescription)
        ? draft.announcementCampaignDescription
        : "",
    );
  const [announcementStartTime, setAnnouncementStartTime] = useState(
    draft.announcementStartTime || "",
  );
  const [announcementEndTime, setAnnouncementEndTime] = useState(
    draft.announcementEndTime || "",
  );
  const [isAnnouncementTestCampaign, setIsAnnouncementTestCampaign] = useState(
    Boolean(draft.isAnnouncementTestCampaign),
  );
  const [errorMsg, setErrorMsg] = useState("");

  // Gamification Card Flip State
  const isGamificationFlipped = false;

  // Save changes to draft
  const persistChanges = (fields) => {
    try {
      const current = localStorage.getItem(
        "voisshield_active_announcement_draft",
      );
      const updated = { ...(current ? JSON.parse(current) : {}), ...fields };
      localStorage.setItem(
        "voisshield_active_announcement_draft",
        JSON.stringify(updated),
      );
    } catch (e) {
      console.error(e);
    }
  };

  // Strict Validation: Title, Description, Start Time and End Time. Every
  // roll-out has an end: acknowledgements count only until then (after it an
  // unanswered one is No), so there is no "Auto End post sending".
  const handleProceed = () => {
    if (!announcementCampaignTitle.trim()) {
      setErrorMsg("Please specify a Announcement Title");
      return;
    }
    if (!announcementCampaignDescription.trim()) {
      setErrorMsg("Please enter a Announcement Description");
      return;
    }
    if (!announcementStartTime.trim()) {
      setErrorMsg("Please select a Start Time for the Announcement");
      return;
    }
    if (!announcementEndTime.trim()) {
      setErrorMsg("Please select an End Time for the Announcement");
      return;
    }
    if (!isAfter(announcementEndTime, announcementStartTime)) {
      setErrorMsg("The End Time must be after the Start Time");
      return;
    }

    setErrorMsg("");
    persistChanges({
      announcementCampaignTitle: announcementCampaignTitle.trim(),
      announcementCampaignDescription: announcementCampaignDescription.trim(),
      announcementStartTime,
      announcementEndTime,
      isAnnouncementTestCampaign,
      autoEndPostSending: false,
      announcementAcknowledged: acknowledgedPoints,
    });
    navigate("/announcements/email");
  };

  const handleGoBack = () => {
    persistChanges({
      announcementCampaignTitle: announcementCampaignTitle.trim(),
      announcementCampaignDescription: announcementCampaignDescription.trim(),
      announcementStartTime,
      announcementEndTime,
      isAnnouncementTestCampaign,
      autoEndPostSending: false,
    });
    navigate("/announcements");
  };

  const stepsList = rolloutSteps(wantsTrainingPath(emailBody));

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: VODAFONE_FONT_STYLE }} />

      {/* Screen Shell */}
      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-full overflow-hidden"
      >
        {/* ========================================================================= */}
        {/* ── 1. TOP HEADER BAR: "Start New Campaign"                                */}
        {/* ========================================================================= */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <div className="flex items-center gap-3 w-full">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase flex items-center justify-between w-full">
              <span>ROLLOUT NEW ANNOUNCEMENT</span>
              <button
                  type="button"
                  onClick={() => navigate("/announcements")}
                  className={`h-6 px-3.5 rounded-lg text-[9px] font-voda font-black uppercase tracking-wider ${
                    isDark ? 'bg-black/80 text-white border border-white/10' : 'bg-white/90 text-black'
                  } cursor-pointer transition-all scale-100 active:scale-98`}
                >
                  Back to Announcement
                </button>
            </h1>
          </div>
          <div className="text-[13px] font-voda font-bold text-white/85 dark:text-black/85"></div>
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN CONTAINER WITH DOCKED PROGRESS-FILL STEPPER STRIP              */}
        {/* ========================================================================= */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${
            isDark
              ? "bg-[#0F1015] border-white/10"
              : "bg-white border-slate-200"
          }`}
        >
          {/* ── DOCKED CONTINUOUS STEPPER STRIP ── */}
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none pointer-events-none cursor-default ${
              isDark
                ? "border-white/10 bg-[#12141A]"
                : "border-slate-200/90 bg-white"
            }`}
          >
            {stepsList.map((step) => {
              const isCompleted = step.step < CURRENT_STEP_NUMBER;
              const isCurrent = step.step === CURRENT_STEP_NUMBER;
              const isFilled = step.step <= CURRENT_STEP_NUMBER;

              return (
                <div
                  key={step.id}
                  className={`flex-1 flex items-center justify-center gap-2.5 px-4 h-full transition-colors duration-200 select-none ${
                    isFilled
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
                    <div className="w-6 h-6 rounded-full bg-white dark:bg-black text-black dark:text-white font-black flex items-center justify-center text-[11px] flex-shrink-0 shadow-2xs">
                      {step.step}
                    </div>
                  ) : (
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-black flex-shrink-0 ${
                        isDark ? "bg-white text-black" : "bg-black text-white"
                      }`}
                    >
                      {step.step}
                    </div>
                  )}

                  {/* Step Label */}
                  <div
                    className={`flex flex-col text-left leading-tight text-[11.5px] font-bold ${
                      isCompleted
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
                </div>
              );
            })}
          </div>

          {/* ── 3. MAIN WORKSPACE WITH 2 L-SHAPED BENTO COLUMNS ── */}
          <div className="flex-1 min-h-0 overflow-hidden p-4 sm:p-5 flex flex-col justify-between gap-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 👈 LEFT COLUMN: CAMPAIGN DETAILS (SEAMLESS L-SHAPE CONTAINER) */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col h-full min-h-[400px]">
                {/* 🌟 1. Truly Isolated Capsule (#ECE8FF) */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3.5 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
                    isDark
                      ? "bg-[#ECE8FF] text-slate-900"
                      : "bg-[#ECE8FF] text-slate-900"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Announcement
                      <br />
                      Template Details
                    </h3>
                  </div>
                  <p className="text-[9.5px] font-medium leading-tight opacity-75 mt-1">
                    Fill in the required <br />
                    campaign details <br /> here
                  </p>
                </div>

                {/* 🌟 2. Concave Arc Fillet smoothing the re-entrant inner corner */}
                <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* 🌟 3. Top-Right Arm of L-Shape Container (#F1F5F7) */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10 -ml-2"
                >
                  {/* The id this roll-out will get (ANC-00001), as Create
                      Scenario shows its Scenario ID: read-only, the server
                      numbers it when it is published. */}
                  <div className="flex flex-col">
                    <label
                      htmlFor="announcement-id"
                      className="text-[12.5px] mb-1.5 font-bold text-slate-900 dark:text-white leading-none"
                    >
                      Announcement ID
                    </label>
                    <div
                      title="Given automatically when the announcement is published"
                      className="w-full h-7 px-2.5 rounded-xl flex items-center shadow-2xs bg-slate-100 text-slate-500 cursor-not-allowed dark:bg-[#15161A] dark:text-white"
                    >
                      <input
                        id="announcement-id"
                        type="text"
                        value={nextRolloutId}
                        placeholder="ANC-00001"
                        readOnly
                        disabled
                        aria-readonly="true"
                        className="w-full bg-transparent text-[10.5px] font-medium font-mono-tech outline-none placeholder-slate-400 cursor-not-allowed"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col">
                    <label
                      htmlFor="announcement-title"
                      className="text-[12.5px] mb-1.5 font-bold text-slate-900 dark:text-white leading-none"
                    >
                      Announcement Title{" "}
                      <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">
                        *
                      </span>
                    </label>
                    <div
                      className={`w-full h-9 px-3 py-1.5 rounded-xl flex items-start shadow-2xs ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <textarea
                        id="announcement-title"
                        rows={1}
                        value={announcementCampaignTitle}
                        onChange={(e) => {
                          setAnnouncementCampaignTitle(e.target.value);
                          setErrorMsg("");
                          persistChanges({
                            announcementCampaignTitle: e.target.value,
                          });
                        }}
                        placeholder="Type Here"
                        className="vshield-canvas-scroll w-full h-full bg-transparent text-[11.5px] font-medium outline-none placeholder-slate-400 resize-none overflow-y-auto text-left align-top leading-normal"
                      />
                    </div>
                  </div>
                </div>

                {/* 🌟 4. Continuous Bottom Base of L-Shape Container (#F1F5F7) */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full min-h-[348px] pb-8 rounded-tl-xl rounded-b-lg p-4 sm:p-5 flex flex-col justify-between gap-3 z-10"
                >
                  <div className="flex flex-col gap-2 flex-1">
                    <label className="text-[12.5px] py-2 -mt-2 font-bold text-slate-900 dark:text-white">
                      Announcement Description{" "}
                      <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">
                        *
                      </span>
                    </label>
                    <div
                      className={`w-full h-44 sm:h-52 p-4 mt-0 rounded-xl shadow-2xs ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <textarea
                        rows={5}
                        value={announcementCampaignDescription}
                        onChange={(e) => {
                          setAnnouncementCampaignDescription(e.target.value);
                          setErrorMsg("");
                          persistChanges({
                            announcementCampaignDescription: e.target.value,
                          });
                        }}
                        placeholder="Type Here"
                        className="w-full h-full bg-transparent text-[11.5px] font-medium outline-none resize-none leading-relaxed placeholder-slate-400"
                      />
                    </div>
                  </div>

                  {/* Bottom-Right: Test Campaign Checkbox */}
                  <div className="flex justify-end pt-1 -translate-y-3.5">
                    <label className="flex items-center gap-2 cursor-pointer text-[10.5px] font-bold text-slate-900 dark:text-white select-none">
                      <input
                        type="checkbox"
                        checked={isAnnouncementTestCampaign}
                        onChange={(e) => {
                          setIsAnnouncementTestCampaign(e.target.checked);
                          persistChanges({ isTestCampaign: e.target.checked });
                        }}
                        className="w-3.5 h-3.5 rounded border-slate-400 accent-[#E60000] cursor-pointer"
                      />
                      <span>Test Campaign</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 👉 RIGHT COLUMN: GAMIFICATION (SEAMLESS L-SHAPE CONTAINER)  */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col h-full min-h-[400px]">
                {/* 🌟 1. Truly Isolated Capsule (#D9F2D0) */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3.5 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
                    isDark
                      ? "bg-[#D9F2D0] text-slate-900"
                      : "bg-[#D9F2D0] text-slate-900"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Date
                      <br />
                      Settings
                    </h3>
                  </div>
                  <p className="text-[9.5px] font-medium leading-tight opacity-75 mt-1">
                    Set the start and end time <br /> of the campaign here
                  </p>
                </div>

                {/* 🌟 2. Concave Arc Fillet */}
                <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* 🌟 3. Top-Right Arm of L-Shape Container: 3D Flipping Gamification Card */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl p-1.5 flex items-center z-10"
                >
                  <div className="w-full h-full perspective-1000 cursor-pointer">
                    <div
                      className="relative w-full h-full rounded-2xl transition-transform duration-500 transform-style-preserve-3d shadow-xs"
                      style={{
                        transform: isGamificationFlipped
                          ? "rotateY(180deg)"
                          : "rotateY(0deg)",
                        WebkitTransform: isGamificationFlipped
                          ? "rotateY(180deg)"
                          : "rotateY(0deg)",
                      }}
                    >
                      {/* FRONT OF FLIP CARD */}
                      <div
                        className="absolute inset-0 w-full h-full rounded-2xl px-4 py-2 text-white flex items-center justify-between backface-hidden shadow-sm select-none"
                        style={{
                          background:
                            "linear-gradient(105deg, #5965A2 0%, #7E82C2 50%, #D4A3E7 100%)",
                          transform: "rotateY(0deg)",
                          WebkitTransform: "rotateY(0deg)",
                        }}
                      >
                        {/* Left: Gamification Points Label */}
                        <div className="flex flex-col justify-center leading-tight flex-shrink-0 self-start text-left">
                          <span className="text-[13px] font-voda font-bold text-white tracking-tight">
                            Acknowledged
                          </span>
                          <span className="text-[13px] font-voda font-bold text-white tracking-tight -mt-0.5">
                            Points
                          </span>
                        </div>

                        {/* Middle: Capsules (2 Columns × 3 Rows) */}
                        <div className="flex items-center gap-2">
                          <span className="px-3 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-white text-[12px] font-bold whitespace-nowrap text-center shadow-2xs">
                            Acknowledged:
                          </span>

                          <span
                            className="px-3 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-white text-[12px] font-bold"
                            title="Set in the email's On-Click (next step)"
                          >
                            {acknowledgedPoints}
                          </span>
                        </div>

                        {/* Right: Controller Image */}
                        <div className="w-[100px] h-[95px] mt-12 -mr-5 flex items-center justify-center flex-shrink-0 relative pointer-events-none">
                          <img
                            src={
                              gamificationCardLogo ||
                              "/assets/GamificationCardLogoStartNewCamapignScreen.png"
                            }
                            alt="Gamification Controller"
                            className="w-full h-full object-contain filter drop-shadow-md select-none"
                            onError={(e) => {
                              if (!e.currentTarget.dataset.retried) {
                                e.currentTarget.dataset.retried = "true";
                                e.currentTarget.src =
                                  "/assets/GamificationCardLogoStartNewCamapignScreen.png";
                              }
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 🌟 4. Continuous Bottom Base: Date Settings + Buttons */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full min-h-[348px] pb-8 rounded-tl-xl rounded-b-lg p-4 sm:p-5 flex flex-col justify-between gap-3 z-10"
                >
                  <div className="flex flex-col gap-2.5">
                    {/* Start Time Field */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[12.5px] mb-2 font-bold text-slate-800 dark:text-slate-200">
                        Start Time{" "}
                        <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">
                          *
                        </span>
                      </label>
                      <DateTimeField
                        value={announcementStartTime}
                        onChange={(next) => {
                          setAnnouncementStartTime(next);
                          setErrorMsg("");
                          persistChanges({ announcementStartTime: next });
                        }}
                        disablePast
                        isDark={isDark}
                        ariaLabel="Start time"
                        placeholder="Select start date & time"
                        className="mb-2"
                      />
                    </div>

                    {/* End Time Field */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[12.5px] mb-2 font-bold text-slate-800 dark:text-slate-200">
                        End Time{" "}
                        <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">
                          *
                        </span>
                      </label>
                      <DateTimeField
                        value={announcementEndTime}
                        onChange={(next) => {
                          setAnnouncementEndTime(next);
                          setErrorMsg("");
                          persistChanges({ announcementEndTime: next });
                        }}
                        disablePast
                        min={announcementStartTime}
                        isDark={isDark}
                        ariaLabel="End time"
                        placeholder="Select end date & time"
                        className="mb-2"
                      />
                    </div>
                    <p className="text-[9.5px] font-semibold text-slate-500 dark:text-slate-400 leading-snug">
                      Acknowledgements count until the End Time. After it, anyone who hasn&apos;t
                      acknowledged is marked No, and the button no longer records anything.
                    </p>
                  </div>

                  {/* Buttons: Back (#000000) & Next (#8ED973) */}
                  <div className="flex items-center justify-end gap-2.5 pt-2 -mt-2 border-black/5 dark:border-white/10">
                    <button
                      type="button"
                      onClick={handleGoBack}
                      className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={handleProceed}
                      className="w-[90px] h-[24px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center"
                    >
                      NEXT
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 🌟 SCREEN TOP-RIGHT CORNER TOASTER                                     */}
        {/* ========================================================================= */}
        {errorMsg && (
          <Toast
            message={errorMsg}
            type="error"
            title="Input Required"
            onClose={() => setErrorMsg("")}
          />
        )}
      </div>
    </>
  );
};

export default AnnouncementsDetailsAndSettings;
