import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

import {
  Check,
  ChevronDown,
  RotateCw,
  Search,
  ArrowDownUp,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
} from "lucide-react";

import { api } from "../../../../services/api";

import {
  noVerifiedSender,
  senderChoices,
  sortByAdded,
} from "../../../../services/campaignSenders";

import {
  announcementTemplatesLive,
  useAnnouncementData,
  userListsLive,
} from "../../../../services/announcements";

import { usePeopleSearch } from "../../../../services/people";
import PeopleSearchFooter from "../../../../GlobalComponents/PeopleSearchFooter";
import Toast from "../../../../GlobalComponents/Toast";
import AnchoredPanel from "../../../../GlobalComponents/AnchoredPanel";
import { SUBJECT_FX } from "../../../../services/simulationPages";

import EmailBodyRichTextEditor from "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor";

import {
  announcementProblem,
  rolloutAckPoints,
  wantsTrainingPath,
} from "../../../../services/announcementActions";

import {
  NO_TRAINING,
  rolloutSteps,
} from "../../../../services/announcementTraining";

import { PAGE_SCALE } from "../../../../shared/SharedStyles";

// ============================================================
// BACKEND DATA
// ============================================================

const userDLsJson = userListsLive;
const AnnouncamentScenariosJsonData = announcementTemplatesLive;

// ============================================================
// SCALE & THEME CONSTANTS
// ============================================================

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

 .rounded-3xl {
   border-radius: ${Math.round(28 * VarOverallRoundednessScale)}px !important;
 }

 .rounded-2xl {
   border-radius: ${Math.round(20 * VarOverallRoundednessScale)}px !important;
 }

 .rounded-xl {
   border-radius: ${Math.round(14 * VarOverallRoundednessScale)}px !important;
 }

 .rounded-lg {
   border-radius: ${Math.round(10 * VarOverallRoundednessScale)}px !important;
 }

 .rounded-md {
   border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important;
 }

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

const CURRENT_STEP_NUMBER = 2;

const FX_PARAMETERS = SUBJECT_FX;

// ============================================================
// MAIN COMPONENT
// ============================================================

const AnnouncementTemplateEmail = () => {
  useAnnouncementData();

  const navigate = useNavigate();

  const userContext = useUserType?.() || {};

  // ============================================================
  // THEME
  // ============================================================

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
      const hasDarkClass =
        document.documentElement.classList.contains("dark");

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

  // ============================================================
  // READ SAVED DRAFT
  // ============================================================

  const [draft] = useState(() => {
    try {
      const stored = localStorage.getItem(
        "voisshield_active_announcement_draft"
      );

      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const isStartFresh =
    draft.announcementScenarioId === "start-fresh" ||
    draft.announcementScenarioName === "Start Fresh" ||
    Boolean(draft.isStartFresh);

  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";

  // ============================================================
  // MATCH ANNOUNCEMENT TEMPLATE
  // ============================================================

  const matchedScenario =
    (AnnouncamentScenariosJsonData?.announcement || []).find(
      (scenario) =>
        scenario.announcementScenarioId ===
        draft.announcementScenarioId
    ) || AnnouncamentScenariosJsonData?.announcement?.[0];

  // ============================================================
  // AVAILABLE USER LISTS
  // ============================================================

  const availableLists = [
    ...(userDLsJson?.savedUserLists || []).map((list) => ({
      id: list.id,
      name: list.name,
      subText: list.dlId || list.description || "",
      type: list.type || "Bulk Upload",
      totalUsers:
        list.totalUsers !== undefined
          ? list.totalUsers
          : list.users
            ? list.users.length
            : 0,
      hookRate: list.aggregatedHookRate || "0%",
      reportRate: list.aggregatedReportRate || "0%",
      departmentBreakdown: list.departmentBreakdown || [],
      locationBreakdown: list.locationBreakdown || [],
      users: list.users || [],
    })),

    ...(userDLsJson?.syncedDistributionLists || []).map(
      (list) => ({
        id: list.dlId,
        name: list.dlName,
        subText: list.dlId || list.description || "",
        type: "Distribution List",
        totalUsers:
          list.totalUsers !== undefined
            ? list.totalUsers
            : list.members
              ? list.members.length
              : 0,
        hookRate: list.aggregatedHookRate || "0%",
        reportRate: list.aggregatedReportRate || "0%",
        departmentBreakdown: list.departmentBreakdown || [],
        locationBreakdown: list.locationBreakdown || [],
        users: list.members || [],
      })
    ),
  ];

  // ============================================================
  // FORM FIELD INITIALIZATION
  // ============================================================

  const [
    announcementSenderEmailId,
    setAnnouncementSenderEmailId,
  ] = useState(() => {
    if (draft.announcementSenderEmailId !== undefined) {
      return draft.announcementSenderEmailId;
    }

    return isStartFresh
      ? ""
      : matchedScenario?.announcementSenderEmailId || "";
  });

  const [
    announcementSenderName,
    setAnnouncementSenderName,
  ] = useState(() => {
    if (draft.announcementSenderName !== undefined) {
      return draft.announcementSenderName;
    }

    return isStartFresh
      ? ""
      : matchedScenario?.announcementSenderName || "";
  });

  const [
    announcementEmailSubject,
    setAnnouncementEmailSubject,
  ] = useState(() => {
    if (draft.announcementEmailSubject !== undefined) {
      return draft.announcementEmailSubject;
    }

    return isStartFresh
      ? ""
      : matchedScenario?.announcementEmailSubject || "";
  });

  const initialContent = (() => {
    if (draft.announcementEmailBody !== undefined) {
      return draft.announcementEmailBody;
    }

    return isStartFresh
      ? ""
      : matchedScenario?.announcementEmailBody || "";
  })();

  const [
    announcementEmailBody,
    setAnnouncementEmailBody,
  ] = useState(initialContent);

  // ============================================================
  // SENDER EMAIL ID DROPDOWN STATE
  // ============================================================

  const senderMenuRef = useRef(null);

  const [showSenderMenu, setShowSenderMenu] = useState(false);

  const [senderSearch, setSenderSearch] = useState("");

  const [senderOrder, setSenderOrder] = useState(null);

  const [senderRows, setSenderRows] = useState(null);

  // ============================================================
  // FETCH SENDER EMAIL IDS FROM API
  // ============================================================

  useEffect(() => {
    let active = true;

    api.senderIdentities
      .list()
      .then((rows) => {
        if (!active) return;

        setSenderRows(Array.isArray(rows) ? rows : []);
      })
      .catch((error) => {
        if (!active) return;

        console.error(
          "Failed to fetch Sender Email IDs:",
          error
        );

        // Fallback to announcement template sender Email IDs
        const bundledEmails = Array.from(
          new Set(
            (
              AnnouncamentScenariosJsonData?.announcement || []
            )
              .map(
                (scenario) =>
                  scenario.announcementSenderEmailId
              )
              .filter(Boolean)
          )
        );

        setSenderRows(
          bundledEmails.map((email) => ({
            email,
          }))
        );
      });

    return () => {
      active = false;
    };
  }, []);

  // ============================================================
  // PREPARE SENDER OPTIONS
  // ============================================================

  const senderOptions = senderChoices(
    senderRows || [],
    announcementSenderEmailId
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

  // ============================================================
  // SENDER SORTING
  // ============================================================

  const nextSenderOrder = {
    null: "newest",
    newest: "oldest",
    oldest: null,
  }[String(senderOrder)];

  const senderOrderTip = {
    null:
      "Sort by date added. Click to show the newest Email IDs first.",
    newest:
      "Sorted by date added, newest first. Click for oldest first.",
    oldest:
      "Sorted by date added, oldest first. Click to go back to A to Z.",
  }[String(senderOrder)];

  // ============================================================
  // FORMAT DATE ADDED
  // ============================================================

  const addedLabel = (choice) => {
    if (Number.isNaN(choice.addedAt)) {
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

  // ============================================================
  // VERIFICATION STATUS
  // ============================================================

  const senderNote = (choice) => {
    return choice.label === choice.email
      ? "Verified"
      : choice.label
        .slice(choice.email.length)
        .trim()
        .replace(/^\(|\)$/g, "");
  };

  // ============================================================
  // CLOSE SENDER DROPDOWN ON OUTSIDE CLICK
  // ============================================================

  useEffect(() => {
    if (!showSenderMenu) return undefined;

    const handleClickOutside = (event) => {
      if (
        senderMenuRef.current &&
        !senderMenuRef.current.contains(event.target)
      ) {
        setShowSenderMenu(false);
      }
    };

    document.addEventListener(
      "mousedown",
      handleClickOutside
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleClickOutside
      );
    };
  }, [showSenderMenu]);

  // ============================================================
  // SUBJECT FX STATE
  // ============================================================

  const [showSubjectFxMenu, setShowSubjectFxMenu] =
    useState(false);

  const subjectInputRef = useRef(null);
  const subjectFxRef = useRef(null);

  const userListDropdownRef = useRef(null);
  const singleUserDropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        subjectFxRef.current &&
        !subjectFxRef.current.contains(event.target)
      ) {
        setShowSubjectFxMenu(false);
      }
    };

    document.addEventListener(
      "mousedown",
      handleClickOutside
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleClickOutside
      );
    };
  }, []);

  // ============================================================
  // USER LIST STATE
  // ============================================================

  const [selectedListId, setSelectedListId] = useState("");

  const [isDropdownOpen, setIsDropdownOpen] =
    useState(false);

  const [isListLoaded, setIsListLoaded] = useState(false);

  const [loadedData, setLoadedData] = useState(null);

  // ============================================================
  // SINGLE USER DROPDOWN STATE
  // ============================================================

  const [
    selectedSingleUser,
    setSelectedSingleUser,
  ] = useState(null);

  const [
    isSingleUserDropdownOpen,
    setIsSingleUserDropdownOpen,
  ] = useState(false);

  const [
    singleUserSearch,
    setSingleUserSearch,
  ] = useState("");

  const [errorMsg, setErrorMsg] = useState("");

  const currentSelectedList = availableLists.find(
    (list) => list.id === selectedListId
  );

  // ============================================================
  // PERSIST DRAFT CHANGES
  // ============================================================

  const persistChanges = (fields) => {
    try {
      const current = localStorage.getItem(
        "voisshield_active_announcement_draft"
      );

      const updated = {
        ...(current ? JSON.parse(current) : {}),
        ...fields,
      };

      localStorage.setItem(
        "voisshield_active_announcement_draft",
        JSON.stringify(updated)
      );
    } catch (error) {
      console.error(error);
    }
  };

  // ============================================================
  // HANDLE SENDER EMAIL ID CHANGE
  // ============================================================

  const handleAnnouncementSenderChange = (chosenEmail) => {
    setAnnouncementSenderEmailId(chosenEmail);

    if (chosenEmail) {
      setErrorMsg("");
    }

    // Find matching announcement template
    const matchingScenario = (
      AnnouncamentScenariosJsonData?.announcement || []
    ).find(
      (scenario) =>
        scenario.announcementSenderEmailId?.toLowerCase() ===
        chosenEmail.toLowerCase()
    );

    const updatedFields = {
      announcementSenderEmailId: chosenEmail,
    };

    // Populate Sender Name if matching template exists
    if (matchingScenario?.announcementSenderName) {
      setAnnouncementSenderName(
        matchingScenario.announcementSenderName
      );

      updatedFields.announcementSenderName =
        matchingScenario.announcementSenderName;
    }

    // Save changes
    persistChanges(updatedFields);

    // Close dropdown
    setShowSenderMenu(false);

    // Reset search
    setSenderSearch("");
  };

  // ============================================================
  // INSERT FX INTO EMAIL SUBJECT
  // ============================================================

  const insertFxToSubject = (param) => {
    setShowSubjectFxMenu(false);

    const input = subjectInputRef.current;

    if (input) {
      const start =
        input.selectionStart ??
        announcementEmailSubject.length;

      const end =
        input.selectionEnd ??
        announcementEmailSubject.length;

      const before =
        announcementEmailSubject.substring(0, start);

      const after =
        announcementEmailSubject.substring(end);

      const updated = `${before}${param.label} ${after}`;

      setAnnouncementEmailSubject(updated);

      persistChanges({
        announcementEmailSubject: updated,
      });

      setTimeout(() => {
        input.focus();

        const newPosition =
          start + param.label.length + 1;

        input.setSelectionRange(
          newPosition,
          newPosition
        );
      }, 0);
    } else {
      setAnnouncementEmailSubject((previous) => {
        const updated = previous
          ? `${previous} ${param.label}`
          : param.label;

        persistChanges({
          announcementEmailSubject: updated,
        });

        return updated;
      });
    }
  };

  // ============================================================
  // SELECT USER LIST
  // ============================================================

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

  // ============================================================
  // LOAD USER LIST
  // ============================================================

  const handleLoadList = async () => {
    if (!currentSelectedList) return;

    setIsListLoaded(true);
    setErrorMsg("");

    persistChanges({
      isListLoaded: true,
      selectedListId: currentSelectedList?.id,
      selectedListName: currentSelectedList?.name,
      loadedData: {
        ...currentSelectedList,
        users: [],
      },
    });

    try {
      const members = await api.userLists.members(
        currentSelectedList.id,
        {
          max: 1000,
        }
      );

      setLoadedData({
        ...currentSelectedList,
        users: Array.isArray(members)
          ? members
          : currentSelectedList.users || [],
      });
    } catch {
      setLoadedData(currentSelectedList);
    }
  };

  // ============================================================
  // NEXT BUTTON
  // ============================================================

  const handleProceed = () => {
    if (!announcementSenderEmailId.trim()) {
      setErrorMsg("Please specify a Sender Email ID");
      return;
    }

    if (!announcementSenderName.trim()) {
      setErrorMsg("Please specify a Sender Name");
      return;
    }

    if (!announcementEmailSubject.trim()) {
      setErrorMsg("Please specify an Email Subject");
      return;
    }

    if (!selectedListId || !isListLoaded) {
      setErrorMsg(
        "Please select and load a Recipient List to proceed"
      );
      return;
    }

    const problem = announcementProblem(
      announcementEmailBody
    );

    if (problem) {
      setErrorMsg(problem);
      return;
    }

    const finalHtml = announcementEmailBody;

    const needsTraining =
      wantsTrainingPath(finalHtml);

    persistChanges({
      announcementSenderEmailId:
        announcementSenderEmailId.trim(),

      announcementSenderName:
        announcementSenderName.trim(),

      announcementEmailSubject:
        announcementEmailSubject.trim(),

      announcementEmailBody: finalHtml,

      selectedListId:
        currentSelectedList?.id || "",

      selectedListName:
        currentSelectedList?.name || "",

      isListLoaded,
      loadedData,

      selectedSingleUserEmail:
        selectedSingleUser?.UserEMailID,

      announcementAcknowledged:
        rolloutAckPoints(
          finalHtml,
          draft.announcementAcknowledged
        ),

      ...(needsTraining ? {} : NO_TRAINING),
    });

    navigate(
      needsTraining
        ? "/announcements/training"
        : "/announcements/review"
    );
  };

  // ============================================================
  // BACK BUTTON
  // ============================================================

  const handleGoBack = () => {
    const finalHtml = announcementEmailBody;

    persistChanges({
      announcementSenderEmailId:
        announcementSenderEmailId.trim(),

      announcementSenderName:
        announcementSenderName.trim(),

      announcementEmailSubject:
        announcementEmailSubject.trim(),

      announcementEmailBody: finalHtml,

      selectedListId:
        currentSelectedList?.id || "",

      selectedListName:
        currentSelectedList?.name || "",

      isListLoaded,
      loadedData,

      selectedSingleUserEmail:
        selectedSingleUser?.UserEMailID,
    });

    navigate("/announcements/details");
  };

  // ============================================================
  // STEPPER
  // ============================================================

  const stepsList = rolloutSteps(
    wantsTrainingPath(announcementEmailBody)
  );

  // ============================================================
  // DEPARTMENT BREAKDOWN
  // ============================================================

  const activeData = loadedData || currentSelectedList;

  const deptList = (() => {
    if (
      activeData?.departmentBreakdown &&
      activeData.departmentBreakdown.length > 0
    ) {
      return activeData.departmentBreakdown.map(
        (department) => ({
          label:
            department.dept ||
            department.department ||
            "Other",

          count: Number(department.count) || 0,
        })
      );
    }

    const userList = activeData?.users || [];

    if (userList.length > 0) {
      const counts = {};

      userList.forEach((user) => {
        const department =
          user.department || "Other";

        counts[department] =
          (counts[department] || 0) + 1;
      });

      return Object.entries(counts).map(
        ([label, count]) => ({
          label,
          count,
        })
      );
    }

    return [];
  })();

  // ============================================================
  // LOCATION BREAKDOWN
  // ============================================================

  const locationList = (() => {
    if (
      activeData?.locationBreakdown &&
      activeData.locationBreakdown.length > 0
    ) {
      return activeData.locationBreakdown.map(
        (location) => ({
          label: (
            location.location ||
            location.name ||
            "Other"
          ).toUpperCase(),

          count: Number(location.count) || 0,
        })
      );
    }

    const userList = activeData?.users || [];

    if (userList.length > 0) {
      const counts = {};

      userList.forEach((user) => {
        const location = (
          user.location ||
          user.country ||
          "OTHER"
        ).toUpperCase();

        counts[location] =
          (counts[location] || 0) + 1;
      });

      return Object.entries(counts).map(
        ([label, count]) => ({
          label,
          count,
        })
      );
    }

    return [];
  })();

  const maxDeptCount = Math.max(
    ...deptList.map((department) => department.count),
    1
  );

  const maxLocCount = Math.max(
    ...locationList.map((location) => location.count),
    1
  );

  // ============================================================
  // PEOPLE SEARCH
  // ============================================================

  const peopleSearch = usePeopleSearch(
    singleUserSearch,
    {
      enabled: isSingleUserDropdownOpen,
    }
  );

  const filteredMasterUsers = peopleSearch.people;

  // ============================================================
  // JSX
  // ============================================================

  return (
    <>
      <style
        dangerouslySetInnerHTML={{
          __html: VODAFONE_FONT_STYLE,
        }}
      />

      {/* SCREEN SHELL */}

      <div
        style={{ zoom: PAGE_SCALE }}
        className="
          w-full
          max-w-[2560px]
          mx-auto
          p-3
          sm:p-3.5
          -mt-2
          select-none
          font-sans
          flex
          flex-col
          gap-2.5
          h-full
          overflow-hidden
        "
      >
        {/* ==================================================
            TOP HEADER
        ================================================== */}

        <div
          className={`
            w-full
            h-[38px]
            py-2.5
            px-6
            -mt-2
            rounded-2xl
            border
            flex
            items-center
            justify-between
            flex-shrink-0
            transition-colors
            duration-300
            shadow-sm
            ${isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
            }
          `}
        >
          <div className="flex items-center gap-3">
            <h1
              className="
                text-[14px]
                font-voda
                font-bold
                tracking-tight
                text-white
                dark:text-black
                uppercase
              "
            >
              ROLLOUT NEW ANNOUNCEMENT
            </h1>
          </div>

          <div className="text-[13px] font-voda font-bold text-white/85 dark:text-black/85" />
        </div>

        {/* ==================================================
            MAIN CONTAINER
        ================================================== */}

        <div
          className={`
            w-full
            flex-1
            min-h-0
            rounded-2xl
            border
            flex
            flex-col
            justify-between
            overflow-hidden
            shadow-xs
            relative
            ${isDark
              ? "bg-[#0F1015] border-white/10"
              : "bg-white border-slate-200"
            }
          `}
        >
          {/* ==================================================
              STEPPER
          ================================================== */}

          <div
            className={`
              w-full
              h-12
              flex
              items-stretch
              flex-shrink-0
              select-none
              pointer-events-none
              cursor-default
              ${isDark
                ? "border-white/10 bg-[#12141A]"
                : "border-slate-200/90 bg-white"
              }
            `}
          >
            {stepsList.map((step) => {
              const isCompleted =
                step.step < CURRENT_STEP_NUMBER;

              const isCurrent =
                step.step === CURRENT_STEP_NUMBER;

              const isFilled =
                step.step <= CURRENT_STEP_NUMBER;

              return (
                <div
                  key={step.id}
                  className={`
                    flex-1
                    flex
                    items-center
                    justify-center
                    gap-2.5
                    px-4
                    h-full
                    transition-colors
                    duration-200
                    select-none
                    ${isFilled
                      ? "bg-black dark:bg-white text-white dark:text-black"
                      : "bg-transparent"
                    }
                  `}
                >
                  {/* Step Icon */}

                  {isCompleted ? (
                    <div
                      className="
                        w-6
                        h-6
                        rounded-full
                        bg-[#8ED973]
                        dark:bg-[#74D054]
                        text-white
                        flex
                        items-center
                        justify-center
                        flex-shrink-0
                        shadow-2xs
                      "
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  ) : isCurrent ? (
                    <div
                      className="
                        w-6
                        h-6
                        rounded-full
                        bg-white
                        dark:bg-black
                        text-black
                        dark:text-white
                        font-bold
                        flex
                        items-center
                        justify-center
                        text-[11px]
                        flex-shrink-0
                        shadow-2xs
                      "
                    >
                      {step.step}
                    </div>
                  ) : (
                    <div
                      className={`
                        w-6
                        h-6
                        rounded-full
                        flex
                        items-center
                        justify-center
                        text-[11px]
                        font-bold
                        flex-shrink-0
                        ${isDark
                          ? "bg-white text-black"
                          : "bg-black text-white"
                        }
                      `}
                    >
                      {step.step}
                    </div>
                  )}

                  {/* Step Label */}

                  <div
                    className={`
                      flex
                      flex-col
                      text-left
                      leading-tight
                      text-[11.5px]
                      font-bold
                      ${isCompleted
                        ? "text-[#8ED973] dark:text-[#74D054]"
                        : isCurrent
                          ? "text-white dark:text-black"
                          : isDark
                            ? "text-white opacity-85"
                            : "text-slate-900 opacity-85"
                      }
                    `}
                  >
                    <span>{step.titleLine1}</span>
                    <span>{step.titleLine2}</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* ==================================================
              MAIN WORKSPACE
          ================================================== */}

          <div
            className="
              flex-1
              min-h-0
              overflow-hidden
              p-3.5
              sm:p-4
              flex
              flex-col
              justify-between
              gap-3
            "
          >
            <div
              className="
                grid
                grid-cols-1
                lg:grid-cols-2
                gap-4
                items-stretch
                flex-1
                min-h-0
              "
            >
              {/* ==============================================
                  LEFT COLUMN
                  SENDER EMAIL INFO
              ============================================== */}

              <div className="relative flex flex-col h-full min-h-0">
                {/* LEFT CAPSULE */}

                <div
                  className={`
                    absolute
                    top-0
                    left-0
                    w-[164px]
                    h-[122px]
                    p-3
                    rounded-2xl
                    flex
                    flex-col
                    justify-between
                    shadow-xs
                    z-20
                    ${isDark
                      ? "bg-white text-black"
                      : "bg-black text-white"
                    }
                  `}
                >
                  <div>
                    <h3
                      className="
                        text-[14px]
                        -mt-1
                        font-voda
                        font-bold
                        tracking-normal
                        leading-tight
                      "
                    >
                      Sender
                      <br />
                      Email Info
                    </h3>
                  </div>

                  <p
                    className="
                      text-[8.5px]
                      font-medium
                      leading-snug
                      opacity-80
                      mt-1
                    "
                  >
                    The details are been already pre-filled
                    through selected scenario template;
                    however, you can still make changes
                  </p>
                </div>

                {/* CONCAVE CORNER */}

                <div
                  className="
                    absolute
                    top-[114px]
                    left-[154px]
                    w-4
                    h-4
                    pointer-events-none
                    z-20
                    overflow-hidden
                  "
                >
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 16 16"
                    fill="none"
                  >
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* TOP RIGHT ARM */}

                <div
                  style={{
                    backgroundColor: lCardBg,
                  }}
                  className={`
    relative
    w-[calc(100%-170px)]
    ml-auto
    h-[129px]
    rounded-t-xl
    px-4
    py-3
    flex
    flex-col
    justify-center
    gap-2.5
    overflow-visible
    ${showSenderMenu ? "z-[100]" : "z-10"}
    -ml-2
  `}
                >
                  {/* ==========================================
                      SENDER EMAIL ID DROPDOWN
                  ========================================== */}

                  <div className="flex flex-col gap-1.5">
                    <label
                      className="
                        text-[12.5px]
                        font-bold
                        text-slate-900
                        dark:text-white
                        leading-none
                      "
                    >
                      Sender Email ID{" "}
                      <span
                        className="
                          text-[#FF6B6B]
                          dark:text-[#FFA8A8]
                          font-bold
                        "
                      >
                        *
                      </span>
                    </label>

                    <div
                      ref={senderMenuRef}
                      className="relative z-40"
                    >
                      {/* SELECTED EMAIL BUTTON */}

                      <button
                        type="button"
                        aria-haspopup="listbox"
                        aria-expanded={showSenderMenu}
                        onClick={() => {
                          setShowSenderMenu(
                            (open) => !open
                          );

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
                          className={`
                            text-[10.5px]
                            font-medium
                            truncate
                            pr-2
                            ${announcementSenderEmailId
                              ? ""
                              : "text-slate-400"
                            }
                          `}
                        >
                          {announcementSenderEmailId ||
                            "Select from dropdown"}
                        </span>

                        <ChevronDown
                          className="
                            w-3.5
                            h-3.5
                            text-slate-400
                            flex-shrink-0
                          "
                        />
                      </button>

                      {/* DROPDOWN PANEL */}

                      {showSenderMenu && (
                        <div
                          role="listbox"
                          aria-label="Sender Email ID"
                          style={{
                            position: "absolute",
                            top: "100%",
                            left: 0,
                            right: 0,
                            zIndex: 9999,
                          }}
                          className={`
                            mt-1
                            rounded-2xl
                            p-2
                            shadow-2xl
                            border
                            flex
                            flex-col
                            gap-1.5
                            ${isDark
                              ? "bg-[#181A20] border-white/15 text-white"
                              : "bg-white border-slate-200 text-slate-900"
                            }
                          `}
                        >
                          {/* SEARCH AND SORT */}

                          <div
                            className={`
                              px-2.5
                              py-1
                              rounded-lg
                              border
                              flex
                              items-center
                              gap-1.5
                              ${isDark
                                ? "bg-white/5 border-white/10"
                                : "bg-slate-50 border-slate-200"
                              }
                            `}
                          >
                            <Search
                              className="
                                w-3
                                h-3
                                text-slate-400
                                flex-shrink-0
                              "
                            />

                            <input
                              type="text"
                              autoFocus
                              value={senderSearch}
                              onChange={(event) =>
                                setSenderSearch(
                                  event.target.value
                                )
                              }
                              onKeyDown={(event) => {
                                if (
                                  event.key === "Escape"
                                ) {
                                  setShowSenderMenu(false);
                                }
                              }}
                              placeholder="Filter by email ID..."
                              aria-label="Filter email IDs"
                              className="
                                w-full
                                bg-transparent
                                text-[9.5px]
                                outline-none
                              "
                            />

                            {/* SORT BUTTON */}

                            <span className="group relative flex-shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  setSenderOrder(
                                    nextSenderOrder
                                  )
                                }
                                aria-label={
                                  senderOrderTip
                                }
                                className={`
                                  flex
                                  h-4
                                  w-4
                                  items-center
                                  justify-center
                                  rounded
                                  cursor-pointer
                                  transition-colors
                                  ${senderOrder
                                    ? "text-[#2563EB] bg-[#2563EB]/10"
                                    : isDark
                                      ? "text-slate-400 hover:text-white hover:bg-white/10"
                                      : "text-slate-400 hover:text-slate-700 hover:bg-slate-200"
                                  }
                                `}
                              >
                                {senderOrder ===
                                  "newest" ? (
                                  <ArrowDownWideNarrow className="h-3 w-3" />
                                ) : senderOrder ===
                                  "oldest" ? (
                                  <ArrowUpNarrowWide className="h-3 w-3" />
                                ) : (
                                  <ArrowDownUp className="h-3 w-3" />
                                )}
                              </button>

                              {/* SORT TOOLTIP */}

                              <span
                                role="tooltip"
                                className="
                                  pointer-events-none
                                  absolute
                                  right-0
                                  top-full
                                  z-10
                                  mt-1.5
                                  w-44
                                  rounded-lg
                                  bg-[#1A1C23]
                                  px-2
                                  py-1.5
                                  text-[8.5px]
                                  font-medium
                                  leading-snug
                                  text-white
                                  opacity-0
                                  shadow-xl
                                  transition-opacity
                                  group-hover:opacity-100
                                "
                              >
                                {senderOrderTip}
                              </span>
                            </span>
                          </div>

                          {/* EMAIL ID OPTIONS */}

                          <div
                            className="
                              flex
                              flex-col
                              gap-1
                              max-h-60
                              overflow-y-auto
                              pr-1
                            "
                          >
                            {/* LOADING */}

                            {senderRows === null && (
                              <span
                                className="
                                  p-2
                                  text-[9.5px]
                                  text-slate-400
                                "
                              >
                                Loading Email IDs...
                              </span>
                            )}

                            {/* NO VERIFIED SENDERS */}

                            {senderRows !== null &&
                              noVerifiedSender(
                                senderOptions
                              ) && (
                                <span
                                  className="
                                    p-2
                                    text-[9.5px]
                                    text-slate-400
                                  "
                                >
                                  No verified Email IDs
                                  yet: add one on Email IDs
                                  &amp; Domains.
                                </span>
                              )}

                            {/* NO SEARCH RESULTS */}

                            {senderRows !== null &&
                              senderOptions.length > 0 &&
                              shownSenders.length ===
                              0 && (
                                <span
                                  className="
                                    p-2
                                    text-[9.5px]
                                    text-slate-400
                                  "
                                >
                                  No Email ID matches "
                                  {senderSearch.trim()}".
                                </span>
                              )}

                            {/* SENDER EMAIL ROWS */}

                            {shownSenders.map(
                              (choice) => {
                                const isSelected =
                                  choice.email.toLowerCase() ===
                                  String(
                                    announcementSenderEmailId ||
                                    ""
                                  ).toLowerCase();

                                const note =
                                  senderNote(choice);

                                return (
                                  <button
                                    key={choice.email}
                                    type="button"
                                    role="option"
                                    aria-selected={
                                      isSelected
                                    }
                                    disabled={
                                      !choice.selectable
                                    }
                                    data-sender-choice={
                                      choice.selectable
                                        ? "verified"
                                        : "unverified"
                                    }
                                    onClick={() => {
                                      handleAnnouncementSenderChange(
                                        choice.email
                                      );
                                    }}
                                    title={
                                      choice.selectable
                                        ? choice.email
                                        : `${choice.email}: ${note}. Verify it on Email IDs & Domains first.`
                                    }
                                    className={`
                                      p-2
                                      rounded-xl
                                      flex
                                      items-center
                                      justify-between
                                      gap-2
                                      text-left
                                      transition-all
                                      ${!choice.selectable
                                        ? "opacity-45 cursor-not-allowed"
                                        : isSelected
                                          ? isDark
                                            ? "bg-white/10 cursor-pointer"
                                            : "bg-[#EBF1F5] cursor-pointer"
                                          : isDark
                                            ? "hover:bg-white/5 cursor-pointer"
                                            : "hover:bg-[#F2F5F8] cursor-pointer"
                                      }
                                    `}
                                  >
                                    <span
                                      className="
                                        flex
                                        min-w-0
                                        flex-col
                                        pr-2
                                      "
                                    >
                                      <span
                                        className="
                                          text-[10px]
                                          font-bold
                                          tracking-tight
                                          truncate
                                        "
                                      >
                                        {choice.email}
                                      </span>

                                      <span
                                        className={`
                                          text-[8.5px]
                                          truncate
                                          ${isDark
                                            ? "text-slate-400"
                                            : "text-slate-500"
                                          }
                                        `}
                                      >
                                        {note}

                                        {addedLabel(
                                          choice
                                        ) &&
                                          ` · Added ${addedLabel(
                                            choice
                                          )}`}
                                      </span>
                                    </span>

                                    {isSelected && (
                                      <Check
                                        className="
                                          w-3
                                          h-3
                                          flex-shrink-0
                                          text-emerald-500
                                        "
                                      />
                                    )}
                                  </button>
                                );
                              }
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ==========================================
                      SENDER NAME
                  ========================================== */}

                  <div className="flex flex-col gap-1.5">
                    <label
                      className="
                        text-[12.5px]
                        font-bold
                        text-slate-900
                        dark:text-white
                        leading-none
                      "
                    >
                      Sender Name{" "}
                      <span
                        className="
                          text-[#FF6B6B]
                          dark:text-[#FFA8A8]
                          font-bold
                        "
                      >
                        *
                      </span>
                    </label>

                    <div
                      className={`
                        w-full
                        h-7
                        px-3
                        rounded-xl
                        flex
                        items-center
                        shadow-2xs
                        ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                        }
                      `}
                    >
                      <input
                        type="text"
                        value={
                          announcementSenderName
                        }
                        onChange={(event) => {
                          setAnnouncementSenderName(
                            event.target.value
                          );

                          setErrorMsg("");

                          persistChanges({
                            announcementSenderName:
                              event.target.value,
                          });
                        }}
                        aria-label="Sender Name"
                        placeholder="Type Here"
                        className="
                          w-full
                          bg-transparent
                          text-[10.5px]
                          font-medium
                          outline-none
                          placeholder-slate-400
                        "
                      />
                    </div>
                  </div>
                </div>

                {/* ==============================================
                    BOTTOM BASE
                ============================================== */}

                <div
                  style={{
                    backgroundColor: lCardBg,
                  }}
                  className="
                    w-full
                    flex-1
                    min-h-0
                    rounded-tl-xl
                    rounded-b-lg
                    p-3
                    sm:p-4
                    flex
                    flex-col
                    gap-1.5

                  "
                >
                  {/* EMAIL SUBJECT */}

                  <div className="flex flex-col gap-0.5">
                    <label
                      className="
                        text-[12.5px]
                        font-bold
                        text-slate-900
                        dark:text-white
                        self-start
                        text-left
                      "
                    >
                      Email Subject{" "}
                      <span
                        className="
                          text-[#FF6B6B]
                          dark:text-[#FFA8A8]
                          font-bold
                        "
                      >
                        *
                      </span>
                    </label>

                    <div
                      className={`
                        w-full
                        h-[60px]
                        flex-shrink-0
                        pl-2.5
                        pr-1
                        py-1.5
                        mt-1.5
                        rounded-xl
                        flex
                        items-start
                        shadow-2xs
                        relative
                        ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                        }
                      `}
                    >
                      <textarea
                        ref={subjectInputRef}
                        rows={3}
                        value={
                          announcementEmailSubject
                        }
                        onChange={(event) => {
                          const subject =
                            event.target.value.replace(
                              /[\r\n]+/g,
                              " "
                            );

                          setAnnouncementEmailSubject(
                            subject
                          );

                          setErrorMsg("");

                          persistChanges({
                            announcementEmailSubject:
                              subject,
                          });
                        }}
                        onKeyDown={(event) => {
                          if (
                            event.key === "Enter"
                          ) {
                            event.preventDefault();
                          }
                        }}
                        placeholder="Type Here"
                        className="
                          vshield-canvas-scroll
                          w-full
                          h-full
                          min-h-[3lh]
                          resize-none
                          overflow-y-auto
                          bg-transparent
                          text-[10.5px]
                          leading-[15px]
                          font-medium
                          text-left
                          align-top
                          outline-none
                          placeholder-slate-400
                          pr-14
                        "
                      />

                      {/* SUBJECT FX */}

                      <div
                        ref={subjectFxRef}
                        className="
                          absolute
                          right-3
                          top-1.5

                        "
                      >
                        <button
                          type="button"
                          onMouseDown={(event) =>
                            event.preventDefault()
                          }
                          onClick={() =>
                            setShowSubjectFxMenu(
                              !showSubjectFxMenu
                            )
                          }
                          className="
                            px-2
                            py-0.5
                            rounded-2xl
                            bg-black
                            dark:bg-white
                            hover:brightness-110
                            text-white
                            dark:text-black
                            font-mono-tech
                            text-[9px]
                            font-bold
                            shadow-xs
                            flex
                            items-center
                            gap-1
                            cursor-pointer
                          "
                          title="Add Dynamic Parameter to Subject"
                        >
                          <span>fx</span>

                          <ChevronDown className="w-2.5 h-2.5" />
                        </button>

                        {showSubjectFxMenu && (
                          <div
                            style={{
                              position:
                                "absolute",
                              top: "100%",
                              right: 0,
                              zIndex: 9999,
                            }}
                            className="
                              mt-1
                              w-48
                              max-h-52
                              overflow-y-auto
                              rounded-xl
                              bg-[#1A1C23]
                              border
                              border-white/20
                              p-1
                              shadow-2xl
                              flex
                              flex-col
                              gap-1
                              text-left
                            "
                          >
                            <span
                              className="
                                text-[8px]
                                font-mono-tech
                                uppercase
                                text-slate-400
                                px-2
                                py-0.5
                                font-bold
                              "
                            >
                              Insert Into Subject
                            </span>

                            {FX_PARAMETERS.map(
                              (fx) => (
                                <button
                                  key={fx.label}
                                  type="button"
                                  onMouseDown={(
                                    event
                                  ) =>
                                    event.preventDefault()
                                  }
                                  onClick={() =>
                                    insertFxToSubject(
                                      fx
                                    )
                                  }
                                  className="
                                    p-1
                                    px-2
                                    rounded-lg
                                    hover:bg-white/10
                                    text-left
                                    flex
                                    items-center
                                    justify-between
                                    cursor-pointer
                                    transition-colors
                                  "
                                >
                                  <span
                                    className="
                                      text-[9.5px]
                                      font-mono-tech
                                      font-bold
                                      text-[#FF8595]
                                    "
                                  >
                                    {fx.label}
                                  </span>

                                  <span
                                    className="
                                      text-[8px]
                                      text-slate-400
                                      truncate
                                      max-w-[80px]
                                    "
                                  >
                                    {fx.desc}
                                  </span>
                                </button>
                              )
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* EMAIL BODY */}

                  <div
                    className="
                      flex
                      flex-col
                      gap-0.5
                      flex-1
                      min-h-0
                    "
                  >
                    <label
                      className="
                        text-[12.5px]
                        mt-2
                        mb-1.5
                        font-bold
                        text-slate-900
                        dark:text-white
                      "
                    >
                      Email Body
                    </label>

                    <EmailBodyRichTextEditor
                      value={
                        announcementEmailBody
                      }
                      onChange={(html) => {
                        setAnnouncementEmailBody(
                          html
                        );

                        persistChanges({
                          announcementEmailBody:
                            html,
                        });
                      }}
                      placeholder="Type your email body here..."
                      minHeight={200}
                      mode="announcement"
                      halfWidth
                      previewMeta={{
                        senderName:
                          announcementSenderName,
                        senderEmail:
                          announcementSenderEmailId,
                        subject:
                          announcementEmailSubject,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* ==============================================
                  RIGHT COLUMN
                  RECIPIENTS
              ============================================== */}

              <div className="relative flex flex-col h-full min-h-0">
                {/* RECIPIENTS CAPSULE */}

                <div
                  className="
                    absolute
                    top-0
                    left-0
                    w-[164px]
                    h-[122px]
                    p-3
                    rounded-2xl
                    flex
                    flex-col
                    justify-between
                    shadow-xs
                    z-20
                    bg-[#FFD6DE]
                    text-slate-900
                  "
                >
                  <div>
                    <h3
                      className="
                        text-[14px]
                        -mt-1
                        font-voda
                        font-bold
                        tracking-normal
                        leading-tight
                      "
                    >
                      Recipients
                      <br />
                      Email IDs
                    </h3>
                  </div>

                  <p
                    className="
                      text-[8.5px]
                      font-medium
                      leading-snug
                      opacity-80
                      mt-1
                    "
                  >
                    Attach the target audience list
                    here. The DLs and bulk files
                    uploaded in User List will be
                    available here
                  </p>
                </div>

                {/* CONCAVE CORNER */}

                <div
                  className="
                    absolute
                    top-[114px]
                    left-[154px]
                    w-4
                    h-4
                    pointer-events-none
                    z-20
                    overflow-hidden
                  "
                >
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 16 16"
                    fill="none"
                  >
                    <path
                      d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z"
                      fill={lCardBg}
                    />
                  </svg>
                </div>

                {/* RECIPIENTS TOP ARM */}

                <div
                  style={{
                    backgroundColor: lCardBg,
                  }}
                  className="
                    w-[calc(100%-170px)]
                    ml-auto
                    h-[129px]
                    rounded-t-xl
                    px-4
                    py-3
                    flex
                    flex-col
                    justify-center
                    gap-1.5
                    z-50
                    -ml-2
                    relative
                    overflow-visible
                  "
                >
                  {/* RECIPIENT HEADER */}

                  <div className="flex items-center justify-between">
                    <label
                      className="
                        text-[12.5px]
                        font-bold
                        text-slate-900
                        dark:text-white
                        leading-none
                      "
                    >
                      Recipient Ids{" "}
                      <span
                        className="
                          text-[#FF6B6B]
                          dark:text-[#FFA8A8]
                          font-bold
                        "
                      >
                        *
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={handleLoadList}
                      className="
                        inline-flex
                        items-center
                        gap-1
                        px-2.5
                        py-0.5
                        rounded-full
                        bg-black
                        dark:bg-white
                        hover:bg-black/80
                        dark:hover:bg-white/80
                        text-white
                        dark:text-black
                        text-[9px]
                        font-bold
                        transition-all
                        cursor-pointer
                        shadow-2xs
                        active:scale-95
                      "
                    >
                      <span>Load</span>

                      <RotateCw className="w-2.5 h-2.5" />
                    </button>
                  </div>

                  {/* USER LIST DROPDOWN */}

                  <div
                    ref={userListDropdownRef}
                    className="relative"
                  >
                    <div
                      onClick={() => {
                        setIsDropdownOpen(
                          !isDropdownOpen
                        );

                        setIsSingleUserDropdownOpen(
                          false
                        );
                      }}
                      className={`
                        w-full
                        h-7
                        px-3
                        rounded-xl
                        flex
                        items-center
                        justify-between
                        cursor-pointer
                        shadow-2xs
                        select-none
                        ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                        }
                      `}
                    >
                      <span
                        className={`
                          text-[10px]
                          font-medium
                          truncate
                          pr-2
                          ${!currentSelectedList
                            ? "text-slate-400"
                            : ""
                          }
                        `}
                      >
                        {currentSelectedList?.name ||
                          "Select from dropdown"}
                      </span>

                      <ChevronDown
                        className="
                          w-3.5
                          h-3.5
                          text-slate-500
                          flex-shrink-0
                        "
                      />
                    </div>

                    <AnchoredPanel
                      anchorRef={
                        userListDropdownRef
                      }
                      open={isDropdownOpen}
                      onClose={() =>
                        setIsDropdownOpen(false)
                      }
                      className={`
                        max-h-96
                        overflow-y-auto
                        rounded-2xl
                        p-1.5
                        shadow-2xl
                        border
                        flex
                        flex-col
                        gap-1
                        ${isDark
                          ? "bg-[#181A20] border-white/15 text-white"
                          : "bg-white border-slate-200 text-slate-900"
                        }
                      `}
                    >
                      {availableLists.map(
                        (item) => {
                          const isSelected =
                            selectedListId ===
                            item.id;

                          return (
                            <div
                              key={item.id}
                              onClick={() =>
                                handleSelectUserList(
                                  item.id
                                )
                              }
                              className={`
                                p-2
                                rounded-xl
                                flex
                                items-center
                                justify-between
                                cursor-pointer
                                transition-all
                                ${isSelected
                                  ? isDark
                                    ? "bg-white/10"
                                    : "bg-[#EBF1F5]"
                                  : isDark
                                    ? "hover:bg-white/5"
                                    : "hover:bg-[#F2F5F8]"
                                }
                              `}
                            >
                              <div
                                className="
                                  flex
                                  flex-col
                                  text-left
                                  pr-2
                                  truncate
                                "
                              >
                                <span
                                  className="
                                    text-[10px]
                                    font-bold
                                    tracking-tight
                                    truncate
                                  "
                                >
                                  {item.name}
                                </span>

                                {item.subText && (
                                  <span
                                    className={`
                                      text-[8.5px]
                                      font-mono-tech
                                      truncate
                                      ${isDark
                                        ? "text-slate-400"
                                        : "text-slate-500"
                                      }
                                    `}
                                  >
                                    {item.subText}
                                  </span>
                                )}
                              </div>

                              <div
                                className="
                                  flex
                                  flex-col
                                  items-end
                                  flex-shrink-0
                                  leading-tight
                                "
                              >
                                <span
                                  className={`
                                    text-[9.5px]
                                    font-mono-tech
                                    font-bold
                                    ${isDark
                                      ? "text-slate-300"
                                      : "text-slate-600"
                                    }
                                  `}
                                >
                                  {item.id}
                                </span>

                                <div
                                  className="
                                    flex
                                    items-center
                                    gap-1
                                    mt-0.5
                                  "
                                >
                                  <span
                                    className="
                                      w-1.5
                                      h-1.5
                                      rounded-full
                                      bg-[#16A34A]
                                    "
                                  />

                                  <span
                                    className="
                                      text-[8.5px]
                                      font-medium
                                      text-slate-700
                                      dark:text-slate-300
                                    "
                                  >
                                    {item.type}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        }
                      )}
                    </AnchoredPanel>
                  </div>

                  {/* OR DIVIDER */}

                  <div
                    className="
                      flex
                      items-center
                      justify-center
                      leading-none
                    "
                  >
                    <span
                      className="
                        text-[8.5px]
                        font-black
                        tracking-wider
                        text-slate-400
                        uppercase
                      "
                    >
                      OR
                    </span>
                  </div>

                  {/* SINGLE USER DROPDOWN */}

                  <div
                    ref={singleUserDropdownRef}
                    className="relative"
                  >
                    <div
                      onClick={() => {
                        setIsSingleUserDropdownOpen(
                          !isSingleUserDropdownOpen
                        );

                        setIsDropdownOpen(false);
                      }}
                      className={`
                        w-full
                        h-7
                        px-3
                        rounded-xl
                        flex
                        items-center
                        justify-between
                        cursor-pointer
                        shadow-2xs
                        select-none
                        ${isDark
                          ? "bg-[#15161A] text-white"
                          : "bg-white text-slate-900"
                        }
                      `}
                    >
                      <span
                        className="
                          text-[10px]
                          font-medium
                          truncate
                          pr-2
                        "
                      >
                        {selectedSingleUser
                          ? selectedSingleUser.UserEMailID
                          : "Add email IDs one by one"}
                      </span>

                      <ChevronDown
                        className="
                          w-3.5
                          h-3.5
                          text-slate-500
                          flex-shrink-0
                        "
                      />
                    </div>

                    <AnchoredPanel
                      anchorRef={
                        singleUserDropdownRef
                      }
                      open={
                        isSingleUserDropdownOpen
                      }
                      onClose={() =>
                        setIsSingleUserDropdownOpen(
                          false
                        )
                      }
                      className={`
                        max-h-96
                        overflow-y-auto
                        rounded-2xl
                        p-2
                        shadow-2xl
                        border
                        flex
                        flex-col
                        gap-1.5
                        ${isDark
                          ? "bg-[#181A20] border-white/15 text-white"
                          : "bg-white border-slate-200 text-slate-900"
                        }
                      `}
                    >
                      {/* SEARCH */}

                      <div
                        className={`
                          px-2.5
                          py-1
                          rounded-lg
                          border
                          flex
                          items-center
                          gap-1.5
                          ${isDark
                            ? "bg-white/5 border-white/10"
                            : "bg-slate-50 border-slate-200"
                          }
                        `}
                      >
                        <Search
                          className="
                            w-3
                            h-3
                            text-slate-400
                            flex-shrink-0
                          "
                        />

                        <input
                          type="text"
                          value={
                            singleUserSearch
                          }
                          onChange={(event) =>
                            setSingleUserSearch(
                              event.target.value
                            )
                          }
                          placeholder="Search by email, name or department..."
                          className="
                            w-full
                            bg-transparent
                            text-[9.5px]
                            outline-none
                          "
                          onClick={(event) =>
                            event.stopPropagation()
                          }
                        />
                      </div>

                      {/* USERS */}

                      <div
                        className="
                          flex
                          flex-col
                          gap-1
                          max-h-80
                          overflow-y-auto
                          pr-1
                        "
                      >
                        {filteredMasterUsers.map(
                          (user) => {
                            const isSelected =
                              selectedSingleUser?.UserID ===
                              user.UserID;

                            return (
                              <div
                                key={user.UserID}
                                onClick={() => {
                                  setSelectedSingleUser(
                                    user
                                  );

                                  setIsSingleUserDropdownOpen(
                                    false
                                  );
                                }}
                                className={`
                                  p-2
                                  rounded-xl
                                  flex
                                  items-center
                                  justify-between
                                  cursor-pointer
                                  transition-all
                                  ${isSelected
                                    ? isDark
                                      ? "bg-white/10"
                                      : "bg-[#EBF1F5]"
                                    : isDark
                                      ? "hover:bg-white/5"
                                      : "hover:bg-[#F2F5F8]"
                                  }
                                `}
                              >
                                <div
                                  className="
                                    flex
                                    flex-col
                                    text-left
                                    pr-2
                                    truncate
                                  "
                                >
                                  <span
                                    className="
                                      text-[10px]
                                      font-bold
                                      tracking-tight
                                      truncate
                                    "
                                  >
                                    {
                                      user.UserEMailID
                                    }
                                  </span>

                                  <span
                                    className={`
                                      text-[8.5px]
                                      truncate
                                      ${isDark
                                        ? "text-slate-400"
                                        : "text-slate-500"
                                      }
                                    `}
                                  >
                                    {user.UserName}
                                  </span>
                                </div>

                                <div
                                  className="
                                    flex
                                    flex-col
                                    items-end
                                    flex-shrink-0
                                    leading-tight
                                  "
                                >
                                  <span
                                    className={`
                                      text-[9px]
                                      font-semibold
                                      ${isDark
                                        ? "text-slate-300"
                                        : "text-slate-600"
                                      }
                                    `}
                                  >
                                    {
                                      user.Department
                                    }
                                  </span>

                                  <div
                                    className="
                                      flex
                                      items-center
                                      gap-1
                                      mt-0.5
                                    "
                                  >
                                    <span
                                      className="
                                        w-1.5
                                        h-1.5
                                        rounded-full
                                        bg-[#E60000]
                                      "
                                    />

                                    <span
                                      className="
                                        text-[8.5px]
                                        font-bold
                                        text-slate-900
                                        dark:text-white
                                      "
                                    >
                                      {
                                        user[
                                        "HookRate%"
                                        ]
                                      }
                                      %
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                        )}

                        <PeopleSearchFooter
                          search={peopleSearch}
                          isDark={isDark}
                        />
                      </div>
                    </AnchoredPanel>
                  </div>
                </div>

                {/* ==============================================
                    RECIPIENT DETAILS
                ============================================== */}

                <div
                  style={{
                    backgroundColor: lCardBg,
                  }}
                  className="
                    w-full
                    flex-1
                    min-h-0
                    rounded-tl-xl
                    rounded-b-lg
                    p-3
                    sm:p-4
                    flex
                    flex-col
                    justify-between
                    gap-2
                    z-10
                  "
                >
                  <div
                    className={`
                      w-full
                      flex-1
                      rounded-2xl
                      p-3.5
                      border
                      transition-all
                      duration-200
                      flex
                      flex-col
                      justify-between
                      shadow-xs
                      ${isDark
                        ? "bg-[#15161A] border-white/10 text-white"
                        : "bg-white border-slate-200/90 text-slate-900"
                      }
                    `}
                  >
                    <h4
                      className="
                        text-[12.5px]
                        font-bold
                        text-slate-900
                        dark:text-white
                        leading-none
                      "
                    >
                      Recipient List Details
                    </h4>

                    {!isListLoaded ? (
                      <div
                        className="
                          w-full
                          flex-1
                          flex
                          items-center
                          justify-center
                          min-h-[80px]
                        "
                      >
                        <span
                          className="
                            text-[12.5px]
                            font-bold
                            text-[#F4A7B5]
                            dark:text-[#FFB3C1]
                            select-none
                            text-center
                          "
                        >
                          Load the User List to View
                          the Details
                        </span>
                      </div>
                    ) : (
                      <>
                        {/* SUMMARY CARDS */}

                        <div className="grid grid-cols-3 gap-2.5 mt-2">
                          {/* TOTAL RECIPIENTS */}

                          <div
                            className="
                              py-2
                              px-1
                              rounded-xl
                              flex
                              flex-col
                              items-center
                              justify-center
                              text-center
                              shadow-2xs
                              bg-[#FFD6DE]
                              text-slate-900
                            "
                          >
                            <span
                              className="
                                text-[9px]
                                font-semibold
                                opacity-85
                              "
                            >
                              Total Recipients
                            </span>

                            <span
                              className="
                                text-[18px]
                                font-voda
                                font-bold
                                leading-tight
                                mt-0.5
                              "
                            >
                              {activeData?.totalUsers !==
                                undefined
                                ? activeData.totalUsers
                                : activeData?.users
                                  ?.length || 0}
                            </span>
                          </div>

                          {/* HOOK RATE */}

                          <div
                            className="
                              py-2
                              px-1
                              rounded-xl
                              flex
                              flex-col
                              items-center
                              justify-center
                              text-center
                              shadow-2xs
                              bg-[#FFD6DE]
                              text-slate-900
                            "
                          >
                            <span
                              className="
                                text-[9px]
                                font-semibold
                                opacity-85
                              "
                            >
                              Aggregated Hook Rate %
                            </span>

                            <span
                              className="
                                text-[18px]
                                font-voda
                                font-bold
                                leading-tight
                                mt-0.5
                              "
                            >
                              {activeData?.hookRate ||
                                "0%"}
                            </span>
                          </div>

                          {/* REPORT RATE */}

                          <div
                            className="
                              py-2
                              px-1
                              rounded-xl
                              flex
                              flex-col
                              items-center
                              justify-center
                              text-center
                              shadow-2xs
                              bg-[#FFD6DE]
                              text-slate-900
                            "
                          >
                            <span
                              className="
                                text-[9px]
                                font-semibold
                                opacity-85
                              "
                            >
                              Aggregated Report Rate %
                            </span>

                            <span
                              className="
                                text-[18px]
                                font-voda
                                font-bold
                                leading-tight
                                mt-0.5
                              "
                            >
                              {activeData?.reportRate ||
                                "0%"}
                            </span>
                          </div>
                        </div>

                        {/* ======================================
                            BAR CHARTS
                        ====================================== */}

                        <div
                          className="
                            grid
                            grid-cols-2
                            gap-4
                            pt-3
                            pb-1
                            w-full
                            flex-1
                            min-h-0
                            items-stretch
                          "
                        >
                          {/* DEPARTMENT CHART */}

                          <div
                            className="
                              flex
                              flex-col
                              items-center
                              w-full
                              h-full
                            "
                          >
                            <span
                              className="
                                text-[9px]
                                font-bold
                                text-slate-500
                                dark:text-slate-400
                                mb-auto
                                pb-2
                                tracking-wider
                                uppercase
                              "
                            >
                              Department
                            </span>

                            <div
                              className="
                                flex
                                items-end
                                justify-center
                                gap-3
                                w-full
                                h-[85px]
                              "
                            >
                              {deptList.length > 0 ? (
                                deptList.map(
                                  (item, index) => {
                                    const heightPx =
                                      Math.max(
                                        16,
                                        Math.round(
                                          (item.count /
                                            maxDeptCount) *
                                          65
                                        )
                                      );

                                    return (
                                      <div
                                        key={index}
                                        className="
                                          flex
                                          flex-col
                                          items-center
                                          gap-1
                                        "
                                      >
                                        <span
                                          className="
                                            text-[9px]
                                            font-bold
                                            text-slate-800
                                            dark:text-slate-200
                                          "
                                        >
                                          {
                                            item.count
                                          }
                                        </span>

                                        <div
                                          style={{
                                            height: `${heightPx}px`,
                                          }}
                                          className="
                                            w-5
                                            sm:w-6
                                            rounded-full
                                            bg-[#FFCCD5]
                                          "
                                        />

                                        <span
                                          className="
                                            text-[8px]
                                            font-bold
                                            text-slate-800
                                            dark:text-slate-300
                                            mt-1
                                            text-center
                                            leading-tight
                                            max-w-[48px]
                                            truncate
                                          "
                                        >
                                          {
                                            item.label
                                          }
                                        </span>
                                      </div>
                                    );
                                  }
                                )
                              ) : (
                                <span
                                  className="
                                    text-[10px]
                                    text-slate-400
                                  "
                                >
                                  No department data
                                </span>
                              )}
                            </div>
                          </div>

                          {/* LOCATION CHART */}

                          <div
                            className="
                              flex
                              flex-col
                              items-center
                              w-full
                              h-full
                            "
                          >
                            <span
                              className="
                                text-[9px]
                                font-bold
                                text-slate-500
                                dark:text-slate-400
                                mb-auto
                                pb-2
                                tracking-wider
                                uppercase
                              "
                            >
                              Location
                            </span>

                            <div
                              className="
                                flex
                                items-end
                                justify-center
                                gap-3
                                w-full
                                h-[85px]
                              "
                            >
                              {locationList.length >
                                0 ? (
                                locationList.map(
                                  (item, index) => {
                                    const heightPx =
                                      Math.max(
                                        16,
                                        Math.round(
                                          (item.count /
                                            maxLocCount) *
                                          65
                                        )
                                      );

                                    return (
                                      <div
                                        key={index}
                                        className="
                                          flex
                                          flex-col
                                          items-center
                                          gap-1
                                        "
                                      >
                                        <span
                                          className="
                                            text-[9px]
                                            font-bold
                                            text-slate-800
                                            dark:text-slate-200
                                          "
                                        >
                                          {
                                            item.count
                                          }
                                        </span>

                                        <div
                                          style={{
                                            height: `${heightPx}px`,
                                          }}
                                          className="
                                            w-5
                                            sm:w-6
                                            rounded-full
                                            bg-[#FFCCD5]
                                          "
                                        />

                                        <span
                                          className="
                                            text-[8px]
                                            font-bold
                                            text-slate-800
                                            dark:text-slate-300
                                            mt-1
                                            text-center
                                            leading-tight
                                            max-w-[48px]
                                            truncate
                                          "
                                        >
                                          {
                                            item.label
                                          }
                                        </span>
                                      </div>
                                    );
                                  }
                                )
                              ) : (
                                <span
                                  className="
                                    text-[10px]
                                    text-slate-400
                                  "
                                >
                                  No location data
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* ==========================================
                      ACTION BUTTONS
                  ========================================== */}

                  <div
                    className="
                      flex
                      items-center
                      justify-end
                      gap-2.5
                      pt-3
                      -mt-2
                      -mb-2
                      border-black/5
                      dark:border-white/10
                    "
                  >
                    {/* BACK */}

                    <button
                      type="button"
                      onClick={handleGoBack}
                      className="
                        w-[90px]
                        h-[24px]
                        rounded-3xl
                        bg-[#000000]
                        dark:bg-[#ffffff]
                        hover:bg-black/80
                        dark:hover:bg-white/80
                        text-white
                        dark:text-black
                        font-voda
                        font-bold
                        text-[10px]
                        uppercase
                        transition-all
                        cursor-pointer
                        shadow-xs
                        flex
                        items-center
                        justify-center
                      "
                    >
                      Previous
                    </button>

                    {/* NEXT */}

                    <button
                      type="button"
                      onClick={handleProceed}
                      className="
                        w-[90px]
                        h-[24px]
                        rounded-3xl
                        bg-[#8ED973]
                        hover:bg-[#7ec963]
                        text-white
                        font-voda
                        font-bold
                        text-[10px]
                        uppercase
                        tracking-wider
                        shadow-sm
                        transition-all
                        cursor-pointer
                        hover:scale-[1.02]
                        active:scale-95
                        flex
                        items-center
                        justify-center
                      "
                    >
                      NEXT
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ==================================================
            ERROR TOAST
        ================================================== */}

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

export default AnnouncementTemplateEmail;
