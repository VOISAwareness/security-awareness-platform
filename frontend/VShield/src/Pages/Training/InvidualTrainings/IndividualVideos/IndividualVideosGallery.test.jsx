import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import IndividualVideosGallery from "./IndividualVideosGallery";

// ============================================================
// MOCK CHILD COMPONENTS
// ============================================================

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

      <span data-testid="video-count">{count}</span>

      <input
        aria-label="Search Videos"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <select
        aria-label="Sort Videos"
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

vi.mock("../../components/cards/TrainingVideoCard", () => ({
  TrainingVideoCard: ({ video, onPreview, onEdit }) => (
    <div data-testid="video-card">
      <span>{video.TrainingVideoName}</span>

      <button type="button" onClick={() => onPreview(video)}>
        Preview {video.TrainingVideoID}
      </button>

      <button type="button" onClick={() => onEdit(video)}>
        Edit {video.TrainingVideoID}
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const videos = [
  {
    TrainingVideoID: "VID-001",
    TrainingVideoName: "Phishing Awareness",
    CreatedOn: "2026-01-10",
    updatedAt: "2026-01-15",
    ExpiryDate: "2026-12-20",
  },
  {
    TrainingVideoID: "VID-002",
    TrainingVideoName: "Cyber Security",
    CreatedOn: "2026-02-10",
    updatedAt: "2026-02-15",
    ExpiryDate: "2026-11-20",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  videos,
  search: "",
  setSearch: vi.fn(),
  isDark: false,
  setActiveVideo: vi.fn(),
  setEditingVideo: vi.fn(),
  setShowVideoUploader: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<IndividualVideosGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("IndividualVideosGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders video modules", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Video Modules",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.getByTestId("video-count")).toHaveTextContent("2");
  });

  it("filters videos by name", () => {
    setup({
      search: "phishing",
    });

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.queryByText("Cyber Security")).not.toBeInTheDocument();
  });

  it("filters videos by ID", () => {
    setup({
      search: "VID-002",
    });

    expect(screen.getByText("Cyber Security")).toBeInTheDocument();

    expect(screen.queryByText("Phishing Awareness")).not.toBeInTheDocument();
  });

  it("sorts videos by oldest created date", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Videos"), {
      target: {
        value: "Oldest Created Date",
      },
    });

    const cards = screen.getAllByTestId("video-card");

    expect(cards[0]).toHaveTextContent("Phishing Awareness");

    expect(cards[1]).toHaveTextContent("Cyber Security");
  });

  it("opens video preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Preview VID-001",
      }),
    );

    expect(defaultProps.setActiveVideo).toHaveBeenCalledWith(videos[0]);
  });

  it("opens video editor", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit VID-001",
      }),
    );

    expect(defaultProps.setEditingVideo).toHaveBeenCalledWith(videos[0]);
  });

  it("opens video uploader", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /add video/i,
      }),
    );

    expect(defaultProps.setShowVideoUploader).toHaveBeenCalledWith(true);
  });

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Video Modules",
      }),
    ).toBeInTheDocument();
  });
});
