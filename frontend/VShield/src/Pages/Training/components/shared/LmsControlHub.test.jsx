import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { LmsControlHub } from "./LmsControlHub";

// ============================================================
// DEFAULT PROPS
// ============================================================

const createProps = () => ({
  activeTab: "paths",

  stats: {
    paths: 10,
    videos: 20,
    quizzes: 15,
    certs: 5,
  },

  selectedAudiences: [],
  setSelectedAudiences: vi.fn(),

  selectedTimes: [],
  setSelectedTimes: vi.fn(),

  selectedTypes: [],
  setSelectedTypes: vi.fn(),

  selectedFormats: [],
  setSelectedFormats: vi.fn(),

  selectedScores: [],
  setSelectedScores: vi.fn(),

  selectedSizes: [],
  setSelectedSizes: vi.fn(),

  isDark: false,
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

  return render(<LmsControlHub {...props} />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("LmsControlHub", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders training metrics", () => {
    setup();

    expect(screen.getByText("Metrics")).toBeInTheDocument();

    expect(screen.getByText("PATHS")).toBeInTheDocument();

    expect(screen.getByText("VIDEOS")).toBeInTheDocument();

    expect(screen.getByText("QUIZZES")).toBeInTheDocument();

    expect(screen.getByText("CERTS")).toBeInTheDocument();

    expect(screen.getByText("10")).toBeInTheDocument();

    expect(screen.getByText("20")).toBeInTheDocument();

    expect(screen.getByText("15")).toBeInTheDocument();

    expect(screen.getByText("5")).toBeInTheDocument();
  });

  // ==========================================================
  // DEFAULT FILTER
  // ==========================================================

  it("renders Target Audience filter by default", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /target audience/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("checkbox", {
        name: "All users",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("checkbox", {
        name: "Remote",
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // SELECT AUDIENCE
  // ==========================================================

  it("selects a target audience", () => {
    setup();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Remote",
      }),
    );

    expect(props.setSelectedAudiences).toHaveBeenCalledWith(["Remote"]);
  });

  // ==========================================================
  // REMOVE SELECTED AUDIENCE
  // ==========================================================

  it("removes an already selected audience", () => {
    setup({
      selectedAudiences: ["Remote"],
    });

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Remote",
      }),
    );

    expect(props.setSelectedAudiences).toHaveBeenCalledWith([]);
  });

  // ==========================================================
  // ACCORDION
  // ==========================================================

  it("collapses and expands Target Audience filter", () => {
    setup();

    expect(
      screen.getByRole("checkbox", {
        name: "Remote",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /target audience/i,
      }),
    );

    expect(
      screen.queryByRole("checkbox", {
        name: "Remote",
      }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /target audience/i,
      }),
    );

    expect(
      screen.getByRole("checkbox", {
        name: "Remote",
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // PATH FILTERS
  // ==========================================================

  it("renders path-specific filters", () => {
    setup({
      activeTab: "paths",
    });

    expect(
      screen.getByRole("button", {
        name: /estimated time/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /pathway type/i,
      }),
    ).toBeInTheDocument();
  });

  it("selects an estimated time filter", () => {
    setup({
      activeTab: "paths",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /estimated time/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Under 10m",
      }),
    );

    expect(props.setSelectedTimes).toHaveBeenCalledWith(["Under 10m"]);
  });

  it("selects a pathway type filter", () => {
    setup({
      activeTab: "paths",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /pathway type/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Always Available Course",
      }),
    );

    expect(props.setSelectedTypes).toHaveBeenCalledWith([
      "Always Available Course",
    ]);
  });

  // ==========================================================
  // VIDEO FILTERS
  // ==========================================================

  it("renders and selects Video Format filter", () => {
    setup({
      activeTab: "videos",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /video format/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Local MP4 Video",
      }),
    );

    expect(props.setSelectedFormats).toHaveBeenCalledWith(["Local MP4 Video"]);
  });

  // ==========================================================
  // QUIZ FILTERS
  // ==========================================================

  it("renders and selects Passing Threshold filter", () => {
    setup({
      activeTab: "quizzes",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /passing threshold/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "80% Passing Score",
      }),
    );

    expect(props.setSelectedScores).toHaveBeenCalledWith(["80% Passing Score"]);
  });

  // ==========================================================
  // PACKAGE FILTERS
  // ==========================================================

  it("renders and selects Package Size filter", () => {
    setup({
      activeTab: "packages",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /package size/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Under 20 MB",
      }),
    );

    expect(props.setSelectedSizes).toHaveBeenCalledWith(["Under 20 MB"]);
  });

  // ==========================================================
  // RESET FILTERS
  // ==========================================================

  it("resets all selected filters", () => {
    setup({
      selectedAudiences: ["Remote"],
      selectedTimes: ["Under 10m"],
      selectedTypes: ["Always Available Course"],
      selectedFormats: ["Local MP4 Video"],
      selectedScores: ["80% Passing Score"],
      selectedSizes: ["Under 20 MB"],
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /reset all/i,
      }),
    );

    expect(props.setSelectedAudiences).toHaveBeenCalledWith([]);

    expect(props.setSelectedTimes).toHaveBeenCalledWith([]);

    expect(props.setSelectedTypes).toHaveBeenCalledWith([]);

    expect(props.setSelectedFormats).toHaveBeenCalledWith([]);

    expect(props.setSelectedScores).toHaveBeenCalledWith([]);

    expect(props.setSelectedSizes).toHaveBeenCalledWith([]);
  });

  // ==========================================================
  // RESET BUTTON DISABLED
  // ==========================================================

  it("disables Reset All when no filters are selected", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /reset all/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // ACTIVE FILTER COUNT
  // ==========================================================

  it("enables Reset All when filters are active", () => {
    setup({
      activeTab: "paths",
      selectedAudiences: ["Remote"],
      selectedTimes: ["Under 10m"],
    });

    expect(
      screen.getByRole("button", {
        name: /reset all/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Metrics")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /target audience/i,
      }),
    ).toBeInTheDocument();
  });
});
