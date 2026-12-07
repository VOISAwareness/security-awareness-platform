import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ApprovedCampaignsGallery from "./ApprovedCampaignsGallery";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  user: {
    role: "Campaign Manager",
    email: "manager@vodafone.com",
  },
  isDark: false,
}));

// ============================================================
// MOCK USER CONTEXT
// ============================================================

vi.mock("../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: mocks.user,
    isDark: mocks.isDark,
  }),
}));

// ============================================================
// MOCK DATE FUNCTIONS
// ============================================================

vi.mock("../../../shared/dateTime", () => ({
  formatDate: vi.fn((value) => {
    const dates = {
      "2026-01-10T10:00:00Z": "10-Jan-26",
      "2026-01-15T10:00:00Z": "15-Jan-26",
      "2026-01-20T10:00:00Z": "20-Jan-26",
    };

    return dates[value] || value || "";
  }),

  formatDateTime: vi.fn((value) => {
    if (!value) return "";

    return `Formatted: ${value}`;
  }),
}));

// ============================================================
// TEST CAMPAIGNS
// ============================================================

const payrollCampaign = {
  campaignId: "CAMP-001",
  CampaignTitle: "Payroll Security Campaign",
  CampaignDescription: "Payroll security awareness campaign",
  CampaignStatus: "Published",

  CreationDate: "2026-01-10T10:00:00Z",
  LastModified: "2026-01-20T10:00:00Z",

  StartTime: "2099-02-10T10:00:00Z",
  EndTime: "2099-02-20T10:00:00Z",

  CreatedBy: "creator@vodafone.com",
  "Approved/RejectedBy": "manager@vodafone.com",

  CampaignStartType: "Scheduled",
  campaignType: "Phishing",
  motivator: "Urgency",
  targetAudience: "Finance",
  UserList: "Finance Users",
};

const passwordCampaign = {
  campaignId: "CAMP-002",
  CampaignTitle: "Password Security Campaign",
  CampaignDescription: "Password awareness campaign",
  CampaignStatus: "Published",

  CreationDate: "2026-01-15T10:00:00Z",
  LastModified: "2026-01-10T10:00:00Z",

  StartTime: "2099-03-10T10:00:00Z",
  EndTime: "2099-03-20T10:00:00Z",

  CreatedBy: "manager@vodafone.com",
  ApprovedBy: "another.manager@vodafone.com",

  CampaignStartType: "Immediate",
  campaignType: "Awareness",
  motivator: "Security",
  targetAudience: "All Employees",
  UserList: "All Users",
};

const otherCampaign = {
  campaignId: "CAMP-003",
  CampaignTitle: "Other User Campaign",
  CampaignDescription: "Belongs to another user",
  CampaignStatus: "Published",

  CreationDate: "2026-01-20T10:00:00Z",
  LastModified: "2026-01-25T10:00:00Z",

  StartTime: "2099-04-10T10:00:00Z",
  EndTime: "2099-04-20T10:00:00Z",

  CreatedBy: "other.creator@vodafone.com",
  "Approved/RejectedBy": "other.manager@vodafone.com",
};

const pendingCampaign = {
  campaignId: "CAMP-004",
  CampaignTitle: "Pending Campaign",
  CampaignDescription: "Still pending",
  CampaignStatus: "Pending",

  CreatedBy: "manager@vodafone.com",
  "Approved/RejectedBy": "manager@vodafone.com",

  CreationDate: "2026-01-20T10:00:00Z",
  LastModified: "2026-01-21T10:00:00Z",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  isOpen: true,

  campaigns: [
    payrollCampaign,
    passwordCampaign,
    otherCampaign,
    pendingCampaign,
  ],

  currentUserEmail: "manager@vodafone.com",

  onViewDetails: vi.fn(),

  isDark: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<ApprovedCampaignsGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("ApprovedCampaignsGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.user = {
      role: "Campaign Manager",
      email: "manager@vodafone.com",
    };

    mocks.isDark = false;

    defaultProps.onViewDetails = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders approved campaigns for the current manager", () => {
    setup();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();
  });

  it("shows only Published campaigns", () => {
    setup();

    expect(screen.queryByText("Pending Campaign")).not.toBeInTheDocument();

    expect(screen.getAllByText(/status: published/i)).toHaveLength(2);
  });

  it("does not show campaigns belonging to unrelated users", () => {
    setup();

    expect(screen.queryByText("Other User Campaign")).not.toBeInTheDocument();
  });

  // ==========================================================
  // CLOSED GALLERY
  // ==========================================================

  it("renders nothing when isOpen is false", () => {
    const { container } = setup({
      isOpen: false,
    });

    expect(container.firstChild).toBeNull();
  });

  // ==========================================================
  // EMPTY STATE
  // ==========================================================

  it("shows empty state when there are no approved campaigns", () => {
    setup({
      campaigns: [],
    });

    expect(
      screen.getByText(/no approved campaigns found matching criteria/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // COUNTER
  // ==========================================================

  it("shows the number of visible approved campaigns", () => {
    setup();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  // ==========================================================
  // SEARCH
  // ==========================================================

  it("filters campaigns by campaign ID", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or name/i),
      {
        target: {
          value: "CAMP-001",
        },
      },
    );

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Security Campaign"),
    ).not.toBeInTheDocument();

    expect(screen.getByText("01")).toBeInTheDocument();
  });

  it("filters campaigns by campaign name", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or name/i),
      {
        target: {
          value: "password security",
        },
      },
    );

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Payroll Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("filters campaigns by creator email", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or name/i),
      {
        target: {
          value: "creator@vodafone.com",
        },
      },
    );

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("shows empty state when search has no results", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or name/i),
      {
        target: {
          value: "does-not-exist",
        },
      },
    );

    expect(
      screen.getByText(/no approved campaigns found matching criteria/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // SORT DROPDOWN
  // ==========================================================

  it("opens the sort dropdown", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: latest approved date/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Latest Approved Date",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Oldest Approved Date",
      }),
    ).toBeInTheDocument();
  });

  it("changes sorting to oldest approved date", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: latest approved date/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Oldest Approved Date",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sort: oldest approved date/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: "Latest Approved Date",
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // CREATOR ROLE
  // ==========================================================

  it("shows only campaigns created by the Campaign Creator", () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator@vodafone.com",
    };

    setup({
      currentUserEmail: "creator@vodafone.com",
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Security Campaign"),
    ).not.toBeInTheDocument();

    expect(screen.getByText("01")).toBeInTheDocument();
  });

  it("shows creator-specific description for Campaign Creator", () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator@vodafone.com",
    };

    setup({
      currentUserEmail: "creator@vodafone.com",
    });

    expect(
      screen.getByText(
        /these are the campaigns that you created and got approved/i,
      ),
    ).toBeInTheDocument();
  });

  it("shows reviewer description for Campaign Manager", () => {
    setup();

    expect(
      screen.getByText(
        /these are the campaigns that you reviewed, cleared and published/i,
      ),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // USER CONTEXT FALLBACK
  // ==========================================================

  it("uses the user email from context when currentUserEmail is not supplied", () => {
    setup({
      currentUserEmail: undefined,
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();
  });

  // ==========================================================
  // DETAILS MODAL
  // ==========================================================

  it("opens campaign specifications", () => {
    setup();

    const detailsButtons = screen.getAllByTitle("View Full Specifications");

    fireEvent.click(detailsButtons[0]);

    /*
     * Campaign title now exists in card + modal,
     * therefore getAllByText is intentional.
     */
    expect(
      screen.getAllByText("Payroll Security Campaign").length,
    ).toBeGreaterThan(1);

    expect(screen.getByText("CAMP-001 (Approved)")).toBeInTheDocument();

    expect(screen.getByText("Finance")).toBeInTheDocument();

    expect(screen.getByText("Urgency")).toBeInTheDocument();

    expect(screen.getByText("Finance Users")).toBeInTheDocument();
  });

  it("calls onViewDetails when specifications are opened", () => {
    setup();

    const detailsButtons = screen.getAllByTitle("View Full Specifications");

    fireEvent.click(detailsButtons[0]);

    expect(defaultProps.onViewDetails).toHaveBeenCalledTimes(1);

    expect(defaultProps.onViewDetails).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("closes campaign specifications", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("View Full Specifications")[0]);

    expect(screen.getByText("CAMP-001 (Approved)")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(screen.queryByText("CAMP-001 (Approved)")).not.toBeInTheDocument();

    /*
     * Original campaign card remains visible.
     */
    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();
  });

  // ==========================================================
  // DETAILS CONTENT
  // ==========================================================

  it("shows campaign specifications in the modal", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("View Full Specifications")[0]);

    expect(screen.getByText("Scheduled")).toBeInTheDocument();

    expect(screen.getByText("Phishing")).toBeInTheDocument();

    expect(screen.getByText("Urgency")).toBeInTheDocument();

    expect(screen.getByText("Finance")).toBeInTheDocument();

    expect(screen.getByText("Finance Users")).toBeInTheDocument();
  });

  // ==========================================================
  // APPROVER / CREATOR DISPLAY
  // ==========================================================

  it("shows the campaign creator and approver", () => {
    setup();

    expect(screen.getByText("creator")).toBeInTheDocument();

    expect(screen.getAllByText("manager").length).toBeGreaterThan(0);
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  it("renders successfully in dark mode from prop", () => {
    setup({
      isDark: true,
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/search by campaign id or name/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /sort: latest approved date/i,
      }),
    ).toBeInTheDocument();
  });

  it("uses dark mode from context when prop is not provided", () => {
    mocks.isDark = true;

    setup({
      isDark: undefined,
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();
  });

  // ==========================================================
  // NO ACTIVE USER
  // ==========================================================

  it("shows all published campaigns when active user email is unavailable", () => {
    mocks.user = {
      role: "Campaign Manager",
    };

    setup({
      currentUserEmail: undefined,
    });

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Other User Campaign")).toBeInTheDocument();

    expect(screen.queryByText("Pending Campaign")).not.toBeInTheDocument();

    expect(screen.getByText("03")).toBeInTheDocument();
  });
});
