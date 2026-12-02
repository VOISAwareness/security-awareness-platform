import { useState, useEffect, useRef } from 'react';
import { useTrainingCatalog } from '../../services/trainingCatalog';
import { useNavigate } from 'react-router-dom';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import { useCampaignDraft } from '../../services/useCampaignDraft';
import { IN_WIZARD } from '../../services/campaignWizard';
import { Check } from 'lucide-react';
import { CAMPAIGN_STEPS } from './ChooseAScenario';
import scenariosJsonData from '../Scenarios/ScenariosData.json';
import TrainingPathGallery from './TrainingPathGallery';
import PageLoading from '../../GlobalComponents/PageLoading';
import SaveDraftButton from '../../GlobalComponents/SaveDraftButton';
import { useSaveCampaignAsDraft } from '../../services/useSaveCampaignAsDraft';
import Toast from '../../GlobalComponents/Toast';
import { PAGE_SCALE } from '../../shared/SharedStyles';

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
  // The training catalogue, from the backend (services/trainingCatalog.js).
  const { paths: trainingPathsJson } = useTrainingCatalog();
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

  const handleSelectPath = (path) => {
    // An explicit pick always wins, even if the draft is still in flight.
    seededRef.current = true;
    setSelectedPathId(path.TrainingPathID);
    setErrorMsg('');
    update({
      trainingPathAttachedByUser: true,
      trainingId: path.TrainingPathID,
      trainingPathName: path.TrainingPathName
    });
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
    update({
      trainingPathAttachedByUser: true,
      trainingId: activePath.TrainingPathID,
      trainingPathName: activePath.TrainingPathName
    });
    await flush().catch(() => {});
    navigate('/start-campaign/review', IN_WIZARD);
  };

  // Back does not persist anything new — the selection is saved on click — but
  // any debounced save still pending must land before we leave.
  const handleGoBack = async () => {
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
          {/* ── 3. WORKSPACE: GALLERY VIEW                                             */}
          {/* ========================================================================= */}
          <div className="flex-1 min-h-0 p-2 sm:p-3 flex flex-col overflow-hidden">
            <div className="w-full flex-1 min-h-0 flex flex-col overflow-hidden">
              <TrainingPathGallery isDark={isDark} selectedPathId={selectedPathId} onSelect={handleSelectPath} userName={draft.userName} />

              {/* Bottom Action Bar */}
              <div className="flex items-center justify-end gap-2.5 pt-2 -mt-2 border-black/5 dark:border-white/10">
                <SaveDraftButton onClick={() => saveAsDraft()} busy={savingDraft} disabled={draftLoading} />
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