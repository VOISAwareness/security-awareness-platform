import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import PackageViewerModal from "./PackageViewerModal";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  isDark: false,
}));

vi.mock("./helpers", () => ({
  useIsDarkMode: () => mocks.isDark,
}));

vi.mock("../PackageFrame", () => ({
  default: ({ pkg }) => (
    <div data-testid="package-frame">{pkg?.PackageName || "No Package"}</div>
  ),
}));

vi.mock("../shared/GlassmorphicBackdrop", () => ({
  GlassmorphicBackdrop: ({ children, onClose, isDark }) => (
    <div data-testid="package-backdrop" data-dark={String(isDark)}>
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

const pkg = {
  PackageID: "PKG-001",
  PackageName: "Security Awareness Package",
  Description: "SCORM training package",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  pkg,
  onClose: vi.fn(),
  isInline: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<PackageViewerModal {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("PackageViewerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.isDark = false;

    defaultProps.onClose = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders the package name", () => {
    setup();

    expect(
      screen.getByText("Security Awareness Package", {
        selector: "span",
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // PACKAGE PLAYER
  // ==========================================================

  it("renders PackageFrame with selected package", () => {
    setup();

    expect(screen.getByTestId("package-frame")).toHaveTextContent(
      "Security Awareness Package",
    );
  });

  // ==========================================================
  // HEADER CLOSE
  // ==========================================================

  it("closes viewer using header X button", () => {
    setup();

    fireEvent.click(screen.getByTitle("Close"));

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // FOOTER CLOSE
  // ==========================================================

  it("closes viewer using footer CLOSE button", () => {
    setup();

    fireEvent.click(screen.getByText("CLOSE"));

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // INLINE MODE
  // ==========================================================

  it("renders inline without backdrop", () => {
    setup({
      isInline: true,
    });

    expect(screen.getByTestId("package-frame")).toBeInTheDocument();

    expect(screen.queryByTestId("package-backdrop")).not.toBeInTheDocument();
  });

  // ==========================================================
  // MODAL MODE
  // ==========================================================

  it("renders inside backdrop in modal mode", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByTestId("package-backdrop")).toBeInTheDocument();
  });

  // ==========================================================
  // BACKDROP CLOSE
  // ==========================================================

  it("closes viewer from backdrop", () => {
    setup({
      isInline: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Close Backdrop",
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(screen.getByTestId("package-backdrop")).toHaveAttribute(
      "data-dark",
      "true",
    );

    expect(screen.getByTestId("package-frame")).toBeInTheDocument();
  });

  // ==========================================================
  // FALLBACK PACKAGE NAME
  // ==========================================================

  it("shows fallback name when PackageName is missing", () => {
    setup({
      pkg: {
        PackageID: "PKG-002",
      },
    });

    expect(screen.getByText("Imported Package")).toBeInTheDocument();
  });
});
