import { render, screen } from "@testing-library/react";

import { describe, expect, it, vi } from "vitest";

import TrainingGalleryPanel from "./TrainingGalleryPanel";

// ============================================================
// MOCK TRAINING GALLERY HEADER
// ============================================================

vi.mock("./TrainingGalleryHeader", () => ({
  default: ({
    title,
    count,
    search,
    searchPlaceholder,
    sortBy,
    actionButton,
  }) => (
    <div data-testid="training-gallery-header">
      <span data-testid="header-title">{title}</span>

      <span data-testid="header-count">{count}</span>

      <span data-testid="header-search">{search}</span>

      <span data-testid="header-placeholder">{searchPlaceholder}</span>

      <span data-testid="header-sort">{sortBy}</span>

      {actionButton}
    </div>
  ),
}));

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  title: "Training Paths",
  count: 5,
  search: "",
  searchPlaceholder: "Search by Path ID or Name",
  sortBy: "Latest Created Date",
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}, children = null) =>
  render(
    <TrainingGalleryPanel {...defaultProps} {...props}>
      {children}
    </TrainingGalleryPanel>,
  );

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingGalleryPanel", () => {
  // ==========================================================
  // HEADER RENDERING
  // ==========================================================

  it("renders TrainingGalleryHeader", () => {
    setup();

    expect(screen.getByTestId("training-gallery-header")).toBeInTheDocument();
  });

  // ==========================================================
  // HEADER PROPS
  // ==========================================================

  it("passes gallery props to header", () => {
    setup({
      title: "Video Modules",
      count: 10,
      search: "security",
      searchPlaceholder: "Search Videos",
      sortBy: "Oldest Created Date",
    });

    expect(screen.getByTestId("header-title")).toHaveTextContent(
      "Video Modules",
    );

    expect(screen.getByTestId("header-count")).toHaveTextContent("10");

    expect(screen.getByTestId("header-search")).toHaveTextContent("security");

    expect(screen.getByTestId("header-placeholder")).toHaveTextContent(
      "Search Videos",
    );

    expect(screen.getByTestId("header-sort")).toHaveTextContent(
      "Oldest Created Date",
    );
  });

  // ==========================================================
  // CHILDREN
  // ==========================================================

  it("renders gallery children", () => {
    setup({}, <div data-testid="gallery-card">Training Path Card</div>);

    expect(screen.getByTestId("gallery-card")).toBeInTheDocument();
  });

  // ==========================================================
  // MULTIPLE CARDS
  // ==========================================================

  it("renders multiple gallery cards", () => {
    setup(
      {},
      <>
        <div>Training Card 1</div>
        <div>Training Card 2</div>
        <div>Training Card 3</div>
      </>,
    );

    expect(screen.getByText("Training Card 1")).toBeInTheDocument();

    expect(screen.getByText("Training Card 2")).toBeInTheDocument();

    expect(screen.getByText("Training Card 3")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY CHILDREN
  // ==========================================================

  it("renders without children", () => {
    setup();

    expect(screen.getByTestId("training-gallery-header")).toBeInTheDocument();
  });

  // ==========================================================
  // SCROLL CONTAINER
  // ==========================================================

  it("applies scrolling styles to gallery content", () => {
    const { container } = setup(
      {},
      <div data-testid="gallery-card">Training Card</div>,
    );

    const scrollContainer = screen.getByTestId("gallery-card").parentElement;

    expect(scrollContainer).toHaveClass("overflow-y-auto");

    expect(scrollContainer).toHaveClass("custom-light-scrollbar");

    expect(scrollContainer).toHaveClass("pb-12");
  });
});
