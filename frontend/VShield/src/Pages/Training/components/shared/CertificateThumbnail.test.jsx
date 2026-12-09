import { act, render, screen } from "@testing-library/react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CertificateThumbnail } from "./CertificateThumbnail";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  parseCertificateDimensions: vi.fn(),
  resolveCertificateHtml: vi.fn(),
  observe: vi.fn(),
  disconnect: vi.fn(),
}));

let resizeCallback;

// ============================================================
// CERTIFICATE SERVICES
// ============================================================

vi.mock("../../../../services/certificateLayout", () => ({
  parseCertificateDimensions: mocks.parseCertificateDimensions,
}));

vi.mock("../../../../services/certificateExport", () => ({
  resolveCertificateHtml: mocks.resolveCertificateHtml,
}));

// ============================================================
// TEST DATA
// ============================================================

const certificate = {
  TrainingCertificateID: "TC-001",
  TrainingCertificateName: "Security Certificate",
  "Certificate(html)": "<h1>Certificate Template</h1>",
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<CertificateThumbnail certificate={certificate} {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("CertificateThumbnail", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    resizeCallback = null;

    mocks.parseCertificateDimensions.mockReturnValue({
      width: 1000,
      height: 700,
    });

    mocks.resolveCertificateHtml.mockReturnValue(
      "<h1>Rendered Certificate</h1>",
    );

    // Mock ResizeObserver
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback) {
          resizeCallback = callback;
        }

        observe = mocks.observe;
        disconnect = mocks.disconnect;
      },
    );

    // Mock requestAnimationFrame
    vi.stubGlobal("requestAnimationFrame", (callback) => {
      callback();
      return 1;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders certificate thumbnail iframe", () => {
    setup();

    expect(screen.getByTitle("Thumbnail-TC-001")).toBeInTheDocument();
  });

  // ==========================================================
  // CERTIFICATE DIMENSIONS
  // ==========================================================

  it("parses certificate dimensions", () => {
    setup();

    expect(mocks.parseCertificateDimensions).toHaveBeenCalledWith(
      "<h1>Certificate Template</h1>",
    );
  });

  // ==========================================================
  // CERTIFICATE HTML
  // ==========================================================

  it("resolves certificate HTML", () => {
    setup();

    expect(mocks.resolveCertificateHtml).toHaveBeenCalledWith(certificate, {
      userName: "Abhay H S",
      trainingPathName: "Anti-Phishing & Social Engineering Remediation",
      completionDate: "18-Sep-2026",
    });
  });

  // ==========================================================
  // CUSTOM VALUES
  // ==========================================================

  it("resolves HTML with custom certificate values", () => {
    setup({
      userName: "Kartik Samantaray",
      trainingPathName: "Security Awareness Path",
      completionDate: "09-Dec-2026",
    });

    expect(mocks.resolveCertificateHtml).toHaveBeenCalledWith(certificate, {
      userName: "Kartik Samantaray",
      trainingPathName: "Security Awareness Path",
      completionDate: "09-Dec-2026",
    });
  });

  // ==========================================================
  // IFRAME CONTENT
  // ==========================================================

  it("passes rendered HTML to iframe", () => {
    setup();

    expect(screen.getByTitle("Thumbnail-TC-001")).toHaveAttribute(
      "srcdoc",
      "<h1>Rendered Certificate</h1>",
    );
  });

  // ==========================================================
  // INITIAL SCALE
  // ==========================================================

  it("uses initial scale when container has no dimensions", () => {
    setup();

    const iframe = screen.getByTitle("Thumbnail-TC-001");

    const frameContainer = iframe.parentElement;

    expect(frameContainer).toHaveStyle({
      transform: "scale(0.25)",
    });
  });

  // ==========================================================
  // RESIZE OBSERVER
  // ==========================================================

  it("updates scale when container resizes", () => {
    const { container } = setup();

    const outerContainer = container.firstChild;

    Object.defineProperty(outerContainer, "clientWidth", {
      configurable: true,
      value: 500,
    });

    Object.defineProperty(outerContainer, "clientHeight", {
      configurable: true,
      value: 350,
    });

    act(() => {
      resizeCallback();
    });

    const iframe = screen.getByTitle("Thumbnail-TC-001");

    expect(iframe.parentElement).toHaveStyle({
      transform: "scale(0.5)",
    });
  });

  // ==========================================================
  // CLEANUP
  // ==========================================================

  it("disconnects ResizeObserver on unmount", () => {
    const { unmount } = setup();

    expect(mocks.observe).toHaveBeenCalled();

    unmount();

    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
  });
});
