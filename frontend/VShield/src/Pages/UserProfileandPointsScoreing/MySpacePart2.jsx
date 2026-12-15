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

// Every size on a course card is a share of the card's width (cqw), taken
// from the design (a 245 x 346 card), with a floor so text stays readable on
// narrow cards:
//   title 17/245 · description 7.6/245 · steps 8.6/245 · marks 12/245
//   art 112/245 wide, from the top, about a fifth of it past the right edge
//   (cut there)
//   steps from just past the middle, 27/245 apart · button 81 x 16 at the
//   bottom right, 14/245 in from the edges.
const CQ = {
  pad: "px-[5.7cqw] pt-[9.5cqw] pb-[5cqw]",
  title: "text-[max(13px,6.9cqw)] leading-[1.18]",
  desc: "text-[max(8px,3.1cqw)] leading-[1.38]",
  step: "text-[max(8.5px,3.5cqw)] leading-[1.25]",
  mark: "w-[max(11px,4.9cqw)] h-[max(11px,4.9cqw)]",
  markIcon: "w-[62%] h-[62%]",
  markText: "text-[max(8px,3.4cqw)]",
  gapStep: "gap-[max(10px,5.3cqw)]",
  gapMark: "gap-[max(7px,3.3cqw)]",
  art: "w-[46cqw] h-[46cqw] top-[7cqw] -right-[10.7cqw]",
  text: "w-[56cqw]",
  pts: "text-[max(10px,3.9cqw)]",
  btn: "h-[max(22px,6.6cqw)] w-[max(84px,33cqw)] text-[max(9px,3.5cqw)]",
};

// A step's mark: a filled play triangle, or a filled disc with its symbol
// knocked out in the card's colour.
const StepMark = ({ id, isDark }) => {
  const ink = isDark ? "text-white" : "text-black";
  const disc = `${CQ.mark} flex-shrink-0 rounded-full flex items-center justify-center ${isDark ? "bg-white text-[#262626]" : "bg-black text-white"}`;
  if (id === "videos" || id === "course") {
    return <Play aria-hidden className={`${CQ.mark} flex-shrink-0 fill-current ${ink}`} strokeWidth={1.5} />;
  }
  if (id === "quiz") {
    return <span aria-hidden className={`${disc} ${CQ.markText} font-black leading-none`}>?</span>;
  }
  if (id === "certificate") {
    return (
      <span aria-hidden className={disc}>
        <Award className={CQ.markIcon} strokeWidth={2.6} />
      </span>
    );
  }
  return (
    <span aria-hidden className={disc}>
      <Check className={CQ.markIcon} strokeWidth={3.5} />
    </span>
  );
};

const BUTTON_LABEL = {
  NOT_STARTED: "Start Course",
  IN_PROGRESS: "Continue Course",
  COMPLETED: "Retake Course",
};

// One course, as designed: title and description on the left, the course's
// cover art at the top right cut off by the card's right edge, what it takes
// from just past the middle, the points, then Start Course at the bottom
// right. White in light mode, #262626 in dark mode.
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
      className="h-full [container-type:inline-size]"
    >
      <div
        className={`relative h-full min-h-[340px] aspect-[245/346] w-full overflow-hidden rounded-[10px] border flex flex-col ${CQ.pad} transition-shadow duration-300 ${
          isDark
            ? "bg-[#262626] border-white/10 text-white hover:shadow-[0_12px_32px_rgba(0,0,0,0.6)]"
            : "bg-white border-black/10 text-black shadow-[0_6px_20px_rgba(0,0,0,0.04)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.10)]"
        }`}
      >
        {/* the cover art, running off the right edge */}
        {art && (
          <img
            src={art}
            alt=""
            aria-hidden
            className={`absolute ${CQ.art} object-contain pointer-events-none select-none`}
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        )}

        {/* title and description, left of the art */}
        <div className={`relative ${CQ.text}`}>
          <h3 className={`font-voda ${CQ.title} tracking-tight line-clamp-3 m-0`}>{course.name}</h3>
          {course.description && (
            <p className={`mt-[3.6cqw] mb-0 max-w-[47cqw] ${CQ.desc} font-medium line-clamp-5 ${isDark ? "text-white/85" : "text-black/85"}`}>
              {course.description}
            </p>
          )}
        </div>

        {/* what it takes, then the points */}
        <ul className={`list-none m-0 mt-auto p-0 flex flex-col ${CQ.gapStep}`}>
          {steps.map((s) => (
            <li key={s.id} className={`flex items-center ${CQ.gapMark}`}>
              <StepMark id={s.id} isDark={isDark} />
              <span className={`${CQ.step} font-bold`}>{s.label}</span>
            </li>
          ))}
          <li className={`flex items-center ${CQ.gapMark}`} data-course-points={course.points ?? "none"}>
            <StepMark id="points" isDark={isDark} />
            <span className={`flex-1 min-w-0 ${CQ.step} font-bold`}>
              {done ? "Points earned. Keep climbing the Leaderboard." : "Earn Points and Move Up on the Leaderboard."}
            </span>
            {course.points !== null && (
              <span className={`font-voda ${CQ.pts} text-[#8ED973] flex-shrink-0`}>+{course.points}</span>
            )}
          </li>
        </ul>

        {/* Start Course (or carry on, or take it again) */}
        <div className="mt-[14cqw] flex justify-end">
          <button
            type="button"
            onClick={() => onStart(course)}
            disabled={busy}
            aria-label={`${BUTTON_LABEL[course.status]}: ${course.name}`}
            className={`${CQ.btn} rounded-full font-voda tracking-wide flex items-center justify-center gap-1.5 cursor-pointer transition-all hover:brightness-105 active:scale-95 disabled:cursor-wait disabled:opacity-70 ${
              done
                ? isDark
                  ? "bg-white/10 text-white border border-white/20"
                  : "bg-black/5 text-black border border-black/15"
                : "bg-[#8ED973] text-white"
            }`}
          >
            {busy && <Loader2 aria-hidden className="w-3 h-3 animate-spin" />}
            {BUTTON_LABEL[course.status]}
          </button>
        </div>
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
    { id: "ALL", label: "ALL", count: courses.length, color: "bg-[#F43F5E]", ink: "text-white" },
    { id: "COMPLETED", label: "COMPLETED", count: completedCount, color: "bg-[#8ED973]", ink: "text-white" },
    { id: "PENDING", label: "PENDING", count: pendingCount, color: "bg-[#F2CF82]", ink: "text-black" },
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
                    isSelected ? tab.ink : isDark ? "text-slate-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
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
