import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";
import CoverImageDropzone from "./CoverImageDropzone";

describe("CoverImageDropzone", () => {
  test("renders and handles click", () => {
    const onClick = vi.fn();
    render(<CoverImageDropzone onClick={onClick} isDark={false} />);

    const button = screen.getByRole("button");

    expect(screen.getByText(/choose from catalogue/i)).toBeInTheDocument();

    fireEvent.click(button);

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test("handles keyboard action", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<CoverImageDropzone onClick={onClick} isDark />);

    const button = screen.getByRole("button");

    // A real <button>, so Enter and Space are the browser's to turn into a
    // click -- which is why this presses the keys through user-event rather
    // than dispatching keydown on its own.
    await user.tab();
    expect(button).toHaveFocus();

    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onClick).toHaveBeenCalledTimes(2);
  });

  test("is a real button, so the browser gives it keyboard and focus", () => {
    render(<CoverImageDropzone onClick={() => {}} isDark={false} />);

    const button = screen.getByRole("button");

    expect(button.tagName).toBe("BUTTON");
    // Inside the scenario editor's form, where a bare button would submit.
    expect(button).toHaveAttribute("type", "button");
  });
});
