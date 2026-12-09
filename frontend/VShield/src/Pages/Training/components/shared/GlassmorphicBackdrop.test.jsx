import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { GlassmorphicBackdrop } from "./GlassmorphicBackdrop";

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  onClose: vi.fn(),
  isDark: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(
    <GlassmorphicBackdrop {...defaultProps} {...props}>
      <div data-testid="modal-content">Modal Content</div>
    </GlassmorphicBackdrop>,
  );

// ============================================================
// TEST CASES
// ============================================================

describe("GlassmorphicBackdrop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================
  // RENDERING
  // ==========================================================

  it("renders children correctly", () => {
    setup();

    expect(screen.getByTestId("modal-content")).toBeInTheDocument();

    expect(screen.getByText("Modal Content")).toBeInTheDocument();
  });

  // ==========================================================
  // BACKDROP CLICK
  // ==========================================================

  it("calls onClose when backdrop is clicked", () => {
    setup();

    const backdrop =
      screen.getByTestId("modal-content").parentElement.parentElement;

    fireEvent.click(backdrop);

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // CONTENT CLICK
  // ==========================================================

  it("does not close when clicking inside modal content", () => {
    setup();

    fireEvent.click(screen.getByTestId("modal-content"));

    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("applies dark mode background", () => {
    setup({
      isDark: true,
    });

    const backdrop =
      screen.getByTestId("modal-content").parentElement.parentElement;

    expect(backdrop).toHaveClass("bg-slate-950/45");
  });

  // ==========================================================
  // LIGHT MODE
  // ==========================================================

  it("applies light mode background", () => {
    setup({
      isDark: false,
    });

    const backdrop =
      screen.getByTestId("modal-content").parentElement.parentElement;

    expect(backdrop).toHaveClass("bg-slate-500/15");
  });

  // ==========================================================
  // CUSTOM CLASSES AND Z-INDEX
  // ==========================================================

  it("applies custom className and zIndex", () => {
    setup({
      className: "custom-backdrop",
      zIndex: "z-100",
    });

    const backdrop =
      screen.getByTestId("modal-content").parentElement.parentElement;

    expect(backdrop).toHaveClass("custom-backdrop");

    expect(backdrop).toHaveClass("z-100");
  });
});
