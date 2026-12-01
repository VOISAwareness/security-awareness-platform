import { fireEvent, render, screen } from "@testing-library/react";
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

  test("handles keyboard action", () => {
    const onClick = vi.fn();
    render(<CoverImageDropzone onClick={onClick} isDark />);

    const button = screen.getByRole("button");

    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: " " });

    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
