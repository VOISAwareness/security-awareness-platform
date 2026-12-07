import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Insights from "./Insights";

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: ({ children, ...p }) => <div {...p}>{children}</div>,
  },
  useReducedMotion: () => true,
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: false,
    user: { role: "Admin" },
    hasAccess: () => false,
  }),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ pathname: "/insights", state: null }),
}));

vi.mock("../../services/insightsData", () => ({
  useInsightsData: () => ({
    status: "ready",
    data: {
      items: [],
      people: [],
      programmes: [],
      org: {},
      asOf: Date.now(),
    },
  }),
}));

vi.mock("../../services/insights", () => ({
  insights: () => ({
    basis: {
      campaigns: 0,
      from: Date.now() - 2592000000,
      end: Date.now(),
      days: 30,
    },
    now: {
      delivered: 0,
      compromised: 0,
      openRate: 0,
      hooked: 0,
      reportRate: 0,
      reported: 0,
    },
    before: null,
  }),

  peopleInsights: () => ({
    now: {
      score: 0,
      highRisk: 0,
      people: 1,
      programmes: [],
      training: {
        completion: 0,
        assigned: 0,
      },
    },
    before: null,
    departments: [],
  }),

  standsOut: () => [],
}));

vi.mock("../../services/insightsTargets", () => ({
  standing: () => "on",
  targetText: () => "10%",
  targetsWith: () => ({
    riskScore: {},
    highRiskShare: {},
    hookRate: {},
    reportRate: {},
    gaveDetails: {},
    trainingCompletion: {},
  }),
}));

vi.mock("../../services/deptTargets", () => ({
  deptTargets: () => [],
}));

vi.mock("../../services/insightsPeople", () => ({
  DRIVERS: [],
}));

vi.mock("../../services/identity", () => ({
  actorFor: () => "test",
}));

vi.mock("../../services/api", () => ({
  api: {
    insightsTargets: {
      get: vi.fn(() =>
        Promise.resolve({
          targets: {},
          version: 0,
        }),
      ),
      save: vi.fn(),
    },
  },
}));

vi.mock("./InsightsPages", () => ({
  SummaryPage: () => <div>Summary Content</div>,
  DepartmentsPage: () => <div>Departments Content</div>,
  CampaignsPage: () => <div>Campaigns Content</div>,
  TrainingPage: () => <div>Training Content</div>,
  DepartmentPage: () => <div>Department Content</div>,
}));

vi.mock("./InsightsBits", () => ({
  Definition: ({ children }) => <>{children}</>,
  Delta: () => null,
  Explain: ({ children }) => <>{children}</>,
}));

vi.mock("./InsightsTargets", () => ({
  TargetBar: () => <div />,
  TargetsButton: () => null,
  TargetsEditor: () => null,
}));

vi.mock("./InsightsPeopleList", () => ({
  PeopleList: () => null,
}));

vi.mock("../Leaderboard/BigPicture", () => ({
  ExportMenu: () => null,
}));

vi.mock("../../services/insightsExport", () => ({
  insightsBook: vi.fn(),
  insightsSummary: vi.fn(),
}));

vi.mock("../../services/xlsx", () => ({
  downloadXlsx: vi.fn(),
  xlsxName: vi.fn(),
}));

vi.mock("./insightsUi", () => ({
  EASE: "linear",
  INK: { light: {}, dark: {} },
  TYPE: {
    small: 10,
    body: 11,
    figure: 12,
    heading: 14,
    number: 16,
  },
  change: () => ({ delta: null }),
  eyebrow: {},
  small: {},
  num: (n) => String(n ?? 0),
  swap: () => ({}),
  themeVars: () => ({}),
}));

describe("Insights", () => {
  it("renders", () => {
    render(<Insights />);

    expect(
      screen.getByRole("heading", { name: "Insights" }),
    ).toBeInTheDocument();
  });

  it("changes tab", () => {
    render(<Insights />);

    fireEvent.click(screen.getByRole("tab", { name: /campaigns/i }));

    expect(screen.getByText("Campaigns Content")).toBeInTheDocument();
  });

  it("changes period", () => {
    render(<Insights />);

    fireEvent.click(screen.getByRole("radio", { name: "60 days" }));

    expect(screen.getByRole("radio", { name: "60 days" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});
