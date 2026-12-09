import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import LmsModals from "./LmsModals";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  savePath: vi.fn(),

  isDark: false,

  paths: [],
  videos: [],
  quizzes: [],
  certificates: [],
  packages: [],

  activeVideo: null,
  activeQuiz: null,
  activeCert: null,
  activePathSequence: null,
  activeInteractivePath: null,
  launchStandalonePkg: null,

  setPaths: vi.fn(),

  setActiveVideo: vi.fn(),
  setActiveQuiz: vi.fn(),
  setActiveCert: vi.fn(),
  setActiveInteractivePath: vi.fn(),
  setLaunchStandalonePkg: vi.fn(),

  handleNextSequenceStep: vi.fn(),
}));

// ============================================================
// TRAINING CONTEXT MOCK
// ============================================================

vi.mock("../TrainingContext", () => ({
  useTraining: () => mocks,
}));

// ============================================================
// DATABASE MOCK
// ============================================================

vi.mock("./utility/db", () => ({
  savePath: mocks.savePath,
}));

// ============================================================
// VIEWER MODALS MOCK
// ============================================================

vi.mock("./modals/Modals", () => ({
  VideoPlayerModal: ({ onClose }) => (
    <div data-testid="video-viewer">
      Video Viewer
      <button type="button" onClick={onClose}>
        Close Video
      </button>
    </div>
  ),

  QuizTakerModal: ({ onClose }) => (
    <div data-testid="quiz-viewer">
      Quiz Viewer
      <button type="button" onClick={onClose}>
        Close Quiz
      </button>
    </div>
  ),

  CertificateViewerModal: ({ onClose }) => (
    <div data-testid="certificate-viewer">
      Certificate Viewer
      <button type="button" onClick={onClose}>
        Close Certificate
      </button>
    </div>
  ),
}));

// ============================================================
// PATHWAY MODAL MOCK
// ============================================================

vi.mock("./modals/PathwaySequencePlayerModal", () => ({
  PathwaySequencePlayerModal: ({ onClose, onSendForApproval }) => (
    <div data-testid="pathway-viewer">
      Pathway Viewer
      <button type="button" onClick={onClose}>
        Close Pathway
      </button>
      <button
        type="button"
        onClick={() =>
          onSendForApproval({
            TrainingPathID: "TP-001",
            TrainingPathName: "Security Awareness",
            status: "Draft",
          })
        }
      >
        Submit Pathway
      </button>
    </div>
  ),
}));

// ============================================================
// PACKAGE FRAME MOCK
// ============================================================

vi.mock("./PackageFrame", () => ({
  default: ({ pkg }) => (
    <div data-testid="package-frame">{pkg.PackageName}</div>
  ),
}));

// ============================================================
// OVERLAY MOCK
// ============================================================

vi.mock("../../../GlobalComponents/Overlay", () => ({
  default: ({ children, onClose }) => (
    <div data-testid="package-overlay">
      {children}

      <button type="button" onClick={onClose}>
        Close Overlay
      </button>
    </div>
  ),
}));

// ============================================================
// TOAST MOCK
// ============================================================

vi.mock("./shared/TrainingToast", () => ({
  default: () => <div data-testid="training-toast">Training Toast</div>,
}));

// ============================================================
// SETUP
// ============================================================

const setup = () => render(<LmsModals />);

// ============================================================
// TESTS
// ============================================================

describe("LmsModals", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.isDark = false;

    mocks.paths = [
      {
        TrainingPathID: "TP-001",
        status: "Draft",
      },
    ];

    mocks.videos = [];
    mocks.quizzes = [];
    mocks.certificates = [];
    mocks.packages = [];

    mocks.activeVideo = null;
    mocks.activeQuiz = null;
    mocks.activeCert = null;
    mocks.activePathSequence = null;
    mocks.activeInteractivePath = null;
    mocks.launchStandalonePkg = null;

    mocks.savePath.mockResolvedValue();
  });

  // ==========================================================
  // DEFAULT RENDERING
  // ==========================================================

  it("renders TrainingToast when no viewer is active", () => {
    setup();

    expect(screen.getByTestId("training-toast")).toBeInTheDocument();

    expect(screen.queryByTestId("video-viewer")).not.toBeInTheDocument();
  });

  // ==========================================================
  // VIDEO VIEWER
  // ==========================================================

  it("closes the video viewer", () => {
    mocks.activeVideo = {
      TrainingVideoID: "VID-001",
    };

    setup();

    expect(screen.getByTestId("video-viewer")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close video/i,
      }),
    );

    expect(mocks.setActiveVideo).toHaveBeenCalledWith(null);
  });

  it("moves to next sequence step when closing a video", () => {
    mocks.activeVideo = {
      TrainingVideoID: "VID-001",
    };

    mocks.activePathSequence = {
      TrainingPathID: "TP-001",
    };

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close video/i,
      }),
    );

    expect(mocks.handleNextSequenceStep).toHaveBeenCalledTimes(1);

    expect(mocks.setActiveVideo).not.toHaveBeenCalled();
  });

  // ==========================================================
  // QUIZ VIEWER
  // ==========================================================

  it("closes the quiz viewer", () => {
    mocks.activeQuiz = {
      TrainingQuizID: "QUIZ-001",
    };

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close quiz/i,
      }),
    );

    expect(mocks.setActiveQuiz).toHaveBeenCalledWith(null);
  });

  it("moves to next sequence step when closing a quiz", () => {
    mocks.activeQuiz = {
      TrainingQuizID: "QUIZ-001",
    };

    mocks.activePathSequence = {
      TrainingPathID: "TP-001",
    };

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close quiz/i,
      }),
    );

    expect(mocks.handleNextSequenceStep).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // CERTIFICATE VIEWER
  // ==========================================================

  it("closes the certificate viewer", () => {
    mocks.activeCert = {
      TrainingCertificateID: "CERT-001",
    };

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close certificate/i,
      }),
    );

    expect(mocks.setActiveCert).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // PATHWAY VIEWER
  // ==========================================================

  it("closes the pathway viewer", () => {
    mocks.activeInteractivePath = {
      TrainingPathID: "TP-001",
    };

    setup();

    expect(screen.getByTestId("pathway-viewer")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close pathway/i,
      }),
    );

    expect(mocks.setActiveInteractivePath).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // SUBMIT FOR APPROVAL
  // ==========================================================

  it("submits a training path for approval", async () => {
    mocks.activeInteractivePath = {
      TrainingPathID: "TP-001",
    };

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /submit pathway/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.savePath).toHaveBeenCalledWith(
        expect.objectContaining({
          TrainingPathID: "TP-001",
          status: "Pending",
        }),
      );
    });

    expect(mocks.setPaths).toHaveBeenCalledWith(expect.any(Function));
  });

  // ==========================================================
  // PACKAGE VIEWER
  // ==========================================================

  it("opens and closes standalone package viewer", () => {
    mocks.launchStandalonePkg = {
      PackageID: "PKG-001",
      PackageName: "SCORM Training",
    };

    setup();

    expect(screen.getByTestId("package-frame")).toHaveTextContent(
      "SCORM Training",
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close overlay/i,
      }),
    );

    expect(mocks.setLaunchStandalonePkg).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // TOAST
  // ==========================================================

  it("renders TrainingToast alongside an active viewer", () => {
    mocks.activeVideo = {
      TrainingVideoID: "VID-001",
    };

    setup();

    expect(screen.getByTestId("video-viewer")).toBeInTheDocument();

    expect(screen.getByTestId("training-toast")).toBeInTheDocument();
  });
});
