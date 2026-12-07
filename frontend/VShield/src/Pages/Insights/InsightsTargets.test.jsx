import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeopleList } from "./InsightsPeopleList";

const mocks = vi.hoisted(() => ({
  allPeople: vi.fn(),
  downloadXlsx: vi.fn(),
  peopleBook: vi.fn(),
}));

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, initial, animate, transition, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

vi.mock("../../services/insightsData", () => ({
  usePeoplePage: () => ({
    status: "ready",
    data: {
      counts: {
        department: [
          { value: "Engineering", count: 2 },
          { value: "Finance", count: 1 },
        ],
        campaign: [{ value: "Phishing Test", count: 2 }],
        level: [
          { value: "High", count: 1 },
          { value: "Low", count: 1 },
        ],
      },
      rows: [
        {
          id: "1",
          name: "Kartik",
          department: "Engineering",
          emails: 10,
          clicked: 2,
          reported: 5,
          gave: 1,
        },
      ],
      total: 1,
      pages: 1,
      page: 0,
    },
  }),
  allPeople: mocks.allPeople,
}));

vi.mock("../../services/insightsPeople", () => ({
  peopleBook: mocks.peopleBook,
}));

vi.mock("../../services/xlsx", () => ({
  downloadXlsx: mocks.downloadXlsx,
  xlsxName: () => "people.xlsx",
}));

vi.mock("../Leaderboard/BigPictureTables", () => ({
  Pager: () => <div>Pager</div>,
}));

vi.mock("./insightsUi", () => ({
  EASE: "linear",
  INK: {
    light: {
      good: "green",
      bad: "red",
      severe: "darkred",
    },
    dark: {
      good: "green",
      bad: "red",
      severe: "darkred",
    },
  },
  num: (value) => String(value),
  small: {},
  themeVars: () => ({}),
  TYPE: {
    label: 9,
    body: 10,
    strong: 11,
    figure: 12,
    heading: 14,
  },
}));

const setup = (extra = {}) => {
  const onClose = vi.fn();
  const onBigPicture = vi.fn();

  render(
    <PeopleList
      title="High-risk people"
      where="Departments"
      role="Admin"
      picked={{
        department: ["Engineering"],
        campaign: [],
        level: [],
      }}
      notes={["Clicked"]}
      isDark={false}
      reduce
      onClose={onClose}
      onBigPicture={onBigPicture}
      {...extra}
    />,
  );

  return { onClose, onBigPicture };
};

describe("PeopleList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders people", () => {
    setup();

    expect(
      screen.getByRole("dialog", {
        name: "People · High-risk people",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Kartik")).toBeInTheDocument();
    expect(screen.getAllByText("Engineering").length).toBeGreaterThan(0);
  });

  it("changes a filter", () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: /finance/i }));

    expect(screen.getByText("2 selected")).toBeInTheDocument();
  });

  it("opens Big Picture", () => {
    const { onBigPicture } = setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /open in the big picture/i,
      }),
    );

    expect(onBigPicture).toHaveBeenCalledWith({
      department: ["Engineering"],
      campaign: [],
      level: [],
    });
  });

  it("exports people", async () => {
    mocks.allPeople.mockResolvedValue([
      {
        id: "1",
        name: "Kartik",
      },
    ]);
    mocks.peopleBook.mockReturnValue("workbook");

    setup();

    fireEvent.click(screen.getByRole("button", { name: /^export$/i }));

    await waitFor(() => {
      expect(mocks.downloadXlsx).toHaveBeenCalledWith(
        "people.xlsx",
        "workbook",
      );
    });
  });

  it("closes the list", () => {
    const { onClose } = setup();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes with Escape", () => {
    const { onClose } = setup();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onClose).toHaveBeenCalledOnce();
  });
});
