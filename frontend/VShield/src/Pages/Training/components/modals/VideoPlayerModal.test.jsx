import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { VideoPlayerModal } from "./VideoPlayerModal";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  isDark: false,
}));

vi.mock("./helpers", () => ({
  useIsDarkMode: () => mocks.isDark,
}));

vi.mock("../shared/GlassmorphicBackdrop", () => ({
  GlassmorphicBackdrop: ({ children, onClose, isDark }) => (
    <div data-testid="video-backdrop" data-dark={String(isDark)}>
      {children}

      <button type="button" onClick={onClose}>
        Close Backdrop
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const video = {
  TrainingVideoID: "TV-001",
  TrainingVideoName: "Phishing Awareness Video",
  Description: "Training video about phishing attacks",
  TrainingVideo: "/videos/phishing.mp4",
  CreatedOn: "08-Dec-2026",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const createProps = () => ({
  video,
  onClose: vi.fn(),
  isInline: true,
});

// ============================================================
// SETUP
// ============================================================

let props;

const setup = (overrides = {}) => {
  props = {
    ...createProps(),
    ...overrides,
  };

  return render(<VideoPlayerModal {...props} />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("VideoPlayerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isDark = false;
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

    expect(
      screen.getByText("Training video about phishing attacks"),
    ).toBeInTheDocument();

    expect(screen.getByText("Video Format: MP4 / H.264")).toBeInTheDocument();

    expect(screen.getByText("Created On: 08-Dec-2026")).toBeInTheDocument();
  });

  // ==========================================================
  // VIDEO PLAYER
  // ==========================================================

  it("renders video player", () => {
    const { container } = setup();

    const player = container.querySelector("video");

    expect(player).toBeInTheDocument();
  });

  // ==========================================================
  // VIDEO SOURCE
  // ==========================================================

  it("uses correct video source", () => {
    const { container } = setup();

    const player = container.querySelector("video");

    expect(player).toHaveAttribute("src", "/videos/phishing.mp4");

    expect(player).toHaveAttribute("controls");
    expect(player).toHaveAttribute("autoplay");
  });

  // ==========================================================
  // HEADER CLOSE
  // ==========================================================

  it("closes viewer using header X button", () => {
    setup();

    fireEvent.click(screen.getByTitle("Close"));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // FOOTER CLOSE
  // ==========================================================

  it("closes viewer using footer CLOSE button", () => {
    setup();

    fireEvent.click(screen.getByText("CLOSE"));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // VIDEO PLAY AND PAUSE
  // ==========================================================

  it("handles video play and pause events", () => {
    const { container } = setup();

    const player = container.querySelector("video");

    fireEvent.play(player);
    fireEvent.pause(player);

    expect(player).toBeInTheDocument();
  });

  // ==========================================================
  // INLINE MODE
  // ==========================================================

  it("renders inline without backdrop", () => {
    setup({
      isInline: true,
    });

    expect(screen.queryByTestId("video-backdrop")).not.toBeInTheDocument();
  });

  // ==========================================================
  // MODAL MODE
  // ==========================================================

  it("renders inside backdrop", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByTestId("video-backdrop")).toBeInTheDocument();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup({
      isInline: false,
    });

    expect(screen.getByTestId("video-backdrop")).toHaveAttribute(
      "data-dark",
      "true",
    );

    expect(
      screen.getByRole("heading", {
        name: "Phishing Awareness Video",
      }),
    ).toBeInTheDocument();
  });
});
