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
  default: ({ searchTerm, onCountChange }) => (
    <div>
      <span>Pending Table {searchTerm}</span>

      <button onClick={() => onCountChange(3)}>Pending Count</button>
    </div>
  ),
}));

vi.mock("./TrainingHistory/HistoryTrainingTable", () => ({
  default: ({ searchTerm, onCountChange }) => (
    <div>
      <span>History Table {searchTerm}</span>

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

    fireEvent.change(screen.getByPlaceholderText("Search by Training Name"), {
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
});
