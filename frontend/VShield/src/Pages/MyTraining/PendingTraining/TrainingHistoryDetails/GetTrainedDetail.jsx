import { useMemo, useState, useRef } from "react";

import { useParams } from "react-router-dom";

import {
  Star,
  PlayCircle,
  CalendarDays,
  BookOpen,
  Target,
  RotateCcw,
  Award,
  Clock,
  Trophy,
  ClipboardCheck,
  UserCheck,
  Pause,
  Volume2,
  Maximize,
} from "lucide-react";

import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

import { catalogLive, myTrainingLive, recordVideoWatched } from "../../../../services/myTraining";

// The signed-in person's trainings and the training catalogue, from the
// backend (services/myTraining.js, updated in place once loaded).
const trainingVideoData = catalogLive.videos;
const trainingData = myTrainingLive;
const trainingPathData = catalogLive.paths;

const TARGET_SCORE = 80;

const GREEN = "#0D9B77";

const RED = "#E11D48";

const THEMES = {
  light: {
    shellBg: "#F1F5F7",

    cardBg: "#FFFFFF",

    primaryText: "#1E293B",

    secondaryText: "#64748B",

    borderColor: "#E2E8F0",

    track: "#CBD5E1",

    chipBg: "#DDF8ED",

    chipText: "#087F5B",
  },

  dark: {
    shellBg: "#1C1E24",

    cardBg: "#252830",

    primaryText: "#F8FAFC",

    secondaryText: "#AAB4C3",

    borderColor: "#383C47",

    track: "#41444F",

    chipBg: "#18372F",

    chipText: "#9CE8CD",
  },
};

const STATUS_FIELDS = ["trainingStatus", "TrainingStatus", "status", "Status"];

const RESULT_FIELDS = [
  "evalutionStatus",

  "evaluationStatus",

  "EvaluationStatus",

  "assessmentStatus",

  "AssessmentStatus",

  "result",

  "Result",
];

const SCORE_FIELDS = [
  "currentScore",

  "CurrentScore",

  "Score",

  "score",

  "Percentage",

  "percentage",
];

const VIDEO_URL_FIELDS = [
  "TrainingVideoURL",

  "trainingVideoURL",

  "VideoURL",

  "videoURL",

  "VideoUrl",

  "videoUrl",

  "TrainingVideo",

  "URL",

  "Url",

  "url",
];

/* Status configuration */

const STATUS_CONFIG = {
  pending: {
    pill: "Pending",

    headline: "Your training has not started",

    icon: Clock,

    accent: "#64748B",

    gradient: ["#475569", "#64748B"],

    light: {
      bg: "#F1F5F9",

      border: "#CBD5E1",

      text: "#334155",
    },

    dark: {
      bg: "#262B33",

      border: "#414854",

      text: "#E2E8F0",
    },

    message:
      "This training is assigned to you, but you have not started it yet. Begin with the training video and review the learning points before taking the assessment.",

    actions: [
      "Start the assigned training video.",

      "Review the learning points.",

      "Complete the assessment before the due date.",
    ],

    videoHint: "Assigned to you — not started",

    learningHint: "Prepare before beginning",

    journeyLabels: ["Assigned", "Not started", "Learn", "Assess", "Complete"],

    journey: ["done", "current", "todo", "todo", "todo"],
  },

  ongoing: {
    pill: "Ongoing",

    headline: "Keep up your progress",

    icon: PlayCircle,

    accent: "#2563EB",

    gradient: ["#1D4ED8", "#3B82F6"],

    light: {
      bg: "#EFF6FF",

      border: "#BFDBFE",

      text: "#1D4ED8",
    },

    dark: {
      bg: "#1E2B40",

      border: "#304A70",

      text: "#BFDBFE",
    },

    message:
      "You have already started this training. Continue with the learning material, review the key points, and complete the assessment to reach the passing score.",

    actions: [
      "Continue your training video.",

      "Review the key learning points.",

      "Complete the assessment and aim for at least 80%.",
    ],

    videoHint: "Continue your training",

    learningHint: "Review as you progress",

    journeyLabels: ["Assigned", "Learn", "Assess", "Complete", "Next"],

    journey: ["done", "current", "todo", "todo", "todo"],
  },

  completed: {
    pill: "Completed",

    headline: "Successfully completed",

    icon: Award,

    accent: GREEN,

    gradient: ["#047857", GREEN],

    light: {
      bg: "#DDF8ED",

      border: "#A7F3D0",

      text: "#065F46",
    },

    dark: {
      bg: "#18372F",

      border: "#245B4A",

      text: "#9CE8CD",
    },

    message:
      "Congratulations! You have passed this training. Review your final score and continue with your next assigned module.",

    actions: [
      "Review your final score.",

      "Revisit the learning points to reinforce your knowledge.",

      "Continue to your next assigned training.",
    ],

    videoHint: "Rewatch anytime",

    learningHint: "Key points to remember",

    journeyLabels: ["Assigned", "Learn", "Assess", "Passed", "Next"],

    journey: ["done", "done", "done", "done", "current"],
  },

  failed: {
    pill: "Not passed",

    headline: "Review and try again",

    icon: RotateCcw,

    accent: RED,

    gradient: ["#9F1239", RED],

    light: {
      bg: "#FFF1F2",

      border: "#FECDD3",

      text: "#9F1239",
    },

    dark: {
      bg: "#3A2025",

      border: "#633039",

      text: "#FECDD3",
    },

    message:
      "Your assessment result is below the required passing score. Review the training material and learning points before retrying the assessment.",

    actions: [
      "Review your score against the 80% passing threshold.",

      "Rewatch the training video.",

      "Focus on topics that need improvement.",

      "Retake the assessment if another attempt is available.",
    ],

    videoHint: "Review before your next attempt",

    learningHint: "Revisit these before your retake",

    journeyLabels: ["Assigned", "Learn", "Assess", "Not passed", "Retake"],

    journey: ["done", "done", "done", "failed", "current"],
  },
};

/* Helpers */

const toArray = (data, nestedKey) => {
  if (Array.isArray(data)) return data;

  if (nestedKey && Array.isArray(data?.[nestedKey])) {
    return data[nestedKey];
  }

  return [];
};

const sameId = (a, b) =>
  String(a ?? "")
    .trim()
    .toLowerCase() ===
  String(b ?? "")
    .trim()
    .toLowerCase();

const pickFirst = (obj, keys) => {
  for (const key of keys) {
    const value = obj?.[key];

    if (value === undefined || value === null || value === "") {
      continue;
    }

    if (Array.isArray(value) && value.length === 0) {
      continue;
    }

    return value;
  }

  return "";
};

const normalize = (value) =>
  String(value ?? "")
    .trim()

    .toLowerCase()

    .replace(/[\s_-]+/g, " ");

const resolveStatus = (allocation) => {
  const trainingStatus = normalize(pickFirst(allocation, STATUS_FIELDS));

  const evaluationStatus = normalize(pickFirst(allocation, RESULT_FIELDS)); // Explicit training status takes priority.

  if (
    ["pending", "not started", "assigned", "upcoming"].includes(trainingStatus)
  ) {
    return "pending";
  }

  if (
    ["ongoing", "in progress", "started", "learning"].includes(trainingStatus)
  ) {
    return "ongoing";
  }

  if (["failed", "fail", "failure", "not passed"].includes(trainingStatus)) {
    return "failed";
  } // Your JSON uses these misspelled values for evaluated training.

  if (
    ["completed", "complete", "evaluated", "evaluted", "evalutad"].includes(
      trainingStatus,
    )
  ) {
    if (
      ["failed", "fail", "failure", "not passed"].includes(evaluationStatus)
    ) {
      return "failed";
    }

    return "completed";
  } // Use evaluation status if trainingStatus is missing or unknown.

  if (["failed", "fail", "failure", "not passed"].includes(evaluationStatus)) {
    return "failed";
  }

  if (
    ["passed", "pass", "successful", "completed", "complete"].includes(
      evaluationStatus,
    )
  ) {
    return "completed";
  }

  if (["ongoing", "in progress", "started"].includes(evaluationStatus)) {
    return "ongoing";
  }

  return "pending";
};

const toScore = (value) => {
  if (value === "" || value == null) return null;

  const parsed = parseFloat(String(value).replace("%", "").trim());

  if (!Number.isFinite(parsed)) return null;

  return Math.min(100, Math.max(0, parsed));
};

const formatValue = (value, suffix = "") => {
  if (value === "" || value == null) {
    return "Not available";
  }

  return `${value}${suffix}`;
};

/* Status pill */

const StatusPill = ({ cfg, tone }) => {
  const Icon = cfg.icon;

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold"
      style={{
        backgroundColor: tone.bg,

        color: tone.text,

        border: `1px solid ${tone.border}`,
      }}
    >
      <Icon size={12} aria-hidden="true" />
      {cfg.pill}{" "}
    </span>
  );
};

/* Main page */

const GetTrainedDetail = ({ onVideoCompleted }) => {
  const { trainingPathID } = useParams();

  return (
    <GetTrainedDetailContent
      key={trainingPathID}
      trainingPathID={trainingPathID}
      onVideoCompleted={onVideoCompleted}
    />
  );
};

const GetTrainedDetailContent = ({ onVideoCompleted, trainingPathID }) => {
  const { isDark = false } = useUserType() || {};

  const t = isDark ? THEMES.dark : THEMES.light;

  const videoRef = useRef(null);
  const videoContainerRef = useRef(null);
  const maxWatchedTimeRef = useRef(0);
  const isSeekingRef = useRef(false);
  const [videoCompleted, setVideoCompleted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoDuration, setVideoDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(1);

  const handleVideoLoadedMetadata = (event) => {
    const videoElement = event.currentTarget;
    setVideoDuration(
      Number.isFinite(videoElement.duration) ? videoElement.duration : 0,
    );
    videoElement.volume = volume;
  };

  const handleVideoTimeUpdate = (event) => {
    const videoElement = event.currentTarget;
    if (!videoElement.paused && !videoElement.seeking) {
      maxWatchedTimeRef.current = Math.max(
        maxWatchedTimeRef.current,
        videoElement.currentTime,
      );
    }
    setCurrentTime(videoElement.currentTime);
  };

  const handleVideoSeeking = (event) => {
    const videoElement = event.currentTarget;
    if (
      !videoCompleted &&
      videoElement.currentTime > maxWatchedTimeRef.current + 0.5
    ) {
      isSeekingRef.current = true;
      videoElement.currentTime = maxWatchedTimeRef.current;
    }
  };

  const handleVideoSeeked = () => {
    isSeekingRef.current = false;
    if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
  };

  const handleVideoEnded = () => {
    const videoElement = videoRef.current;
    if (!videoElement) return;
    setCurrentTime(videoElement.duration || videoDuration);
    setVideoCompleted(true);
    setIsPlaying(false);
    // Recorded on the server; the training still goes on if this fails.
    if (video?.TrainingVideoID) {
      recordVideoWatched(trainingPathID, video.TrainingVideoID).catch((err) =>
        console.error("Could not record the watched video", err),
      );
    }
    onVideoCompleted?.();
  };

  const handlePlayPause = async () => {
    const videoElement = videoRef.current;
    if (!videoElement || videoCompleted) return;
    try {
      if (videoElement.paused) await videoElement.play();
      else videoElement.pause();
    } catch (error) {
      console.error("Unable to play training video:", error);
    }
  };

  const handleReplay = async () => {
    const video = videoRef.current;
    if (!video) return;

    maxWatchedTimeRef.current = 0;
    video.currentTime = 0;
    setCurrentTime(0);
    setVideoCompleted(false);

    try {
      await video.play();
    } catch (error) {
      console.error("Unable to replay training video:", error);
    }
  };

  const handleVolumeChange = (event) => {
    const nextVolume = Number(event.target.value);
    setVolume(nextVolume);
    if (videoRef.current) {
      videoRef.current.volume = nextVolume;
      videoRef.current.muted = nextVolume === 0;
    }
  };

  const handleFullscreen = async () => {
    const container = videoContainerRef.current;
    if (!container) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (container.requestFullscreen) await container.requestFullscreen();
    } catch (error) {
      console.error("Unable to open training video fullscreen:", error);
    }
  };

  const formatVideoTime = (time) => {
    if (!Number.isFinite(time) || time < 0) return "0:00";
    return `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, "0")}`;
  };

  // Get the training allocation for the selected training and user
  const currentTrainingAllocation = trainingData.trainings.find(
    (training) => training.TrainingPathID === trainingPathID,
  );

  // Get the Campaign ID from the training allocation
  const campaignId = currentTrainingAllocation?.campaignId;

  // The campaign that assigned it (training taken by choice has none)
  const campaignTitle =
    currentTrainingAllocation?.campaignTitle ||
    (campaignId ? "Campaign not found" : "Taken by choice");

  const { allocation, path, video } = useMemo(() => {
    if (!trainingPathID) {
      return {
        allocation: undefined,

        path: undefined,

        video: undefined,
      };
    }

    const foundAllocation = toArray(
      trainingData,

      "trainings",
    ).find((item) => sameId(item.TrainingPathID, trainingPathID));

    if (!foundAllocation) {
      return {
        allocation: undefined,

        path: undefined,

        video: undefined,
      };
    }

    const foundPath = toArray(
      trainingPathData,

      "trainingPaths",
    ).find((item) =>
      sameId(
        item.TrainingPathID,

        foundAllocation.TrainingPathID,
      ),
    );

    const foundVideo = foundAllocation.TrainingVideoID
      ? toArray(trainingVideoData, "videos").find((item) =>
          sameId(
            item.TrainingVideoID,

            foundAllocation.TrainingVideoID,
          ),
        )
      : undefined;

    return {
      allocation: foundAllocation,

      path: foundPath,

      video: foundVideo,
    };
  }, [trainingPathID]);

  if (!allocation) {
    return (
      <div
        className="w-full lg:h-[calc(100dvh-120px)] min-h-[300px] flex flex-col items-center justify-center rounded-2xl gap-3 p-6"
        style={{
          backgroundColor: t.shellBg,

          color: t.primaryText,
        }}
      >
        <BookOpen size={38} color="#E60000" />{" "}
        <h2 className="text-xl font-bold">Training not found </h2>{" "}
        <p className="text-sm text-center" style={{ color: t.secondaryText }}>
          No training allocation was found for ID: {trainingPathID || "Unknown"}
          .{" "}
        </p>{" "}
      </div>
    );
  }

  const statusKey = resolveStatus(allocation);

  const cfg = STATUS_CONFIG[statusKey];

  const tone = isDark ? cfg.dark : cfg.light;

  const score = toScore(pickFirst(allocation, SCORE_FIELDS));

  const hasScore = score !== null;

  const assignedDate =
    allocation.assignedDate || allocation.AssignedDate || "Not recorded";

  const dueDate = allocation.noExpiry ? "No expiry" : allocation.dueDate || allocation.DueDate || "Not recorded";

  const dueInDays =
    allocation.noExpiry ? "No expiry" : allocation.dueInDays || allocation.DueInDays || "Not available";

  const attemptsValue = allocation.attemptCount ?? allocation.AttemptCount ?? 0;

  const trainingPointsValue =
    allocation.trainingPoints ?? allocation.TrainingPoints ?? 0;

  const evaluationPointsValue =
    allocation.evaluationPoints ?? allocation.EvaluationPoints ?? 0;

  const totalPointsValue =
    allocation.trainingTotalPoints ??
    allocation.TrainingTotalPoints ??
    allocation.totalPoints ??
    0;

  const evaluationStatus = pickFirst(
    allocation,

    RESULT_FIELDS,
  );

  const videoSrc = video ? pickFirst(video, VIDEO_URL_FIELDS) : "";

  const trainingName =
    path?.TrainingPathName ||
    allocation.TrainingPathName ||
    allocation.trainingPathName ||
    "Training name not found";

  const trainingDescription =
    path?.Description || "Training description not available";

  const videoName =
    video?.TrainingVideoName ||
    allocation.TrainingVideoName ||
    "Training video";

  const facts = [
    {
      label: "Training points",

      value: formatValue(trainingPointsValue),

      icon: Star,
    },

    {
      label: "Evaluation points",

      value: formatValue(evaluationPointsValue),

      icon: ClipboardCheck,
    },

    {
      label: "Total points",

      value: formatValue(totalPointsValue),

      icon: Trophy,
    },

    {
      label: "Attempts",

      value: formatValue(attemptsValue, " attempt(s)"),

      icon: RotateCcw,
    },

    {
      label: "Assigned date",

      value: formatValue(assignedDate),

      icon: CalendarDays,
    },

    {
      label: "Due date",

      value: formatValue(dueDate),

      icon: Clock,
    },
  ];

  if (statusKey === "completed" || statusKey === "failed") {
    facts.unshift({
      label: "Assessment score",

      value: hasScore ? `${score}%` : "Not available",

      icon: Target,
    });

    facts.push({
      label: "Evaluation status",

      value: formatValue(evaluationStatus),

      icon: UserCheck,
    });
  }

  if (statusKey === "pending" || statusKey === "ongoing") {
    facts.push({
      label: "Time remaining",

      value: formatValue(dueInDays),

      icon: Clock,
    });

    facts.push({
      label: "Evaluation status",

      value: formatValue(evaluationStatus || "Not started"),

      icon: ClipboardCheck,
    });
  }

  if (statusKey === "failed" && hasScore && score < TARGET_SCORE) {
    facts.push({
      label: "Points needed to pass",

      value: `${Math.ceil(TARGET_SCORE - score)} points`,

      icon: Target,
    });
  } /* ------------------------------------------------------------------------ */

  return (
    <div
      className="w-full lg:h-[calc(90dvh-120px)] min-h-[420px] lg:overflow-hidden rounded-2xl"
      style={{ color: t.primaryText, backgroundColor: t.shellBg }}
    >
      <div className="grid grid-cols-1 lg:grid-cols-[30%_minmax(0,70%)] gap-3 lg:h-full min-h-0 p-3">
        <aside
          className="min-w-0 min-h-0 flex flex-col gap-3 pr-1 [scrollbar-width:thin] lg:h-full lg:overflow-y-auto lg:overflow-x-hidden"
          aria-label="Training information"
        >
          <section
            className="rounded-xl p-4 shrink-0 lg:flex-1 lg:min-h-0"
            style={{
              backgroundColor: t.cardBg,
              border: `1px solid ${t.borderColor}`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[10px] font-bold font-voda uppercase tracking-wider"
                style={{ color: t.secondaryText }}
              >
                Training overview
              </span>
              <StatusPill cfg={cfg} tone={tone} />
            </div>
            <p
              className="text-[10px] font-semibold font-voda uppercase tracking-wide mb-1"
              style={{ color: t.secondaryText }}
            >
              Training Name
            </p>
            <h1
              className="text-base font-bold leading-snug break-words mb-4"
              title={trainingName}
            >
              {trainingName}
            </h1>
            <p
              className="text-[10px] font-semibold font-voda uppercase tracking-wide mb-1"
              style={{ color: t.secondaryText }}
            >
              Training Description
            </p>
            <p
              className="text-xs leading-5 break-words mb-4 h-[150px] overflow-hidden"
              style={{ color: t.secondaryText }}
              title={trainingDescription}
            >
              {trainingDescription}
            </p>
            <div
              className="rounded-lg p-5"
              style={{ backgroundColor: t.shellBg }}
            >
              <p
                className="text-[10px] font-semibold font-voda uppercase tracking-wide mb-1"
                style={{ color: t.secondaryText }}
              >
                Campaign Name
              </p>
              <p className="text-sm font-bold leading-snug break-words">
                {campaignTitle}
              </p>
            </div>
          </section>
        </aside>

        <main className="min-w-0 min-h-0 flex flex-col gap-3 overflow-hidden">
          <section
            className="rounded-xl p-3 sm:p-4 flex flex-col flex-1 min-h-0"
            style={{
              backgroundColor: t.cardBg,
              border: `1px solid ${statusKey === "pending" ? tone.border : t.borderColor}`,
            }}
          >
            <div className="flex items-start justify-between gap-3 mb-3 shrink-0">
              <div className="min-w-0">
                <p
                  className="text-[10px] font-semibold uppercase tracking-wide"
                  style={{ color: t.secondaryText }}
                >
                  {statusKey === "pending"
                    ? "Assigned training"
                    : "Training video"}
                </p>
                <h2
                  className="text-base sm:text-lg font-bold font-voda leading-snug mt-1 break-words"
                  title={videoName}
                >
                  {videoName}
                </h2>
              </div>
              <div
                className="shrink-0 flex items-center gap-2 rounded-lg px-3 py-2"
                style={{
                  backgroundColor: tone.bg,
                  color: tone.text,
                  border: `1px solid ${tone.border}`,
                }}
              >
                <cfg.icon size={15} aria-hidden="true" />
                <span className="text-xs font-bold">{cfg.pill}</span>
              </div>
            </div>
            <div
              className="flex-1 min-h-[220px] lg:min-h-0 rounded-lg overflow-hidden flex items-center justify-center"
              style={{ backgroundColor: "#090B10" }}
            >
              {videoSrc ? (
                <div
                  ref={videoContainerRef}
                  className="relative flex flex-col w-full h-full min-h-[220px] bg-[#090B10]"
                  onContextMenu={(event) => event.preventDefault()}
                >
                  <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden">
                    <video
                      ref={videoRef}
                      controls={false}
                      preload="metadata"
                      playsInline
                      disablePictureInPicture
                      controlsList="nodownload noplaybackrate nofullscreen"
                      className="block w-full h-full object-contain"
                      aria-label={videoName}
                      onLoadedMetadata={handleVideoLoadedMetadata}
                      onTimeUpdate={handleVideoTimeUpdate}
                      onSeeking={handleVideoSeeking}
                      onSeeked={handleVideoSeeked}
                      onEnded={handleVideoEnded}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onContextMenu={(event) => event.preventDefault()}
                      onKeyDown={(event) => {
                        if (
                          ["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                            event.key,
                          )
                        )
                          event.preventDefault();
                      }}
                    >
                      <source src={videoSrc} />
                      Your browser does not support video playback.
                    </video>
                    {!isPlaying && !videoCompleted && (
                      <button
                        type="button"
                        onClick={handlePlayPause}
                        aria-label="Play training video"
                        className="absolute inset-0 m-auto flex items-center justify-center w-16 h-16 rounded-full bg-white/15 text-white hover:bg-white/25 transition"
                      >
                        <PlayCircle size={42} />
                      </button>
                    )}
                  </div>
                  <div className="shrink-0 px-3 py-2 bg-[#111318] text-white">
                    {/* Video progress */}
                    <div
                      className="h-1.5 rounded-full bg-white/20 overflow-hidden mb-2"
                      role="progressbar"
                      aria-label="Video progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={
                        videoDuration
                          ? Math.min(100, (currentTime / videoDuration) * 100)
                          : 0
                      }
                    >
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{
                          width: `${
                            videoDuration
                              ? Math.min(
                                  100,
                                  (currentTime / videoDuration) * 100,
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>

                    {/* Always-visible video controls */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePlayPause}
                        disabled={videoCompleted}
                        aria-label={isPlaying ? "Pause video" : "Play video"}
                        className="shrink-0 p-1 rounded hover:bg-white/10 disabled:opacity-60"
                      >
                        {isPlaying ? (
                          <Pause size={20} />
                        ) : (
                          <PlayCircle size={20} />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleReplay}
                        title="Replay from beginning"
                        aria-label="Replay from beginning"
                        className="shrink-0 p-1 rounded hover:bg-white/10 text-white"
                      >
                        <RotateCcw size={20} />
                      </button>

                      <span className="text-[11px] tabular-nums whitespace-nowrap">
                        {formatVideoTime(currentTime)} /{" "}
                        {formatVideoTime(videoDuration)}
                      </span>

                      <div className="ml-auto flex items-center gap-2 min-w-0">
                        <Volume2 size={17} className="shrink-0" />

                        <input
                          aria-label="Video volume"
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={volume}
                          onChange={handleVolumeChange}
                          className="w-10 sm:w-20 accent-emerald-500"
                        />

                        <button
                          type="button"
                          onClick={handleFullscreen}
                          aria-label="Toggle fullscreen"
                          title="Fullscreen"
                          className="shrink-0 p-1 rounded hover:bg-white/10"
                        >
                          <Maximize size={18} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center text-center p-6">
                  {statusKey === "pending" ? (
                    <Clock size={42} color="#CBD5E1" aria-hidden="true" />
                  ) : (
                    <PlayCircle size={42} color="#D8CCFF" aria-hidden="true" />
                  )}
                  <p className="text-white text-sm font-bold mt-3">
                    {!video
                      ? "Training video unavailable"
                      : statusKey === "pending"
                        ? "Your training is ready"
                        : statusKey === "ongoing"
                          ? "Continue your training"
                          : statusKey === "completed"
                            ? "Review your training"
                            : "Prepare for your next attempt"}
                  </p>
                  <p className="text-slate-400 text-xs mt-2 max-w-xs">
                    {!video
                      ? `No video record was found for ${allocation.TrainingVideoID || "this training"}.`
                      : "This training has no playable video yet."}
                  </p>
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

export default GetTrainedDetail;
