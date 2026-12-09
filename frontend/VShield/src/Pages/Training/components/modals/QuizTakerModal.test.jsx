import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import QuizTakerModal from "./QuizTakerModal";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  isDark: false,
}));

vi.mock("./helpers", () => ({
  useIsDarkMode: () => mocks.isDark,
}));

vi.mock("../shared/GlassmorphicBackdrop", () => ({
  GlassmorphicBackdrop: ({ children, onClose, isDark }) => (
    <div data-testid="quiz-backdrop" data-dark={String(isDark)}>
      {children}

      <button type="button" onClick={onClose}>
        Close Backdrop
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const quiz = {
  TrainingQuizID: "TQ-001",
  TrainingQuizName: "Security Awareness Quiz",
  Description: "Assessment on cybersecurity awareness",
  TrainingCompletionThreshold: 70,

  QuizData: {
    Question01: {
      question: "Which email is suspicious?",
      optionA: "Company newsletter",
      optionB: "Email requesting passwords",
      optionC: "Meeting invitation",
      optionD: "Internal notification",
      Answer: "optionB",
    },

    Question02: {
      question: "What is a strong password?",
      optionA: "123456",
      optionB: "password",
      optionC: "A complex unique password",
      optionD: "Your name",
      Answer: "optionC",
    },
  },
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const createProps = () => ({
  quiz,
  onClose: vi.fn(),
  onEdit: vi.fn(),
  isInline: true,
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

  return render(<QuizTakerModal {...props} />);
};

// ============================================================
// HELPERS
// ============================================================

// Step navigation contains two NEXT buttons.
// The first is the question navigation button.
const clickQuestionNext = () => {
  const nextButtons = screen.getAllByRole("button", {
    name: /^next$/i,
  });

  fireEvent.click(nextButtons[0]);
};

// ============================================================
// TEST CASES
// ============================================================

describe("QuizTakerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isDark = false;
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders quiz details", () => {
    setup();

    expect(screen.getByText("Security Awareness Quiz")).toBeInTheDocument();

    expect(screen.getByText("Total Questions: 2")).toBeInTheDocument();

    expect(screen.getByText("Passing requirement: 70%")).toBeInTheDocument();
  });

  // ==========================================================
  // QUESTION RENDERING
  // ==========================================================

  it("renders the first question and options", () => {
    setup();

    expect(screen.getByText("Which email is suspicious?")).toBeInTheDocument();

    expect(screen.getByText("Company newsletter")).toBeInTheDocument();

    expect(screen.getByText("Email requesting passwords")).toBeInTheDocument();
  });

  // ==========================================================
  // NEXT QUESTION
  // ==========================================================

  it("navigates to the next question", () => {
    setup();

    clickQuestionNext();

    expect(screen.getByText("What is a strong password?")).toBeInTheDocument();

    expect(screen.getByText("Question 02 of 2")).toBeInTheDocument();
  });

  // ==========================================================
  // PREVIOUS QUESTION
  // ==========================================================

  it("navigates to the previous question", () => {
    setup();

    clickQuestionNext();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^previous$/i,
      }),
    );

    expect(screen.getByText("Which email is suspicious?")).toBeInTheDocument();
  });

  // ==========================================================
  // ANSWER SELECTION
  // ==========================================================

  it("allows selecting an answer", () => {
    setup();

    fireEvent.click(screen.getByText("Company newsletter"));

    expect(screen.getByText("Which email is suspicious?")).toBeInTheDocument();

    expect(screen.getByText("Correct Answer")).toBeInTheDocument();
  });

  // ==========================================================
  // EDIT QUIZ
  // ==========================================================

  it("opens quiz editor", () => {
    setup();

    fireEvent.click(screen.getByTitle("Edit this quiz in builder"));

    expect(props.onEdit).toHaveBeenCalledWith(quiz);
    expect(props.onEdit).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // EDIT QUESTION
  // ==========================================================

  it("edits a specific question", () => {
    setup();

    clickQuestionNext();

    fireEvent.click(screen.getByTitle("Edit this question"));

    expect(props.onEdit).toHaveBeenCalledWith(quiz, 1);
  });

  // ==========================================================
  // CLOSE
  // ==========================================================

  it("closes quiz using header Close button", () => {
    setup();

    fireEvent.click(screen.getByTitle("Close"));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // OPTIONAL EDIT
  // ==========================================================

  it("hides edit buttons when onEdit is missing", () => {
    setup({
      onEdit: undefined,
    });

    expect(
      screen.queryByTitle("Edit this quiz in builder"),
    ).not.toBeInTheDocument();

    expect(screen.queryByTitle("Edit this question")).not.toBeInTheDocument();
  });

  // ==========================================================
  // INLINE MODE
  // ==========================================================

  it("renders inline without backdrop", () => {
    setup({
      isInline: true,
    });

    expect(screen.queryByTestId("quiz-backdrop")).not.toBeInTheDocument();
  });

  // ==========================================================
  // MODAL MODE
  // ==========================================================

  it("renders inside backdrop", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByTestId("quiz-backdrop")).toBeInTheDocument();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup({
      isInline: false,
    });

    expect(screen.getByTestId("quiz-backdrop")).toHaveAttribute(
      "data-dark",
      "true",
    );

    expect(screen.getByText("Which email is suspicious?")).toBeInTheDocument();
  });
});
