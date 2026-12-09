import { useEffect } from "react";

import { act, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import {
  TrainingProvider,
  useTraining,
  useOptionalTraining,
} from "./TrainingContext";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  routeView: undefined,
  isDark: false,

  loadTraining: vi.fn(),
  getPackages: vi.fn(),
  listPackages: vi.fn(),
  extractPackage: vi.fn(),

  anyUnpacking: vi.fn(),
  fromServer: vi.fn(),
  mergePackages: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({
    view: mocks.routeView,
  }),
}));

vi.mock("@/UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: mocks.isDark,
  }),
}));

vi.mock("./components/utility/db", () => ({
  getPackages: mocks.getPackages,
}));

vi.mock("@/services/trainingCatalog", () => ({
  loadTraining: mocks.loadTraining,
}));

vi.mock("@/services/api", () => ({
  api: {
    trainingPackages: {
      list: mocks.listPackages,
      extract: mocks.extractPackage,
    },
  },
}));

vi.mock("@/services/trainingPackages", () => ({
  anyUnpacking: mocks.anyUnpacking,
  fromServer: mocks.fromServer,
  mergePackages: mocks.mergePackages,
}));

vi.mock(
  "@/assets/Training(LMS)/samples/sample-scorm12-spot-the-phish.zip?url",
  () => ({
    default: "/sample-scorm.zip",
  }),
);

// ============================================================
// TEST DATA
// ============================================================

const trainingData = {
  paths: [
    {
      TrainingPathID: "TP-001",
      TrainingPathName: "Phishing Awareness",
      status: "Published",
      UsedTime: 5,
      isAlwaysAvailable: false,
    },
    {
      TrainingPathID: "TP-002",
      TrainingPathName: "Security Training",
      status: "Published",
      UsedTime: 15,
      isAlwaysAvailable: true,
    },
    {
      TrainingPathID: "TP-003",
      TrainingPathName: "Draft Training",
      status: "Draft",
      UsedTime: 10,
      isAlwaysAvailable: false,
    },
  ],

  videos: [
    {
      TrainingVideoID: "VID-001",
      TrainingVideoName: "Phishing Video",
    },
  ],

  quizzes: [
    {
      TrainingQuizID: "QUIZ-001",
      TrainingQuizName: "Security Quiz",
    },
  ],

  certificates: [
    {
      TrainingCertificateID: "CERT-001",
      TrainingCertificateName: "Security Certificate",
    },
  ],
};

// ============================================================
// TEST COMPONENT
// ============================================================

let trainingContext;

const TestConsumer = () => {
  const context = useTraining();

  useEffect(() => {
    trainingContext = context;
  }, [context]);

  return (
    <div>
      <span data-testid="current-view">{context.currentView}</span>

      <span data-testid="active-tab">{context.activeTab}</span>

      <span data-testid="paths-count">{context.paths.length}</span>

      <span data-testid="filtered-count">{context.filteredPaths.length}</span>

      <span data-testid="videos-count">{context.videos.length}</span>

      <span data-testid="quizzes-count">{context.quizzes.length}</span>

      <span data-testid="certificates-count">
        {context.certificates.length}
      </span>

      <span data-testid="packages-count">{context.packages.length}</span>

      <span data-testid="loading">{String(context.trainingLoad.loading)}</span>

      <span data-testid="theme">{String(context.isDark)}</span>

      <span data-testid="search">{context.search}</span>

      <span data-testid="toast">{context.toastMessage?.message || ""}</span>
    </div>
  );
};

const setup = () =>
  render(
    <TrainingProvider>
      <TestConsumer />
    </TrainingProvider>,
  );

// ============================================================
// TESTS
// ============================================================

describe("TrainingContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    trainingContext = null;

    mocks.routeView = undefined;
    mocks.isDark = false;

    document.documentElement.classList.remove("dark");

    mocks.loadTraining.mockResolvedValue(trainingData);

    mocks.getPackages.mockResolvedValue([]);

    mocks.listPackages.mockResolvedValue([]);

    mocks.extractPackage.mockResolvedValue({
      PackageID: "PKG-001",
      status: "READY",
    });

    mocks.anyUnpacking.mockReturnValue(false);

    mocks.fromServer.mockImplementation((row) => row);

    mocks.mergePackages.mockImplementation((...groups) => groups.flat());
  });

  afterEach(() => {
    document.documentElement.classList.remove("dark");
    vi.restoreAllMocks();
  });

  // ==========================================================
  // INITIAL STATE
  // ==========================================================

  it("starts on the training hub by default", () => {
    setup();

    expect(screen.getByTestId("current-view")).toHaveTextContent("hub");

    expect(screen.getByTestId("active-tab")).toHaveTextContent("paths");
  });

  it("starts on the storage room when route view is storage", () => {
    mocks.routeView = "storage";

    setup();

    expect(screen.getByTestId("current-view")).toHaveTextContent("individual");

    expect(screen.getByTestId("active-tab")).toHaveTextContent("videos");
  });

  it("starts on reports when route view is reports", () => {
    mocks.routeView = "reports";

    setup();

    expect(screen.getByTestId("current-view")).toHaveTextContent("reports");
  });

  it("starts on requests when route view is requests", () => {
    mocks.routeView = "requests";

    setup();

    expect(screen.getByTestId("current-view")).toHaveTextContent("requests");
  });

  // ==========================================================
  // LOADING TRAINING DATA
  // ==========================================================

  it("loads training catalogue data", async () => {
    setup();

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    expect(mocks.loadTraining).toHaveBeenCalledWith({
      force: true,
    });

    expect(screen.getByTestId("paths-count")).toHaveTextContent("3");

    expect(screen.getByTestId("videos-count")).toHaveTextContent("1");

    expect(screen.getByTestId("quizzes-count")).toHaveTextContent("1");

    expect(screen.getByTestId("certificates-count")).toHaveTextContent("1");
  });

  it("filters out unpublished training paths", async () => {
    setup();

    await waitFor(() => {
      expect(screen.getByTestId("filtered-count")).toHaveTextContent("2");
    });
  });

  it("filters training paths by search", async () => {
    setup();

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    act(() => {
      trainingContext.setSearch("phishing");
    });

    expect(screen.getByTestId("filtered-count")).toHaveTextContent("1");

    expect(screen.getByTestId("search")).toHaveTextContent("phishing");
  });

  // ==========================================================
  // VIEW STATE
  // ==========================================================

  it("updates the current view", () => {
    setup();

    act(() => {
      trainingContext.setCurrentView("reports");
    });

    expect(screen.getByTestId("current-view")).toHaveTextContent("reports");
  });

  // ==========================================================
  // TOAST
  // ==========================================================

  it("shows a toast message", () => {
    setup();

    act(() => {
      trainingContext.showToast("Training saved successfully", "success");
    });

    expect(screen.getByTestId("toast")).toHaveTextContent(
      "Training saved successfully",
    );

    expect(trainingContext.toastMessage).toEqual({
      message: "Training saved successfully",
      type: "success",
      title: undefined,
    });
  });

  // ==========================================================
  // LAUNCHING CONTENT
  // ==========================================================

  it("launches a training pathway", () => {
    setup();

    const path = {
      TrainingPathID: "TP-001",
    };

    act(() => {
      trainingContext.handleLaunchPathway(path);
    });

    expect(trainingContext.activeInteractivePath).toEqual(path);
  });

  it("launches a standalone package", () => {
    setup();

    const pkg = {
      PackageID: "PKG-001",
    };

    act(() => {
      trainingContext.handleLaunchStandalone(pkg);
    });

    expect(trainingContext.launchStandalonePkg).toEqual(pkg);
  });

  // ==========================================================
  // PACKAGE DATA
  // ==========================================================

  it("loads packages from the server", async () => {
    mocks.listPackages.mockResolvedValue([
      {
        PackageID: "PKG-001",
        status: "READY",
      },
    ]);

    setup();

    await waitFor(() => {
      expect(screen.getByTestId("packages-count")).toHaveTextContent("2");
    });

    expect(mocks.listPackages).toHaveBeenCalled();
  });

  it("retries package extraction", async () => {
    setup();

    await act(async () => {
      await trainingContext.retryPackageUnpack("PKG-001");
    });

    expect(mocks.extractPackage).toHaveBeenCalledWith("PKG-001");
  });

  // ==========================================================
  // ERROR HANDLING
  // ==========================================================

  it("handles training catalogue loading errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.loadTraining.mockRejectedValue(new Error("Training API unavailable"));

    setup();

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    expect(trainingContext.trainingLoad.error?.message).toBe(
      "Training API unavailable",
    );
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("uses dark mode from user context", () => {
    mocks.isDark = true;

    setup();

    expect(screen.getByTestId("theme")).toHaveTextContent("true");
  });

  // ==========================================================
  // OPTIONAL CONTEXT
  // ==========================================================

  it("returns null for optional training context outside provider", async () => {
    const { useOptionalTraining } = await import("./TrainingContext");

    const OptionalConsumer = () => {
      const context = useOptionalTraining();

      return <span>{context === null ? "No Provider" : "Provider"}</span>;
    };

    render(<OptionalConsumer />);

    expect(screen.getByText("No Provider")).toBeInTheDocument();
  });
});
