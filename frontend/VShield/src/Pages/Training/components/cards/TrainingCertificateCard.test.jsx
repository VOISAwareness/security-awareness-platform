import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { TrainingCertificateCard } from "./TrainingCertificateCard";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  exportCertificateAsPdf: vi.fn(),
  resolveCertificateUserName: vi.fn(),
  user: {
    UserName: "Kartik Samantaray",
    email: "kartik@vodafone.com",
  },
}));

// ============================================================
// USER CONTEXT MOCK
// ============================================================

vi.mock("@/UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: mocks.user,
  }),
}));

// ============================================================
// CERTIFICATE EXPORT MOCK
// ============================================================

vi.mock("../../../../services/certificateExport", () => ({
  exportCertificateAsPdf: mocks.exportCertificateAsPdf,
  resolveCertificateUserName: mocks.resolveCertificateUserName,
}));

// ============================================================
// CERTIFICATE THUMBNAIL MOCK
// ============================================================

vi.mock("../shared/CertificateThumbnail", () => ({
  CertificateThumbnail: ({ certificate, userName }) => (
    <div data-testid="certificate-thumbnail">
      <span>{certificate.TrainingCertificateName}</span>
      <span>{userName}</span>
    </div>
  ),
}));

// ============================================================
// COLOR HELPERS MOCK
// ============================================================

vi.mock("../utility/colorHelpers", () => ({
  CARD_THEME_COLORS: {
    certificate: {
      parentBg: "#E5F7EB",
      border: "#A7DB98",
    },
  },

  getDynamicButtonBg: vi.fn(() => "#16A34A"),
}));

// ============================================================
// TEST DATA
// ============================================================

const certificate = {
  TrainingCertificateID: "TC-001",
  TrainingCertificateName: "Cyber Security Certificate",
  Description: "Certificate for cybersecurity training",
  CreatedOn: "08-Dec-2026",
  "Certificate(html)": "<h1>Cyber Security Certificate</h1>",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  certificate,
  isDark: false,
  onPreview: vi.fn(),
  onEdit: vi.fn(),
  onExport: vi.fn(),
  isSelected: false,
  onSelect: undefined,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<TrainingCertificateCard {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("TrainingCertificateCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.resolveCertificateUserName.mockReturnValue("Kartik Samantaray");

    defaultProps.onPreview = vi.fn();
    defaultProps.onEdit = vi.fn();
    defaultProps.onExport = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders certificate details", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Cyber Security Certificate",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Certificate for cybersecurity training"),
    ).toBeInTheDocument();

    expect(screen.getByText("TC-001")).toBeInTheDocument();
  });

  // ==========================================================
  // CERTIFICATE THUMBNAIL
  // ==========================================================

  it("renders certificate thumbnail with logged-in user", () => {
    setup();

    expect(screen.getByTestId("certificate-thumbnail")).toBeInTheDocument();

    expect(mocks.resolveCertificateUserName).toHaveBeenCalledWith(mocks.user);

    expect(screen.getByText("Kartik Samantaray")).toBeInTheDocument();
  });

  // ==========================================================
  // PREVIEW
  // ==========================================================

  it("opens certificate preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /view template/i,
      }),
    );

    expect(defaultProps.onPreview).toHaveBeenCalledWith(certificate);
  });

  // ==========================================================
  // EDIT
  // ==========================================================

  it("opens certificate editor", () => {
    setup();

    fireEvent.click(screen.getByTitle("Edit / Manage Certificate"));

    expect(defaultProps.onEdit).toHaveBeenCalledWith(certificate);

    expect(defaultProps.onPreview).not.toHaveBeenCalled();
  });

  // ==========================================================
  // CUSTOM EXPORT
  // ==========================================================

  it("exports certificate using custom callback", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /export certificate/i,
      }),
    );

    expect(defaultProps.onExport).toHaveBeenCalledWith(certificate);

    expect(mocks.exportCertificateAsPdf).not.toHaveBeenCalled();
  });

  // ==========================================================
  // DEFAULT PDF EXPORT
  // ==========================================================

  it("exports certificate using default PDF service", () => {
    setup({
      onExport: undefined,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /export certificate/i,
      }),
    );

    expect(mocks.exportCertificateAsPdf).toHaveBeenCalledWith(certificate, {
      userName: "Kartik Samantaray",
    });
  });

  // ==========================================================
  // CERTIFICATE SELECTION
  // ==========================================================

  it("selects certificate when onSelect is provided", () => {
    const onSelect = vi.fn();

    setup({
      onSelect,
    });

    fireEvent.click(
      screen.getByRole("heading", {
        name: "Cyber Security Certificate",
      }),
    );

    expect(onSelect).toHaveBeenCalledTimes(1);

    expect(defaultProps.onPreview).not.toHaveBeenCalled();
  });

  // ==========================================================
  // SELECTED STATE
  // ==========================================================

  it("renders selected certificate state", () => {
    setup({
      isSelected: true,
    });

    expect(
      screen.getByRole("heading", {
        name: "Cyber Security Certificate",
      }),
    ).toBeInTheDocument();

    expect(screen.getByTestId("certificate-thumbnail")).toBeInTheDocument();
  });

  // ==========================================================
  // OPTIONAL EDIT BUTTON
  // ==========================================================

  it("hides Edit button when onEdit is missing", () => {
    setup({
      onEdit: undefined,
    });

    expect(
      screen.queryByTitle("Edit / Manage Certificate"),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(
      screen.getByRole("heading", {
        name: "Cyber Security Certificate",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /view template/i,
      }),
    ).toBeInTheDocument();
  });
});
