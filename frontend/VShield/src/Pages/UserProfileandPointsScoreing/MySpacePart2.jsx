import { useState } from "react";
import { useNavigate } from "react-router-dom";
import useIsWide from "../../GlobalComponents/useIsWide";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Search, AlertTriangle, Check, Award, Loader2 } from "lucide-react";

import { api } from "../../services/api";
import { currentActor } from "../../services/identity";
import { useTrainingCatalog } from "../../services/trainingCatalog";
import { useMyTraining } from "../../services/myTraining";
import { coverImageUrl, useCovers } from "../../services/coverCatalogue";
import { myCourses, courseSteps } from "../../services/myCourses";

// =========================================================================
// 🎛️ SCALE CONTROL & STYLE CONSTANTS
// =========================================================================
const VarMySpacePart2Scale = 0.975;
const VarOverallRoundednessScale = 0.75;
// Wide windows: as many columns as the old ten-module gallery had, so every
// card keeps its size however many courses there are.
const WIDE_COLUMNS = 5;

const VODAFONE_FONT_STYLE = `
  .rounded-2xl { border-radius: ${Math.round(16 * VarOverallRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(12 * VarOverallRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(8 * VarOverallRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important; }
`;

// A step's mark: a filled play triangle, or a filled disc with its symbol
// knocked out in the card's colour.
const StepMark = ({ id, isDark }) => {
  const ink = isDark ? "text-white" : "text-black";
  const disc = `w-4 h-4 flex-shrink-0 rounded-full flex items-center justify-center ${isDark ? "bg-white text-black" : "bg-black text-white"}`;
  if (id === "videos" || id === "course") {
    return <Play aria-hidden className={`w-4 h-4 flex-shrink-0 fill-current ${ink}`} strokeWidth={1.5} />;
  }
  if (id === "quiz") {
    return <span aria-hidden className={`${disc} text-[10.5px] font-black leading-none`}>?</span>;
  }
  if (id === "certificate") {
    return (
      <span aria-hidden className={disc}>
        <Award className="w-3 h-3" strokeWidth={2.6} />
      </span>
    );
  }
  return (
    <span aria-hidden className={disc}>
      <Check className="w-2.5 h-2.5" strokeWidth={3.5} />
    </span>
  );
};

const BUTTON_LABEL = {
  NOT_STARTED: "Start Course",
  IN_PROGRESS: "Continue Course",
  COMPLETED: "Retake Course",
};

// One course, as designed: title and description with the course's cover art
// at the top right, what it takes, the points, then Start Course. White in
// light mode, black in dark mode.
const CourseCard = ({ course, isDark, busy, onStart }) => {
  const steps = courseSteps(course);
  const art = coverImageUrl(course.cover);
  const done = course.status === "COMPLETED";
  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      data-course={course.id}
      data-course-status={course.status}
      className={`h-full min-h-[300px] rounded-[10px] border p-4 flex flex-col transition-shadow duration-300 ${
        isDark
          ? "bg-black border-white/15 text-white hover:shadow-[0_12px_32px_rgba(0,0,0,0.6)]"
          : "bg-white border-black/10 text-black shadow-[0_6px_20px_rgba(0,0,0,0.04)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.10)]"
      }`}
    >
      {/* title and description, the cover art beside them */}
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h3 className="font-voda text-[17px] leading-[1.15] tracking-tight line-clamp-3 m-0">
            {course.name}
          </h3>
          {course.description && (
            <p className={`mt-2 mb-0 text-[9.5px] font-medium leading-[1.35] line-clamp-5 ${isDark ? "text-slate-300" : "text-slate-700"}`}>
              {course.description}
            </p>
          )}
        </div>
        {art && (
          <img
            src={art}
            alt=""
            aria-hidden
            className="w-[84px] h-[84px] flex-shrink-0 object-contain -mt-1 -mr-1"
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        )}
      </div>

      {/* what it takes, then the points */}
      <ul className="list-none m-0 mt-4 p-0 flex flex-col gap-3">
        {steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2.5">
            <StepMark id={s.id} isDark={isDark} />
            <span className="text-[10.5px] font-bold leading-tight">{s.label}</span>
          </li>
        ))}
        <li className="flex items-center gap-2.5" data-course-points={course.points ?? "none"}>
          <StepMark id="points" isDark={isDark} />
          <span className="flex-1 min-w-0 text-[10.5px] font-bold leading-tight">
            {done ? "Points earned. Keep climbing the Leaderboard." : "Earn Points and Move Up on the Leaderboard."}
          </span>
          {course.points !== null && (
            <span className="font-voda text-[12px] text-[#5DBB3C] flex-shrink-0">+{course.points}</span>
          )}
        </li>
      </ul>

      {/* Start Course (or carry on, or take it again) */}
      <div className="mt-auto pt-4 flex justify-end">
        <button
          type="button"
          onClick={() => onStart(course)}
          disabled={busy}
          aria-label={`${BUTTON_LABEL[course.status]}: ${course.name}`}
          className={`h-6 px-5 rounded-full text-[10px] font-voda tracking-wide flex items-center gap-1.5 cursor-pointer transition-all hover:brightness-105 active:scale-95 disabled:cursor-wait disabled:opacity-70 ${
            done
              ? isDark
                ? "bg-white/10 text-white border border-white/20"
                : "bg-black/5 text-black border border-black/15"
              : "bg-[#8ED973] text-white shadow-sm"
          }`}
        >
          {busy && <Loader2 aria-hidden className="w-3 h-3 animate-spin" />}
          {BUTTON_LABEL[course.status]}
        </button>
      </div>
    </motion.div>
  );
};

const MySpacePart2 = () => {
  const isWide = useIsWide();
  const { isDark } = useUserType?.() || { isDark: false };
  const navigate = useNavigate();
  const [activeFilter, setActiveFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [starting, setStarting] = useState(null); // the course being opened
  const [startError, setStartError] = useState("");

  // Every course published in Training LMS -> All Courses, and where you stand in each.
  const { paths, loading, error, reload } = useTrainingCatalog();
  const { trainings } = useMyTraining();
  useCovers(); // so each card's cover art resolves once the catalogue arrives
  const courses = myCourses(paths, trainings);

  const completedCount = courses.filter((c) => c.status === "COMPLETED").length;
  const pendingCount = courses.length - completedCount;

  const query = searchQuery.trim().toLowerCase();
  const filtered = courses.filter((c) => {
    const matchesFilter =
      activeFilter === "ALL" ||
      (activeFilter === "COMPLETED" && c.status === "COMPLETED") ||
      (activeFilter === "PENDING" && c.status !== "COMPLETED");
    const matchesSearch = !query || c.name.toLowerCase().includes(query) || c.description.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  // Start Course: enrol (the server keeps an open enrolment if there is one),
  // then My Training's own course screen takes over.
  const startCourse = async (course) => {
    setStartError("");
    setStarting(course.id);
    try {
      await api.myTraining.enrol(currentActor(), course.id);
      navigate(`/my-training/details/${encodeURIComponent(course.id)}`);
    } catch (err) {
      console.error("Could not start the course", err);
      setStartError(`${course.name} couldn't be started: ${err?.message || "error"}. Try again.`);
      setStarting(null);
    }
  };

  const filterTabs = [
    { id: "ALL", label: "ALL", count: courses.length, color: "bg-[#E60000]" },
    { id: "COMPLETED", label: "COMPLETED", count: completedCount, color: "bg-[#22C55E]" },
    { id: "PENDING", label: "PENDING", count: pendingCount, color: "bg-amber-500" },
  ];

  const panel = isDark ? "bg-[#202127] border-white/5 text-slate-400" : "bg-[#F1F3F7] border-slate-200 text-slate-500";

  return (
    <>
      <style>{VODAFONE_FONT_STYLE}</style>

      <div
        style={{ zoom: VarMySpacePart2Scale }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3 select-none font-sans flex flex-col gap-4"
      >
        {/* ── search and filters ── */}
        <div className="w-full flex flex-col sm:flex-row items-center justify-end gap-2.5">
          <div
            className={`relative flex items-center rounded-xl border px-3 py-1.5 w-full sm:w-[240px] transition-colors ${
              isDark ? "bg-[#202127] border-white/10 text-white" : "bg-[#F1F3F7] border-slate-200 text-slate-900 shadow-2xs"
            }`}
          >
            <Search className="w-3.5 h-3.5 text-slate-400 mr-2 flex-shrink-0" />
            <input
              type="text"
              placeholder="Search courses..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-transparent text-[11px] font-medium focus:outline-none w-full placeholder:text-slate-400"
            />
          </div>

          <div
            className={`flex items-center p-1 rounded-xl border transition-colors ${
              isDark ? "bg-[#202127] border-white/10" : "bg-[#F1F3F7] border-slate-200 shadow-2xs"
            }`}
          >
            {filterTabs.map((tab) => {
              const isSelected = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`relative px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-tight transition-colors cursor-pointer z-10 ${
                    isSelected ? "text-white" : isDark ? "text-slate-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="activeFilterPillMasonry"
                      transition={{ type: "spring", stiffness: 500, damping: 35 }}
                      className={`absolute inset-0 rounded-lg -z-10 shadow-sm ${tab.color}`}
                    />
                  )}
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>
        </div>

        {startError && (
          <div role="alert" className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] font-semibold text-red-600 dark:text-red-400">
            {startError}
          </div>
        )}

        {/* ── the courses ── */}
        {!loading && !error && filtered.length > 0 && (
          <div
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-stretch"
            style={isWide ? { gridTemplateColumns: `repeat(${WIDE_COLUMNS}, minmax(0, 1fr))` } : undefined}
          >
            <AnimatePresence mode="popLayout">
              {filtered.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  isDark={isDark}
                  busy={starting === course.id}
                  onStart={startCourse}
                />
              ))}
            </AnimatePresence>
          </div>
        )}

        {loading && (
          <div role="status" className={`w-full py-12 rounded-2xl border flex items-center justify-center gap-2 text-xs font-semibold ${panel}`}>
            <Loader2 aria-hidden className="w-4 h-4 animate-spin" /> Loading courses…
          </div>
        )}

        {!loading && error && (
          <div role="alert" className={`w-full py-12 rounded-2xl border flex flex-col items-center justify-center text-center ${panel}`}>
            <AlertTriangle className="w-8 h-8 text-amber-500 mb-2" />
            <h4 className={`text-sm font-voda ${isDark ? "text-white" : "text-slate-900"}`}>Courses couldn&apos;t be loaded</h4>
            <button type="button" onClick={reload} className="mt-2 text-xs font-bold underline cursor-pointer">
              Try again
            </button>
          </div>
        )}

        {!loading && !error && filtered.length === 0 && (
          <div className={`w-full py-12 rounded-2xl border flex flex-col items-center justify-center text-center ${panel}`}>
            <AlertTriangle className="w-8 h-8 text-amber-500 mb-2" />
            <h4 className={`text-sm font-voda ${isDark ? "text-white" : "text-slate-900"}`}>
              {courses.length ? "No Courses Found" : "No Courses Yet"}
            </h4>
            <p className="text-xs mt-1">
              {courses.length
                ? "Try adjusting your search query or filter criteria."
                : "Courses published in Training appear here."}
            </p>
          </div>
        )}
      </div>
    </>
  );
};

export default MySpacePart2;
