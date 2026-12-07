import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DepartmentPeople,
  DepartmentTable,
  Pager,
  PeopleTable,
  PersonRow,
} from "./BigPictureTables";

const onView = vi.fn();
const onSelected = vi.fn();
const onBack = vi.fn();
const onOpen = vi.fn();

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
  useReducedMotion: () => true,
}));

vi.mock("../../GlobalComponents/LevelBadge", () => ({
  default: () => <span>Level</span>,
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div>{message}</div>,
}));

vi.mock("../../services/levels", () => ({
  LEVEL_BY_ID: {},
  rankName: () => "Level",
}));

vi.mock("../../services/bigPicture", () => ({
  GROUPS: [{ id: "beginner", brief: "Beginner" }],
  PEOPLE_FILTERS: [{ id: "all", label: "Everyone" }],
}));

vi.mock("../../services/bigPictureFindings", () => ({
  count: (n) => String(n),
  share: () => "50%",
}));

vi.mock("../../services/bigPictureViews", () => ({
  standsOut: () => null,
  departmentsShown: (r) => r.departments,
}));

vi.mock("../../services/bigPictureData", () => ({
  allPicturePeople: vi.fn(() => Promise.resolve([])),

  usePicturePeople: () => ({
    status: "ready",
    data: {
      rows: [
        {
          key: "1",
          name: "Kartik",
          dept: "Engineering",
          rank: 1,
          points: 100,
          change: 5,
        },
      ],
      total: 1,
      pages: 1,
    },
  }),
}));

vi.mock("./PointsPlate", () => ({
  PointsPlate: ({ pts }) => <span>{pts}</span>,
}));

vi.mock("./useFitRows", () => ({
  useFitRows: () => [{ current: null }, 10],
}));

const ink = {
  good: "#00ff00",
  bad: "#ff0000",
};

const r = {
  departments: [
    {
      name: "Engineering",
      people: 5,
      perPerson: 10,
      belowZero: 1,
      slipped: 1,
      tookPart: 5,
      reportRate: 0.8,
      clickRate: 0.2,
    },
  ],
};

const peopleView = {
  q: "",
  show: "all",
  dept: "all",
  level: "all",
  sort: { key: "rank", dir: "asc" },
  page: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Pager", () => {
  it("changes page", () => {
    const fn = vi.fn();

    render(<Pager page={0} pages={2} total={20} size={10} onPage={fn} />);

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    expect(fn).toHaveBeenCalledWith(1);
  });
});

describe("PersonRow", () => {
  it("renders person and handles click", () => {
    const fn = vi.fn();

    render(
      <PersonRow
        x={{
          key: "1",
          name: "Kartik",
          dept: "Engineering",
          rank: 1,
          points: 100,
          change: 5,
        }}
        ink={ink}
        cols="1fr"
        onPick={fn}
      />,
    );

    expect(screen.getByText("Kartik")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("row"));

    expect(fn).toHaveBeenCalled();
  });
});

describe("PeopleTable", () => {
  it("renders and searches", () => {
    render(
      <PeopleTable
        r={r}
        source="test"
        view={peopleView}
        onView={onView}
        selected={new Map()}
        onSelected={onSelected}
        isDark={false}
        ink={ink}
      />,
    );

    expect(screen.getByText("Kartik")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Find a person"), {
      target: { value: "John" },
    });

    expect(onView).toHaveBeenCalledWith(
      expect.objectContaining({
        q: "John",
        page: 0,
      }),
    );
  });
});

describe("DepartmentTable", () => {
  it("renders and opens department", () => {
    render(
      <DepartmentTable
        r={r}
        view={{
          q: "",
          page: 0,
          sort: { key: "name", dir: "asc" },
        }}
        onView={onView}
        selected={new Set()}
        onSelected={onSelected}
        onOpen={onOpen}
        isDark={false}
      />,
    );

    const button = screen.getByRole("button", {
      name: /see the people in engineering/i,
    });

    fireEvent.click(button);

    expect(onOpen).toHaveBeenCalledWith("Engineering");
  });
});

describe("DepartmentPeople", () => {
  it("renders and goes back", () => {
    render(
      <DepartmentPeople
        r={r}
        source="test"
        name="Engineering"
        view={{ q: "", page: 0 }}
        onView={onView}
        onBack={onBack}
        isDark={false}
        ink={ink}
      />,
    );

    expect(screen.getByText("Kartik")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to the departments/i,
      }),
    );

    expect(onBack).toHaveBeenCalled();
  });
});
