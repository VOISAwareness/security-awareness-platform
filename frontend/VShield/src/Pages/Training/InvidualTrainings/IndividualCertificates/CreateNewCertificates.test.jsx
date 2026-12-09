import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import CreateNewCertificates from "./CreateNewCertificates";

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../components/modals/helpers", () => ({
  useIsDarkMode: () => false,
}));

vi.mock("../../../../shared/dateTime", () => ({
  nowInAppZone: () => new Date("2026-12-08T10:00:00Z"),
}));

vi.mock("./CertificateCanvasEditor", () => ({
  default: ({ initialHtml, onChange, onSave, saveDisabled, saveLabel }) => (
    <div data-testid="certificate-canvas">
      <span data-testid="initial-html">{initialHtml}</span>

      <button
        type="button"
        onClick={() => onChange("<h1>Updated Certificate</h1>")}
      >
        Edit Canvas
      </button>

      <button type="button" onClick={onSave} disabled={saveDisabled}>
        {saveLabel}
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const editingCert = {
  TrainingCertificateID: "TC-001",
  TrainingCertificateName: "Cyber Security Certificate",
  Description: "Existing certificate description",
  CreatedOn: "01-Dec-2026",
  "Certificate(html)": "<h1>Existing Certificate</h1>",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  onSave: vi.fn(),
  onClose: vi.fn(),
  onDelete: vi.fn(),
  editingCert: null,
  isInline: true,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<CreateNewCertificates {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("CreateNewCertificates", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onSave = vi.fn();
    defaultProps.onClose = vi.fn();
    defaultProps.onDelete = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the new certificate form", () => {
    setup();

    expect(screen.getByText("Add New Certificate")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/cyber security honors/i),
    ).toBeInTheDocument();

    expect(screen.getByTestId("certificate-canvas")).toBeInTheDocument();
  });

  it("disables Save when certificate name is empty", () => {
    setup();

    expect(
      screen.getAllByRole("button", {
        name: /save template/i,
      })[0],
    ).toBeDisabled();
  });

  it("enables Save after entering certificate name", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/cyber security honors/i), {
      target: {
        value: "Security Certificate",
      },
    });

    const saveButtons = screen.getAllByRole("button", {
      name: /save template/i,
    });

    saveButtons.forEach((button) => {
      expect(button).toBeEnabled();
    });
  });

  it("saves a new certificate with updated HTML", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/cyber security honors/i), {
      target: {
        value: "Security Certificate",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit canvas/i,
      }),
    );

    fireEvent.click(
      screen.getAllByRole("button", {
        name: /save template/i,
      })[0],
    );

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingCertificateID: expect.stringMatching(/^TC-\d{5}$/),
        TrainingCertificateName: "Security Certificate",
        "Certificate(html)": "<h1>Updated Certificate</h1>",
        Description: "Accredited cyber compliance certificate.",
      }),
      null,
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it("loads an existing certificate for editing", () => {
    setup({
      editingCert,
    });

    expect(screen.getByText("Edit Compliance Certificate")).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Cyber Security Certificate"),
    ).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Existing certificate description"),
    ).toBeInTheDocument();

    expect(screen.getByTestId("initial-html")).toHaveTextContent(
      "Existing Certificate",
    );
  });

  it("saves edited certificate without changing ID", () => {
    setup({
      editingCert,
    });

    fireEvent.click(
      screen.getAllByRole("button", {
        name: /save changes/i,
      })[0],
    );

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingCertificateID: "TC-001",
        TrainingCertificateName: "Cyber Security Certificate",
        CreatedOn: "01-Dec-2026",
        "Certificate(html)": "<h1>Existing Certificate</h1>",
      }),
      null,
    );
  });

  it("deletes an existing certificate", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    setup({
      editingCert,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /delete template/i,
      }),
    );

    expect(defaultProps.onDelete).toHaveBeenCalledWith("TC-001");

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);

    confirmSpy.mockRestore();
  });

  it("closes the certificate form", () => {
    setup();

    fireEvent.click(screen.getByText("CLOSE"));

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it("renders successfully in inline mode", () => {
    setup({
      isInline: true,
    });

    expect(screen.getByTestId("certificate-canvas")).toBeInTheDocument();
  });
});
