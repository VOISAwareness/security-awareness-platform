import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  act,
} from "@testing-library/react";

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import LearningProgress from "./TrainingReportLandingPage";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  useTrainingReport: vi.fn(),
  allReportRecords: vi.fn(),
}));

vi.mock("../../../services/trainingReport", () => ({
  useTrainingReport: mocks.useTrainingReport,
  allReportRecords: mocks.allReportRecords,
}));

vi.mock("../../Insights/insightsUi", () => ({
  INK: {
    light: {
      measure: "#555",
      brand: "#8B5CF6",
      good: "#16A34A",
      caution: "#F59E0B",
      bad: "#EF4444",
    },
    dark: {
      measure: "#AAA",
      brand: "#8B5CF6",
      good: "#16A34A",
      caution: "#F59E0B",
      bad: "#EF4444",
    },
  },

  themeVars: () => ({}),

  num: (value) => String(value),
}));

vi.mock("../../Insights/InsightsTargets", () => ({
  TargetBar: () => <div data-testid="target-bar" />,
}));

// ============================================================
// TEST DATA
// ============================================================

const records = [
  {
    fullName: "Kartik Samantaray",
    email: "kartik@vodafone.com",
    department: "Engineering",
    startDate: "01-Dec-2026",
    completionDate: "05-Dec-2026",
    completionPercentage: 100,
    status: "Completed",
    enrollments: 2,
  },
  {
    fullName: "Riya Sharma",
    email: "riya@vodafone.com",
    department: "HR",
    startDate: "02-Dec-2026",
    completionDate: "",
    completionPercentage: 50,
    status: "In Progress",
    enrollments: 1,
  },
];

const reportData = {
  stats: {
    completed: 8,
    ongoing: 4,
    notStarted: 6,
    overdue: 2,
  },

  learners: 20,

  departments: ["Engineering", "HR"],

  departmentStats: [
    {
      name: "Engineering",
      completionRate: 80,
      total: 12,
    },
    {
      name: "HR",
      completionRate: 60,
      total: 8,
    },
  ],

  records,

  total: 20,
  pages: 2,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<LearningProgress isDark={false} {...props} />);

describe("LearningProgress", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.useTrainingReport.mockReturnValue({
      status: "success",
      error: null,
      data: reportData,
    });

    mocks.allReportRecords.mockResolvedValue({
      records,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders the dashboard", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: /learning progress & analytics dashboard/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /progress distribution/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /detailed progress directory/i,
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // KPI VALUES
  // ==========================================================

  it("shows KPI values and completion rate", () => {
    setup();

    expect(screen.getByText("40.0%")).toBeInTheDocument();

    expect(screen.getByText("Target 85%")).toBeInTheDocument();

    expect(screen.getByText("20")).toBeInTheDocument();
  });

  // ==========================================================
  // LEARNER RECORDS
  // ==========================================================

  it("renders learner records", () => {
    setup();

    expect(screen.getByText("Kartik Samantaray")).toBeInTheDocument();

    expect(screen.getByText("Riya Sharma")).toBeInTheDocument();

    expect(screen.getByText("kartik@vodafone.com")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY STATE
  // ==========================================================

  it("shows empty state when no records exist", () => {
    mocks.useTrainingReport.mockReturnValue({
      status: "success",
      error: null,
      data: {
        ...reportData,
        records: [],
        total: 0,
        pages: 1,
      },
    });

    setup();

    expect(
      screen.getByText(/no learning records matching the active filters/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // LOADING STATE
  // ==========================================================

  it("shows loading state", () => {
    mocks.useTrainingReport.mockReturnValue({
      status: "loading",
      error: null,
      data: {
        ...reportData,
        records: [],
      },
    });

    setup();

    expect(
      screen.getByText(/loading training assignments from server/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // ERROR STATE
  // ==========================================================

  it("shows error state", () => {
    mocks.useTrainingReport.mockReturnValue({
      status: "failed",
      error: new Error("Server unavailable"),
      data: {
        ...reportData,
        records: [],
      },
    });

    setup();

    expect(
      screen.getByText(/could not load training assignments/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // SEARCH DEBOUNCE
  // ==========================================================

  it("debounces learner search before updating server filters", async () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search learner name, email, department/i),
      {
        target: {
          value: "Kartik",
        },
      },
    );

    await waitFor(() => {
      expect(mocks.useTrainingReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          q: "Kartik",
          page: 0,
          size: 10,
        }),
      );
    });
  });

  // ==========================================================
  // STATUS FILTER
  // ==========================================================

  it("filters by status", () => {
    setup();

    const statusButton = screen.getByRole("button", {
      name: "Overdue",
    });

    fireEvent.click(statusButton);

    expect(mocks.useTrainingReport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: "Overdue",
      }),
    );
  });

  // ==========================================================
  // DEPARTMENT FILTER
  // ==========================================================

  it("filters by department", () => {
    setup();

    const departmentSelect = screen.getAllByRole("combobox")[0];

    fireEvent.change(departmentSelect, {
      target: {
        value: "Engineering",
      },
    });

    expect(mocks.useTrainingReport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dept: "Engineering",
      }),
    );
  });

  // ==========================================================
  // PAGINATION
  // ==========================================================

  it("navigates to the next page", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /next/i,
      }),
    );

    expect(mocks.useTrainingReport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        size: 10,
      }),
    );
  });

  // ==========================================================
  // CSV EXPORT
  // ==========================================================

  it("exports filtered training records as CSV", async () => {
    const createObjectURL = vi.fn(() => "blob:test-report");

    const revokeObjectURL = vi.fn();

    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /export csv/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.allReportRecords).toHaveBeenCalledWith({
        q: "",
        dept: "All",
        status: "All",
      });
    });

    await waitFor(() => {
      expect(createObjectURL).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:test-report");
    });

    clickSpy.mockRestore();
  });
});
