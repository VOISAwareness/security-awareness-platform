import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GroupBars, Trend } from "./InsightsTrends";

vi.mock("./useSize", () => ({
  useSize: () => [{ current: null }, { w: 400, h: 200 }],
}));

vi.mock("./InsightsCharts", () => ({
  Tip: ({ children }) => <div>{children}</div>,
}));

vi.mock("./insightsUi", () => ({
  TYPE: {
    label: 9,
    small: 10,
    body: 11,
    strong: 12,
    figure: 14,
  },
  alpha: (color) => color,
}));

const points = [
  {
    to: Date.UTC(2026, 10, 1),
    value: 20,
  },
  {
    to: Date.UTC(2026, 11, 1),
    value: 30,
  },
];

describe("InsightsTrends", () => {
  it("renders trend", () => {
    render(
      <Trend
        points={points}
        lo={0}
        hi={40}
        ticks={[0, 20, 40]}
        tickText={(v) => v}
        lines={[
          {
            key: "value",
            color: "blue",
          },
        ]}
        label="Risk trend"
      />,
    );

    expect(screen.getByRole("img", { name: "Risk trend" })).toBeInTheDocument();
  });

  it("selects trend point", () => {
    const onPick = vi.fn();

    const { container } = render(
      <Trend
        points={points}
        lo={0}
        hi={40}
        ticks={[0, 20, 40]}
        tickText={(v) => v}
        lines={[
          {
            key: "value",
            color: "blue",
          },
        ]}
        label="Risk trend"
        onPick={onPick}
      />,
    );

    fireEvent.click(container.querySelector('[data-ins-pick="0"]'));

    expect(onPick).toHaveBeenCalledWith(0);
  });

  it("renders group bars", () => {
    render(
      <GroupBars
        rows={[
          {
            label: "Trained",
            value: 0.2,
            color: "green",
          },
          {
            label: "Not trained",
            value: 0.4,
            color: "red",
          },
        ]}
        max={1}
        text={(v) => `${v * 100}%`}
        gap="20% difference"
      />,
    );

    expect(screen.getByText("Trained")).toBeInTheDocument();
    expect(screen.getByText("Not trained")).toBeInTheDocument();
    expect(screen.getByText("20% difference")).toBeInTheDocument();
  });
});
