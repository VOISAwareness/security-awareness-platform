import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RequestedQueueGallery from "./RequestedQueueGallery";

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
      "2026-01-20T10:00:00Z": "20-Jan-26",
      "2026-01-30T10:00:00Z": "30-Jan-26",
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

const payrollCampaign = {
  campaignId: "CAMP-001",
  CampaignTitle: "Payroll Security Campaign",
  CampaignDescription: "Payroll security awareness campaign",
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
    Please verify using {{email}}
    Department: {{department}}
  `,

  LandingPageID: "LP-001",
  TrainingPathID: "TP-001",
};

const passwordCampaign = {
  campaignId: "CAMP-002",
  CampaignTitle: "Password Security Campaign",
  CampaignDescription: "Password security awareness campaign",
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
  CampaignTitle: "Approved Security Campaign",
  CampaignDescription: "This campaign has already been approved",
  CampaignStatus: "Published",

  CreationDate: "2026-01-30T10:00:00Z",
  StartTime: "2099-03-10T10:00:00Z",
  EndTime: "2099-03-20T10:00:00Z",

  CreatedBy: "creator.three@vodafone.com",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  campaigns: [payrollCampaign, passwordCampaign, approvedCampaign],

  onViewDetails: vi.fn(),

  isDark: false,
};

// ============================================================
// HELPERS
// ============================================================

const setup = (props = {}) =>
  render(<RequestedQueueGallery {...defaultProps} {...props} />);

const searchForCampaign = (value) => {
  fireEvent.change(
    screen.getByPlaceholderText(/search by campaign id or name/i),
    {
      target: {
        value,
      },
    },
  );
};

const openDetails = (campaignId = "CAMP-001") => {
  searchForCampaign(campaignId);

  fireEvent.click(
    screen.getByTitle("View Full Specifications & Email Preview"),
  );
};

// ============================================================
// TESTS
// ============================================================

describe("RequestedQueueGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.email = {
      loading: false,
      html: "",
    };

    defaultProps.onViewDetails = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders only Pending campaigns", () => {
    setup();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Approved Security Campaign"),
    ).not.toBeInTheDocument();

    expect(screen.getAllByText("Pending")).toHaveLength(2);
  });

  it("shows the number of pending campaigns", () => {
    setup();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  it("shows an empty state when there are no pending campaigns", () => {
    setup({
      campaigns: [approvedCampaign],
    });

    expect(
      screen.getByText(/no campaigns currently waiting in your request queue/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  it("renders successfully with an empty campaigns array", () => {
    setup({
      campaigns: [],
    });

    expect(
      screen.getByText(/no campaigns currently waiting in your request queue/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // SEARCH
  // ==========================================================

  it("filters campaigns by campaign ID", () => {
    setup();

    searchForCampaign("CAMP-001");

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Security Campaign"),
    ).not.toBeInTheDocument();

    expect(screen.getByText("01")).toBeInTheDocument();
  });

  it("filters campaigns by campaign title", () => {
    setup();

    searchForCampaign("password security");

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Payroll Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("filters campaigns by creator email", () => {
    setup();

    searchForCampaign("creator.one@vodafone.com");

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("shows the empty state when search has no match", () => {
    setup();

    searchForCampaign("UNKNOWN-CAMPAIGN");

    expect(
      screen.getByText(/no campaigns currently waiting in your request queue/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // SORTING
  // ==========================================================

  it("opens the sort dropdown", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: shortest expiring date/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Shortest Expiring Date",
      }),
    ).toBeInTheDocument();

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
  });

  it("changes sorting to latest request date", () => {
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

  it("changes sorting to oldest request date", () => {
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

    expect(
      screen.getByRole("button", {
        name: /sort: oldest request date/i,
      }),
    ).toBeInTheDocument();
  });

  it("sorts by shortest start date by default", () => {
    setup();

    const campaignIds = screen
      .getAllByText(/CAMP-00[12]/)
      .map((element) => element.textContent);

    expect(campaignIds).toEqual(["CAMP-002", "CAMP-001"]);
  });

  it("sorts by oldest request date", () => {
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

  // ==========================================================
  // DETAILS MODAL
  // ==========================================================

  it("opens the campaign specifications", () => {
    setup();

    openDetails("CAMP-001");

    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/email dispatch details & payloads/i),
    ).toBeInTheDocument();

    expect(screen.getByText(/start type:/i)).toBeInTheDocument();

    expect(screen.getByText(/user list:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled start:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled end:/i)).toBeInTheDocument();
  });

  it("calls onViewDetails when campaign specifications are opened", () => {
    setup();

    openDetails("CAMP-001");

    expect(defaultProps.onViewDetails).toHaveBeenCalledTimes(1);

    expect(defaultProps.onViewDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("closes the campaign specifications", () => {
    setup();

    openDetails("CAMP-001");

    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: /go back/i,
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByText(/email dispatch details & payloads/i),
    ).not.toBeInTheDocument();

    // Original card remains visible.
    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();
  });

  it("shows the selected campaign specifications", () => {
    setup();

    openDetails("CAMP-001");

    expect(screen.getByText("Scheduled")).toBeInTheDocument();

    expect(screen.getByText("Finance Users")).toBeInTheDocument();

    expect(screen.getByText("LP-001")).toBeInTheDocument();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(
      screen.getByText("Important payroll security update"),
    ).toBeInTheDocument();

    expect(screen.getByText("Security Team")).toBeInTheDocument();
  });

  // ==========================================================
  // EMAIL LOADING
  // ==========================================================

  it("shows the email loading state", () => {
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

  // ==========================================================
  // EMAIL PREVIEW
  // ==========================================================

  it("opens the email preview", () => {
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

    expect(
      screen.getByText(/simulated email payload preview/i),
    ).toBeInTheDocument();

    // These values exist in both the details modal
    // and the preview envelope.
    expect(
      screen.getAllByText("Important payroll security update").length,
    ).toBeGreaterThan(0);

    expect(screen.getAllByText("Security Team").length).toBeGreaterThan(0);

    expect(screen.getAllByText(/Kartik Samantaray/i).length).toBeGreaterThan(0);

    expect(
      screen.getAllByText(/kartik\.samantaray@vodafone\.com/i).length,
    ).toBeGreaterThan(0);

    expect(screen.getByText(/AI & Data Analytics/i)).toBeInTheDocument();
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
     * The X button currently has no accessible name.
     * The unnamed button belongs to the preview header.
     */
    const unnamedButtons = screen.getAllByRole("button", {
      name: "",
    });

    fireEvent.click(unnamedButtons[unnamedButtons.length - 1]);

    expect(
      screen.queryByText(/simulated email payload preview/i),
    ).not.toBeInTheDocument();

    // Campaign details remain open.
    expect(
      screen.getByText(/email dispatch details & payloads/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/search by campaign id or name/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /sort: shortest expiring date/i,
      }),
    ).toBeInTheDocument();
  });
});
