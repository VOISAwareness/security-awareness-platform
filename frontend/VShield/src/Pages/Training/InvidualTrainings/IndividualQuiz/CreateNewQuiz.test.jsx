import { fireEvent, render, screen, within } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import CreateNewQuiz from "./CreateNewQuiz";

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../components/modals/helpers", () => ({
  useIsDarkMode: () => false,
}));

vi.mock("../../TrainingContext", () => ({
  useOptionalTraining: () => null,
}));

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ title, message, onClose }) => (
    <div role="alert">
      <strong>{title}</strong>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

vi.mock("../../../../GlobalComponents/Overlay", () => ({
  default: ({ children }) => <div data-testid="quiz-overlay">{children}</div>,
}));

vi.mock(
  "@/assets/Training(LMS)/samples/Quiz Template - Awareness App.xlsx?url",
  () => ({
    default: "/quiz-template.xlsx",
  }),
);

// ============================================================
// TEST DATA
// ============================================================

const existingQuiz = {
  TrainingQuizID: "TQ-001",
  TrainingQuizName: "Phishing Assessment",
  Description: "Security awareness assessment",
  TrainingCompletionThreshold: 70,
  CreatedOn: "01-Dec-2026",

  QuizData: {
    Question01: {
      question: "Which email is suspicious?",
      optionA: "Email from a trusted colleague",
      optionB: "Email requesting passwords",
      optionC: "Company newsletter",
      optionD: "Meeting invitation",
      Answer: "optionB",
    },
  },
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  onSave: vi.fn(),
  onClose: vi.fn(),
  onDelete: vi.fn(),

  editingQuiz: null,
  isInline: true,

  initialQuestionIdx: 0,
  initialIsEditing: true,
  initialStep: 1,
};

// ============================================================
// HELPERS
// ============================================================

const setup = (props = {}) =>
  render(<CreateNewQuiz {...defaultProps} {...props} />);

const enterQuizDetails = () => {
  fireEvent.change(
    screen.getByPlaceholderText(/domain analysis & phishing clues/i),
    {
      target: {
        value: "Security Awareness Quiz",
      },
    },
  );

  fireEvent.change(screen.getByRole("slider"), {
    target: {
      value: "70",
    },
  });
};

const goToQuestions = () => {
  enterQuizDetails();

  fireEvent.click(
    screen.getByRole("button", {
      name: /^next$/i,
    }),
  );
};

const goToPreview = () => {
  goToQuestions();

  // Step 2 has multiple NEXT buttons.
  // The final one belongs to the wizard footer.
  const nextButtons = screen.getAllByRole("button", {
    name: /^next$/i,
  });

  fireEvent.click(nextButtons[nextButtons.length - 1]);
};

// ============================================================
// TESTS
// ============================================================

describe("CreateNewQuiz", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onSave = vi.fn();
    defaultProps.onClose = vi.fn();
    defaultProps.onDelete = vi.fn();
  });

  // ==========================================================
  // INITIAL RENDERING
  // ==========================================================

  it("renders the quiz details step", () => {
    setup();

    expect(
      screen.getByPlaceholderText(/domain analysis & phishing clues/i),
    ).toBeInTheDocument();

    expect(screen.getByRole("slider")).toHaveValue("0");

    expect(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // VALIDATION
  // ==========================================================

  it("requires a quiz title and passing threshold", () => {
    setup();

    const nextButton = screen.getByRole("button", {
      name: /^next$/i,
    });

    expect(nextButton).toBeDisabled();

    fireEvent.change(
      screen.getByPlaceholderText(/domain analysis & phishing clues/i),
      {
        target: {
          value: "Security Quiz",
        },
      },
    );

    expect(nextButton).toBeDisabled();

    fireEvent.change(screen.getByRole("slider"), {
      target: {
        value: "70",
      },
    });

    expect(nextButton).toBeEnabled();
  });

  // ==========================================================
  // QUESTIONS STEP
  // ==========================================================

  it("opens the questions editor", () => {
    setup();

    goToQuestions();

    expect(
      screen.getByRole("heading", {
        name: /questions list/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/total questions: 1/i)).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/which of the following describes/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // ADD QUESTION
  // ==========================================================

  it("adds a new quiz question", () => {
    setup();

    goToQuestions();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^add question$/i,
      }),
    );

    expect(screen.getByText(/total questions: 2/i)).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText("Enter question..."),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // DELETE QUESTION
  // ==========================================================

  it("deletes a quiz question", () => {
    setup();

    goToQuestions();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /no questions in this quiz/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/total questions: 0/i)).toBeInTheDocument();
  });

  // ==========================================================
  // PREVIEW
  // ==========================================================

  it("opens the quiz preview", () => {
    setup();

    goToPreview();

    expect(
      screen.getByRole("button", {
        name: /edit question/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        "Which of the following describes a key phishing indicator?",
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByText(
        "Urgent call-to-action requesting credentials with mismatched domain",
      ),
    ).toBeInTheDocument();

    expect(screen.getByText("Correct Answer")).toBeInTheDocument();
  });

  // ==========================================================
  // SAVE QUIZ
  // ==========================================================

  it("creates a quiz successfully", () => {
    setup();

    goToPreview();

    fireEvent.click(
      screen.getByRole("button", {
        name: /create quiz/i,
      }),
    );

    expect(defaultProps.onSave).toHaveBeenCalledTimes(1);

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingQuizName: "Security Awareness Quiz",

        TrainingCompletionThreshold: 70,

        QuizData: expect.objectContaining({
          Question01: expect.objectContaining({
            Answer: "optionB",
          }),
        }),
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // EDIT EXISTING QUIZ
  // ==========================================================

  it("loads an existing quiz for editing", () => {
    setup({
      editingQuiz: existingQuiz,
    });

    expect(screen.getByDisplayValue("Phishing Assessment")).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Security awareness assessment"),
    ).toBeInTheDocument();

    expect(screen.getByRole("slider")).toHaveValue("70");
  });

  // ==========================================================
  // DELETE EXISTING QUIZ
  // ==========================================================

  it("deletes an existing quiz after confirmation", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    setup({
      editingQuiz: existingQuiz,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /delete quiz/i,
      }),
    );

    expect(confirmSpy).toHaveBeenCalled();

    expect(defaultProps.onDelete).toHaveBeenCalledWith("TQ-001");

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);

    confirmSpy.mockRestore();
  });

  // ==========================================================
  // CLOSE
  // ==========================================================

  it("closes the quiz creator using Back", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // INVALID EXCEL FILE
  // ==========================================================

  it("rejects an invalid Excel file", async () => {
    const { container } = setup();

    const fileInput = container.querySelector('input[type="file"]');

    const invalidFile = new File(["invalid data"], "questions.txt", {
      type: "text/plain",
    });

    fireEvent.change(fileInput, {
      target: {
        files: [invalidFile],
      },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /please upload a valid .xlsx excel workbook/i,
    );
  });

  // ==========================================================
  // OVERLAY MODE
  // ==========================================================

  it("renders successfully in overlay mode", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByTestId("quiz-overlay")).toBeInTheDocument();
  });
});
