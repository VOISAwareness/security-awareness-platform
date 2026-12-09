import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import TrainingGalleryHeader from "./TrainingGalleryHeader";

// ============================================================
// MOCK SORT DROPDOWN
// ============================================================

vi.mock("./SortDropdown", () => ({
  default: ({ value, onChange, options }) => (
    <select
      aria-label="Sort Training"
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
    >
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  ),
}));

// ============================================================
// DEFAULT PROPS
// ============================================================

const createProps = () => ({
  count: 5,
  title: "Training Paths",

  counterColor: "#818CF8",

  search: "",
  setSearch: vi.fn(),

  searchPlaceholder: "Search by ID or Name",

  sortBy: "Latest Created Date",
  setSortBy: vi.fn(),

  actionButton: null,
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

  return render(<TrainingGalleryHeader {...props} />);
};

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingGalleryHeader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders gallery title", () => {
  setup();

  expect(
    screen.getByText((content, element) => {
      return (
        element?.tagName.toLowerCase() === "span" &&
        element.textContent.replace(/\s+/g, " ").trim() ===
          "Total Training Paths"
      );
    })
  ).toBeInTheDocument();
});

  // ==========================================================
  // COUNT
  // ==========================================================

  it("displays total count with leading zero", () => {
    setup({
      count: 5,
    });

    expect(screen.getByText("05")).toBeInTheDocument();
  });

  it("displays count without leading zero for two digits", () => {
    setup({
      count: 25,
    });

    expect(screen.getByText("25")).toBeInTheDocument();
  });

  // ==========================================================
  // SEARCH INPUT
  // ==========================================================

  it("renders search input", () => {
    setup();

    expect(
      screen.getByPlaceholderText("Search by ID or Name"),
    ).toBeInTheDocument();
  });

  it("calls setSearch when typing", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText("Search by ID or Name"), {
      target: {
        value: "security",
      },
    });

    expect(props.setSearch).toHaveBeenCalledWith("security");
  });

  // ==========================================================
  // CUSTOM SEARCH PLACEHOLDER
  // ==========================================================

  it("renders custom search placeholder", () => {
    setup({
      searchPlaceholder: "Search by Video ID or Video Name",
    });

    expect(
      screen.getByPlaceholderText("Search by Video ID or Video Name"),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // SORTING
  // ==========================================================

  it("renders selected sorting option", () => {
    setup();

    expect(
      screen.getByRole("combobox", {
        name: "Sort Training",
      }),
    ).toHaveValue("Latest Created Date");
  });

  it("calls setSortBy when sorting changes", () => {
    setup();

    fireEvent.change(
      screen.getByRole("combobox", {
        name: "Sort Training",
      }),
      {
        target: {
          value: "Oldest Created Date",
        },
      },
    );

    expect(props.setSortBy).toHaveBeenCalledWith("Oldest Created Date");
  });

  // ==========================================================
  // ACTION BUTTON
  // ==========================================================

  it("renders action button", () => {
    const onAdd = vi.fn();

    setup({
      actionButton: (
        <button type="button" onClick={onAdd}>
          Add Training Path
        </button>
      ),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Add Training Path",
      }),
    );

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // COUNTER COLOR
  // ==========================================================

  it("applies custom counter color", () => {
    setup({
      counterColor: "#E60000",
    });

    expect(screen.getByText("05")).toHaveStyle({
      color: "#E60000",
    });
  });
});
