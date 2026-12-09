import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { AllTrainingPathGallery } from "./TrainingPathAllGallery";

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../../../services/coverCatalogue", () => ({
  useCovers: () => [],
}));

vi.mock("../../components/shared/TrainingGalleryPanel", () => ({
  default: ({
    title,
    count,
    search,
    setSearch,
    sortBy,
    setSortBy,
    actionButton,
    children,
  }) => (
    <div>
      <h2>{title}</h2>

      <span data-testid="count">{count}</span>

      <input
        aria-label="Search Training"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <select
        aria-label="Sort Training"
        value={sortBy}
        onChange={(e) => setSortBy(e.target.value)}
      >
        <option>Latest Created Date</option>
        <option>Oldest Created Date</option>
        <option>Latest Updated</option>
        <option>Shortest Expiring Date</option>
      </select>

      {actionButton}

      {children}
    </div>
  ),
}));

vi.mock("../../components/cards/TrainingPathCard", () => ({
  TrainingPathCard: ({ path, onLaunch, onEdit, onSendForApproval }) => (
    <div data-testid="training-path-card">
      <span>{path.TrainingPathName}</span>

      <button type="button" onClick={() => onLaunch(path)}>
        Launch {path.TrainingPathID}
      </button>

      <button type="button" onClick={() => onEdit(path)}>
        Edit {path.TrainingPathID}
      </button>

      <button type="button" onClick={() => onSendForApproval(path)}>
        Approve {path.TrainingPathID}
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const paths = [
  {
    TrainingPathID: "TP-001",
    TrainingPathName: "Phishing Awareness",
    CreatedOn: "2026-01-10",
    updatedAt: "2026-01-15",
    ExpiryDate: "2026-12-20",
  },
  {
    TrainingPathID: "TP-002",
    TrainingPathName: "Cyber Security",
    CreatedOn: "2026-02-10",
    updatedAt: "2026-02-15",
    ExpiryDate: "2026-11-20",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  paths,
  videos: [],
  quizzes: [],
  certificates: [],
  isDark: false,
  search: "",
  setSearch: vi.fn(),
  handleLaunchPathway: vi.fn(),
  onEdit: vi.fn(),
  onSendForApproval: vi.fn(),
  onCreateClick: vi.fn(),
  isCourseTab: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<AllTrainingPathGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("AllTrainingPathGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders training paths", () => {
    setup();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.getByTestId("count")).toHaveTextContent("2");
  });

  it("filters paths by name", () => {
    setup({
      search: "phishing",
    });

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.queryByText("Cyber Security")).not.toBeInTheDocument();
  });

  it("filters paths by ID", () => {
    setup({
      search: "TP-002",
    });

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.queryByText("Phishing Awareness")).not.toBeInTheDocument();
  });

  it("changes sorting", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Training"), {
      target: {
        value: "Oldest Created Date",
      },
    });

    expect(screen.getByLabelText("Sort Training")).toHaveValue(
      "Oldest Created Date",
    );
  });

  it("opens create training path", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /add training path/i,
      }),
    );

    expect(defaultProps.onCreateClick).toHaveBeenCalledTimes(1);
  });

  it("renders course tab", () => {
    setup({
      isCourseTab: true,
    });

    expect(
      screen.getByRole("heading", {
        name: "Courses",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /add course/i,
      }),
    ).toBeInTheDocument();
  });

  it("launches and edits a training path", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Launch TP-001",
      }),
    );

    expect(defaultProps.handleLaunchPathway).toHaveBeenCalledWith(paths[0]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit TP-001",
      }),
    );

    expect(defaultProps.onEdit).toHaveBeenCalledWith(paths[0]);
  });

  it("sends a path for approval", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve TP-001",
      }),
    );

    expect(defaultProps.onSendForApproval).toHaveBeenCalledWith(paths[0]);
  });
});
