import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import SortDropdown from "./SortDropdown";

// ============================================================
// TEST DATA
// ============================================================

const options = [
  "Latest Created Date",
  "Oldest Created Date",
  "Latest Updated",
  "Shortest Expiring Date",
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const createProps = () => ({
  value: "Latest Created Date",
  onChange: vi.fn(),
  options,
});

// ============================================================
// SETUP
// ============================================================

let props;

const setup = (overrides = {}) => {
  props = {
    ...createProps(),
    ...overrides,
  };

  return render(<SortDropdown {...props} />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("SortDropdown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================
  // INITIAL RENDERING
  // ==========================================================

  it("renders selected sort value", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: "Sort By: Latest Created",
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // SHORT LABEL
  // ==========================================================

  it("displays only first two words of selected value", () => {
    setup({
      value: "Shortest Expiring Date",
    });

    expect(
      screen.getByRole("button", {
        name: "Sort By: Shortest Expiring",
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // OPEN DROPDOWN
  // ==========================================================

  it("opens dropdown when clicked", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Latest Created Date",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Oldest Created Date",
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // DISPLAY OPTIONS
  // ==========================================================

  it("displays all sorting options", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    options.forEach((option) => {
      expect(
        screen.getByRole("button", {
          name: option,
        }),
      ).toBeInTheDocument();
    });
  });

  // ==========================================================
  // SELECT OPTION
  // ==========================================================

  it("calls onChange when an option is selected", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Oldest Created Date",
      }),
    );

    expect(props.onChange).toHaveBeenCalledWith("Oldest Created Date");
  });

  // ==========================================================
  // CLOSE AFTER SELECTION
  // ==========================================================

  it("closes dropdown after selecting an option", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Latest Updated",
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: "Latest Updated",
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // CLICK OUTSIDE
  // ==========================================================

  it("closes dropdown when clicking outside", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Oldest Created Date",
      }),
    ).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(
      screen.queryByRole("button", {
        name: "Oldest Created Date",
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // CUSTOM STYLES
  // ==========================================================

  it("applies custom width and panel width", () => {
    const { container } = setup({
      width: "w-52",
      panelWidth: "w-60",
    });

    expect(container.firstChild).toHaveClass("w-52");

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Latest Created Date",
      }).parentElement,
    ).toHaveClass("w-60");
  });

  // ==========================================================
  // CUSTOM ACCENT
  // ==========================================================

  it("applies custom accent to selected option", () => {
    setup({
      accentClass: "bg-red-100 text-red-900",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Latest Created Date",
      }),
    ).toHaveClass("bg-red-100", "text-red-900");
  });

  // ==========================================================
  // EMPTY OPTIONS
  // ==========================================================

  it("handles empty options", () => {
    setup({
      options: [],
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by/i,
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: "Latest Created Date",
      }),
    ).not.toBeInTheDocument();
  });
});
