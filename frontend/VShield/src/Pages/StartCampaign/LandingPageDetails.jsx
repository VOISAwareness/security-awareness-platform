import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import { Check, Info, X, ArrowRight } from 'lucide-react';
import { CAMPAIGN_STEPS } from './ChooseAScenario';
import { api } from '../../services/api';
import { fullLandingPage, needsFull } from '../../services/fullRecord';
import { useCardPage } from '../../services/useCardPage';
import { isV3 } from '../../services/contentV3';
import { currentActor } from '../../services/identity';
import { useCampaignDraft } from '../../services/useCampaignDraft';
import { IN_WIZARD } from '../../services/campaignWizard';
import Toast from '../../GlobalComponents/Toast';
import scenariosJsonData from '../Scenarios/ScenariosData.json';
import initialLandingCatalogues from '../LandingPageCatalogue/LandingPageCatalogues.json';
import attachAnyOtherImg from '../../assets/AttachAnyOtherStartNewCampaign.png';
import createNewOneImg from '../../assets/CreateNewOneStartNewCampaign.png';
import PageLoading from '../../GlobalComponents/PageLoading';
import SaveDraftButton from '../../GlobalComponents/SaveDraftButton';
import { useSaveCampaignAsDraft } from '../../services/useSaveCampaignAsDraft';
import { PAGE_SCALE } from '../../shared/SharedStyles';
import EmailBodyRichTextEditor from '../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor';
import CanvasPageThumbnail from '../LandingPageCatalogue/CanvasPageThumbnail';
import { isLaidOut } from '../../services/canvasLayout';
import { adoptLegacyTrainingLinks } from '../../services/landingActions';
import { MAX_LANDING_BYTES, landingBytes, sanitizeLandingHtml } from '../../services/landingHtml';

// The same rules as the Landing Page Catalogue's designer: a page is saved
// and served as the canvas's clean HTML with anything that could run script
// taken out, and a saved page enters the canvas with the earlier editor's
// training buttons read as the My Training On-Click.
const landingForSave = (html) => sanitizeLandingHtml(html || '');
const landingForCanvas = (html) => adoptLegacyTrainingLinks(sanitizeLandingHtml(html || ''));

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

const CURRENT_STEP_NUMBER = 4; // Step 4: Landing Page
const THIS_STEP = '/start-campaign/landing-page';

// Safe Property Extractors
const getItemId = (item) => item?.LandingPageID || item?.landingPageId || item?.id || '';
const getItemName = (item) => item?.LandingPageName || item?.landingPageName || item?.name || '';
const getItemContent = (item) => item?.LandingPageContent || item?.landingPageContent || item?.content || '';

// A picker card's picture: the page itself (today's API, or a V3 page read in
// full because it has no preview picture yet), else its preview picture.
function PickerPicture({ item }) {
  const box = useRef(null);
  const shown = useCardPage(item, box);
  return (
    <div ref={box} className="absolute inset-0 w-full h-full pointer-events-none overflow-hidden z-0">
      {needsFull('landingPage', shown) ? (
        // V3: the page's preview picture; a page with none yet is read and drawn as today.
        shown.previewImageUrl ? (
          <img src={shown.previewImageUrl} alt="" loading="lazy" className="w-full h-full object-cover object-top bg-white" />
        ) : null
      ) : isLaidOut(getItemContent(shown)) ? (
        <CanvasPageThumbnail html={getItemContent(shown)} title={getItemName(shown)} />
      ) : (
        <iframe
          title={getItemName(shown)}
          srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;display:flex;align-items:center;justify-content:center;text-align:center;font-family:'Segoe UI',Arial,sans-serif;}</style></head><body>${getItemContent(shown)}</body></html>`}
          className="w-[200%] h-[200%] border-none"
          style={{
            transform: 'scale(0.5)',
            transformOrigin: 'top left'
          }}
          sandbox=""
        />
      )}
    </div>
  );
}

const LandingPageDetails = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const userContext = useUserType?.() || {};

  // Theme check
  const [isDark, setIsDark] = useState(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark') || !!userContext.isDark;
    }
    return !!userContext.isDark;
  });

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

  // Server-backed draft shared by every wizard step. It loads asynchronously, so
  // `serverDraft` is null on the first renders and `draft` stands in as empty.
  const { draft: serverDraft, update, flush, loading: draftLoading } = useCampaignDraft({ step: CURRENT_STEP_NUMBER });
  const draft = serverDraft || {};

  // Strict Start Fresh Detection
  const isStartFresh =
    draft.scenarioId === 'start-fresh' ||
    draft.scenarioName === 'Start Fresh' ||
    Boolean(draft.isStartFresh);

  // Available landing pages. The catalogue lives in the API; the bundled
  // LandingPageCatalogues.json stays as the offline fallback.
  const [catalogues, setCatalogues] = useState([]);
  const [cataloguesLoaded, setCataloguesLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    // What this person may pick: the templates, their own pages and
    // everyone's published ones (the catalogue's rules).
    api.landingPages
      .list(currentActor())
      .then((rows) => {
        if (!active) return;
        setCatalogues(
          Array.isArray(rows) && rows.length > 0
            ? rows
            : (initialLandingCatalogues?.landingPages || [])
        );
      })
      .catch(() => {
        if (active) setCatalogues(initialLandingCatalogues?.landingPages || []);
      })
      .finally(() => {
        if (active) setCataloguesLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // The landing page the chosen scenario names (LP-001 on Start Fresh).
  const matchedScenario = !isStartFresh
    ? (scenariosJsonData?.scenarios || []).find((s) => s.scenarioId === draft.scenarioId) || scenariosJsonData?.scenarios?.[0]
    : null;

  const targetLandingPageId = draft.landingPageId || matchedScenario?.landingPageId || 'LP-001';

  // The draft and the catalogue both arrive after mount. Each value is DERIVED
  // from them until the user changes it, so an edit is never clobbered.
  const [selectedLandingPageEdit, setSelectedLandingPage] = useState(undefined);
  const selectedLandingPage =
    selectedLandingPageEdit !== undefined
      ? selectedLandingPageEdit
      : (serverDraft
        ? (catalogues.find((c) => getItemId(c) === targetLandingPageId) || catalogues[0] || null)
        : null);

  const [landingPageIdEdit, setLandingPageId] = useState(undefined);
  const landingPageId =
    landingPageIdEdit !== undefined
      ? landingPageIdEdit
      : (draft.landingPageId || (selectedLandingPage ? getItemId(selectedLandingPage) : ''));

  const [landingPageNameEdit, setLandingPageName] = useState(undefined);
  const landingPageName =
    landingPageNameEdit !== undefined
      ? landingPageNameEdit
      : (draft.landingPageName || (selectedLandingPage ? getItemName(selectedLandingPage) : ''));

  // The canvas. Content the user already saved in the draft wins over the
  // catalogue's copy, so a hand-edited page is never lost on coming back.
  const [canvasValueEdit, setCanvasValue] = useState(undefined);
  const canvasValue =
    canvasValueEdit !== undefined
      ? canvasValueEdit
      : landingForCanvas(draft.landingPageContent || getItemContent(selectedLandingPage));
  // Mount once the draft is in, and the catalogue too unless the draft
  // already carries the page: the canvas opens on the right page.
  // On V3 a catalogue row has no HTML: the page is read in full first (below).
  const canvasReady =
    Boolean(serverDraft) &&
    (Boolean(draft.landingPageContent) ||
      (cataloguesLoaded && !needsFull('landingPage', selectedLandingPage)));


  // The canvas's latest HTML (null until it reports one), and the page as
  // it was opened. The canvas reports a laid-out copy of a page that was not
  // laid out yet once: that copy becomes the baseline, so opening a page is
  // never an edit.
  const activeHtmlRef = useRef(null);
  const baselineRef = useRef(null);
  const awaitingLayoutRef = useRef(false);
  // Edited since it was attached: NEXT then writes it back to the stored
  // landing page. Kept on the draft (null: as the draft says), so it
  // survives leaving the step.
  const editedRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [isAttachModalOpen, setIsAttachModalOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const showError = (message, title = 'Input Required') => setToast({ message, type: 'error', title });
  // V3: the page attached when it could not be read (its HTML is unknown).
  const [unreadPageId, setUnreadPageId] = useState('');

  // V3: the page this step opens on (the scenario's, LP-001 on Start Fresh),
  // read in full, so the canvas and the campaign get its HTML.
  const openingPageId =
    serverDraft && cataloguesLoaded && !draft.landingPageContent && needsFull('landingPage', selectedLandingPage)
      ? getItemId(selectedLandingPage)
      : '';
  useEffect(() => {
    if (!openingPageId) return undefined;
    let active = true;
    fullLandingPage(selectedLandingPage)
      .then((page) => {
        if (active) setSelectedLandingPage(page);
      })
      .catch(() => {
        if (!active) return;
        setToast({ message: `Could not open ${openingPageId}. Attach a landing page to go on.`, type: 'error', title: 'Not opened' });
        setUnreadPageId(openingPageId);
        setSelectedLandingPage({ ...selectedLandingPage, LandingPageContent: '' });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openingPageId]);

  // From the moment it mounts the canvas owns the page: later draft saves
  // never hand it a new value (which would reset it and its undo history).
  if (canvasReady && canvasValueEdit === undefined) setCanvasValue(canvasValue);

  const currentHtml = () => activeHtmlRef.current ?? canvasValue;
  const isEdited = () => editedRef.current ?? Boolean(draft.landingPageEdited);

  const handleCanvasChange = (html) => {
    if (baselineRef.current === null) {
      baselineRef.current = canvasValue;
      awaitingLayoutRef.current = !isLaidOut(canvasValue);
    }
    activeHtmlRef.current = html;
    if (awaitingLayoutRef.current) {
      awaitingLayoutRef.current = false;
      baselineRef.current = html;
      return;
    }
    if (landingForSave(html) === landingForSave(baselineRef.current)) return;
    editedRef.current = true;
    setToast(null);
    update({ landingPageContent: html, landingPageEdited: true });
  };

  // Lock body scroll while the catalogue picker is open
  useEffect(() => {
    if (!isAttachModalOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAttachModalOpen]);

  // Put a catalogue page on the canvas, as a fresh start (not an edit). On V3
  // the page is read in full first: the campaign keeps its own copy of it,
  // which the tracking page serves.
  const attachPage = async (picked) => {
    let item;
    try {
      item = await fullLandingPage(picked);
    } catch {
      showError(`Could not open ${getItemId(picked)}. Try again.`, 'Not opened');
      return;
    }
    setUnreadPageId('');
    const content = landingForCanvas(getItemContent(item));
    const id = getItemId(item);
    const name = getItemName(item);
    setSelectedLandingPage(item);
    setLandingPageId(id);
    setLandingPageName(name);
    setCanvasValue(content);
    activeHtmlRef.current = content;
    baselineRef.current = content;
    awaitingLayoutRef.current = !isLaidOut(content);
    editedRef.current = false;
    update({
      landingPageAttachedByUser: true,
      landingPageId: id,
      landingPageName: name,
      landingPageContent: content,
      landingPageEdited: false
    });
  };

  const handleSelectCatalogueItem = (item) => {
    setIsAttachModalOpen(false);
    setToast(null);
    attachPage(item);
  };

  // Back from "Create New One": the page just designed in the catalogue is
  // attached. The navigation state is consumed so it is attached only once.
  const createdLandingPage = location.state?.createdLandingPage;
  useEffect(() => {
    if (!createdLandingPage || !serverDraft) return;
    // Taken from the router's navigation state, once: not derivable state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCatalogues((prev) =>
      prev.some((c) => getItemId(c) === getItemId(createdLandingPage)) ? prev : [createdLandingPage, ...prev]
    );
    attachPage(createdLandingPage);
    navigate(THIS_STEP, { replace: true, ...IN_WIZARD });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createdLandingPage, serverDraft]);

  // What Back, Save as draft and NEXT save from this step.
  const landingPatch = () => ({
    landingPageId,
    landingPageName,
    landingPageContent: currentHtml(),
    landingPageEdited: isEdited()
  });

  // "Create New One": design a page in the Landing Page Catalogue; its Back
  // and its save both return here.
  const handleCreateNewLandingPage = async () => {
    update(landingPatch());
    await flush();
    navigate('/landing-page-catalogue', {
      state: { createNew: true, openCreate: true, returnTo: THIS_STEP, returnState: IN_WIZARD.state }
    });
  };

  const handleProceed = async () => {
    if (saving) return;
    const finalHtml = landingForSave(currentHtml());
    if (!landingPageId.trim() && !finalHtml.trim()) {
      showError('Please attach or design a Landing Page');
      return;
    }
    // On V3 the campaign must carry the page itself: tracking still looks a
    // page up by ID in today's table only, where a V3 page is not.
    if (isV3() && (!finalHtml.trim() || (unreadPageId && unreadPageId === landingPageId && !isEdited()))) {
      showError('This landing page could not be read. Attach it again, or design one.');
      return;
    }
    const bytes = landingBytes(finalHtml);
    if (bytes > MAX_LANDING_BYTES) {
      showError(
        'This landing page is ' + Math.ceil(bytes / 1024) + ' KB; the limit is ' +
        Math.round(MAX_LANDING_BYTES / 1024) + ' KB. Use smaller images.',
        'Too Large'
      );
      return;
    }

    setSaving(true);
    try {
      // Edits made here stay with this campaign (landingPageContent, which
      // the tracking page serves first): the catalogue page is never changed
      // from a campaign, as scenarios are never changed from one.
      if (isEdited()) editedRef.current = false;
      update({ ...landingPatch(), landingPageContent: finalHtml });
      // Make sure the debounced save has landed before the next step reads the draft.
      await flush();
      navigate('/start-campaign/training', IN_WIZARD);
    } finally {
      setSaving(false);
    }
  };

  const handleGoBack = async () => {
    update(landingPatch());
    await flush();
    navigate('/start-campaign/email', IN_WIZARD);
  };

  // Save what is on this step and leave the campaign under Drafts.
  const { saveAsDraft, saving: savingDraft } = useSaveCampaignAsDraft({
    draft: serverDraft,
    update,
    flush,
    onError: (message) => showError(message, 'Not Saved')
  });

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
          className={`w-full h-[38px] py-2.5 px-6 -mt-2 rounded-2xl border
    flex items-center justify-between gap-4 flex-shrink-0
    transition-colors duration-300 shadow-sm ${isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
            }`}
        >
          {/* LEFT: PAGE TITLE */}
          <div className="flex items-center gap-3 flex-shrink-0">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase whitespace-nowrap">
              Start New Campaign
            </h1>
          </div>

          {/* RIGHT: INFORMATION MESSAGE + BACK BUTTON */}
          <div className="ml-auto flex items-center justify-end gap-3 min-w-0">

            {/* INFORMATION MESSAGE */}
            <p
              role="note"
              className="flex items-center justify-end gap-1.5 min-w-0
        text-[10px] font-medium opacity-80 text-right"
            >
              <Info
                className="h-3.5 w-3.5 flex-shrink-0"
                aria-hidden="true"
              />

              <span className="truncate">
                Changes you make to this landing page here also update
                the saved landing page
                {landingPageId ? ` ${landingPageId}` : ""}
                {" "}in the catalogue.
              </span>
            </p>

            {/* BACK BUTTON */}
            <button
              type="button"
              onClick={() => navigate("/start-campaign")}
              className={`h-6 px-3.5 rounded-lg text-[9px]
        font-voda font-black uppercase tracking-wider
        flex-shrink-0 whitespace-nowrap
        cursor-pointer transition-all scale-100 active:scale-98 ${isDark
                  ? "bg-black/80 text-white border border-white/10"
                  : "bg-white/90 text-black"
                }`}
            >
              Back
            </button>

          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN CONTAINER WITH DOCKED PROGRESS-FILL STEPPER STRIP              */}
        {/* ========================================================================= */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${isDark ? 'bg-[#0F1015] border-white/10' : 'bg-white border-slate-200'
            }`}
        >
          {/* The campaign is on its way from the server. */}
          <PageLoading show={draftLoading} isDark={isDark} />

          {/* ── DOCKED CONTINUOUS STEPPER STRIP ── */}
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none pointer-events-none cursor-default ${isDark ? 'border-white/10 bg-[#12141A]' : 'border-slate-200/90 bg-white'
              }`}
          >
            {stepsList.map((step) => {
              const isCompleted = step.step < CURRENT_STEP_NUMBER;
              const isCurrent = step.step === CURRENT_STEP_NUMBER;
              const isFilled = step.step <= CURRENT_STEP_NUMBER;

              return (
                <div
                  key={step.id}
                  className={`flex-1 flex items-center justify-center gap-2.5 px-4 h-full transition-colors duration-200 select-none ${isFilled ? 'bg-black dark:bg-white text-white dark:text-black' : 'bg-transparent'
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
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 ${isDark ? 'bg-white text-black' : 'bg-black text-white'
                        }`}
                    >
                      {step.step}
                    </div>
                  )}

                  {/* Step Label */}
                  <div
                    className={`flex flex-col text-left leading-tight text-[11.5px] font-bold ${isCompleted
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

          {/* ── 3. MAIN WORKSPACE WITH 2 HORIZONTAL TIERS (NO SCROLL VIEWPORT) ── */}
          <div className="flex-1 min-h-0 overflow-hidden p-3.5 sm:p-4 flex flex-col justify-between gap-3">

            {/* ═══════════════════════════════════════════════════════════════ */}
            {/* 🌟 TOP ROW: CAPSULE + METRICS + ATTACH ANY OTHER + CREATE NEW  */}
            {/* ═══════════════════════════════════════════════════════════════ */}
            <div className="w-full flex flex-col md:flex-row items-stretch gap-3 flex-shrink-0">

              {/* 1. Left Isolated Purple Capsule */}
              <div
                className={`w-full md:w-[155px] p-3 rounded-2xl flex flex-col justify-between shadow-xs flex-shrink-0 ${isDark ? 'bg-[#E9D5FF] text-slate-900' : 'bg-[#E9D5FF] text-slate-900'
                  }`}
              >
                <div>
                  <h3 className="text-[15px] mb-1 font-voda font-bold tracking-tight leading-tight">
                    Landing<br />Page
                  </h3>
                </div>
                <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                  {isStartFresh
                    ? 'A Default landing Page has been already selected, however you can change it'
                    : 'A Landing Page has been already selected via the selected Scenario, however you can change it'}
                </p>
              </div>

              {/* 2. Middle Read-Only Details Box (LP ID & LP Name) */}
              <div
                className="flex-1 rounded-2xl p-3 px-4 flex flex-col justify-center gap-3 mb-1"
              >
                <div className="flex items-center gap-3">
                  <label className="text-[13px] font-voda font-bold text-slate-800 dark:text-slate-200 w-24 flex-shrink-0 leading-tight">
                    Landing<br />Page ID
                  </label>
                  <div className={`flex-1 h-7 px-3.5 rounded-lg flex items-center text-[11px] font-mono-tech font-bold ${isDark ? 'bg-[#15161A] text-slate-300' : 'bg-[#f1f5f7] text-slate-700'
                    }`}>
                    {landingPageId}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <label className="text-[13px] font-voda font-bold text-slate-800 dark:text-slate-200 w-24 flex-shrink-0 leading-tight">
                    Landing<br />Page Name
                  </label>
                  <div className={`flex-1 h-10 px-3.5 rounded-lg flex items-center text-[11px] font-medium self-start text-left truncate ${isDark ? 'bg-[#15161A] text-slate-200' : 'bg-[#f1f5f7] text-slate-900'
                    }`}>
                    {landingPageName}
                  </div>
                </div>
              </div>

              {/* 3. "Attach any other" Action Card (Clipped 10% bottom & right) */}
              <div
                onClick={() => setIsAttachModalOpen(true)}
                className={`w-full md:w-[155px] p-3 rounded-2xl flex flex-col justify-between shadow-xs cursor-pointer hover:scale-[1.02] active:scale-95 transition-all relative overflow-hidden select-none ${isDark ? 'bg-[#164E63] text-cyan-100' : 'bg-[#CFFAFE] text-slate-900'
                  }`}
                title="Choose from Existing Landing Page Catalogue"
              >
                <div className="z-10">
                  <h4 className="text-[15px] mb-1 font-voda font-bold tracking-tight leading-tight">
                    Attach any<br />other
                  </h4>
                  <p className="text-[9px] font-medium leading-tight opacity-75 mt-1 max-w-[90px]">
                    Select any other Landing Page from existing Catalogue
                  </p>
                </div>

                {/* 3D Asset clipped 10% bottom & 10% right */}
                <div className="absolute -right-[5%] -bottom-[5%] w-[62px] h-[62px] pointer-events-none select-none flex items-center justify-center overflow-hidden z-0">
                  <img
                    src={attachAnyOtherImg || '/assets/AttachAnyOtherStartNewCampaign.png'}
                    alt="Attach any other"
                    className="w-full h-full object-contain filter drop-shadow-md"
                    onError={(e) => {
                      e.currentTarget.src = '/assets/AttachAnyOtherStartNewCampaign.png';
                    }}
                  />
                </div>
              </div>

              {/* 4. "Create New One" Action Card (Clipped 10% bottom & right) */}
              <div
                onClick={handleCreateNewLandingPage}
                className={`w-full md:w-[155px] p-3 rounded-2xl flex flex-col justify-between shadow-xs cursor-pointer hover:scale-[1.02] active:scale-95 transition-all relative overflow-hidden select-none ${isDark ? 'bg-[#7C2D12] text-amber-100' : 'bg-[#FED7AA] text-slate-900'
                  }`}
                title="Design a Fresh Landing Page in Catalogue"
              >
                <div className="z-10">
                  <h4 className="text-[15px] mb-1 font-voda font-bold tracking-tight leading-tight">
                    Create New<br />One
                  </h4>
                  <p className="text-[9px] font-medium leading-tight opacity-75 mt-1 max-w-[90px]">
                    Design a fresh new Landing Page on a Canvas and Save it
                  </p>
                </div>

                {/* 3D Asset clipped 10% bottom & 10% right */}
                <div className="absolute -right-[5%] -bottom-[5%] w-[62px] h-[62px] pointer-events-none select-none flex items-center justify-center overflow-hidden z-0">
                  <img
                    src={createNewOneImg || '/assets/CreateNewOneStartNewCampaign.png'}
                    alt="Create New One"
                    className="w-full h-full object-contain filter drop-shadow-md"
                    onError={(e) => {
                      e.currentTarget.src = '/assets/CreateNewOneStartNewCampaign.png';
                    }}
                  />
                </div>
              </div>

            </div>

            {/* ═══════════════════════════════════════════════════════════════ */}
            {/* 🌟 THE CANVAS: the Landing Page Catalogue's editor, filling    */}
            {/* the room the page leaves it                                    */}
            {/* ═══════════════════════════════════════════════════════════════ */}
            <div className="w-full flex-1 min-h-0 flex flex-col">
              {canvasReady && (
                <EmailBodyRichTextEditor
                  value={canvasValue}
                  onChange={handleCanvasChange}
                  mode="landing"
                  fillHeight
                  placeholder="Design the landing page, or start from Templates..."
                />
              )}
            </div>

            {/* ═══════════════════════════════════════════════════════════════ */}
            {/* 🌟 BOTTOM BAR: BACK & NEXT ACTION BUTTONS                      */}
            {/* ═══════════════════════════════════════════════════════════════ */}
            <div className="flex items-center justify-end gap-2.5 pt-2 -mt-2 -mb-1 border-black/5 dark:border-white/10">
              <SaveDraftButton onClick={() => saveAsDraft(landingPatch())} busy={savingDraft} disabled={draftLoading} />
              <button
                type="button"
                onClick={handleGoBack}
                className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={handleProceed}
                disabled={saving}
                className="w-[90px] h-[24px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] disabled:opacity-60 text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center"
              >
                NEXT
              </button>
            </div>

          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 🌟 SCREEN TOP-RIGHT CORNER TOASTER                                     */}
        {/* ========================================================================= */}
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            title={toast.title}
            onClose={() => setToast(null)}
          />
        )}

        {/* ========================================================================= */}
        {/* ── 🌟 "ATTACH ANY OTHER" CATALOGUE SELECTOR MODAL (PORTALED)              */}
        {/* ========================================================================= */}
        {isAttachModalOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-[2147483646] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
              <div className="w-full max-w-5xl max-h-[85vh] bg-white dark:bg-[#181A20] rounded-2xl overflow-hidden flex flex-col shadow-2xl border border-white/15">
                {/* Modal Header */}
                <div className="px-5 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between bg-slate-100 dark:bg-[#121418]">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-voda font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                      Attach Landing Page From Catalogue
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAttachModalOpen(false)}
                    className="p-1 rounded-lg text-slate-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Templates Grid */}
                <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 bg-slate-50 dark:bg-[#0c0d10]">
                  {catalogues.map((item) => {
                    const isSelected = getItemId(item) === landingPageId;
                    return (
                      <div
                        key={getItemId(item)}
                        className={`relative rounded-xl overflow-hidden border shadow-sm flex flex-col justify-between h-[210px] transition-all bg-white dark:bg-[#1A1C23] ${isSelected ? 'ring-2 ring-[#E60000] border-transparent' : 'border-slate-200 dark:border-white/10'
                          }`}
                      >
                        {/* Scaled Preview Frame: a canvas page as the catalogue's cards draw it */}
                        <PickerPicture item={item} />

                        {/* Top ID badge */}
                        <div className="relative z-10 p-2.5 flex items-center justify-between">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono-tech font-bold bg-black text-white dark:bg-white dark:text-black shadow-xs">
                            {getItemId(item)}
                          </span>
                        </div>

                        {/* Bottom Card Footer */}
                        <div className="relative z-10 m-2 p-2 px-3 rounded-lg bg-white/90 dark:bg-black/80 backdrop-blur-xs border border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="text-[11px] font-voda font-bold truncate text-slate-900 dark:text-white">
                              {getItemName(item)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSelectCatalogueItem(item)}
                            className="px-2.5 py-1 rounded-md bg-[#E60000] hover:bg-red-700 text-white font-voda font-bold text-[9.5px] uppercase tracking-wide cursor-pointer flex items-center gap-1 shadow-xs"
                          >
                            <span>Select</span>
                            <ArrowRight className="w-3 h-3 stroke-[2.5]" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>,
            document.body
          )}
      </div>
    </>
  );
};

export default LandingPageDetails;
