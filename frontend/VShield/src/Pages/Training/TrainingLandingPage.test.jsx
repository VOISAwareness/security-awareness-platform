import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import TrainingLandingPage from "./TrainingLandingPage";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  setCurrentView: vi.fn(),
  setPathsSubTab: vi.fn(),
  setActiveTab: vi.fn(),
  setIndividualSubTab: vi.fn(),
}));

vi.mock("./TrainingContext", () => ({
  useTraining: () => mocks,
}));

vi.mock("./components/cards/HubClayCard", () => ({
  HubClayCard: ({ title, onClick }) => (
    <button type="button" onClick={onClick}>
      {title}
    </button>
  ),
}));

// ============================================================
// SETUP
// ============================================================

const setup = () => render(<TrainingLandingPage />);

// ============================================================
// TESTS
// ============================================================

describe("TrainingLandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders all four LMS cards", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /create new \/ track created training paths/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /add new \/ track individual training materials/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /view reports of overall \/ by campaign training progress/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /request \/ approve new training paths/i,
      }),
    ).toBeInTheDocument();
  });

  it("opens Training Paths", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /create new \/ track created training paths/i,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("paths");

    expect(mocks.setPathsSubTab).toHaveBeenCalledWith("all");

    expect(mocks.setActiveTab).toHaveBeenCalledWith("paths");
  });

  it("opens Storage Room", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /add new \/ track individual training materials/i,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("individual");

    expect(mocks.setIndividualSubTab).toHaveBeenCalledWith("videos");

    expect(mocks.setActiveTab).toHaveBeenCalledWith("videos");
  });

  it("opens Reports Dashboard", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /view reports of overall \/ by campaign training progress/i,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("reports");
  });

  it("opens Requests and Approvals", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /request \/ approve new training paths/i,
      }),
    );

    expect(mocks.setCurrentView).toHaveBeenCalledWith("requests");
  });
});
