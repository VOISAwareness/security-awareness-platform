import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import Toast from '../../GlobalComponents/Toast';
import DraftDialog from '../../GlobalComponents/DraftDialog';
import DraftCards from '../../GlobalComponents/DraftCards';
import ViewTabs from '../../GlobalComponents/ViewTabs';
import { Plus, Eye, X, Edit3, Trash2, Copy, Globe } from 'lucide-react';
import LandingPageCatalogues from './LandingPageCatalogues.json';
import { api, contentV3 } from '../../services/api';
import { currentActor } from '../../services/identity';
import LandingPageEditor from './LandingPageEditor';
import CanvasPageThumbnail from './CanvasPageThumbnail';
import FittedPageFrame from '../Scenarios/CreateNewScenario/EmailDetailsTab/FittedPageFrame';
import { isLaidOut } from '../../services/canvasLayout';
import { previewLandingHtml } from '../../services/landingActions';
import { PAGE_SCALE } from '../../shared/SharedStyles';
import { APP_URL } from '../../appConfig';
import { splitCanvasBg } from '../../services/landingHtml';
import { markAsked, wasAsked } from '../../services/resumePrompt';
import { DELETE_KINDS, PUBLISH_KINDS, cardActions } from '../../services/scenarioOwnership';
import {
  deleteLandingPageDraftEverywhere,
  keptLandingPageDrafts,
  landingPageEditorOpening,
  landingPageInProgressAmong,
  landingPageOpeningNeedsServer,
  loadLandingPageDraftsTab,
  loadLandingPageEditorOpening,
  removeLandingPageEditDraftsEverywhere,
  resolveLandingPageInProgress,
  setActiveLandingPageDraftId,
} from '../../services/landingPageDrafts';

// =========================================================================
// 🎛️ SCALE & THEME CONSTANTS
// =========================================================================
const VarOverallRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE =
  "@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@700;800;900&family=JetBrains+Mono:wght@500;600;700&display=swap');\n" +
  ".font-voda-exb { font-family: 'Vodafone ExB', 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-weight: 900; }\n" +
  ".font-mono-tech { font-family: 'JetBrains Mono', monospace; }\n" +
  ".rounded-3xl { border-radius: " + Math.round(24 * VarOverallRoundednessScale) + "px !important; }\n" +
  ".rounded-2xl { border-radius: " + Math.round(18 * VarOverallRoundednessScale) + "px !important; }\n" +
  ".rounded-xl  { border-radius: " + Math.round(14 * VarOverallRoundednessScale) + "px !important; }\n" +
  ".rounded-lg  { border-radius: " + Math.round(10 * VarOverallRoundednessScale) + "px !important; }\n" +
  ".rounded-md  { border-radius: " + Math.round(6 * VarOverallRoundednessScale) + "px !important; }\n";

// Nothing is pre-filled in a new page except what the canvas lays out itself,
// which the editor passes as its own default.
const DRAFT_DEFAULTS = {};

// Safe Property Extractors
const getItemId = (item) => item?.LandingPageID || item?.landingPageId || item?.id || '';
const getItemName = (item) => item?.LandingPageName || item?.landingPageName || item?.name || '';
const getItemDesc = (item) => item?.LandingPageDescription || item?.landingPageDescription || item?.description || '';
const getItemContent = (item) => item?.LandingPageContent || item?.landingPageContent || item?.content || '';
const getItemDate = (item) => item?.CreatedDate || item?.createdDate || item?.date || '';

// Clone takes the page's content, as a new page of the viewer's own. On the
// V3 API the server copies it (copyOf): a list row has no HTML to send.
const clonePayload = (row, viewer) => ({
  LandingPageName: getItemName(row),
  LandingPageDescription: getItemDesc(row),
  LandingPageContent: getItemContent(row),
  createdBy: viewer,
  ...(contentV3 ? { copyOf: getItemId(row) } : {}),
});

// V3 lists carry no HTML (decision D1): a row is opened in full before
// anything shows or edits its page. Today's rows already have it.
const needsFullRow = (row) => Boolean(contentV3 && row && !getItemContent(row));

/**
 * The Landing Page Catalogue, on the Scenarios page's rules:
 *  - All Landing Pages: VOIS Shield's templates and everyone's published
 *    pages (Clone makes a page of your own), and your own pages (Edit;
 *    Publish shares a private one; a published one is edited as unpublished
 *    changes until you publish them);
 *  - Drafts: work you started and left before saving, kept as you go in
 *    this browser and on your account (landingPageDrafts.js), so it follows
 *    you; coming back asks "Continue your landing page?" once.
 * The designer opens from the address (?new=1, ?draft=<LD-id>, ?edit=<LP-id>),
 * so a refresh reopens the same work.
 */
const LandingPageCatalogue = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const userContext = useUserType?.() || {};
  const [viewer] = useState(() => currentActor());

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

  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info', title) => {
    setToast({ message: msg, type, title, duration: 3000 });
  }, []);

  // Backed by the API (bundled JSON is only a fallback if it is unreachable).
  const [catalogues, setCatalogues] = useState([]);
  const [isLoadingCatalogues, setIsLoadingCatalogues] = useState(true);
  const [listVersion, setListVersion] = useState(0);
  useEffect(() => {
    let active = true;
    api.landingPages
      .list(viewer)
      .then((rows) => {
        if (active) setCatalogues(Array.isArray(rows) ? rows : []);
      })
      .catch((e) => {
        console.error('Failed to load landing pages', e);
        if (!active) return;
        setCatalogues(LandingPageCatalogues?.landingPages || []);
        setToast({
          message: 'Could not reach the server. Showing sample landing pages; changes may not save.',
          type: 'warning',
          title: 'Offline',
          duration: 6000,
        });
      })
      .finally(() => {
        if (active) setIsLoadingCatalogues(false);
      });
    return () => {
      active = false;
    };
  }, [viewer, listVersion]);

  // --- which screen: the gallery, or the designer named by the address ---
  const requestedDraft = searchParams.get('draft') || '';
  const requestedEdit = searchParams.get('edit') || '';
  const requestedNew = searchParams.get('new') === '1' || Boolean(location.state?.createNew || location.state?.openCreate);
  const inEditor = Boolean(requestedDraft || requestedEdit || requestedNew);
  const returnTo = location.state?.returnTo || '';
  const returnState = location.state?.returnState || null;

  const [view, setView] = useState(location.state?.view === 'drafts' ? 'drafts' : 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState('Name'); // 'Name' or 'ID'
  const [previewModalItem, setPreviewModalItem] = useState(null);
  // The preview shows the page itself: on V3, read in full when opened.
  const openPreview = async (item) => {
    setPreviewModalItem(item);
    if (!needsFullRow(item)) return;
    try {
      const full = await api.landingPages.get(getItemId(item));
      setPreviewModalItem((shown) => (shown && getItemId(shown) === getItemId(item) ? full : shown));
    } catch {
      showToast('Could not open this landing page. Try again.', 'error');
      setPreviewModalItem(null);
    }
  };
  const [confirm, setConfirm] = useState(null); // { item, kind }
  const [busyId, setBusyId] = useState('');

  // --- Drafts: kept here at once, the server's list merged in when it arrives ---
  const [drafts, setDrafts] = useState(() => keptLandingPageDrafts(viewer, DRAFT_DEFAULTS));
  const [draftsLoading, setDraftsLoading] = useState(true);
  const [inProgress, setInProgress] = useState(() => landingPageInProgressAmong(drafts, viewer, DRAFT_DEFAULTS));
  const notAskedYet = (found) => Boolean(found?.version) && !wasAsked('landingPage', found.id, found.version);
  const [resumePromptOpen, setResumePromptOpen] = useState(
    () => !inEditor && !location.state?.fromEditor && notAskedYet(inProgress)
  );
  const [draftsVersion, setDraftsVersion] = useState(0);
  useEffect(() => {
    if (inEditor) return undefined;
    let active = true;
    let decided = Boolean(location.state?.fromEditor);
    const apply = async ({ items }) => {
      const found = await resolveLandingPageInProgress(items, viewer, api, DRAFT_DEFAULTS);
      if (!active) return;
      setDrafts(items);
      setInProgress(found);
      setDraftsLoading(false);
      if (!decided) {
        decided = true;
        if (notAskedYet(found)) setResumePromptOpen(true);
      }
    };
    const { listed, sent } = loadLandingPageDraftsTab({ api, actor: viewer, defaults: DRAFT_DEFAULTS });
    listed.then(apply).then(() => sent).then(apply);
    return () => {
      active = false;
    };
    // location.state is read once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, inEditor, draftsVersion]);

  // Asked once: Continue, Start new and closing it all answer it.
  const answerResumePrompt = () => {
    if (inProgress) markAsked('landingPage', inProgress.id, inProgress.version);
    setResumePromptOpen(false);
  };

  // --- opening the designer ---
  const openEditor = (params, state = {}) => {
    const query = new URLSearchParams(params).toString();
    navigate(`/landing-page-catalogue?${query}`, { state: { ...(location.state || {}), ...state } });
  };
  const handleOpenCreate = (startFresh = false) => openEditor({ new: '1' }, { startFresh });
  const continueDraft = (id) => openEditor({ draft: id });
  const handleOpenEdit = (item) => openEditor({ edit: getItemId(item) });

  const backToGallery = (state = {}) => {
    if (returnTo && !state.parked) {
      navigate(returnTo, returnState ? { state: returnState } : undefined);
      return;
    }
    navigate('/landing-page-catalogue', { replace: true, state: { fromEditor: true, ...state } });
    setDraftsVersion((v) => v + 1);
  };

  // --- card actions (the scenario rules) ---
  const runCardAction = async (item, action, failure) => {
    const id = getItemId(item);
    setBusyId(id);
    try {
      await action();
    } catch (e) {
      console.error(e);
      const reason = e?.status && e.status < 500 && e.message ? e.message : 'Please try again.';
      showToast(`${failure} ${reason}`, 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleClone = (item) =>
    runCardAction(
      item,
      async () => {
        const made = await api.landingPages.create(clonePayload(item, viewer));
        const newId = getItemId(made);
        if (!newId) throw new Error('The copy was not given an ID.');
        setCatalogues((prev) => [made, ...prev]);
        showToast(`Cloned as ${newId}, a page of your own.`, 'success');
        openEditor({ edit: newId });
      },
      'Could not clone this landing page.'
    );

  const handlePublish = (item) =>
    runCardAction(
      item,
      async () => {
        await api.landingPages.publish(getItemId(item), viewer);
        showToast(`Published ${getItemId(item)}: everyone can use it now.`, 'success');
        setListVersion((v) => v + 1);
      },
      'Could not publish this landing page.'
    );

  const handleDelete = (item) =>
    runCardAction(
      item,
      async () => {
        const id = getItemId(item);
        await api.landingPages.remove(id, viewer);
        setConfirm(null);
        // An unfinished edit of it has nothing left to save onto.
        removeLandingPageEditDraftsEverywhere(api, id, drafts, viewer);
        setDrafts((list) => list.filter((d) => String(d.summary?.editing?.scenarioId || '') !== id));
        setCatalogues((prev) => prev.filter((row) => getItemId(row) !== id));
        setListVersion((v) => v + 1);
        showToast('Deleted ' + id, 'success');
      },
      'Could not delete this landing page.'
    );

  const deleteDraft = (id) => {
    const item = drafts.find((d) => d.id === id);
    deleteLandingPageDraftEverywhere(api, id, viewer, { listed: Boolean(item?.listed) });
    setDrafts((list) => list.filter((d) => d.id !== id));
    if (inProgress?.id === id) setInProgress(null);
  };

  // A page with an unfinished edit is listed under Drafts; Edit on it reopens that draft.
  const handleEditClick = (item) => {
    const id = getItemId(item);
    const unfinished = drafts
      .filter((d) => String(d.summary?.editing?.scenarioId || '') === id)
      .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
    if (unfinished) continueDraft(unfinished.id);
    else handleOpenEdit(item);
  };

  // Filter
  const q = (searchQuery || '').trim().toLowerCase();
  const filteredCatalogues = catalogues.filter((item) => {
    if (!q) return true;
    if (searchFilter === 'ID') return getItemId(item).toLowerCase().includes(q);
    return getItemName(item).toLowerCase().includes(q) || getItemDesc(item).toLowerCase().includes(q);
  });
  const draftItems = useMemo(
    () =>
      drafts.map((d) => ({
        ...d.summary,
        id: d.id,
        code: d.summary?.editing?.scenarioId || '',
        title: d.summary?.editing ? `Editing: ${d.summary.editing.name}` : d.summary?.name,
        inProgress: d.id === inProgress?.id,
      })),
    [drafts, inProgress]
  );
  const visibleDrafts = q
    ? draftItems.filter((d) => [d.title, d.code, d.description].some((v) => String(v || '').toLowerCase().includes(q)))
    : draftItems;

  // --- the designer ---
  const editRow = requestedEdit ? catalogues.find((row) => getItemId(row) === requestedEdit) || null : null;
  const editActions = editRow ? cardActions(editRow, viewer) : null;
  const editorKey = `${requestedDraft}|${requestedEdit}|${requestedNew}`;

  const onSaved = (saved, { editingId, mode }) => {
    if (mode === 'revision') {
      showToast(`Changes to ${editingId} saved. Publish them from its card when ready.`, 'success');
    } else if (editingId) {
      showToast(`Updated '${getItemName(saved)}'`, 'success');
    } else {
      showToast(`Created '${getItemId(saved)}', a page of your own. Publish it to share it.`, 'success');
    }
    setListVersion((v) => v + 1);
    // Back where the designer was opened from, with the new page attached:
    // the scenario wizard ("Design a new one") or the campaign's Landing
    // Page step ("Create New One").
    if (!editingId && returnTo) {
      navigate(returnTo, {
        replace: true,
        state: {
          ...(returnState || {}),
          landingPageCreatedFromScenario: Boolean(location.state?.returnToScenario),
          createdLandingPage: saved,
        },
      });
      return;
    }
    backToGallery();
  };

  const inProgressInfo = inProgress?.summary || null;
  const confirmKind = confirm ? DELETE_KINDS[confirm.kind] : null;

  return (
    <>
      <style>{String(VODAFONE_FONT_STYLE)}</style>

      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[1780px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-[calc(108vh-0px)] overflow-hidden"
      >
        {/* ── 1. TOP HEADER BAR ── */}
        <div
          className={
            'w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm select-none ' +
            (isDark ? 'bg-[#ffffff] text-white border-white/10' : 'bg-[#000000] text-white border-black/10')
          }
        >
          <h1 className="text-[13.5px] font-bold tracking-tight uppercase dark:text-black">LANDING PAGE CATALOGUE</h1>
          {inEditor ? (
            <button
              type="button"
              onClick={() => {
                showToast('Your work is kept under Drafts.', 'info');
                backToGallery();
              }}
              className={`h-6 px-3.5 rounded-lg text-[9px] font-voda font-black uppercase tracking-wider ${
                isDark ? 'bg-black/80 text-white border border-white/10' : 'bg-white/90 text-black'
              } cursor-pointer transition-all scale-100 active:scale-98`}
            >
              Back
            </button>
          ) : (
            <ViewTabs
              variant="header"
              ariaLabel="Landing pages view"
              isDark={isDark}
              value={view}
              onChange={setView}
              tabs={[
                { id: 'all', label: 'All Landing Pages' },
                { id: 'drafts', label: 'Drafts', count: drafts.length },
              ]}
            />
          )}
        </div>

        {/* ── 2. GALLERY ── */}
        {!inEditor && (
          <div className="flex flex-col gap-3 h-full overflow-hidden">
            <div className="flex items-center justify-between gap-3 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div
                  className={
                    'flex items-center rounded-xl overflow-hidden border shadow-2xs ' +
                    (isDark ? 'bg-[#ffffff] text-black border-white/10' : 'bg-[#000000] text-slate-900 border-slate-300/80')
                  }
                >
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Type here"
                    aria-label="Search landing pages"
                    className={
                      'px-3.5 py-1.5 text-[11px] font-medium bg-transparent outline-none w-56 ' +
                      (isDark ? 'text-white dark:text-black placeholder-slate-400' : 'text-white placeholder-slate-500')
                    }
                  />
                  <div className={'h-4 w-px ' + (isDark ? 'bg-white/20' : 'bg-slate-300')} />
                  <select
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    aria-label="Search by"
                    className={
                      'px-3 py-1.5 text-[10px] font-voda font-bold uppercase bg-transparent outline-none cursor-pointer pr-4 ' +
                      (isDark ? 'text-black/70' : 'text-white/90')
                    }
                  >
                    <option value="Name" className={isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'}>SEARCH BY NAME</option>
                    <option value="ID" className={isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'}>SEARCH BY ID</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenCreate(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#E60000] hover:bg-[#cc0000] text-white text-[10.5px] font-voda font-bold uppercase flex items-center gap-1.5 transition-all cursor-pointer shadow-sm hover:scale-[1.02] active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  Create New
                </button>
              </div>

              <div className={'text-[11px] ' + (isDark ? 'text-slate-400' : 'text-slate-600')}>
                {view === 'drafts' ? 'Drafts' : 'Landing pages'}:{' '}
                <strong>{view === 'drafts' ? visibleDrafts.length : isLoadingCatalogues ? '…' : filteredCatalogues.length}</strong>
              </div>
            </div>

            {view === 'drafts' ? (
              <DraftCards
                items={visibleDrafts}
                isDark={isDark}
                loading={draftsLoading}
                onContinue={(id) => continueDraft(id)}
                onDelete={deleteDraft}
                emptyText="A landing page you start and leave before saving is kept here."
              />
            ) : (
              <div className="auto-rows-[215px] flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pr-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-black/10 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-full">
                {filteredCatalogues.map((item) => {
                  const can = cardActions(item, viewer);
                  const id = getItemId(item);
                  const busy = busyId === id;
                  const iconButton =
                    'p-1.5 rounded-lg shadow-sm border hover:scale-105 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ' +
                    (isDark
                      ? 'bg-[#202127]/80 text-white border-white/15 hover:bg-[#202127]'
                      : 'bg-[#ffffff]/85 text-slate-900 border-slate-300/80 hover:bg-white');
                  return (
                    <div
                      key={id}
                      data-testid="landing-card"
                      className={
                        'relative rounded-2xl overflow-hidden border shadow-sm flex flex-col justify-between h-[215px] group transition-all select-none ' +
                        (isDark ? 'border-white/10 hover:border-white/25 bg-slate-900' : 'border-slate-200 hover:border-slate-300 bg-slate-100')
                      }
                    >
                      {/* Center-Aligned HTML Canvas */}
                      <div className="absolute inset-0 w-full h-full pointer-events-none select-none overflow-hidden z-0">
                        {needsFullRow(item) ? (
                          item.previewImageUrl ? (
                            <img
                              src={item.previewImageUrl}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-cover object-top bg-white"
                            />
                          ) : (
                            <div className={'w-full h-full ' + (isDark ? 'bg-slate-800' : 'bg-white')} />
                          )
                        ) : isLaidOut(getItemContent(item)) ? (
                          <CanvasPageThumbnail html={getItemContent(item)} title={getItemName(item)} />
                        ) : (
                        <iframe
                          title={getItemName(item)}
                          srcDoc={
                            '<!DOCTYPE html><html><head><meta charset="utf-8"/><style>' +
                            '* { box-sizing: border-box; }' +
                            'html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }' +
                            'body { display: flex; align-items: center; justify-content: center; background: transparent; }' +
                            'body > * { width: 100% !important; height: 100% !important; min-height: 100% !important; margin: 0 auto !important; display: flex !important; flex-direction: column !important; justify-content: center !important; align-items: center !important; text-align: center !important; padding: 16px 24px !important; }' +
                            // A saved canvas colour goes on the body, so the
                            // centring rule below still applies to the page's own blocks.
                            (splitCanvasBg(getItemContent(item)).bg
                              ? 'body { background: ' + splitCanvasBg(getItemContent(item)).bg + ' !important; }'
                              : '') +
                            '</style></head><body>' +
                            splitCanvasBg(getItemContent(item)).html +
                            '</body></html>'
                          }
                          className="w-[200%] h-[200%] border-none pointer-events-none select-none"
                          style={{
                            transform: 'scale(0.5)',
                            transformOrigin: 'top left'
                          }}
                          sandbox="allow-same-origin"
                        />
                        )}
                      </div>
                      <div className="relative z-10 p-2.5 flex items-center justify-between pointer-events-auto">
                        <span
                          className={
                            'px-2.5 py-1 rounded-lg text-[10.5px] font-voda font-bold tracking-wide shadow-sm border ' +
                            (isDark ? 'bg-[#202127]/80 text-white border-white/15' : 'bg-[#ffffff]/85 text-slate-900 border-slate-300/80')
                          }
                        >
                          {id}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {can.canEdit ? (
                            <button type="button" disabled={busy} onClick={() => handleEditClick(item)} className={iconButton} title="Edit in Designer" aria-label={`Edit ${id}`}>
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleClone(item)}
                              className={iconButton}
                              title="Make a page of your own with the same content. The original stays as it is."
                              aria-label={`Clone ${id}`}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {can.publishKind && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handlePublish(item)}
                              title={PUBLISH_KINDS[can.publishKind].hint}
                              aria-label={`${PUBLISH_KINDS[can.publishKind].label} ${id}`}
                              className="px-2 py-1 rounded-lg shadow-sm bg-[#8ED973] hover:bg-[#7DC862] text-white text-[9.5px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Globe className="w-3 h-3" />
                              {busy ? PUBLISH_KINDS[can.publishKind].busy : PUBLISH_KINDS[can.publishKind].label}
                            </button>
                          )}
                          {can.deleteKind && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirm({ item, kind: can.deleteKind })}
                              className={
                                'p-1.5 rounded-lg shadow-sm border hover:scale-105 active:scale-95 transition-all cursor-pointer ' +
                                (isDark
                                  ? 'bg-[#202127]/80 text-red-400 border-white/15 hover:bg-red-500/20'
                                  : 'bg-[#ffffff]/85 text-red-600 border-slate-300/80 hover:bg-red-50')
                              }
                              title={DELETE_KINDS[can.deleteKind].label}
                              aria-label={`${DELETE_KINDS[can.deleteKind].label} ${id}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div
                        className={
                          'relative z-10 m-2.5 p-2 px-3 rounded-xl border shadow-md flex items-center justify-between gap-2.5 pointer-events-auto ' +
                          (isDark ? 'bg-[#202127]/80 border-white/15 text-white' : 'bg-[#ffffff]/85 border-slate-300/80 text-slate-900')
                        }
                      >
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className={'text-[12px] font-voda font-bold truncate leading-tight ' + (isDark ? 'text-white' : 'text-slate-900')} title={getItemName(item)}>
                            {getItemName(item)}
                          </span>
                          <span className={'text-[9px] mt-0.5 truncate font-semibold ' + (isDark ? 'text-slate-300' : 'text-slate-600')} title={can.badgeHint}>
                            {can.badge}
                            {getItemDate(item) ? ` · ${getItemDate(item)}` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openPreview(item)}
                          className="px-3 py-1 rounded-lg bg-black text-white dark:bg-white dark:text-black font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all hover:scale-105 active:scale-95 cursor-pointer flex-shrink-0 flex items-center gap-1.5"
                        >
                          <Eye className="w-3 h-3" />
                          Preview
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── 3. THE DESIGNER ── */}
        {inEditor &&
          (requestedEdit && isLoadingCatalogues ? (
            <EditorLoading isDark={isDark} />
          ) : (
            <EditorGate
              key={editorKey}
              request={{
                requestedId: requestedDraft,
                startFresh: Boolean(location.state?.startFresh),
                editId: requestedEdit,
                defaults: DRAFT_DEFAULTS,
              }}
              row={editRow && editActions?.canEdit ? editRow : null}
              editMode={editRow && editActions?.canEdit ? editActions.editMode : null}
              viewer={viewer}
              isDark={isDark}
              showToast={showToast}
              onSaved={onSaved}
              onParked={(parked) => {
                showToast(`'${parked.name}' saved as a draft. Continue it any time from its card.`, 'success');
                setView('drafts');
                backToGallery({ parked: true, view: 'drafts' });
              }}
            />
          ))}

        {/* ========================================================================= */}
        {/* ── 4. FULL BROWSER SCREEN PREVIEW (PORTALED TO DOCUMENT.BODY)             */}
        {/* ========================================================================= */}
        {previewModalItem &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              id="lp-catalogue-fullscreen-preview"
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: '100vw',
                height: '100vh',
                zIndex: 2147483647,
                backgroundColor: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                margin: 0,
                padding: 0,
                overflow: 'hidden'
              }}
            >
              {/* Floating Top Right Close Button */}
              <div
                style={{
                  position: 'absolute',
                  top: '16px',
                  right: '16px',
                  zIndex: 2147483647
                }}
              >
                <button
                  type="button"
                  onClick={() => setPreviewModalItem(null)}
                  className="p-2 rounded-xl bg-black/70 hover:bg-black text-white backdrop-blur-md border border-white/20 shadow-2xl cursor-pointer hover:scale-105 active:scale-95 transition-all"
                  title="Close Preview"
                >
                  <X className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>

              {/* 100% Full Browser Viewport Preview */}
              <div style={{ width: "100vw", height: "100vh" }}>
                {/* Scaled to the screen width like the canvas: never scrolls sideways. */}
                <FittedPageFrame html={previewLandingHtml(getItemContent(previewModalItem), APP_URL)} title="Landing Page Preview" background="#ffffff" />
              </div>
            </div>,
            document.body
          )}
        {/* "Continue your landing page?" on arrival, asked once per draft */}
        <DraftDialog
          open={resumePromptOpen && Boolean(inProgressInfo)}
          isDark={isDark}
          title={inProgressInfo?.editing ? `Continue editing ${inProgressInfo.editing.name}?` : 'Continue your landing page?'}
          body="You have a landing page in progress. Pick up where you left off, or start a new one. It stays under Landing Page Catalogue → Drafts either way."
          detail={inProgressInfo ? inProgressInfo.name : null}
          primaryLabel="Continue"
          onPrimary={() => {
            answerResumePrompt();
            continueDraft(inProgress.id);
          }}
          secondaryLabel="Start new"
          onSecondary={() => {
            answerResumePrompt();
            setActiveLandingPageDraftId('', viewer);
            handleOpenCreate(true);
          }}
          onClose={answerResumePrompt}
          onDismiss={answerResumePrompt}
        />

        {/* Delete / discard, asked first */}
        <DraftDialog
          open={Boolean(confirm)}
          isDark={isDark}
          tone="danger"
          title={confirmKind ? confirmKind.confirm.replace('scenario', 'landing page') : ''}
          body={
            confirm?.kind === 'deleteShared'
              ? "Others won't be able to pick this landing page any more. Scenarios and campaigns that already use it keep working."
              : confirm?.kind === 'discard'
                ? 'Your unpublished changes go; the published page stays as it is.'
                : 'This landing page will be removed.'
          }
          detail={confirm ? `${getItemName(confirm.item)} (${getItemId(confirm.item)})` : null}
          primaryLabel={confirmKind?.yes || 'Delete'}
          onPrimary={() => handleDelete(confirm.item)}
          secondaryLabel="Cancel"
          onSecondary={() => setConfirm(null)}
          onDismiss={() => setConfirm(null)}
        />

        {toast && (
          <Toast message={toast.message} type={toast.type} title={toast.title} duration={toast.duration} onClose={() => setToast(null)} />
        )}
      </div>
    </>
  );
};

function EditorLoading({ isDark }) {
  return (
    <div className={`flex-1 flex items-center justify-center text-[11px] font-bold ${isDark ? 'text-slate-300' : 'text-slate-500'}`}>
      Opening the designer…
    </div>
  );
}

// Which draft the designer opens on, decided before it renders (read from
// the server when this browser doesn't have it), as for the scenario editor.
function EditorGate({ request, row, ...props }) {
  const actor = props.viewer;
  const { showToast } = props;
  // On V3 the page edited is read in full first: the list's row has no HTML,
  // and the designer must never start (and save) from an empty page.
  const [fullRow, setFullRow] = useState(() => (needsFullRow(row) ? undefined : row));
  useEffect(() => {
    if (fullRow !== undefined) return undefined;
    let active = true;
    api.landingPages
      .get(getItemId(row))
      .then((full) => active && setFullRow(full))
      .catch(() => {
        if (!active) return;
        showToast?.('Could not open this landing page. Try again.', 'error');
        setFullRow(null);
      });
    return () => {
      active = false;
    };
  }, [fullRow, row, showToast]);
  const [opening, setOpening] = useState(() =>
    landingPageOpeningNeedsServer(request, actor) ? null : landingPageEditorOpening(request, actor)
  );
  useEffect(() => {
    if (opening) return undefined;
    let active = true;
    loadLandingPageEditorOpening(request, actor, api).then((resolved) => {
      if (active) setOpening(resolved);
    });
    return () => {
      active = false;
    };
  }, [opening, request, actor]);
  if (!opening || fullRow === undefined) return <EditorLoading isDark={props.isDark} />;
  return <LandingPageEditor opening={opening} row={fullRow} {...props} />;
}

export default LandingPageCatalogue;
