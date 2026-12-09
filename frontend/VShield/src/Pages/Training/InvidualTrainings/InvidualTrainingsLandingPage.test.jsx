import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import InvidualTrainingsLandingPage from "./InvidualTrainingsLandingPage";

// ============================================================
// MOCK GALLERIES
// ============================================================

vi.mock("./IndividualVideos/IndividualVideosGallery", () => ({
  default: () => <div data-testid="videos-gallery">Videos Gallery</div>,
}));

vi.mock("./IndividualQuiz/IndividualQuizGallery", () => ({
  default: () => <div data-testid="quizzes-gallery">Quizzes Gallery</div>,
}));

vi.mock("./IndividualCertificates/IndividualCertificatesGallery", () => ({
  default: () => (
    <div data-testid="certificates-gallery">Certificates Gallery</div>
  ),
}));

vi.mock("./IndividualPackages/IndividualPackagesGallery", () => ({
  default: () => <div data-testid="packages-gallery">Packages Gallery</div>,
}));

// ============================================================
// MOCK EDITORS
// ============================================================

vi.mock("./IndividualVideos/CreateNewVideos", () => ({
  default: ({ onClose }) => (
    <div data-testid="video-editor">
      Video Editor
      <button type="button" onClick={onClose}>
        Close Video Editor
      </button>
    </div>
  ),
}));

vi.mock("./IndividualQuiz/CreateNewQuiz", () => ({
  default: ({ onClose }) => (
    <div data-testid="quiz-editor">
      Quiz Editor
      <button type="button" onClick={onClose}>
        Close Quiz Editor
      </button>
    </div>
  ),
}));

vi.mock("./IndividualCertificates/CreateNewCertificates", () => ({
  default: ({ onClose }) => (
    <div data-testid="certificate-editor">
      Certificate Editor
      <button type="button" onClick={onClose}>
        Close Certificate Editor
      </button>
    </div>
  ),
}));

vi.mock("./IndividualPackages/CreateNewPackages", () => ({
  default: ({ onCancel }) => (
    <div data-testid="package-editor">
      Package Editor
      <button type="button" onClick={onCancel}>
        Cancel Package
      </button>
    </div>
  ),
}));

// ============================================================
// MOCK VIEWERS
// ============================================================

vi.mock("../components/modals/Modals", () => ({
  VideoPlayerModal: ({ onClose }) => (
    <div data-testid="video-viewer">
      <button type="button" onClick={onClose}>
        Close Video
      </button>
    </div>
  ),

  QuizTakerModal: ({ onClose, onEdit }) => (
    <div data-testid="quiz-viewer">
      <button type="button" onClick={onClose}>
        Close Quiz
      </button>

      <button
        type="button"
        onClick={() => onEdit({ TrainingQuizID: "QUIZ-001" }, 2)}
      >
        Edit Quiz
      </button>
    </div>
  ),

  CertificateViewerModal: ({ onClose }) => (
    <div data-testid="certificate-viewer">
      <button type="button" onClick={onClose}>
        Close Certificate
      </button>
    </div>
  ),

  PackageViewerModal: ({ onClose }) => (
    <div data-testid="package-viewer">
      <button type="button" onClick={onClose}>
        Close Package
      </button>
    </div>
  ),
}));

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  individualSubTab: "videos",
  setIndividualSubTab: vi.fn(),

  videos: [],
  quizzes: [],
  certificates: [],
  packages: [],

  isDark: false,
  search: "",
  setSearch: vi.fn(),

  editingVideo: null,
  setEditingVideo: vi.fn(),

  editingQuiz: null,
  setEditingQuiz: vi.fn(),

  editingCert: null,
  setEditingCert: vi.fn(),

  showVideoUploader: false,
  setShowVideoUploader: vi.fn(),

  showQuizCreator: false,
  setShowQuizCreator: vi.fn(),

  showCertCreator: false,
  setShowCertCreator: vi.fn(),

  currentView: "individual",
  setCurrentView: vi.fn(),

  activeVideo: null,
  setActiveVideo: vi.fn(),

  activeQuiz: null,
  setActiveQuiz: vi.fn(),

  activeCert: null,
  setActiveCert: vi.fn(),

  launchStandalonePkg: null,
  setLaunchStandalonePkg: vi.fn(),

  handleLaunchStandalone: vi.fn(),

  onAddVideo: vi.fn(),
  onAddQuiz: vi.fn(),
  onAddCertificate: vi.fn(),
  onAddPackage: vi.fn(),

  onDeleteVideo: vi.fn(),
  onDeleteQuiz: vi.fn(),
  onDeleteCertificate: vi.fn(),
  onDeletePackage: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<InvidualTrainingsLandingPage {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("InvidualTrainingsLandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Videos Gallery by default", () => {
    setup();

    expect(screen.getByTestId("videos-gallery")).toBeInTheDocument();
  });

  it("renders Quizzes Gallery", () => {
    setup({
      individualSubTab: "quizzes",
    });

    expect(screen.getByTestId("quizzes-gallery")).toBeInTheDocument();
  });

  it("renders Certificates Gallery", () => {
    setup({
      individualSubTab: "certificates",
    });

    expect(screen.getByTestId("certificates-gallery")).toBeInTheDocument();
  });

  it("renders Packages Gallery", () => {
    setup({
      individualSubTab: "packages",
    });

    expect(screen.getByTestId("packages-gallery")).toBeInTheDocument();
  });

  // ==========================================================
  // VIDEO
  // ==========================================================

  it("opens Video Editor", () => {
    setup({
      showVideoUploader: true,
    });

    expect(screen.getByTestId("video-editor")).toBeInTheDocument();
  });

  it("closes Video Editor", () => {
    setup({
      showVideoUploader: true,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /close video editor/i,
      }),
    );

    expect(defaultProps.setEditingVideo).toHaveBeenCalledWith(null);

    expect(defaultProps.setShowVideoUploader).toHaveBeenCalledWith(false);
  });

  it("opens Video Viewer", () => {
    setup({
      activeVideo: {
        TrainingVideoID: "VID-001",
      },
    });

    expect(screen.getByTestId("video-viewer")).toBeInTheDocument();
  });

  it("closes Video Viewer", () => {
    setup({
      activeVideo: {
        TrainingVideoID: "VID-001",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /close video/i,
      }),
    );

    expect(defaultProps.setActiveVideo).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // QUIZ
  // ==========================================================

  it("opens Quiz Editor", () => {
    setup({
      individualSubTab: "quizzes",
      showQuizCreator: true,
    });

    expect(screen.getByTestId("quiz-editor")).toBeInTheDocument();
  });

  it("edits a quiz question from viewer", () => {
    setup({
      individualSubTab: "quizzes",
      activeQuiz: {
        TrainingQuizID: "QUIZ-001",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit quiz/i,
      }),
    );

    expect(defaultProps.setActiveQuiz).toHaveBeenCalledWith(null);

    expect(defaultProps.setEditingQuiz).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingQuizID: "QUIZ-001",
        _startQuestionIdx: 2,
        _startIsEditing: true,
      }),
    );
  });

  // ==========================================================
  // CERTIFICATE
  // ==========================================================

  it("opens Certificate Editor", () => {
    setup({
      individualSubTab: "certificates",
      showCertCreator: true,
    });

    expect(screen.getByTestId("certificate-editor")).toBeInTheDocument();
  });

  it("closes Certificate Viewer", () => {
    setup({
      individualSubTab: "certificates",
      activeCert: {
        TrainingCertificateID: "CERT-001",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /close certificate/i,
      }),
    );

    expect(defaultProps.setActiveCert).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // PACKAGE
  // ==========================================================

  it("opens Package Editor", () => {
    setup({
      currentView: "add-package",
    });

    expect(screen.getByTestId("package-editor")).toBeInTheDocument();
  });

  it("cancels Package Editor", () => {
    setup({
      currentView: "add-package",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel package/i,
      }),
    );

    expect(defaultProps.setCurrentView).toHaveBeenCalledWith("individual");

    expect(defaultProps.setIndividualSubTab).toHaveBeenCalledWith("packages");
  });

  it("closes Package Viewer", () => {
    setup({
      individualSubTab: "packages",
      launchStandalonePkg: {
        PackageID: "PKG-001",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /close package/i,
      }),
    );

    expect(defaultProps.setLaunchStandalonePkg).toHaveBeenCalledWith(null);
  });

  // ==========================================================
  // UNKNOWN TAB
  // ==========================================================

  it("renders nothing for an unknown tab", () => {
    const { container } = setup({
      individualSubTab: "unknown",
    });

    expect(container.firstChild).toBeNull();
  });
});
