import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import IndividualPackagesGallery from "./IndividualPackagesGallery";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  retryPackageUnpack: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock("../../TrainingContext", () => ({
  useTraining: () => ({
    retryPackageUnpack: mocks.retryPackageUnpack,
    showToast: mocks.showToast,
  }),
}));

vi.mock("@/services/trainingPackages", () => ({
  packageState: (pkg) => ({
    label: pkg.status || "Ready",
    tone: pkg.status === "FAILED" ? "bad" : "good",
    busy: false,
    canRetry: pkg.status === "FAILED",
    detail: "",
  }),
}));

vi.mock("../../components/shared/TrainingGalleryPanel", () => ({
  default: ({
    title,
    count,
    search,
    setSearch,
    sortBy,
    setSortBy,
    actionButton,
    children,
  }) => (
    <div>
      <h2>{title}</h2>

      <span data-testid="package-count">{count}</span>

      <input
        aria-label="Search Packages"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <select
        aria-label="Sort Packages"
        value={sortBy}
        onChange={(e) => setSortBy(e.target.value)}
      >
        <option>Latest Created Date</option>
        <option>Oldest Created Date</option>
        <option>Latest Updated</option>
        <option>Shortest Expiring Date</option>
      </select>

      {actionButton}
      {children}
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const packages = [
  {
    PackageID: "PKG-001",
    PackageName: "Security Awareness",
    Description: "Security training package",
    CreatedOn: "2026-01-10",
    updatedAt: "2026-01-15",
    ExpiryDate: "2026-12-20",
    duration: 20,
    status: "READY",
    isSample: false,
  },
  {
    PackageID: "PKG-002",
    PackageName: "Phishing Simulation",
    Description: "Phishing training package",
    CreatedOn: "2026-02-10",
    updatedAt: "2026-02-15",
    ExpiryDate: "2026-11-20",
    duration: 15,
    status: "FAILED",
    isSample: false,
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  packages,
  search: "",
  setSearch: vi.fn(),
  isDark: false,
  handleLaunchStandalone: vi.fn(),
  onDeletePackage: vi.fn(),
  setCurrentView: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<IndividualPackagesGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("IndividualPackagesGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.retryPackageUnpack.mockResolvedValue();
  });

  it("renders training packages", () => {
    setup();

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(screen.getByText("Phishing Simulation")).toBeInTheDocument();

    expect(screen.getByTestId("package-count")).toHaveTextContent("2");
  });

  it("filters packages by name", () => {
    setup({
      search: "phishing",
    });

    expect(screen.getByText("Phishing Simulation")).toBeInTheDocument();

    expect(screen.queryByText("Security Awareness")).not.toBeInTheDocument();
  });

  it("filters packages by ID", () => {
    setup({
      search: "PKG-001",
    });

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(screen.queryByText("Phishing Simulation")).not.toBeInTheDocument();
  });

  it("sorts packages by oldest created date", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Packages"), {
      target: {
        value: "Oldest Created Date",
      },
    });

    const headings = screen.getAllByRole("heading", {
      level: 3,
    });

    expect(headings[0]).toHaveTextContent("Security Awareness");

    expect(headings[1]).toHaveTextContent("Phishing Simulation");
  });

  it("launches a package", () => {
    setup({
      search: "PKG-001",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /launch/i,
      }),
    );

    expect(defaultProps.handleLaunchStandalone).toHaveBeenCalledWith(
      packages[0],
    );
  });

  it("opens Add ZIP Package", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /add zip package/i,
      }),
    );

    expect(defaultProps.setCurrentView).toHaveBeenCalledWith("add-package");
  });

  it("deletes a package after confirmation", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    setup({
      search: "PKG-001",
    });

    fireEvent.click(screen.getByTitle("Delete Package"));

    expect(defaultProps.onDeletePackage).toHaveBeenCalledWith("PKG-001");

    confirmSpy.mockRestore();
  });

  it("retries a failed package", async () => {
    setup({
      search: "PKG-002",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /try again/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.retryPackageUnpack).toHaveBeenCalledWith("PKG-002");
    });

    expect(mocks.showToast).toHaveBeenCalled();
  });

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Training Packages",
      }),
    ).toBeInTheDocument();
  });
});
