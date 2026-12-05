import { render, screen } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import "@testing-library/jest-dom";

import FittedPageFrame from "./FittedPageFrame";
import { emptyPageHtml } from "../../../../services/canvasLayout";

// jsdom lays nothing out: the preview is 1000px wide here.
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 });
});
afterAll(() => {
  if (original) Object.defineProperty(HTMLElement.prototype, "clientWidth", original);
  else delete HTMLElement.prototype.clientWidth;
});

describe("FittedPageFrame", () => {
  test("a 1280px page in a 1000px preview is scaled to fit: no sideways scroll", () => {
    render(<FittedPageFrame html={emptyPageHtml(1280, 2000)} title="Page" />);
    const frame = screen.getByTitle("Page");
    expect(frame.style.width).toBe("1280px");
    expect(frame.style.height).toBe("2000px");
    expect(frame.style.transform).toBe(`scale(${1000 / 1280})`);
    expect(screen.getByTestId("fitted-page").style.width).toBe("1000px");
    expect(screen.getByTestId("fitted-page-scroller")).toHaveClass("overflow-x-hidden", "overflow-y-auto");
    expect(frame.getAttribute("srcdoc")).toContain("html,body{overflow:hidden;}");
    expect(frame).toHaveAttribute("sandbox", "");
  });

  test("a page narrower than the preview is never enlarged", () => {
    render(<FittedPageFrame html={emptyPageHtml(600, 360)} title="Page" />);
    expect(screen.getByTitle("Page").style.transform).toBe("scale(1)");
  });

  test("HTML that is not a canvas page fills the frame as it is", () => {
    render(<FittedPageFrame html="<p>Old page</p>" title="Page" />);
    expect(screen.getByTitle("Page")).toHaveClass("h-full", "w-full");
    expect(screen.queryByTestId("fitted-page")).not.toBeInTheDocument();
  });
});
