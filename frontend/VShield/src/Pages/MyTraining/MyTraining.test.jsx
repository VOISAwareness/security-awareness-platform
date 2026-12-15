import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import MyTraining from "./MyTraining";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../GlobalComponents/useIsWide", () => ({
  default: () => true,
}));

vi.mock("./PendingTraining/PendingTrainingTable", () => ({
  default: ({ searchTerm, sortBy, onCountChange }) => (
    <div>
      <span>Pending Table {searchTerm}</span>
      <span>Pending sorted by {sortBy}</span>

      <button onClick={() => onCountChange(3)}>Pending Count</button>
    </div>
  ),
}));

vi.mock("./TrainingHistory/HistoryTrainingTable", () => ({
  default: ({ searchTerm, sortBy, onCountChange }) => (
    <div>
      <span>History Table {searchTerm}</span>
      <span>History sorted by {sortBy}</span>

      <button onClick={() => onCountChange(5)}>History Count</button>
    </div>
  ),
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../assets/CampaignsAssets/OnGoingCampaignsImage.png", () => ({
  default: "ongoing.png",
}));

vi.mock("../../assets/CampaignsAssets/HistoricalCampaignsImage.png", () => ({
  default: "history.png",
}));

describe("MyTraining", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,
    });
  });

  test("renders pending training", () => {
    render(<MyTraining />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /my training/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/Pending Table/i)).toBeInTheDocument();
  });

  test("switches to history", () => {
    render(<MyTraining />);

    fireEvent.click(screen.getByText("Training History"));

    expect(screen.getByText(/History Table/i)).toBeInTheDocument();
  });

  test("passes search to active table", () => {
    render(<MyTraining />);

    fireEvent.change(screen.getByPlaceholderText("Search by Training Name or Training ID"), {
      target: {
        value: "React",
      },
    });

    expect(screen.getByText("Pending Table React")).toBeInTheDocument();
  });

  test("updates training count", () => {
    render(<MyTraining />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Pending Count",
      }),
    );

    expect(screen.getByText("3")).toBeInTheDocument();
  });

  test("Sort By offers each table's own choices and passes the pick on", () => {
    render(<MyTraining />);
    expect(screen.getByText("Pending sorted by Latest Assigned")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /sort by/i }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Latest Assigned", "Oldest Assigned", "Due Soonest", "Training Name A-Z",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "Due Soonest" }));
    expect(screen.getByText("Pending sorted by Due Soonest")).toBeInTheDocument();

    // History has no due dates to sort by; a pick it lacks falls back
    fireEvent.click(screen.getByText("Training History"));
    expect(screen.getByText("History sorted by Latest Assigned")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /sort by/i }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Latest Assigned", "Oldest Assigned", "Most Points", "Training Name A-Z",
    ]);
  });
});
