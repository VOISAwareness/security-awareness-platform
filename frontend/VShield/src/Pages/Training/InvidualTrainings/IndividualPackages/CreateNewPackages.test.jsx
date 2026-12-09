import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CreateNewPackages, { ZipUploader } from "./CreateNewPackages";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  checkPackageZip: vi.fn(),
}));

vi.mock("../../components/modals/helpers", () => ({
  useIsDarkMode: () => false,
}));

vi.mock("../../../../services/zipEntries", () => ({
  checkPackageZip: mocks.checkPackageZip,
}));

vi.mock("../../../../shared/dateTime", () => ({
  nowInAppZone: () => new Date("2026-12-08T10:00:00Z"),
}));

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message, title, onClose }) => (
    <div role="alert">
      <strong>{title}</strong>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const createZipFile = (filename = "security_training_2026.zip") =>
  new File(["sample zip content"], filename, {
    type: "application/zip",
  });

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) => {
  const onSave = vi.fn();
  const onCancel = vi.fn();

  const result = render(
    <CreateNewPackages
      isDark={false}
      onSave={onSave}
      onCancel={onCancel}
      {...props}
    />,
  );

  return {
    ...result,
    onSave,
    onCancel,
  };
};

const setupZipUploader = (props = {}) => {
  const onSave = vi.fn();
  const onClose = vi.fn();

  const result = render(
    <ZipUploader
      isInline={true}
      onSave={onSave}
      onClose={onClose}
      {...props}
    />,
  );

  return {
    ...result,
    onSave,
    onClose,
  };
};

// ============================================================
// HELPERS
// ============================================================

const uploadZip = (container, filename = "security_training_2026.zip") => {
  const file = createZipFile(filename);

  const input = container.querySelector('input[type="file"]');

  expect(input).toBeInTheDocument();

  fireEvent.change(input, {
    target: {
      files: [file],
    },
  });

  return file;
};

// ============================================================
// CREATE NEW PACKAGES TESTS
// ============================================================

describe("CreateNewPackages", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.checkPackageZip.mockResolvedValue({
      ok: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ----------------------------------------------------------
  // INITIAL RENDERING
  // ----------------------------------------------------------

  it("renders the package creation form", () => {
    setup();

    expect(screen.getByText("Upload Package (.Zip)")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/simulated electric vehicle compliance/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    ).toBeDisabled();
  });

  // ----------------------------------------------------------
  // FILE SELECTION
  // ----------------------------------------------------------

  it("selects a ZIP file and generates the package name", () => {
    const { container } = setup();

    uploadZip(container);

    expect(screen.getByDisplayValue("Security Training")).toBeInTheDocument();

    expect(
      screen.getByText(/package: security_training_2026.zip/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    ).toBeEnabled();
  });

  // ----------------------------------------------------------
  // VALIDATION
  // ----------------------------------------------------------

  it("does not allow saving without a ZIP file", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/simulated electric vehicle compliance/i),
      {
        target: {
          value: "Security Training",
        },
      },
    );

    expect(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    ).toBeDisabled();
  });

  it("rejects a file that is not a ZIP", () => {
    const { container } = setup();

    uploadZip(container, "training.txt");

    expect(screen.getByRole("alert")).toHaveTextContent(
      /please select a valid zip archive/i,
    );

    expect(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    ).toBeDisabled();
  });

  // ----------------------------------------------------------
  // PACKAGE SETTINGS
  // ----------------------------------------------------------

  it("updates package settings", () => {
    setup();

    const selects = screen.getAllByRole("combobox");

    fireEvent.change(selects[0], {
      target: {
        value: "SOC Team",
      },
    });

    fireEvent.change(selects[1], {
      target: {
        value: "Advanced",
      },
    });

    fireEvent.change(screen.getByRole("slider"), {
      target: {
        value: "40",
      },
    });

    expect(selects[0]).toHaveValue("SOC Team");

    expect(selects[1]).toHaveValue("Advanced");

    expect(screen.getByRole("slider")).toHaveValue("40");
  });

  // ----------------------------------------------------------
  // SUCCESSFUL SAVE
  // ----------------------------------------------------------

  it("saves a valid training package", async () => {
    const { container, onSave } = setup();

    const file = uploadZip(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.checkPackageZip).toHaveBeenCalledWith(file);
    });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          PackageID: expect.stringMatching(/^SP-\d{5}$/),
          PackageName: "Security Training",
          FileName: "security_training_2026.zip",
          Description: "SCORM learning module.",
          TargetAudience: "All Employees",
          Difficulty: "Intermediate",
          duration: 20,
          fileBlob: file,
        }),
      );
    });
  });

  // ----------------------------------------------------------
  // ZIP VALIDATION FAILURE
  // ----------------------------------------------------------

  it("shows an error when ZIP validation fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.checkPackageZip.mockResolvedValue({
      ok: false,
      why: "index.html is missing",
    });

    const { container, onSave } = setup();

    uploadZip(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "index.html is missing",
    );

    expect(onSave).not.toHaveBeenCalled();

    expect(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    ).toBeEnabled();

    consoleSpy.mockRestore();
  });

  // ----------------------------------------------------------
  // CLOSE
  // ----------------------------------------------------------

  it("closes the package creation form", () => {
    const { onCancel } = setup();

    fireEvent.click(screen.getByText("CLOSE"));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  // ----------------------------------------------------------
  // DARK MODE
  // ----------------------------------------------------------

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Upload Package (.Zip)")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /save package/i,
      }),
    ).toBeInTheDocument();
  });
});

// ============================================================
// ZIP UPLOADER TESTS
// ============================================================

describe("ZipUploader", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.checkPackageZip.mockResolvedValue({
      ok: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ----------------------------------------------------------
  // INITIAL RENDERING
  // ----------------------------------------------------------

  it("renders the ZIP uploader", () => {
    setupZipUploader();

    expect(screen.getByText("Upload Package (.Zip)")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /upload package/i,
      }),
    ).toBeDisabled();
  });

  // ----------------------------------------------------------
  // FILE SELECTION
  // ----------------------------------------------------------

  it("selects a ZIP file and generates its name", () => {
    const { container } = setupZipUploader();

    uploadZip(container);

    expect(screen.getByDisplayValue("Security Training")).toBeInTheDocument();

    expect(
      screen.getByText(/selected: security_training_2026.zip/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /upload package/i,
      }),
    ).toBeEnabled();
  });

  // ----------------------------------------------------------
  // SAVE
  // ----------------------------------------------------------

  it("uploads a valid ZIP package", async () => {
    const { container, onSave, onClose } = setupZipUploader();

    const file = uploadZip(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /upload package/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.checkPackageZip).toHaveBeenCalledWith(file);
    });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          PackageID: expect.stringMatching(/^SP-\d{5}$/),
          PackageName: "Security Training",
          FileName: "security_training_2026.zip",
          Description:
            "SCORM compliant standalone interactive threat simulation.",
          fileBlob: file,
        }),
      );
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // ----------------------------------------------------------
  // ERROR HANDLING
  // ----------------------------------------------------------

  it("shows an error when ZIP validation fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.checkPackageZip.mockResolvedValue({
      ok: false,
      why: "Invalid SCORM package",
    });

    const { container, onSave } = setupZipUploader();

    uploadZip(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /upload package/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid SCORM package",
    );

    expect(onSave).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
  });

  // ----------------------------------------------------------
  // CLOSE
  // ----------------------------------------------------------

  it("closes the ZIP uploader", () => {
    const { onClose } = setupZipUploader();

    fireEvent.click(screen.getByText("CLOSE"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // ----------------------------------------------------------
  // INLINE MODE
  // ----------------------------------------------------------

  it("renders successfully in inline mode", () => {
    setupZipUploader({
      isInline: true,
    });

    expect(
      screen.getByPlaceholderText(/html5 interactive spear phishing room/i),
    ).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // NON-INLINE MODE
  // ----------------------------------------------------------

  it("renders successfully in non-inline mode", () => {
    setupZipUploader({
      isInline: false,
    });

    expect(
      screen.getByRole("button", {
        name: /upload package/i,
      }),
    ).toBeInTheDocument();
  });
});
