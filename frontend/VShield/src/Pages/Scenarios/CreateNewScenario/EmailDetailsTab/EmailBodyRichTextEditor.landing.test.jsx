import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import EmailBodyRichTextEditor from "./EmailBodyRichTextEditor";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const PAGE = "<h1>You clicked a simulated phishing link</h1><p>Here is what to look for.</p>";

describe("EmailBodyRichTextEditor in its landing page mode", () => {
  test("lays the page out 1280px wide, as a browser page", async () => {
    const onChange = vi.fn();
    render(<EmailBodyRichTextEditor value={PAGE} onChange={onChange} mode="landing" fillHeight />);
    await act(async () => {});
    const laidOut = onChange.mock.calls.at(-1)?.[0] || "";
    expect(laidOut).toContain("vshield-page");
    expect(laidOut).toContain('data-page-width="1280"');
  });

  test("offers landing templates and components, and previews full screen", async () => {
    render(<EmailBodyRichTextEditor value={PAGE} onChange={() => {}} mode="landing" fillHeight />);
    await act(async () => {});
    fireEvent.click(screen.getByTitle("Use an email body from the template library"));
    expect(screen.getByText("Landing Page Templates")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Insert ready-made landing page blocks"));
    expect(screen.getByText("Landing Page Components")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Preview the landing page full screen"));
    expect(screen.getByRole("dialog", { name: "Browser page preview" })).toBeInTheDocument();
  });

  test("a full-width editor that fills its slot is not held at 220px", async () => {
    const { container } = render(<EmailBodyRichTextEditor value={PAGE} onChange={() => {}} mode="landing" fillHeight />);
    await act(async () => {});
    expect(container.querySelector(".min-h-\\[140px\\]")).toHaveClass("flex-1");
    expect(container.innerHTML).not.toMatch(/h-\[220px\]/);
  });
});
