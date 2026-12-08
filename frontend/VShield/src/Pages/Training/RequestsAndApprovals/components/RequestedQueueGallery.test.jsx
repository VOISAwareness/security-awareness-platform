import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import RequestedQueueGallery from "./RequestedQueueGallery";

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../../../shared/dateTime", () => ({
  formatShortDate: vi.fn((value) => value || "N/A"),
}));

vi.mock("../../components/shared/SortDropdown", () => ({
  default: ({ value, onChange, options }) => (
    <select
      aria-label="Sort Paths"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const paths = [
  {
    TrainingPathID: "TP-001",
    TrainingPathName: "Phishing Awareness",
    Description: "Phishing training path",
    status: "Pending",
    CreatedOn: "2026-01-10",
    createdBy: "creator@vodafone.com",
    UsedTime: 20,
    TrainingVideoAttached: ["VID-001"],
    TrainingQuizAttached: ["QUIZ-001"],
    TrainingCertificateAttached: ["CERT-001"],
    isAlwaysAvailable: false,
  },
  {
    TrainingPathID: "TP-002",
    TrainingPathName: "Cyber Security",
    Description: "Cyber security training",
    status: "Pending",
    CreatedOn: "2026-02-10",
    createdBy: "creator2@vodafone.com",
    UsedTime: 30,
    TrainingVideoAttached: [],
    TrainingQuizAttached: [],
    TrainingCertificateAttached: [],
    isAlwaysAvailable: true,
  },
  {
    TrainingPathID: "TP-003",
    TrainingPathName: "Published Training",
    status: "Published",
    CreatedOn: "2026-03-10",
  },
];

const videos = [
  {
    TrainingVideoID: "VID-001",
    TrainingVideoName: "Phishing Video",
  },
];

const quizzes = [
  {
    TrainingQuizID: "QUIZ-001",
    TrainingQuizName: "Security Quiz",
    QuizData: {
      question1: {},
      question2: {},
    },
    TrainingCompletionThreshold: 70,
  },
];

const certificates = [
  {
    TrainingCertificateID: "CERT-001",
    TrainingCertificateName: "Security Certificate",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  paths,
  videos,
  quizzes,
  certificates,

  isDark: false,

  onLaunch: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<RequestedQueueGallery {...defaultProps} {...props} />);

const searchForPath = (value) => {
  fireEvent.change(screen.getByPlaceholderText(/search by path id or title/i), {
    target: {
      value,
    },
  });
};

// ============================================================
// TESTS
// ============================================================

describe("RequestedQueueGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onLaunch = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders only pending training paths", () => {
    setup();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.queryByText("Published Training")).not.toBeInTheDocument();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY STATE
  // ==========================================================

  it("shows empty state when no pending paths exist", () => {
    setup({
      paths: [paths[2]],
    });

    expect(
      screen.getByText(
        /no training paths currently waiting in your request queue/i,
      ),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // SEARCH
  // ==========================================================

  it("filters paths by ID", () => {
    setup();

    searchForPath("TP-001");

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.queryByText("Cyber Security")).not.toBeInTheDocument();
  });

  it("filters paths by name", () => {
    setup();

    searchForPath("cyber");

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.queryByText("Phishing Awareness")).not.toBeInTheDocument();
  });

  // ==========================================================
  // SORTING
  // ==========================================================

  it("sorts paths by oldest request date", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Paths"), {
      target: {
        value: "Oldest Request Date",
      },
    });

    const titles = screen.getAllByRole("heading", {
      level: 4,
    });

    expect(titles[0]).toHaveTextContent("Phishing Awareness");

    expect(titles[1]).toHaveTextContent("Cyber Security");
  });

  // ==========================================================
  // LAUNCH
  // ==========================================================

  it("launches a pending training path", () => {
    setup();

    searchForPath("TP-001");

    fireEvent.click(screen.getByTitle("View Full Specifications"));

    expect(defaultProps.onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathID: "TP-001",
      }),
    );
  });

  // ==========================================================
  // DETAILS MODAL
  // ==========================================================

  it("opens specifications when onLaunch is absent", () => {
    setup({
      onLaunch: undefined,
    });

    searchForPath("TP-001");

    fireEvent.click(screen.getByTitle("View Full Specifications"));

    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Phishing Video")).toBeInTheDocument();

    expect(screen.getByText(/security quiz/i)).toBeInTheDocument();

    expect(screen.getByText("Security Certificate")).toBeInTheDocument();
  });

  it("closes the specifications modal", () => {
    setup({
      onLaunch: undefined,
    });

    searchForPath("TP-001");

    fireEvent.click(screen.getByTitle("View Full Specifications"));

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: /go back/i,
      }),
    ).not.toBeInTheDocument();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();
  });

  // ==========================================================
  // PENDING STATUS
  // ==========================================================

  it("shows pending status", () => {
    setup();

    expect(screen.getAllByText("Pending")).toHaveLength(2);
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/search by path id or title/i),
    ).toBeInTheDocument();
  });
});
