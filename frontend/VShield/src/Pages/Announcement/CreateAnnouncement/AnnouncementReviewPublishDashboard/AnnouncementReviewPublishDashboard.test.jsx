import {
  render,
  screen,
  fireEvent,
} from "@testing-library/react";

import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import "@testing-library/jest-dom";

import AnnouncementReviewPublishDashboard from "./AnnouncementReviewPublishDashboard";

import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

// ============================================================
// USER CONTEXT MOCK
// ============================================================

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

// ============================================================
// EMAIL PREVIEW MODAL MOCK
// ============================================================

vi.mock(
  "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal",
  () => ({
    default: ({
      open,
      onClose,
      senderName,
      senderEmail,
      subject,
      html,
    }) =>
      open ? (
        <div data-testid="email-preview-modal">
          <p>{senderName}</p>
          <p>{senderEmail}</p>
          <p>{subject}</p>
          <p>{html}</p>

          <button
            type="button"
            onClick={onClose}
          >
            Close Preview
          </button>
        </div>
      ) : null,
  })
);

// ============================================================
// RESIZE OBSERVER MOCK
// ============================================================

const resizeObserverMock = {
  observe: vi.fn(),
  unobserve: vi.fn(),
  disconnect: vi.fn(),
};

class MockResizeObserver {
  constructor(callback) {
    this.callback = callback;
  }

  observe = resizeObserverMock.observe;

  unobserve = resizeObserverMock.unobserve;

  disconnect = resizeObserverMock.disconnect;
}

// ============================================================
// TEST DATA
// ============================================================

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

// ============================================================
// SETUP
// ============================================================

const renderComponent = (props = {}) =>
  render(
    <AnnouncementReviewPublishDashboard
      formData={mockFormData}
      {...props}
    />
  );

// ============================================================
// TEST CASES
// ============================================================

describe("AnnouncementReviewPublishDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.stubGlobal(
      "ResizeObserver",
      MockResizeObserver
    );

    useUserType.mockReturnValue({
      isDark: false,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ==========================================================
  // TEST 1: TEMPLATE SUMMARY
  // ==========================================================

  it("renders template summary details", () => {
    renderComponent();

    expect(
      screen.getByText("Template Name")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Template Description")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Template Type")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Template Target Audience")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 2: TEMPLATE ID
  // ==========================================================

  it("displays template ID", () => {
    renderComponent();

    expect(
      screen.getByText("TMP001")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 3: NEXT TEMPLATE ID
  // ==========================================================

  it("displays nextTemplateId when scenario ID is missing", () => {
    renderComponent({
      formData: {
        ...mockFormData,
        announcementScenarioId: "",
      },
      nextTemplateId: "TMP002",
    });

    expect(
      screen.getByText("TMP002")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 4: MISSING TEMPLATE ID
  // ==========================================================

  it("displays NA when template ID is missing", () => {
    renderComponent({
      formData: {
        ...mockFormData,
        announcementScenarioId: "",
      },
      nextTemplateId: "",
    });

    expect(
      screen.getAllByText("NA").length
    ).toBeGreaterThan(0);
  });

  // ==========================================================
  // TEST 5: SENDER EMAIL
  // ==========================================================

  it("renders sender email details", () => {
    renderComponent();

    expect(
      screen.getByText("Sender Email ID")
    ).toBeInTheDocument();

    expect(
      screen.getByText("admin@test.com")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 6: EMAIL SUBJECT
  // ==========================================================

  it("renders email subject", () => {
    renderComponent();

    expect(
      screen.getAllByText("Security Update").length
    ).toBeGreaterThan(0);
  });

  // ==========================================================
  // TEST 7: OPEN EMAIL PREVIEW
  // ==========================================================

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

  // ==========================================================
  // TEST 8: CLOSE EMAIL PREVIEW
  // ==========================================================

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

  // ==========================================================
  // TEST 9: EMAIL PREVIEW DATA
  // ==========================================================

  it("passes correct email details to preview modal", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      })
    );

    const modal = screen.getByTestId(
      "email-preview-modal"
    );

    expect(modal).toHaveTextContent("Admin");

    expect(modal).toHaveTextContent(
      "admin@test.com"
    );

    expect(modal).toHaveTextContent(
      "Security Update"
    );

    expect(modal).toHaveTextContent(
      "Test Email Body"
    );
  });

  // ==========================================================
  // TEST 10: DARK MODE
  // ==========================================================

  it("renders correctly in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,
    });

    renderComponent();

    expect(
      screen.getByText("Template Name")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Sender Email ID")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 11: MISSING SENDER DETAILS
  // ==========================================================

  it("displays NA when sender details are missing", () => {
    renderComponent({
      formData: {
        ...mockFormData,
        announcementSenderName: "",
        announcementSenderEmailId: "",
        announcementEmailSubject: "",
      },
    });

    expect(
      screen.getAllByText("NA").length
    ).toBeGreaterThan(0);
  });
});