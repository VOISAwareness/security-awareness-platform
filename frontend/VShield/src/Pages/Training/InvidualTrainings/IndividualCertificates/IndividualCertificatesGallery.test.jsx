import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import IndividualCertificatesGallery from "./IndividualCertificatesGallery";

// ============================================================
// MOCK CHILD COMPONENTS
// ============================================================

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

      <span data-testid="certificate-count">{count}</span>

      <input
        aria-label="Search Certificates"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <select
        aria-label="Sort Certificates"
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

vi.mock("../../components/cards/TrainingCertificateCard", () => ({
  TrainingCertificateCard: ({ certificate, onPreview, onEdit }) => (
    <div data-testid="certificate-card">
      <span>{certificate.TrainingCertificateName}</span>

      <button type="button" onClick={() => onPreview(certificate)}>
        Preview {certificate.TrainingCertificateID}
      </button>

      <button type="button" onClick={() => onEdit(certificate)}>
        Edit {certificate.TrainingCertificateID}
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const certificates = [
  {
    TrainingCertificateID: "CERT-001",
    TrainingCertificateName: "Cyber Security Certificate",
    CreatedOn: "2026-01-10",
    updatedAt: "2026-01-15",
    ExpiryDate: "2026-12-20",
  },
  {
    TrainingCertificateID: "CERT-002",
    TrainingCertificateName: "Phishing Awareness Certificate",
    CreatedOn: "2026-02-10",
    updatedAt: "2026-02-15",
    ExpiryDate: "2026-11-20",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  certificates,
  search: "",
  setSearch: vi.fn(),
  isDark: false,
  setActiveCert: vi.fn(),
  setEditingCert: vi.fn(),
  setShowCertCreator: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<IndividualCertificatesGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("IndividualCertificatesGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders certificates", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Certificates",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Cyber Security Certificate")).toBeInTheDocument();

    expect(
      screen.getByText("Phishing Awareness Certificate"),
    ).toBeInTheDocument();

    expect(screen.getByTestId("certificate-count")).toHaveTextContent("2");
  });

  it("filters certificates by name", () => {
    setup({
      search: "phishing",
    });

    expect(
      screen.getByText("Phishing Awareness Certificate"),
    ).toBeInTheDocument();

    expect(
      screen.queryByText("Cyber Security Certificate"),
    ).not.toBeInTheDocument();
  });

  it("filters certificates by ID", () => {
    setup({
      search: "CERT-001",
    });

    expect(screen.getByText("Cyber Security Certificate")).toBeInTheDocument();

    expect(
      screen.queryByText("Phishing Awareness Certificate"),
    ).not.toBeInTheDocument();
  });

  it("sorts certificates by oldest created date", () => {
    setup();

    fireEvent.change(screen.getByLabelText("Sort Certificates"), {
      target: {
        value: "Oldest Created Date",
      },
    });

    const cards = screen.getAllByTestId("certificate-card");

    expect(cards[0]).toHaveTextContent("Cyber Security Certificate");

    expect(cards[1]).toHaveTextContent("Phishing Awareness Certificate");
  });

  it("opens certificate preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Preview CERT-001",
      }),
    );

    expect(defaultProps.setActiveCert).toHaveBeenCalledWith(certificates[0]);
  });

  it("opens certificate editor", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit CERT-001",
      }),
    );

    expect(defaultProps.setEditingCert).toHaveBeenCalledWith(certificates[0]);
  });

  it("opens certificate creator", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /add certificate/i,
      }),
    );

    expect(defaultProps.setShowCertCreator).toHaveBeenCalledWith(true);
  });

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Cyber Security Certificate")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Certificates",
      }),
    ).toBeInTheDocument();
  });
});
