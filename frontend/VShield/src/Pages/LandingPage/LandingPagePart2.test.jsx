import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LandingPagePart2 from "./LandingPagePart2";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../appConfig", () => ({
  SUPPORT_EMAIL: "support@vodafone.com",
}));

// Avoid testing DepthCarousel again
vi.mock("./DepthCarousel", () => ({
  default: ({ items }) => (
    <div data-testid="carousel">
      {items.map((item) => (
        <div key={item.id}>{item.content}</div>
      ))}
    </div>
  ),
}));

/* Canvas mock for globe */
beforeEach(() => {
  vi.clearAllMocks();

  useUserType.mockReturnValue({
    isDark: false,
  });

  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({
      data: new Uint8ClampedArray(360 * 180 * 4),
    })),
    createRadialGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
  }));

  vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
});

describe("LandingPagePart2", () => {
  test("renders main sections", () => {
    render(<LandingPagePart2 />);

    expect(
      screen.getByText(
        /Immersive Phishing Simulation & Campaign Management Tool/i,
      ),
    ).toBeInTheDocument();

    expect(screen.getByText(/ACROSS GLOBAL/i)).toBeInTheDocument();

    expect(screen.getByText(/LOCATIONS/i)).toBeInTheDocument();
  });

  test("renders capabilities", () => {
    render(<LandingPagePart2 />);

    expect(
      screen.getByText("Design Interactive Scenarios"),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Enterprise Single Sign-On Integration"),
    ).toBeInTheDocument();

    expect(screen.getByTestId("carousel")).toBeInTheDocument();
  });

  test("renders global locations", () => {
    render(<LandingPagePart2 />);

    [
      "India",
      "United Kingdom",
      "Egypt",
      "Spain",
      "Italy",
      "Albania",
      "South Africa",
    ].forEach((country) => {
      expect(screen.getAllByText(country).length).toBeGreaterThan(0);
    });
  });

  test("renders footer and support link", () => {
    render(<LandingPagePart2 />);

    expect(screen.getByText("Privacy policy")).toBeInTheDocument();

    expect(screen.getByText("All Rights Reserved")).toBeInTheDocument();

    expect(
      screen.getByRole("link", {
        name: "support@vodafone.com",
      }),
    ).toHaveAttribute("href", "mailto:support@vodafone.com");
  });
});
