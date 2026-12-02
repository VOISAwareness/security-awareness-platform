import { describe, test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import DropdownSelect from "./DropdownSelect";

const OPTIONS = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Bravo" },
  { value: "c", label: "Charlie", disabled: true },
];

// A card like the wizards' own: it clips overflow and stacks its own layer.
const InClippingCard = (props) => (
  <div data-testid="card" style={{ overflow: "hidden", position: "relative", zIndex: 10 }}>
    <DropdownSelect ariaLabel="Things" options={OPTIONS} {...props} />
  </div>
);

describe("DropdownSelect", () => {
  test("its panel is drawn on <body>, outside a card that clips it", () => {
    render(<InClippingCard value="" onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Select" }));

    const panel = screen.getByRole("listbox", { name: "Things" });
    expect(screen.getByTestId("card")).not.toContainElement(panel);
    expect(panel.parentElement).toBe(document.body);
    expect(panel.style.position).toBe("fixed");
  });

  test("a click in the panel chooses; a disabled row can't be chosen", () => {
    const onChange = vi.fn();
    render(<InClippingCard value="a" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));

    const charlie = screen.getByRole("option", { name: "Charlie" });
    fireEvent.mouseDown(charlie);
    fireEvent.click(charlie);
    expect(onChange).not.toHaveBeenCalled();

    const bravo = screen.getByRole("option", { name: "Bravo" });
    fireEvent.mouseDown(bravo);
    fireEvent.click(bravo);
    expect(onChange).toHaveBeenCalledWith({ target: { value: "b" } });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  test("a click outside, or Escape, closes it", () => {
    render(<InClippingCard value="" onChange={() => {}} />);
    const field = screen.getByRole("button", { name: "Select" });

    fireEvent.click(field);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.click(field);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
