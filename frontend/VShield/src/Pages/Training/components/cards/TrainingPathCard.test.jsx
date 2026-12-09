import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { TrainingPathCard } from "./TrainingPathCard";

// ============================================================
// MOCK COVER IMAGE SERVICE
// ============================================================

vi.mock("../../../../services/coverCatalogue", () => ({
  coverImageUrl: vi.fn((name) => `/covers/${name}`),
}));

// ============================================================
// TEST DATA
// ============================================================

const path = {
  TrainingPathID: "TP-001",
  TrainingPathName: "Security Awareness Path",
  Description: "Security training for employees",
  CreatedOn: "08-Dec-2026",

  UsedTime: 30,

  status: "Published",

  isZipPath: false,

  "Thumbnail(CoverImage)": "CovImg-001.png",

  TrainingVideoAttached: ["VID-001", "VID-002"],

  TrainingQuizAttached: ["QUIZ-001"],

  TrainingCertificateAttached: ["CERT-001"],
};

const videos = [
  {
    TrainingVideoID: "VID-001",
    TrainingVideoName: "Phishing Video",
  },
  {
    TrainingVideoID: "VID-002",
    TrainingVideoName: "Security Video",
  },
];

const quizzes = [
  {
    TrainingQuizID: "QUIZ-001",
    TrainingQuizName: "Security Quiz",

    TrainingCompletionThreshold: 70,

    QuizData: {
      Question01: {},
      Question02: {},
      Question03: {},
    },
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  path,
  videos,
  quizzes,

  isDark: false,

  onLaunch: vi.fn(),
  onEdit: vi.fn(),
  onSendForApproval: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<TrainingPathCard {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingPathCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onLaunch = vi.fn();
    defaultProps.onEdit = vi.fn();
    defaultProps.onSendForApproval = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders training path details", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Security Awareness Path",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(
      screen.getByText(/security training for employees/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // COVER IMAGE
  // ==========================================================

  it("renders training path cover image", () => {
    setup();

    expect(screen.getByAltText("Security Awareness Path")).toHaveAttribute(
      "src",
      "/covers/CovImg-001.png",
    );
  });

  // ==========================================================
  // LAUNCH
  // ==========================================================

  it("launches training path using Open button", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^open$/i,
      }),
    );

    expect(defaultProps.onLaunch).toHaveBeenCalledWith(path);

    expect(defaultProps.onLaunch).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // DETAILS
  // ==========================================================

  it("opens path details", () => {
    setup();

    fireEvent.click(screen.getByTitle("Open Details"));

    expect(defaultProps.onLaunch).toHaveBeenCalledWith(path);
  });

  // ==========================================================
  // EDIT
  // ==========================================================

  it("opens training path editor", () => {
    setup();

    fireEvent.click(screen.getByTitle("Edit / Manage Path"));

    expect(defaultProps.onEdit).toHaveBeenCalledWith(path);

    expect(defaultProps.onLaunch).not.toHaveBeenCalled();
  });

  // ==========================================================
  // ATTACHED ASSETS
  // ==========================================================

  it("shows attached video and quiz information", () => {
    setup();

    expect(screen.getByText("2 Videos")).toBeInTheDocument();

    expect(screen.getByText("3 Qs")).toBeInTheDocument();

    expect(screen.getByText("Pass: 70%")).toBeInTheDocument();
  });

  // ==========================================================
  // ZIP PACKAGE
  // ==========================================================

  it("shows ZIP package information", () => {
    setup({
      path: {
        ...path,
        isZipPath: true,
      },
    });

    expect(screen.getByText("Zip Sandbox")).toBeInTheDocument();

    expect(screen.getByText("Interactive Package")).toBeInTheDocument();
  });

  // ==========================================================
  // PENDING STATUS
  // ==========================================================

  it("shows Pending status", () => {
    setup({
      path: {
        ...path,
        status: "Pending",
      },
    });

    expect(screen.getByText("Pending")).toBeInTheDocument();
  });

  // ==========================================================
  // REJECTED STATUS
  // ==========================================================

  it("shows Rejected status", () => {
    setup({
      path: {
        ...path,
        status: "Rejected",
        rejectionMessage: "Training content needs improvement",
      },
    });

    expect(screen.getByText("Rejected")).toBeInTheDocument();

    expect(
      screen.getByTitle("Training content needs improvement"),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // RESUBMIT
  // ==========================================================

  it("resubmits rejected training path", () => {
    const rejectedPath = {
      ...path,
      status: "Rejected",
    };

    setup({
      path: rejectedPath,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /resubmit/i,
      }),
    );

    expect(defaultProps.onSendForApproval).toHaveBeenCalledWith(rejectedPath);

    expect(defaultProps.onLaunch).not.toHaveBeenCalled();
  });

  // ==========================================================
  // CLICK PROPAGATION
  // ==========================================================

  it("does not launch path when Edit is clicked", () => {
    setup();

    fireEvent.click(screen.getByTitle("Edit / Manage Path"));

    expect(defaultProps.onEdit).toHaveBeenCalledTimes(1);

    expect(defaultProps.onLaunch).not.toHaveBeenCalled();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(
      screen.getByRole("heading", {
        name: "Security Awareness Path",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^open$/i,
      }),
    ).toBeInTheDocument();
  });
});
