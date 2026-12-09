import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check } from "lucide-react";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import Toast from "../../../../GlobalComponents/Toast";
import TrainingPathGallery from "../../../StartCampaign/TrainingPathGallery";
import { useTrainingCatalog } from "../../../../services/trainingCatalog";
import { legacyPathIn, wantsTrainingPath } from "../../../../services/announcementActions";
import {
  MAX_EXPIRE_DAYS,
  choiceFromDraft,
  expiryPreview,
  isoDay,
  rolloutSteps,
  stepNumber,
  trainingFields,
  trainingStepProblem,
} from "../../../../services/announcementTraining";
import { formatDateTime as formatAppDateTime } from "../../../../shared/dateTime";
import { PAGE_SCALE } from "../../../../shared/SharedStyles";
import DateTimeField from "../../../../GlobalComponents/DateTimeField";

// =========================================================================
// Roll Out Announcement, step 3: Attach Training Path. Only in the wizard
// when the email's On-Click is "Register Acknowledgement & Attach Training
// Path". The path is chosen from the same gallery as the campaign wizard's
// "Add Training Path"; on the same step the author says whether it is
// Mandatory and when it expires (a date, or a number of days after the
// person acknowledges). The columns it fills: services/announcementTraining.js.
// =========================================================================
const VarOverallRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;600;700&display=swap');
  .font-voda-exb { font-family: 'Vodafone ExB', 'Montserrat', sans-serif; font-weight: 900; }
  .font-mono-tech { font-family: 'JetBrains Mono', monospace; }
  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important; }
  .custom-light-scrollbar { scrollbar-width: thin; scrollbar-color: #CBD5E1 transparent; }
  .custom-light-scrollbar::-webkit-scrollbar { width: 5px; height: 0px; }
  .custom-light-scrollbar::-webkit-scrollbar-track { background: transparent; }
  .custom-light-scrollbar::-webkit-scrollbar-thumb { background-color: #CBD5E1; border-radius: 9999px; }
  .dark .custom-light-scrollbar { scrollbar-color: rgba(255, 255, 255, 0.25) transparent; }
  .dark .custom-light-scrollbar::-webkit-scrollbar-thumb { background-color: rgba(255, 255, 255, 0.25); }
`;

const DRAFT_KEY = "voisshield_active_announcement_draft";

const readDraft = () => {
  try {
    const stored = localStorage.getItem(DRAFT_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
};

const persistChanges = (fields) => {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...readDraft(), ...fields }));
  } catch (e) {
    console.error(e);
  }
};

const AnnouncementsAttachTrainingPath = () => {
  const navigate = useNavigate();
  const userContext = useUserType?.() || {};
  const { paths } = useTrainingCatalog();

  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark") || !!userContext.isDark
      : !!userContext.isDark,
  );
  useEffect(() => {
    const checkDark = () => setIsDark(document.documentElement.classList.contains("dark") || !!userContext.isDark);
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [userContext.isDark]);

  const [draft] = useState(readDraft);
  const needsTraining = wantsTrainingPath(draft.announcementEmailBody);
  const stepsList = rolloutSteps(true);
  const CURRENT_STEP_NUMBER = stepNumber("training", true);

  // The choice so far (from the draft; an older email's own path first).
  const [choice, setChoice] = useState(() => {
    const saved = choiceFromDraft(draft);
    return saved.pathId ? saved : { ...saved, pathId: legacyPathIn(draft.announcementEmailBody) };
  });
  const [errorMsg, setErrorMsg] = useState("");

  // Nothing to attach (the On-Click changed): this step is not in the wizard.
  useEffect(() => {
    if (!needsTraining) navigate("/announcements/review", { replace: true });
  }, [needsTraining, navigate]);

  const change = (fields) => {
    setErrorMsg("");
    setChoice((prev) => ({ ...prev, ...fields }));
  };

  const pathName = (id) => paths.find((p) => p.TrainingPathID === id)?.TrainingPathName || "";
  const today = isoDay(new Date());

  // The announcement's end, to give an idea for the expiry.
  const endLabel = draft.announcementEndTime
    ? formatAppDateTime(draft.announcementEndTime) || draft.announcementEndTime
    : "not set";
  const preview = expiryPreview(choice, draft.announcementEndTime);

  const handleProceed = () => {
    const problem = trainingStepProblem(choice, today);
    if (problem) {
      setErrorMsg(problem);
      return;
    }
    if (paths.length && !paths.some((p) => p.TrainingPathID === choice.pathId)) {
      setErrorMsg("That training path no longer exists. Please select another one.");
      return;
    }
    persistChanges(trainingFields({ ...choice, pathName: pathName(choice.pathId) || choice.pathName }));
    navigate("/announcements/review");
  };

  const handleGoBack = () => {
    // Keep what was chosen so far, finished or not.
    if (!trainingStepProblem(choice, today)) {
      persistChanges(trainingFields({ ...choice, pathName: pathName(choice.pathId) || choice.pathName }));
    }
    navigate("/announcements/email");
  };

  const pill = (active) =>
    `h-7 px-3 rounded-xl text-[10.5px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-2xs ${
      active
        ? "bg-black text-white dark:bg-white dark:text-black"
        : isDark
          ? "bg-[#15161A] text-white hover:bg-white/10"
          : "bg-white text-slate-900 hover:bg-slate-100"
    }`;
  const field = `h-7 px-2 rounded-xl text-[10.5px] font-medium outline-none shadow-2xs disabled:opacity-40 ${
    isDark ? "bg-[#15161A] text-white [color-scheme:dark]" : "bg-white text-slate-900"
  }`;
  const lCardBg = isDark ? "#1C1E24" : "#F1F5F7";
  const chosenName = pathName(choice.pathId) || choice.pathName;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: VODAFONE_FONT_STYLE }} />

      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-[calc(109.5vh-0px)] overflow-hidden"
      >
        {/* ── 1. TOP HEADER BAR ── */}
        <div
          className={`w-full h-[38px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark ? "bg-white text-black border-white/10" : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <h1 className="text-[14px] font-voda font-bold tracking-tight text-white dark:text-black uppercase">
            ROLLOUT NEW ANNOUNCEMENT
          </h1>
        </div>

        {/* ── 2. MAIN CONTAINER WITH DOCKED STEPPER STRIP ── */}
        <div
          className={`w-full flex-1 min-h-0 rounded-2xl border flex flex-col justify-between overflow-hidden shadow-xs relative ${
            isDark ? "bg-[#0F1015] border-white/10" : "bg-white border-slate-200"
          }`}
        >
          <div
            className={`w-full h-12 flex items-stretch flex-shrink-0 select-none pointer-events-none cursor-default border-b-[0.5px] ${
              isDark ? "bg-[#12141A]" : "bg-white"
            }`}
          >
            {stepsList.map((step) => {
              const isCompleted = step.step < CURRENT_STEP_NUMBER;
              const isCurrent = step.step === CURRENT_STEP_NUMBER;
              const isFilled = step.step <= CURRENT_STEP_NUMBER;
              return (
                <div
                  key={step.id}
                  className={`flex-1 flex items-center justify-center gap-2.5 px-4 h-full transition-colors duration-200 ${
                    isFilled ? "bg-black dark:bg-white text-white dark:text-black" : "bg-transparent"
                  }`}
                >
                  {isCompleted ? (
                    <div className="w-6 h-6 rounded-full bg-[#8ED973] dark:bg-[#74D054] text-white flex items-center justify-center flex-shrink-0 shadow-2xs">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  ) : (
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 shadow-2xs ${
                        isCurrent
                          ? "bg-white dark:bg-black text-black dark:text-white"
                          : isDark
                            ? "bg-white text-black"
                            : "bg-black text-white"
                      }`}
                    >
                      {step.step}
                    </div>
                  )}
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

          {/* ── 3. WORKSPACE: SETTINGS STRIP + GALLERY ── */}
          <div className="flex-1 min-h-0 p-2 sm:p-3 flex flex-col gap-2.5 overflow-hidden">
            <div
              style={{ backgroundColor: lCardBg }}
              className="w-full rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-6 gap-y-2 flex-shrink-0"
            >
              {/* The chosen path */}
              <div className="flex flex-col gap-1 min-w-[180px]">
                <span className="text-[9.5px] font-bold uppercase text-slate-600 dark:text-slate-400">Training Path</span>
                <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate max-w-[260px]" title={chosenName}>
                  {choice.pathId ? `${choice.pathId}${chosenName ? ` · ${chosenName}` : ""}` : "Select one below"}
                </span>
              </div>

              {/* Mandatory or Not Mandatory */}
              <div className="flex flex-col gap-1" role="radiogroup" aria-label="Mandatory">
                <span className="text-[9.5px] font-bold uppercase text-slate-600 dark:text-slate-400">Completion</span>
                <div className="flex items-center gap-1.5">
                  {[
                    ["Yes", "Mandatory"],
                    ["No", "Not Mandatory"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={choice.mandatory === value}
                      onClick={() => change({ mandatory: value })}
                      className={pill(choice.mandatory === value)}
                    >
                      {choice.mandatory === value && <Check className="w-3 h-3 stroke-[3]" />}
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Training Expiration: a date, or a number of days (one of them) */}
              <div className="flex flex-col gap-1">
                <span className="text-[9.5px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  Training Expiration
                  <span className="ml-2 normal-case font-semibold text-slate-500 dark:text-slate-400">
                    (Announcement ends: {endLabel})
                  </span>
                </span>
                <div className="flex items-stretch gap-3">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <label className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-900 dark:text-white cursor-pointer">
                    <input
                      type="radio"
                      name="trainingExpireType"
                      checked={choice.expireType === "DATE"}
                      onChange={() => change({ expireType: "DATE" })}
                    />
                    Set Date
                  </label>
                  {/* The app's date picker, date only; usable once "Set Date" is chosen */}
                  <div
                    className={`w-[210px] ${choice.expireType !== "DATE" ? "opacity-40 pointer-events-none" : ""}`}
                    aria-disabled={choice.expireType !== "DATE" || undefined}
                  >
                    <DateTimeField
                      dateOnly
                      value={choice.expireDate}
                      onChange={(next) => change({ expireDate: next })}
                      min={today}
                      isDark={isDark}
                      ariaLabel="Training expiration date"
                      placeholder="Select date"
                      className="!h-7"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-900 dark:text-white cursor-pointer ml-2">
                    <input
                      type="radio"
                      name="trainingExpireType"
                      checked={choice.expireType === "DAYS"}
                      onChange={() => change({ expireType: "DAYS" })}
                    />
                    Number of Days
                  </label>
                  <input
                    type="number"
                    aria-label="Days to complete the training"
                    min={1}
                    max={MAX_EXPIRE_DAYS}
                    placeholder="e.g. 3"
                    value={choice.expireDays}
                    disabled={choice.expireType !== "DAYS"}
                    onChange={(e) => change({ expireDays: e.target.value })}
                    className={`${field} w-[80px]`}
                  />
                  {choice.expireType === "DAYS" && (
                    <span className="text-[9.5px] font-semibold text-slate-500 dark:text-slate-400">
                      after the person acknowledges
                    </span>
                  )}
                </div>

                {/* What it comes to, in a rounded panel beside the choices */}
                <div
                  className={`ml-auto w-[300px] flex-shrink-0 rounded-xl border px-3 py-1.5 flex flex-col justify-center gap-0.5 shadow-2xs ${
                    preview.warning
                      ? isDark
                        ? "bg-amber-500/10 border-amber-400/30"
                        : "bg-amber-50 border-amber-300"
                      : isDark
                        ? "bg-[#15161A] border-white/10"
                        : "bg-white border-slate-200"
                  }`}
                >
                  <span className="text-[10.5px] font-bold text-slate-900 dark:text-white leading-snug" data-testid="expiry-preview">
                    <span className="block text-[8.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Training Expiration Date will be:{" "}
                    </span>
                    <span className={choice.expireType ? "text-[#E60000] dark:text-[#FF8A8A]" : "text-slate-500"}>
                      {preview.text}
                    </span>
                  </span>
                  {preview.warning && (
                    <span className="text-[9px] font-semibold leading-snug text-amber-700 dark:text-amber-300">{preview.warning}</span>
                  )}
                </div>
                </div>
              </div>
            </div>

            <div className="w-full flex-1 min-h-0 flex flex-col overflow-hidden">
              <TrainingPathGallery
                isDark={isDark}
                selectedPathId={choice.pathId || null}
                onSelect={(path) => change({ pathId: path.TrainingPathID, pathName: path.TrainingPathName })}
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1 flex-shrink-0">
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

        {errorMsg && <Toast message={errorMsg} type="error" title="Input Required" onClose={() => setErrorMsg("")} />}
      </div>
    </>
  );
};

export default AnnouncementsAttachTrainingPath;
