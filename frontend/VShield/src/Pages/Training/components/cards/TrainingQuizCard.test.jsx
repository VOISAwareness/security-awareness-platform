import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { TrainingQuizCard } from "./TrainingQuizCard";

// ============================================================
// MOCK COLOR HELPERS
// ============================================================

vi.mock("../utility/colorHelpers", () => ({
  CARD_THEME_COLORS: {
    quiz: {
      parentBg: "#E5F7EB",
      border: "#A7DB98",
    },
  },

  getDynamicButtonBg: vi.fn(() => "#16A34A"),
}));

// ============================================================
// TEST DATA
// ============================================================

const quiz = {
  TrainingQuizID: "TQ-001",
  TrainingQuizName: "Phishing Awareness Quiz",
  Description: "Assessment for phishing awareness",
  TrainingCompletionThreshold: 70,
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  quiz,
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
  render(<TrainingQuizCard {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingQuizCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onPreview = vi.fn();
    defaultProps.onEdit = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders quiz details", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Phishing Awareness Quiz",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("TQ-001")).toBeInTheDocument();

    expect(
      screen.getByText("Assessment for phishing awareness"),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // PASSING SCORE
  // ==========================================================

  it("displays passing score", () => {
    setup();

    expect(screen.getByText("Passing: 70%")).toBeInTheDocument();
  });

  // ==========================================================
  // PREVIEW BUTTON
  // ==========================================================

  it("opens quiz preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^preview$/i,
      }),
    );

    expect(defaultProps.onPreview).toHaveBeenCalledWith(quiz);

    expect(defaultProps.onPreview).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // EDIT BUTTON
  // ==========================================================

  it("opens quiz editor", () => {
    setup();

    fireEvent.click(screen.getByTitle("Edit / Manage Quiz"));

    expect(defaultProps.onEdit).toHaveBeenCalledWith(quiz);

    expect(defaultProps.onPreview).not.toHaveBeenCalled();
  });

  // ==========================================================
  // CARD CLICK
  // ==========================================================

  it("opens preview when card is clicked", () => {
    setup();

    fireEvent.click(
      screen.getByRole("heading", {
        name: "Phishing Awareness Quiz",
      }),
    );

    expect(defaultProps.onPreview).toHaveBeenCalledWith(quiz);
  });

  // ==========================================================
  // QUIZ SELECTION
  // ==========================================================

  it("selects quiz when onSelect is provided", () => {
    const onSelect = vi.fn();

    setup({
      onSelect,
    });

    fireEvent.click(
      screen.getByRole("heading", {
        name: "Phishing Awareness Quiz",
      }),
    );

    expect(onSelect).toHaveBeenCalledTimes(1);

    expect(defaultProps.onPreview).not.toHaveBeenCalled();
  });

  // ==========================================================
  // CLICK PROPAGATION
  // ==========================================================

  it("does not select quiz when Edit is clicked", () => {
    const onSelect = vi.fn();

    setup({
      onSelect,
    });

    fireEvent.click(screen.getByTitle("Edit / Manage Quiz"));

    expect(defaultProps.onEdit).toHaveBeenCalledWith(quiz);

    expect(onSelect).not.toHaveBeenCalled();
  });

  // ==========================================================
  // OPTIONAL EDIT BUTTON
  // ==========================================================

  it("hides Edit button when onEdit is missing", () => {
    setup({
      onEdit: undefined,
    });

    expect(screen.queryByTitle("Edit / Manage Quiz")).not.toBeInTheDocument();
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
        name: "Phishing Awareness Quiz",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^preview$/i,
      }),
    ).toBeInTheDocument();
  });
});
