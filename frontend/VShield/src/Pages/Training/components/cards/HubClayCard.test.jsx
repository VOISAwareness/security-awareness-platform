import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import HubClayCard from "./HubClayCard";

// ============================================================
// MOCK TRAINING CONTEXT
// ============================================================

const mocks = vi.hoisted(() => ({
  isDark: false,
}));

vi.mock("../../TrainingContext", () => ({
  useTraining: () => ({
    isDark: mocks.isDark,
  }),
}));

// ============================================================
// TEST DATA
// ============================================================

const defaultProps = {
  onClick: vi.fn(),

  squareBgClass: "bg-green-100",

  squareTitle: "Training Path",

  squareSubtitle: "Create training paths",

  squareImage: "/training-icon.png",

  title: "Create Training Paths",

  description: "Build and manage training paths for employees.",

  badgeImages: ["/video-icon.png", "/quiz-icon.png"],

  badgeText: "Training Modules",

  buttonText: "Go here",
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<HubClayCard {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("HubClayCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.isDark = false;

    defaultProps.onClick = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders card title and description", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Training Path",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Create Training Paths",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Build and manage training paths for employees."),
    ).toBeInTheDocument();

    expect(screen.getByText("Create training paths")).toBeInTheDocument();
  });

  // ==========================================================
  // CARD CLICK
  // ==========================================================

  it("calls onClick when card is clicked", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /training path/i,
      }),
    );

    expect(defaultProps.onClick).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // KEYBOARD ACCESSIBILITY
  // ==========================================================

  it("calls onClick when Enter is pressed", () => {
    setup();

    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /training path/i,
      }),
      {
        key: "Enter",
      },
    );

    expect(defaultProps.onClick).toHaveBeenCalledTimes(1);
  });

  it("calls onClick when Space is pressed", () => {
    setup();

    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /training path/i,
      }),
      {
        key: " ",
      },
    );

    expect(defaultProps.onClick).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // ACTION BUTTON
  // ==========================================================

  it("calls onButtonClick when provided", () => {
    const onButtonClick = vi.fn();

    setup({
      onButtonClick,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Go here",
      }),
    );

    expect(onButtonClick).toHaveBeenCalledTimes(1);

    expect(defaultProps.onClick).not.toHaveBeenCalled();
  });

  it("uses onClick when onButtonClick is missing", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Go here",
      }),
    );

    expect(defaultProps.onClick).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // IMAGES
  // ==========================================================

  it("renders card illustration and badge images", () => {
    setup();

    expect(screen.getByAltText("Training Path")).toBeInTheDocument();

    expect(screen.getAllByAltText("Badge icon")).toHaveLength(2);
  });

  // ==========================================================
  // CUSTOM BADGE ROW
  // ==========================================================

  it("renders custom badge row", () => {
    setup({
      customBadgeRow: <div>Custom Badge Content</div>,
    });

    expect(screen.getByText("Custom Badge Content")).toBeInTheDocument();

    expect(screen.queryByText("Training Modules")).not.toBeInTheDocument();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(screen.getByText("Create Training Paths")).toBeInTheDocument();
  });

  // ==========================================================
  // HOVER
  // ==========================================================

  it("applies hover transform to card", () => {
    setup();

    const card = screen.getByRole("button", {
      name: /training path/i,
    });

    fireEvent.mouseEnter(card);

    expect(card.style.transform).toBe("translateY(-4px)");

    fireEvent.mouseLeave(card);

    expect(card.style.transform).toBe("translateY(0px)");
  });
});
