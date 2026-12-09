import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import TrainingToast from "./TrainingToast";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  context: {
    toastMessage: null,
    setToastMessage: vi.fn(),
  },
}));

// ============================================================
// TRAINING CONTEXT MOCK
// ============================================================

vi.mock("../../TrainingContext", () => ({
  useTraining: () => mocks.context,
}));

// ============================================================
// GLOBAL TOAST MOCK
// ============================================================

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message, type, title, onClose }) => (
    <div role="alert" data-testid="training-toast" data-type={type}>
      {title && <h3>{title}</h3>}

      <p>{message}</p>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// ============================================================
// SETUP
// ============================================================

const setup = (toastMessage, setToastMessage = vi.fn()) => {
  mocks.context = {
    toastMessage,
    setToastMessage,
  };

  return render(<TrainingToast />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingToast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================
  // NO TOAST
  // ==========================================================

  it("renders nothing when toastMessage is null", () => {
    const { container } = setup(null);

    expect(container.firstChild).toBeNull();
  });

  // ==========================================================
  // STRING MESSAGE
  // ==========================================================

  it("renders a string toast message", () => {
    setup("Training saved successfully");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Training saved successfully",
    );

    expect(screen.getByTestId("training-toast")).toHaveAttribute(
      "data-type",
      "info",
    );
  });

  // ==========================================================
  // OBJECT MESSAGE
  // ==========================================================

  it("renders an object toast message", () => {
    setup({
      message: "Video uploaded successfully",
      type: "success",
      title: "Upload Complete",
    });

    expect(screen.getByText("Video uploaded successfully")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Upload Complete",
      }),
    ).toBeInTheDocument();

    expect(screen.getByTestId("training-toast")).toHaveAttribute(
      "data-type",
      "success",
    );
  });

  // ==========================================================
  // TEXT FALLBACK
  // ==========================================================

  it("uses text when message is missing", () => {
    setup({
      text: "Learning path submitted",
      type: "info",
    });

    expect(screen.getByText("Learning path submitted")).toBeInTheDocument();
  });

  // ==========================================================
  // ERROR TYPE
  // ==========================================================

  it("uses error type when isError is true", () => {
    setup({
      message: "Failed to save training",
      isError: true,
    });

    expect(screen.getByTestId("training-toast")).toHaveAttribute(
      "data-type",
      "error",
    );
  });

  // ==========================================================
  // DEFAULT INFO TYPE
  // ==========================================================

  it("defaults to info type when type is missing", () => {
    setup({
      message: "Training notification",
    });

    expect(screen.getByTestId("training-toast")).toHaveAttribute(
      "data-type",
      "info",
    );
  });

  // ==========================================================
  // CLOSE TOAST
  // ==========================================================

  it("clears toast when Close is clicked", () => {
    const setToastMessage = vi.fn();

    setup(
      {
        message: "Training saved",
        type: "success",
      },
      setToastMessage,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(setToastMessage).toHaveBeenCalledWith(null);

    expect(setToastMessage).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // OPTIONAL SETTER
  // ==========================================================

  it("handles missing setToastMessage safely", () => {
    setup(
      {
        message: "Training notification",
      },
      undefined,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
