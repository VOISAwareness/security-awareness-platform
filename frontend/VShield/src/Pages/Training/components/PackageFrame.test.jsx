import { act, render, screen, waitFor } from "@testing-library/react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PackageFrame from "./PackageFrame";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  choosePackageSource: vi.fn(),
  createScormRuntime: vi.fn(),
  installScormApi: vi.fn(),
  extractZipHtml: vi.fn(),
  currentActor: vi.fn(),
  closeRuntime: vi.fn(),
  uninstallApi: vi.fn(),
}));

vi.mock("@/services/packageLaunch", () => ({
  choosePackageSource: mocks.choosePackageSource,
}));

vi.mock("@/services/scormRuntime", () => ({
  createScormRuntime: mocks.createScormRuntime,
  installScormApi: mocks.installScormApi,
}));

vi.mock("@/services/identity", () => ({
  currentActor: mocks.currentActor,
}));

vi.mock("./utility/zipHelpers", () => ({
  extractZipHtml: mocks.extractZipHtml,
}));

// ============================================================
// TEST DATA
// ============================================================

const pkg = {
  PackageID: "PKG-001",
  PackageName: "Security Awareness Package",
  LaunchURL: "/scorm/PKG-001/index.html",
};

const setup = (props = {}) => render(<PackageFrame pkg={pkg} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("PackageFrame", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Mock localStorage
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
    });

    mocks.currentActor.mockReturnValue("learner-001");

    mocks.choosePackageSource.mockResolvedValue({
      kind: "served",
      url: "/scorm/PKG-001/index.html",
    });

    mocks.extractZipHtml.mockResolvedValue("blob:package-preview");

    mocks.createScormRuntime.mockImplementation(() => ({
      close: mocks.closeRuntime,
    }));

    mocks.installScormApi.mockReturnValue(mocks.uninstallApi);

    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        revokeObjectURL: vi.fn(),
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // ==========================================================
  // LOADING
  // ==========================================================

  it("shows loading state initially", () => {
    setup();

    expect(screen.getByText(/opening the package/i)).toBeInTheDocument();
  });

  // ==========================================================
  // SERVER PACKAGE
  // ==========================================================

  it("loads a server-hosted package", async () => {
    setup();

    const iframe = await screen.findByTitle("Security Awareness Package");

    expect(iframe).toHaveAttribute("src", "/scorm/PKG-001/index.html");

    expect(screen.getByText("Streaming")).toBeInTheDocument();
  });

  // ==========================================================
  // ZIP PACKAGE
  // ==========================================================

  it("extracts and loads a ZIP package", async () => {
    mocks.choosePackageSource.mockResolvedValue({
      kind: "zip",
      source: new Blob(["zip"]),
    });

    setup();

    const iframe = await screen.findByTitle("Security Awareness Package");

    expect(mocks.extractZipHtml).toHaveBeenCalled();

    expect(iframe).toHaveAttribute("src", "blob:package-preview");

    expect(screen.getByText("Unpacked in browser")).toBeInTheDocument();
  });

  // ==========================================================
  // ERROR
  // ==========================================================

  it("shows an error when package loading fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.choosePackageSource.mockRejectedValue(
      new Error("Package unavailable"),
    );

    setup();

    expect(
      await screen.findByText(/couldn't open the package/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Package unavailable")).toBeInTheDocument();
  });

  // ==========================================================
  // SCORM RUNTIME
  // ==========================================================

  it("initializes SCORM runtime", async () => {
    setup();

    await screen.findByTitle("Security Awareness Package");

    await waitFor(() => {
      expect(mocks.createScormRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          learner: {
            id: "learner-001",
            name: "",
          },
          saved: {},
          onChange: expect.any(Function),
          onCommit: expect.any(Function),
        }),
      );
    });

    expect(mocks.installScormApi).toHaveBeenCalled();
  });

  // ==========================================================
  // PROGRESS
  // ==========================================================

  it("reports SCORM progress", async () => {
    const onProgress = vi.fn();

    setup({
      onProgress,
    });

    await screen.findByTitle("Security Awareness Package");

    // The runtime is made in an effect after the iframe renders; on a slow
    // runner that can land after findByTitle resolves.
    await waitFor(() => expect(mocks.createScormRuntime).toHaveBeenCalled());
    const runtimeOptions = mocks.createScormRuntime.mock.calls[0][0];

    const progress = {
      version: "1.2",
      status: "completed",
      completed: true,
      passed: true,
      score: 90,
    };

    act(() => {
      runtimeOptions.onCommit(progress);
    });

    expect(onProgress).toHaveBeenCalledWith(progress);

    expect(screen.getByText("Passed")).toBeInTheDocument();

    expect(screen.getByText("Score 90%")).toBeInTheDocument();
  });

  // ==========================================================
  // CLEANUP
  // ==========================================================

  it("cleans up SCORM runtime on unmount", async () => {
    const { unmount } = setup();

    await screen.findByTitle("Security Awareness Package");

    unmount();

    expect(mocks.closeRuntime).toHaveBeenCalled();

    expect(mocks.uninstallApi).toHaveBeenCalled();
  });

  // ==========================================================
  // HIDE STATUS
  // ==========================================================

  it("hides status bar when showStatus is false", async () => {
    setup({
      showStatus: false,
    });

    await screen.findByTitle("Security Awareness Package");

    expect(screen.queryByTestId("package-status")).not.toBeInTheDocument();
  });
});
