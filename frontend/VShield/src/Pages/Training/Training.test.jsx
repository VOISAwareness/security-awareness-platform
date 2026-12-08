import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import TrainingDashboard from "./Training";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),

  pathname: "/training",

  savePath: vi.fn(),

  isDark: false,
  currentView: "hub",
  pathsSubTab: "all",

  paths: [],
  videos: [],
  quizzes: [],
  certificates: [],
  packages: [],

  activeVideo: null,
  activeQuiz: null,
  activeCert: null,
  activeInteractivePath: null,
  launchStandalonePkg: null,

  setCurrentView: vi.fn(),
  setActiveTab: vi.fn(),
  setPaths: vi.fn(),
  setEditingPath: vi.fn(),
  setPathsSubTab: vi.fn(),
  setEditingQuiz: vi.fn(),
  setIndividualSubTab: vi.fn(),

  handleLaunchPathway: vi.fn(),
  showToast: vi.fn(),

  setActiveVideo: vi.fn(),
  setActiveQuiz: vi.fn(),
  setActiveCert: vi.fn(),
  setActiveInteractivePath: vi.fn(),
  setLaunchStandalonePkg: vi.fn(),
}));

// ============================================================
// ROUTER
// ============================================================

vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,

  useLocation: () => ({
    pathname: mocks.pathname,
  }),
}));

// ============================================================
// TRAINING CONTEXT
// ============================================================

vi.mock("./TrainingContext", () => ({
  TrainingProvider: ({ children }) => children,

  useTraining: () => mocks,
}));

// ============================================================
// SHARED STYLES
// ============================================================

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

// ============================================================
// DATABASE
// ============================================================

vi.mock("./components/utility/db", () => ({
  savePath: mocks.savePath,
}));

// ============================================================
// CHILD COMPONENTS
// ============================================================

vi.mock("./TrainingLandingPage", () => ({
  default: () => <div data-testid="training-hub">Training Hub</div>,
}));

vi.mock("./components/LmsLeftSidebar", () => ({
  default: () => <div data-testid="lms-sidebar">LMS Sidebar</div>,
}));

vi.mock("./components/LmsMainContent", () => ({
  default: () => <div data-testid="lms-main-content">LMS Main Content</div>,
}));

vi.mock("./TrainingReport/TrainingReportLandingPage", () => ({
  default: () => <div data-testid="training-reports">Training Reports</div>,
}));

vi.mock("./RequestsAndApprovals/RequestsAndApprovalsLandingPage", () => ({
  default: ({ onEdit, onSendForApproval }) => (
    <div data-testid="training-requests">
      Training Requests
      <button
        type="button"
        onClick={() =>
          onEdit({
            TrainingPathID: "TP-001",
            isAlwaysAvailable: false,
          })
        }
      >
        Edit Path
      </button>
      <button
        type="button"
        onClick={() =>
          onSendForApproval({
            TrainingPathID: "TP-001",
            status: "Draft",
          })
        }
      >
        Submit Path
      </button>
    </div>
  ),
}));

// ============================================================
// VIEWER MODALS
// ============================================================

vi.mock("./components/modals/Modals", () => ({
  VideoPlayerModal: ({ onClose }) => (
    <div data-testid="video-viewer">
      Video Viewer
      <button type="button" onClick={onClose}>
        Close Video
      </button>
    </div>
  ),

  QuizTakerModal: ({ onClose, onEdit }) => (
    <div data-testid="quiz-viewer">
      Quiz Viewer
      <button type="button" onClick={onClose}>
        Close Quiz
      </button>
      <button type="button" onClick={() => onEdit({ quizId: "Q-001" }, 2)}>
        Edit Quiz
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

  PackageViewerModal: ({ onClose }) => (
    <div data-testid="package-viewer">
      Package Viewer
      <button type="button" onClick={onClose}>
        Close Package
      </button>
    </div>
  ),
}));

vi.mock("./components/modals/PathwaySequencePlayerModal", () => ({
  default: ({ onClose, onSendForApproval }) => (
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
// TOAST
// ============================================================

vi.mock("./components/shared/TrainingToast", () => ({
  default: () => <div data-testid="training-toast">Training Toast</div>,
}));

// ============================================================
// SETUP
// ============================================================

const setup = () => render(<TrainingDashboard />);

// ============================================================
// TESTS
// ============================================================

describe("TrainingDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.pathname = "/training";

    mocks.isDark = false;
    mocks.currentView = "hub";
    mocks.pathsSubTab = "all";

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
    mocks.activeInteractivePath = null;
    mocks.launchStandalonePkg = null;

    mocks.savePath.mockResolvedValue();
  });

  // ==========================================================
  // HUB
  // ==========================================================

  it("renders the training hub by default", () => {
    setup();

    expect(screen.getByTestId("training-hub")).toBeInTheDocument();

    expect(screen.getByText("LMS")).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /back to hub/i,
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // REPORTS
  // ==========================================================

  it("renders the reports dashboard", () => {
    mocks.currentView = "reports";

    setup();

    expect(screen.getByTestId("training-reports")).toBeInTheDocument();

    expect(screen.getByText(/reports & dashboard/i)).toBeInTheDocument();
  });

  // ==========================================================
  // REQUESTS
  // ==========================================================

  it("renders requests and approvals", () => {
    mocks.currentView = "requests";

    setup();

    expect(screen.getByTestId("training-requests")).toBeInTheDocument();

    expect(screen.getByText(/requests & approvals/i)).toBeInTheDocument();
  });

  // ==========================================================
  // SUB-VIEWS
  // ==========================================================

  it("renders the LMS sidebar and main content", () => {
    mocks.currentView = "paths";

    setup();

    expect(screen.getByTestId("lms-sidebar")).toBeInTheDocument();

    expect(screen.getByTestId("lms-main-content")).toBeInTheDocument();
  });

  // ==========================================================
  // BACK TO HUB
  // ==========================================================

  it("returns to hub from another view", () => {
    mocks.currentView = "reports";
    mocks.pathname = "/training/reports";

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to hub/i,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("hub");

    expect(mocks.setActiveTab).toHaveBeenCalledWith("paths");

    expect(mocks.navigate).toHaveBeenCalledWith("/training");
  });

  it("does not navigate when already on /training", () => {
    mocks.currentView = "paths";

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to hub/i,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("hub");

    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  // ==========================================================
  // VIDEO VIEWER
  // ==========================================================

  it("opens and exits the video viewer", () => {
    mocks.activeVideo = {
      id: "VIDEO-001",
    };

    setup();

    expect(screen.getByTestId("video-viewer")).toBeInTheDocument();

    expect(screen.getByText(/lms.*videos/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /exit viewer/i,
      }),
    );

    expect(mocks.setActiveVideo).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // QUIZ VIEWER
  // ==========================================================

  it("opens the quiz viewer and edits a question", () => {
    mocks.activeQuiz = {
      quizId: "Q-001",
    };

    setup();

    expect(screen.getByTestId("quiz-viewer")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit quiz/i,
      }),
    );

    expect(mocks.setActiveQuiz).toHaveBeenCalledWith(null);

    expect(mocks.setEditingQuiz).toHaveBeenCalledWith(
      expect.objectContaining({
        quizId: "Q-001",
        _startQuestionIdx: 2,
        _startIsEditing: true,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("individual");

    expect(mocks.setIndividualSubTab).toHaveBeenCalledWith("quizzes");
  });

  // ==========================================================
  // CERTIFICATE VIEWER
  // ==========================================================

  it("opens and exits the certificate viewer", () => {
    mocks.activeCert = {
      id: "CERT-001",
    };

    setup();

    expect(screen.getByTestId("certificate-viewer")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /exit viewer/i,
      }),
    );

    expect(mocks.setActiveCert).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // PACKAGE VIEWER
  // ==========================================================

  it("opens and exits the package viewer", () => {
    mocks.launchStandalonePkg = {
      id: "PKG-001",
    };

    setup();

    expect(screen.getByTestId("package-viewer")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /exit viewer/i,
      }),
    );

    expect(mocks.setLaunchStandalonePkg).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // PATHWAY VIEWER
  // ==========================================================

  it("opens and exits the pathway viewer", () => {
    mocks.activeInteractivePath = {
      TrainingPathID: "TP-001",
    };

    setup();

    expect(screen.getByTestId("pathway-viewer")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /exit viewer/i,
      }),
    );

    expect(mocks.setActiveInteractivePath).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // EDIT PATH
  // ==========================================================

  it("opens a selected path for editing", () => {
    mocks.currentView = "requests";

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit path/i,
      }),
    );

    expect(mocks.setEditingPath).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathID: "TP-001",
      }),
    );

    expect(mocks.setPathsSubTab).toHaveBeenCalledWith("all");

    expect(mocks.setCurrentView).toHaveBeenCalledWith("paths");
  });

  // ==========================================================
  // SUBMIT FOR APPROVAL
  // ==========================================================

  it("submits a training path for approval", async () => {
    mocks.currentView = "requests";

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /submit path/i,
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

    await waitFor(() => {
      expect(mocks.showToast).toHaveBeenCalledWith(
        expect.stringContaining("submitted successfully"),
        "success",
      );
    });

    expect(mocks.setCurrentView).toHaveBeenCalledWith("requests");
  });

  it("submits a pathway from the pathway viewer", async () => {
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
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(screen.getByTestId("training-hub")).toBeInTheDocument();

    expect(screen.getByText("LMS")).toBeInTheDocument();
  });
});
