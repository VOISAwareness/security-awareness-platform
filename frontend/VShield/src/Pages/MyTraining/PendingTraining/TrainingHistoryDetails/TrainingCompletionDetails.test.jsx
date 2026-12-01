import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import TrainingCompletionDetails from "./TrainingCompletionDetails";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

const { navigate } = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useParams: () => ({
    trainingPathID: "TP-1",
  }),
}));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../../../services/myTraining", () => ({
  myTrainingLive: {
    trainings: [
      {
        TrainingPathID: "TP-1",
        userId: "USER-1",
        TrainingPathName: "Security Training",
        trainingTotalPoints: 100,
        attemptCount: 1,
      },
    ],
  },
}));

const renderPage = (props = {}) =>
  render(
    <TrainingCompletionDetails
      trainingPathID="TP-1"
      userId="USER-1"
      {...props}
    />,
  );

describe("TrainingCompletionDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,
      userId: "USER-1",
    });

    window.matchMedia = vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  test("shows passed result", () => {
    renderPage({
      result: {
        score: 90,
        status: "passed",
        passingScore: 80,
      },
    });

    expect(screen.getByText("Celebration Time!")).toBeInTheDocument();

    expect(
      screen.getByRole("img", {
        name: /final score 90 percent.*passed/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Assessment Passed")).toBeInTheDocument();

    expect(screen.getByText("+100")).toBeInTheDocument();
  });

  test("shows failed result and retakes", () => {
    const onRetake = vi.fn();

    renderPage({
      result: {
        score: 60,
        status: "failed",
        passingScore: 80,
      },
      onRetake,
    });

    expect(screen.getByText("Assessment Result")).toBeInTheDocument();

    expect(screen.getByText("Assessment Not Passed")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /retake assessment/i,
      }),
    );

    expect(onRetake).toHaveBeenCalledTimes(1);
  });

  test("navigates to leaderboard", () => {
    renderPage({
      result: {
        score: 90,
        status: "passed",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /go to leaderboard/i,
      }),
    );

    expect(navigate).toHaveBeenCalledWith("/leaderboard");
  });

  test("shows no result state", () => {
    renderPage({
      result: null,
      trainingPathID: "UNKNOWN",
    });

    expect(screen.getByText("No completed result found")).toBeInTheDocument();

    expect(screen.getByText(/UNKNOWN/i)).toBeInTheDocument();
  });
});
