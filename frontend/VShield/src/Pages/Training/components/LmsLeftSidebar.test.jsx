import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import LmsLeftSidebar from "./LmsLeftSidebar";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  context: {},
}));

// ============================================================
// TRAINING CONTEXT MOCK
// ============================================================

vi.mock("../TrainingContext", () => ({
  useTraining: () => mocks.context,
}));

// ============================================================
// NAVIGATION STYLES MOCK
// ============================================================

vi.mock("./shared/navButtonClasses", () => ({
  navButtonClasses: () => "",
  navButtonSubtitleClasses: () => "",
}));

// ============================================================
// DEFAULT CONTEXT
// ============================================================

const createContext = () => ({
  isDark: false,

  currentView: "paths",
  setCurrentView: vi.fn(),

  pathsSubTab: "all",
  setPathsSubTab: vi.fn(),

  setEditingPath: vi.fn(),
  setShowPathCreator: vi.fn(),

  individualSubTab: "videos",
  setIndividualSubTab: vi.fn(),

  setActiveVideo: vi.fn(),
  setActiveQuiz: vi.fn(),
  setActiveCert: vi.fn(),
  setLaunchStandalonePkg: vi.fn(),

  setShowVideoUploader: vi.fn(),
  setShowQuizCreator: vi.fn(),
  setShowCertCreator: vi.fn(),

  setEditingVideo: vi.fn(),
  setEditingQuiz: vi.fn(),
  setEditingCert: vi.fn(),
});

// ============================================================
// SETUP
// ============================================================

const setup = (overrides = {}) => {
  mocks.context = {
    ...createContext(),
    ...overrides,
  };

  return render(<LmsLeftSidebar />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("LmsLeftSidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================
  // TRAINING PATHS
  // ==========================================================

  it("renders Training Paths and Courses", () => {
    setup();

    expect(screen.getByText("All Training Paths")).toBeInTheDocument();

    expect(screen.getByText("All Courses")).toBeInTheDocument();
  });

  it("opens All Training Paths", () => {
    setup({
      pathsSubTab: "courses",
    });

    fireEvent.click(screen.getByText("All Training Paths"));

    expect(mocks.context.setPathsSubTab).toHaveBeenCalledWith("all");

    expect(mocks.context.setEditingPath).toHaveBeenCalledWith(null);

    expect(mocks.context.setShowPathCreator).toHaveBeenCalledWith(false);

    expect(mocks.context.setCurrentView).toHaveBeenCalledWith("paths");
  });

  it("opens All Courses", () => {
    setup();

    fireEvent.click(screen.getByText("All Courses"));

    expect(mocks.context.setPathsSubTab).toHaveBeenCalledWith("courses");

    expect(mocks.context.setCurrentView).toHaveBeenCalledWith("paths");
  });

  // ============================================================
  // INDIVIDUAL TRAINING TABS
  // ============================================================

  it("renders individual training tabs", () => {
    setup({
      currentView: "individual",
    });

    expect(screen.getByText("Individual Videos")).toBeInTheDocument();

    expect(screen.getByText("Individual Quizzes")).toBeInTheDocument();

    expect(screen.getByText("Certificates")).toBeInTheDocument();

    expect(screen.getByText("Training Packages")).toBeInTheDocument();
  });

  it("opens Videos tab", () => {
    setup({
      currentView: "individual",
      individualSubTab: "quizzes",
    });

    fireEvent.click(screen.getByText("Individual Videos"));

    expect(mocks.context.setIndividualSubTab).toHaveBeenCalledWith("videos");

    expect(mocks.context.setCurrentView).toHaveBeenCalledWith("individual");
  });

  it("opens Quizzes tab", () => {
    setup({
      currentView: "individual",
      individualSubTab: "videos",
    });

    fireEvent.click(screen.getByText("Individual Quizzes"));

    expect(mocks.context.setIndividualSubTab).toHaveBeenCalledWith("quizzes");

    expect(mocks.context.setCurrentView).toHaveBeenCalledWith("individual");
  });

  it("opens Certificates tab", () => {
    setup({
      currentView: "individual",
      individualSubTab: "videos",
    });

    fireEvent.click(screen.getByText("Certificates"));

    expect(mocks.context.setIndividualSubTab).toHaveBeenCalledWith(
      "certificates",
    );

    expect(mocks.context.setCurrentView).toHaveBeenCalledWith("individual");
  });

  it("opens Packages tab", () => {
    setup({
      currentView: "individual",
      individualSubTab: "videos",
    });

    fireEvent.click(screen.getByText("Training Packages"));

    expect(mocks.context.setIndividualSubTab).toHaveBeenCalledWith("packages");

    expect(mocks.context.setCurrentView).toHaveBeenCalledWith("individual");
  });

  // ============================================================
  // CLEAR ACTIVE STATES
  // ============================================================

  it("clears active viewers and editors when switching tabs", () => {
    setup({
      currentView: "individual",
      individualSubTab: "videos",
    });

    fireEvent.click(screen.getByText("Individual Quizzes"));

    expect(mocks.context.setActiveVideo).toHaveBeenCalledWith(null);

    expect(mocks.context.setActiveQuiz).toHaveBeenCalledWith(null);

    expect(mocks.context.setActiveCert).toHaveBeenCalledWith(null);

    expect(mocks.context.setLaunchStandalonePkg).toHaveBeenCalledWith(null);

    expect(mocks.context.setShowVideoUploader).toHaveBeenCalledWith(false);

    expect(mocks.context.setShowQuizCreator).toHaveBeenCalledWith(false);

    expect(mocks.context.setShowCertCreator).toHaveBeenCalledWith(false);

    expect(mocks.context.setEditingVideo).toHaveBeenCalledWith(null);

    expect(mocks.context.setEditingQuiz).toHaveBeenCalledWith(null);

    expect(mocks.context.setEditingCert).toHaveBeenCalledWith(null);
  });

  // ============================================================
  // SAME TAB
  // ============================================================

  it("does not clear active states when clicking the same tab", () => {
    setup({
      currentView: "individual",
      individualSubTab: "videos",
    });

    fireEvent.click(screen.getByText("Individual Videos"));

    expect(mocks.context.setActiveVideo).not.toHaveBeenCalled();

    expect(mocks.context.setEditingVideo).not.toHaveBeenCalled();

    expect(mocks.context.setIndividualSubTab).toHaveBeenCalledWith("videos");
  });
});
