import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import { Check, ChevronDown, RotateCw, Search, FileText, X } from 'lucide-react';
import { CAMPAIGN_STEPS } from './ChooseAScenario';
import { api } from '../../services/api';
import { useCampaignDraft } from '../../services/useCampaignDraft';
import { currentActor } from '../../services/identity';
import { scenariosForViewer } from '../../services/scenarioOwnership';
import { IN_WIZARD } from '../../services/campaignWizard';
import { TOP_COUNT, bodyKey, bodySnippet, emailBodyOptions, sameBody } from '../../services/emailBodies';
import { noVerifiedSender, senderChoices } from '../../services/campaignSenders';
import DraftDialog from '../../GlobalComponents/DraftDialog';
import userDLsJson from '../UserDLs/UserDLsData.json';
import scenariosJsonData from '../Scenarios/ScenariosData.json';
import { usePeopleByEmail, usePeopleSearch } from '../../services/people';
import PeopleSearchFooter from '../../GlobalComponents/PeopleSearchFooter';
import EmailBodyRichTextEditor from '../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor';
import { SUBJECT_FX, simulationProblem } from '../../services/simulationPages';
import Toast from '../../GlobalComponents/Toast';
import PageLoading from '../../GlobalComponents/PageLoading';
import SaveDraftButton from '../../GlobalComponents/SaveDraftButton';
import { useSaveCampaignAsDraft } from '../../services/useSaveCampaignAsDraft';
import {
 MAX_TEST_RECIPIENTS,
 addTestRecipient,
 isTestCampaign,
 removeTestRecipient,
 testRecipientEmails
} from '../../services/testRecipients';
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

 /* Center-aligned Design Canvas Placeholder for ContentEditable */
 .rich-editor-canvas:empty::before {
  content: attr(data-placeholder);
  color: #94a3b8;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: 13px;
  font-weight: 600;
  pointer-events: none;
  opacity: 0.65;
 }
`;

const CURRENT_STEP_NUMBER = 3; // Step 3: Campaign Email

// The subject's fx: the Scenario editor's (no links: a subject is plain text).
// The body's fx are the canvas's own.
const FX_PARAMETERS = SUBJECT_FX;

// The editor holds a body as the browser parsed it into a <div>: a full page
// loses its wrappers, attributes are re-quoted, <br/> becomes <br>, and so on.
// Both sides are put through that same parse before they are compared, in an
// inert document, so nothing in a body loads or runs. Parses are kept: the
// Email Body menu compares every body each time it renders.
const parsedBodies = new Map();
const asInEditor = (html) => {
 const source = String(html ?? '');
 if (!parsedBodies.has(source)) {
  if (parsedBodies.size > 200) parsedBodies.clear();
  const box = document.implementation.createHTMLDocument('').createElement('div');
  box.innerHTML = source;
  parsedBodies.set(source, box.innerHTML);
 }
 return parsedBodies.get(source);
};
const isSameBody = (a, b) => sameBody(asInEditor(a), asInEditor(b));

// A big list's first members are enough for its rates; its department and
// location breakdowns come whole with the list (recipient-ingest counts them).
const MEMBER_LOOKUP_MAX = 1000;

const CampaignEmail = () => {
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

 // Server-backed draft shared by every wizard step. It loads asynchronously, so
 // `serverDraft` is null on the first renders and `draft` stands in as empty.
 const { draft: serverDraft, update, flush, loading: draftLoading } = useCampaignDraft({ step: CURRENT_STEP_NUMBER });
 const draft = serverDraft || {};

 // Check if originated from "Start Fresh"
 const isStartFresh = draft.scenarioId === 'start-fresh' || draft.scenarioName === 'Start Fresh' || Boolean(draft.isStartFresh);

 // Base L-shape container color
 const lCardBg = isDark ? '#1C1E24' : '#F1F5F7';

 // Match scenario from ScenariosData.json based on draft.scenarioId
 const matchedScenario = (scenariosJsonData?.scenarios || []).find(
  (s) => s.scenarioId === draft.scenarioId
 ) || scenariosJsonData?.scenarios?.[0];

 // Sender Email ID choices: the addresses on Email IDs & Domains, where SES
 // verifies each one; only verified ones can be picked. If the API cannot be
 // reached, the bundled scenarios' senders stand in, as before.
 const [senderRows, setSenderRows] = useState(null);
 useEffect(() => {
  let active = true;
  api.senderIdentities
   .list()
   .then((rows) => {
    if (active) setSenderRows(Array.isArray(rows) ? rows : []);
   })
   .catch(() => {
    if (!active) return;
    const bundled = Array.from(new Set((scenariosJsonData?.scenarios || []).map((s) => s.senderEmailId).filter(Boolean)));
    setSenderRows(bundled.map((email) => ({ email })));
   });
  return () => {
   active = false;
  };
 }, []);

 // Email bodies offered beside "fx": every template's body, most used first.
 // The bundled scenarios stand in until the API answers, and if it cannot.
 const [libraryScenarios, setLibraryScenarios] = useState(null);
 const [libraryCampaigns, setLibraryCampaigns] = useState([]);

 useEffect(() => {
  let active = true;
  api.scenarios
   .list({ viewer: currentActor() })
   .then((rows) => {
    // An older API sends every row, unannotated: keep what this person may see.
    const visible = scenariosForViewer(rows, currentActor());
    if (active && visible.length) setLibraryScenarios(visible);
   })
   .catch(() => {
    /* keep the bundled scenarios */
   });
  api.campaigns
   .list()
   .then((rows) => {
    if (active && Array.isArray(rows)) setLibraryCampaigns(rows);
   })
   .catch(() => {
    /* no usage counts: the bodies are still offered, in template order */
   });
  return () => {
   active = false;
  };
 }, []);

 const libraryTemplates = libraryScenarios || scenariosJsonData?.scenarios || [];
 // Bodies the editor would show the same way are offered once.
 const bodyLibrary = emailBodyOptions(libraryTemplates, libraryCampaigns, { keyOf: (html) => bodyKey(asInEditor(html)) });

 // Recipient lists come from the API, so a list uploaded on the User Lists screen
 // is immediately targetable here. UserDLsData.json stays as the fallback while
 // the request is in flight, and if it fails or comes back empty.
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

 // Member rows live on their own endpoint, so a list row carries counts only.
 const mappedServerLists = (serverUserLists || []).map((l) =>
  l.listType === 'SYNCED' || l.dlName
   ? {
      id: l.dlId || l.userListId,
      name: l.dlName,
      subText: l.dlId || l.description || '',
      type: 'Distribution List',
      totalUsers: l.totalUsers !== undefined ? l.totalUsers : (l.members ? l.members.length : 0),
      hookRate: l.aggregatedHookRate || '0%',
      reportRate: l.aggregatedReportRate || '0%',
      departmentBreakdown: l.departmentBreakdown || [],
      locationBreakdown: l.locationBreakdown || [],
      users: l.members || []
     }
   : {
      id: l.id || l.userListId,
      name: l.name,
      subText: l.dlId || l.description || '',
      type: l.type || 'Bulk Upload',
      totalUsers: l.totalUsers !== undefined ? l.totalUsers : (l.users ? l.users.length : 0),
      hookRate: l.aggregatedHookRate || '0%',
      reportRate: l.aggregatedReportRate || '0%',
      departmentBreakdown: l.departmentBreakdown || [],
      locationBreakdown: l.locationBreakdown || [],
      users: l.users || []
     }
 );

 // Dynamic User Lists directly from UserDLsData.json
 const bundledAvailableLists = [
  ...(userDLsJson?.savedUserLists || []).map((l) => ({
   id: l.id,
   name: l.name,
   subText: l.dlId || l.description || '',
   type: l.type || 'Bulk Upload',
   totalUsers: l.totalUsers !== undefined ? l.totalUsers : (l.users ? l.users.length : 0),
   hookRate: l.aggregatedHookRate || '0%',
   reportRate: l.aggregatedReportRate || '0%',
   departmentBreakdown: l.departmentBreakdown || [],
   locationBreakdown: l.locationBreakdown || [],
   users: l.users || []
  })),
  ...(userDLsJson?.syncedDistributionLists || []).map((l) => ({
   id: l.dlId,
   name: l.dlName,
   subText: l.dlId || l.description || '',
   type: 'Distribution List',
   totalUsers: l.totalUsers !== undefined ? l.totalUsers : (l.members ? l.members.length : 0),
   hookRate: l.aggregatedHookRate || '0%',
   reportRate: l.aggregatedReportRate || '0%',
   departmentBreakdown: l.departmentBreakdown || [],
   locationBreakdown: l.locationBreakdown || [],
   users: l.members || []
  }))
 ];

 const availableLists = mappedServerLists.length ? mappedServerLists : bundledAvailableLists;

 // Form Fields Initialization
 //
 // The draft is fetched, so it cannot seed useState at mount. Each field is
 // therefore DERIVED from the draft and only overridden once the user edits it
 // (the setters keep their original names, so every call site is unchanged).
 // That preserves the original precedence — a value stored in the draft,
 // including an empty string, beats the scenario default — while making it
 // impossible for the arriving draft to clobber something already typed.
 const seedText = (value, fallback) => {
  if (!serverDraft) return '';
  return value !== undefined && value !== null ? value : fallback;
 };

 const [senderEmailIdEdit, setSenderEmailId] = useState(undefined);
 const senderEmailId =
  senderEmailIdEdit !== undefined
   ? senderEmailIdEdit
   : seedText(draft.senderEmailId, isStartFresh ? '' : (matchedScenario?.senderEmailId || ''));

 const [senderNameEdit, setSenderName] = useState(undefined);
 const senderName =
  senderNameEdit !== undefined
   ? senderNameEdit
   : seedText(draft.senderName, isStartFresh ? '' : (matchedScenario?.senderName || ''));

 const [emailSubjectEdit, setEmailSubject] = useState(undefined);
 const emailSubject =
  emailSubjectEdit !== undefined
   ? emailSubjectEdit
   : seedText(draft.emailSubject, isStartFresh ? '' : (matchedScenario?.emailSubject || ''));

 // The email (page 1) and its optional browser page (page 2), on the Scenario
 // editor's canvas (EmailBodyRichTextEditor). Each is derived from the draft
 // until edited here, like the fields above.
 const initialContent = seedText(
  draft.emailBody,
  isStartFresh ? '' : (matchedScenario?.emailBody || '')
 );
 const [emailBodyEdit, setEmailBody] = useState(undefined);
 const emailBody = emailBodyEdit !== undefined ? emailBodyEdit : initialContent;
 const [browserPageEdit, setBrowserPage] = useState(undefined);
 const browserPageHtml =
  browserPageEdit !== undefined
   ? browserPageEdit
   : seedText(draft.browserPageHtml, isStartFresh ? '' : (matchedScenario?.browserPageHtml || ''));

 const [showSubjectFxMenu, setShowSubjectFxMenu] = useState(false);
 const [showBodyMenu, setShowBodyMenu] = useState(false);
 // The editor's body when the library menu opened, to mark the one in use.
 const [bodyAtMenuOpen, setBodyAtMenuOpen] = useState('');
 // A library body waiting on "Replace the email body?".
 const [pendingBody, setPendingBody] = useState(null);

 const subjectInputRef = useRef(null);
 const subjectFxRef = useRef(null);
 const userListDropdownRef = useRef(null);
 const singleUserDropdownRef = useRef(null);

 // User list state. The selection and its loaded flag live in the draft, so a
 // user returning to this step sees the list they had attached; `loadedData`
 // (the whole list with every user row) stays LOCAL — the server strips it.
 const [selectedListIdEdit, setSelectedListId] = useState(undefined);
 const selectedListId =
  selectedListIdEdit !== undefined ? selectedListIdEdit : (draft.selectedListId || '');
 const [isDropdownOpen, setIsDropdownOpen] = useState(false);
 const [isListLoadedEdit, setIsListLoaded] = useState(undefined);
 const [loadedData, setLoadedData] = useState(null);
 const membersFetchedRef = useRef(false);

 // Single user dropdown state, from the people directory (GET /users)
 const [selectedSingleUser, setSelectedSingleUser] = useState(null);
 const [isSingleUserDropdownOpen, setIsSingleUserDropdownOpen] = useState(false);
 const [singleUserSearch, setSingleUserSearch] = useState('');

 const [errorMsg, setErrorMsg] = useState('');

 // Click outside listeners to close menus
 useEffect(() => {
  const handleClickOutside = (e) => {
   // The email body library: its button or the menu itself.
   if (!e.target.closest?.('[data-editor-menu="body"]')) {
    setShowBodyMenu(false);
   }
   if (subjectFxRef.current && !subjectFxRef.current.contains(e.target)) {
    setShowSubjectFxMenu(false);
   }
   if (userListDropdownRef.current && !userListDropdownRef.current.contains(e.target)) {
    setIsDropdownOpen(false);
   }
   if (singleUserDropdownRef.current && !singleUserDropdownRef.current.contains(e.target)) {
    setIsSingleUserDropdownOpen(false);
   }
  };
  document.addEventListener('mousedown', handleClickOutside);
  return () => document.removeEventListener('mousedown', handleClickOutside);
 }, []);

 // A test campaign (ticked on Details & settings) is sent only to email IDs
 // added here one by one, from the user directory or typed: no recipient list.
 const testMode = isTestCampaign(draft);
 const [testEmailsEdit, setTestEmails] = useState(undefined);
 const testEmails = testEmailsEdit !== undefined ? testEmailsEdit : testRecipientEmails(draft);
 const [typedTestEmail, setTypedTestEmail] = useState('');
 const addTestEmail = (value) => {
  const { list, error } = addTestRecipient(testEmails, value);
  if (error) {
   setErrorMsg(error);
   return false;
  }
  setErrorMsg('');
  setTestEmails(list);
  update({ testRecipientEmails: list });
  return true;
 };
 const removeTestEmail = (email) => {
  const list = removeTestRecipient(testEmails, email);
  setTestEmails(list);
  update({ testRecipientEmails: list });
 };
 // Saved with the step: always for a test campaign (it then goes only to these
 // email IDs), otherwise only when some were added before the tick was cleared.
 const testEmailsPatch = () =>
  testMode || testEmails.length ? { testRecipientEmails: testEmails } : {};

 const currentSelectedList = availableLists.find((l) => l.id === selectedListId);

 // Restored as loaded only when the saved list still exists in the catalogue.
 const isListLoaded =
  isListLoadedEdit !== undefined
   ? isListLoadedEdit
   : Boolean(draft.isListLoaded && currentSelectedList);

 // Returning to this step: the draft remembers WHICH list was loaded but never
 // its rows, so pull the members back once to repopulate the breakdown charts.
 useEffect(() => {
  if (membersFetchedRef.current) return;
  if (!isListLoaded || loadedData || !currentSelectedList) return;
  membersFetchedRef.current = true;
  const list = currentSelectedList;
  api.userLists
   .members(list.id, { max: MEMBER_LOOKUP_MAX })
   .then((members) => {
    setLoadedData({
     ...list,
     users: Array.isArray(members) ? members : (list.users || [])
    });
   })
   .catch(() => {
    setLoadedData(list);
   });
 }, [isListLoaded, loadedData, currentSelectedList]);

 // Insert fx parameter into Email Subject at caret position
 const insertFxToSubject = (param) => {
  setShowSubjectFxMenu(false);
  const input = subjectInputRef.current;
  if (input) {
   const start = input.selectionStart ?? emailSubject.length;
   const end = input.selectionEnd ?? emailSubject.length;
   const before = emailSubject.substring(0, start);
   const after = emailSubject.substring(end);
   const updated = `${before}${param.label} ${after}`;
   setEmailSubject(updated);
   update({ emailSubject: updated });
   setTimeout(() => {
    input.focus();
    input.setSelectionRange(start + param.label.length + 1, start + param.label.length + 1);
   }, 0);
  } else {
   const updated = emailSubject ? `${emailSubject} ${param.label}` : param.label;
   setEmailSubject(updated);
   update({ emailSubject: updated });
  }
 };

 // The body handed to the canvas from outside (the draft's, or a library
 // body) and the canvas's laid-out copy of it, which it reports once through
 // onChange: while the editor shows that copy, the body is unedited.
 const bodyOriginRef = useRef(null);
 const laidOut = (html) => /\bvshield-page\b/.test(String(html || ''));
 const originFor = (raw) => ({ raw, laidOut: laidOut(raw) ? raw : null });
 const handleEmailBodyChange = (html) => {
  if (!bodyOriginRef.current) bodyOriginRef.current = originFor(initialContent);
  if (bodyOriginRef.current.laidOut === null) bodyOriginRef.current.laidOut = html;
  setEmailBody(html);
  setErrorMsg('');
  update({ emailBody: html });
 };
 // The body as chosen: the outside body while the canvas shows it unedited.
 const bodyAsChosen = () => {
  const origin = bodyOriginRef.current || originFor(initialContent);
  return emailBody === origin.laidOut || isSameBody(emailBody, origin.raw) ? origin.raw : emailBody;
 };

 // Copy a library body into this campaign. The template it came from is
 // never written; `emailBodySourceId` only feeds the "most used" ranking.
 const applyEmailBody = (option) => {
  bodyOriginRef.current = originFor(option.html);
  setEmailBody(option.html);
  update({ emailBody: option.html, emailBodySourceId: option.id });
  setPendingBody(null);
 };

 // Ask first only when the editor holds the user's own work: an empty editor,
 // or one showing a template's (or a library) body unchanged, loses nothing.
 const chooseEmailBody = (option) => {
  setShowBodyMenu(false);
  const current = bodyAsChosen();
  if (isSameBody(current, option.html)) return;
  const hasContent = Boolean(bodySnippet(current)) || /<(img|table)\b/i.test(current);
  const isTemplateBody = [...libraryTemplates.map((t) => t.emailBody), ...bodyLibrary.options.map((o) => o.html)]
   .some((html) => html && isSameBody(html, current));
  if (hasContent && !isTemplateBody) {
   setPendingBody(option);
   return;
  }
  applyEmailBody(option);
 };

 // Switching user list automatically resets the loaded state
 const handleSelectUserList = (listId) => {
  setSelectedListId(listId);
  setIsDropdownOpen(false);
  setIsListLoaded(false);
  setLoadedData(null);
  setErrorMsg('');
  // `loadedData` is never sent: the server strips it and it would bloat the row.
  update({
   selectedListId: listId,
   isListLoaded: false
  });
 };

 // Clicking Load pulls the members for the active selection. They are held in
 // LOCAL state only — the draft never carries the recipient rows.
 const handleLoadList = async () => {
  if (!currentSelectedList) return;
  membersFetchedRef.current = true;
  setIsListLoaded(true);
  setLoadedData(currentSelectedList);
  setErrorMsg('');
  update({
   isListLoaded: true,
   selectedListId: currentSelectedList?.id,
   selectedListName: currentSelectedList?.name
  });

  try {
   const members = await api.userLists.members(currentSelectedList.id, { max: MEMBER_LOOKUP_MAX });
   setLoadedData({
    ...currentSelectedList,
    users: Array.isArray(members) ? members : (currentSelectedList.users || [])
   });
  } catch {
   // Members unavailable: keep the summary the list row already gives us
   // (totals and rates) rather than blanking the panel.
   setLoadedData(currentSelectedList);
  }
 };

 const handleProceed = async () => {
  if (!senderEmailId.trim()) {
   setErrorMsg('Please specify a Sender Email ID');
   return;
  }
  if (!emailSubject.trim()) {
   setErrorMsg('Please specify an Email Subject');
   return;
  }
  if (testMode) {
   if (!testEmails.length) {
    setErrorMsg('Please add at least one test email ID to proceed');
    return;
   }
  } else if (!selectedListId || !isListLoaded) {
   setErrorMsg('Please select and load a Recipient List to proceed');
   return;
  }
  // As on Create Scenario: the email needs an On-Click, a browser page needs
  // its compromise On-Click, and no picture may be broken.
  const problem = simulationProblem({ emailBody, browserPageHtml });
  if (problem) {
   setErrorMsg(problem);
   return;
  }

  update(emailPatch());

  // Make sure the debounced save has landed before the next step reads the draft.
  await flush();
  navigate('/start-campaign/landing-page', IN_WIZARD);
 };

 // What Back and Save as draft save from this step.
 const emailPatch = () => ({
  senderEmailId: senderEmailId.trim(),
  senderName: senderName.trim(),
  emailSubject: emailSubject.trim(),
  emailBody,
  browserPageHtml,
  selectedListId: currentSelectedList?.id || '',
  selectedListName: currentSelectedList?.name || '',
  isListLoaded,
  selectedSingleUserEmail: selectedSingleUser?.UserEMailID,
  ...testEmailsPatch()
 });

 const handleGoBack = async () => {
  update(emailPatch());
  await flush();
  navigate('/start-campaign/details', IN_WIZARD);
 };

 // Save what is on this step and leave the campaign under Drafts.
 const { saveAsDraft, saving: savingDraft } = useSaveCampaignAsDraft({ draft: serverDraft, update, flush, onError: setErrorMsg });

 const stepsList = CAMPAIGN_STEPS || [
  { id: 'scenario', step: 1, titleLine1: 'Choose A', titleLine2: 'Scenario' },
  { id: 'details', step: 2, titleLine1: 'Details &', titleLine2: 'Settings' },
  { id: 'email', step: 3, titleLine1: 'Campaign', titleLine2: 'Email' },
  { id: 'landing', step: 4, titleLine1: 'Landing', titleLine2: 'Page' },
  { id: 'training', step: 5, titleLine1: 'Add Training', titleLine2: 'Path' },
  { id: 'review', step: 6, titleLine1: 'Review &', titleLine2: 'Publish' }
 ];

 // 1. Department Breakdown (Raw Count based from UserDLsData.json)
 const activeData = loadedData || currentSelectedList;

 // The directory's rows for the people this step shows, looked up by email
 // (POST /users/lookup): a loaded list's first MEMBER_LOOKUP_MAX members
 // (enough for its rates and breakdowns) and the test email IDs.
 const lookupEmails = useMemo(() => [
  ...(activeData?.users || []).slice(0, MEMBER_LOOKUP_MAX).map((u) => u.email || u.UserEMailID),
  ...testEmails,
 ], [activeData, testEmails]);
 const { byEmail: peopleByEmail } = usePeopleByEmail(lookupEmails);

 // A loaded list's members as they appear in the people directory;
 // members who are not in it are left out.
 const directoryMembers = (activeData?.users || [])
  .map((u) => {
   const email = String(u.email || u.UserEMailID || '').toLowerCase();
   return peopleByEmail.get(email);
  })
  .filter(Boolean);

 // The list's hook and report rates: the average of its members' rates in
 // the directory, as no list row carries them.
 const averageDirectoryRate = (key) =>
  directoryMembers.length
   ? `${(directoryMembers.reduce((acc, m) => acc + (parseFloat(m[key]) || 0), 0) / directoryMembers.length).toFixed(1)}%`
   : null;
 const listHookRate = averageDirectoryRate('HookRate%') || activeData?.hookRate || '0%';
 const listReportRate = averageDirectoryRate('ReportRate%') || activeData?.reportRate || '0%';
 const deptList = (() => {
  if (activeData?.departmentBreakdown && activeData.departmentBreakdown.length > 0) {
   return activeData.departmentBreakdown.map((d) => ({
    label: d.dept || d.department || 'Other',
    count: Number(d.count) || 0
   }));
  }
  const userList = activeData?.users || [];
  if (userList.length > 0) {
   const counts = {};
   userList.forEach((u) => {
    const dept = u.department || 'Other';
    counts[dept] = (counts[dept] || 0) + 1;
   });
   return Object.entries(counts).map(([label, count]) => ({ label, count }));
  }
  return [];
 })();

 // 2. Location Breakdown (Raw Count based from UserDLsData.json users)
 const locationList = (() => {
  if (activeData?.locationBreakdown && activeData.locationBreakdown.length > 0) {
   return activeData.locationBreakdown.map((l) => ({
    label: (l.location || l.name || 'Other').toUpperCase(),
    count: Number(l.count) || 0
   }));
  }
  const userList = activeData?.users || [];
  if (userList.length > 0) {
   const counts = {};
   userList.forEach((u) => {
    const email = String(u.email || u.UserEMailID || '').toLowerCase();
    const listed = peopleByEmail.get(email);
    const loc = (u.location || u.country || listed?.Country || 'OTHER').toUpperCase();
    counts[loc] = (counts[loc] || 0) + 1;
   });
   return Object.entries(counts).map(([label, count]) => ({ label, count }));
  }
  return [];
 })();

 const maxDeptCount = Math.max(...deptList.map((d) => d.count), 1);
 const maxLocCount = Math.max(...locationList.map((l) => l.count), 1);

 // The single-user dropdown searches the directory on the server, a page at a
 // time, A to Z by name, and only while it is open.
 const peopleSearch = usePeopleSearch(singleUserSearch, { enabled: isSingleUserDropdownOpen });
 const filteredMasterUsers = peopleSearch.people;

 // =========================================================================
 // 🌟 RICH TEXT EDITOR COMPONENT (SEAMLESS CORNERS & RELIABLE FORMATTING)
 // =========================================================================
 return (
  <>
   <style dangerouslySetInnerHTML={{ __html: VODAFONE_FONT_STYLE }} />

   {/* Screen Shell */}
   <div
    style={{ zoom: PAGE_SCALE }}
    className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-[calc(109.5vh-0px)] overflow-hidden"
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

     {/* ── 3. MAIN WORKSPACE WITH 2 L-SHAPED BENTO COLUMNS (NO SCROLL) ── */}
     <div className="flex-1 min-h-0 overflow-hidden p-3.5 sm:p-4 flex flex-col justify-between gap-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch flex-1 min-h-0">
        
       {/* ═══════════════════════════════════════════════════════════════ */}
       {/* 👈 LEFT COLUMN: SENDER EMAIL INFO & COMPACT RICH EDITOR    */}
       {/* ═══════════════════════════════════════════════════════════════ */}
       <div className="relative flex flex-col h-full min-h-[420px]">
        {/* 🌟 1. Truly Isolated Capsule */}
        <div
         className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
          isDark ? 'bg-white text-black' : 'bg-black text-white'
         }`}
        >
         <div>
          <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
           Sender<br />Email Info
          </h3>
         </div>
         <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
          The details are been already pre-filled through selected scenario template; however, you can still make changes
         </p>
        </div>

        {/* 🌟 2. Concave Arc Fillet */}
        <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
         <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
          <path d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z" fill={lCardBg} />
         </svg>
        </div>

        {/* 🌟 3. Top-Right Arm of L-Shape Container */}
        <div
         style={{ backgroundColor: lCardBg }}
         className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10"
        >
         {/* Sender Email ID Field: Non-typeable Dropdown */}
         <div className="flex flex-col gap-0.5">
          <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
           Sender Email ID
          </label>
          <div
           className={`w-full h-7 px-2.5 mb-2 rounded-xl flex items-center shadow-2xs relative ${
            isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
           }`}
          >
           <select
            value={senderEmailId}
            onChange={(e) => {
             const chosen = e.target.value;
             setSenderEmailId(chosen);
             setErrorMsg('');
             const matchingScn = (scenariosJsonData?.scenarios || []).find((s) => s.senderEmailId === chosen);
             if (matchingScn && matchingScn.senderName) {
              setSenderName(matchingScn.senderName);
              update({ senderEmailId: chosen, senderName: matchingScn.senderName });
             } else {
              update({ senderEmailId: chosen });
             }
            }}
            className="w-full bg-transparent text-[10.5px] font-medium outline-none cursor-pointer pr-4 appearance-none"
           >
            <option value="" disabled className={isDark ? 'bg-[#15161A] text-slate-400' : 'bg-white text-slate-400'}>
             Select from dropdown
            </option>
            {senderRows === null && (
             <option value="__loading" disabled>Loading Email IDs…</option>
            )}
            {senderRows !== null && noVerifiedSender(senderChoices(senderRows, senderEmailId)) && (
             <option value="__none" disabled>No verified Email IDs yet: add one on Email IDs &amp; Domains</option>
            )}
            {senderChoices(senderRows || [], senderEmailId).map((choice) => (
             <option
              key={choice.email}
              value={choice.email}
              disabled={!choice.selectable}
              data-sender-choice={choice.selectable ? 'verified' : 'unverified'}
              className={isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'}
             >
              {choice.label}
             </option>
            ))}
           </select>
           <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
          </div>
         </div>

         {/* Sender Name Field */}
         <div className="flex flex-col gap-0.5">
          <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
           Sender Name
          </label>
          <div
           className={`w-full h-7 px-3 -mb-2 rounded-xl flex items-center shadow-2xs ${
            isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
           }`}
          >
           <input
            type="text"
            value={senderName}
            onChange={(e) => {
             setSenderName(e.target.value);
             update({ senderName: e.target.value });
            }}
            placeholder="Type Here"
            className="w-full bg-transparent text-[10.5px] font-medium outline-none placeholder-slate-400"
           />
          </div>
         </div>
        </div>

        {/* 🌟 4. Continuous Bottom Base */}
        <div
         style={{ backgroundColor: lCardBg }}
         className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-1.5 z-10"
        >
         {/* Email Subject with right-aligned "fx" mini dropdown */}
         <div className="flex flex-col gap-0.5">
          <label className="text-[12.5px] -mt-1 font-bold text-slate-900 dark:text-white self-start text-left">
           Email Subject{' '}
           <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
          </label>
          {/* As Create Scenario's: 3 lines show, a longer subject scrolls. */}
          <div
           className={`w-full h-[92px] pl-2.5 pr-1 py-1.5 mt-1 rounded-xl flex items-start shadow-2xs relative ${
            isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
           }`}
          >
           <textarea
            ref={subjectInputRef}
            rows={3}
            value={emailSubject}
            onChange={(e) => {
             // A subject is one line: Enter and pasted line breaks become spaces.
             const subject = e.target.value.replace(/[\r\n]+/g, ' ');
             setEmailSubject(subject);
             setErrorMsg('');
             update({ emailSubject: subject });
            }}
            onKeyDown={(e) => {
             if (e.key === 'Enter') e.preventDefault();
            }}
            placeholder="Type Here"
            aria-label="Email Subject"
            className="vshield-canvas-scroll w-full h-full min-h-[3lh] resize-none overflow-y-auto bg-transparent text-[10.5px] leading-[15px] font-medium text-left align-top outline-none placeholder-slate-400 pr-14"
           />

           {/* Mini Dropdown for Email Subject "fx" */}
           <div ref={subjectFxRef} className="absolute right-3 top-1.5 z-50">
            <button
             type="button"
             onMouseDown={(e) => e.preventDefault()}
             onClick={() => setShowSubjectFxMenu(!showSubjectFxMenu)}
             className="px-2 py-0.5 rounded-2xl bg-black dark:bg-white hover:brightness-110 text-white dark:text-black font-mono-tech text-[9px] font-bold shadow-xs flex items-center gap-1 cursor-pointer"
             title="Add Dynamic Parameter to Subject"
            >
             <span>fx</span>
             <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {showSubjectFxMenu && (
             <div
              style={{ position: 'absolute', top: '100%', right: 0, zIndex: 9999 }}
              className="mt-1 w-48 max-h-52 overflow-y-auto rounded-xl bg-[#1A1C23] border border-white/20 p-1 shadow-2xl flex flex-col gap-1 text-left"
             >
              <span className="text-[8px] font-mono-tech uppercase text-slate-400 px-2 py-0.5 font-bold">
               Insert Into Subject
              </span>
              {FX_PARAMETERS.map((fx) => (
               <button
                key={fx.label}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertFxToSubject(fx)}
                className="p-1 px-2 rounded-lg hover:bg-white/10 text-left flex items-center justify-between cursor-pointer transition-colors"
               >
                <span className="text-[9.5px] font-mono-tech font-bold text-[#FF8595]">
                 {fx.label}
                </span>
                <span className="text-[8px] text-slate-400 truncate max-w-[80px]">
                 {fx.desc}
                </span>
               </button>
              ))}
             </div>
            )}
           </div>
          </div>
         </div>

         {/* Email Body Rich Canvas */}
         <div className="flex flex-col gap-0.5 flex-1 min-h-0">
          <div className="flex items-center justify-between mt-1 mb-2">
           <label className="text-[12.5px] font-bold text-slate-900 dark:text-white">
            Email Body{' '}
            <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
           </label>

           {/* Email body library: start from a template's body */}
           <div data-editor-menu="body" className="relative flex-shrink-0">
            <button
             type="button"
             onClick={() => {
              setBodyAtMenuOpen(bodyAsChosen());
              setShowBodyMenu((open) => !open);
             }}
             aria-haspopup="menu"
             aria-expanded={showBodyMenu}
             className="px-2 py-0.5 rounded-2xl bg-black dark:bg-white hover:brightness-110 text-white dark:text-black text-[9px] font-bold shadow-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
             title="Use an email body from the library"
            >
             <FileText className="w-2.5 h-2.5" />
             <span>Email Body Library</span>
             <ChevronDown className="w-2.5 h-2.5" />
            </button>

            {showBodyMenu && (
             <div
              role="menu"
              aria-label="Email bodies"
              style={{ position: 'absolute', top: '100%', right: 0, zIndex: 9999 }}
              className="mt-1 w-72 max-h-64 overflow-y-auto rounded-xl bg-[#1A1C23] border border-white/20 p-1 shadow-2xl flex flex-col gap-0.5 text-left"
             >
              <span className="text-[7.5px] font-mono-tech uppercase text-slate-400 px-2 py-0.5 font-bold">
               {bodyLibrary.limited
                ? `Top ${TOP_COUNT} most used · ${bodyLibrary.total} in library`
                : 'Email bodies · most used first'}
              </span>
              {bodyLibrary.options.length === 0 && (
               <span className="px-2 py-2 text-[9px] text-slate-400">No email bodies in the library yet.</span>
              )}
              {bodyLibrary.options.map((option) => {
               const inEditor = isSameBody(option.html, bodyAtMenuOpen);
               return (
                <button
                 key={option.id}
                 type="button"
                 role="menuitem"
                 onClick={() => chooseEmailBody(option)}
                 className={`p-1.5 px-2 rounded-lg text-left flex flex-col gap-0.5 cursor-pointer transition-colors ${
                  inEditor ? 'bg-white/10' : 'hover:bg-white/10'
                 }`}
                >
                 <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 min-w-0">
                   {inEditor && <Check className="w-2.5 h-2.5 text-[#8ED973] flex-shrink-0" />}
                   <span className="text-[9.5px] font-bold text-white truncate">{option.name}</span>
                  </span>
                  <span className="text-[8px] font-mono-tech text-slate-400 flex-shrink-0">
                   {option.uses ? `${option.uses} ${option.uses === 1 ? 'campaign' : 'campaigns'}` : 'Not used yet'}
                  </span>
                 </span>
                 <span className="text-[8px] text-slate-400 truncate">{option.snippet}</span>
                </button>
               );
              })}
             </div>
            )}
           </div>
          </div>

          {/* The Scenario editor's canvas: the email and its optional browser page */}
          {/* Mounted once the draft is here, so it opens on the campaign's own email. */}
          {serverDraft && (
          <EmailBodyRichTextEditor
           value={emailBody}
           onChange={handleEmailBodyChange}
           browserPage={browserPageHtml}
           onBrowserPageChange={(html) => {
            setBrowserPage(html);
            setErrorMsg('');
            update({ browserPageHtml: html });
           }}
           previewMeta={{ senderName, senderEmail: senderEmailId, subject: emailSubject }}
           placeholder="Type your email body here..."
           minHeight={200}
           oneRowRibbon
          />
          )}
         </div>
        </div>
       </div>

       {/* ═══════════════════════════════════════════════════════════════ */}
       {/* 👉 RIGHT COLUMN: RECIPIENTS & AUDIENCE ANALYTICS        */}
       {/* ═══════════════════════════════════════════════════════════════ */}
       <div className="relative flex flex-col h-full min-h-[420px]">
        {/* 🌟 1. Truly Isolated Capsule (#FFD6DE Soft Pink) */}
        <div
         className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
          isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
         }`}
        >
         <div>
          <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
           Recipients<br />Email IDs
          </h3>
         </div>
         <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
          {testMode
           ? 'Test campaign: add the email IDs to send it to, one by one. No recipient list is used.'
           : 'Attach the target audience list here. The DLs and bulk files uploaded in User List will be available here'}
         </p>
        </div>

        {/* 🌟 2. Concave Arc Fillet */}
        <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
         <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
          <path d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z" fill={lCardBg} />
         </svg>
        </div>

        {/* 🌟 3. Top-Right Arm of L-Shape Container */}
        <div
         style={{ backgroundColor: lCardBg }}
         className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1 z-50 relative overflow-visible"
        >
         {testMode && (
          <div className="flex items-center justify-between">
           <label className="text-[12.5px] mt-2 font-bold text-slate-900 dark:text-white leading-none">
            Test Recipient Ids
           </label>
           <span className="inline-flex items-center px-2.5 py-0.5 mt-1 rounded-full bg-[#FFD6DE] text-slate-900 text-[9px] font-bold">
            Test campaign
           </span>
          </div>
         )}

         {/* Recipient IDs Header & Load Button */}
         {!testMode && (
         <>
         <div className="flex items-center justify-between">
          <label className="text-[12.5px] mt-2 font-bold text-slate-900 dark:text-white leading-none">
           Recipient Ids
          </label>
          <button
           type="button"
           onClick={handleLoadList}
           className="inline-flex items-center gap-1 px-2.5 py-0.5 mt-1 rounded-full bg-black dark:bg-white hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black text-[9px] font-bold transition-all cursor-pointer shadow-2xs active:scale-95"
          >
           <span>Load</span>
           <RotateCw className="w-2.5 h-2.5" />
          </button>
         </div>

         {/* Dropdown 1: User Lists Dropdown with "Select from dropdown" Placeholder (Empty in all cases initially) */}
         <div ref={userListDropdownRef} className="relative z-50">
          <div
           onClick={() => {
            setIsDropdownOpen(!isDropdownOpen);
            setIsSingleUserDropdownOpen(false);
           }}
           className={`w-full h-7 px-3 mt-2 rounded-xl flex items-center justify-between cursor-pointer shadow-2xs select-none ${
            isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
           }`}
          >
           <span className={`text-[10px] font-medium truncate pr-2 ${!currentSelectedList ? 'text-slate-400' : ''}`}>
            {currentSelectedList?.name || 'Select from dropdown'}
           </span>
           <ChevronDown className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
          </div>

          {isDropdownOpen && (
           <div
            style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999 }}
            className={`mt-1 max-h-96 overflow-y-auto rounded-2xl p-1.5 shadow-2xl border flex flex-col gap-1 ${
             isDark ? 'bg-[#181A20] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
           >
            {availableLists.map((item) => {
             const isSelected = selectedListId === item.id;
             return (
              <div
               key={item.id}
               onClick={() => handleSelectUserList(item.id)}
               className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                isSelected
                 ? isDark ? 'bg-white/10' : 'bg-[#EBF1F5]'
                 : isDark ? 'hover:bg-white/5' : 'hover:bg-[#F2F5F8]'
               }`}
              >
               <div className="flex flex-col text-left pr-2 truncate">
                <span className="text-[10px] font-bold tracking-tight truncate">
                 {item.name}
                </span>
                {item.subText && (
                 <span className={`text-[8.5px] font-mono-tech truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {item.subText}
                 </span>
                )}
               </div>

               <div className="flex flex-col items-end flex-shrink-0 leading-tight">
                <span className={`text-[9.5px] font-mono-tech font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                 {item.id}
                </span>
                <div className="flex items-center gap-1 mt-0.5">
                 <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                 <span className="text-[8.5px] font-medium text-slate-700 dark:text-slate-300">
                  {item.type}
                 </span>
                </div>
               </div>
              </div>
             );
            })}
           </div>
          )}
         </div>

         {/* OR Divider */}
         <div className="flex items-center justify-center -my-0.5 mt-0.5">
          <span className="text-[8.5px] font-black tracking-wider text-slate-400 uppercase">
           OR
          </span>
         </div>
         </>
         )}

         {/* Dropdown 2: Single Master User Email Dropdown (a test campaign adds
             each pick to its email IDs) */}
         <div ref={singleUserDropdownRef} className="relative z-40">
          <div
           onClick={() => {
            setIsSingleUserDropdownOpen(!isSingleUserDropdownOpen);
            setIsDropdownOpen(false);
           }}
           className={`w-full h-7 px-3 rounded-xl mt-2 flex items-center justify-between cursor-pointer shadow-2xs select-none ${
            isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
           }`}
          >
           <span className={`text-[10px] font-medium truncate pr-2 ${testMode ? 'text-slate-400' : ''}`}>
            {!testMode && selectedSingleUser ? selectedSingleUser.UserEMailID : 'Add email IDs one by one'}
           </span>
           <ChevronDown className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
          </div>

          {isSingleUserDropdownOpen && (
           <div
            style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999 }}
            className={`mt-1 max-h-96 overflow-y-auto rounded-2xl p-2 shadow-2xl border flex flex-col gap-1.5 ${
             isDark ? 'bg-[#181A20] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
           >
            {/* Search Input Filter */}
            <div className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
             isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'
            }`}>
             <Search className="w-3 h-3 text-slate-400 flex-shrink-0" />
             <input
              type="text"
              value={singleUserSearch}
              onChange={(e) => setSingleUserSearch(e.target.value)}
              placeholder="Search by email, name or department..."
              className="w-full bg-transparent text-[9.5px] outline-none"
              onClick={(e) => e.stopPropagation()}
             />
            </div>

            {/* List of Users */}
            <div className="flex flex-col gap-1 max-h-80 overflow-y-auto pr-1">
             {filteredMasterUsers.map((user) => {
              const isSelected = testMode
               ? testEmails.some((e) => e.toLowerCase() === String(user.UserEMailID).toLowerCase())
               : selectedSingleUser?.UserID === user.UserID;
              return (
               <div
                key={user.UserID}
                onClick={() => {
                 if (testMode) addTestEmail(user.UserEMailID);
                 else setSelectedSingleUser(user);
                 setIsSingleUserDropdownOpen(false);
                }}
                className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                 isSelected
                  ? isDark ? 'bg-white/10' : 'bg-[#EBF1F5]'
                  : isDark ? 'hover:bg-white/5' : 'hover:bg-[#F2F5F8]'
                }`}
               >
                <div className="flex flex-col text-left pr-2 truncate">
                 <span className="text-[10px] font-bold tracking-tight truncate">
                  {user.UserEMailID}
                 </span>
                 <span className={`text-[8.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {user.UserName}
                 </span>
                </div>

                <div className="flex flex-col items-end flex-shrink-0 leading-tight">
                 <span className={`text-[9px] font-semibold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  {user.Department}
                 </span>
                 <div className="flex items-center gap-1 mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                  <span className="text-[8.5px] font-bold text-slate-900 dark:text-white">
                   {user['HookRate%']}%
                  </span>
                 </div>
                </div>
               </div>
              );
             })}
             <PeopleSearchFooter search={peopleSearch} isDark={isDark} />
            </div>
           </div>
          )}
         </div>

         {/* A test campaign: or type any email ID */}
         {testMode && (
          <>
           <div className="flex items-center justify-center -my-0.5 mt-0.5">
            <span className="text-[8.5px] font-black tracking-wider text-slate-400 uppercase">
             OR
            </span>
           </div>
           <form
            className="flex items-center gap-1.5 mt-2"
            onSubmit={(e) => {
             e.preventDefault();
             if (addTestEmail(typedTestEmail)) setTypedTestEmail('');
            }}
           >
            <input
             type="text"
             inputMode="email"
             aria-label="Type an email ID"
             value={typedTestEmail}
             onChange={(e) => setTypedTestEmail(e.target.value)}
             placeholder="Type an email ID and press Add"
             className={`flex-1 min-w-0 h-7 px-3 rounded-xl text-[10px] font-medium outline-none shadow-2xs placeholder-slate-400 ${
              isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
             }`}
            />
            <button
             type="submit"
             className="h-7 px-3 rounded-xl bg-black dark:bg-white hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black text-[9px] font-bold transition-all cursor-pointer shadow-2xs active:scale-95"
            >
             Add
            </button>
           </form>
          </>
         )}
        </div>

        {/* 🌟 4. Continuous Bottom Base */}
        <div
         style={{ backgroundColor: lCardBg }}
         className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-2 z-10"
        >
         {/* White Card Enclosure for Recipient List Details */}
         <div className={`w-full flex-1 rounded-2xl p-3.5 border transition-all duration-200 flex flex-col justify-between shadow-xs ${
          isDark ? 'bg-[#15161A] border-white/10 text-white' : 'bg-white border-slate-200/90 text-slate-900'
         }`}>
          {testMode ? (
           <>
            <div className="flex items-center justify-between">
             <h4 className="text-[12.5px] font-bold text-slate-900 dark:text-white leading-none">
              Test Recipients
             </h4>
             <span className="text-[9.5px] font-bold text-slate-500 dark:text-slate-400">
              {testEmails.length} of {MAX_TEST_RECIPIENTS}
             </span>
            </div>
            {testEmails.length === 0 ? (
             <div className="w-full flex-1 flex items-center justify-center min-h-[220px]">
              <span className="text-[12.5px] font-bold text-[#F4A7B5] dark:text-[#FFB3C1] select-none text-center max-w-[340px]">
               Add at least one email ID. This test campaign is sent only to these addresses.
              </span>
             </div>
            ) : (
             <ul aria-label="Test recipients" className="w-full flex-1 min-h-[220px] mt-3 flex flex-wrap gap-2 content-start">
              {testEmails.map((email) => {
               const person = peopleByEmail.get(email.toLowerCase());
               return (
                <li
                 key={email}
                 className="inline-flex items-center gap-2 pl-3 pr-1.5 py-1 rounded-full bg-[#FFD6DE] text-slate-900 shadow-2xs"
                >
                 <span className="flex flex-col leading-tight">
                  <span className="text-[10px] font-bold">{email}</span>
                  {person?.UserName && <span className="text-[8.5px] opacity-75">{person.UserName}</span>}
                 </span>
                 <button
                  type="button"
                  aria-label={`Remove ${email}`}
                  onClick={() => removeTestEmail(email)}
                  className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-black/10 cursor-pointer"
                 >
                  <X className="w-3 h-3" />
                 </button>
                </li>
               );
              })}
             </ul>
            )}
           </>
          ) : (
          <>
          <h4 className="text-[12.5px] font-bold text-slate-900 dark:text-white leading-none">
           Recipient List Details
          </h4>

          {/* Pre-Load State vs Loaded State */}
          {!isListLoaded ? (
           <div className="w-full flex-1 flex items-center justify-center min-h-[220px]">
            <span className="text-[12.5px] font-bold text-[#F4A7B5] dark:text-[#FFB3C1] select-none text-center">
             Load the User List to View the Details
            </span>
           </div>
          ) : (
           <>
            {/* 3 Metric Pink Summary Cards */}
            <div className="grid grid-cols-3 gap-2.5 mt-2">
             <div className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${
              isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
             }`}>
              <span className="text-[9px] font-semibold opacity-85">Total Recipients</span>
              <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
               {activeData?.totalUsers !== undefined ? activeData.totalUsers : (activeData?.users?.length || 0)}
              </span>
             </div>

             <div className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${
              isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
             }`}>
              <span className="text-[9px] font-semibold opacity-85">Aggregated Hook Rate %</span>
              <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
               {listHookRate}
              </span>
             </div>

             <div className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${
              isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
             }`}>
              <span className="text-[9px] font-semibold opacity-85">Aggregated Report Rate %</span>
              <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
               {listReportRate}
              </span>
             </div>
            </div>

            {/* Two Bar Charts: Department (Left) & Location (Right) */}
            <div className="grid grid-cols-2 gap-4 pt-3 pb-1 w-full flex-1 items-end">
             {/* Chart 1: Department vs Count */}
             <div className="flex flex-col items-center w-full">
              <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 mb-14 tracking-wider uppercase">
               Department
              </span>
              <div className="flex items-end justify-center gap-3 w-full h-[85px]">
               {deptList.length > 0 ? (
                deptList.map((item, idx) => {
                 const heightPx = Math.max(16, Math.round((item.count / maxDeptCount) * 65));
                 return (
                  <div key={idx} className="flex flex-col items-center gap-1">
                   <span className="text-[9px] font-bold text-slate-800 dark:text-slate-200">
                    {item.count}
                   </span>
                   <div
                    style={{ height: `${heightPx}px` }}
                    className="w-5 sm:w-6 rounded-full bg-[#FFCCD5]"
                   />
                   <span className="text-[8px] font-bold text-slate-800 dark:text-slate-300 mt-1 text-center leading-tight max-w-[48px] truncate">
                    {item.label}
                   </span>
                  </div>
                 );
                })
               ) : (
                <span className="text-[10px] text-slate-400">No department data</span>
               )}
              </div>
             </div>

             {/* Chart 2: Location vs Count */}
             <div className="flex flex-col items-center w-full">
              <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 mb-14 tracking-wider uppercase">
               Location
              </span>
              <div className="flex items-end justify-center gap-3 w-full h-[85px]">
               {locationList.length > 0 ? (
                locationList.map((item, idx) => {
                 const heightPx = Math.max(16, Math.round((item.count / maxLocCount) * 65));
                 return (
                  <div key={idx} className="flex flex-col items-center gap-1">
                   <span className="text-[9px] font-bold text-slate-800 dark:text-slate-200">
                    {item.count}
                   </span>
                   <div
                    style={{ height: `${heightPx}px` }}
                    className="w-5 sm:w-6 rounded-full bg-[#FFCCD5]"
                   />
                   <span className="text-[8px] font-bold text-slate-800 dark:text-slate-300 mt-1 text-center leading-tight max-w-[48px] truncate">
                    {item.label}
                   </span>
                  </div>
                 );
                })
               ) : (
                <span className="text-[10px] text-slate-400">No location data</span>
               )}
              </div>
             </div>
            </div>
           </>
          )}
          </>
          )}
         </div>

         {/* Bottom-Right Aligned Action Buttons */}
         <div className="flex items-center justify-end gap-2.5 pt-3 -mt-2 -mb-2 border-black/5 dark:border-white/10">
          <SaveDraftButton onClick={() => saveAsDraft(emailPatch())} busy={savingDraft} disabled={draftLoading} />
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
    {/* ── 🌟 SCREEN TOP-RIGHT CORNER TOASTER (PORTAL)                            */}
    {/* ========================================================================= */}
    {errorMsg && (
      <Toast
        message={errorMsg}
        type="error"
        title="Input Required"
        onClose={() => setErrorMsg('')}
      />
    )}

    {/* Picking a library body over the user's own edits asks first. */}
    <DraftDialog
     open={Boolean(pendingBody)}
     isDark={isDark}
     tone="warning"
     zIndex={2147483647}
     title="Replace the email body?"
     body="The editor has your own changes. Using this body replaces them, and they are not kept. The template itself is not changed."
     detail={pendingBody ? `Email body: ${pendingBody.name}` : ''}
     primaryLabel="Replace"
     onPrimary={() => pendingBody && applyEmailBody(pendingBody)}
     secondaryLabel="Keep mine"
     onSecondary={() => setPendingBody(null)}
    />
   </div>
  </>
 );
};

export default CampaignEmail;