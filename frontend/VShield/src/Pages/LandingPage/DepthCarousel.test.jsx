import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import DepthCarousel from "./DepthCarousel";

/* ================= MOCKS ================= */

vi.mock("gsap", () => ({
  default: {
    to: (obj, config) => {
      obj.p = config.p;

      config.onUpdate?.();
      config.onComplete?.();

      return {
        kill: vi.fn(),
      };
    },
  },
}));

beforeEach(() => {
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };

  window.matchMedia = vi.fn(() => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
});

/* ================= DATA ================= */

const items = [
  {
    image: "/one.png",
    alt: "Image One",
  },
  {
    image: "/two.png",
    alt: "Image Two",
  },
  {
    image: "/three.png",
    alt: "Image Three",
  },
];

const renderCarousel = (props = {}) =>
  render(<DepthCarousel items={items} autoplay={false} {...props} />);

/* ================= TESTS ================= */

describe("DepthCarousel", () => {
  test("renders carousel items", () => {
    renderCarousel();

    expect(
      screen.getByRole("group", {
        name: /depth carousel/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByAltText("Image One")).toBeInTheDocument();

    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });

  test("moves with next and previous buttons", () => {
    const onChange = vi.fn();

    renderCarousel({ onChange });

    fireEvent.click(
      screen.getByRole("button", {
        name: /next slide/i,
      }),
    );

    expect(onChange).toHaveBeenCalledWith(1, items[1]);

    fireEvent.click(
      screen.getByRole("button", {
        name: /previous slide/i,
      }),
    );

    expect(onChange).toHaveBeenLastCalledWith(0, items[0]);
  });

  test("moves using indicator", () => {
    const onChange = vi.fn();

    renderCarousel({ onChange });

    fireEvent.click(
      screen.getByRole("tab", {
        name: /go to slide 3/i,
      }),
    );

    expect(onChange).toHaveBeenCalledWith(2, items[2]);

    expect(
      screen.getByRole("tab", {
        name: /go to slide 3/i,
      }),
    ).toHaveAttribute("aria-selected", "true");
  });

  test("supports keyboard navigation", () => {
    const onChange = vi.fn();

    renderCarousel({ onChange });

    const carousel = screen.getByRole("group", {
      name: /depth carousel/i,
    });

    fireEvent.keyDown(carousel, {
      key: "ArrowRight",
    });

    expect(onChange).toHaveBeenCalledWith(1, items[1]);
  });
});
