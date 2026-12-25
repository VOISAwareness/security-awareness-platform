import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import {
  Check,
  ChevronDown,
  RotateCw,
  Search,
  X,
  ArrowDownUp,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
} from "lucide-react";
import { CAMPAIGN_STEPS } from './ChooseAScenario';
import { api } from '../../services/api';
import { useCampaignDraft } from '../../services/useCampaignDraft';
import { IN_WIZARD } from '../../services/campaignWizard';
import {
  noVerifiedSender,
  senderChoices,
  sortByAdded,
} from "../../services/campaignSenders";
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

  // ============================================================
  // SENDER EMAIL ID DROPDOWN STATE
  // ============================================================

  const senderMenuRef = useRef(null);

  const [showSenderMenu, setShowSenderMenu] = useState(false);

  const [senderSearch, setSenderSearch] = useState("");

  const [senderOrder, setSenderOrder] = useState('newest');

  // ============================================================
  // SENDER EMAIL ID SEARCH AND SORT
  // ============================================================

  const senderOptions = senderChoices(
    senderRows || [],
    senderEmailId
  );

  const senderQuery = senderSearch.trim().toLowerCase();

  const shownSenders = sortByAdded(
    senderQuery
      ? senderOptions.filter((choice) =>
        choice.email.toLowerCase().includes(senderQuery)
      )
      : senderOptions,
    senderOrder
  );

  const nextSenderOrder = {
    null: "newest",
    newest: "oldest",
    oldest: null,
  }[String(senderOrder)];

  const senderOrderTip = {
    null: "Sort by date added. Click to show the newest Email IDs first.",
    newest: "Sorted by date added, newest first. Click for oldest first.",
    oldest: "Sorted by date added, oldest first. Click to go back to A to Z.",
  }[String(senderOrder)];

  const addedLabel = (choice) => {
    if (!Number.isFinite(choice.addedAt)) {
      return "";
    }

    return new Date(choice.addedAt).toLocaleDateString(
      "en-GB",
      {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }
    );
  };

  const senderNote = (choice) => {
    return choice.label === choice.email
      ? "Verified"
      : choice.label
        .slice(choice.email.length)
        .trim()
        .replace(/^\(|\)$/g, "");
  };

  // ============================================================
  // HANDLE SENDER EMAIL ID SELECTION
  // ============================================================

  const handleEmailIdChange = (chosenEmail) => {
    setSenderEmailId(chosenEmail);

    setErrorMsg("");

    const matchingScenario = (
      scenariosJsonData?.scenarios || []
    ).find(
      (scenario) =>
        scenario.senderEmailId?.toLowerCase() ===
        chosenEmail.toLowerCase()
    );

    if (matchingScenario?.senderName) {
      setSenderName(matchingScenario.senderName);

      update({
        senderEmailId: chosenEmail,
        senderName: matchingScenario.senderName,
      });
    } else {
      update({
        senderEmailId: chosenEmail,
      });
    }

    setShowSenderMenu(false);
    setSenderSearch("");
  };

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
      if (
        subjectFxRef.current &&
        !subjectFxRef.current.contains(e.target)
      ) {
        setShowSubjectFxMenu(false);
      }

      if (
        senderMenuRef.current &&
        !senderMenuRef.current.contains(e.target)
      ) {
        setShowSenderMenu(false);
      }

      if (
        userListDropdownRef.current &&
        !userListDropdownRef.current.contains(e.target)
      ) {
        setIsDropdownOpen(false);
      }

      if (
        singleUserDropdownRef.current &&
        !singleUserDropdownRef.current.contains(e.target)
      ) {
        setIsSingleUserDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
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

  const handleEmailBodyChange = (html) => {
    setEmailBody(html);
    setErrorMsg('');
    update({ emailBody: html });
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
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 overflow-hidden"
      >
        {/* ========================================================================= */}
        {/* ── 1. TOP HEADER BAR: "Start New Campaign"                                */}
        {/* ========================================================================= */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${isDark ? 'bg-white text-black border-white/10' : 'bg-[#000000] text-white border-black/10'
            }`}
        >
          <div className="flex items-center gap-3 w-full">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase flex items-center justify-between w-full">
              <span>Start New Campaign</span>
              <button
                type="button"
                onClick={() => navigate("/start-campaign")}
                className={`h-6 px-3.5 rounded-lg text-[9px] font-voda font-black uppercase tracking-wider ${isDark ? 'bg-black/80 text-white border border-white/10' : 'bg-white/90 text-black'
                  } cursor-pointer transition-all scale-100 active:scale-98`}
              >
                Back
              </button>
            </h1>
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

          {/* ── 3. MAIN WORKSPACE WITH 2 L-SHAPED BENTO COLUMNS (NO SCROLL) ── */}
          <div className="flex-1 min-h-0 overflow-hidden p-3.5 sm:p-4 flex flex-col justify-between gap-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch flex-1 min-h-0">

              {/* ═══════════════════════════════════════════════════════════════ */}
              {/* 👈 LEFT COLUMN: SENDER EMAIL INFO & COMPACT RICH EDITOR    */}
              {/* ═══════════════════════════════════════════════════════════════ */}
              <div className="relative flex flex-col h-full min-h-[420px]">
                {/* 🌟 1. Truly Isolated Capsule */}
                <div
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${isDark ? 'bg-white text-black' : 'bg-black text-white'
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
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 relative z-30 overflow-visible"
                >
                  {/* Sender Email ID Field: Non-typeable Dropdown */}
                  {/* ============================================================
    SENDER EMAIL ID DROPDOWN
============================================================ */}

                  <div className="flex flex-col gap-0.5">

                    <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
                      Sender Email ID
                      <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">
                        {" "}*
                      </span>
                    </label>

                    <div
                      ref={senderMenuRef}
                      className="relative z-40 mb-2"
                    >

                      {/* SELECTED EMAIL ID */}

                      <button
                        type="button"
                        aria-label="Sender Email ID"
                        aria-haspopup="listbox"
                        aria-expanded={showSenderMenu}
                        onClick={() => {
                          setShowSenderMenu((previous) => !previous);
                          setSenderSearch("");
                        }}
                        className="
        w-full
        h-7
        px-2.5
        rounded-xl
        flex
        items-center
        justify-between
        shadow-2xs
        bg-white
        text-slate-900
        dark:bg-[#15161A]
        dark:text-white
        cursor-pointer
        select-none
      "
                      >
                        <span
                          className={`text-[10.5px] font-medium truncate pr-2 ${senderEmailId ? "" : "text-slate-400"
                            }`}
                        >
                          {senderEmailId || "Select from dropdown"}
                        </span>

                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>

                      {/* DROPDOWN PANEL */}

                      {showSenderMenu && (
                        <div
                          role="listbox"
                          aria-label="Sender Email ID"
                          className={`absolute top-full left-0 right-0 mt-1
          z-[9999] rounded-2xl p-2 shadow-2xl border
          flex flex-col gap-1.5 ${isDark
                              ? "bg-[#181A20] border-white/15 text-white"
                              : "bg-white border-slate-200 text-slate-900"
                            }`}
                        >

                          {/* SEARCH AND SORT */}

                          <div
                            className={`px-2.5 py-1 rounded-lg border
            flex items-center gap-1.5 ${isDark
                                ? "bg-white/5 border-white/10"
                                : "bg-slate-50 border-slate-200"
                              }`}
                          >
                            <Search className="w-3 h-3 text-slate-400 shrink-0" />

                            <input
                              type="text"
                              autoFocus
                              value={senderSearch}
                              onChange={(event) =>
                                setSenderSearch(event.target.value)
                              }
                              onKeyDown={(event) => {
                                if (event.key === "Escape") {
                                  setShowSenderMenu(false);
                                }
                              }}
                              placeholder="Filter by email ID..."
                              aria-label="Filter email IDs"
                              className="w-full bg-transparent text-[9.5px] outline-none"
                            />

                            {/* SORT BUTTON */}

                            <span className="group relative shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setSenderOrder(nextSenderOrder)
                                }
                                aria-label={senderOrderTip}
                                className={`flex h-4 w-4 items-center justify-center
                rounded cursor-pointer ${senderOrder
                                    ? "text-[#2563EB] bg-[#2563EB]/10"
                                    : isDark
                                      ? "text-slate-400 hover:text-white hover:bg-white/10"
                                      : "text-slate-400 hover:text-slate-700 hover:bg-slate-200"
                                  }`}
                              >
                                {senderOrder === "newest" ? (
                                  <ArrowDownWideNarrow className="h-3 w-3" />
                                ) : senderOrder === "oldest" ? (
                                  <ArrowUpNarrowWide className="h-3 w-3" />
                                ) : (
                                  <ArrowDownUp className="h-3 w-3" />
                                )}
                              </button>

                              <span
                                role="tooltip"
                                className="pointer-events-none absolute right-0 top-full
                z-10 mt-1.5 w-44 rounded-lg bg-[#1A1C23]
                px-2 py-1.5 text-[8.5px] text-white
                opacity-0 shadow-xl group-hover:opacity-100"
                              >
                                {senderOrderTip}
                              </span>
                            </span>
                          </div>

                          {/* EMAIL OPTIONS */}

                          <div className="flex flex-col gap-1 max-h-60 overflow-y-auto pr-1">

                            {/* LOADING */}

                            {senderRows === null && (
                              <span className="p-2 text-[9.5px] text-slate-400">
                                Loading Email IDs...
                              </span>
                            )}

                            {/* NO VERIFIED EMAIL IDS */}

                            {senderRows !== null &&
                              noVerifiedSender(senderOptions) && (
                                <span className="p-2 text-[9.5px] text-slate-400">
                                  No verified Email IDs yet: add one on Email IDs
                                  &amp; Domains.
                                </span>
                              )}

                            {/* NO SEARCH RESULTS */}

                            {senderRows !== null &&
                              senderOptions.length > 0 &&
                              shownSenders.length === 0 && (
                                <span className="p-2 text-[9.5px] text-slate-400">
                                  No Email ID matches "{senderSearch.trim()}".
                                </span>
                              )}

                            {/* EMAIL ID ROWS */}

                            {shownSenders.map((choice) => {
                              const isSelected =
                                choice.email.toLowerCase() ===
                                String(senderEmailId || "").toLowerCase();

                              const note = senderNote(choice);
                              const dateAdded = addedLabel(choice);

                              return (
                                <button
                                  key={choice.email}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  disabled={!choice.selectable}
                                  data-sender-choice={
                                    choice.selectable
                                      ? "verified"
                                      : "unverified"
                                  }
                                  onClick={() =>
                                    handleEmailIdChange(choice.email)
                                  }
                                  title={
                                    choice.selectable
                                      ? choice.email
                                      : `${choice.email}: ${note}. Verify it on Email IDs & Domains first.`
                                  }
                                  className={`p-2 rounded-xl flex items-center
                  justify-between gap-2 text-left transition-all ${!choice.selectable
                                      ? "opacity-45 cursor-not-allowed"
                                      : isSelected
                                        ? isDark
                                          ? "bg-white/10 cursor-pointer"
                                          : "bg-[#EBF1F5] cursor-pointer"
                                        : isDark
                                          ? "hover:bg-white/5 cursor-pointer"
                                          : "hover:bg-[#F2F5F8] cursor-pointer"
                                    }`}
                                >
                                  <span className="flex min-w-0 flex-col pr-2">

                                    <span className="text-[10px] font-bold truncate">
                                      {choice.email}
                                    </span>

                                    <span
                                      className={`text-[8.5px] truncate ${isDark
                                        ? "text-slate-400"
                                        : "text-slate-500"
                                        }`}
                                    >
                                      {note}
                                      {dateAdded && ` · Added ${dateAdded}`}
                                    </span>

                                  </span>

                                  {isSelected && (
                                    <Check className="w-3 h-3 shrink-0 text-emerald-500" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sender Name Field */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
                      Sender Name
                    </label>
                    <div
                      className={`w-full h-7 px-3 -mb-2 rounded-xl flex items-center shadow-2xs ${isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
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
                      className={`w-full h-[92px] pl-2.5 pr-1 py-1.5 mt-1 rounded-xl flex items-start shadow-2xs relative ${isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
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
                    <label className="text-[12.5px] mt-1 mb-2 font-bold text-slate-900 dark:text-white">
                      Email Body{' '}
                      <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
                    </label>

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
                        halfWidth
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
                  className={`absolute top-0 left-0 w-[164px] h-[122px] p-3 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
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
                          className={`w-full h-7 px-3 mt-2 rounded-xl flex items-center justify-between cursor-pointer shadow-2xs select-none ${isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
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
                            className={`mt-1 max-h-96 overflow-y-auto rounded-2xl p-1.5 shadow-2xl border flex flex-col gap-1 ${isDark ? 'bg-[#181A20] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
                              }`}
                          >
                            {availableLists.map((item) => {
                              const isSelected = selectedListId === item.id;
                              return (
                                <div
                                  key={item.id}
                                  onClick={() => handleSelectUserList(item.id)}
                                  className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${isSelected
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
                      className={`w-full h-7 px-3 rounded-xl mt-2 flex items-center justify-between cursor-pointer shadow-2xs select-none ${isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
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
                        className={`mt-1 max-h-96 overflow-y-auto rounded-2xl p-2 shadow-2xl border flex flex-col gap-1.5 ${isDark ? 'bg-[#181A20] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
                          }`}
                      >
                        {/* Search Input Filter */}
                        <div className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'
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
                                className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${isSelected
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
                          className={`flex-1 min-w-0 h-7 px-3 rounded-xl text-[10px] font-medium outline-none shadow-2xs placeholder-slate-400 ${isDark ? 'bg-[#15161A] text-white' : 'bg-white text-slate-900'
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
                  <div className={`w-full flex-1 rounded-2xl p-3.5 border transition-all duration-200 flex flex-col justify-between shadow-xs ${isDark ? 'bg-[#15161A] border-white/10 text-white' : 'bg-white border-slate-200/90 text-slate-900'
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
                              <div className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
                                }`}>
                                <span className="text-[9px] font-semibold opacity-85">Total Recipients</span>
                                <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
                                  {activeData?.totalUsers !== undefined ? activeData.totalUsers : (activeData?.users?.length || 0)}
                                </span>
                              </div>

                              <div className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
                                }`}>
                                <span className="text-[9px] font-semibold opacity-85">Aggregated Hook Rate %</span>
                                <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
                                  {listHookRate}
                                </span>
                              </div>

                              <div className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${isDark ? 'bg-[#FFD6DE] text-slate-900' : 'bg-[#FFD6DE] text-slate-900'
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
                      Previous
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

      </div>
    </>
  );
};

export default CampaignEmail;
