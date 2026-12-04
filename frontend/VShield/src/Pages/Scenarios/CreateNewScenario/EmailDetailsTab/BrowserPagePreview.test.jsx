import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import BrowserPagePreview from "./BrowserPagePreview";

describe("BrowserPagePreview", () => {
  test("fills the screen with the page in a sandboxed frame, sample values filled in", () => {
    render(<BrowserPagePreview html="<h1>Hello @UserName</h1>" onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Browser page preview" })).toHaveClass("fixed", "inset-0");
    const frame = screen.getByTitle("Browser page preview");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("<h1>Hello ");
    expect(frame.getAttribute("srcdoc")).not.toContain("@UserName");
  });

  test("Close and Esc close it", () => {
    const onClose = vi.fn();
    render(<BrowserPagePreview html="<p>x</p>" onClose={onClose} />);
    fireEvent.click(screen.getByTitle("Close preview (Esc)"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
