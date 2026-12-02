import { describe, test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import DateTimeField from "./DateTimeField";

describe("DateTimeField, date only", () => {
  test("shows the day, picks a day as YYYY-MM-DD and has no time row", () => {
    const onChange = vi.fn();
    render(<DateTimeField dateOnly value="2026-12-31" onChange={onChange} ariaLabel="Expiry" />);

    const field = screen.getByRole("button", { name: /Expiry: Thu, 31 Dec 2026/ });
    fireEvent.click(field);

    expect(screen.getByRole("dialog", { name: "Expiry calendar" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Hour")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "24 December 2026" }));
    expect(onChange).toHaveBeenCalledWith("2026-12-24");
  });

  test("with a date and time it keeps its time row", () => {
    render(<DateTimeField value="2026-12-31T09:00" onChange={() => {}} ariaLabel="Start" />);
    fireEvent.click(screen.getByRole("button", { name: /^Start:/ }));
    expect(screen.getByLabelText("Hour")).toBeInTheDocument();
  });
});
