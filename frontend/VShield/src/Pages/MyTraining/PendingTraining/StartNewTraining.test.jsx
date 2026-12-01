import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import StartNewTraining from "./StartNewTraining";
import { useUserType } from "../../../UserTypeContext/UserTypeContext";
import { submitQuiz, useMyTraining } from "../../../services/myTraining";

const { navigate } = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useParams: () => ({
    trainingPathID: "TP-1",
  }),
}));

vi.mock("../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../../services/myTraining", () => ({
  useMyTraining: vi.fn(),
  submitQuiz: vi.fn(),
}));

vi.mock("./TrainingHistoryDetails/GetTrainedDetail", () => ({
  default: ({ onVideoCompleted }) => (
    <button onClick={onVideoCompleted}>Complete Video</button>
  ),
}));

vi.mock("./TrainingHistoryDetails/TrainingQuizDetails", () => ({
  default: ({ onComplete }) => (
    <button
      onClick={() =>
        onComplete({
          score: 70,
          status: "passed",
        })
      }
    >
      Submit Quiz
    </button>
  ),
}));

vi.mock("./TrainingHistoryDetails/TrainingCompletionDetails", () => ({
  default: ({ result }) => <div>Completion {result?.score}</div>,
}));

vi.mock("./PackageCourse", () => ({
  default: () => <div>Package Course</div>,
}));

vi.mock("../../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));

const training = {
  TrainingPathID: "TP-1",
  TrainingPathName: "Security Training",
  isZipPath: false,
};

describe("StartNewTraining", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,
      userId: "USER-1",
    });

    useMyTraining.mockReturnValue({
      trainings: [training],
      loading: false,
      error: null,
      reload: vi.fn(),
    });

    submitQuiz.mockResolvedValue({
      score: 80,
      passMark: 60,
      passed: true,
    });
  });

  test("navigates back", () => {
    render(<StartNewTraining />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to my training/i,
      }),
    );

    expect(navigate).toHaveBeenCalledWith("/my-training");
  });

  test("moves from training to quiz", () => {
    render(<StartNewTraining />);

    const next = screen.getByRole("button", {
      name: /^next$/i,
    });

    expect(next).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", {
        name: /complete video/i,
      }),
    );

    expect(next).toBeEnabled();

    fireEvent.click(next);

    expect(
      screen.getByRole("button", {
        name: /submit quiz/i,
      }),
    ).toBeInTheDocument();
  });

  test("submits quiz and shows completion", async () => {
    render(<StartNewTraining />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /complete video/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /submit quiz/i,
      }),
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /view results/i,
      }),
    );

    await waitFor(() => {
      expect(submitQuiz).toHaveBeenCalledWith("TP-1");

      expect(screen.getByText("Completion 80")).toBeInTheDocument();
    });
  });

  test("shows loading state", () => {
    useMyTraining.mockReturnValue({
      trainings: [],
      loading: true,
      error: null,
      reload: vi.fn(),
    });

    render(<StartNewTraining />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading your training",
    );
  });
});
