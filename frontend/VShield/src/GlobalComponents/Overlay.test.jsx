import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import Overlay from "./Overlay";

describe("Overlay", () => {
  test("renders on <body>, outside the page it is opened from, as a modal dialog", () => {
    const { container } = render(
      <main data-testid="page">
        <Overlay label="Details">
          <button type="button">Inside</button>
        </Overlay>
      </main>,
    );
    const dialog = screen.getByRole("dialog", { name: "Details" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.parentElement).toBe(document.body);
    expect(screen.getByRole("button", { name: "Inside" })).toHaveFocus();
  });

  test("Esc and a press on the backdrop close it; a press inside doesn't", () => {
    const onClose = vi.fn();
    render(
      <Overlay label="Details" onClose={onClose}>
        <div>Body</div>
      </Overlay>,
    );
    fireEvent.mouseDown(screen.getByText("Body"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole("dialog"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test("without onClose, only its own buttons close it", () => {
    render(<Overlay label="Form"><div>Form</div></Overlay>);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("stacked: Esc closes only the top one", () => {
    const closeDetails = vi.fn();
    const closePreview = vi.fn();
    render(
      <>
        <Overlay label="Details" onClose={closeDetails}><div /></Overlay>
        <Overlay label="Preview" onClose={closePreview}><div /></Overlay>
      </>,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(closePreview).toHaveBeenCalledTimes(1);
    expect(closeDetails).not.toHaveBeenCalled();
  });

  test("the page behind doesn't scroll while one is open", () => {
    const { unmount } = render(<Overlay label="Details"><div /></Overlay>);
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("");
  });
});
