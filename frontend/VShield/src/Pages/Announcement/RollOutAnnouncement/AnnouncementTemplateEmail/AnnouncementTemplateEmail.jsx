import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import {
  Check,
  ChevronDown,
  RotateCw,
  Search,
} from "lucide-react";
import { api } from "../../../../services/api";
import { announcementTemplatesLive, useAnnouncementData, userListsLive } from "../../../../services/announcements";
// Templates and user lists from the backend (services/announcements.js),
// kept in objects shaped like the sample files they replace.
const userDLsJson = userListsLive;
const AnnouncamentScenariosJsonData = announcementTemplatesLive;
import { usePeopleSearch } from "../../../../services/people";
import PeopleSearchFooter from "../../../../GlobalComponents/PeopleSearchFooter";
import Toast from "../../../../GlobalComponents/Toast";
import EmailBodyRichTextEditor from "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor";
import { announcementProblem } from "../../../../services/announcementActions";
import { PAGE_SCALE } from '../../../../shared/SharedStyles';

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

const CAMPAIGN_STEPS = [
  {
    id: "details",
    step: 1,
    titleLine1: "Details &",
    titleLine2: "Settings",
    path: "/announcements/details",
  },
  {
    id: "email",
    step: 2,
    titleLine1: "Announcement Email",
    titleLine2: "Campaign",
    path: "/announcements/email",
  },
  {
    id: "review",
    step: 3,
    titleLine1: "Review &",
    titleLine2: "Publish",
    path: "/announcements/review",
  },
];

const CURRENT_STEP_NUMBER = 2; // Step 2: Campaign Email

// Essential Dynamic Email Variables
const FX_PARAMETERS = [
  { label: "@UserName", code: "{{userName}}", desc: "Target user full name" },
  {
    label: "@UserEmailID",
    code: "{{email}}",
    desc: "Target user email address",
  },
  {
    label: "@UserDepartment",
    code: "{{department}}",
    desc: "Target user department",
  },
  {
    label: "@UserCountry",
    code: "{{country}}",
    desc: "Target user work location",
  },
  {
    label: "@PhishLink",
    code: "{{phishLink}}",
    desc: "Simulation trackable landing link",
  },
  {
    label: "@ManagerName",
    code: "{{managerName}}",
    desc: "Target direct reporting manager",
  },
  {
    label: "@EmployeeID",
    code: "{{employeeId}}",
    desc: "Corporate employee badge number",
  },
  {
    label: "@CurrentDate",
    code: "{{currentDate}}",
    desc: "Simulation execution timestamp",
  },
];

const AnnouncementsCampaignEmail = () => {
  // Templates and user lists from the backend (services/announcements.js).
  useAnnouncementData();
  const navigate = useNavigate();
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

  // Read saved draft from prior steps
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

  // Check if originated from "Start Fresh"
  const isStartFresh =
    draft.announcementScenarioId === "start-fresh" ||
    draft.announcementScenarioName === "Start Fresh" ||
    Boolean(draft.isStartFresh);

  // Base L-shape container color
  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";

  // Match scenario from AnnouncamentScenariosJsonData.json based on draft.announcementScenarioId
  const matchedScenario =
    (AnnouncamentScenariosJsonData?.announcement || []).find(
      (s) => s.announcementScenarioId === draft.announcementScenarioId,
    ) || AnnouncamentScenariosJsonData?.announcement?.[0];

  console.log("matchedScenario", matchedScenario);

  // Unique list of sender email choices fetched from ScenariosData.json
  const availableSenderEmails = Array.from(
    new Set(
      (AnnouncamentScenariosJsonData?.announcement || [])
        .map((s) => s.announcementSenderEmailId)
        .filter(Boolean),
    ),
  );

  console.log("availableSenderEmails", availableSenderEmails);

  // User lists from the backend
  const availableLists = [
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
      departmentBreakdown: l.departmentBreakdown || [],
      locationBreakdown: l.locationBreakdown || [],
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
      departmentBreakdown: l.departmentBreakdown || [],
      locationBreakdown: l.locationBreakdown || [],
      users: l.members || [],
    })),
  ];


  // Form Fields Initialization
  const [announcementSenderEmailId, setAnnouncementSenderEmailId] = useState(
    () => {
      if (draft.announcementSenderEmailId !== undefined)
        return draft.announcementSenderEmailId;
      return isStartFresh
        ? ""
        : matchedScenario?.announcementSenderEmailId || "";
    },
  );

  const [announcementSenderName, setAnnouncementSenderName] = useState(() => {
    if (draft.announcementSenderName !== undefined)
      return draft.announcementSenderName;
    return isStartFresh ? "" : matchedScenario?.announcementSenderName || "";
  });

  const [announcementEmailSubject, setAnnouncementEmailSubject] = useState(
    () => {
      if (draft.announcementEmailSubject !== undefined)
        return draft.announcementEmailSubject;
      return isStartFresh
        ? ""
        : matchedScenario?.announcementEmailSubject || "";
    },
  );

  // Rich Text Editor State
  const initialContent = (() => {
    if (draft.announcementEmailBody !== undefined)
      return draft.announcementEmailBody;
    return isStartFresh ? "" : matchedScenario?.announcementEmailBody || "";
  })();

  // The chosen template's email, as it was edited in the template, ready for
  // last-minute changes on the same canvas the template was designed on.
  const [announcementEmailBody, setAnnouncementEmailBody] = useState(initialContent);
  const [showSubjectFxMenu, setShowSubjectFxMenu] = useState(false);

  const subjectInputRef = useRef(null);
  const subjectFxRef = useRef(null);
  const userListDropdownRef = useRef(null);
  const singleUserDropdownRef = useRef(null);

  // Click outside listeners to close menus
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (subjectFxRef.current && !subjectFxRef.current.contains(e.target)) {
        setShowSubjectFxMenu(false);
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
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // User list state: ALWAYS empty selection initially with "Select from dropdown"
  const [selectedListId, setSelectedListId] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isListLoaded, setIsListLoaded] = useState(false);
  const [loadedData, setLoadedData] = useState(null);

  // Single user dropdown state, from the people directory (GET /users)
  const [selectedSingleUser, setSelectedSingleUser] = useState(null);
  const [isSingleUserDropdownOpen, setIsSingleUserDropdownOpen] =
    useState(false);
  const [singleUserSearch, setSingleUserSearch] = useState("");

  const [errorMsg, setErrorMsg] = useState("");

  const currentSelectedList = availableLists.find(
    (l) => l.id === selectedListId,
  );

  // Persist draft updates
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

  // Insert fx parameter into Email Subject at caret position
  const insertFxToSubject = (param) => {
    setShowSubjectFxMenu(false);
    const input = subjectInputRef.current;
    if (input) {
      const start = input.selectionStart ?? announcementEmailSubject.length;
      const end = input.selectionEnd ?? announcementEmailSubject.length;
      const before = announcementEmailSubject.substring(0, start);
      const after = announcementEmailSubject.substring(end);
      const updated = `${before}${param.label} ${after}`;
      setAnnouncementEmailSubject(updated);
      persistChanges({ announcementEmailSubject: updated });
      setTimeout(() => {
        input.focus();
        input.setSelectionRange(
          start + param.label.length + 1,
          start + param.label.length + 1,
        );
      }, 0);
    } else {
      setAnnouncementEmailSubject((prev) => {
        const updated = prev ? `${prev} ${param.label}` : param.label;
        persistChanges({ announcementEmailSubject: updated });
        return updated;
      });
    }
  };

  // Switching user list automatically resets the loaded state
  const handleSelectUserList = (listId) => {
    setSelectedListId(listId);
    setIsDropdownOpen(false);
    setIsListLoaded(false);
    setLoadedData(null);
    setErrorMsg("");
    persistChanges({
      selectedListId: listId,
      isListLoaded: false,
      loadedData: null,
    });
  };

  // Clicking Load loads the chosen list and its members from the backend.
  // The draft kept in this browser holds only the list's summary, never its
  // members' addresses.
  const handleLoadList = async () => {
    if (!currentSelectedList) return;
    setIsListLoaded(true);
    setErrorMsg("");
    persistChanges({
      isListLoaded: true,
      selectedListId: currentSelectedList?.id,
      selectedListName: currentSelectedList?.name,
      loadedData: { ...currentSelectedList, users: [] },
    });
    try {
      const members = await api.userLists.members(currentSelectedList.id);
      setLoadedData({
        ...currentSelectedList,
        users: Array.isArray(members) ? members : currentSelectedList.users || [],
      });
    } catch {
      // Members unavailable: keep the summary the list row already gives.
      setLoadedData(currentSelectedList);
    }
  };

  const handleProceed = () => {
    if (!announcementSenderEmailId.trim()) {
      setErrorMsg("Please specify a Sender Email ID");
      return;
    }
    if (!announcementEmailSubject.trim()) {
      setErrorMsg("Please specify an Email Subject");
      return;
    }
    if (!selectedListId || !isListLoaded) {
      setErrorMsg("Please select and load a Recipient List to proceed");
      return;
    }
    const problem = announcementProblem(announcementEmailBody);
    if (problem) {
      setErrorMsg(problem);
      return;
    }

    const finalHtml = announcementEmailBody;
    persistChanges({
      announcementSenderEmailId: announcementSenderEmailId.trim(),
      announcementSenderName: announcementSenderName.trim(),
      announcementEmailSubject: announcementEmailSubject.trim(),
      announcementEmailBody: finalHtml,
      selectedListId: currentSelectedList?.id || "",
      selectedListName: currentSelectedList?.name || "",
      isListLoaded,
      loadedData,
      selectedSingleUserEmail: selectedSingleUser?.UserEMailID,
    });

    navigate("/announcements/review");
  };

  const handleGoBack = () => {
    const finalHtml = announcementEmailBody;
    persistChanges({
      announcementSenderEmailId: announcementSenderEmailId.trim(),
      announcementSenderName: announcementSenderName.trim(),
      announcementEmailSubject: announcementEmailSubject.trim(),
      announcementEmailBody: finalHtml,
      selectedListId: currentSelectedList?.id || "",
      selectedListName: currentSelectedList?.name || "",
      isListLoaded,
      loadedData,
      selectedSingleUserEmail: selectedSingleUser?.UserEMailID,
    });
    navigate("/announcements/details");
  };

  const stepsList = CAMPAIGN_STEPS || [
    { id: "details", step: 1, titleLine1: "Details &", titleLine2: "Settings" },
    { id: "email", step: 2, titleLine1: "Campaign", titleLine2: "Email" },
    { id: "review", step: 3, titleLine1: "Review &", titleLine2: "Publish" },
  ];

  // 1. Department Breakdown (from the loaded list's members)
  const activeData = loadedData || currentSelectedList;
  const deptList = (() => {
    if (
      activeData?.departmentBreakdown &&
      activeData.departmentBreakdown.length > 0
    ) {
      return activeData.departmentBreakdown.map((d) => ({
        label: d.dept || d.department || "Other",
        count: Number(d.count) || 0,
      }));
    }
    const userList = activeData?.users || [];
    if (userList.length > 0) {
      const counts = {};
      userList.forEach((u) => {
        const dept = u.department || "Other";
        counts[dept] = (counts[dept] || 0) + 1;
      });
      return Object.entries(counts).map(([label, count]) => ({ label, count }));
    }
    return [];
  })();

  // 2. Location Breakdown (from the loaded list's members)
  const locationList = (() => {
    if (
      activeData?.locationBreakdown &&
      activeData.locationBreakdown.length > 0
    ) {
      return activeData.locationBreakdown.map((l) => ({
        label: (l.location || l.name || "Other").toUpperCase(),
        count: Number(l.count) || 0,
      }));
    }
    const userList = activeData?.users || [];
    if (userList.length > 0) {
      const counts = {};
      userList.forEach((u) => {
        const loc = (u.location || u.country || "OTHER").toUpperCase();
        counts[loc] = (counts[loc] || 0) + 1;
      });
      return Object.entries(counts).map(([label, count]) => ({ label, count }));
    }
    return [];
  })();

  const maxDeptCount = Math.max(...deptList.map((d) => d.count), 1);
  const maxLocCount = Math.max(...locationList.map((l) => l.count), 1);

  // The single-user dropdown searches the directory on the server, a page at
  // a time, A to Z by name, and only while it is open.
  const peopleSearch = usePeopleSearch(singleUserSearch, { enabled: isSingleUserDropdownOpen });
  const filteredMasterUsers = peopleSearch.people;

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
          className={`w-full h-[38px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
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
                    isDark ? "bg-white text-black" : "bg-black text-white"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Sender
                      <br />
                      Email Info
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    The details are been already pre-filled through selected
                    scenario template; however, you can still make changes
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

                {/* 🌟 3. Top-Right Arm of L-Shape Container */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1.5 z-10 -ml-2"
                >
                  {/* Sender Email ID Field: Non-typeable Dropdown */}
                  <div className="flex flex-col gap-0.5">
                    <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
                      Sender Email ID
                    </label>
                    <div
                      className={`w-full h-7 px-2.5 mb-2 rounded-xl flex items-center shadow-2xs relative ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <select
                        value={announcementSenderEmailId}
                        onChange={(e) => {
                          const chosen = e.target.value;
                          setAnnouncementSenderEmailId(chosen);
                          setErrorMsg("");
                          const matchingScn = (
                            AnnouncamentScenariosJsonData?.announcement || []
                          ).find((s) => s.announcementSenderEmailId === chosen);
                          if (
                            matchingScn &&
                            matchingScn.announcementSenderName
                          ) {
                            setAnnouncementSenderName(
                              matchingScn.announcementSenderName,
                            );
                            persistChanges({
                              announcementSenderEmailId: chosen,
                              announcementSenderName:
                                matchingScn.announcementSenderName,
                            });
                          } else {
                            persistChanges({
                              announcementSenderEmailId: chosen,
                            });
                          }
                        }}
                        className="w-full bg-transparent text-[10.5px] font-medium outline-none cursor-pointer pr-4 appearance-none"
                      >
                        <option
                          value=""
                          disabled
                          className={
                            isDark
                              ? "bg-[#15161A] text-slate-400"
                              : "bg-white text-slate-400"
                          }
                        >
                          Select from dropdown
                        </option>
                        {availableSenderEmails.map((email) => (
                          <option
                            key={email}
                            value={email}
                            className={
                              isDark
                                ? "bg-[#15161A] text-white"
                                : "bg-white text-slate-900"
                            }
                          >
                            {email}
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
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <input
                        type="text"
                        value={announcementSenderName}
                        onChange={(e) => {
                          setAnnouncementSenderName(e.target.value);
                          persistChanges({
                            announcementSenderName: e.target.value,
                          });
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
                      Email Subject
                    </label>
                    <div
                      className={`w-full h-12 px-2.5 mt-1 rounded-xl flex items-center justify-between shadow-2xs relative ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <input
                        ref={subjectInputRef}
                        type="text"
                        value={announcementEmailSubject}
                        onChange={(e) => {
                          setAnnouncementEmailSubject(e.target.value);
                          setErrorMsg("");
                          persistChanges({
                            announcementEmailSubject: e.target.value,
                          });
                        }}
                        placeholder="Type Here"
                        className="w-full bg-transparent text-[10.5px] font-medium outline-none placeholder-slate-400 pr-2 justify-self-start text-left"
                      />

                      {/* Mini Dropdown for Email Subject "fx" */}
                      <div
                        ref={subjectFxRef}
                        className="relative flex-shrink-0 z-50"
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() =>
                            setShowSubjectFxMenu(!showSubjectFxMenu)
                          }
                          className="px-2 py-0.5 rounded-2xl bg-black dark:bg-white hover:brightness-110 text-white dark:text-black font-mono-tech text-[9px] font-bold shadow-xs flex items-center gap-1 cursor-pointer"
                          title="Add Dynamic Parameter to Subject"
                        >
                          <span>fx</span>
                          <ChevronDown className="w-2.5 h-2.5" />
                        </button>

                        {showSubjectFxMenu && (
                          <div
                            style={{
                              position: "absolute",
                              top: "100%",
                              right: 0,
                              zIndex: 9999,
                            }}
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
                      Email Body
                    </label>

                    <EmailBodyRichTextEditor
                      value={announcementEmailBody}
                      onChange={(html) => {
                        setAnnouncementEmailBody(html);
                        persistChanges({ announcementEmailBody: html });
                      }}
                      placeholder="Type your email body here..."
                      minHeight={200}
                      mode="announcement"
                      previewMeta={{
                        senderName: announcementSenderName,
                        senderEmail: announcementSenderEmailId,
                        subject: announcementEmailSubject,
                      }}
                    />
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
                    isDark
                      ? "bg-[#FFD6DE] text-slate-900"
                      : "bg-[#FFD6DE] text-slate-900"
                  }`}
                >
                  <div>
                    <h3 className="text-[14px] -mt-1 font-voda font-bold tracking-normal leading-tight">
                      Recipients
                      <br />
                      Email IDs
                    </h3>
                  </div>
                  <p className="text-[8.5px] font-medium leading-snug opacity-80 mt-1">
                    Attach the target audience list here. The DLs and bulk files
                    uploaded in User List will be available here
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

                {/* 🌟 3. Top-Right Arm of L-Shape Container */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-[calc(100%-170px)] ml-auto h-[129px] rounded-t-xl px-4 py-2 flex flex-col justify-center gap-1 z-50 -ml-2 relative overflow-visible"
                >
                  {/* Recipient IDs Header & Load Button */}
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
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <span
                        className={`text-[10px] font-medium truncate pr-2 ${!currentSelectedList ? "text-slate-400" : ""}`}
                      >
                        {currentSelectedList?.name || "Select from dropdown"}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                    </div>

                    {isDropdownOpen && (
                      <div
                        style={{
                          position: "absolute",
                          top: "100%",
                          left: 0,
                          right: 0,
                          zIndex: 9999,
                        }}
                        className={`mt-1 max-h-96 overflow-y-auto rounded-2xl p-1.5 shadow-2xl border flex flex-col gap-1 ${
                          isDark
                            ? "bg-[#181A20] border-white/15 text-white"
                            : "bg-white border-slate-200 text-slate-900"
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
                                  ? isDark
                                    ? "bg-white/10"
                                    : "bg-[#EBF1F5]"
                                  : isDark
                                    ? "hover:bg-white/5"
                                    : "hover:bg-[#F2F5F8]"
                              }`}
                            >
                              <div className="flex flex-col text-left pr-2 truncate">
                                <span className="text-[10px] font-bold tracking-tight truncate">
                                  {item.name}
                                </span>
                                {item.subText && (
                                  <span
                                    className={`text-[8.5px] font-mono-tech truncate ${isDark ? "text-slate-400" : "text-slate-500"}`}
                                  >
                                    {item.subText}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-col items-end flex-shrink-0 leading-tight">
                                <span
                                  className={`text-[9.5px] font-mono-tech font-bold ${isDark ? "text-slate-300" : "text-slate-600"}`}
                                >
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

                  {/* Dropdown 2: Single Master User Email Dropdown */}
                  <div ref={singleUserDropdownRef} className="relative z-40">
                    <div
                      onClick={() => {
                        setIsSingleUserDropdownOpen(!isSingleUserDropdownOpen);
                        setIsDropdownOpen(false);
                      }}
                      className={`w-full h-7 px-3 rounded-xl mt-2 flex items-center justify-between cursor-pointer shadow-2xs select-none ${
                        isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                      }`}
                    >
                      <span className="text-[10px] font-medium truncate pr-2">
                        {selectedSingleUser
                          ? selectedSingleUser.UserEMailID
                          : "Add email IDs one by one"}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                    </div>

                    {isSingleUserDropdownOpen && (
                      <div
                        style={{
                          position: "absolute",
                          top: "100%",
                          left: 0,
                          right: 0,
                          zIndex: 9999,
                        }}
                        className={`mt-1 max-h-96 overflow-y-auto rounded-2xl p-2 shadow-2xl border flex flex-col gap-1.5 ${
                          isDark
                            ? "bg-[#181A20] border-white/15 text-white"
                            : "bg-white border-slate-200 text-slate-900"
                        }`}
                      >
                        {/* Search Input Filter */}
                        <div
                          className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                            isDark
                              ? "bg-white/5 border-white/10"
                              : "bg-slate-50 border-slate-200"
                          }`}
                        >
                          <Search className="w-3 h-3 text-slate-400 flex-shrink-0" />
                          <input
                            type="text"
                            value={singleUserSearch}
                            onChange={(e) =>
                              setSingleUserSearch(e.target.value)
                            }
                            placeholder="Search by email, name or department..."
                            className="w-full bg-transparent text-[9.5px] outline-none"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>

                        {/* List of Users */}
                        <div className="flex flex-col gap-1 max-h-80 overflow-y-auto pr-1">
                          {filteredMasterUsers.map((user) => {
                            const isSelected =
                              selectedSingleUser?.UserID === user.UserID;
                            return (
                              <div
                                key={user.UserID}
                                onClick={() => {
                                  setSelectedSingleUser(user);
                                  setIsSingleUserDropdownOpen(false);
                                }}
                                className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                                  isSelected
                                    ? isDark
                                      ? "bg-white/10"
                                      : "bg-[#EBF1F5]"
                                    : isDark
                                      ? "hover:bg-white/5"
                                      : "hover:bg-[#F2F5F8]"
                                }`}
                              >
                                <div className="flex flex-col text-left pr-2 truncate">
                                  <span className="text-[10px] font-bold tracking-tight truncate">
                                    {user.UserEMailID}
                                  </span>
                                  <span
                                    className={`text-[8.5px] truncate ${isDark ? "text-slate-400" : "text-slate-500"}`}
                                  >
                                    {user.UserName}
                                  </span>
                                </div>

                                <div className="flex flex-col items-end flex-shrink-0 leading-tight">
                                  <span
                                    className={`text-[9px] font-semibold ${isDark ? "text-slate-300" : "text-slate-600"}`}
                                  >
                                    {user.Department}
                                  </span>
                                  <div className="flex items-center gap-1 mt-0.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#E60000]" />
                                    <span className="text-[8.5px] font-bold text-slate-900 dark:text-white">
                                      {user["HookRate%"]}%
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
                </div>

                {/* 🌟 4. Continuous Bottom Base */}
                <div
                  style={{ backgroundColor: lCardBg }}
                  className="w-full flex-1 rounded-tl-xl rounded-b-lg p-3 sm:p-4 flex flex-col justify-between gap-2 z-10"
                >
                  {/* White Card Enclosure for Recipient List Details */}
                  <div
                    className={`w-full flex-1 rounded-2xl p-3.5 border transition-all duration-200 flex flex-col justify-between shadow-xs ${
                      isDark
                        ? "bg-[#15161A] border-white/10 text-white"
                        : "bg-white border-slate-200/90 text-slate-900"
                    }`}
                  >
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
                          <div
                            className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${
                              isDark
                                ? "bg-[#FFD6DE] text-slate-900"
                                : "bg-[#FFD6DE] text-slate-900"
                            }`}
                          >
                            <span className="text-[9px] font-semibold opacity-85">
                              Total Recipients
                            </span>
                            <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
                              {activeData?.totalUsers !== undefined
                                ? activeData.totalUsers
                                : activeData?.users?.length || 0}
                            </span>
                          </div>

                          <div
                            className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${
                              isDark
                                ? "bg-[#FFD6DE] text-slate-900"
                                : "bg-[#FFD6DE] text-slate-900"
                            }`}
                          >
                            <span className="text-[9px] font-semibold opacity-85">
                              Aggregated Hook Rate %
                            </span>
                            <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
                              {activeData?.hookRate || "0%"}
                            </span>
                          </div>

                          <div
                            className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center text-center shadow-2xs ${
                              isDark
                                ? "bg-[#FFD6DE] text-slate-900"
                                : "bg-[#FFD6DE] text-slate-900"
                            }`}
                          >
                            <span className="text-[9px] font-semibold opacity-85">
                              Aggregated Report Rate %
                            </span>
                            <span className="text-[18px] font-voda font-bold leading-tight mt-0.5">
                              {activeData?.reportRate || "0%"}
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
                                  const heightPx = Math.max(
                                    16,
                                    Math.round(
                                      (item.count / maxDeptCount) * 65,
                                    ),
                                  );
                                  return (
                                    <div
                                      key={idx}
                                      className="flex flex-col items-center gap-1"
                                    >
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
                                <span className="text-[10px] text-slate-400">
                                  No department data
                                </span>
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
                                  const heightPx = Math.max(
                                    16,
                                    Math.round((item.count / maxLocCount) * 65),
                                  );
                                  return (
                                    <div
                                      key={idx}
                                      className="flex flex-col items-center gap-1"
                                    >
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
                                <span className="text-[10px] text-slate-400">
                                  No location data
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Bottom-Right Aligned Action Buttons */}
                  <div className="flex items-center justify-end gap-2.5 pt-3 -mt-2 -mb-2 border-black/5 dark:border-white/10">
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

export default AnnouncementsCampaignEmail;
