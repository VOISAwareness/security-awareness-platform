import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  CampaignsPage,
  DepartmentPage,
  DepartmentsPage,
  SummaryPage,
  TrainingPage,
} from "./InsightsPages";

vi.mock("./InsightsCharts", () => ({
  Card: ({ title, action, children }) => (
    <section>
      <h2>{title}</h2>
      {action}
      {children}
    </section>
  ),
}));

vi.mock("./InsightsBits", () => ({
  FitList: ({ items, render }) => (
    <div>{items.map((item, index) => render(item, index))}</div>
  ),
}));

vi.mock("./InsightsTrends", () => ({
  Trend: ({ label, onPick }) => (
    <button type="button" aria-label={label} onClick={() => onPick?.(0)}>
      Trend
    </button>
  ),
}));

vi.mock("./useSize", () => ({
  useSize: () => [{ current: null }, { w: 500, h: 300 }],
}));

vi.mock("../../services/insightsSummary", () => ({
  trends: () => ({
    risk: [
      { range: "November", score: 20 },
      { range: "December", score: 18 },
    ],
    months: [
      {
        range: "December",
        reportRate: 0.6,
        hooked: 0.1,
        gave: 0.05,
        avgReport: 120,
      },
    ],
    trained: [
      {
        range: "December",
        rate: 0.8,
        assigned: 10,
        completed: 8,
      },
    ],
  }),
}));

vi.mock("../../services/insightsPeople", () => ({
  DRIVERS: [
    {
      key: "neverReported",
      label: "Never reported",
      rule: "Has never reported",
    },
  ],
}));

vi.mock("../../services/insightsTargets", () => ({
  targetText: (target, unit = "") => `${target.target}${unit}`,
}));

vi.mock("./insightsUi", () => ({
  alpha: (color) => color,
  day: () => "7 Dec",
  num: (value) => String(value ?? 0),
  pc: (value) => (Number.isFinite(value) ? `${Math.round(value * 100)}%` : "—"),
  pc1: (value) =>
    Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—",
  small: {},
  TYPE: {
    label: 9,
    small: 10,
    body: 11,
    strong: 12,
    figure: 14,
    heading: 16,
  },
}));

const ink = {
  good: "green",
  bad: "red",
  caution: "orange",
  severe: "darkred",
  measure: "blue",
};

const targets = {
  riskScore: { target: 25, better: "down" },
  highRiskShare: { target: 0.2, better: "down" },
  openRate: { target: 0.5 },
  hookRate: { target: 0.1, better: "down" },
  gaveDetails: { target: 0.05, better: "down" },
  reportRate: { target: 0.5, better: "up" },
  trainingCompletion: { target: 0.8, better: "up" },
  firstReport: { target: 120, better: "down" },
};

const m = {
  basis: {
    from: Date.UTC(2026, 10, 1),
    days: 30,
  },

  campaigns: [
    {
      id: "1",
      name: "Older Campaign",
      started: "2026-10-01",
      delivered: 100,
      openRate: 0.5,
      hooked: 0.2,
      reportRate: 0.3,
      compromised: 5,
    },
    {
      id: "2",
      name: "Newest Campaign",
      started: "2026-12-01",
      delivered: 200,
      openRate: 0.6,
      hooked: 0.1,
      reportRate: 0.4,
      compromised: 4,
    },
  ],

  lures: [
    {
      type: "Credential",
      clicked: 10,
      hooked: 0.1,
      reportRate: 0.4,
    },
  ],
};

const department = {
  name: "Engineering",
  people: 10,
  now: {
    riskScore: 20,
    highRiskShare: 0.1,
    openRate: 0.5,
    hookRate: 0.1,
    gaveDetails: 0.02,
    reportRate: 0.6,
    trainingCompletion: 0.8,
  },
  before: {
    riskScore: 22,
    highRiskShare: 0.2,
    openRate: 0.4,
    hookRate: 0.2,
    gaveDetails: 0.03,
    reportRate: 0.5,
    trainingCompletion: 0.7,
  },
};

const baseCtx = {
  m,
  ink,
  reduce: true,
  targets,
  depts: [department],
  openDept: vi.fn(),
  people: vi.fn(),
};

describe("InsightsPages", () => {
  it("renders summary cards", () => {
    const p = {
      now: {},
      departments: [],
    };

    render(<SummaryPage ctx={{ ...baseCtx, p }} />);

    expect(
      screen.getByRole("heading", { name: "Risk score" }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Trained rate" }),
    ).toBeInTheDocument();
  });

  it("opens a department", () => {
    const openDept = vi.fn();

    render(<DepartmentsPage ctx={{ ...baseCtx, openDept }} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /engineering.*open it/i,
      }),
    );

    expect(openDept).toHaveBeenCalledWith("Engineering");
  });

  it("sorts and opens a campaign", () => {
    const people = vi.fn();

    render(<CampaignsPage ctx={{ ...baseCtx, people }} />);

    fireEvent.click(
      screen.getByRole("tab", {
        name: "Most clicked",
      }),
    );

    fireEvent.click(screen.getByText("Older Campaign").closest("button"));

    expect(people).toHaveBeenCalledWith("Older Campaign", {
      campaign: "Older Campaign",
    });
  });

  it("renders department details and opens a level", () => {
    const people = vi.fn();

    const table = {
      departments: {
        Engineering: {
          byMonth: [
            {
              to: Date.UTC(2026, 10, 30),
              people: 10,
              high: 3,
              Low: 4,
              Moderate: 3,
              High: 2,
              Critical: 1,
            },
          ],
          drivers: {
            neverReported: 2,
          },
          lures: [
            {
              type: "Credential",
              v: 0.2,
              clicked: 2,
              got: 10,
            },
          ],
        },
      },
    };

    render(
      <DepartmentPage
        name="Engineering"
        ctx={{
          ...baseCtx,
          table,
          people,
        }}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /low/i,
      }),
    );

    expect(people).toHaveBeenCalledWith(
      "Low risk",
      expect.objectContaining({
        department: "Engineering",
        level: "Low",
      }),
    );
  });

  it("renders training and opens progress", () => {
    const people = vi.fn();

    const p = {
      now: {
        training: {
          assigned: 10,
          started: 8,
          completed: 6,
          passed: 5,
        },
        cohorts: {
          groups: [
            {
              key: "Assigned",
              rate: 0.2,
              people: 5,
              clicked: 1,
            },
            {
              key: "Voluntary",
              rate: 0.1,
              people: 3,
              clicked: 1,
            },
            {
              key: "None",
              rate: 0.3,
              people: 2,
              clicked: 1,
            },
          ],
        },
      },

      departments: [
        {
          name: "Engineering",
          training: {
            completion: 0.8,
            quizPassRate: 0.7,
            quizScore: 75,
            assigned: 10,
          },
        },
      ],
    };

    const programmes = [
      {
        program: "Security Basics",
        completion: 0.8,
        quizPassRate: 0.7,
        quizScore: 75,
        avgDays: 2,
        assigned: 10,
      },
    ];

    render(
      <TrainingPage ctx={{ ...baseCtx, p, people }} programmes={programmes} />,
    );

    fireEvent.click(screen.getByText("Completed").closest('[role="button"]'));

    expect(people).toHaveBeenCalledWith("Completed", { step: "Completed" });
  });
});
