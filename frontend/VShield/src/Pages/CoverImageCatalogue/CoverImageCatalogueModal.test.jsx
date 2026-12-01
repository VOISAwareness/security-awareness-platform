import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import CoverImageCatalogueModal from "./CoverImageCatalogueModal";
import { coverSnapshot, loadCovers } from "../../services/coverCatalogue";

vi.mock("../../services/coverCatalogue", () => ({
  coverSnapshot: vi.fn(),
  loadCovers: vi.fn(),
}));

const covers = [
  {
    id: "COV-001",
    title: "Phishing Mobile",
    tags: ["phishing", "mobile"],
    image: "/cover1.png",
  },
  {
    id: "COV-002",
    title: "Security Training",
    tags: ["training", "security"],
    image: "/cover2.png",
  },
];

const renderModal = (props = {}) =>
  render(
    <CoverImageCatalogueModal
      isOpen
      onClose={vi.fn()}
      onSelect={vi.fn()}
      {...props}
    />,
  );

describe("CoverImageCatalogueModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    coverSnapshot.mockReturnValue(covers);
    loadCovers.mockResolvedValue(covers);
  });

  test("does not render when closed", () => {
    render(<CoverImageCatalogueModal isOpen={false} />);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("renders catalogue", () => {
    renderModal();

    expect(
      screen.getByRole("dialog", {
        name: /cover image catalogue/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Phishing Mobile")).toBeInTheDocument();

    expect(screen.getByText("2 covers")).toBeInTheDocument();
  });

  test("searches covers", () => {
    renderModal();

    fireEvent.change(
      screen.getByRole("textbox", {
        name: /search covers/i,
      }),
      {
        target: {
          value: "phishing",
        },
      },
    );

    expect(screen.getByText("Phishing Mobile")).toBeInTheDocument();

    expect(screen.queryByText("Security Training")).not.toBeInTheDocument();

    expect(screen.getByText("1 of 2 covers")).toBeInTheDocument();
  });

  test("selects a cover", () => {
    const onSelect = vi.fn();

    renderModal({
      onSelect,
    });

    fireEvent.click(
      screen.getAllByRole("button", {
        name: /^select$/i,
      })[0],
    );

    expect(onSelect).toHaveBeenCalledWith(covers[0]);
  });

  test("closes with Escape", () => {
    const onClose = vi.fn();

    renderModal({
      onClose,
    });

    fireEvent.keyDown(document, {
      key: "Escape",
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("shows load error", async () => {
    coverSnapshot.mockReturnValue([]);
    loadCovers.mockRejectedValue(new Error("Server unavailable"));

    renderModal();

    expect(await screen.findByText("Server unavailable")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /try again/i,
      }),
    ).toBeInTheDocument();
  });
});
