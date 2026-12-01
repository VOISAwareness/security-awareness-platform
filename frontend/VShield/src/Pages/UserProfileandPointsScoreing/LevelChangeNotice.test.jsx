import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LevelChangeNotice from "./LevelChangeNotice";
import {
  levelNotice,
  readLastLevel,
  rememberLevel,
} from "../../services/levelMemory";

vi.mock("../../services/levelMemory", () => ({
  levelNotice: vi.fn(),
  readLastLevel: vi.fn(),
  rememberLevel: vi.fn(),
}));

vi.mock("../../services/levels", () => ({
  levelTitle: (level) => `Level ${level.level}`,
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
}));

vi.mock("../../GlobalComponents/LevelBadge", () => ({
  default: () => <span>Badge</span>,
}));

vi.mock("./LevelUpDialog", () => ({
  default: ({ onClose }) => (
    <div>
      Level Up
      <button onClick={onClose}>Close</button>
    </div>
  ),
}));

const level = {
  id: "L2",
  level: 2,
  name: "Guardian",
};

describe("LevelChangeNotice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readLastLevel.mockReturnValue("L1");
  });

  test("shows level up", () => {
    levelNotice.mockReturnValue({
      kind: "up",
      to: level,
    });

    render(<LevelChangeNotice email="user@vodafone.com" level={level} />);

    expect(screen.getByText("Level Up")).toBeInTheDocument();
  });

  test("shows and closes level down", () => {
    levelNotice.mockReturnValue({
      kind: "down",
      from: {
        level: 3,
        name: "Expert",
      },
      to: level,
    });

    render(<LevelChangeNotice email="user@vodafone.com" level={level} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      /gone down to Level 2.*Guardian/i,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /got it/i,
      }),
    );

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  test("remembers current level", () => {
    levelNotice.mockReturnValue(null);

    render(<LevelChangeNotice email="user@vodafone.com" level={level} />);

    expect(rememberLevel).toHaveBeenCalledWith(
      window.localStorage,
      "user@vodafone.com",
      "L2",
    );
  });
});
