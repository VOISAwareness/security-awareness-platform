import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, test } from "vitest";
import "@testing-library/jest-dom";

import EmailBodyRichTextEditor from "./EmailBodyRichTextEditor";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const BODY = '<p>Hello <a href="{{phishLink}}">Verify</a></p>';
const templatesButton = () => screen.queryByTitle("Use an email body from the template library");

describe("EmailBodyRichTextEditor in half of the page (halfWidth)", () => {
  test("a full-width editor always has Templates on its ribbon", async () => {
    render(<EmailBodyRichTextEditor value={BODY} onChange={() => {}} />);
    await act(async () => {});
    expect(templatesButton()).toBeInTheDocument();
  });

  test("collapsed, Templates is left off the ribbon; expanded, it is there", async () => {
    render(<EmailBodyRichTextEditor value={BODY} onChange={() => {}} halfWidth />);
    await act(async () => {});
    expect(templatesButton()).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Expand editor"));
    expect(templatesButton()).toBeInTheDocument();
  });

  test("collapsed, the frame takes the height its column leaves it, not the design's", async () => {
    const tall = `<div style="height:3000px">${BODY}</div>`;
    const { container } = render(<EmailBodyRichTextEditor value={tall} onChange={() => {}} halfWidth />);
    await act(async () => {});
    const frame = container.querySelector(".min-h-\\[140px\\]");
    expect(frame).toHaveClass("flex-1");
    expect(frame.className).not.toMatch(/h-\[220px\]/);
    expect(frame.parentElement).toHaveClass("flex", "flex-1", "min-h-0", "flex-col");
  });

  test("a full-width editor keeps its fixed 220px frame", async () => {
    const { container } = render(<EmailBodyRichTextEditor value={BODY} onChange={() => {}} />);
    await act(async () => {});
    expect(container.querySelector(".h-\\[220px\\]")).toBeInTheDocument();
    expect(container.querySelector(".min-h-\\[140px\\]")).not.toBeInTheDocument();
  });
});
