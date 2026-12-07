import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FindingDetail } from "./BigPictureDetail";

const setView = vi.fn();
const onBack = vi.fn();

vi.mock("framer-motion", () => ({
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
  useReducedMotion: () => true,
}));

vi.mock("../../services/bigPictureFindings", () => ({
  breakdown: () => ({
    kind: "count",
    count: 3,
    departments: [
      {
        name: "Engineering",
        value: 2,
        size: 5,
        mark: false,
      },
      {
        name: "Finance",
        value: 1,
        size: 3,
        mark: false,
      },
    ],
  }),
  count: (value) => String(value),
}));

vi.mock("../../services/bigPictureViews", () => ({
  health: () => ({
    word: "Protected",
    reportRate: 0.8,
    clickRate: 0.1,
  }),
  recordOf: () => ({}),
}));

vi.mock("../../services/bigPictureData", () => ({
  usePicturePeople: () => ({
    status: "ready",
    data: {
      rows: [],
      total: 0,
      pages: 1,
    },
  }),
}));

vi.mock("../../services/glossary", () => ({
  healthWord: (word) => word,
}));

vi.mock("./useFitRows", () => ({
  useFitRows: () => [{ current: null }, 10],
}));

vi.mock("./bigPictureArt", () => ({
  TONE_ART: {
    good: "/good.png",
    bad: "/bad.png",
    watch: "/watch.png",
  },
}));

vi.mock("./BigPictureTables", () => ({
  Chip: ({ children }) => <span>{children}</span>,

  Pager: () => <div>Pager</div>,

  PersonRow: ({ x }) => <div>{x.name}</div>,
}));

const props = {
  f: {
    id: "finding-1",
    tone: "good",
    value: 3,
    headline: "people are protected",
    unit: null,
    link: null,
  },

  r: {
    peopleCount: 10,
    departments: [],
  },

  source: "test",

  view: {
    dept: null,
    q: "",
    page: 0,
    deptQ: "",
    deptPage: 0,
  },

  onView: setView,
  canSeePeople: true,
  isDark: false,

  ink: {
    good: "green",
    bad: "red",
    steady: "gray",
  },

  onBack,
};

describe("FindingDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders finding details", () => {
    render(<FindingDetail {...props} />);

    expect(screen.getByText("3 people are protected")).toBeInTheDocument();

    expect(screen.getByText("Departments")).toBeInTheDocument();

    expect(screen.getByText("Engineering")).toBeInTheDocument();
  });

  it("calls onBack when back button is clicked", () => {
    render(<FindingDetail {...props} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to the overview/i,
      }),
    );

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("calls onBack when Escape is pressed", () => {
    render(<FindingDetail {...props} />);

    fireEvent.keyDown(window, {
      key: "Escape",
    });

    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("selects a department", () => {
    render(<FindingDetail {...props} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /engineering/i,
      }),
    );

    expect(setView).toHaveBeenCalledWith({
      ...props.view,
      dept: "Engineering",
      page: 0,
    });
  });

  it("updates person search", () => {
    render(<FindingDetail {...props} />);

    fireEvent.change(screen.getByPlaceholderText("Find a person"), {
      target: {
        value: "Kartik",
      },
    });

    expect(setView).toHaveBeenCalledWith({
      ...props.view,
      q: "Kartik",
      page: 0,
    });
  });

  it("shows no-one message when people list is empty", () => {
    render(<FindingDetail {...props} />);

    expect(screen.getByText("No one matches.")).toBeInTheDocument();
  });

  it("does not show people pane without permission", () => {
    render(<FindingDetail {...props} canSeePeople={false} />);

    expect(screen.queryByLabelText("People")).not.toBeInTheDocument();
  });
});
