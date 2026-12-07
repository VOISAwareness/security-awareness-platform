import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  Delta,
  HealthChip,
  Meter,
  InlineBar,
  Heads,
  Define,
  Returning,
  Fill,
  FitList,
} from "./InsightsBits";

vi.mock("../Leaderboard/BigPictureTables", () => ({
  Chip: ({ children }) => <span>{children}</span>,
  Pager: () => <div>Pager</div>,
}));

vi.mock("../Leaderboard/useFitRows", () => ({
  useFitRows: () => [{ current: null }, 2],
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));

vi.mock("./useSize", () => ({
  useSize: () => [{ current: null }, { h: 500 }],
}));

describe("InsightsBits", () => {
  const ink = {
    good: "green",
    bad: "red",
    context: "gray",
  };

  it("renders Delta", () => {
    render(<Delta c={{ dir: "up", shown: "10%", good: true }} ink={ink} say />);

    expect(screen.getByText("+10%")).toBeInTheDocument();
    expect(screen.getByText("better")).toBeInTheDocument();
  });

  it("renders HealthChip", () => {
    render(
      <HealthChip
        h={{
          word: "Protected",
          reportRate: 0.8,
          clickRate: 0.1,
        }}
        ink={ink}
      />,
    );

    expect(screen.getByText(/Protected/i)).toBeInTheDocument();
  });

  it("renders meter", () => {
    render(<Meter value={50} max={100} label="50%" color="green" />);

    expect(screen.getByText("50%")).toBeInTheDocument();
  });

  it("renders inline bar", () => {
    render(<InlineBar value={50} max={100} label="50%" color="green" />);

    expect(screen.getByText("50%")).toBeInTheDocument();
  });

  it("renders column headings", () => {
    render(
      <Heads cols="1fr 1fr">
        <span>Name</span>
        <span>Score</span>
      </Heads>,
    );

    expect(screen.getByText("Name")).toBeInTheDocument();
    expect(screen.getByText("Score")).toBeInTheDocument();
  });

  it("renders Fill", () => {
    const { container } = render(
      <Returning value>
        <Fill width="50%" color="green" />
      </Returning>,
    );

    expect(container.querySelector("span")).toHaveStyle({
      width: "50%",
    });
  });

  it("renders FitList items", () => {
    render(
      <FitList
        items={["One", "Two"]}
        rowH={40}
        render={(item) => <div key={item}>{item}</div>}
      />,
    );

    expect(screen.getByText("One")).toBeInTheDocument();
    expect(screen.getByText("Two")).toBeInTheDocument();
  });
});
