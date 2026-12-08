import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import RejectionNoteWindow from "./RejectionNoteWindow";

// ============================================================
// FRAMER MOTION MOCK
// ============================================================

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,

  motion: {
    div: ({ children, initial, animate, exit, transition, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

// ============================================================
// TEST DATA
// ============================================================

const path = {
  TrainingPathID: "TP-001",
  TrainingPathName: "Security Awareness",
  Description: "Security training path",
  CreatedOn: "08-Dec-2026",
  createdBy: "creator@vodafone.com",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  isOpen: true,
  path,
  onClose: vi.fn(),
  onSubmit: vi.fn(),
  isDark: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<RejectionNoteWindow {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("RejectionNoteWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onClose = vi.fn();
    defaultProps.onSubmit = vi.fn();
  });

  it("renders nothing when isOpen is false", () => {
    const { container } = setup({
      isOpen: false,
    });

    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when path is missing", () => {
    const { container } = setup({
      path: null,
    });

    expect(container.firstChild).toBeNull();
  });

  it("renders learning path information", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: /add rejection feedback and reject/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(screen.getByText("Security training path")).toBeInTheDocument();

    expect(screen.getByText("creator@vodafone.com")).toBeInTheDocument();
  });

  it("disables Reject Path when note is empty", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /reject path/i,
      }),
    ).toBeDisabled();
  });

  it("disables Reject Path when note contains only spaces", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/provide details on why this learning path/i),
      {
        target: {
          value: "     ",
        },
      },
    );

    expect(
      screen.getByRole("button", {
        name: /reject path/i,
      }),
    ).toBeDisabled();
  });

  it("submits trimmed rejection feedback", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/provide details on why this learning path/i),
      {
        target: {
          value: "   Training content is incomplete.   ",
        },
      },
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /reject path/i,
      }),
    );

    expect(defaultProps.onSubmit).toHaveBeenCalledWith(
      path,
      "Training content is incomplete.",
    );
  });

  it("calls onClose when Go Back is clicked", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /reject path/i,
      }),
    ).toBeInTheDocument();
  });
});
