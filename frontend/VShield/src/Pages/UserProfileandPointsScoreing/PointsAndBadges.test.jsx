import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import PointsAndBadges from "./PointsAndBadges";

/* ---------- Mocks ---------- */

vi.mock("../../GlobalComponents/BadgeMedal", () => ({
  default: ({ onSelect }) => <button onClick={onSelect}>Badge</button>,
}));

vi.mock("../../services/levels", () => {
  const steps = [
    { id: "1", rank: 1, min: 0 },
    { id: "2", rank: 2, min: 100 },
    { id: "3", rank: 3, min: 200 },
  ];

  return {
    BELOW_LEVELS: steps,
    LEVEL_FAMILIES: [steps],
    rankName: (level) => level?.name || `Rank ${level?.rank}`,
    riskStatus: () => ({
      tone: "low",
      label: "Low Risk",
    }),
    riskPosition: () => 20,
    riskColor: () => "green",
  };
});

/* ---------- Data ---------- */

const standing = {
  points: 150,
  rank: 3,
  total: 10,

  level: {
    id: "L1",
    level: 1,
    rank: 2,
    grade: true,
    name: "Guardian",
    color: "#22c55e",
    light: "#dcfce7",
  },

  progress: {
    pct: 50,
    toNext: 50,
    isTop: false,
    next: {
      rank: 3,
      name: "Expert",
    },
  },

  best: {
    rank: 3,
    name: "Expert",
    min: 200,
  },
};

const renderPage = (props = {}) =>
  render(
    <MemoryRouter>
      <PointsAndBadges standing={standing} isDark={false} {...props} />
    </MemoryRouter>,
  );

/* ---------- Tests ---------- */

describe("PointsAndBadges", () => {
  test("renders standing details", () => {
    renderPage();

    expect(screen.getByText("Guardian")).toBeInTheDocument();

    expect(screen.getByText("150")).toBeInTheDocument();

    expect(screen.getByText("Low Risk")).toBeInTheDocument();

    expect(
      screen.getByRole("link", {
        name: /3rd/i,
      }),
    ).toHaveAttribute("href", "/leaderboard");
  });

  test("opens all badges", () => {
    const onOpenBadges = vi.fn();

    renderPage({ onOpenBadges });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Badge",
      }),
    );

    expect(onOpenBadges).toHaveBeenCalledTimes(1);
  });

  test("renders nothing without level", () => {
    const { container } = render(
      <MemoryRouter>
        <PointsAndBadges
          standing={{
            ...standing,
            level: null,
          }}
        />
      </MemoryRouter>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
