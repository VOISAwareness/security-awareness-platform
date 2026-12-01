import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LevelUpDialog from "./LevelUpDialog";

vi.mock("framer-motion", () => ({
  useReducedMotion: () => true,
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
}));

vi.mock("../../GlobalComponents/useLayoutScale", () => ({
  default: () => 1,
}));

vi.mock("../../GlobalComponents/BadgeMedal", () => ({
  default: () => <div>Badge Medal</div>,
}));

vi.mock("../../services/levels", () => ({
  levelTitle: (level) => `Level ${level.level}`,

  rangeText: () => "100–200 points",
}));

const notice = {
  from: {
    level: 1,
    name: "Starter",
  },
  to: {
    level: 2,
    name: "Guardian",
    color: "#22c55e",
    light: "#86efac",
  },
};

describe("LevelUpDialog", () => {
  test("renders level up details", () => {
    render(<LevelUpDialog notice={notice} isDark={false} onClose={vi.fn()} />);

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    expect(screen.getByText("Level up!")).toBeInTheDocument();

    expect(screen.getByText("Guardian")).toBeInTheDocument();

    expect(screen.getByText(/Level 1.*Starter/i)).toBeInTheDocument();
  });

  test("closes with Continue", () => {
    const onClose = vi.fn();

    render(<LevelUpDialog notice={notice} onClose={onClose} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /continue/i,
      }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("closes with Escape", () => {
    const onClose = vi.fn();

    render(<LevelUpDialog notice={notice} onClose={onClose} />);

    fireEvent.keyDown(window, {
      key: "Escape",
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
