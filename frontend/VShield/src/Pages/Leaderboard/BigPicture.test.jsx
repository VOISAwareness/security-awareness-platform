import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import { BigPictureSheet, BigPictureTeaser, ExportMenu } from "./BigPicture";

/* -------------------- SERVICE MOCKS -------------------- */

vi.mock("../../services/bigPictureTrend", () => ({
  progress: () => ({
    word: "improving",
    from: 100,
    to: 120,
    change: 20,
    earned: 30,
    lost: 10,
  }),
}));

vi.mock("../../services/bigPictureFindings", () => {
  const finding = {
    id: "F1",
    tone: "bad",
    value: 5,
    unit: "people",
    headline: "need attention",
    sub: "Technology",
    link: { dept: "Technology" },
  };

  return {
    count: (value) => String(value),
    share: () => "10%",
    verdict: () => ({
      word: "improving",
    }),
    findings: () => [finding],
    breakdown: () => ({
      kind: "count",
      count: 5,
      departments: [],
    }),
    story: () => ({
      wrong: [finding],
      right: [],
      next: [],
    }),
  };
});

vi.mock("../../services/bigPictureViews", () => ({
  departmentsShown: (r) => r.departments,
  peopleFiltered: () => false,
  verdict: () => ({
    word: "improving",
  }),
}));

vi.mock("../../services/bigPictureExport", () => ({
  departmentsBook: vi.fn(),
  findingBook: vi.fn(),
  peopleBook: vi.fn(),
  reportBook: vi.fn(),
}));

vi.mock("../../services/xlsx", () => ({
  downloadXlsx: vi.fn(),
  xlsxName: () => "report.xlsx",
}));

vi.mock("../../services/bigPictureData", () => ({
  allPicturePeople: vi.fn(() => Promise.resolve([])),
}));

/* -------------------- VISUAL MOCKS -------------------- */

vi.mock("./reportInk", () => ({
  REPORT_INK: {
    light: {
      good: "green",
      bad: "red",
    },
    dark: {
      good: "lightgreen",
      bad: "pink",
    },
  },
}));

vi.mock("./bigPictureArt", () => ({
  VERDICT_ART: {
    improving: "improving.png",
    steady: "steady.png",
    slipping: "slipping.png",
  },

  TONE_ART: {
    bad: "bad.png",
    good: "good.png",
    watch: "watch.png",
  },

  TONE_TINT: {
    light: {
      bad: {
        wash: "#fee",
        edge: "#f00",
      },
      good: {
        wash: "#efe",
        edge: "#0f0",
      },
      watch: {
        wash: "#ffe",
        edge: "#ff0",
      },
    },

    dark: {
      bad: {
        wash: "#300",
        edge: "#f00",
      },
      good: {
        wash: "#030",
        edge: "#0f0",
      },
      watch: {
        wash: "#330",
        edge: "#ff0",
      },
    },
  },
}));

vi.mock("./BigPictureDetail", () => ({
  FindingDetail: ({ f, onBack }) => (
    <div>
      Finding Detail: {f.headline}
      <button type="button" onClick={onBack}>
        Back
      </button>
    </div>
  ),
}));

vi.mock("./BigPictureTables", () => ({
  PeopleTable: () => <div>People Table</div>,

  DepartmentTable: () => <div>Department Table</div>,

  DepartmentPeople: () => <div>Department People</div>,
}));

/* -------------------- TEST DATA -------------------- */

const report = {
  basis: {
    days: 30,
    people: 20,
  },

  peopleCount: 20,

  moved: {
    climbed: 4,
    slipped: 2,
  },

  departments: [
    {
      name: "Technology",
      people: 10,
    },
  ],
};

const shell = {
  FILLET: 10,
};

/* -------------------- TESTS -------------------- */

describe("BigPicture components", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("opens export menu and runs item", () => {
    const run = vi.fn();

    render(
      <ExportMenu
        items={[
          {
            id: "report",
            label: "Full report",
            run,
          },
        ]}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /export/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("menuitem", {
        name: /full report/i,
      }),
    );

    expect(run).toHaveBeenCalledTimes(1);
  });

  test("opens big picture from teaser", () => {
    const onOpen = vi.fn();

    render(<BigPictureTeaser r={report} onOpen={onOpen} />);

    expect(screen.getByText(/the last 30 days/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /open the big picture/i,
      }),
    );

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test("switches between report tabs", () => {
    render(
      <BigPictureSheet
        r={report}
        source={{}}
        isDark={false}
        canSeePeople
        shell={shell}
      />,
    );

    expect(screen.getByText("Security Pulse")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("tab", {
        name: /people/i,
      }),
    );

    expect(screen.getByText("People Table")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("tab", {
        name: /departments/i,
      }),
    );

    expect(screen.getByText("Department Table")).toBeInTheDocument();
  });
});
