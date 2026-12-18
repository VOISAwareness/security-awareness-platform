import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ApprovalQueueGallery from "./ApprovalQueueGallery";

// ============================================================
// HOISTED MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  email: {
    loading: false,
    html: "",
  },
}));

// ============================================================
// SERVICE MOCKS
// ============================================================

vi.mock("../../../services/campaignEmail", () => ({
  useCampaignEmail: vi.fn(() => mocks.email),
}));

vi.mock("../../../services/campaignStatus", () => ({
  formatDateTime: vi.fn((value) => (value ? `Formatted: ${value}` : "N/A")),
}));

vi.mock("../../../shared/dateTime", () => ({
  formatShortDate: vi.fn((value) => {
    const dates = {
      "2026-01-10T10:00:00Z": "10-Jan-26",
      "2026-01-15T10:00:00Z": "15-Jan-26",
      "2026-01-20T10:00:00Z": "20-Jan-26",
    };

    return dates[value] || value || "N/A";
  }),
}));

vi.mock("../../../appConfig", () => ({
  DEMO_USER: {
    name: "Kartik Samantaray",
    email: "kartik.samantaray@vodafone.com",
  },
}));

// ============================================================
// TEST DATA
// ============================================================

const pendingCampaignOne = {
  campaignId: "CAMP-001",
  CampaignTitle: "Payroll Security Campaign",
  CampaignDescription: "Test payroll security awareness.",
  CampaignStatus: "Pending",
  CreationDate: "2026-01-10T10:00:00Z",
  StartTime: "2099-02-10T10:00:00Z",
  EndTime: "2099-02-20T10:00:00Z",
  CreatedBy: "creator.one@vodafone.com",
  CampaignStartType: "Scheduled",
  UserList: "Finance Users",
  SenderName: "Security Team",
  SenderEmailID: "security@vodafone.com",
  EmailSubject: "Important payroll security update",
  EmailBody: `
    Hello {{userName}}
    Please login using {{email}}
    Department: {{department}}
  `,
  LandingPageID: "LP-001",
  TrainingPathID: "TP-001",
};

const pendingCampaignTwo = {
  campaignId: "CAMP-002",
  CampaignTitle: "Password Security Campaign",
  CampaignDescription: "Test password security awareness.",
  CampaignStatus: "Pending",
  CreationDate: "2026-01-20T10:00:00Z",
  StartTime: "2099-01-10T10:00:00Z",
  EndTime: "2099-01-20T10:00:00Z",
  CreatedBy: "creator.two@vodafone.com",
  CampaignStartType: "Immediate",
  UserList: "All Employees",
  SenderName: "IT Security",
  SenderEmailID: "it.security@vodafone.com",
  EmailSubject: "Password reset required",
  EmailBody: "Please verify your password",
  LandingPageID: "LP-002",
  TrainingPathID: "TP-002",
};

const approvedCampaign = {
  campaignId: "CAMP-003",
  CampaignTitle: "Approved Campaign",
  CampaignDescription: "This campaign is already approved.",
  CampaignStatus: "Approved",
  CreationDate: "2026-01-15T10:00:00Z",
  StartTime: "2099-03-10T10:00:00Z",
  EndTime: "2099-03-20T10:00:00Z",
  CreatedBy: "creator.three@vodafone.com",
};

const defaultProps = {
  campaigns: [pendingCampaignOne, pendingCampaignTwo, approvedCampaign],
  onApprove: vi.fn(),
  onNotify: vi.fn(),
  onReject: vi.fn(),
  isDark: false,
};

// ============================================================
// HELPERS
// ============================================================

const setup = (props = {}) =>
  render(<ApprovalQueueGallery {...defaultProps} {...props} />);

const getCampaignCard = (campaignId) => {
  const idElement = screen.getByText(campaignId);

  return idElement.closest("div.mx-auto");
};

const openDetails = (campaignId = "CAMP-001") => {
  const card = getCampaignCard(campaignId);

  expect(card).toBeInTheDocument();

  fireEvent.click(
    within(card).getByTitle("View Full Specifications & Email Preview"),
  );
};

// ============================================================
// TESTS
// ============================================================

describe("ApprovalQueueGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.email = {
      loading: false,
      html: "",
    };

    defaultProps.onApprove = vi.fn();
    defaultProps.onNotify = vi.fn();
    defaultProps.onReject = vi.fn();
  });

  it("renders only pending campaigns", () => {
    setup();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(screen.queryByText("Approved Campaign")).not.toBeInTheDocument();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  it("shows an empty state when there are no pending campaigns", () => {
    setup({
      campaigns: [approvedCampaign],
    });

    expect(
      screen.getByText(/no campaigns currently waiting in approval queue/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  it("filters campaigns by campaign ID", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/search by campaign id/i), {
      target: {
        value: "CAMP-001",
      },
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Security Campaign"),
    ).not.toBeInTheDocument();

    expect(screen.getByText("01")).toBeInTheDocument();
  });

  it("filters campaigns by campaign title", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/search by campaign id/i), {
      target: {
        value: "password security",
      },
    });

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Payroll Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("shows the empty state when search has no match", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/search by campaign id/i), {
      target: {
        value: "UNKNOWN-CAMPAIGN",
      },
    });

    expect(
      screen.getByText(/no campaigns currently waiting in approval queue/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  it("opens and closes the sort dropdown", () => {
    setup();

    const sortButton = screen.getByRole("button", {
      name: /sort: shortest expiring date/i,
    });

    fireEvent.click(sortButton);

    expect(
      screen.getByRole("button", {
        name: "Latest Request date",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Oldest Request Date",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Latest Request date",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sort: latest request date/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: "Oldest Request Date",
      }),
    ).not.toBeInTheDocument();
  });

  it("sorts campaigns by the shortest expiring date by default", () => {
    setup();

    const campaignIds = screen
      .getAllByText(/CAMP-00[12]/)
      .map((element) => element.textContent);

    expect(campaignIds).toEqual(["CAMP-002", "CAMP-001"]);
  });

  it("sorts campaigns by latest request date", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: shortest expiring date/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Latest Request date",
      }),
    );

    const campaignIds = screen
      .getAllByText(/CAMP-00[12]/)
      .map((element) => element.textContent);

    expect(campaignIds).toEqual(["CAMP-002", "CAMP-001"]);
  });

  it("sorts campaigns by oldest request date", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: shortest expiring date/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Oldest Request Date",
      }),
    );

    const campaignIds = screen
      .getAllByText(/CAMP-00[12]/)
      .map((element) => element.textContent);

    expect(campaignIds).toEqual(["CAMP-001", "CAMP-002"]);
  });

  it("calls onApprove with the selected campaign", () => {
    setup();

    const card = getCampaignCard("CAMP-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^approve$/i,
      }),
    );

    expect(defaultProps.onApprove).toHaveBeenCalledTimes(1);

    expect(defaultProps.onApprove).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("calls onNotify with the selected campaign", () => {
    setup();

    const card = getCampaignCard("CAMP-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /notify for changes/i,
      }),
    );

    expect(defaultProps.onNotify).toHaveBeenCalledTimes(1);

    expect(defaultProps.onNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("calls onReject with the selected campaign", () => {
    setup();

    const card = getCampaignCard("CAMP-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^reject$/i,
      }),
    );

    expect(defaultProps.onReject).toHaveBeenCalledTimes(1);

    expect(defaultProps.onReject).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("opens the campaign specification modal", () => {
    setup();

    openDetails("CAMP-001");

    /*
     * The campaign title and ID now appear in both the card
     * and the modal. Therefore getAllByText is intentional.
     */
    expect(
      screen.getAllByText("Payroll Security Campaign").length,
    ).toBeGreaterThan(1);

    expect(
      screen.getByText(/email dispatch details & payloads/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Finance Users")).toBeInTheDocument();

    expect(screen.getByText("LP-001")).toBeInTheDocument();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(
      screen.getByText("Important payroll security update"),
    ).toBeInTheDocument();
  });

  it("closes the campaign specification modal", () => {
    setup();

    openDetails("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(
      screen.queryByText(/email dispatch details & payloads/i),
    ).not.toBeInTheDocument();

    /*
     * The campaign card remains visible after closing.
     */
    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();
  });

  it("approves a campaign from the specification modal and closes it", () => {
    setup();

    openDetails("CAMP-001");

    /*
     * There are two Approve buttons:
     * one on the card and one in the modal.
     * The last one belongs to the modal.
     */
    const approveButtons = screen.getAllByRole("button", {
      name: /^approve$/i,
    });

    fireEvent.click(approveButtons[approveButtons.length - 1]);

    expect(defaultProps.onApprove).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );

    expect(
      screen.queryByText(/email dispatch details & payloads/i),
    ).not.toBeInTheDocument();
  });

  it("shows the approver this campaign's own points", () => {
    const points = { Opened: 5, Clicked: -10, Compromised: -20, Reported: 100, Trained: 40, Evaluated: 40 };
    setup({ campaigns: [{ ...pendingCampaignOne, pointsRules: points, pointsVersion: 2 }, pendingCampaignTwo] });
    openDetails("CAMP-001");
    expect(screen.getByText(/gamification points for this campaign/i)).toBeInTheDocument();
    expect(screen.getByText("+100")).toBeInTheDocument();
    expect(screen.getByText("-10")).toBeInTheDocument();
  });

  it("notifies for changes from the specification modal and closes it", () => {
    setup();

    openDetails("CAMP-001");

    const notifyButtons = screen.getAllByRole("button", {
      name: /notify for changes/i,
    });

    fireEvent.click(notifyButtons[notifyButtons.length - 1]);

    expect(defaultProps.onNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );

    expect(
      screen.queryByText(/email dispatch details & payloads/i),
    ).not.toBeInTheDocument();
  });

  it("rejects a campaign from the specification modal and closes it", () => {
    setup();

    openDetails("CAMP-001");

    const rejectButtons = screen.getAllByRole("button", {
      name: /^reject$/i,
    });

    fireEvent.click(rejectButtons[rejectButtons.length - 1]);

    expect(defaultProps.onReject).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );

    expect(
      screen.queryByText(/email dispatch details & payloads/i),
    ).not.toBeInTheDocument();
  });

  it("shows the email loading state in the specification modal", () => {
    mocks.email = {
      loading: true,
      html: "",
    };

    setup();

    openDetails("CAMP-001");

    expect(screen.getByText(/loading the email/i)).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /preview email body/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("opens the email preview with substituted user details", () => {
    mocks.email = {
      loading: false,
      html: `
      <h2>Hello {{userName}}</h2>
      <p>Email: {{email}}</p>
      <p>Department: {{department}}</p>
    `,
    };

    setup();

    openDetails("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /preview email body/i,
      }),
    );

    // Email preview opened
    expect(
      screen.getByText(/simulated email payload preview/i),
    ).toBeInTheDocument();

    // Subject can appear in details + preview
    expect(
      screen.getAllByText("Important payroll security update").length,
    ).toBeGreaterThan(0);

    // Sender can appear in details + preview
    expect(screen.getAllByText("Security Team").length).toBeGreaterThan(0);

    // {{userName}} replacement
    expect(screen.getAllByText(/Kartik Samantaray/i).length).toBeGreaterThan(0);

    // {{email}} replacement
    expect(
      screen.getAllByText(/kartik\.samantaray@vodafone\.com/i).length,
    ).toBeGreaterThan(0);

    // {{department}} replacement
    expect(screen.getAllByText(/AI & Data Analytics/i).length).toBeGreaterThan(
      0,
    );
  });

  it("formats a plain-text email in the preview", () => {
    mocks.email = {
      loading: false,
      html: `Security Notice
Please verify your account
Contact the security team`,
    };

    setup();

    openDetails("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /preview email body/i,
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: "Security Notice",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("link", {
        name: /please verify your account/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Contact the security team")).toBeInTheDocument();
  });

  it("closes the email preview", () => {
    mocks.email = {
      loading: false,
      html: "<p>Test email content</p>",
    };

    setup();

    openDetails("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /preview email body/i,
      }),
    );

    expect(
      screen.getByText(/simulated email payload preview/i),
    ).toBeInTheDocument();

    /*
     * The email-preview X button has no accessible name.
     * The last unnamed button belongs to the preview.
     */
    const unnamedButtons = screen.getAllByRole("button", {
      name: "",
    });

    fireEvent.click(unnamedButtons[unnamedButtons.length - 1]);

    expect(
      screen.queryByText(/simulated email payload preview/i),
    ).not.toBeInTheDocument();

    /*
     * The campaign details modal remains open.
     */
    expect(
      screen.getByText(/email dispatch details & payloads/i),
    ).toBeInTheDocument();
  });

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/search by campaign id/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /sort: shortest expiring date/i,
      }),
    ).toBeInTheDocument();
  });
});
