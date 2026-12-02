import { useState, useEffect, useRef } from 'react';
import { useTrainingCatalog } from '../../services/trainingCatalog';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import { useCampaignDraft } from '../../services/useCampaignDraft';
import { IN_WIZARD } from '../../services/campaignWizard';
import {
  Check,
  ExternalLink,
  Play,
  HelpCircle,
  Award,
  X,
  Maximize2,
  Calendar,
  UploadCloud,
  Download,
} from 'lucide-react';
import { CAMPAIGN_STEPS } from './ChooseAScenario';
import scenariosJsonData from '../Scenarios/ScenariosData.json';
import videoBottomAsset from '../../assets/VideoImageStartACampaign.png';
import quizBottomAsset from '../../assets/QuizImageStartANewCampaign.png';
import certBottomAsset from '../../assets/CertificateImageStartANewCampaign.png';
import { DEMO_USER } from '../../appConfig';
import PageLoading from '../../GlobalComponents/PageLoading';
import SaveDraftButton from '../../GlobalComponents/SaveDraftButton';
import { useSaveCampaignAsDraft } from '../../services/useSaveCampaignAsDraft';
import Toast from '../../GlobalComponents/Toast';
import DateTimeField from '../../GlobalComponents/DateTimeField';
import { PAGE_SCALE } from '../../shared/SharedStyles';
import { coverImageUrl, useCovers } from '../../services/coverCatalogue';
import { exportCertificateAsPdf, resolveCertificateHtml } from '../../services/certificateExport';
import { VideoThumbnail } from '../Training/components/shared/VideoThumbnail';
import { CertificateThumbnail } from '../Training/components/shared/CertificateThumbnail';
import { ScaledCertificateFrame } from '../Training/components/shared/ScaledCertificateFrame';
import PackageViewerModal from '../Training/components/modals/PackageViewerModal';
import { api } from '../../services/api';
import { fromServer, mergePackages } from '../../services/trainingPackages';
import { getPackages } from '../Training/components/utility/db';
import sampleScormUrl from '../../assets/Training(LMS)/samples/sample-scorm12-spot-the-phish.zip?url';
import { nowInAppZone } from '../../shared/dateTime';
import {
  addDaysEndOfDay,
  dateToValue,
  formatDateLabel,
  isBeforeDateTimeDay,
  toWallClockValue,
  withEndOfDayTime,
} from '../../services/calendarDates';

// Training expiry relative-days bounds (0 = same date as campaign end, 100 = ~3 months 10 days)
const MIN_TRAINING_EXPIRY_DAYS = 0;
const MAX_TRAINING_EXPIRY_DAYS = 100;

const SAMPLE_PACKAGE = {
  PackageID: 'SP-SAMPLE',
  PackageName: 'Sample: Spot the phish',
  Description:
    'A small built-in SCORM 1.2 package: three emails, phishing or genuine, then a score.',
  FileName: 'sample-scorm12-spot-the-phish.zip',
  CreatedOn: '02-Nov-2026',
  Size: '0.0 MB',
  duration: 5,
  isLocalUrl: true,
  localPath: sampleScormUrl,
  isSample: true,
};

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

  /* Custom Slim Light Scrollbar */
  .custom-light-scrollbar {
    scrollbar-width: thin;
    scrollbar-color: #CBD5E1 transparent;
  }
  .custom-light-scrollbar::-webkit-scrollbar {
    width: 5px;
    height: 0px;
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
  .dark .custom-light-scrollbar::-webkit-scrollbar-thumb:hover {
    background-color: rgba(255, 255, 255, 0.4);
  }
`;

const CURRENT_STEP_NUMBER = 5; // Step 5: Add Training Path

const AddTrainingPath = () => {
  // Read the cover catalogue so coverImageUrl() can resolve the covers
  // these cards show (services/coverCatalogue.js).
  useCovers();

  // The training catalogue, from the backend (services/trainingCatalog.js).
  const { paths: trainingPathsJson, videos: trainingVideosJson, quizzes: trainingQuizJson, certificates: trainingCertificateJson } = useTrainingCatalog();
  const [trainingPackages, setTrainingPackages] = useState([SAMPLE_PACKAGE]);
  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.trainingPackages.list().then((rows) => (Array.isArray(rows) ? rows.map(fromServer) : [])),
      getPackages().catch(() => []),
    ]).then(([serverRes, dbRes]) => {
      if (!active) return;
      const serverPkgs = serverRes.status === 'fulfilled' ? serverRes.value : [];
      const dbPkgs = dbRes.status === 'fulfilled' ? dbRes.value : [];
      setTrainingPackages(mergePackages(serverPkgs, dbPkgs, [SAMPLE_PACKAGE]));
    });
    return () => {
      active = false;
    };
  }, []);
  const navigate = useNavigate();
  const userContext = useUserType?.() || {};

  // Theme check
  const [isDark, setIsDark] = useState(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark') || !!userContext.isDark;
    }
    return !!userContext.isDark;
  });

  useEffect(() => {
    if (typeof userContext.isDark === 'boolean') {
      setIsDark(userContext.isDark);
    }
  }, [userContext.isDark]);

  useEffect(() => {
    const checkDark = () => {
      const hasDarkClass = document.documentElement.classList.contains('dark');
      setIsDark(hasDarkClass || !!userContext.isDark);
    };
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [userContext.isDark]);

  // Server-backed draft from prior steps (loads asynchronously).
  const { draft: serverDraft, update, flush, loading: draftLoading } = useCampaignDraft({ step: CURRENT_STEP_NUMBER });
  const draft = serverDraft || {};

  // Strict Start Fresh Detection
  const isStartFresh =
    draft.scenarioId === 'start-fresh' ||
    draft.scenarioName === 'Start Fresh' ||
    Boolean(draft.isStartFresh);

  // Find scenario selected in Step 1 if not Start Fresh
  const matchedScenario = !isStartFresh
    ? (scenariosJsonData?.scenarios || []).find((s) => s.scenarioId === draft.scenarioId) || scenariosJsonData?.scenarios?.[0]
    : null;

  // Selected Training Path ID: None preselected if Start Fresh unless explicitly chosen by user.
  // Safe default while the draft is still loading; seeded once it arrives.
  const [selectedPathId, setSelectedPathId] = useState(null);

  // Step 5 sub-view: always starts on 'select' (training path gallery), even
  // when returning from Step 6 -> Step 5. Clicking a path switches to 'configure'
  // (selected path overview + training expiry configuration).
  const [viewMode, setViewMode] = useState('select');

  // Expiry configuration: 'date' (direct picker) or 'days' (offset from campaign end).
  // Only one option is active at a time; the inactive option stays clickable
  // (not HTML-disabled) and is visually greyed out until clicked.
  const [expiryMode, setExpiryMode] = useState('date');
  const [directExpiryOverride, setDirectExpiryOverride] = useState(null);
  const [daysInput, setDaysInput] = useState('');
  const daysInputRef = useRef(null);

  // Reference baseline for campaign end date (UK wall-clock "YYYY-MM-DDTHH:mm").
  const hasExplicitCampaignEnd = Boolean(toWallClockValue(draft.endTime || draft.endAt));
  const campaignEndBase =
    toWallClockValue(draft.endTime || draft.endAt) ||
    toWallClockValue(draft.startTime || draft.startAt) ||
    dateToValue(nowInAppZone());

  const seededExpiryDate = (() => {
    const saved = toWallClockValue(draft.trainingExpiryDate || draft.trainingExpiryAt);
    if (!saved || isBeforeDateTimeDay(saved, campaignEndBase)) return '';
    return withEndOfDayTime(saved);
  })();
  const directExpiryDate = directExpiryOverride !== null ? directExpiryOverride : seededExpiryDate;

  // The draft is fetched asynchronously, so the original preselection logic runs
  // when it lands. Seeded only once so a later save cannot clobber a user pick.
  const seededRef = useRef(false);
  useEffect(() => {
    if (!serverDraft || seededRef.current) return;
    seededRef.current = true;
    setSelectedPathId(
      isStartFresh
        ? (serverDraft.trainingPathAttachedByUser ? (serverDraft.trainingId || null) : null)
        : (serverDraft.trainingId || matchedScenario?.trainingId || 'TP-00001')
    );
  }, [serverDraft, isStartFresh, matchedScenario]);

  // Validation toaster message state
  const [errorMsg, setErrorMsg] = useState('');

  // Expanded detailed sheet modal item
  const [detailItem, setDetailItem] = useState(null);

  // Active playing video modal
  const [activeVideoModal, setActiveVideoModal] = useState(null);

  // Preview modals for Quiz, Certificate & Zip Package
  const [previewQuizModal, setPreviewQuizModal] = useState(null);
  const [previewCertModal, setPreviewCertModal] = useState(null);
  const [previewPackageModal, setPreviewPackageModal] = useState(null);

  // Compute concrete expiry date ("YYYY-MM-DDT23:59") from the active mode.
  const parsedDays =
    daysInput.trim() !== '' && /^\d+$/.test(daysInput.trim()) ? Number(daysInput.trim()) : null;
  const isDaysInRange =
    parsedDays !== null &&
    parsedDays >= MIN_TRAINING_EXPIRY_DAYS &&
    parsedDays <= MAX_TRAINING_EXPIRY_DAYS;
  const computedExpiryFromDays = isDaysInRange ? addDaysEndOfDay(campaignEndBase, parsedDays) : '';
  const activeExpiryDate = expiryMode === 'days' ? computedExpiryFromDays : directExpiryDate;

  const handleSelectPath = (path) => {
    // An explicit pick always wins, even if the draft is still in flight.
    seededRef.current = true;
    setSelectedPathId(path.TrainingPathID);
    setDetailItem(null);
    setErrorMsg('');
    setViewMode('configure');
    update({
      trainingPathAttachedByUser: true,
      trainingId: path.TrainingPathID,
      trainingPathName: path.TrainingPathName
    });
  };

  const handleDirectExpiryChange = (next) => {
    setExpiryMode('date');
    setErrorMsg('');
    if (!next) {
      setDirectExpiryOverride('');
      update({ trainingExpiryDate: '' });
      return;
    }
    if (isBeforeDateTimeDay(next, campaignEndBase)) {
      setErrorMsg('Training expiry date cannot be before the campaign end date');
      return;
    }
    const endOfDay = withEndOfDayTime(next);
    setDirectExpiryOverride(endOfDay);
    update({ trainingExpiryDate: endOfDay });
  };

  const handleDaysChange = (e) => {
    setExpiryMode('days');
    setErrorMsg('');
    const raw = e.target.value;
    if (raw === '') {
      setDaysInput('');
      return;
    }
    // Keep digits only so negative numbers or decimals cannot be entered.
    const digitsOnly = raw.replace(/\D+/g, '');
    setDaysInput(digitsOnly);
    if (digitsOnly !== '') {
      const n = Number(digitsOnly);
      if (n >= MIN_TRAINING_EXPIRY_DAYS && n <= MAX_TRAINING_EXPIRY_DAYS) {
        const concrete = addDaysEndOfDay(campaignEndBase, n);
        if (concrete) update({ trainingExpiryDate: concrete });
      }
    }
  };

  const handleDaysBlur = () => {
    if (daysInput.trim() === '') return;
    const n = Number(daysInput.trim());
    if (!Number.isFinite(n)) {
      setDaysInput('');
      return;
    }
    const clamped = Math.max(MIN_TRAINING_EXPIRY_DAYS, Math.min(MAX_TRAINING_EXPIRY_DAYS, Math.trunc(n)));
    if (clamped !== n) {
      setDaysInput(String(clamped));
      const concrete = addDaysEndOfDay(campaignEndBase, clamped);
      if (concrete) update({ trainingExpiryDate: concrete });
    }
  };

  const validateExpiryForProceed = () => {
    if (expiryMode === 'days') {
      if (daysInput.trim() === '') {
        setErrorMsg(`Please enter the number of days (${MIN_TRAINING_EXPIRY_DAYS}–${MAX_TRAINING_EXPIRY_DAYS}) or pick an expiry date`);
        return '';
      }
      if (!isDaysInRange || !computedExpiryFromDays) {
        setErrorMsg(`Number of days must be between ${MIN_TRAINING_EXPIRY_DAYS} and ${MAX_TRAINING_EXPIRY_DAYS}`);
        return '';
      }
      return computedExpiryFromDays;
    }

    if (!directExpiryDate) {
      setErrorMsg('Please select a Training Expiry Date or enter the number of days');
      return '';
    }
    if (isBeforeDateTimeDay(directExpiryDate, campaignEndBase)) {
      setErrorMsg('Training expiry date cannot be before the campaign end date');
      return '';
    }
    return withEndOfDayTime(directExpiryDate) || '';
  };

  const handleProceed = async () => {
    if (!selectedPathId) {
      setErrorMsg('Please select a Training Path to proceed');
      return;
    }
    const activePath = trainingPathsJson.find((p) => p.TrainingPathID === selectedPathId);
    if (!activePath) {
      setErrorMsg('Please select a Training Path to proceed');
      return;
    }

    // On the gallery screen, if no valid expiry date is set yet (e.g. scenario
    // default), take the user into the overview + expiry view instead of skipping it.
    if (viewMode === 'select') {
      const savedOrActive =
        activeExpiryDate && !isBeforeDateTimeDay(activeExpiryDate, campaignEndBase)
          ? withEndOfDayTime(activeExpiryDate)
          : '';
      if (!savedOrActive) {
        setErrorMsg('');
        setViewMode('configure');
        return;
      }
      update({
        trainingPathAttachedByUser: true,
        trainingId: activePath.TrainingPathID,
        trainingPathName: activePath.TrainingPathName,
        trainingExpiryDate: savedOrActive,
      });
      await flush().catch(() => {});
      navigate('/start-campaign/review', IN_WIZARD);
      return;
    }

    const finalExpiryDate = validateExpiryForProceed();
    if (!finalExpiryDate) return;

    update({
      trainingPathAttachedByUser: true,
      trainingId: activePath.TrainingPathID,
      trainingPathName: activePath.TrainingPathName,
      trainingExpiryDate: finalExpiryDate,
    });
    await flush().catch(() => {});
    navigate('/start-campaign/review', IN_WIZARD);
  };

  // Back in 'configure' returns to Step 5 training path selection; Back in 'select'
  // returns to Step 4. Any pending debounced save is flushed before leaving Step 5.
  const handleGoBack = async () => {
    if (viewMode === 'configure') {
      setErrorMsg('');
      setViewMode('select');
      return;
    }
    await flush().catch(() => {});
    navigate('/start-campaign/landing-page', IN_WIZARD);
  };

  // The selection is saved on click: save anything pending and leave the
  // campaign under Drafts.
  const { saveAsDraft, saving: savingDraft } = useSaveCampaignAsDraft({ draft: serverDraft, update, flush, onError: setErrorMsg });

  const stepsList = CAMPAIGN_STEPS || [
    { id: 'scenario', step: 1, titleLine1: 'Choose A', titleLine2: 'Scenario' },
    { id: 'details', step: 2, titleLine1: 'Details &', titleLine2: 'Settings' },
    { id: 'email', step: 3, titleLine1: 'Campaign', titleLine2: 'Email' },
    { id: 'landing', step: 4, titleLine1: 'Landing', titleLine2: 'Page' },
    { id: 'training', step: 5, titleLine1: 'Add Training', titleLine2: 'Path' },
    { id: 'review', step: 6, titleLine1: 'Review &', titleLine2: 'Publish' }
  ];

  // Helper to resolve linked package/videos, optional quiz, and certificate
  const resolvePathDetails = (path) => {
    if (!path) {
      return {
        isZipPath: false,
        zipPackage: null,
        videos: [],
        quiz: null,
        certificate: null,
        questionCount: 0,
        passingScore: 80,
      };
    }

    const isZipPath = Boolean(path.isZipPath || path.attachedZipID);
    const zipPackage = isZipPath
      ? trainingPackages.find((p) => p.PackageID === path.attachedZipID) || {
          PackageID: path.attachedZipID || 'SP-PACKAGE',
          PackageName: path.TrainingPathName || 'Imported Training Package',
          Description:
            path.Description ||
            'Interactive SCORM / HTML5 training package attached to this training path.',
          duration: path.UsedTime || null,
        }
      : null;

    const videos = isZipPath
      ? []
      : (path.TrainingVideoAttached || []).map(
          (vidId) =>
            trainingVideosJson.find((v) => v.TrainingVideoID === vidId) || {
              TrainingVideoID: vidId,
              TrainingVideoName: 'Security Awareness Module',
              Description: 'Comprehensive training video module on identifying phishing lures.'
            }
        );

    const quizId = !isZipPath ? path.TrainingQuizAttached?.[0] : null;
    const quiz = quizId
      ? trainingQuizJson.find((q) => q.TrainingQuizID === quizId) || {
          TrainingQuizID: quizId,
          TrainingQuizName: 'Phishing Awareness Assessment',
          Description: '',
        }
      : null;

    const certId = path.TrainingCertificateAttached?.[0];
    const certificate =
      (certId && trainingCertificateJson.find((c) => c.TrainingCertificateID === certId)) ||
      trainingCertificateJson[0] ||
      null;

    const questionCount = quiz?.QuizData ? Object.keys(quiz.QuizData).length : quiz ? 10 : 0;
    const passingScore = quiz?.TrainingCompletionThreshold || 80;

    return { isZipPath, zipPackage, videos, quiz, certificate, questionCount, passingScore };
  };

  // Helper to load scenario cover image for the path card
  // Covers come from the catalogue (services/coverCatalogue.js).
  const getCoverImage = coverImageUrl;

  // Helper to load uploaded video asset from src/assets/
  const getVideoSource = (video) => {
    if (!video) return '';
    const src = video.TrainingVideo || video.VideoURL || video.videoUrl || video.VideoPath || '';
    if (!src) return '';
    if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('blob:')) {
      return src;
    }
    const fileName = src.split('/').pop();
    try {
      return new URL(`../../assets/${fileName}`, import.meta.url).href;
    } catch {
      return src;
    }
  };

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
          isDark ? 'bg-white text-black border-white/10' : 'bg-[#000000] text-white border-black/10'
        }`}
      >
        <div className="flex items-center gap-3">
          <h1 className="text-[13.5px] font-bold tracking-tight uppercase">
              Start New Campaign
            </h1>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN CONTAINER WITH DOCKED PROGRESS-FILL STEPPER STRIP              */}
        {/* ========================================================================= */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${
            isDark ? 'bg-[#0F1015] border-white/10' : 'bg-white border-slate-200'
          }`}
        >
          {/* The campaign is on its way from the server. */}
          <PageLoading show={draftLoading} isDark={isDark} />

          {/* ── DOCKED CONTINUOUS STEPPER STRIP ── */}
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none pointer-events-none cursor-default ${
              isDark ? 'border-white/10 bg-[#12141A]' : 'border-slate-200/90 bg-white'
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
                    isFilled ? 'bg-black dark:bg-white text-white dark:text-black' : 'bg-transparent'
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
                        isDark ? 'bg-white text-black' : 'bg-black text-white'
                      }`}
                    >
                      {step.step}
                    </div>
                  )}

                  {/* Step Label */}
                  <div
                    className={`flex flex-col text-left leading-tight text-[11.5px] font-bold ${
                      isCompleted
                        ? 'text-[#8ED973] dark:text-[#74D054]'
                        : isCurrent
                        ? 'text-white dark:text-black'
                        : isDark
                        ? 'text-white opacity-85'
                        : 'text-slate-900 opacity-85'
                    }`}
                  >
                    <span>{step.titleLine1}</span>
                    <span>{step.titleLine2}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* ========================================================================= */}
          {/* ── 3. WORKSPACE: GALLERY VIEW OR SELECTED PATH + EXPIRY CONFIGURATION     */}
          {/* ========================================================================= */}
          <div className="flex-1 min-h-0 p-2 sm:p-3 flex flex-col overflow-hidden">
            <div className="w-full flex-1 min-h-0 flex flex-col overflow-hidden">
              {viewMode === 'configure' && selectedPathId ? (
                (() => {
                  const activeConfigPath =
                    trainingPathsJson.find((p) => p.TrainingPathID === selectedPathId) || null;
                  if (!activeConfigPath) return null;
                  const {
                    isZipPath: configIsZipPath,
                    zipPackage: configZipPackage,
                    videos: configVideos,
                    quiz: configQuiz,
                    certificate: configCert,
                    questionCount: configQuestionCount,
                    passingScore: configPassingScore,
                  } = resolvePathDetails(activeConfigPath);

                  const configSummaryLabel = configIsZipPath
                    ? '1 Zip Package · 1 Certificate'
                    : `${configVideos.length} ${configVideos.length === 1 ? 'Video' : 'Videos'}${configQuiz ? ' · 1 Quiz' : ''} · 1 Certificate`;

                  const certificateSection = (
                    <div
                      className={`rounded-2xl px-3.5 py-3 border flex flex-col gap-1.5 text-left ${
                        isDark
                          ? 'bg-[#211C13] border-white/10 text-white'
                          : 'bg-[#F8EED9] border-[#E7D7B4] text-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 flex-shrink-0">
                        <div className="flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5" />
                          <h3 className="text-[13px] font-voda font-bold tracking-tight">
                            Certificate
                          </h3>
                        </div>
                      </div>

                      <div className="py-1">
                        <div
                          className={`rounded-xl p-3 flex items-center justify-between gap-2.5 border ${
                            isDark
                              ? 'bg-[#15161A] border-white/10 text-white'
                              : 'bg-white/85 border-black/5 text-slate-900'
                          }`}
                        >
                          <div className="flex flex-col gap-1 min-w-0 flex-1 text-left">
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8.5px] font-bold font-mono-tech bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white w-fit">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                              <span>{configCert?.TrainingCertificateID || 'TC-00001'}</span>
                            </div>
                            <h4 className="text-[11.5px] font-bold leading-snug line-clamp-1">
                              {configCert?.TrainingCertificateName || 'Security Awareness Certificate'}
                            </h4>
                            <p className="text-[9px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
                              {configCert?.Description || 'Completion certificate awarded once the training path is completed.'}
                            </p>
                          </div>

                          {/* Square Certificate Thumbnail on Right */}
                          <button
                            type="button"
                            onClick={() => configCert && setPreviewCertModal(configCert)}
                            className="w-[64px] h-[64px] rounded-xl bg-slate-950 relative overflow-hidden flex-shrink-0 cursor-pointer border border-black/10 dark:border-white/15 flex items-center justify-center"
                            title="Click to preview certificate"
                          >
                            {configCert?.['Certificate(html)'] ? (
                              <CertificateThumbnail
                                certificate={configCert}
                                userName={draft.userName || DEMO_USER.name}
                                trainingPathName={activeConfigPath.TrainingPathName}
                              />
                            ) : (
                              <Award className="w-6 h-6 text-amber-300" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );

                  const isDateActive = expiryMode === 'date';
                  const isDaysActive = expiryMode === 'days';
                  const daysOutOfRange =
                    daysInput.trim() !== '' &&
                    (!/^\d+$/.test(daysInput.trim()) ||
                      Number(daysInput.trim()) < MIN_TRAINING_EXPIRY_DAYS ||
                      Number(daysInput.trim()) > MAX_TRAINING_EXPIRY_DAYS);

                  return (
                    <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden pb-2">
                      {/* Full-Width Selected Training Path Title Bar (ID + Title on same top row, no Created on) */}
                      <div
                        className={`w-full rounded-2xl px-3.5 py-2.5 flex flex-col gap-1 flex-shrink-0 border ${
                          isDark
                            ? 'bg-[#15161A] text-white border-white/10'
                            : 'bg-black text-white border-black/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1 text-left">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/85 text-black flex-shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                              <span>{activeConfigPath.TrainingPathID}</span>
                            </div>
                            <h2 className="text-[14.5px] sm:text-[15.5px] font-voda font-bold text-white leading-tight truncate">
                              {activeConfigPath.TrainingPathName}
                            </h2>
                          </div>

                          <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[9.5px] font-bold text-white whitespace-nowrap flex-shrink-0">
                            {configSummaryLabel}
                          </span>
                        </div>
                        {activeConfigPath.Description && (
                          <p className="text-[10px] text-white/75 leading-snug line-clamp-1 text-left">
                            {activeConfigPath.Description}
                          </p>
                        )}
                      </div>

                      {/* Two-Column Split: Path Content Overview (Left ~58%) & Expiry Config (Right ~42%) */}
                      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch overflow-y-auto lg:overflow-hidden">
                        {/* 👈 LEFT COLUMN: TRAINING PATH CONTENTS (2-row layout; only videos grid scrolls internally) */}
                        <div className="lg:col-span-7 min-h-0 lg:overflow-hidden flex flex-col gap-3">
                          {configIsZipPath ? (
                            <>
                              {/* Zip Path Row 1: Zip Training Package */}
                              <div
                                className={`flex-shrink-0 rounded-2xl px-3.5 py-3 border flex flex-col gap-1.5 text-left ${
                                  isDark
                                    ? 'bg-[#2E200C] border-white/10 text-white'
                                    : 'bg-[#FFEFCE] border-[#FFE19C] text-slate-900'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1.5 flex-shrink-0">
                                  <div className="flex items-center gap-1.5">
                                    <UploadCloud className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    <h3 className="text-[13px] font-voda font-bold tracking-tight">
                                      Training Package
                                    </h3>
                                  </div>
                                  <span
                                    className={`px-2.5 py-0.5 rounded-full text-[9px] font-bold ${
                                      isDark ? 'bg-white/10 text-white' : 'bg-white text-slate-800'
                                    }`}
                                  >
                                    {configZipPackage?.duration ? `${configZipPackage.duration} Mins` : 'Zip Package'}
                                  </span>
                                </div>

                                <div className="py-1">
                                  <div
                                    className={`rounded-xl p-3 flex items-center justify-between gap-2.5 border ${
                                      isDark
                                        ? 'bg-[#15161A] border-white/10 text-white'
                                        : 'bg-white/85 border-black/5 text-slate-900'
                                    }`}
                                  >
                                    <div className="flex flex-col gap-1 min-w-0 flex-1 text-left">
                                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8.5px] font-bold font-mono-tech bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white w-fit">
                                        <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                        <span>{configZipPackage?.PackageID || 'SP-PACKAGE'}</span>
                                      </div>
                                      <h4 className="text-[11.5px] font-bold leading-snug line-clamp-1">
                                        {configZipPackage?.PackageName || 'Imported Training Package'}
                                      </h4>
                                      <p className="text-[9px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
                                        {configZipPackage?.Description || 'Interactive SCORM / HTML5 training package.'}
                                      </p>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => configZipPackage && setPreviewPackageModal(configZipPackage)}
                                      className={`px-3 py-1.5 rounded-lg text-[9.5px] font-bold cursor-pointer flex-shrink-0 border ${
                                        isDark
                                          ? 'bg-white text-black border-white/20 hover:bg-white/90'
                                          : 'bg-black text-white border-black hover:bg-black/85'
                                      }`}
                                    >
                                      Preview
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* Zip Path Row 2: Certificate (Full Width) */}
                              <div className="flex-shrink-0">
                                {certificateSection}
                              </div>
                            </>
                          ) : (
                            <>
                              {/* Standard Row 1: Videos Section (scrollable internally when multiple rows exceed space) */}
                              <div
                                className={`min-h-0 flex flex-col rounded-2xl px-3.5 py-3 border gap-1.5 text-left ${
                                  isDark
                                    ? 'bg-[#1D1615] border-white/10 text-white'
                                    : 'bg-[#F5E5E1] border-[#E8CEC8] text-slate-900'
                                }`}
                              >
                                <div className="flex items-center justify-between flex-shrink-0">
                                  <div className="flex items-center gap-1.5">
                                    <Play className="w-3.5 h-3.5 fill-current" />
                                    <h3 className="text-[13px] font-voda font-bold tracking-tight">
                                      Videos
                                    </h3>
                                  </div>
                                  <span
                                    className={`px-2.5 py-0.5 rounded-full text-[9px] font-bold ${
                                      isDark ? 'bg-white/10 text-white' : 'bg-white text-slate-800'
                                    }`}
                                  >
                                    {configVideos.length} {configVideos.length === 1 ? 'Module' : 'Modules'}
                                  </span>
                                </div>

                                {configVideos.length > 0 ? (
                                  <div className="flex-1 min-h-0 overflow-y-auto custom-light-scrollbar pr-1 py-1">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                      {configVideos.map((vid) => {
                                        const vidSrc = getVideoSource(vid);
                                        return (
                                          <div
                                            key={vid.TrainingVideoID}
                                            className={`rounded-xl p-2.5 flex items-center justify-between gap-2.5 border ${
                                              isDark
                                                ? 'bg-[#15161A] border-white/10 text-white'
                                                : 'bg-white/85 border-black/5 text-slate-900'
                                            }`}
                                          >
                                            <div className="flex flex-col gap-1 min-w-0 flex-1 text-left">
                                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8.5px] font-bold font-mono-tech bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white w-fit">
                                                <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                                <span>{vid.TrainingVideoID}</span>
                                              </div>
                                              <h4 className="text-[11.5px] font-bold leading-snug line-clamp-1">
                                                {vid.TrainingVideoName}
                                              </h4>
                                              <p className="text-[9px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
                                                {vid.Description || 'Comprehensive training video module on identifying phishing lures.'}
                                              </p>
                                            </div>

                                            {/* Square Video Thumbnail on Right */}
                                            <button
                                              type="button"
                                              onClick={() => setActiveVideoModal(vid)}
                                              className="w-[64px] h-[64px] rounded-xl bg-black relative overflow-hidden flex-shrink-0 cursor-pointer border border-black/10 dark:border-white/15"
                                              title="Click to play video"
                                            >
                                              <VideoThumbnail videoSrc={vidSrc} className="w-full h-full object-cover" />
                                              <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                                                <div className="w-6 h-6 rounded-full bg-black/80 text-white flex items-center justify-center border border-white/25">
                                                  <Play className="w-3 h-3 fill-white ml-0.5" />
                                                </div>
                                              </div>
                                            </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ) : (
                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 py-1">
                                    No videos attached to this training path.
                                  </p>
                                )}
                              </div>

                              {/* Standard Row 2: Quiz (0 or 1) & Certificate (1) */}
                              <div className={`flex-shrink-0 grid grid-cols-1 ${configQuiz ? 'md:grid-cols-2' : ''} gap-3 items-stretch`}>
                                {configQuiz && (
                                  <div
                                    className={`rounded-2xl px-3.5 py-3 border flex flex-col gap-1.5 text-left ${
                                      isDark
                                        ? 'bg-[#142019] border-white/10 text-white'
                                        : 'bg-[#E2EFE7] border-[#C8DFD1] text-slate-900'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1.5 flex-shrink-0">
                                      <div className="flex items-center gap-1.5">
                                        <HelpCircle className="w-3.5 h-3.5" />
                                        <h3 className="text-[13px] font-voda font-bold tracking-tight">
                                          Quiz
                                        </h3>
                                      </div>
                                      <span
                                        className={`px-2.5 py-0.5 rounded-full text-[9px] font-bold ${
                                          isDark ? 'bg-white/10 text-white' : 'bg-white text-slate-800'
                                        }`}
                                      >
                                        {configQuestionCount} Qs · {configPassingScore}%
                                      </span>
                                    </div>

                                    <div className="py-1">
                                      <div
                                        className={`rounded-xl p-3 flex items-center justify-between gap-2.5 border ${
                                          isDark
                                            ? 'bg-[#15161A] border-white/10 text-white'
                                            : 'bg-white/85 border-black/5 text-slate-900'
                                        }`}
                                      >
                                        <div className="flex flex-col gap-1 min-w-0 flex-1 text-left">
                                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8.5px] font-bold font-mono-tech bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-white w-fit">
                                            <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                            <span>{configQuiz.TrainingQuizID || 'TQ-00001'}</span>
                                          </div>
                                          <h4 className="text-[11.5px] font-bold leading-snug line-clamp-1">
                                            {configQuiz.TrainingQuizName || 'Phishing Awareness Assessment'}
                                          </h4>
                                          <p className="text-[9px] text-slate-600 dark:text-slate-300 leading-snug line-clamp-2">
                                            {configQuiz.Description || `${configQuestionCount} questions · Pass: ${configPassingScore}%`}
                                          </p>
                                        </div>

                                        <button
                                          type="button"
                                          onClick={() => setPreviewQuizModal(configQuiz)}
                                          className={`px-3 py-1.5 rounded-lg text-[9.5px] font-bold cursor-pointer flex-shrink-0 border ${
                                            isDark
                                              ? 'bg-white text-black border-white/20 hover:bg-white/90'
                                              : 'bg-black text-white border-black hover:bg-black/85'
                                          }`}
                                        >
                                          Preview
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {certificateSection}
                              </div>
                            </>
                          )}
                        </div>

                        {/* 👉 RIGHT COLUMN: TRAINING EXPIRY DATE CONFIGURATION */}
                        <div
                          className={`lg:col-span-5 min-h-0 overflow-y-auto custom-light-scrollbar rounded-2xl p-3.5 border flex flex-col justify-between gap-2.5 text-left ${
                            isDark
                              ? 'bg-[#1C1E24] border-white/10 text-white'
                              : 'bg-[#F1F5F7] border-slate-200 text-slate-900'
                          }`}
                        >
                          <div className="flex flex-col gap-2.5">
                            <h3 className="text-[13.5px] font-voda font-bold tracking-tight">
                              Training Expiry Date <span className="text-[#FF6B6B] dark:text-[#FFA8A8]">*</span>
                            </h3>

                            {/* Campaign End Date Reference (date only, no time) */}
                            <div
                              className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                                isDark ? 'bg-[#15161A] border-white/10' : 'bg-white border-slate-200'
                              }`}
                            >
                              <div className="flex flex-col min-w-0">
                                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  {hasExplicitCampaignEnd ? 'Campaign End Date' : 'Campaign End Baseline (Auto-End)'}
                                </span>
                                <span className="text-[11px] font-bold truncate mt-0.5">
                                  {formatDateLabel(campaignEndBase)}
                                </span>
                              </div>
                              <Calendar className="w-4 h-4 text-slate-400 flex-shrink-0" />
                            </div>

                            {/* Option 1: Direct Date Selector (date-only; assumes 23:59) */}
                            <div
                              onClick={() => {
                                setExpiryMode('date');
                                setErrorMsg('');
                              }}
                              className={`rounded-xl p-3 border cursor-pointer flex flex-col gap-1.5 ${
                                isDark ? 'bg-[#15161A]' : 'bg-white'
                              } ${
                                isDateActive
                                  ? 'border-black dark:border-white ring-1 ring-black/15 dark:ring-white/25'
                                  : 'border-slate-200 dark:border-white/10 opacity-45 grayscale'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold">
                                  Select Expiry Date Directly
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[8.5px] font-bold ${
                                    isDateActive
                                      ? 'bg-[#8ED973] text-white'
                                      : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {isDateActive ? 'Active' : 'Click to use'}
                                </span>
                              </div>

                              <DateTimeField
                                value={directExpiryDate}
                                onChange={handleDirectExpiryChange}
                                min={campaignEndBase}
                                dateOnly
                                isDark={isDark}
                                ariaLabel="Training expiry date"
                                placeholder="Select training expiry date"
                              />
                            </div>

                            {/* Option 2: Number of Days After Campaign End */}
                            <div
                              onClick={() => {
                                setExpiryMode('days');
                                setErrorMsg('');
                                daysInputRef.current?.focus();
                              }}
                              className={`rounded-xl p-3 border cursor-pointer flex flex-col gap-1.5 ${
                                isDark ? 'bg-[#15161A]' : 'bg-white'
                              } ${
                                isDaysActive
                                  ? 'border-black dark:border-white ring-1 ring-black/15 dark:ring-white/25'
                                  : 'border-slate-200 dark:border-white/10 opacity-45 grayscale'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <label
                                  htmlFor="training-expiry-days"
                                  className="text-[11px] font-bold cursor-pointer"
                                >
                                  Or Set Days After Campaign End
                                </label>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[8.5px] font-bold ${
                                    isDaysActive
                                      ? 'bg-[#8ED973] text-white'
                                      : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {isDaysActive ? 'Active' : 'Click to use'}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <input
                                  ref={daysInputRef}
                                  id="training-expiry-days"
                                  type="number"
                                  inputMode="numeric"
                                  min={MIN_TRAINING_EXPIRY_DAYS}
                                  max={MAX_TRAINING_EXPIRY_DAYS}
                                  step={1}
                                  value={daysInput}
                                  onFocus={() => {
                                    setExpiryMode('days');
                                    setErrorMsg('');
                                  }}
                                  onChange={handleDaysChange}
                                  onBlur={handleDaysBlur}
                                  placeholder={`${MIN_TRAINING_EXPIRY_DAYS} – ${MAX_TRAINING_EXPIRY_DAYS}`}
                                  className={`w-full h-9 px-3 rounded-xl border text-[11px] font-semibold outline-none ${
                                    isDark
                                      ? 'bg-[#0F1015] border-white/15 text-white placeholder-slate-500'
                                      : 'bg-[#F8FAFC] border-slate-200 text-slate-900 placeholder-slate-400'
                                  } ${daysOutOfRange ? 'border-[#E60000]' : ''}`}
                                />
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                  days
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Concrete Final Output Date Summary (date only, no time) */}
                          <div
                            className={`rounded-xl px-3 py-2 border flex flex-col gap-0.5 ${
                              isDark ? 'bg-[#12141A] border-white/15' : 'bg-white border-slate-300'
                            }`}
                          >
                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Final Training Expiry Date
                            </span>
                            <span className="text-[11.5px] font-bold">
                              {activeExpiryDate
                                ? formatDateLabel(activeExpiryDate) || activeExpiryDate
                                : 'Not selected yet'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                /* Gallery Cards Grid (Internally Scrollable Area with Light Slim Scrollbar & No Horizontal Scroll) */
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pr-3.5 custom-light-scrollbar">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 items-start pb-4">
                    {trainingPathsJson.map((path) => {
                    const isSelected = selectedPathId === path.TrainingPathID;
                    const { isZipPath, zipPackage, videos, quiz, questionCount, passingScore } = resolvePathDetails(path);
                    const coverSrc = getCoverImage(path['Thumbnail(CoverImage)'] || 'CovImg-001.png');

                    return (
                      <div
                        key={path.TrainingPathID}
                        className="relative group w-full h-[220px] cursor-pointer hover:z-30 transition-all duration-300"
                        onClick={() => handleSelectPath(path)}
                      >
                        {/* 🌟 1. Underlying Peeking Drawer (Exact 1-2px Peek at Rest, Slides Smoothly on Hover) */}
                        <div
                          className={`absolute inset-0 rounded-3xl transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] z-0 border overflow-hidden ${
                            isDark
                              ? 'bg-[#E4ECF0] border-white/10 text-white'
                              : 'bg-[#EBF1F5] border-slate-300 text-slate-800'
                          } translate-x-[10px] translate-y-[10px] group-hover:translate-x-[10px] group-hover:translate-y-[50px] group-hover:shadow-xl`}
                        >
                          {/* Stats items docked at bottom of the open drawer */}
                          <div className="absolute bottom-0 left-0 right-0 h-[50px] flex items-center justify-between px-3.5 py-1.5 opacity-0 group-hover:opacity-100 -translate-y-1 group-hover:translate-y-0 transition-all duration-300 delay-75 pointer-events-none group-hover:pointer-events-auto">
                            {isZipPath ? (
                              <div className="flex items-center gap-1.5">
                                <div className="w-7 h-7 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                                  <UploadCloud className="w-4 h-4 text-amber-400" />
                                </div>
                                <div className="flex flex-col text-left leading-tight">
                                  <span className="text-[10px] font-bold text-slate-900">
                                    Zip Package
                                  </span>
                                  <span className="text-[8.5px] text-slate-500">
                                    {zipPackage?.duration ? `${zipPackage.duration}m` : 'Interactive'}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <>
                                {/* Item 1: Videos */}
                                <div className="flex items-center gap-1.5">
                                  <div className="w-7 h-7 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                  </div>
                                  <div className="flex flex-col text-left leading-tight">
                                    <span className="text-[10px] font-bold text-slate-900">
                                      {videos.length} Videos
                                    </span>
                                    <span className="text-[8.5px] text-slate-500">
                                      Total: {path.UsedTime ? `${path.UsedTime}m` : '10s'}
                                    </span>
                                  </div>
                                </div>

                                {/* Item 2: Quiz */}
                                <div className="flex items-center gap-1.5 -ml-3">
                                  <div className="w-7 h-7 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                                    <HelpCircle className="w-4 h-4" />
                                  </div>
                                  <div className="flex flex-col text-left leading-tight">
                                    <span className="text-[10px] font-bold text-slate-900">
                                      {quiz ? '1 Quiz' : 'No Quiz'}
                                    </span>
                                    <span className="text-[8.5px] text-slate-500">
                                      {quiz ? `${questionCount} Qs` : 'Optional'}
                                    </span>
                                  </div>
                                </div>
                              </>
                            )}

                            {/* Item 3: Certificate */}
                            <div className="flex items-center gap-1.5 mr-2">
                              <div className="w-7 h-7 rounded-full bg-black text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                                <Award className="w-4 h-4" />
                              </div>
                              <div className="flex flex-col text-left leading-tight">
                                <span className="text-[10px] font-bold text-slate-900">
                                  1 Cert
                                </span>
                                <span className="text-[8.5px] text-slate-500">
                                  {quiz ? `Pass: ${passingScore}%` : 'Included'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 🌟 2. Main Card Layer */}
                        <div
                          className={`relative p-4 rounded-3xl transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] flex flex-col justify-between overflow-hidden select-none w-full h-[220px] shadow-sm z-10 ${
                            isDark
                              ? 'bg-[#15161A] text-white border border-white/10'
                              : 'bg-black text-white border border-black/10'
                          } ${isSelected ? 'ring-2 ring-inset ring-[#8ED973]' : ''} group-hover:-translate-y-0.5`}
                        >
                          {/* Top Bar: Badge (Left) + Creation Date & Expand Sheet Button (Right) */}
                          <div className="flex items-center justify-between mb-1 z-10">
                            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10.5px] font-bold bg-white/75 text-black/75 shadow-2xs">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                              <span>{path.TrainingPathID}</span>
                            </div>

                            <div className="flex items-center gap-1 text-[10px] font-bold text-white/70">
                              <span>Created on: {path.CreatedOn}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailItem(path);
                                }}
                                className="p-1 rounded hover:bg-white/15 text-white/80 hover:text-white transition-colors cursor-pointer"
                                title="Expand in Sheet Pop-up"
                              >
                                <ExternalLink className="w-3.5 h-3.5 stroke-[2.2]" />
                              </button>
                            </div>
                          </div>

                          {/* Title & Description */}
                          <div className="flex flex-col gap-1 text-left z-10 max-w-[70%]">
                            <h3 className="text-[14.5px] font-voda font-bold text-white leading-tight tracking-tight mb-3">
                              {path.TrainingPathName}
                            </h3>
                            <p className="text-[9px] text-white/75 font-medium line-clamp-4 leading-relaxed -mt-0.5">
                              <strong>Description: </strong>
                              {path.Description}
                            </p>
                          </div>

                          {/* Bottom Left Button */}
                          <div className="pt-2 z-10 flex items-center">
                            {isSelected ? (
                              <div className="px-3 py-1 rounded-md bg-[#8ED973] text-white text-[10.5px] font-bold flex items-center gap-1 shadow-2xs">
                                <span>Selected</span>
                                <Check className="w-3 h-3 stroke-[3]" />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectPath(path);
                                }}
                                className="px-3.5 py-1 rounded-md bg-[#E2E8F0] hover:bg-white text-slate-900 text-[10.5px] font-bold transition-all shadow-2xs cursor-pointer"
                              >
                                Select This
                              </button>
                            )}
                          </div>

                          {/* 3D Asset cropped 10% bottom & right */}
                          <div className="absolute -right-[5%] -bottom-[7%] w-[125px] h-[125px] pointer-events-none select-none flex items-center justify-center overflow-hidden z-0">
                            <img
                              src={coverSrc}
                              alt={path.TrainingPathName}
                              className="w-full h-full object-contain filter drop-shadow-md"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </div>
              )}

              {/* Bottom Action Bar */}
              <div className="flex items-center justify-end gap-2.5 pt-2 -mt-2 border-black/5 dark:border-white/10">
                <SaveDraftButton
                  onClick={() =>
                    saveAsDraft(
                      activeExpiryDate && !isBeforeDateTimeDay(activeExpiryDate, campaignEndBase)
                        ? { trainingExpiryDate: withEndOfDayTime(activeExpiryDate) }
                        : undefined
                    )
                  }
                  busy={savingDraft}
                  disabled={draftLoading}
                />
                <button
                  type="button"
                  onClick={handleGoBack}
                  className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase cursor-pointer shadow-xs flex items-center justify-center"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleProceed}
                  className="w-[90px] h-[24px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm cursor-pointer flex items-center justify-center"
                >
                  NEXT
                </button>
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
            onClose={() => setErrorMsg('')}
          />
        )}

        {/* ========================================================================= */}
        {/* ── 🌟 EXACT DESIGN: EXPANDED POP-UP (ZERO-SCROLL FIXED FIT)               */}
        {/* ========================================================================= */}
        {detailItem &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[2147483640] bg-white/5 dark:bg-white/25 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-hidden animate-in fade-in duration-200"
              onClick={() => setDetailItem(null)}
            >
              <div
                className="w-full max-w-[1160px] h-[min(750px,88vh)] rounded-[16px] bg-black text-white p-4 sm:p-6 border border-white/10 shadow-2xl relative flex flex-col justify-between overflow-hidden animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
              >
                {/* ── Top Bar: Pill Badge (Left) + "Go Back" Button (Right) ── */}
                <div className="flex items-center justify-between flex-shrink-0">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white text-black text-[10px] font-bold shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                    <span>{detailItem.TrainingPathID}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailItem(null)}
                    className="px-4 py-1 rounded-xl bg-[#71767C] hover:bg-[#60656A] text-white text-[9.5px] font-bold transition-all cursor-pointer shadow-sm"
                  >
                    Go Back
                  </button>
                </div>

                {/* ── Path Title & Description ── */}
                <div className="flex flex-col gap-1 text-left my-2 flex-shrink-0">
                  <h2 className="text-[17px] sm:text-[19px] font-voda font-extrabold text-white tracking-tight leading-tight">
                    {detailItem.TrainingPathName}
                  </h2>
                  <p className="text-[11px] text-white/90 leading-snug line-clamp-2">
                    <strong className="font-bold text-white">Description: </strong>
                    {detailItem.Description}
                  </p>
                </div>

                {/* ── Created on (Left) & Selection Status Button (Right) ── */}
                <div className="flex items-center justify-between flex-shrink-0">
                  <span className="text-[11.5px] text-white font-bold">
                    Created on: {detailItem.CreatedOn}
                  </span>

                  {selectedPathId === detailItem.TrainingPathID ? (
                    <div className="px-4 py-1 rounded-xl bg-[#8BD76B] text-white font-voda font-bold text-[12px] flex items-center gap-1.5 shadow-sm">
                      <span>Selected</span>
                      <div className="w-3.5 h-3.5 rounded-full bg-white text-[#8BD76B] flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3.5]" />
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSelectPath(detailItem)}
                      className="px-4 py-1 rounded-xl bg-white text-black font-voda font-bold text-[11px] hover:bg-white/90 transition-all cursor-pointer shadow-sm"
                    >
                      Select This
                    </button>
                  )}
                </div>

                {/* ── Thin Divider Line ── */}
                <div className="w-full h-px bg-white/20 my-2 flex-shrink-0" />

                {/* ── 2 COLUMNS: VIDEOS OR ZIP PACKAGE (LEFT) & QUIZ + CERTIFICATE (RIGHT) ── */}
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch text-slate-900 overflow-hidden">
                  {/* 👈 LEFT COLUMN: VIDEOS OR ZIP PACKAGE CARD */}
                  {(() => {
                    const { isZipPath, zipPackage, videos } = resolvePathDetails(detailItem);
                    if (isZipPath) {
                      return (
                        <div className="relative rounded-[12px] p-3.5 sm:p-4 bg-[#FFEFCE] flex flex-col justify-between overflow-hidden shadow-xs h-full">
                          <div className="flex flex-col min-h-0">
                            <div className="flex-shrink-0">
                              <div className="flex items-center justify-between mb-0.5">
                                <h3 className="text-[15px] font-voda font-bold text-black tracking-tight flex items-center gap-1.5">
                                  <UploadCloud className="w-4 h-4 text-amber-600" />
                                  Training Package
                                </h3>
                                <span className="px-3 py-0.5 rounded-full bg-white text-black font-bold text-[9px] shadow-xs">
                                  {zipPackage?.duration ? `${zipPackage.duration} Mins` : 'Zip Package'}
                                </span>
                              </div>
                              <p className="text-[10.5px] text-slate-700 text-left mb-1.5">
                                Interactive SCORM / HTML5 package included in this training path
                              </p>
                              <div className="w-full h-px bg-slate-300/80 mb-3" />
                            </div>

                            <div className="p-3 rounded-xl bg-[#D3BA73]/25 flex items-center justify-between gap-2.5 text-left shadow-xs relative z-10">
                              <div className="flex flex-col gap-1 flex-1 min-w-0">
                                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-bold bg-white text-black w-fit shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                  <span>{zipPackage?.PackageID || 'SP-PACKAGE'}</span>
                                </div>
                                <h4 className="text-[11.5px] font-bold text-black leading-snug line-clamp-1">
                                  {zipPackage?.PackageName || 'Imported Training Package'}
                                </h4>
                                <p className="text-[9px] text-slate-700 leading-snug line-clamp-2">
                                  {zipPackage?.Description || 'Interactive SCORM / HTML5 training package.'}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => zipPackage && setPreviewPackageModal(zipPackage)}
                                className="px-3 py-1 rounded-full bg-white text-black text-[9.5px] font-bold shadow-xs hover:bg-white/90 cursor-pointer flex-shrink-0"
                              >
                                Preview
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className="relative rounded-[12px] p-3.5 sm:p-4 bg-[#F5E5E1] flex flex-col overflow-hidden shadow-xs h-full min-h-0">
                        <div className="flex flex-col flex-1 min-h-0">
                          {/* Header */}
                          <div className="flex-shrink-0">
                            <div className="flex items-center justify-between mb-0.5">
                              <h3 className="text-[15px] font-voda font-bold text-black tracking-tight">
                                Videos
                              </h3>
                              <span className="px-3 py-0.5 rounded-full bg-white text-black font-bold text-[9px] shadow-xs">
                                {videos.length} {videos.length === 1 ? 'Module' : 'Modules'}
                              </span>
                            </div>
                            <p className="text-[10.5px] text-slate-700 text-left mb-1.5">
                              Below are the videos present in this training path
                            </p>
                            <div className="w-full h-px bg-slate-300/80 mb-2" />
                          </div>

                          {/* Videos Stack (Scrollable internally) */}
                          <div className="flex flex-col gap-2.5 flex-1 min-h-0 overflow-y-auto custom-light-scrollbar pr-1 py-1 relative z-10">
                            {videos.map((vid) => (
                              <div
                                key={vid.TrainingVideoID}
                                className="p-2.5 rounded-xl bg-[#CF9387]/30 flex items-center justify-between gap-2.5 text-left shadow-xs flex-shrink-0"
                              >
                                <div className="flex flex-col flex-1 min-w-0 gap-1 py-0.5">
                                  <div>
                                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-bold bg-white text-black w-fit mb-1 shadow-2xs">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                      <span>{vid.TrainingVideoID}</span>
                                    </div>
                                    <h4 className="text-[11.5px] font-bold text-black leading-snug line-clamp-1">
                                      {vid.TrainingVideoName}
                                    </h4>
                                  </div>
                                  <p className="text-[9px] text-slate-700 leading-snug line-clamp-2">
                                    {vid.Description}
                                  </p>
                                </div>

                                {/* Clickable Video Player Thumbnail */}
                                <div
                                  onClick={() => setActiveVideoModal(vid)}
                                  className="w-[130px] sm:w-[145px] h-[72px] sm:h-[78px] rounded-lg bg-[#A59591] relative flex flex-col justify-between p-1.5 flex-shrink-0 overflow-hidden cursor-pointer group/vid shadow-xs"
                                  title="Click to play video"
                                >
                                  {/* Watermark Logo */}
                                  <div className="absolute inset-0 flex items-center justify-center opacity-30 pointer-events-none">
                                    <span className="font-voda font-extrabold text-[12px] tracking-wider text-black">
                                      VOIShield.
                                    </span>
                                  </div>

                                  {/* Centered Play Button */}
                                  <div className="w-full h-full flex items-center justify-center relative z-10">
                                    <div className="w-7 h-7 rounded-full bg-black/85 text-white flex items-center justify-center shadow-md group-hover/vid:scale-110 group-hover/vid:bg-black transition-all">
                                      <Play className="w-3 h-3 fill-white ml-0.5" />
                                    </div>
                                  </div>

                                  {/* Player Controls Strip */}
                                  <div className="flex items-center justify-between text-[7px] font-mono-tech text-black/85 font-semibold relative z-10">
                                    <span>01:28:00/04:30:28</span>
                                    <Maximize2 className="w-2.5 h-2.5 text-black/85" />
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* 3D Asset pinned in bottom right */}
                        <div className="absolute -right-[2%] -bottom-[5%] w-[122px] h-[122px] pointer-events-none select-none flex items-center justify-center z-0">
                          <img
                            src={videoBottomAsset || '/assets/VideoImageStartACampaign.png'}
                            alt="Videos Asset"
                            className="w-full h-full object-contain filter drop-shadow-md"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        </div>
                      </div>
                    );
                  })()}

                  {/* 👉 RIGHT COLUMN: QUIZ (OPTIONAL TOP) & CERTIFICATE (BOTTOM) */}
                  {(() => {
                    const { quiz, certificate, questionCount, passingScore } =
                      resolvePathDetails(detailItem);
                    return (
                      <div className="flex flex-col gap-3 h-full overflow-hidden">
                        {/* 1. QUIZ CARD (Soft Sage Green #E2EFE7) */}
                        {quiz && (
                          <div className="relative rounded-[14px] p-3.5 sm:p-4 bg-[#E2EFE7] flex flex-col justify-between overflow-hidden shadow-xs flex-1 min-h-0">
                            <div className="flex flex-col justify-between h-full">
                              <div>
                                <div className="flex items-center justify-between mb-0.5">
                                  <h3 className="text-[15px] font-voda font-bold text-black tracking-tight">
                                    Quiz
                                  </h3>
                                </div>
                                <p className="text-[10.5px] text-slate-700 text-left mb-1.5">
                                  Below is the quiz present in this training path
                                </p>
                                <div className="w-full h-px bg-slate-300/80 mb-2" />
                              </div>

                              {/* Quiz Inner Card */}
                              <div className="p-2.5 sm:p-3 rounded-xl bg-[#356B2F]/30 flex items-center justify-between gap-2.5 text-left shadow-xs relative z-10">
                                <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 mb-2 rounded-full text-[9px] font-bold bg-white text-black w-fit shadow-2xs">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                    <span>{quiz.TrainingQuizID || 'TQ-00002'}</span>
                                  </div>
                                  <h4 className="text-[11.5px] font-bold text-black leading-snug line-clamp-1">
                                    {quiz.TrainingQuizName || 'Spotting Deceptive Email Lures & Headers'}
                                  </h4>
                                </div>

                                <div className="flex flex-row items-start gap-4 flex-shrink-0">
                                  {/* Left Section: Stats Group (Vertically Middle Aligned) */}
                                  <div className="flex items-center gap-1.5 self-center mr-6">
                                    <span className="text-[29px] font-voda font-extrabold text-black leading-none">
                                      {questionCount}
                                    </span>
                                    <div className="flex flex-col text-left leading-none">
                                      <span className="text-[8.5px] font-bold text-slate-800">
                                        Total Questions
                                      </span>
                                      <span className="text-[8px] font-bold text-[#15803D]">
                                        Passing Score: {passingScore}%
                                      </span>
                                    </div>
                                  </div>

                                  {/* Right Section: Preview Button (Top Aligned) */}
                                  <button
                                    type="button"
                                    onClick={() => setPreviewQuizModal(quiz)}
                                    className="px-3 py-0.5 rounded-full bg-white text-black text-[9.5px] font-bold shadow-xs hover:bg-white/90 cursor-pointer self-start"
                                  >
                                    Preview
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* 3D Asset pinned in bottom right */}
                            <div className="absolute -right-[2%] -bottom-[5%] w-[82px] h-[92px] pointer-events-none select-none flex items-center justify-center z-0">
                              <img
                                src={quizBottomAsset || '/assets/QuizImageStartANewCampaign.png'}
                                alt="Quiz Asset"
                                className="w-full h-full object-contain filter drop-shadow-md"
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {/* 2. CERTIFICATE CARD (Soft Warm Sand/Cream #F8EED9) */}
                        <div className="relative rounded-[14px] p-3.5 sm:p-4 bg-[#F8EED9] flex flex-col justify-between overflow-hidden shadow-xs flex-1 min-h-0">
                          <div className="flex flex-col justify-between h-full">
                            <div>
                              <div className="flex items-center justify-between mb-0.5">
                                <h3 className="text-[15px] font-voda font-bold text-black tracking-tight">
                                  Certificate
                                </h3>
                              </div>
                              <p className="text-[10.5px] text-slate-700 text-left mb-1.5">
                                Below is the certificate present in this training path
                              </p>
                              <div className="w-full h-px bg-slate-300/80 mb-2" />
                            </div>

                            {/* Certificate Inner Card */}
                            <div className="p-2.5 sm:p-3 rounded-xl bg-[#D3BA73]/30 flex items-start justify-between gap-2 text-left shadow-xs relative z-10">
                              <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 -mt-1 mb-1 rounded-full text-[9px] font-bold bg-white text-black w-fit shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                  <span>{certificate?.TrainingCertificateID || 'TC-00002'}</span>
                                </div>
                                <h4 className="text-[11.5px] font-bold text-black leading-snug line-clamp-1">
                                  {certificate?.TrainingCertificateName || 'Spotting Deceptive Email Lures & Headers'}
                                </h4>
                                <p className="text-[9px] text-slate-700 leading-snug mt-0.5 line-clamp-2">
                                  {certificate?.Description ||
                                    'Advanced certificate honoring completion of targeted executive and high-risk spear-phishing remediation modules.'}
                                </p>
                              </div>

                              <button
                                type="button"
                                onClick={() => certificate && setPreviewCertModal(certificate)}
                                className="px-3 py-0.5 rounded-full bg-white text-black text-[9.5px] font-bold shadow-xs hover:bg-white/90 cursor-pointer flex-shrink-0"
                              >
                                Preview
                              </button>
                            </div>
                          </div>

                          {/* 3D Asset pinned in bottom right */}
                          <div className="absolute -right-[1%] -bottom-[15%] w-[82px] h-[102px] pointer-events-none select-none flex items-center justify-center z-0">
                            <img
                              src={certBottomAsset || '/assets/CertificateImageStartANewCampaign.png'}
                              alt="Certificate Asset"
                              className="w-full h-full object-contain filter drop-shadow-md"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 INTERACTIVE VIDEO PLAYER MODAL                                      */}
        {/* ========================================================================= */}
        {activeVideoModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[2147483647] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 overflow-hidden"
              onClick={() => setActiveVideoModal(null)}
            >
              <div
                className="w-full max-w-4xl bg-[#14151A] rounded-2xl overflow-hidden shadow-2xl border border-white/15 flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Video Header */}
                <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between bg-black/60">
                  <div className="flex items-center gap-2.5">
                    <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white text-black">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                      <span>{activeVideoModal.TrainingVideoID}</span>
                    </div>
                    <span className="text-xs font-voda font-bold text-white truncate max-w-[450px]">
                      {activeVideoModal.TrainingVideoName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveVideoModal(null)}
                    className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* HTML5 Video Player */}
                <div className="relative aspect-video bg-black flex items-center justify-center">
                  <video
                    controls
                    autoPlay
                    playsInline
                    className="w-full h-full object-contain"
                    src={
                      getVideoSource(activeVideoModal) ||
                      activeVideoModal.TrainingVideo ||
                      activeVideoModal.VideoURL ||
                      activeVideoModal.videoUrl ||
                      activeVideoModal.VideoPath ||
                      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
                    }
                  >
                    Your browser does not support the video tag.
                  </video>
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 QUIZ PREVIEW MODAL                                                  */}
        {/* ========================================================================= */}
        {previewQuizModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-[2147483646] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
              <div className="w-full max-w-2xl bg-white dark:bg-[#181A20] rounded-2xl overflow-hidden shadow-2xl border border-white/15 flex flex-col">
                <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between bg-slate-100 dark:bg-[#121418]">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-voda font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                      Quiz Preview: {previewQuizModal.TrainingQuizName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewQuizModal(null)}
                    className="p-1 rounded-lg text-slate-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 overflow-y-auto max-h-[60vh] flex flex-col gap-4 text-left">
                  {Object.entries(previewQuizModal.QuizData || {}).map(([qKey, qData], idx) => (
                    <div
                      key={qKey}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10"
                    >
                      <p className="text-[12px] font-bold text-slate-900 dark:text-white mb-2">
                        {idx + 1}. {qData.question}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        {['optionA', 'optionB', 'optionC', 'optionD'].map((optKey) => (
                          <div
                            key={optKey}
                            className={`p-2 rounded-lg border text-left ${
                              qData.Answer === optKey
                                ? 'bg-green-50 border-green-500 text-green-800 font-bold dark:bg-green-950/40 dark:text-green-300'
                                : 'bg-white dark:bg-black/30 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span className="uppercase text-[9px] font-mono-tech mr-1 opacity-70">
                              [{optKey.replace('option', '')}]
                            </span>
                            {qData[optKey]}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 CERTIFICATE PREVIEW MODAL                                           */}
        {/* ========================================================================= */}
        {previewCertModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-[2147483646] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
              <div className="w-full max-w-5xl h-[88vh] bg-white dark:bg-[#181A20] rounded-2xl overflow-hidden shadow-2xl border border-slate-200 dark:border-white/15 flex flex-col">
                <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between bg-slate-100 dark:bg-[#121418]">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-voda font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                      Certificate Preview: {previewCertModal.TrainingCertificateName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        exportCertificateAsPdf(previewCertModal, {
                          userName: draft.userName || DEMO_USER.name,
                          trainingPathName:
                            detailItem?.TrainingPathName ||
                            trainingPathsJson.find((p) => p.TrainingPathID === selectedPathId)?.TrainingPathName ||
                            'Anti-Phishing Path',
                          completionDate: '15-Jan-2026',
                        })
                      }
                      className="h-7 px-3.5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-[9px] font-bold font-voda uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
                      title="Download Certificate as PDF"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download as PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewCertModal(null)}
                      className="p-1 rounded-lg text-slate-500 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <ScaledCertificateFrame
                  html={resolveCertificateHtml(previewCertModal, {
                    userName: draft.userName || DEMO_USER.name,
                    trainingPathName:
                      detailItem?.TrainingPathName ||
                      trainingPathsJson.find((p) => p.TrainingPathID === selectedPathId)?.TrainingPathName ||
                      'Anti-Phishing Path',
                    completionDate: '15-Jan-2026',
                  })}
                  title="Certificate Preview"
                  className="bg-slate-200 dark:bg-black/60"
                />
              </div>
            </div>,
            document.body
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 ZIP PACKAGE PREVIEW MODAL                                          */}
        {/* ========================================================================= */}
        {previewPackageModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[2147483646] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
              onClick={() => setPreviewPackageModal(null)}
            >
              <div
                className="w-full max-w-4xl h-[85vh] rounded-2xl overflow-hidden shadow-2xl border border-white/15 flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <PackageViewerModal
                  pkg={previewPackageModal}
                  onClose={() => setPreviewPackageModal(null)}
                  isInline
                />
              </div>
            </div>,
            document.body
          )}

        {/* ========================================================================= */}
        {/* ── 🌟 SCREEN TOP-RIGHT CORNER TOASTER                                     */}
        {/* ========================================================================= */}
        {errorMsg && (
          <Toast
            message={errorMsg}
            type="error"
            title="Input Required"
            onClose={() => setErrorMsg('')}
          />
        )}
      </div>
    </>
  );
};

export default AddTrainingPath;