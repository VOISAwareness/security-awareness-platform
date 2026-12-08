import { useEffect, useMemo, useRef, useState } from 'react';
import { Save } from 'lucide-react';

import DraftDialog from '../../GlobalComponents/DraftDialog';
import EmailBodyRichTextEditor from '../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor';
import LandingPageDesigner from './LandingPageDesigner';
import { api } from '../../services/api';
import { isLaidOut } from '../../services/canvasLayout';
import { adoptLegacyTrainingLinks } from '../../services/landingActions';
import { MAX_LANDING_BYTES, landingBytes, sanitizeLandingHtml } from '../../services/landingHtml';
import { formFingerprint } from '../../services/landingPageDraft';
import { useLandingPageDraft } from '../../services/landingPageDrafts';

// The page as it is saved and served: the canvas's own clean HTML, with
// anything that could run script taken out.
const landingForSave = (html) => sanitizeLandingHtml(html || '');
// A saved page on its way into the canvas: script stripped, and the earlier
// editor's training buttons read as the My Training On-Click.
const landingForCanvas = (html) => adoptLegacyTrainingLinks(sanitizeLandingHtml(html || ''));

const VIEW_EDITOR = 'VIEW_EDITOR';

const rowId = (row) => row?.LandingPageID || '';

/**
 * The landing page designer, with the scenario editor's save and resume
 * (useLandingPageDraft): every change is kept as a draft of the author's own,
 * in this browser and on their account, until Save. Leaving loses nothing:
 * the work waits under Landing Page Catalogue → Drafts, and coming back asks
 * "Continue your landing page?" once.
 *
 * What Save does follows who owns the page (scenarioOwnership.cardActions):
 *   new          a new page of the author's own, private until they publish it
 *   'update'     their own unpublished page (or pending changes): saved onto it
 *   'revision'   their own published page: saved as unpublished changes, which
 *                they publish from the card; everyone else keeps the live page
 *
 * @param opening  loadLandingPageEditorOpening()'s result
 * @param row      the page being edited (Edit on a card), or null
 * @param editMode 'update' | 'revision' for an edit, else null
 */
export default function LandingPageEditor({
  opening,
  row = null,
  editMode = null,
  viewer,
  isDark,
  showToast,
  onSaved,
  onParked,
}) {
  // Where the editor starts: the draft it resumes, else the page edited, else blank.
  const [start] = useState(() => {
    if (opening.resume) {
      const restored = opening.resume.formData || {};
      return {
        pageName: restored.pageName || '',
        pageDescription: restored.pageDescription || '',
        html: landingForCanvas(restored.html || ''),
        edit: opening.resume.edit || null,
      };
    }
    if (row) {
      return {
        pageName: row.LandingPageName || '',
        pageDescription: row.LandingPageDescription || '',
        html: landingForCanvas(row.LandingPageContent || ''),
        edit: { scenarioId: rowId(row), mode: editMode, name: row.LandingPageName || '', ownership: row.ownership },
      };
    }
    return { pageName: '', pageDescription: '', html: '', edit: null };
  });

  const [pageName, setPageName] = useState(start.pageName);
  const [pageDescription, setPageDescription] = useState(start.pageDescription);
  const [editorHtml, setEditorHtml] = useState(start.html);
  const activeHtmlRef = useRef(start.html);
  // The canvas lays out a page that is not laid out yet and reports that copy
  // once: it becomes the baseline, so opening a page is never a change.
  const awaitingLayoutRef = useRef(!start.html || !isLaidOut(start.html));
  const [baselineHtml, setBaselineHtml] = useState(start.html);
  const savingRef = useRef(false);

  const [editRecord, setEditRecord] = useState(start.edit);
  const editMeta = useMemo(() => {
    if (!editRecord) return null;
    // An edit becomes a draft only once something in it changed.
    const baseline =
      editRecord.baseline ||
      formFingerprint({ pageName: start.pageName, pageDescription: start.pageDescription, html: baselineHtml });
    return { ...editRecord, baseline };
  }, [editRecord, start, baselineHtml]);

  const formData = useMemo(
    () => ({ pageName, pageDescription, html: editorHtml }),
    [pageName, pageDescription, editorHtml]
  );
  // A blank page laid out by the canvas is not work yet.
  const defaults = useMemo(() => (editRecord ? {} : { html: baselineHtml }), [editRecord, baselineHtml]);

  const draft = useLandingPageDraft({ formData, activeTab: 0, defaults, opening, edit: editMeta });

  const [showSaveChoiceModal, setShowSaveChoiceModal] = useState(false);
  const [isFullScreenLivePreview, setIsFullScreenLivePreview] = useState(false);
  const [stagedHtmlForPreview, setStagedHtmlForPreview] = useState('');

  useEffect(() => {
    if (draft.conflictNotice) showToast(draft.conflictNotice, 'warning', 'Kept as a separate draft');
  }, [draft.conflictNotice, showToast]);

  const editingId = editRecord?.scenarioId || '';
  const mode = editRecord?.mode || null;

  // "Continue your landing page?": pick it up, or carry on with a new one.
  const handleContinue = () => {
    const restored = draft.resume();
    if (!restored) return;
    const form = restored.formData || {};
    const html = landingForCanvas(form.html || '');
    setPageName(form.pageName || '');
    setPageDescription(form.pageDescription || '');
    activeHtmlRef.current = html;
    awaitingLayoutRef.current = !isLaidOut(html);
    setBaselineHtml(html);
    setEditorHtml(html);
    setEditRecord(restored.edit || null);
  };

  const handleInitiateSave = () => {
    const name = pageName.trim();
    if (!name) {
      showToast('Please give the landing page a name.', 'warning', 'Input Required');
      return;
    }
    const htmlContent = activeHtmlRef.current || editorHtml || '';
    if (!htmlContent.trim()) {
      showToast('Landing Page canvas cannot be empty!', 'warning', 'Input Required');
      return;
    }
    // What is saved and previewed is the page as a phished person gets it.
    const exportedHtml = landingForSave(htmlContent);
    const bytes = landingBytes(exportedHtml);
    if (bytes > MAX_LANDING_BYTES) {
      showToast(
        'This landing page is ' + Math.ceil(bytes / 1024) + ' KB; the limit is ' +
          Math.round(MAX_LANDING_BYTES / 1024) + ' KB. Use smaller images.',
        'warning',
        'Too Large'
      );
      return;
    }
    setStagedHtmlForPreview(exportedHtml);
    setShowSaveChoiceModal(true);
  };

  // Save: stays in the editor until the server confirms, so a failed save
  // never loses the page (the draft keeps it too).
  const handleCommitSubmit = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setShowSaveChoiceModal(false);
    setIsFullScreenLivePreview(false);
    const content = {
      LandingPageName: pageName.trim(),
      LandingPageDescription: pageDescription.trim(),
      LandingPageContent: stagedHtmlForPreview || landingForSave(activeHtmlRef.current),
    };
    try {
      let saved;
      if (editingId && mode === 'update') {
        saved = await api.landingPages.update(editingId, content, viewer);
      } else if (editingId && mode === 'revision') {
        try {
          saved = await api.landingPages.create({ ...content, createdBy: viewer, revisionOf: editingId });
        } catch (e) {
          // Changes already waiting: saved onto them instead.
          const existing = e?.payload?.error?.existingId;
          if (e?.status !== 409 || !existing) throw e;
          saved = await api.landingPages.update(existing, content, viewer);
        }
      } else {
        saved = await api.landingPages.create({ ...content, createdBy: viewer });
      }
      draft.clear();
      onSaved(saved, { editingId, mode });
    } catch (e) {
      console.error(e);
      const reason = e?.status && e.status < 500 && e.message ? e.message : 'Please try again.';
      showToast('Could not save the landing page. ' + reason, 'error');
    } finally {
      savingRef.current = false;
    }
  };

  const handleSaveAsDraft = () => {
    const parked = draft.saveAndPark();
    if (!parked) {
      showToast('There is nothing to keep yet.', 'info');
      return;
    }
    onParked(parked);
  };

  const renderEditorContent = () => (
    <div className="w-full flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      <div
        className={
          'w-full p-3 rounded-2xl border flex flex-col md:flex-row items-stretch gap-4 flex-shrink-0 shadow-2xs ' +
          (isDark ? 'bg-[#1F2128] border-white/5' : 'bg-[#ffffff] border-slate-200')
        }
      >
        <div className="w-full md:w-[155px] p-3 rounded-xl bg-black text-white flex flex-col justify-between flex-shrink-0 shadow-xs">
          <h3 className="text-[14px] font-bold leading-tight tracking-normal">
            Required<br />Details
          </h3>
          <p className="text-[8px] text-slate-300 font-medium leading-tight mt-2">
            Your work is kept as a draft as you go. Save makes it a landing page of your own.
          </p>
        </div>

        <div className="w-full md:w-[380px] flex flex-col justify-center gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-2">
            <label className="text-[11.5px] font-voda font-bold text-slate-800 dark:text-slate-100 w-24 flex-shrink-0 leading-tight">
              Landing<br />Page ID
            </label>
            <div
              className={
                'flex-1 h-8 px-3.5 rounded-lg flex items-center text-[10.5px] font-mono-tech font-bold select-none ' +
                (isDark ? 'bg-[#15161A] text-slate-300' : 'bg-[#E9EEF4] text-slate-600')
              }
              title={editingId ? '' : 'Given when you save'}
            >
              {mode === 'revision' ? `${editingId} · changes` : editingId || 'New (given on save)'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="landing-page-name"
              className="text-[11.5px] font-voda font-bold text-slate-800 dark:text-slate-100 w-24 flex-shrink-0 leading-tight"
            >
              Landing<br />Page Name
            </label>
            <div
              className={'flex-1 h-8 px-3.5 rounded-lg flex items-center ' + (isDark ? 'bg-[#15161A] text-white' : 'bg-[#E9EEF4] text-slate-900')}
            >
              <input
                id="landing-page-name"
                type="text"
                value={pageName}
                onChange={(e) => setPageName(e.target.value)}
                placeholder="Type here"
                className="w-full bg-transparent text-[11px] font-medium outline-none placeholder-slate-400"
              />
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-center gap-1 min-w-0">
          <label htmlFor="landing-page-description" className="text-[11.5px] font-voda font-bold text-slate-800 dark:text-slate-100">
            Description
          </label>
          <div className={'w-full h-[52px] p-2.5 px-3.5 rounded-lg flex items-start ' + (isDark ? 'bg-[#15161A] text-white' : 'bg-[#E9EEF4] text-slate-900')}>
            <textarea
              id="landing-page-description"
              rows={2}
              value={pageDescription}
              onChange={(e) => setPageDescription(e.target.value)}
              placeholder="Type here"
              className="w-full h-full bg-transparent text-[11px] font-medium outline-none resize-none placeholder-slate-400 leading-snug"
            />
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <EmailBodyRichTextEditor
          value={editorHtml}
          onChange={(html) => {
            if (awaitingLayoutRef.current) {
              awaitingLayoutRef.current = false;
              setBaselineHtml(html);
            }
            setEditorHtml(html);
            activeHtmlRef.current = html;
          }}
          mode="landing"
          fillHeight
          placeholder="Design the landing page, or start from Templates..."
        />
      </div>

      <div className="flex items-center justify-center gap-3 pt-0.5 flex-shrink-0">
        {draft.saveFailed && (
          <span role="alert" className="text-[10.5px] font-bold text-[#b00000] dark:text-[#ff8080]">
            {draft.saveFailedMessage || 'Not kept: this browser refused to store the draft.'}
          </span>
        )}
        <button
          type="button"
          onClick={handleSaveAsDraft}
          disabled={!draft.canSave}
          className="px-5 py-1.5 rounded-md border border-slate-300 dark:border-white/15 text-slate-700 dark:text-slate-200 font-voda font-bold text-xs uppercase tracking-wider transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
        >
          <Save className="w-3.5 h-3.5" />
          Save as draft
        </button>
        <button
          type="button"
          onClick={handleInitiateSave}
          className="px-10 py-1.5 rounded-md bg-[#84cc16] hover:bg-[#65a30d] text-white font-voda font-bold text-xs uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-105 active:scale-95"
        >
          {mode === 'revision' ? 'SAVE CHANGES' : 'SAVE'}
        </button>
      </div>
    </div>
  );

  const offer = draft.offer;
  return (
    <>
      <LandingPageDesigner
        currentView={VIEW_EDITOR}
        VIEW_EDITOR={VIEW_EDITOR}
        isEditorExpanded={false}
        renderEditorContent={renderEditorContent}
        showSaveChoiceModal={showSaveChoiceModal}
        setShowSaveChoiceModal={setShowSaveChoiceModal}
        handleLaunchFullScreenPreview={() => {
          setShowSaveChoiceModal(false);
          setIsFullScreenLivePreview(true);
        }}
        handleCommitSubmit={handleCommitSubmit}
        isFullScreenLivePreview={isFullScreenLivePreview}
        setIsFullScreenLivePreview={setIsFullScreenLivePreview}
        stagedHtmlForPreview={stagedHtmlForPreview}
      />
      <DraftDialog
        open={Boolean(offer)}
        isDark={isDark}
        title={offer?.editing ? `Continue editing ${offer.editing.name}?` : 'Continue your landing page?'}
        body={
          offer?.editing
            ? 'You have unsaved changes to this landing page. Pick up where you left off, or start a new one. Your changes stay under Landing Page Catalogue → Drafts either way.'
            : 'You have a landing page in progress. Pick up where you left off, or start a new one. It stays under Landing Page Catalogue → Drafts either way.'
        }
        detail={offer ? offer.name : null}
        primaryLabel="Continue"
        onPrimary={handleContinue}
        secondaryLabel="Start new"
        onSecondary={draft.startNew}
        onClose={draft.notNow}
        onDismiss={draft.notNow}
      />
    </>
  );
}
