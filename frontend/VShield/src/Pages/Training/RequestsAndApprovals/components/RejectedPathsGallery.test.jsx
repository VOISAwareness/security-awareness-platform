import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import RejectedPathsGallery from "./RejectedPathsGallery";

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
    status: "Rejected",
    CreatedOn: "2026-01-10",
    createdBy: "creator@vodafone.com",
    approvedBy: "john.smith@vodafone.com",
    rejectionMessage: "Training content is incomplete.",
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
    status: "Rejected",
    CreatedOn: "2026-02-10",
    createdBy: "creator2@vodafone.com",
    approvedBy: "manager.one@vodafone.com",
    NotificationMessage: "Please update the training videos.",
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

  onEdit: vi.fn(),
  onSendForApproval: vi.fn(),
  onLaunch: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<RejectedPathsGallery {...defaultProps} {...props} />);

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

describe("RejectedPathsGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onEdit = vi.fn();
    defaultProps.onSendForApproval = vi.fn();
    defaultProps.onLaunch = vi.fn();
  });

  it("renders only rejected paths", () => {
    setup();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.queryByText("Published Training")).not.toBeInTheDocument();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  it("shows empty state when no rejected paths exist", () => {
    setup({
      paths: [paths[2]],
    });

    expect(
      screen.getByText(/no rejected training paths found/i),
    ).toBeInTheDocument();
  });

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

  it("sorts paths by oldest date", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Paths"), {
      target: {
        value: "Oldest Date",
      },
    });

    const titles = screen.getAllByRole("heading", {
      level: 4,
    });

    expect(titles[0]).toHaveTextContent("Phishing Awareness");

    expect(titles[1]).toHaveTextContent("Cyber Security");
  });

  it("edits a rejected path", () => {
    setup();

    searchForPath("TP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /settings/i,
      }),
    );

    expect(defaultProps.onEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathID: "TP-001",
      }),
    );
  });

  it("sends a rejected path for approval", () => {
    setup();

    searchForPath("TP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /send for approval/i,
      }),
    );

    expect(defaultProps.onSendForApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathID: "TP-001",
      }),
    );
  });

  it("opens path viewer when onLaunch is provided", () => {
    setup();

    searchForPath("TP-001");

    fireEvent.click(screen.getByTitle("View Full Specifications"));

    expect(defaultProps.onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathID: "TP-001",
      }),
    );
  });

  it("opens and closes specifications when onLaunch is absent", () => {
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

    expect(
      screen.getByText(/rejection feedback & remarks/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Phishing Video")).toBeInTheDocument();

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
  });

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
