import { act, render, screen } from "@testing-library/react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ScaledCertificateFrame from "./ScaledCertificateFrame";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  parseCertificateDimensions: vi.fn(),
  observe: vi.fn(),
  disconnect: vi.fn(),
}));

let resizeCallback;

// ============================================================
// CERTIFICATE LAYOUT MOCK
// ============================================================

vi.mock("../../../../services/certificateLayout", () => ({
  parseCertificateDimensions: mocks.parseCertificateDimensions,
}));

// ============================================================
// TEST DATA
// ============================================================

const certificateHtml = `
  <html>
    <head>
      <title>Certificate</title>
    </head>
    <body>
      <div class="cert-card">
        Security Awareness Certificate
      </div>
    </body>
  </html>
`;

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<ScaledCertificateFrame html={certificateHtml} {...props} />);

// ============================================================
// RESIZE HELPER
// ============================================================

const resizeContainer = (container, width, height) => {
  const outerContainer = container.firstChild;

  Object.defineProperty(outerContainer, "clientWidth", {
    configurable: true,
    value: width,
  });

  Object.defineProperty(outerContainer, "clientHeight", {
    configurable: true,
    value: height,
  });

  act(() => {
    resizeCallback();
  });
};

// ============================================================
// TEST CASES
// ============================================================

describe("ScaledCertificateFrame", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    resizeCallback = null;

    mocks.parseCertificateDimensions.mockReturnValue({
      width: 840,
      height: 504,
    });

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

  it("renders certificate iframe", () => {
    setup();

    expect(screen.getByTitle("Certificate Preview")).toBeInTheDocument();
  });

  // ==========================================================
  // DIMENSIONS
  // ==========================================================

  it("parses certificate dimensions", () => {
    setup();

    expect(mocks.parseCertificateDimensions).toHaveBeenCalledWith(
      certificateHtml,
    );
  });

  // ==========================================================
  // DEFAULT PROPERTIES
  // ==========================================================

  it("applies default iframe properties", () => {
    setup();

    const iframe = screen.getByTitle("Certificate Preview");

    expect(iframe).toHaveAttribute(
      "sandbox",
      "allow-same-origin allow-popups allow-popups-to-escape-sandbox",
    );

    expect(iframe).toHaveAttribute("scrolling", "no");
  });

  // ==========================================================
  // CUSTOM PROPERTIES
  // ==========================================================

  it("applies custom title and sandbox", () => {
    setup({
      title: "Training Certificate",
      sandbox: "allow-same-origin",
    });

    const iframe = screen.getByTitle("Training Certificate");

    expect(iframe).toHaveAttribute("sandbox", "allow-same-origin");
  });

  // ==========================================================
  // CSS INJECTION
  // ==========================================================

  it("injects fitting CSS into certificate HTML", () => {
    setup();

    const iframe = screen.getByTitle("Certificate Preview");

    const srcDoc = iframe.getAttribute("srcdoc");

    expect(srcDoc).toContain("overflow: hidden !important");

    expect(srcDoc).toContain(".cert-card, .cert-container");

    expect(srcDoc).toContain("Security Awareness Certificate");
  });

  // ==========================================================
  // HTML WRAPPING
  // ==========================================================

  it("wraps HTML when head tag is missing", () => {
    setup({
      html: "<div>Certificate Content</div>",
    });

    const iframe = screen.getByTitle("Certificate Preview");

    const srcDoc = iframe.getAttribute("srcdoc");

    expect(srcDoc).toContain("<!DOCTYPE html>");

    expect(srcDoc).toContain("<html>");

    expect(srcDoc).toContain("Certificate Content");
  });

  // ==========================================================
  // RESPONSIVE SCALE
  // ==========================================================

  it("calculates responsive certificate scale", () => {
    const { container } = setup();

    resizeContainer(container, 444, 276);

    // Available size after padding:
    // Width = 444 - 24 = 420
    // Height = 276 - 24 = 252
    //
    // Scale = min(420/840, 252/504) = 0.5

    const iframe = screen.getByTitle("Certificate Preview");

    const certificateWrapper = iframe.parentElement;

    expect(certificateWrapper).toHaveStyle({
      transform: "scale(0.5)",
    });
  });

  // ==========================================================
  // MINIMUM SCALE
  // ==========================================================

  it("enforces minimum scale", () => {
    const { container } = setup();

    resizeContainer(container, 100, 80);

    const iframe = screen.getByTitle("Certificate Preview");

    expect(iframe.parentElement).toHaveStyle({
      transform: "scale(0.25)",
    });
  });

  // ==========================================================
  // MAXIMUM SCALE
  // ==========================================================

  it("enforces maximum scale", () => {
    const { container } = setup();

    resizeContainer(container, 2000, 1500);

    const iframe = screen.getByTitle("Certificate Preview");

    expect(iframe.parentElement).toHaveStyle({
      transform: "scale(1.15)",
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
