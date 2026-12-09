import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import IndividualQuizGallery from "./IndividualQuizGallery";

// ============================================================
// MOCK CHILD COMPONENTS
// ============================================================

vi.mock("../../components/shared/TrainingGalleryPanel", () => ({
  default: ({
    title,
    count,
    search,
    setSearch,
    sortBy,
    setSortBy,
    actionButton,
    children,
  }) => (
    <div>
      <h2>{title}</h2>

      <span data-testid="quiz-count">{count}</span>

      <input
        aria-label="Search Quizzes"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <select
        aria-label="Sort Quizzes"
        value={sortBy}
        onChange={(e) => setSortBy(e.target.value)}
      >
        <option>Latest Created Date</option>
        <option>Oldest Created Date</option>
        <option>Latest Updated</option>
        <option>Shortest Expiring Date</option>
      </select>

      {actionButton}
      {children}
    </div>
  ),
}));

vi.mock("../../components/cards/TrainingQuizCard", () => ({
  TrainingQuizCard: ({ quiz, onPreview, onEdit }) => (
    <div data-testid="quiz-card">
      <span>{quiz.TrainingQuizName}</span>

      <button type="button" onClick={() => onPreview(quiz)}>
        Preview {quiz.TrainingQuizID}
      </button>

      <button type="button" onClick={() => onEdit(quiz)}>
        Edit {quiz.TrainingQuizID}
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const quizzes = [
  {
    TrainingQuizID: "QUIZ-001",
    TrainingQuizName: "Phishing Assessment",
    CreatedOn: "2026-01-10",
    updatedAt: "2026-01-15",
    ExpiryDate: "2026-12-20",
  },
  {
    TrainingQuizID: "QUIZ-002",
    TrainingQuizName: "Cyber Security Quiz",
    CreatedOn: "2026-02-10",
    updatedAt: "2026-02-15",
    ExpiryDate: "2026-11-20",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  quizzes,
  search: "",
  setSearch: vi.fn(),
  isDark: false,
  setActiveQuiz: vi.fn(),
  setEditingQuiz: vi.fn(),
  setShowQuizCreator: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<IndividualQuizGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("IndividualQuizGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders quiz assessments", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Assessments",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Phishing Assessment")).toBeInTheDocument();

    expect(screen.getByText("Cyber Security Quiz")).toBeInTheDocument();

    expect(screen.getByTestId("quiz-count")).toHaveTextContent("2");
  });

  it("filters quizzes by name", () => {
    setup({
      search: "phishing",
    });

    expect(screen.getByText("Phishing Assessment")).toBeInTheDocument();

    expect(screen.queryByText("Cyber Security Quiz")).not.toBeInTheDocument();
  });

  it("filters quizzes by ID", () => {
    setup({
      search: "QUIZ-002",
    });

    expect(screen.getByText("Cyber Security Quiz")).toBeInTheDocument();

    expect(screen.queryByText("Phishing Assessment")).not.toBeInTheDocument();
  });

  it("sorts quizzes by oldest created date", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Quizzes"), {
      target: {
        value: "Oldest Created Date",
      },
    });

    const cards = screen.getAllByTestId("quiz-card");

    expect(cards[0]).toHaveTextContent("Phishing Assessment");

    expect(cards[1]).toHaveTextContent("Cyber Security Quiz");
  });

  it("opens quiz preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Preview QUIZ-001",
      }),
    );

    expect(defaultProps.setActiveQuiz).toHaveBeenCalledWith(quizzes[0]);
  });

  it("opens quiz editor", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit QUIZ-001",
      }),
    );

    expect(defaultProps.setEditingQuiz).toHaveBeenCalledWith(quizzes[0]);
  });

  it("opens quiz creator", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /add quiz/i,
      }),
    );

    expect(defaultProps.setShowQuizCreator).toHaveBeenCalledWith(true);
  });

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Phishing Assessment")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Assessments",
      }),
    ).toBeInTheDocument();
  });
});
