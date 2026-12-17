import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom";

import AnnouncementReviewPublishDashboard from "./AnnouncementReviewPublishDashboard";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

// Mock UserTypeContext
vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

// Mock EmailPreviewModal
vi.mock(
  "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal",
  () => ({
    default: ({ open, onClose, senderName, senderEmail, subject, html }) =>
      open ? (
        <div data-testid="email-preview-modal">
          <p>{senderName}</p>
          <p>{senderEmail}</p>
          <p>{subject}</p>
          <p>{html}</p>

          <button onClick={onClose}>Close Preview</button>
        </div>
      ) : null,
  })
);

describe("AnnouncementReviewPublishDashboard", () => {
  const mockFormData = {
    announcementScenarioId: "TMP001",
    announcementScenarioName: "Security Awareness",
    announcementDescription: "Test Description",
    announcementCampaignType: "Announcement",
    announcementTargetAudience: "All Employees",
    announcementSenderName: "Admin",
    announcementSenderEmailId: "admin@test.com",
    announcementEmailSubject: "Security Update",
    announcementEmailBody: "<p>Test Email Body</p>",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useUserType.mockReturnValue({ isDark: false });
  });

  const renderComponent = (props = {}) =>
    render(
      <AnnouncementReviewPublishDashboard
        formData={mockFormData}
        {...props}
      />
    );

  it("renders template summary details", () => {
    renderComponent();

    expect(screen.getByText("Template Name")).toBeInTheDocument();
    expect(screen.getByText("Template Description")).toBeInTheDocument();
    expect(screen.getByText("Template Type")).toBeInTheDocument();
    expect(
      screen.getByText("Template Target Audience")
    ).toBeInTheDocument();
  });

  it("displays template ID", () => {
    renderComponent();

    expect(screen.getByText("TMP001")).toBeInTheDocument();
  });

  it("displays nextTemplateId when scenario ID is missing", () => {
    renderComponent({
      formData: {
        ...mockFormData,
        announcementScenarioId: "",
      },
      nextTemplateId: "TMP002",
    });

    expect(screen.getByText("TMP002")).toBeInTheDocument();
  });

  it("displays NA when template ID is missing", () => {
    renderComponent({
      formData: {
        ...mockFormData,
        announcementScenarioId: "",
      },
      nextTemplateId: "",
    });

    expect(screen.getByText("NA")).toBeInTheDocument();
  });

  it("renders sender email details", () => {
    renderComponent();

    expect(screen.getByText("Sender Email ID")).toBeInTheDocument();
    expect(screen.getByText("admin@test.com")).toBeInTheDocument();
  });

  it("renders email subject", () => {
    renderComponent();

    expect(screen.getByText("Email Subject")).toBeInTheDocument();
    expect(screen.getAllByText("Security Update").length).toBeGreaterThan(0);
  });

  it("opens email preview modal", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      })
    );

    expect(
      screen.getByTestId("email-preview-modal")
    ).toBeInTheDocument();
  });

  it("closes email preview modal", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      })
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Close Preview",
      })
    );

    expect(
      screen.queryByTestId("email-preview-modal")
    ).not.toBeInTheDocument();
  });

  it("passes correct email details to preview modal", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      })
    );

    const modal = screen.getByTestId("email-preview-modal");

    expect(modal).toHaveTextContent("Admin");
    expect(modal).toHaveTextContent("admin@test.com");
    expect(modal).toHaveTextContent("Security Update");
    expect(modal).toHaveTextContent("Test Email Body");
  });

  it("renders correctly in dark mode", () => {
    useUserType.mockReturnValue({ isDark: true });

    renderComponent();

    expect(screen.getByText("Template Name")).toBeInTheDocument();
    expect(screen.getByText("Sender Email ID")).toBeInTheDocument();
  });

  it("displays NA when sender details are missing", () => {
    renderComponent({
      formData: {
        ...mockFormData,
        announcementSenderName: "",
        announcementSenderEmailId: "",
        announcementEmailSubject: "",
      },
    });

    expect(screen.getAllByText("NA").length).toBeGreaterThan(0);
  });
});