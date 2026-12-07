import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  Blocks,
  Card,
  CompareBars,
  Donut,
  GoTo,
  Insight,
  Legend,
  PillColumns,
  RingGauge,
  Segmented,
  StepFunnel,
  Tip,
} from "./InsightsCharts";

vi.mock("framer-motion", () => {
  const Component =
    (Tag) =>
    ({
      children,
      layoutId,
      initial,
      animate,
      transition,
      whileHover,
      whileTap,
      ...props
    }) => <Tag {...props}>{children}</Tag>;

  return {
    motion: {
      div: Component("div"),
      section: Component("section"),
      span: Component("span"),
      circle: Component("circle"),
      rect: Component("rect"),
      path: Component("path"),
      g: Component("g"),
    },
  };
});

vi.mock("./useSize", () => ({
  useSize: () => [{ current: null }, { w: 400, h: 240 }],
}));

vi.mock("./InsightsBits", async () => {
  const { createContext } = await import("react");
  const Context = createContext(false);

  const Returning = ({ children }) => (
    <Context.Provider value={false}>{children}</Context.Provider>
  );

  Returning.Context = Context;

  return {
    Returning,
    Define: ({ term }) => <span>{term}</span>,
    Delta: ({ c }) => <span>{c.shown}</span>,
  };
});

vi.mock("./insightsUi", () => ({
  EASE: "linear",
  HEAD_H: 20,
  SPRING: { duration: 0 },
  TIER_WORD: {
    low: "Low",
    moderate: "Moderate",
    high: "High",
    critical: "Critical",
  },
  cardTitle: {},
  pc: (value) => `${Math.round(value * 100)}%`,
  pc1: (value) => `${(value * 100).toFixed(1)}%`,
  rise: () => ({}),
  small: {},
  TYPE: {
    label: 9,
    small: 10,
    body: 11,
    strong: 12,
    title: 14,
    figure: 16,
    heading: 18,
  },
}));

const parts = [
  {
    key: "safe",
    label: "Safe",
    value: 70,
    text: "70 people",
    color: "#16A34A",
  },
  {
    key: "risk",
    label: "Risk",
    value: 30,
    text: "30 people",
    color: "#DC2626",
  },
];

describe("InsightsCharts", () => {
  it("opens a card", () => {
    const onOpen = vi.fn();

    render(
      <Card title="Risk" onOpen={onOpen}>
        Content
      </Card>,
    );

    fireEvent.click(screen.getByText("Open"));

    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("changes segmented option", () => {
    const onChange = vi.fn();

    render(
      <Segmented
        id="view"
        label="View"
        value="people"
        options={[
          { id: "people", label: "People" },
          { id: "departments", label: "Departments" },
        ]}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole("radio", { name: "Departments" }));

    expect(onChange).toHaveBeenCalledWith("departments");
  });

  it("renders ring gauge", () => {
    render(
      <RingGauge
        value={75}
        max={100}
        color="green"
        label="Completion 75%"
        reduce
      >
        75%
      </RingGauge>,
    );

    expect(
      screen.getByRole("img", { name: "Completion 75%" }),
    ).toBeInTheDocument();

    expect(screen.getByText("75%")).toBeInTheDocument();
  });

  it("renders blocks and donut", () => {
    const { rerender } = render(<Blocks parts={parts} reduce />);

    expect(screen.getByText("70%")).toBeInTheDocument();
    expect(screen.getByText("30%")).toBeInTheDocument();

    rerender(
      <Donut parts={parts} label="Risk distribution" reduce>
        100
      </Donut>,
    );

    expect(
      screen.getByRole("img", { name: "Risk distribution" }),
    ).toBeInTheDocument();
  });

  it("opens a pill column", () => {
    const onOpen = vi.fn();

    render(
      <PillColumns
        items={[
          {
            key: "engineering",
            label: "Engineering",
            value: 0.6,
            text: "60%",
          },
        ]}
        color="blue"
        label="risk"
        reduce
        onOpen={onOpen}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /engineering: 60\.0% risk/i,
      }),
    );

    expect(onOpen).toHaveBeenCalledWith("engineering");
  });

  it("renders comparison and funnel charts", () => {
    const { rerender } = render(
      <CompareBars
        reduce
        rows={[
          {
            key: "engineering",
            label: "Engineering",
            value: 40,
            text: "40%",
            color: "blue",
          },
        ]}
      />,
    );

    expect(
      screen.getByRole("img", {
        name: /engineering: 40%/i,
      }),
    ).toBeInTheDocument();

    rerender(
      <StepFunnel
        reduce
        color="blue"
        steps={[
          { key: "sent", label: "Sent", value: 100 },
          { key: "opened", label: "Opened", value: 50 },
        ]}
      />,
    );

    expect(
      screen.getByRole("img", {
        name: /sent 100, opened 50/i,
      }),
    ).toBeInTheDocument();
  });
});
