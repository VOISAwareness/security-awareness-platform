import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import CertificateViewerModal from "./CertificateViewerModal";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  user: {
    UserName: "Kartik Samantaray",
    email: "kartik@vodafone.com",
  },

  exportCertificateAsPdf: vi.fn(),
  formatCertificateDate: vi.fn(),
  resolveCertificateHtml: vi.fn(),
  resolveCertificateUserName: vi.fn(),
}));

// ============================================================
// DARK MODE MOCK
// ============================================================

vi.mock("./helpers", () => ({
  useIsDarkMode: () => false,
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
// CERTIFICATE EXPORT SERVICE MOCK
// ============================================================

vi.mock("../../../../services/certificateExport", () => ({
  exportCertificateAsPdf: mocks.exportCertificateAsPdf,
  formatCertificateDate: mocks.formatCertificateDate,
  resolveCertificateHtml: mocks.resolveCertificateHtml,
  resolveCertificateUserName: mocks.resolveCertificateUserName,
}));

// ============================================================
// CERTIFICATE FRAME MOCK
// ============================================================

vi.mock("../shared/ScaledCertificateFrame", () => ({
  ScaledCertificateFrame: ({ html, title }) => (
    <div data-testid="certificate-frame">
      <span>{title}</span>
      <div data-testid="rendered-html">{html}</div>
    </div>
  ),
}));

// ============================================================
// BACKDROP MOCK
// ============================================================

vi.mock("../shared/GlassmorphicBackdrop", () => ({
  GlassmorphicBackdrop: ({ children, onClose }) => (
    <div data-testid="certificate-backdrop">
      {children}

      <button type="button" onClick={onClose}>
        Close Backdrop
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const certificate = {
  TrainingCertificateID: "TC-001",
  TrainingCertificateName: "Cyber Security Certificate",

  Description: "Certificate for cybersecurity training",

  "Certificate(html)": "<h1>{{userName}}</h1>",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  certificate,
  trainingPathName: "Security Awareness Path",
  onClose: vi.fn(),
  isInline: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<CertificateViewerModal {...defaultProps} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("CertificateViewerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onClose = vi.fn();

    mocks.resolveCertificateUserName.mockReturnValue("Kartik Samantaray");

    mocks.formatCertificateDate.mockReturnValue("09-Dec-2026");

    mocks.resolveCertificateHtml.mockReturnValue("<h1>Kartik Samantaray</h1>");
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders certificate title", () => {
    setup();

    expect(screen.getByText("Cyber Security Certificate")).toBeInTheDocument();

    expect(screen.getByTestId("certificate-frame")).toBeInTheDocument();
  });

  // ==========================================================
  // USER NAME
  // ==========================================================

  it("resolves the logged-in user name", () => {
    setup();

    expect(mocks.resolveCertificateUserName).toHaveBeenCalledWith(mocks.user);
  });

  // ==========================================================
  // CERTIFICATE HTML
  // ==========================================================

  it("generates certificate HTML", () => {
    setup();

    expect(mocks.resolveCertificateHtml).toHaveBeenCalledWith(certificate, {
      userName: "Kartik Samantaray",
      trainingPathName: "Security Awareness Path",
      completionDate: "09-Dec-2026",
    });

    expect(screen.getByTestId("rendered-html")).toHaveTextContent(
      "Kartik Samantaray",
    );
  });

  // ==========================================================
  // PDF DOWNLOAD
  // ==========================================================

  it("downloads certificate as PDF", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /download as pdf/i,
      }),
    );

    expect(mocks.exportCertificateAsPdf).toHaveBeenCalledWith(certificate, {
      userName: "Kartik Samantaray",
      trainingPathName: "Security Awareness Path",
      completionDate: "09-Dec-2026",
    });
  });

  // ==========================================================
  // CLOSE
  // ==========================================================

  it("closes certificate viewer", () => {
    setup();

    fireEvent.click(screen.getByText("CLOSE"));

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // INLINE MODE
  // ==========================================================

  it("renders inline without backdrop", () => {
    setup({
      isInline: true,
    });

    expect(screen.getByTestId("certificate-frame")).toBeInTheDocument();

    expect(
      screen.queryByTestId("certificate-backdrop"),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // MODAL MODE
  // ==========================================================

  it("renders inside backdrop in modal mode", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByTestId("certificate-backdrop")).toBeInTheDocument();
  });

  // ==========================================================
  // BACKDROP CLOSE
  // ==========================================================

  it("closes certificate viewer from backdrop", () => {
    setup({
      isInline: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /close backdrop/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });
});
