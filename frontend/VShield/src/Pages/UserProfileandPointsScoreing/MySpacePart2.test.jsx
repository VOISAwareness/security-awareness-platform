import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import MySpacePart2 from "./MySpacePart2";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../GlobalComponents/useIsWide", () => ({
  default: () => true,
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: ({ children, layout, layoutId, whileHover, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

describe("MySpacePart2", () => {
  beforeEach(() => {
    useUserType.mockReturnValue({
      isDark: false,
    });
  });

  test("renders modules", () => {
    render(<MySpacePart2 />);

    expect(screen.getByText("Clean Desk & Clear Screen")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /all \(10\)/i,
      }),
    ).toBeInTheDocument();
  });

  test("filters completed modules", () => {
    render(<MySpacePart2 />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /completed \(4\)/i,
      }),
    );

    expect(screen.getByText("Clean Desk & Clear Screen")).toBeInTheDocument();

    expect(
      screen.queryByText("Quishing (QR Code Phishing)"),
    ).not.toBeInTheDocument();
  });

  test("searches and shows empty state", () => {
    render(<MySpacePart2 />);

    const search = screen.getByPlaceholderText("Search video modules...");

    fireEvent.change(search, {
      target: {
        value: "Ransomware",
      },
    });

    expect(
      screen.getByText("Basics of Ransomware & Malware"),
    ).toBeInTheDocument();

    fireEvent.change(search, {
      target: {
        value: "xyz123",
      },
    });

    expect(screen.getByText("No Modules Found")).toBeInTheDocument();
  });
});
