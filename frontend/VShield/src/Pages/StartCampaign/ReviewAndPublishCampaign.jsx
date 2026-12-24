import { useState, useEffect, useRef } from "react";
import { useTrainingCatalog } from "../../services/trainingCatalog";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import {
  Check,
  Calendar,
  Eye,
  Send,
  X,
  Play,
  HelpCircle,
  Award,
  ArrowLeft,
  Users,
  CheckCircle2,
} from "lucide-react";
import {
  useCampaignDraft,
  clearActiveCampaign,
} from "../../services/useCampaignDraft";
import { IN_WIZARD } from "../../services/campaignWizard";
import { api } from "../../services/api";
import { actorFor } from "../../services/identity";
import { CAMPAIGN_STEPS } from "./ChooseAScenario";
import scenariosJsonData from "../Scenarios/ScenariosData.json";
import userDLsJson from "../UserDLs/UserDLsData.json";
import initialLandingCatalogues from "../LandingPageCatalogue/LandingPageCatalogues.json";
import gamificationCardLogo from "../../assets/GamificationCardLogoStartNewCamapignScreen.png";
import { useGamificationRules } from "../../services/useGamificationRules";
import {
  GAMIFICATION_EVENTS,
  formatPoints,
} from "../../services/gamificationPoints";
import { campaignPoints, canEditPoints } from "../../services/campaignPoints";
import GamificationPointsPopup from "../GamificationEngine/GamificationPointsPopup";
import { DEMO_USER } from "../../appConfig";
import PageLoading from "../../GlobalComponents/PageLoading";
import SaveDraftButton from "../../GlobalComponents/SaveDraftButton";
import { useSaveCampaignAsDraft } from "../../services/useSaveCampaignAsDraft";
import {
  testRecipientEmails,
  usesTestRecipients,
} from "../../services/testRecipients";
import Toast from "../../GlobalComponents/Toast";
import { PAGE_SCALE } from "../../shared/SharedStyles";
import EmailPreviewModal from "../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal";
import BrowserPagePreview from "../Scenarios/CreateNewScenario/EmailDetailsTab/BrowserPagePreview";
import { isBlankHtml } from "../../services/simulationPages";
import {
  formatDate as formatAppDate,
  formatDateTime as formatAppDateTime,
} from "../../shared/dateTime";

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

const CURRENT_STEP_NUMBER = 6; // Step 6: Review & Publish

// Stable placeholder used while the server draft is still loading.
const EMPTY_DRAFT = {};

// Submit validation can return up to 9 reasons; show the first few and count the
// rest so the toaster stays a toaster.
const MAX_VISIBLE_PROBLEMS = 5;

const ReviewAndPublishCampaign = () => {
  // The training catalogue, from the backend (services/trainingCatalog.js).
  const {
    paths: trainingPathsJson,
    videos: trainingVideosJson,
    quizzes: trainingQuizJson,
    certificates: trainingCertificateJson,
  } = useTrainingCatalog();
  const navigate = useNavigate();
  const userContext = useUserType?.() || {};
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

  // Server-backed draft from previous steps (null until it has loaded, so every
  // derived value below falls back to its original default in the meantime).
  const {
    draft: serverDraft,
    flush,
    adopt,
    campaignId,
    loading: draftLoading,
  } = useCampaignDraft({ step: CURRENT_STEP_NUMBER });
  // The Gamification Engine's points: what a campaign made before campaigns had
  // their own copy shows (and takes when it is submitted).
  const gamificationRules = useGamificationRules();
  const draft = serverDraft || EMPTY_DRAFT;
  // This campaign's own points (services/campaignPoints.js): what everyone in it earns.
  const ownPoints = campaignPoints(serverDraft, gamificationRules.points);
  const pointsLoading =
    draftLoading || (!ownPoints.own && gamificationRules.loading);
  const [pointsPopup, setPointsPopup] = useState(false);
  const mayEditPoints =
    Boolean(serverDraft?.campaignId) &&
    canEditPoints(serverDraft, {
      role: userContext.user?.role,
      actor: actorFor(userContext.user),
    });
  const activeCampaignId = campaignId || draft.campaignId || "";

  // Base background for L-shapes
  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";

  // Scenario fallback data
  const matchedScenario =
    (scenariosJsonData?.scenarios || []).find(
      (s) => s.scenarioId === draft.scenarioId,
    ) ||
    scenariosJsonData?.scenarios?.[0] ||
    {};

  // Selected values
  const scenarioId =
    draft.scenarioId || matchedScenario?.scenarioId || "SC-001";
  const scenarioName =
    draft.scenarioName ||
    matchedScenario?.scenarioName ||
    "Immediate Password Verification Required";
  const campaignTitle =
    draft.campaignTitle || scenarioName || "Major Campaign August 26";
  const campaignDescription =
    draft.campaignDescription ||
    matchedScenario?.description ||
    "HR Pulse engagement check impersonating the internal VOIS Spirit Team inviting staff to participate in quarterly workplace sentiment evaluations.";

  // Date Settings
  // The schedule is UK time; shown with BST / GMT (shared/dateTime.js).
  const formatDateTime = (dtStr, fallback) =>
    dtStr ? formatAppDateTime(dtStr) || dtStr : fallback;

  const startTimeDisplay = formatDateTime(
    draft.startTime,
    "09/08/2026 2:00 PM",
  );
  const endTimeDisplay = formatDateTime(draft.endTime, "09/15/2026 2:00 PM");
  const trainingExpiryDisplay = draft.trainingExpiryDate
    ? formatAppDate(draft.trainingExpiryDate) || draft.trainingExpiryDate
    : "Not set";
  const autoEndPostSending = draft.autoEndPostSending ?? true;

  // Sender & Email
  const senderName =
    draft.senderName ||
    matchedScenario?.senderName ||
    "Vodafone Password Notification";
  const senderEmailId =
    draft.senderEmailId ||
    matchedScenario?.senderEmailId ||
    "no-reply.vodafonepasswordnotification.com";
  const emailSubject =
    draft.emailSubject ||
    matchedScenario?.emailSubject ||
    "@UserName, your Vodafone account password has expired";
  const emailBody =
    draft.emailBody ||
    matchedScenario?.emailBody ||
    "<p>Dear Employee, please verify your credentials immediately to prevent mailbox disruption.</p>";

  // ============================================================
  // SENDER NAME TRUNCATION
  // ============================================================

  const senderRef = useRef(null);

  const [isSenderNameTruncated, setIsSenderNameTruncated] = useState(false);

  useEffect(() => {
    const element = senderRef.current;

    if (!element) return;

    const checkTruncation = () => {
      setIsSenderNameTruncated(element.scrollWidth > element.clientWidth + 1);
    };

    // Check when Sender Name changes
    checkTruncation();

    // Recheck when available width changes
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(checkTruncation);

    observer.observe(element);

    return () => observer.disconnect();
  }, [senderName]);

  // ============================================================
  // EMAIL SUBJECT TRUNCATION
  // ============================================================

  const emailSubjectRef = useRef(null);

  const [isEmailSubjectTruncated, setIsEmailSubjectTruncated] = useState(false);

  useEffect(() => {
    const element = emailSubjectRef.current;

    if (!element) return;

    const checkTruncation = () => {
      setIsEmailSubjectTruncated(element.scrollWidth > element.clientWidth + 1);
    };

    // Check when Email Subject changes
    checkTruncation();

    // Recheck when available width changes
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(checkTruncation);

    observer.observe(element);

    return () => observer.disconnect();
  }, [emailSubject]);

  // ============================================================
  // CAMPAIGN DESCRIPTION TOOLTIP
  // ============================================================

  const descriptionRef = useRef(null);

  const [isDescriptionOverflowing, setIsDescriptionOverflowing] =
    useState(false);

  useEffect(() => {
    const element = descriptionRef.current;

    if (!element) return;

    const checkOverflow = () => {
      const hasOverflow = element.scrollHeight > element.clientHeight + 1;

      setIsDescriptionOverflowing(hasOverflow);
    };

    const frame = requestAnimationFrame(checkOverflow);

    if (typeof ResizeObserver === "undefined") {
      return () => cancelAnimationFrame(frame);
    }

    const observer = new ResizeObserver(checkOverflow);

    observer.observe(element);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [campaignDescription]);

  // Page 2, the browser page an email element can open (step 3).
  const browserPageHtml = draft.browserPageHtml || "";
  const hasBrowserPage = !isBlankHtml(browserPageHtml);

  // Recipient List — the draft now only carries selectedListId, so the summary is
  // resolved against the server's user lists. The bundled JSON stays as a fallback
  // while that request is in flight (or if it fails), so the card is never blank.
  const [serverUserLists, setServerUserLists] = useState(null);

  useEffect(() => {
    let active = true;
    api.userLists
      .list()
      .then((rows) => {
        if (active && Array.isArray(rows)) setServerUserLists(rows);
      })
      .catch(() => {
        /* keep the bundled fallback below */
      });
    return () => {
      active = false;
    };
  }, []);

  const mappedServerLists = (serverUserLists || []).map((l) =>
    l.listType === "SYNCED" || l.dlName
      ? {
          id: l.dlId || l.userListId,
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
        }
      : {
          id: l.id || l.userListId,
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
        },
  );

  const bundledAvailableLists = [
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

  const allAvailableLists = mappedServerLists.length
    ? mappedServerLists
    : bundledAvailableLists;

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

  // Landing Page — the campaign carries its own copy (name + content) from step
  // 4; the catalogue only fills gaps in older drafts. It is read from the same
  // API step 4 picks from, not the old browser-wide 'voisshield_landing_pages'
  // cache, which nothing writes any more and could hold a stale copy.
  const [landingCatalogues, setLandingCatalogues] = useState(
    () => initialLandingCatalogues?.landingPages || [],
  );

  useEffect(() => {
    let active = true;
    api.landingPages
      .list()
      .then((rows) => {
        if (active && Array.isArray(rows) && rows.length > 0)
          setLandingCatalogues(rows);
      })
      .catch(() => {
        /* keep the bundled fallback */
      });
    return () => {
      active = false;
    };
  }, []);

  const landingPageId =
    draft.landingPageId || matchedScenario?.landingPageId || "LP-001";
  const matchedLanding =
    landingCatalogues.find(
      (c) => (c.LandingPageID || c.landingPageId || c.id) === landingPageId,
    ) ||
    landingCatalogues[0] ||
    {};

  const landingPageContent =
    draft.landingPageContent ||
    matchedLanding.LandingPageContent ||
    '<div style="padding: 40px; text-align: center;"><h2>Phishing Intercept</h2><p>This is a simulated phishing campaign test.</p></div>';

  // Training Path
  const trainingId =
    draft.trainingId || matchedScenario?.trainingId || "TP-00001";
  const matchedPath =
    trainingPathsJson.find((p) => p.TrainingPathID === trainingId) ||
    trainingPathsJson[0];
  const trainingPathName =
    draft.trainingPathName ||
    matchedPath?.TrainingPathName ||
    "Anti-Phishing & Social Engineering Remediation Path";

  const resolvedTraining = (() => {
    const videos = (matchedPath?.TrainingVideoAttached || [])
      .map((vId) => trainingVideosJson.find((v) => v.TrainingVideoID === vId))
      .filter(Boolean);

    const quiz =
      trainingQuizJson.find(
        (q) =>
          q.TrainingQuizID ===
          (matchedPath?.TrainingQuizAttached?.[0] || "TQ-00001"),
      ) || trainingQuizJson[0];

    const certificate =
      trainingCertificateJson.find(
        (c) =>
          c.TrainingCertificateID ===
          (matchedPath?.TrainingCertificateAttached?.[0] || "TC-00001"),
      ) || trainingCertificateJson[0];

    const questionCount = quiz?.QuizData
      ? Object.keys(quiz.QuizData).length
      : 10;
    const passingScore = quiz?.TrainingCompletionThreshold || 80;

    return {
      videoCount: videos.length || 2,
      questionCount,
      passingScore,
      certificateCount: certificate ? 1 : 1,
    };
  })();

  // Modals
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showBrowserPage, setShowBrowserPage] = useState(false);
  const [showLandingModal, setShowLandingModal] = useState(false);
  const [showUserListModal, setShowUserListModal] = useState(false);
  const [publishSuccessModal, setPublishSuccessModal] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  // Per-field reasons the server rejected the submit (may be empty).
  const [publishProblems, setPublishProblems] = useState([]);

  // Who the approval workflow records as the submitter.
  const actor = actorFor(userContext.user);

  const dismissPublishError = () => {
    setPublishError("");
    setPublishProblems([]);
  };

  // Auto-dismiss the publish error toaster — a list of reasons needs longer to read
  useEffect(() => {
    if (!publishError) return undefined;
    const timer = setTimeout(
      () => {
        setPublishError("");
        setPublishProblems([]);
      },
      publishProblems.length ? 14000 : 6000,
    );
    return () => clearTimeout(timer);
  }, [publishError, publishProblems]);

  // Stepper list
  const stepsList = CAMPAIGN_STEPS || [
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

  // ============================================================
  // REVIEW & PUBLISH STEPPER NAVIGATION
  // ============================================================

  const handleStepNavigation = async (step) => {
    // Allow navigation only to previous steps
    if (step.step >= CURRENT_STEP_NUMBER) {
      return;
    }

    // Prevent navigation while the draft is loading
    if (draftLoading || isPublishing) {
      return;
    }

    try {
      // Save any pending draft changes before navigation
      await flush();

      // Navigate to the selected step
      navigate(step.path, IN_WIZARD);
    } catch (error) {
      console.error("Failed to navigate to campaign step:", error);

      setPublishError(
        "Unable to save your campaign changes. Please try again.",
      );
    }
  };

  // Publish Action — submits the draft to the approval workflow on the server.
  // A ref guards the submit itself: the disabled attribute alone can still let a
  // second click through before React has re-rendered the button.
  const publishLockRef = useRef(false);

  // Nothing to edit on this step: save anything pending and leave the
  // campaign under Drafts.
  const { saveAsDraft, saving: savingDraft } = useSaveCampaignAsDraft({
    draft: serverDraft,
    flush,
    onError: setPublishError,
  });

  const handlePublishCampaign = async () => {
    if (publishLockRef.current) return;

    if (!activeCampaignId) {
      setPublishError(
        "Campaign draft is still loading. Please try again in a moment.",
      );
      setPublishProblems([]);
      return;
    }

    publishLockRef.current = true;
    setIsPublishing(true);
    setPublishError("");
    setPublishProblems([]);

    try {
      // Land any debounced edits before the server validates the campaign.
      await flush();
      await api.campaigns.submit(activeCampaignId, actor);
      setIsPublishing(false);
      // Lock stays engaged: this draft has been submitted and cannot be re-sent.
      setPublishSuccessModal(true);
    } catch (e) {
      console.error(e);
      publishLockRef.current = false;
      setIsPublishing(false);
      setPublishError(
        e?.message ||
          "Could not submit this campaign for approval. Please try again.",
      );
      setPublishProblems(Array.isArray(e?.problems) ? e.problems : []);
    }
  };

  // Renderable landing page preview HTML
  const getRenderablePreviewHtml = () => {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><style>* { box-sizing: border-box; } html, body { margin: 0; padding: 0; width: 100%; min-height: 100vh; font-family: 'Segoe UI', Arial, sans-serif; background: #ffffff; }</style></head><body>${(
      landingPageContent || ""
    )
      .replace(/{{userName}}/g, draft.userName || DEMO_USER.name)
      .replace(/{{userEmailID}}/g, DEMO_USER.email)
      .replace(/{{department}}/g, "AI & Data Analytics")
      .replace(/{{phishLink}}/g, "#training")}</body></html>`;
  };

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: VODAFONE_FONT_STYLE }} />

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
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <div className="flex items-center gap-3 w-full">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase flex items-center justify-between w-full">
              <span>Start New Campaign</span>
              <button
                type="button"
                onClick={() => navigate("/start-campaign")}
                className={`h-6 px-3.5 rounded-lg text-[9px] font-voda font-black uppercase tracking-wider ${
                  isDark
                    ? "bg-black/80 text-white border border-white/10"
                    : "bg-white/90 text-black"
                } cursor-pointer transition-all scale-100 active:scale-98`}
              >
                Back
              </button>
            </h1>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN CONTAINER WITH DOCKED STEPPER STRIP & FIXED FOOTER             */}
        {/* ========================================================================= */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${
            isDark
              ? "bg-[#0F1015] border-white/10"
              : "bg-white border-slate-200"
          }`}
        >
          {/* The campaign is on its way from the server. */}
          <PageLoading show={draftLoading} isDark={isDark} />

          {/* ── DOCKED CONTINUOUS STEPPER STRIP ── */}
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none ${
              isDark
                ? "border-white/10 bg-[#12141A]"
                : "border-slate-200/90 bg-white"
            }`}
          >
            {stepsList.map((step) => {
              const isCompleted = step.step < CURRENT_STEP_NUMBER;

              const isCurrent = step.step === CURRENT_STEP_NUMBER;

              const isFilled = step.step <= CURRENT_STEP_NUMBER;

              const canNavigate = isCompleted && !draftLoading && !isPublishing;

              return (
                <button
                  key={step.id}
                  type="button"
                  disabled={!canNavigate}
                  aria-label={
                    canNavigate
                      ? `Go to step ${step.step}: ${step.titleLine1} ${step.titleLine2}`
                      : undefined
                  }
                  title={
                    canNavigate
                      ? `Go back to ${step.titleLine1} ${step.titleLine2}`
                      : undefined
                  }
                  onClick={() => handleStepNavigation(step)}
                  className={`flex-1 flex items-center justify-center gap-2.5 px-4 h-full transition-colors duration-200 select-none ${
                    canNavigate
                      ? "cursor-pointer hover:opacity-90"
                      : "cursor-default"
                  } ${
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
                    <div className="w-6 h-6 rounded-full bg-white dark:bg-black text-black dark:text-white font-bold flex items-center justify-center text-[11px] flex-shrink-0 shadow-2xs">
                      {step.step}
                    </div>
                  ) : (
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 ${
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
                </button>
              );
            })}
          </div>

          {/* ========================================================================= */}
          {/* ── 3. WORKSPACE: STRICT 2x2 GRID (STANDARDIZED FONT HIERARCHY)           */}
          {/* ========================================================================= */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-light-scrollbar p-3.5 sm:p-4 flex flex-col">
            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4 pb-2">
              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 🌟 ROW 1, COL 1: SCENARIO & CAMPAIGN DETAILS                   */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col min-h-[440px]">
                {/* 1. Isolated Soft Purple Capsule (#ECE8FF) */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
                    isDark
                      ? "bg-[#251C3D] text-purple-100"
                      : "bg-[#ECE8FF] text-slate-900"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Scenario &amp;
                      <br />
                      Campaign
                      <br />
                      Details
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    Chosen scenario and campaign details filled are displayed
                    here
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
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Scenario
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-600 dark:text-slate-400">
                    Scenario ID
                  </span>
                  <div
                    className={`w-full h-7 px-2.5 rounded-xl flex items-center shadow-2xs text-[10.5px] font-mono-tech font-bold ${
                      isDark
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
                  className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-2.5 z-10"
                >
                  {/* Scenario Name */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                      Scenario Name
                    </label>
                    <div
                      className={`w-full min-h-[34px] px-3 py-1.5 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium leading-snug ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      {scenarioName}
                    </div>
                  </div>

                  {/* Campaign Details Header & Title */}
                  <div className="flex flex-col gap-1">
                    <h4 className="text-[12.5px] font-voda font-bold text-slate-900 dark:text-white mt-0.5">
                      Campaign Details
                    </h4>
                    <label className="text-[11.5px] font-bold text-slate-700 dark:text-slate-300">
                      Campaign Title
                    </label>
                    <div
                      className={`w-full min-h-[32px] px-3 py-1.5 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      {campaignTitle}
                    </div>
                  </div>

                  {/* Campaign Description */}
                  <div className="flex flex-col gap-1 flex-1 min-h-0">
                    <label className="text-[11.5px] font-bold text-slate-700 dark:text-slate-300">
                      Campaign Description
                    </label>

                    <div className="relative group w-full h-[85px] flex-none">
                      {/* Description Container */}
                      <div
                        ref={descriptionRef}
                        className={`w-full h-[85px] p-2.5 rounded-xl shadow-2xs
        text-[10px] font-medium leading-relaxed
        overflow-y-auto custom-light-scrollbar
        whitespace-pre-wrap break-words line-clamp-3
        ${isDark ? "bg-[#15161A] text-white" : "bg-white text-slate-900"}`}
                      >
                        {campaignDescription}
                      </div>

                      {/* Tooltip */}
                      {isDescriptionOverflowing && campaignDescription && (
                        <div
                          className="
          absolute
          top-full
          right-0
          pt-1.5
          hidden
          group-hover:block
          z-[9999]
          w-full
          min-w-[220px]
          max-w-sm

        "
                        >
                          <div
                            className={`max-h-[150px] overflow-y-auto
            whitespace-pre-wrap break-words
            rounded-lg px-3 py-2
            text-[10.5px] font-mono-tech
            shadow-xl border
            [&::-webkit-scrollbar]:w-1.5
            [&::-webkit-scrollbar-thumb]:bg-slate-300
            [&::-webkit-scrollbar-thumb]:rounded-md
            ${
              isDark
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
              <div className="relative flex flex-col min-h-[440px]">
                {/* 1. Isolated Soft Pink/Lilac Capsule */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
                    isDark
                      ? "bg-[#3D1E3A] text-pink-100"
                      : "bg-[#F4D6F4] text-slate-900"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Date &amp;
                      <br />
                      Gamification
                      <br />
                      Settings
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
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Date &amp; Time Settings
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-600 dark:text-slate-400">
                    Start Time
                  </span>
                  <div
                    className={`w-full h-7 px-3 rounded-xl flex items-center justify-between shadow-2xs text-[10.5px] font-medium ${
                      isDark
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
                  className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-2.5 z-10"
                >
                  {/* End Time */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[11.5px] font-bold text-slate-700 dark:text-slate-300">
                      End Time
                    </span>
                    <div
                      className={`w-full h-7 px-3 rounded-xl flex items-center justify-between shadow-2xs text-[10.5px] font-medium ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <span className="truncate pr-1">{endTimeDisplay}</span>
                      <Calendar className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                    </div>

                    {/* Auto End Checkbox Display */}
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <div className="w-3.5 h-3.5 rounded bg-slate-300 dark:bg-white/20 flex items-center justify-center flex-shrink-0">
                        {autoEndPostSending && (
                          <Check className="w-2.5 h-2.5 text-black dark:text-white stroke-[3]" />
                        )}
                      </div>
                      <span className="text-[10px] font-bold text-slate-800 dark:text-slate-200">
                        Auto End post sending out all emails
                      </span>
                    </div>
                  </div>

                  {/* Gamification Points 3D Card */}
                  <div
                    className="relative w-full rounded-2xl p-3.5 text-white overflow-hidden shadow-xs flex flex-col justify-between select-none min-h-[195px] flex-1"
                    style={{
                      background:
                        "linear-gradient(135deg, #7E87C8 0%, #A294D8 50%, #C9A9E8 100%)",
                    }}
                  >
                    <div>
                      <h4 className="text-[13.5px] font-voda font-bold tracking-tight leading-tight">
                        Gamification
                        <br />
                        Points
                      </h4>
                    </div>

                    {/* Points Pills 2x3 Grid — this campaign's own points */}
                    <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 w-full max-w-[70%] z-10 my-1">
                      {GAMIFICATION_EVENTS.map((name) => (
                        <span
                          key={name}
                          className="px-2.5 py-1 rounded-full bg-white/25 backdrop-blur-xs text-white text-[9.5px] font-bold text-center shadow-2xs"
                        >
                          {name}:{" "}
                          {pointsLoading
                            ? "…"
                            : formatPoints(ownPoints.points[name])}
                        </span>
                      ))}
                    </div>
                    {mayEditPoints && (
                      <button
                        type="button"
                        onClick={() => setPointsPopup(true)}
                        className="self-start z-10 px-3 py-0.5 rounded-full bg-white/90 hover:bg-white text-[#5965A2] text-[9.5px] font-bold shadow-2xs cursor-pointer"
                      >
                        Edit points
                      </button>
                    )}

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
              <div className="relative flex flex-col h-full min-h-[440px]">
                {/* 1. Isolated Black Capsule */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
                    isDark ? "bg-white text-black" : "bg-black text-white"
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
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Sender Details
                  </label>
                  <span className="text-[9.5px] font-bold text-slate-600 dark:text-slate-400">
                    Sender Name
                  </span>
                  {/* =====================================================
                      SENDER NAME WITH CONDITIONAL TOOLTIP
                  ===================================================== */}

                  <div className="relative group w-full min-w-0">
                    {/* Sender Name Field */}
                    <div
                      className={`w-full h-7 px-3 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <span
                        ref={senderRef}
                        className="block w-full min-w-0 truncate"
                      >
                        {senderName || "NA"}
                      </span>
                    </div>

                    {/* Tooltip only when Sender Name is truncated */}
                    {isSenderNameTruncated && senderName && (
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
        overflow-visible
      "
                      >
                        <div
                          className={`max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[10.5px] font-mono-tech shadow-xl border
          [&::-webkit-scrollbar]:w-1.5
          [&::-webkit-scrollbar-thumb]:bg-slate-300
          [&::-webkit-scrollbar-thumb]:rounded-md
          ${
            isDark
              ? "bg-[#1E2028] text-white border-slate-700"
              : "bg-black text-white border-slate-700"
          }
        `}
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
                  className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-2.5"
                >
                  {/* Sender Email ID */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                      Sender Email ID
                    </label>
                    <div
                      className={`w-full h-7 px-3 rounded-xl flex items-center shadow-2xs text-[10.5px] font-mono-tech truncate ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      {senderEmailId}
                    </div>
                  </div>

                  {/* =====================================================
                      EMAIL SUBJECT WITH CONDITIONAL TOOLTIP
                  ===================================================== */}

                  <div className="flex flex-col gap-0.5 min-w-0">
                    <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                      Email Subject
                    </label>

                    <div className="relative group w-full min-w-0">
                      {/* Email Subject Field */}
                      <div
                        className={`w-full min-h-[60px] px-3 py-2 rounded-xl flex items-center shadow-2xs text-[10.5px] font-medium leading-snug ${
                          isDark
                            ? "bg-[#15161A] text-white"
                            : "bg-white text-slate-900"
                        }`}
                      >
                        <span
                          ref={emailSubjectRef}
                          className="block w-full min-w-0 truncate"
                        >
                          {emailSubject || "NA"}
                        </span>
                      </div>

                      {/* Tooltip only when Email Subject is truncated */}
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
          overflow-visible
        "
                        >
                          <div
                            className={`line-clamp-3 overflow-y-auto whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[10.5px] font-mono-tech shadow-xl border
            [&::-webkit-scrollbar]:w-1.5
            [&::-webkit-scrollbar-thumb]:bg-slate-300
            [&::-webkit-scrollbar-thumb]:rounded-md
            ${
              isDark
                ? "bg-[#1E2028] text-white border-slate-700"
                : "bg-black text-white border-slate-700"
            }
          `}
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

                  {/* Page 2, when the campaign has one (as on Create Scenario's review) */}
                  {hasBrowserPage && (
                    <div
                      onClick={() => setShowBrowserPage(true)}
                      className="w-full h-9 px-3 rounded-xl bg-black dark:bg-[#121418] text-white flex items-center justify-between cursor-pointer hover:bg-black/90 active:scale-[0.99] transition-all shadow-xs"
                      title="Click to view the browser page"
                    >
                      <div className="flex flex-col text-left leading-tight">
                        <span className="text-[10px] font-bold">
                          Browser Page
                        </span>
                        <span className="text-[8px] text-white/70">
                          Page 2, which marks the employee compromised
                        </span>
                      </div>
                      <Eye className="w-3.5 h-3.5 text-white/80" />
                    </div>
                  )}

                  {/* A test campaign goes only to its own email IDs (step 3). */}
                  {usesTestRecipients(draft) ? (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[12px] font-bold text-slate-900 dark:text-white">
                          Test Recipients
                        </label>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FFD6DE] text-slate-900 text-[8.5px] font-bold">
                          Test campaign
                        </span>
                      </div>
                      <div
                        className={`w-full p-2.5 rounded-xl shadow-2xs flex flex-col gap-1 ${
                          isDark
                            ? "bg-[#15161A] text-white"
                            : "bg-white text-slate-900"
                        }`}
                      >
                        <h5 className="text-[10.5px] font-bold leading-tight">
                          {testRecipientEmails(draft).length} email ID
                          {testRecipientEmails(draft).length === 1 ? "" : "s"},
                          no recipient list
                        </h5>
                        <ul
                          aria-label="Test recipients"
                          className="max-h-[30px] overflow-y-auto pt-1 border-t border-slate-100 dark:border-white/5"
                        >
                          {testRecipientEmails(draft).map((email) => (
                            <li
                              key={email}
                              className="text-[8.5px] font-mono-tech text-slate-600 dark:text-slate-300 truncate"
                            >
                              {email}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : (
                    /* Recipient List Box */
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
                        className={`w-full p-2.5 rounded-xl shadow-2xs flex flex-col justify-between gap-1.5 ${
                          isDark
                            ? "bg-[#15161A] text-white"
                            : "bg-white text-slate-900"
                        }`}
                      >
                        <div>
                          <h5 className="text-[10.5px] font-bold leading-tight truncate">
                            {activeUserList.name}
                          </h5>
                          <p className="text-[8.5px] font-mono-tech text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {activeUserList.subText || activeUserList.id}
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-white/5">
                          <span className="text-[8.5px] font-mono-tech font-bold text-slate-500 dark:text-slate-400">
                            {activeUserList.id}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                            <span className="text-[8.5px] font-medium text-slate-700 dark:text-slate-300">
                              {activeUserList.type}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 🌟 ROW 2, COL 2: LANDING PAGE & TRAINING PATH (WHITE UNDERLAYS)*/}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col min-h-[440px]">
                {/* 1. Isolated Soft Rose Capsule (#FFE2E5) */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
                    isDark
                      ? "bg-[#3B1C24] text-rose-100"
                      : "bg-[#FFE2E5] text-slate-900"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Landing Page
                      <br />
                      &amp; Training
                      <br />
                      Path
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    Post phishing User Landing Page and Training Path has been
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
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-3 py-1.5 flex flex-col justify-center gap-1 z-10"
                >
                  <label className="text-[12.5px] mb-1 font-bold text-slate-900 dark:text-white leading-none">
                    Landing Page
                  </label>
                  {/* White Underlay for Landing Page Section */}
                  <div
                    className={`w-full p-2.5 rounded-2xl shadow-2xs flex flex-col gap-1 transition-colors ${
                      isDark
                        ? "bg-[#15161A] text-white border border-white/10"
                        : "bg-white text-slate-900"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#16A34A] flex-shrink-0" />
                      <span className="text-[10.5px] font-mono-tech font-bold text-slate-900 dark:text-white">
                        {landingPageId}
                      </span>
                    </div>
                    <span className="text-[8.5px] text-slate-500 dark:text-slate-400 leading-tight">
                      Click here to view Landing Page in full screen
                    </span>
                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() => setShowLandingModal(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFE4E6] text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 text-[8.5px] font-bold cursor-pointer hover:bg-rose-200 transition-colors shadow-2xs"
                      >
                        <span>Full Screen View</span>
                        <Eye className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4. Continuous Bottom Base: Training Path Detailed Card */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-2 z-10"
                >
                  <div className="flex flex-col gap-1">
                    <h4 className="text-[12.5px] font-voda font-bold text-slate-900 dark:text-white">
                      Training Path
                    </h4>
                    {/* White Underlay for Training Path Section */}
                    <div
                      className={`w-full p-3.5 rounded-2xl shadow-2xs flex flex-col gap-2 transition-colors ${
                        isDark
                          ? "bg-[#15161A] text-white border border-white/10"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#16A34A] flex-shrink-0" />
                        <span className="text-[11px] font-mono-tech font-bold text-slate-900 dark:text-white">
                          {trainingId}
                        </span>
                      </div>
                      <p className="text-[11px] font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                        {trainingPathName}
                      </p>

                      {/* Modules Breakdown List */}
                      <div className="flex flex-col gap-2.5 pt-1">
                        {/* Item 1: Videos */}
                        <div className="flex items-center gap-2.5">
                          <Play className="w-3.5 h-3.5 fill-black dark:fill-white text-black dark:text-white flex-shrink-0" />
                          <div className="flex flex-col text-left leading-tight">
                            <span className="text-[10px] font-bold text-slate-900 dark:text-white">
                              {resolvedTraining.videoCount} Videos
                            </span>
                            <span className="text-[8.5px] text-slate-500 dark:text-slate-400">
                              Total Duration: 10 seconds
                            </span>
                          </div>
                        </div>

                        {/* Item 2: Quiz */}
                        <div className="flex items-center gap-2.5">
                          <HelpCircle className="w-3.5 h-3.5 text-black dark:text-white flex-shrink-0" />
                          <div className="flex flex-col text-left leading-tight">
                            <span className="text-[10px] font-bold text-slate-900 dark:text-white">
                              1 Quiz
                            </span>
                            <span className="text-[8.5px] text-slate-500 dark:text-slate-400">
                              Total Questions: {resolvedTraining.questionCount}
                            </span>
                          </div>
                        </div>

                        {/* Item 3: Certificate */}
                        <div className="flex items-center gap-2.5">
                          <Award className="w-3.5 h-3.5 text-black dark:text-white flex-shrink-0" />
                          <div className="flex flex-col text-left leading-tight">
                            <span className="text-[10px] font-bold text-slate-900 dark:text-white">
                              1 Certificate
                            </span>
                            <span className="text-[8.5px] text-slate-500 dark:text-slate-400">
                              Passing score : {resolvedTraining.passingScore} %
                            </span>
                          </div>
                        </div>

                        {/* Item 4: Training Expiry Date */}
                        <div className="flex items-center gap-2.5 pt-1 border-t border-slate-100 dark:border-white/5">
                          <Calendar className="w-3.5 h-3.5 text-black dark:text-white flex-shrink-0" />
                          <div className="flex flex-col text-left leading-tight">
                            <span className="text-[10px] font-bold text-slate-900 dark:text-white">
                              Training Expiry Date
                            </span>
                            <span className="text-[8.5px] text-slate-500 dark:text-slate-400">
                              {trainingExpiryDisplay}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="h-0.5" />
                </div>
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* ── 4. PERMANENT STICKY DOCKED FOOTER                                     */}
          {/* ========================================================================= */}
          <div
            className={`w-full px-5 py-2.5 border-t flex items-center justify-end gap-2.5 flex-shrink-0 z-30 transition-colors shadow-xs ${
              isDark
                ? "bg-[#0F1015] border-white/10"
                : "bg-white border-slate-100"
            }`}
          >
            <SaveDraftButton
              onClick={() => saveAsDraft()}
              busy={savingDraft}
              disabled={draftLoading}
            />
            <button
              type="button"
              onClick={() => navigate("/start-campaign/training", IN_WIZARD)}
              className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center tracking-wider"
            >
              PREVIOUS
            </button>
            <button
              type="button"
              disabled={isPublishing}
              onClick={handlePublishCampaign}
              className="px-5 h-[24px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3 h-3 stroke-[2.5]" />
              <span>
                {isPublishing ? "SUBMITTING..." : "SUBMIT FOR APPROVAL"}
              </span>
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 🌟 MODAL 1: SIMULATED EMAIL BODY PREVIEW                               */}
        {/* ========================================================================= */}
        {/* The mail client preview Create Scenario and the canvas use
            (EmailPreviewModal): the inbox with its reading pane and the
            message opened in its own window, as the employee meets it. The
            body is a sandboxed frame, so nothing in it runs. */}
        {showEmailModal && (
          <EmailPreviewModal
            open
            onClose={() => setShowEmailModal(false)}
            html={emailBody}
            senderName={senderName}
            senderEmail={senderEmailId}
            subject={emailSubject}
          />
        )}

        {/* Page 2 full screen, as the employee's browser shows it (as on
            Create Scenario's review and in the editor). */}
        {showBrowserPage && hasBrowserPage && (
          <BrowserPagePreview
            html={browserPageHtml}
            onClose={() => setShowBrowserPage(false)}
          />
        )}

        {/* ========================================================================= */}
        {/* ── 🌟 MODAL 2: FULLSCREEN LIVE LANDING PAGE PREVIEW                       */}
        {/* ========================================================================= */}
        {showLandingModal &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              id="review-landing-page-fullscreen-viewport"
              style={{
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: "100vw",
                height: "100vh",
                zIndex: 2147483647,
                backgroundColor: "#ffffff",
                display: "flex",
                flexDirection: "column",
                margin: 0,
                padding: 0,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: "16px",
                  left: "16px",
                  zIndex: 2147483647,
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowLandingModal(false)}
                  className="px-4 py-2 rounded-xl bg-black hover:bg-black/80 text-white font-voda font-bold text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer shadow-2xl hover:scale-105 active:scale-95 transition-all border border-white/30"
                >
                  <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
                  Go Back
                </button>
              </div>

              <div
                style={{
                  position: "absolute",
                  top: "16px",
                  right: "16px",
                  zIndex: 2147483647,
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowLandingModal(false)}
                  className="p-2 rounded-xl bg-black/70 hover:bg-black text-white backdrop-blur-md border border-white/20 shadow-2xl cursor-pointer hover:scale-105 active:scale-95 transition-all"
                >
                  <X className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>

              <iframe
                title="Full Screen Live Landing Page"
                srcDoc={getRenderablePreviewHtml()}
                sandbox=""
                style={{
                  width: "100vw",
                  height: "100vh",
                  border: "none",
                  margin: 0,
                  padding: 0,
                  display: "block",
                  backgroundColor: "#ffffff",
                }}
              />
            </div>,
            document.body,
          )}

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
                  <h3 className="text-xl font-voda font-extrabold text-slate-900 dark:text-white tracking-tight">
                    Submitted for Approval
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Your phishing simulation campaign{" "}
                    <strong>"{campaignTitle}"</strong> has been submitted and is
                    now awaiting approval. An approver must review and approve
                    it before it can be sent.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearActiveCampaign();
                    navigate("/start-campaign", IN_WIZARD);
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer"
                >
                  Return to Dashboard
                </button>
              </div>
            </div>,
            document.body,
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 SCREEN TOP-RIGHT CORNER TOASTER (PUBLISH FAILURE)                   */}
        {/* ========================================================================= */}
        {pointsPopup && serverDraft?.campaignId && (
          <GamificationPointsPopup
            campaignId={serverDraft.campaignId}
            isDark={isDark}
            onClose={() => setPointsPopup(false)}
            onSaved={(saved) =>
              adopt({
                pointsRules: saved.pointsRules,
                pointsVersion: saved.pointsVersion,
              })
            }
          />
        )}
        {publishError && (
          <Toast
            message={publishError}
            type="error"
            title="Submission Failed"
            onClose={dismissPublishError}
          >
            {publishProblems.length > 0 && (
              <div className="flex flex-col gap-1 mt-1.5">
                {publishProblems
                  .slice(0, MAX_VISIBLE_PROBLEMS)
                  .map((problem) => (
                    <div key={problem} className="flex items-start gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#E60000] flex-shrink-0 mt-[3px]" />
                      <span className="text-[9px] font-medium text-slate-600 leading-snug">
                        {problem}
                      </span>
                    </div>
                  ))}
                {publishProblems.length > MAX_VISIBLE_PROBLEMS && (
                  <span className="text-[9px] font-bold text-slate-500 pl-3">
                    +{publishProblems.length - MAX_VISIBLE_PROBLEMS} more
                  </span>
                )}
              </div>
            )}
          </Toast>
        )}
      </div>
    </>
  );
};

export default ReviewAndPublishCampaign;
