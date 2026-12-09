import { act, fireEvent, render, screen } from "@testing-library/react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CreateNewVideos from "./CreateNewVideos";

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../components/modals/helpers", () => ({
  useIsDarkMode: () => false,
}));

vi.mock("../../../../shared/dateTime", () => ({
  nowInAppZone: () => new Date("2026-12-08T10:00:00Z"),
}));

vi.mock("../../../../GlobalComponents/Overlay", () => ({
  default: ({ children }) => <div>{children}</div>,
}));

// ============================================================
// TEST DATA
// ============================================================

const editingVideo = {
  TrainingVideoID: "VID-001",
  TrainingVideoName: "Phishing Awareness",
  Description: "Existing video description",
  TrainingVideo: "/videos/phishing.mp4",
  CreatedOn: "01-Dec-2026",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  onSave: vi.fn(),
  onClose: vi.fn(),
  onDelete: vi.fn(),
  editingVideo: null,
  isInline: true,
};

// ============================================================
// HELPERS
// ============================================================

const setup = (props = {}) =>
  render(<CreateNewVideos {...defaultProps} {...props} />);

const uploadVideo = (filename = "phishing_awareness.mp4") => {
  const file = new File(["video content"], filename, {
    type: "video/mp4",
  });

  const input = document.querySelector('input[type="file"]');

  fireEvent.change(input, {
    target: {
      files: [file],
    },
  });

  return file;
};

const completeSave = () => {
  act(() => {
    vi.advanceTimersByTime(1200);
  });
};

// ============================================================
// TESTS
// ============================================================

describe("CreateNewVideos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();

    vi.stubGlobal(
      "confirm",
      vi.fn(() => true),
    );

    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:video-preview"),
    });

    defaultProps.onSave = vi.fn();
    defaultProps.onClose = vi.fn();
    defaultProps.onDelete = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // ==========================================================
  // INITIAL RENDERING
  // ==========================================================

  it("renders Add New Video form", () => {
    setup();

    expect(screen.getByText("Add New Video")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/deceptive hyperlinks/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /save video/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // FILE UPLOAD
  // ==========================================================

  it("uploads a video file and generates title", () => {
    setup();

    uploadVideo();

    expect(screen.getByDisplayValue("Phishing Awareness")).toBeInTheDocument();

    expect(
      screen.getByText(/selected: phishing_awareness.mp4/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /save video/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // VALIDATION
  // ==========================================================

  it("does not allow saving without a file", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/deceptive hyperlinks/i), {
      target: {
        value: "Security Training",
      },
    });

    expect(
      screen.getByRole("button", {
        name: /save video/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // SAVE VIDEO
  // ==========================================================

  it("saves a new video", () => {
    setup();

    const file = uploadVideo();

    fireEvent.click(
      screen.getByRole("button", {
        name: /save video/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /saving/i,
      }),
    ).toBeDisabled();

    completeSave();

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingVideoName: "Phishing Awareness",
        TrainingVideo: "blob:video-preview",
        Description: "",
      }),
      file,
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // EDIT VIDEO
  // ==========================================================

  it("renders existing video details for editing", () => {
    setup({
      editingVideo,
    });

    expect(screen.getByText("Edit Video")).toBeInTheDocument();

    expect(screen.getByDisplayValue("Phishing Awareness")).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Existing video description"),
    ).toBeInTheDocument();

    expect(screen.getByText(/media file is locked/i)).toBeInTheDocument();
  });

  // ==========================================================
  // SAVE CHANGES
  // ==========================================================

  it("saves edited video metadata", () => {
    setup({
      editingVideo,
    });

    fireEvent.change(screen.getByPlaceholderText(/deceptive hyperlinks/i), {
      target: {
        value: "Updated Phishing Video",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /save changes/i,
      }),
    );

    completeSave();

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingVideoID: "VID-001",
        TrainingVideoName: "Updated Phishing Video",
        TrainingVideo: "/videos/phishing.mp4",
        CreatedOn: "01-Dec-2026",
      }),
      null,
    );
  });

  // ==========================================================
  // DELETE VIDEO
  // ==========================================================

  it("deletes an existing video", () => {
    setup({
      editingVideo,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /delete video/i,
      }),
    );

    expect(defaultProps.onDelete).toHaveBeenCalledWith("VID-001");

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // CLOSE
  // ==========================================================

  it("closes video form", () => {
    setup();

    // Select the footer CLOSE button
    const closeButtons = screen.getAllByRole("button", {
      name: /^close$/i,
    });

    expect(closeButtons).toHaveLength(2);

    // Footer CLOSE button
    fireEvent.click(closeButtons[1]);

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // INLINE MODE
  // ==========================================================

  it("renders successfully in inline mode", () => {
    setup({
      isInline: true,
    });

    expect(screen.getByText("Add New Video")).toBeInTheDocument();
  });

  // ==========================================================
  // OVERLAY MODE
  // ==========================================================

  it("renders successfully in overlay mode", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByText("Add New Video")).toBeInTheDocument();
  });
});
