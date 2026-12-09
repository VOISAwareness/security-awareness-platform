import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import LmsMainContent from "./LmsMainContent";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  context: {},
  user: {
    email: "creator@vodafone.com",
  },

  savePath: vi.fn(),
  deletePath: vi.fn(),

  saveVideo: vi.fn(),
  deleteVideo: vi.fn(),

  saveQuiz: vi.fn(),
  deleteQuiz: vi.fn(),

  saveCertificateItem: vi.fn(),
  deleteCertificateItem: vi.fn(),

  savePackage: vi.fn(),
  deletePackage: vi.fn(),

  uploadTrainingMedia: vi.fn(),

  uploadPackage: vi.fn(),
  removePackage: vi.fn(),

  fromServer: vi.fn(),
  serverFields: vi.fn(),
}));

// ============================================================
// CONTEXT MOCKS
// ============================================================

vi.mock("../TrainingContext", () => ({
  useTraining: () => mocks.context,
}));

vi.mock("@/UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: mocks.user,
  }),
}));

// ============================================================
// DATABASE MOCK
// ============================================================

vi.mock("./utility/db", () => ({
  savePath: mocks.savePath,
  deletePath: mocks.deletePath,

  saveVideo: mocks.saveVideo,
  deleteVideo: mocks.deleteVideo,

  saveQuiz: mocks.saveQuiz,
  deleteQuiz: mocks.deleteQuiz,

  saveCertificateItem: mocks.saveCertificateItem,
  deleteCertificateItem: mocks.deleteCertificateItem,

  savePackage: mocks.savePackage,
  deletePackage: mocks.deletePackage,

  uploadTrainingMedia: mocks.uploadTrainingMedia,
}));

// ============================================================
// API MOCKS
// ============================================================

vi.mock("@/services/api", () => ({
  api: {
    trainingPackages: {
      upload: mocks.uploadPackage,
      remove: mocks.removePackage,
    },
  },
}));

vi.mock("@/services/trainingPackages", () => ({
  fromServer: mocks.fromServer,
  serverFields: mocks.serverFields,
}));

// ============================================================
// CHILD COMPONENT MOCKS
// ============================================================

vi.mock("../TrainingPath/TrainingPathLandingPage", () => ({
  default: ({ onSavePath, onDeletePath, onSendForApproval }) => (
    <div data-testid="training-path-page">
      <button
        type="button"
        onClick={() =>
          onSavePath({
            TrainingPathID: "TP-001",
            TrainingPathName: "Security Path",
            isAlwaysAvailable: false,
          })
        }
      >
        Save Path
      </button>

      <button type="button" onClick={() => onDeletePath("TP-001")}>
        Delete Path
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

vi.mock("../InvidualTrainings/InvidualTrainingsLandingPage", () => ({
  default: ({
    onAddVideo,
    onAddQuiz,
    onAddCertificate,
    onAddPackage,
    onDeleteVideo,
    onDeleteQuiz,
    onDeleteCertificate,
    onDeletePackage,
  }) => (
    <div data-testid="individual-page">
      <button
        type="button"
        onClick={() =>
          onAddVideo({
            TrainingVideoID: "VID-001",
          })
        }
      >
        Save Video
      </button>

      <button
        type="button"
        onClick={() =>
          onAddQuiz({
            TrainingQuizID: "QUIZ-001",
          })
        }
      >
        Save Quiz
      </button>

      <button
        type="button"
        onClick={() =>
          onAddCertificate({
            TrainingCertificateID: "CERT-001",
          })
        }
      >
        Save Certificate
      </button>

      <button
        type="button"
        onClick={() =>
          onAddPackage({
            PackageID: "PKG-001",
            PackageName: "SCORM Package",
          })
        }
      >
        Save Package
      </button>

      <button type="button" onClick={() => onDeleteVideo("VID-001")}>
        Delete Video
      </button>

      <button type="button" onClick={() => onDeleteQuiz("QUIZ-001")}>
        Delete Quiz
      </button>

      <button type="button" onClick={() => onDeleteCertificate("CERT-001")}>
        Delete Certificate
      </button>

      <button type="button" onClick={() => onDeletePackage("PKG-001")}>
        Delete Package
      </button>
    </div>
  ),
}));

// ============================================================
// DEFAULT CONTEXT
// ============================================================

const createContext = () => ({
  paths: [],
  setPaths: vi.fn(),

  editingPath: null,
  setEditingPath: vi.fn(),

  pathsSubTab: "all",
  setPathsSubTab: vi.fn(),

  editingVideo: null,
  setEditingVideo: vi.fn(),

  editingQuiz: null,
  setEditingQuiz: vi.fn(),

  editingCert: null,
  setEditingCert: vi.fn(),

  videos: [],
  setVideos: vi.fn(),

  quizzes: [],
  setQuizzes: vi.fn(),

  certificates: [],
  setCertificates: vi.fn(),

  packages: [],
  setPackages: vi.fn(),

  isDark: false,

  currentView: "paths",
  setCurrentView: vi.fn(),

  individualSubTab: "videos",
  setIndividualSubTab: vi.fn(),

  search: "",
  setSearch: vi.fn(),

  showVideoUploader: false,
  setShowVideoUploader: vi.fn(),

  showQuizCreator: false,
  setShowQuizCreator: vi.fn(),

  showCertCreator: false,
  setShowCertCreator: vi.fn(),

  showPathCreator: false,
  setShowPathCreator: vi.fn(),

  activeVideo: null,
  setActiveVideo: vi.fn(),

  activeQuiz: null,
  setActiveQuiz: vi.fn(),

  activeCert: null,
  setActiveCert: vi.fn(),

  launchStandalonePkg: null,
  setLaunchStandalonePkg: vi.fn(),

  handleLaunchStandalone: vi.fn(),
  handleLaunchPathway: vi.fn(),

  watchUnpacking: vi.fn(),

  filteredPaths: [],

  showToast: vi.fn(),

  trainingLoad: {
    loading: false,
    error: null,
  },
});

// ============================================================
// SETUP
// ============================================================

const setup = (overrides = {}) => {
  mocks.context = {
    ...createContext(),
    ...overrides,
  };

  return render(<LmsMainContent />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("LmsMainContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.user = {
      email: "creator@vodafone.com",
    };

    [
      mocks.savePath,
      mocks.deletePath,
      mocks.saveVideo,
      mocks.deleteVideo,
      mocks.saveQuiz,
      mocks.deleteQuiz,
      mocks.saveCertificateItem,
      mocks.deleteCertificateItem,
      mocks.savePackage,
      mocks.deletePackage,
      mocks.removePackage,
    ].forEach((mock) => {
      mock.mockResolvedValue(undefined);
    });

    mocks.uploadTrainingMedia.mockResolvedValue("media-key");

    mocks.uploadPackage.mockResolvedValue({
      PackageID: "PKG-001",
      PackageName: "SCORM Package",
    });

    mocks.fromServer.mockImplementation((row) => row);

    mocks.serverFields.mockImplementation((pkg) => pkg);
  });

  // ==========================================================
  // RENDERING
  // ==========================================================

  it("renders Training Path page", () => {
    setup();

    expect(screen.getByTestId("training-path-page")).toBeInTheDocument();
  });

  it("renders Individual Training page", () => {
    setup({
      currentView: "individual",
    });

    expect(screen.getByTestId("individual-page")).toBeInTheDocument();
  });

  // ==========================================================
  // TRAINING PATH
  // ==========================================================

  it("saves a new training path as Pending", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Save Path",
      }),
    );

    await waitFor(() => {
      expect(mocks.savePath).toHaveBeenCalledWith(
        expect.objectContaining({
          TrainingPathID: "TP-001",
          status: "Pending",
          createdBy: "creator@vodafone.com",
        }),
      );

      expect(mocks.context.setCurrentView).toHaveBeenCalledWith("requests");
    });
  });

  it("preserves Published status when editing", async () => {
    setup({
      editingPath: {
        TrainingPathID: "TP-001",
        status: "Published",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Save Path",
      }),
    );

    await waitFor(() => {
      expect(mocks.savePath).toHaveBeenCalledWith(
        expect.objectContaining({
          TrainingPathID: "TP-001",
          status: "Published",
        }),
      );
    });

    expect(mocks.context.setCurrentView).not.toHaveBeenCalledWith("requests");
  });

  it("deletes a training path", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Path",
      }),
    );

    await waitFor(() => {
      expect(mocks.deletePath).toHaveBeenCalledWith("TP-001");

      expect(mocks.context.setPaths).toHaveBeenCalledWith(expect.any(Function));
    });
  });

  it("submits a training path for approval", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Submit Path",
      }),
    );

    await waitFor(() => {
      expect(mocks.savePath).toHaveBeenCalledWith(
        expect.objectContaining({
          TrainingPathID: "TP-001",
          status: "Pending",
        }),
      );

      expect(mocks.context.setCurrentView).toHaveBeenCalledWith("requests");
    });
  });

  // ==========================================================
  // INDIVIDUAL TRAINING
  // ==========================================================

  it("saves a video", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Save Video",
      }),
    );

    await waitFor(() => {
      expect(mocks.saveVideo).toHaveBeenCalledWith({
        TrainingVideoID: "VID-001",
      });

      expect(mocks.context.setVideos).toHaveBeenCalledWith(
        expect.any(Function),
      );
    });
  });

  it("saves a quiz", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Save Quiz",
      }),
    );

    await waitFor(() => {
      expect(mocks.saveQuiz).toHaveBeenCalledWith({
        TrainingQuizID: "QUIZ-001",
      });
    });
  });

  it("saves a certificate", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Save Certificate",
      }),
    );

    await waitFor(() => {
      expect(mocks.saveCertificateItem).toHaveBeenCalledWith({
        TrainingCertificateID: "CERT-001",
      });
    });
  });

  // ==========================================================
  // DELETE OPERATIONS
  // ==========================================================

  it("deletes a video", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Video",
      }),
    );

    await waitFor(() => {
      expect(mocks.deleteVideo).toHaveBeenCalledWith("VID-001");

      expect(mocks.context.setVideos).toHaveBeenCalledWith(
        expect.any(Function),
      );
    });
  });

  it("deletes a quiz", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Quiz",
      }),
    );

    await waitFor(() => {
      expect(mocks.deleteQuiz).toHaveBeenCalledWith("QUIZ-001");
    });
  });

  it("deletes a certificate", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete Certificate",
      }),
    );

    await waitFor(() => {
      expect(mocks.deleteCertificateItem).toHaveBeenCalledWith("CERT-001");
    });
  });

  // ==========================================================
  // PACKAGE
  // ==========================================================

  it("saves a package locally", async () => {
    setup({
      currentView: "individual",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Save Package",
      }),
    );

    await waitFor(() => {
      expect(mocks.savePackage).toHaveBeenCalledWith(
        expect.objectContaining({
          PackageID: "PKG-001",
        }),
      );

      expect(mocks.context.setPackages).toHaveBeenCalledWith(
        expect.any(Function),
      );
    });
  });

  // ==========================================================
  // LOADING AND ERROR
  // ==========================================================

  it("shows training loading state", () => {
    setup({
      trainingLoad: {
        loading: true,
        error: null,
      },
    });

    expect(screen.getByRole("status")).toHaveTextContent(/loading training/i);
  });

  it("shows training loading error", () => {
    setup({
      trainingLoad: {
        loading: false,
        error: new Error("Server unavailable"),
      },
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      /couldn't load training from the server/i,
    );
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByTestId("training-path-page")).toBeInTheDocument();
  });
});
