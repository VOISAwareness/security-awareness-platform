import { useState, useEffect } from "react";
import DropdownSelect from "../../../../GlobalComponents/DropdownSelect";
import { ANNOUNCEMENT_TEMPLATES } from "../../announcementMaterials";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import AnnouncementReviewPublishDashboard from "../AnnouncementReviewPublishDashboard/AnnouncementReviewPublishDashboard";
import {
  publishTemplate,
  updateTemplate,
  useAnnouncementData,
  useNextAnnouncementId,
} from "../../../../services/announcements";
import AnnouncementEmailDetailsTab from "../AnnouncementEmailDetailsTab/AnnouncementEmailDetailsTab";
import { createPortal } from "react-dom";
import {
  EMAIL_TYPES,
  TARGET_AUDIENCES,
  nameOptions,
} from "../../../../services/scenarioOptions";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import Toast from "../../../../GlobalComponents/Toast";

import { Check, CheckCircle2 } from "lucide-react";
import { ANNOUNCEMENT_STEPS } from "../AnnouncementConstants";
import { PAGE_SCALE } from "../../../../shared/SharedStyles";
import { announcementProblem } from "../../../../services/announcementActions";

// ============================================================
// SCALE / DESIGN VARIABLES
// ============================================================

const VarOverallScenarioRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Poppins:wght@600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@700;800;900&display=swap');

  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Montserrat', sans-serif;
    font-weight: 900;
  }

  .font-mono-tech {
    font-family: 'JetBrains Mono', monospace;
  }

  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallScenarioRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallScenarioRoundednessScale)}px !important; }
`;

const stepIndexFromPath = (path) => {
  const found = ANNOUNCEMENT_STEPS.findIndex((step) => step.path === path);
  return found >= 0 ? found : null;
};
// ============================================================
// REUSABLE INPUT (dark bg updated for contrast against tinted L-shape)
// ============================================================
const FormInput = ({
  label,
  value,
  onChange,
  placeholder = "Type here",
  disabled = false,
}) => {
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
        {label}{" "}
        <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
      </label>
      <div className="w-full h-7 px-2.5 mb-2 rounded-xl flex items-center shadow-2xs relative bg-white text-slate-900 dark:bg-[#15161A] dark:border-white/10 dark:text-white dark:focus:border-[#F8B2C0]">
        <input
          type="text"
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          disabled={disabled}
          className="
          w-full bg-transparent text-[10.5px] font-medium outline-none placeholder-slate-400
        "
        />
      </div>
    </div>
  );
};

// ============================================================
// REUSABLE SELECT
// ============================================================
// The app's dropdown (GlobalComponents/DropdownSelect), under its label.
const FormSelect = ({ label, value, onChange, options = [] }) => (
  <div className="flex flex-col gap-0.5">
    <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none">
      {label}{" "}
      <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
    </label>
    <DropdownSelect value={value} onChange={onChange} options={options} ariaLabel={label} className="mb-2" />
  </div>
);

// ============================================================
// REUSABLE TEXTAREA
// ============================================================
const FormTextarea = ({
  label,
  value,
  onChange,
  placeholder = "Type here",
  rows = 5,
}) => {
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-[12.5px] py-2.5 mt-2 font-bold text-slate-900 dark:text-white leading-none">
        {label}{" "}
        <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
      </label>

      <textarea
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        rows={rows}
        className="
          w-full
          px-3
          py-2.5
          rounded-lg
          border
          bg-white
          border-slate-200
          text-slate-800
          placeholder:text-slate-400
          text-[10px]
          font-semibold
          outline-none
          resize-none
          transition-all
          dark:bg-[#15161A]
          dark:border-white/10
          dark:text-white
          dark:placeholder:text-slate-500
          h-[180px]
        "
      />
    </div>
  );
};

// ============================================================
// TAB HEADER (Docked Stepper Strip style — matches ChooseAScenario.jsx)
// NOTE: This now renders *inside* the shared white/dark shell in
// NewScenario's main return, so it no longer carries its own
// border/rounded-corner/background — only a bottom divider.
// ============================================================
const TemplateTabs = ({ activeTab, onTabChange }) => {
  return (
    <div
      className="
        w-full
        h-12
        flex
        items-stretch
        border-slate-200
        dark:border-white/10
        select-none
      "
    >
      {ANNOUNCEMENT_STEPS.map((step) => {
        const isCurrent = activeTab === step.id;
        const isCompleted = activeTab > step.id;
        // Only from Review & Publish can a step be clicked to go back to it;
        // before that, BACK and NEXT move between steps (NEXT checks each).
        const onReview = activeTab === ANNOUNCEMENT_STEPS.length - 1;
        const canGoBack = onReview && isCompleted;

        return (
          <button
            key={step.id}
            type="button"
            disabled={!isCurrent && !canGoBack}
            aria-label={canGoBack ? `Go to step ${step.id + 1}: ${step.titleLine1} ${step.titleLine2}` : undefined}
            title={canGoBack ? `Go back to ${step.titleLine2}` : undefined}
            onClick={() => {
              if (canGoBack) onTabChange(step.id);
            }}
            className={`
              flex-1
              flex
              items-center
              justify-center
              gap-3
              px-4
              py-3
              transition-all

              ${
                isCurrent
                  ? `
                    bg-[#06080D]
                    dark:bg-white
                    text-white
                    dark:text-black
                    shadow-sm
                    cursor-default
                  `
                  : `
                    ${canGoBack ? "cursor-pointer hover:opacity-80" : "cursor-not-allowed"}
                    ${
                      isCompleted
                        ? "bg-black dark:bg-white text-[#8ED973] dark:text-[#74D054]"
                        : ""
                    }
                  `
              }
            `}
          >
            <div
              className={`
                w-6
                h-6
                rounded-full
                flex
                items-center
                justify-center
                text-[11px]
                font-black
                flex-shrink-0
                transition-colors

                ${
                  isCurrent
                    ? "bg-white dark:bg-black text-black dark:text-white"
                    : isCompleted
                      ? "bg-[#8ED973] text-white"
                      : "bg-slate-900 text-white dark:bg-white dark:text-black"
                }
              `}
            >
              {isCompleted && !isCurrent ? (
                <Check className="w-3 h-3 stroke-[3]" />
              ) : (
                step.id + 1
              )}
            </div>

            <div className="flex flex-col text-left leading-tight text-[11.5px] font-bold tracking-tight">
              <span>{step.titleLine1}</span>
              <span>{step.titleLine2}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
};

// ============================================================
// SCENARIO DETAILS TAB — TRUE L-SHAPE (matches DetailsAndSettings.jsx)
// Field order: Scenario ID/Name (top arm) → Type/Target Audience
// → Motivator/Difficulty → Description (bottom base).
// Email side: Email ID/Sender (top arm) → Email Subject → Email Body.
// ============================================================
// The form's fields, filled in from a template being edited (only the
// fields the form has; anything missing keeps its blank default).
const withTemplate = (blank, template) =>
  template
    ? Object.fromEntries(
        Object.entries(blank).map(([k, v]) => [k, template[k] ?? v]),
      )
    : blank;

const ScenarioDetailsTab = ({ formData, setFormData, setErrorMsg, nextTemplateId = "" }) => {
  const { isDark } = useUserType?.() || { isDark: false };
  const [customTargetAudience, setCustomTargetAudience] = useState(false);
  const [customAnnouncementType, setCustomAnnouncementType] = useState(false);

  // =========================================================
  // UPDATE FORM FIELD
  // =========================================================
  const updateField = (field, value) => {
    setFormData((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const shellBg = isDark ? "#1C1E24" : "#F1F5F7";

  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";

  return (
    <div className="w-full">
      {/* ====================================================
          L-SHAPED SCENARIO DETAILS CONTAINER
      ==================================================== */}
      <div className="relative flex flex-col w-full min-h-[420px]">
        {/* ==================================================
            LEFT TOP CAPSULE
        ================================================== */}
        <div
          className={`absolute top-0 left-0 w-[164px] h-[122px] p-3.5 rounded-2xl flex flex-col justify-between shadow-xs z-20 ${
            isDark
              ? "bg-[#ECE8FF] text-slate-900"
              : "bg-[#ECE8FF] text-slate-900"
          }`}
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
              Template
              <br />
              Details
            </h3>
          </div>

          <p
            className={`text-[9.5px] font-medium leading-tight opacity-75 mt-1`}
          >
            Fill in the required
            <br />
            Template details
            <br />
            here
          </p>
        </div>

        {/* ==================================================
            INNER CONCAVE CORNER
        ================================================== */}
        <div className="absolute top-[114px] left-[154px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
          <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
            <path d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z" fill={lCardBg} />
          </svg>
        </div>

        {/* ==================================================
            TOP RIGHT ARM

            LEFT:
            Scenario ID
            Scenario Name

            RIGHT:
            Type
            Target Audience
        ================================================== */}
        <div
          style={{
            backgroundColor: shellBg,
          }}
          className="
            w-[calc(100%-170px)]
            ml-auto
            h-[129px]
            rounded-t-xl
            px-4
            py-3
            z-10
          "
        >
          <div
            className="
              grid
              grid-cols-1
              lg:grid-cols-2
              gap-x-6
              h-full
            "
          >
            {/* ==============================================
                LEFT COLUMN
                SCENARIO ID + SCENARIO NAME
            =============================================== */}
            <div
              className="
                flex
                flex-col
                justify-center
                min-w-0
                gap-1.5
              "
            >
              {/* Read-only: the server numbers a template (ANC-001) when
                  it is saved; until then this shows the next free one. */}
              <FormInput
                label="Template ID"
                value={formData.announcementScenarioId || nextTemplateId}
                onChange={() => {}}
                placeholder="Assigned when saved"
                disabled
              />

              <FormInput
                label="Template Name"
                value={formData.announcementScenarioName}
                onChange={(e) => {
                  updateField("announcementScenarioName", e.target.value);
                  setErrorMsg("");
                }}
                placeholder="Type here"
              />
            </div>

            {/* ==============================================
                RIGHT COLUMN
                TYPE + TARGET AUDIENCE
            =============================================== */}
            <div
              className="
                flex
                flex-col
                justify-center
                min-w-0
                lg:border-l
                lg:border-slate-200
                dark:lg:border-white/10
                lg:pl-6
                gap-1.5
              "
            >
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  {customAnnouncementType ? (
                    <FormInput
                      label="Type"
                      value={formData.announcementCampaignType}
                      onChange={(e) =>
                        updateField("announcementCampaignType", e.target.value)
                      }
                      placeholder="Enter Announcement Type"
                    />
                  ) : (
                    <FormSelect
                      label="Type"
                      value={formData.announcementCampaignType}
                      onChange={(e) =>
                        updateField("announcementCampaignType", e.target.value)
                      }
                      options={nameOptions(
                        EMAIL_TYPES,
                        formData.announcementCampaignType,
                      )}
                    />
                  )}
                </div>

                <button
                  type="button"
                  title={
                    customAnnouncementType
                      ? "Use predefined type"
                      : "Add custom Announcement type"
                  }
                  onClick={() => {
                    setCustomAnnouncementType((previous) => !previous);
                    updateField("announcementCampaignType", "");
                  }}
                  className="
                    mb-2
                    w-7
                    h-7
                    shrink-0
                    rounded-lg
                    flex
                    items-center
                    justify-center
                    bg-[#000000]
                    text-white
                    text-[18px]
                    font-medium
                    leading-none
                    transition-all
                    duration-200
                    hover:bg-[#000000]
                    hover:scale-105
                    active:scale-95
                    dark:bg-[#FFFFFF]
                    dark:text-black
                    dark:hover:bg-[#FFFFFF]
                    dark:hover:text-black
                  "
                >
                  {customAnnouncementType ? "×" : "+"}
                </button>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  {customTargetAudience ? (
                    <FormInput
                      label="Target Audience"
                      value={formData.announcementTargetAudience}
                      onChange={(e) =>
                        updateField(
                          "announcementTargetAudience",
                          e.target.value,
                        )
                      }
                      placeholder="Enter target audience"
                    />
                  ) : (
                    <FormSelect
                      label="Target Audience"
                      value={formData.announcementTargetAudience}
                      onChange={(e) =>
                        updateField(
                          "announcementTargetAudience",
                          e.target.value,
                        )
                      }
                      options={nameOptions(
                        TARGET_AUDIENCES,
                        formData.announcementTargetAudience,
                      )}
                    />
                  )}
                </div>

                <button
                  type="button"
                  title={
                    customTargetAudience
                      ? "Use predefined target audience"
                      : "Add custom target audience"
                  }
                  onClick={() => {
                    setCustomTargetAudience((previous) => !previous);
                    updateField("announcementTargetAudience", "");
                  }}
                  className="
      mb-2
      w-7
      h-7
      shrink-0
      rounded-lg
      flex
      items-center
      justify-center
      bg-[#000000]
      text-white
      text-[18px]
      font-medium
      leading-none
      transition-all
      duration-200
      hover:bg-[#000000]
      hover:scale-105
      active:scale-95
      dark:bg-[#FFFFFF]
      dark:text-black
      dark:hover:bg-[#FFFFFF]
      dark:hover:text-black
    "
                >
                  {customTargetAudience ? "×" : "+"}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ==================================================
            FULL WIDTH BOTTOM CONTAINER

            LEFT:
            Motivator

            RIGHT:
            Difficulty

            BELOW:
            Description
        ================================================== */}
        <div
          style={{
            backgroundColor: shellBg,
          }}
          className="w-full flex-1 rounded-tl-xl rounded-b-xl p-4 sm:p-5 z-10"
        >
          {/* DESCRIPTION - SEPARATE */}
          <div className="w-full">
            <FormTextarea
              label="Description"
              value={formData.announcementDescription}
              onChange={(e) =>
                updateField("announcementDescription", e.target.value)
              }
              placeholder="Type here"
              rows={4}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// MAIN COMPONENT
// ============================================================
const AnnouncementTemplateDetails = () => {
  // Templates and user lists from the backend (services/announcements.js).
  useAnnouncementData();
  // The id a new template will be saved under (ANC-001), shown read-only.
  const nextTemplateId = useNextAnnouncementId("TEMPLATE");
  const { isDark } = useUserType?.() || {
    isDark: false,
  };

  const location = useLocation();
  const navigate = useNavigate();
  const routeParams = useParams();
  const [activeTab, setActiveTab] = useState(
    () => stepIndexFromPath(routeParams.step) ?? 0,
  );
  const [errorMsg, setErrorMsg] = useState("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishSuccessModal, setPublishSuccessModal] = useState(false);
  // Opened from a card's Edit: the template being changed (kept here, as the
  // step routing below clears the route's state).
  const [editing] = useState(() => location.state?.editTemplate || null);
  const editId = editing?.announcementId || editing?.announcementScenarioId || "";

  // ==========================================================
  // AUTO DISMISS VALIDATION TOAST
  // ==========================================================
  useEffect(() => {
    if (!errorMsg) {
      return;
    }

    const timer = setTimeout(() => {
      setErrorMsg("");
    }, 4000);

    return () => clearTimeout(timer);
  }, [errorMsg]);

  useEffect(() => {
    const stepPath =
      ANNOUNCEMENT_STEPS[activeTab]?.path || ANNOUNCEMENT_STEPS[0].path;
    const nextPathname = `/new-announcement/${stepPath}`;
    if (location.pathname === nextPathname) {
      return;
    }
    navigate(nextPathname, { replace: true, state: null });
  }, [activeTab]);

  // ==========================================================
  // FORM DATA
  // ==========================================================
  const [formData, setFormData] = useState(() => withTemplate({
    // --------------------------------------------------------
    // Scenario Details
    // --------------------------------------------------------
    announcementScenarioId: "",
    announcementScenarioName: "",
    announcementDescription: "",
    announcementCampaignType: "",
    announcementTargetAudience: "",

    // --------------------------------------------------------
    // Email Details
    // --------------------------------------------------------
    announcementSenderEmailId: "",
    announcementSenderName: "",
    announcementEmailSubject: "",
    // A new template starts from the first comms template (its button has no
    // On-Click yet: the author sets one before going on).
    announcementEmailBody: ANNOUNCEMENT_TEMPLATES[0].html,

    // --------------------------------------------------------
    // Outcome Details
    // --------------------------------------------------------
    primaryOutcome: "",
    expectedBehaviour: "",
    outcomeDescription: "",
    outcomeRichText: "",
    outcomeSource: "",
  }, editing));

  // ==========================================================
  // TAB NAVIGATION + VALIDATION
  // ==========================================================
  const goNext = () => {
    // ========================================================
    // TAB 0 - SCENARIO DETAILS VALIDATION
    // ========================================================
    if (activeTab === 0) {
      if (!formData.announcementScenarioName.trim()) {
        setErrorMsg("Please specify a Scenario Name");
        return;
      }

      // No Template ID check: the server numbers the template (ANC-001).

      if (!formData.announcementDescription.trim()) {
        setErrorMsg("Please enter a Scenario Description");
        return;
      }

      if (!formData.announcementCampaignType.trim()) {
        setErrorMsg("Please enter a Scenario Type");
        return;
      }

      if (!formData.announcementTargetAudience.trim()) {
        setErrorMsg("Please enter a Scenario Target Audience");
        return;
      }

      // ==============================
      // TAB 2 - EMAIL DETAILS
      // ==============================
    }
    if (activeTab === 1) {
      if (!formData.announcementSenderEmailId?.trim()) {
        setErrorMsg("Please select an Email ID");
        return;
      }

      if (!formData.announcementEmailSubject?.trim()) {
        setErrorMsg("Please specify an Email Subject");
        return;
      }

      if (!formData.announcementEmailBody?.trim()) {
        setErrorMsg("Please specify an Email Body");
        return;
      }
    }

    // The email needs an acknowledgement On-Click (with its training path
    // where it assigns one), here and again before it is saved.
    if (activeTab >= 1) {
      const problem = announcementProblem(formData.announcementEmailBody);
      if (problem) {
        setErrorMsg(problem);
        return;
      }
    }

    // Clear any previous validation error
    setErrorMsg("");

    // Move to next tab; on the last one, publish. (Not from inside the state
    // updater: React may run an updater twice, which saved twice.)
    if (activeTab < 2) setActiveTab(activeTab + 1);
    else handlePublishCampaign();
  };

  const goBack = () => {
    if (activeTab > 0) {
      setActiveTab((previous) => previous - 1);
    } else if (activeTab == 0) {
      navigate("/announcements");
    }
  };

  // ==========================================================
  // PUBLISH
  // ==========================================================
  // ==========================================================
  // PUBLISH SCENARIO
  // Same functionality as ReviewAndPublishCampaign
  // ==========================================================
  const handlePublishCampaign = async () => {
    if (isPublishing) return;
    setIsPublishing(true);
    try {
      // Saved to the backend: a new template joins the Announcement gallery;
      // an edited one is changed in place.
      if (editId) await updateTemplate(editId, formData);
      else await publishTemplate(formData);
      setPublishSuccessModal(true);
    } catch (error) {
      console.error("Failed to save the announcement template:", error);
      setErrorMsg(`Couldn't save the template: ${error?.message || "error"}`);
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <>
      {/* ====================================================
    PUBLISH SUCCESS MODAL
==================================================== */}
      {publishSuccessModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="
      fixed
      inset-0
      z-[2147483647]
      bg-black/85
      backdrop-blur-md
      flex
      items-center
      justify-center
      p-6
      animate-in
      fade-in
      duration-200
    "
          >
            <div
              className="
        w-full
        max-w-md
        bg-white
        dark:bg-[#181A20]
        rounded-3xl
        p-6
        text-center
        flex
        flex-col
        items-center
        gap-4
        shadow-2xl
        border
        border-white/20
        animate-in
        zoom-in-95
        duration-200
      "
            >
              {/* Success Icon */}
              <div
                className="
          w-16
          h-16
          rounded-full
          bg-emerald-100
          dark:bg-emerald-950/60
          text-emerald-600
          dark:text-emerald-400
          flex
          items-center
          justify-center
          shadow-inner
        "
              >
                <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
              </div>

              {/* Message */}
              <div>
                <h3
                  className="
            text-xl
            font-voda
            font-bold
            text-slate-900
            dark:text-white
            tracking-tight
          "
                >
                  {editId ? "Template Updated!" : "Template Launched!"}
                </h3>

                <p
                  className="
            text-xs
            text-slate-600
            dark:text-slate-300
            mt-1
            leading-relaxed
          "
                >
                  Your phishing simulation announcement template
                  <strong>
                    {" "}
                    "{formData.announcementScenarioName || "New Scenario"}"
                  </strong>{" "}
                  {editId ? "has been saved." : "has been successfully scheduled and published."}
                </p>
              </div>

              {/* Return Button */}
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(
                    "voisshield_active_announcement_draft",
                  );

                  setPublishSuccessModal(false);

                  navigate("/announcements");
                }}
                className="
            w-full
            py-2.5
            rounded-xl
            bg-[#8ED973]
            hover:bg-[#7ec963]
            text-white
            font-voda
            font-bold
            text-xs
            uppercase
            tracking-wider
            shadow-md
            transition-all
            cursor-pointer
          "
              >
                Return to Announcement Page
              </button>
            </div>
          </div>,
          document.body,
        )}
      <style>{VODAFONE_FONT_STYLE}</style>
      {/* ====================================================
    TOP-RIGHT VALIDATION TOAST
==================================================== */}
      {errorMsg && (
        <Toast
          message={errorMsg}
          type="error"
          title="Input Required"
          onClose={() => setErrorMsg("")}
        />
      )}
      <div
        style={{
          zoom: PAGE_SCALE,
        }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-full overflow-hidden"
      >
        {/* ====================================================
            PAGE HEADER
        ==================================================== */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <div className="flex items-center gap-3 w-full">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase flex items-center justify-between w-full">
              <span>{editId ? "EDIT ANNOUNCEMENT TEMPLATE" : "CREATE NEW ANNOUNCEMENT TEMPLATE"}</span>
              <button
                  type="button"
                  onClick={() => navigate("/announcements")}
                  className={`h-6 px-3.5 rounded-lg text-[9px] font-voda font-black uppercase tracking-wider ${
                    isDark ? 'bg-black/80 text-white border border-white/10' : 'bg-white/90 text-black'
                  } cursor-pointer transition-all scale-100 active:scale-98`}
                >
                  Back
                </button>
            </h1>
          </div>
        </div>

        {/* ====================================================
            TABS + CONTENT — unified white/dark shell
            (matches DetailsAndSettings.jsx's single continuous card:
            docked stepper strip at top, content padded below,
            same background throughout, no seam/double border)
        ==================================================== */}
        <div
          className={`
            w-full
            rounded-2xl
            border
            overflow-hidden
            shadow-xs
            flex-1
            min-h-0

            ${
              isDark
                ? "bg-[#0F1015] border-white/10"
                : "bg-white border-slate-200"
            }
          `}
        >
          <TemplateTabs activeTab={activeTab} onTabChange={setActiveTab} />

          <div
            className="
              w-full
              min-h-[420px]
              flex
              flex-col
              p-4
              sm:p-5
            "
          >
            {/* Scenario Details */}
            {activeTab === 0 && (
              <ScenarioDetailsTab
                nextTemplateId={nextTemplateId}
                formData={formData}
                setFormData={setFormData}
                goNext={goNext}
                goBack={goBack}
                setErrorMsg={setErrorMsg}
              />
            )}

            {/* Email Details */}
            {activeTab === 1 && (
              <AnnouncementEmailDetailsTab
                formData={formData}
                setFormData={setFormData}
                goNext={goNext}
                goBack={goBack}
                setErrorMsg={setErrorMsg}
              />
            )}

            {/* Review & Publish */}
            {activeTab === 2 && (
              <AnnouncementReviewPublishDashboard
                formData={formData}
                nextTemplateId={nextTemplateId}
                goNext={goNext}
                goBack={goBack}
              />
            )}

            {/* ====================================================
    NAVIGATION BUTTONS
    SAME DESIGN AS DetailsAndSettings
==================================================== */}
            <div
              className="
    w-full
    flex
    items-center
    justify-end
    gap-2.5
    mt-auto
    pt-2
    border-black/5
    dark:border-white/10
  "
            >
              {/* BACK */}
              <button
                type="button"
                onClick={goBack}
                className={`
      w-[90px]
      h-[24px]
      rounded-3xl
      font-voda
      font-bold
      text-[10px]
      uppercase
      transition-all
      shadow-xs
      flex
      items-center
      justify-center
      bg-[#000000]
      text-white
      cursor-pointer
      dark:bg-[#ffffff]
      dark:text-black
    `}
              >
                {activeTab === 0 ? "BACK" : "PREVIOUS"}
              </button>

              {/* NEXT / PUBLISH */}
              <button
                type="button"
                onClick={goNext}
                disabled={activeTab === 2 && isPublishing}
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
    disabled:opacity-50
    disabled:cursor-not-allowed
  "
              >
                {activeTab === 2
                  ? isPublishing
                    ? editId ? "SAVING..." : "PUBLISHING..."
                    : editId ? "SAVE" : "PUBLISH"
                  : "NEXT"}
              </button>
            </div>
          </div>
        </div>

        {/* ====================================================
            NAVIGATION BUTTONS
        ==================================================== */}
      </div>
    </>
  );
};

export default AnnouncementTemplateDetails;
