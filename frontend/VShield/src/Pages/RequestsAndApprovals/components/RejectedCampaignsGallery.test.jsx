import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RejectedCampaignsGallery from "./RejectedCampaignsGallery";

// ============================================================
// MOCK DATE FUNCTIONS
// ============================================================

vi.mock("../../../services/campaignStatus", () => ({
  formatDateTime: vi.fn((value) => (value ? `Formatted: ${value}` : "—")),
}));

vi.mock("../../../shared/dateTime", () => ({
  formatShortDate: vi.fn((value) => {
    const dates = {
      "2026-01-10T10:00:00Z": "10-Jan-26",
      "2026-01-20T10:00:00Z": "20-Jan-26",
      "2026-01-30T10:00:00Z": "30-Jan-26",
    };

    return dates[value] || value || "";
  }),
}));

// ============================================================
// TEST DATA
// ============================================================

const rejectedOne = {
  campaignId: "CAMP-001",

  CampaignTitle: "Payroll Security Campaign",

  CampaignDescription: "Payroll security awareness campaign",

  CampaignStatus: "Rejected",

  CreationDate: "2026-01-10T10:00:00Z",

  StartTime: "2026-02-10T10:00:00Z",

  EndTime: "2026-02-20T10:00:00Z",

  CreatedBy: "creator@vodafone.com",

  "Approved/RejectedBy": "john.smith@vodafone.com",

  NotificationMessage: "The campaign dates need correction.",

  CampaignStartType: "Scheduled",

  campaignType: "Phishing",

  motivator: "Urgency",

  targetAudience: "Finance",

  UserList: "Finance Users",
};

const rejectedTwo = {
  campaignId: "CAMP-002",

  CampaignTitle: "Password Security Campaign",

  CampaignDescription: "Password security awareness campaign",

  CampaignStatus: "Rejected",

  CreationDate: "2026-01-20T10:00:00Z",

  StartTime: "2026-03-10T10:00:00Z",

  EndTime: "2026-03-20T10:00:00Z",

  CreatedBy: "other.user@vodafone.com",

  "Approved/RejectedBy": "manager.one@vodafone.com",

  NotificationMessage: "Please update the recipient list.",

  campaignType: "Awareness",

  motivator: "Security",

  targetAudience: "All Employees",

  UserList: "All Users",
};

const pendingCampaign = {
  campaignId: "CAMP-003",

  CampaignTitle: "Pending Campaign",

  CampaignDescription: "This campaign is still pending",

  CampaignStatus: "Pending",

  CreationDate: "2026-01-30T10:00:00Z",

  CreatedBy: "creator@vodafone.com",

  "Approved/RejectedBy": "john.smith@vodafone.com",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  campaigns: [rejectedOne, rejectedTwo, pendingCampaign],

  isDark: false,

  currentUserEmail: "creator@vodafone.com",

  pendingAction: null,

  onDelete: vi.fn(),

  onCopy: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<RejectedCampaignsGallery {...defaultProps} {...props} />);

// ============================================================
// HELPERS
// ============================================================

const searchForCampaign = (campaignId) => {
  fireEvent.change(
    screen.getByPlaceholderText(/search by campaign id or name/i),
    {
      target: {
        value: campaignId,
      },
    },
  );
};

const openDetails = (campaignId = "CAMP-001") => {
  searchForCampaign(campaignId);

  fireEvent.click(screen.getByTitle("View Full Specifications"));
};

// ============================================================
// TESTS
// ============================================================

describe("RejectedCampaignsGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onDelete = vi.fn();
    defaultProps.onCopy = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders rejected campaigns", () => {
    setup();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();
  });

  it("does not render campaigns with another status", () => {
    setup();

    expect(screen.queryByText("Pending Campaign")).not.toBeInTheDocument();
  });

  it("shows the rejected campaign count", () => {
    setup();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  // ==========================================================
  // SAFE CAMPAIGN INPUT
  // ==========================================================

  it("handles non-array campaigns safely", () => {
    setup({
      campaigns: null,
    });

    expect(
      screen.getByText(/no rejected campaigns found in log/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY STATE
  // ==========================================================

  it("shows empty state when there are no rejected campaigns", () => {
    setup({
      campaigns: [pendingCampaign],
    });

    expect(
      screen.getByText(/no rejected campaigns found in log/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // REJECTION REASON
  // ==========================================================

  it("shows the rejection reason", () => {
    setup();

    expect(
      screen.getByText("The campaign dates need correction."),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Please update the recipient list."),
    ).toBeInTheDocument();
  });

  it("shows fallback when rejection reason is missing", () => {
    setup({
      campaigns: [
        {
          ...rejectedOne,
          NotificationMessage: "",
        },
      ],
    });

    expect(screen.getByText("No reason given")).toBeInTheDocument();
  });

  // ==========================================================
  // REJECTED BY
  // ==========================================================

  it("formats the rejected-by user name", () => {
    setup();

    expect(screen.getByText("John Smith")).toBeInTheDocument();

    expect(screen.getByText("Manager One")).toBeInTheDocument();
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

  it("filters campaigns by rejector email", () => {
    setup();

    searchForCampaign("manager.one@vodafone.com");

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Payroll Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("shows empty state for an unmatched search", () => {
    setup();

    searchForCampaign("UNKNOWN");

    expect(
      screen.getByText(/no rejected campaigns found in log/i),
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
        name: /sort: latest date/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Latest Date",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Oldest Date",
      }),
    ).toBeInTheDocument();
  });

  it("changes sorting to oldest date", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: latest date/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Oldest Date",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sort: oldest date/i,
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // CREATOR ACTIONS
  // ==========================================================

  it("shows copy and delete actions only for the campaign creator", () => {
    setup();

    // Only CAMP-001 belongs to creator@vodafone.com.
    expect(
      screen.getAllByRole("button", {
        name: /copy to new draft/i,
      }),
    ).toHaveLength(1);

    expect(
      screen.getAllByRole("button", {
        name: /^delete$/i,
      }),
    ).toHaveLength(1);
  });

  it("does not show creator actions when current user is not the creator", () => {
    setup({
      currentUserEmail: "unknown@vodafone.com",
    });

    expect(
      screen.queryByRole("button", {
        name: /copy to new draft/i,
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /^delete$/i,
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // COPY
  // ==========================================================

  it("copies a rejected campaign to a new draft", () => {
    setup();

    searchForCampaign("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /copy to new draft/i,
      }),
    );

    expect(defaultProps.onCopy).toHaveBeenCalledTimes(1);

    expect(defaultProps.onCopy).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  // ==========================================================
  // DELETE CONFIRMATION
  // ==========================================================

  it("asks for confirmation before deleting", () => {
    setup();

    searchForCampaign("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /delete for good/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^keep$/i,
      }),
    ).toBeInTheDocument();

    expect(defaultProps.onDelete).not.toHaveBeenCalled();
  });

  it("cancels campaign deletion using Keep", () => {
    setup();

    searchForCampaign("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^keep$/i,
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: /delete for good/i,
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    ).toBeInTheDocument();

    expect(defaultProps.onDelete).not.toHaveBeenCalled();
  });

  it("deletes a campaign after confirmation", () => {
    setup();

    searchForCampaign("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /delete for good/i,
      }),
    );

    expect(defaultProps.onDelete).toHaveBeenCalledTimes(1);

    expect(defaultProps.onDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  // ==========================================================
  // PENDING ACTION
  // ==========================================================

  it("disables creator actions while the campaign action is pending", () => {
    setup({
      pendingAction: "CAMP-001",
    });

    searchForCampaign("CAMP-001");

    expect(
      screen.getByRole("button", {
        name: /copy to new draft/i,
      }),
    ).toBeDisabled();

    expect(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    ).toBeDisabled();
  });

  it("disables confirmed Delete while action is pending", () => {
    const { rerender } = setup();

    searchForCampaign("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /^delete$/i,
      }),
    );

    rerender(
      <RejectedCampaignsGallery
        {...defaultProps}
        campaigns={[rejectedOne]}
        pendingAction="CAMP-001"
      />,
    );

    expect(
      screen.getByRole("button", {
        name: /delete for good/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // DETAILS MODAL
  // ==========================================================

  it("opens campaign specifications", () => {
    setup();

    openDetails("CAMP-001");

    // Use modal-specific controls rather than relying
    // on duplicated campaign titles.
    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/rejection feedback & remarks/i),
    ).toBeInTheDocument();

    expect(
      screen.getAllByText("The campaign dates need correction.").length,
    ).toBeGreaterThan(0);

    expect(screen.getByText(/start type:/i)).toBeInTheDocument();

    expect(screen.getByText(/type of email:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled start:/i)).toBeInTheDocument();
  });

  it("closes campaign specifications", () => {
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

    // Original campaign card remains.
    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();
  });

  // ==========================================================
  // MODAL SPECIFICATIONS
  // ==========================================================

  it("shows campaign specifications", () => {
    setup();

    openDetails("CAMP-001");

    expect(screen.getByText("Scheduled")).toBeInTheDocument();

    expect(screen.getByText("Phishing")).toBeInTheDocument();

    expect(screen.getByText("Urgency")).toBeInTheDocument();

    expect(screen.getByText("Finance")).toBeInTheDocument();

    expect(screen.getByText("Finance Users")).toBeInTheDocument();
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
        name: /sort: latest date/i,
      }),
    ).toBeInTheDocument();
  });
});
