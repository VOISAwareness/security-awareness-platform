import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import TrainingQuizDetails from "./TrainingQuizDetails";
import { checkAnswer } from "../../../../services/myTraining";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

const pathId = vi.hoisted(() => vi.fn());

vi.mock("react-router-dom", () => ({
  useParams: () => ({
    trainingPathID: pathId(),
  }),
}));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../../../services/myTraining", () => ({
  checkAnswer: vi.fn(),

  myTrainingLive: {
    trainings: [
      {
        TrainingPathID: "TP-1",
        TrainingQuizID: "QZ-1",
      },
    ],
  },

  catalogLive: {
    paths: [
      {
        TrainingPathID: "TP-1",
        TrainingPathName: "Phishing Training",
      },
    ],

    quizzes: [
      {
        TrainingQuizID: "QZ-1",
        TrainingQuizName: "Phishing Quiz",
        TrainingCompletionThreshold: 80,

        QuizData: {
          Question1: {
            question: "What should you check first?",
            optionA: "Sender address",
            optionB: "Email colour",
            Answer: "optionA",
          },
        },
      },
    ],
  },
}));

const renderPage = (props = {}) =>
  render(<TrainingQuizDetails trainingPathID="TP-1" {...props} />);

describe("TrainingQuizDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    pathId.mockReturnValue("TP-1");

    useUserType.mockReturnValue({
      isDark: false,
    });

    checkAnswer.mockResolvedValue({
      option: "optionA",
      correct: true,
      correctOption: "optionA",
    });

    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 1;
    });

    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  });

  test("renders quiz", () => {
    renderPage();

    expect(
      screen.getByText(/what should you check first/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Total Questions: 1")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /submit answer/i,
      }),
    ).toBeDisabled();
  });

  test("submits answer and completes quiz", async () => {
    const onComplete = vi.fn();

    renderPage({ onComplete });

    fireEvent.click(
      screen.getByRole("radio", {
        name: /sender address/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /submit answer/i,
      }),
    );

    await waitFor(() => {
      expect(checkAnswer).toHaveBeenCalledWith("TP-1", "Question1", "optionA");

      expect(onComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          trainingId: "TP-1",
          trainingQuizId: "QZ-1",
          score: 100,
          status: "passed",
          correctAnswers: 1,
        }),
      );
    });
  });

  test("shows answer-check error", async () => {
    checkAnswer.mockRejectedValue(new Error("Server failed"));

    renderPage();

    fireEvent.click(
      screen.getByRole("radio", {
        name: /sender address/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /submit answer/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /server failed/i,
    );
  });

  test("shows missing training error", () => {
    render(<TrainingQuizDetails trainingPathID="UNKNOWN" />);

    expect(screen.getByRole("alert")).toHaveTextContent(/training not found/i);
  });
});
