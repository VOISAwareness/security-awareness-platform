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

describe("DropdownSelect, searchable and sortable (Email IDs)", () => {
  const EMAILS = [
    { value: "__none", label: "No verified Email IDs yet", disabled: true },
    { value: "zed@corp.com", label: "zed@corp.com" },
    { value: "amy@corp.com", label: "amy@corp.com" },
    { value: "old@corp.com", label: "old@corp.com (not verified)", disabled: true },
    { value: "mia@corp.com", label: "mia@corp.com" },
  ];
  const rows = () => screen.getAllByRole("option").map((o) => o.textContent);
  const open = () => {
    render(<DropdownSelect ariaLabel="Email ID" options={EMAILS} value="" onChange={() => {}} searchable sortable />);
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
  };

  test("A to Z by default, Z to A on a click; the notice stays first, unverified last", () => {
    open();
    expect(rows()).toEqual([
      "No verified Email IDs yet",
      "amy@corp.com",
      "mia@corp.com",
      "zed@corp.com",
      "old@corp.com (not verified)",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Sort Z to A" }));
    expect(rows()).toEqual([
      "No verified Email IDs yet",
      "zed@corp.com",
      "mia@corp.com",
      "amy@corp.com",
      "old@corp.com (not verified)",
    ]);
  });

  test("the search narrows the rows, and says when nothing matches", () => {
    open();
    const search = screen.getByRole("textbox", { name: "Search Email ID" });
    fireEvent.change(search, { target: { value: "MI" } });
    expect(rows()).toEqual(["No verified Email IDs yet", "mia@corp.com"]);
    fireEvent.change(search, { target: { value: "nobody" } });
    expect(rows()).toEqual(["No verified Email IDs yet"]);
  });
});

describe('DropdownSelect, sortable="date" (Email IDs by when they were added)', () => {
  const day = (d) => Date.UTC(2026, 10, d);
  const EMAILS = [
    { value: "old@corp.com", label: "old@corp.com", addedAt: day(1) },
    { value: "nodate@corp.com", label: "nodate@corp.com", addedAt: NaN },
    { value: "new@corp.com", label: "new@corp.com", addedAt: day(20) },
    { value: "off@corp.com", label: "off@corp.com (not verified)", addedAt: day(25), disabled: true },
    { value: "mid@corp.com", label: "mid@corp.com", addedAt: day(10) },
  ];
  const rows = () => screen.getAllByRole("option").map((o) => o.textContent);

  test("latest to oldest by default, oldest to latest on a click; undated and unverified last", () => {
    render(<DropdownSelect ariaLabel="Email ID" options={EMAILS} value="" onChange={() => {}} sortable="date" />);
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByText("Sort By: Latest to Oldest")).toBeInTheDocument();
    expect(rows()).toEqual([
      "new@corp.com",
      "mid@corp.com",
      "old@corp.com",
      "nodate@corp.com",
      "off@corp.com (not verified)",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Sort oldest first" }));
    expect(rows()).toEqual([
      "old@corp.com",
      "mid@corp.com",
      "new@corp.com",
      "nodate@corp.com",
      "off@corp.com (not verified)",
    ]);
  });
});
