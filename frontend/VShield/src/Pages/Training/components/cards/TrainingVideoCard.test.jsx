import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { TrainingVideoCard } from "./TrainingVideoCard";

// ============================================================
// MOCKS
// ============================================================

vi.mock("../shared/VideoThumbnail", () => ({
  VideoThumbnail: ({ videoSrc }) => (
    <div data-testid="video-thumbnail">{videoSrc}</div>
  ),
}));

vi.mock("../utility/colorHelpers", () => ({
  CARD_THEME_COLORS: {
    video: {
      parentBg: "#FFEFCE",
      border: "#FFE19C",
    },
  },

  getDynamicButtonBg: vi.fn(() => "#F59E0B"),
}));

// ============================================================
// TEST DATA
// ============================================================

const video = {
  TrainingVideoID: "TV-001",
  TrainingVideoName: "Phishing Awareness Video",
  Description: "Training video about phishing attacks",
  TrainingVideo: "/videos/phishing.mp4",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  video,
  isDark: false,
  onPreview: vi.fn(),
  onEdit: vi.fn(),
  isSelected: false,
  onSelect: undefined,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<TrainingVideoCard {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingVideoCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onPreview = vi.fn();
    defaultProps.onEdit = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders video details", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Phishing Awareness Video",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("TV-001")).toBeInTheDocument();

    expect(
      screen.getByText("Training video about phishing attacks"),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // VIDEO THUMBNAIL
  // ==========================================================

  it("renders video thumbnail", () => {
    setup();

    expect(screen.getByTestId("video-thumbnail")).toBeInTheDocument();

    expect(screen.getByText("/videos/phishing.mp4")).toBeInTheDocument();
  });

  // ==========================================================
  // PREVIEW BUTTON
  // ==========================================================

  it("opens video preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^preview$/i,
      }),
    );

    expect(defaultProps.onPreview).toHaveBeenCalledWith(video);

    expect(defaultProps.onPreview).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // EDIT BUTTON
  // ==========================================================

  it("opens video editor", () => {
    setup();

    fireEvent.click(screen.getByTitle("Edit / Manage Video"));

    expect(defaultProps.onEdit).toHaveBeenCalledWith(video);

    expect(defaultProps.onPreview).not.toHaveBeenCalled();
  });

  // ==========================================================
  // CARD CLICK
  // ==========================================================

  it("opens preview when card is clicked", () => {
    setup();

    fireEvent.click(
      screen.getByRole("heading", {
        name: "Phishing Awareness Video",
      }),
    );

    expect(defaultProps.onPreview).toHaveBeenCalledWith(video);
  });

  // ==========================================================
  // VIDEO SELECTION
  // ==========================================================

  it("selects video when onSelect is provided", () => {
    const onSelect = vi.fn();

    setup({
      onSelect,
    });

    fireEvent.click(
      screen.getByRole("heading", {
        name: "Phishing Awareness Video",
      }),
    );

    expect(onSelect).toHaveBeenCalledTimes(1);

    expect(defaultProps.onPreview).not.toHaveBeenCalled();
  });

  // ==========================================================
  // CLICK PROPAGATION
  // ==========================================================

  it("does not select video when Edit is clicked", () => {
    const onSelect = vi.fn();

    setup({
      onSelect,
    });

    fireEvent.click(screen.getByTitle("Edit / Manage Video"));

    expect(defaultProps.onEdit).toHaveBeenCalledWith(video);

    expect(onSelect).not.toHaveBeenCalled();
  });

  // ==========================================================
  // OPTIONAL EDIT BUTTON
  // ==========================================================

  it("hides Edit button when onEdit is missing", () => {
    setup({
      onEdit: undefined,
    });

    expect(screen.queryByTitle("Edit / Manage Video")).not.toBeInTheDocument();
  });

  // ==========================================================
  // SELECTED STATE
  // ==========================================================

  it("renders selected video state", () => {
    setup({
      isSelected: true,
    });

    expect(
      screen.getByRole("heading", {
        name: "Phishing Awareness Video",
      }),
    ).toBeInTheDocument();

    expect(screen.getByTestId("video-thumbnail")).toBeInTheDocument();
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
        name: "Phishing Awareness Video",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^preview$/i,
      }),
    ).toBeInTheDocument();
  });
});
