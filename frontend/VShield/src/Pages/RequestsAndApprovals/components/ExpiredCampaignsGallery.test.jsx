import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ExpiredCampaignsGallery from "./ExpiredCampaignsGallery";

// ============================================================
// MOCK DATE/TIME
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
// MOCK TOAST
// ============================================================

vi.mock("../../../GlobalComponents/Toast", () => ({
  default: ({ message, title, onClose }) => (
    <div role="alert">
      <span>{title}</span>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const expiredOne = {
  campaignId: "CAMP-001",
  CampaignTitle: "Payroll Security Campaign",
  CampaignDescription: "Payroll security awareness campaign",
  CampaignStatus: "Expired",

  CreationDate: "2026-01-10T10:00:00Z",
  StartTime: "2026-02-10T10:00:00Z",
  EndTime: "2026-02-20T10:00:00Z",

  CreatedBy: "creator@vodafone.com",

  CampaignStartType: "Scheduled",
  campaignType: "Phishing",
  motivator: "Urgency",
  targetAudience: "Finance",
  UserList: "Finance Users",
};

const expiredTwo = {
  campaignId: "CAMP-002",
  CampaignTitle: "Password Security Campaign",
  CampaignDescription: "Password security awareness campaign",
  CampaignStatus: "Expired",

  CreationDate: "2026-01-20T10:00:00Z",
  StartTime: "2026-03-10T10:00:00Z",
  EndTime: "2026-03-20T10:00:00Z",

  CreatedBy: "other.user@vodafone.com",

  CampaignStartType: "Immediate",
  campaignType: "Awareness",
  motivator: "Security",
  targetAudience: "All Employees",
  UserList: "All Users",
};

const pendingCampaign = {
  campaignId: "CAMP-003",
  CampaignTitle: "Pending Campaign",
  CampaignDescription: "Pending campaign",
  CampaignStatus: "Pending",

  CreationDate: "2026-01-30T10:00:00Z",
  StartTime: "2026-04-10T10:00:00Z",
  EndTime: "2026-04-20T10:00:00Z",

  CreatedBy: "creator@vodafone.com",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  campaigns: [expiredOne, expiredTwo, pendingCampaign],

  currentUserEmail: "creator@vodafone.com",

  onExtendAndInvoke: vi.fn(),

  isDark: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<ExpiredCampaignsGallery {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("ExpiredCampaignsGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onExtendAndInvoke = vi.fn().mockResolvedValue(true);
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders expired campaigns", () => {
    setup();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();
  });

  it("does not render non-expired campaigns", () => {
    setup();

    expect(screen.queryByText("Pending Campaign")).not.toBeInTheDocument();
  });

  it("shows the correct expired campaign count", () => {
    setup();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY STATE
  // ==========================================================

  it("shows empty state when there are no expired campaigns", () => {
    setup({
      campaigns: [pendingCampaign],
    });

    expect(screen.getByText(/no expired campaigns found/i)).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  it("handles non-array campaigns safely", () => {
    setup({
      campaigns: null,
    });

    expect(screen.getByText(/no expired campaigns found/i)).toBeInTheDocument();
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

  it("shows empty state when search has no match", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or name/i),
      {
        target: {
          value: "UNKNOWN",
        },
      },
    );

    expect(screen.getByText(/no expired campaigns found/i)).toBeInTheDocument();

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

    expect(
      screen.queryByRole("button", {
        name: "Latest Date",
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // OWNER PERMISSION
  // ==========================================================

  it("shows Extend action only for campaign owner", () => {
    setup();

    const extendButtons = screen.getAllByRole("button", {
      name: /extend start date & invoke/i,
    });

    expect(extendButtons).toHaveLength(1);
  });

  it("does not show Extend action when current user owns no campaign", () => {
    setup({
      currentUserEmail: "unknown.user@vodafone.com",
    });

    expect(
      screen.queryByRole("button", {
        name: /extend start date & invoke/i,
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // EXTEND MODAL
  // ==========================================================

  it("opens the Extend Start Time modal", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /extend start date & invoke/i,
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /extend start time to invoke/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /cancel/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /edit further/i,
      }),
    ).toBeDisabled();
  });

  it("closes the Extend modal using Cancel", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /extend start date & invoke/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel/i,
      }),
    );

    expect(
      screen.queryByRole("heading", {
        name: /extend start time to invoke/i,
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // INVALID START TIME
  // ==========================================================

  it("shows warning for an invalid new start time", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /extend start date & invoke/i,
      }),
    );

    const datetimeInput = document.querySelector(
      'input[type="datetime-local"]',
    );

    expect(datetimeInput).toBeInTheDocument();

    fireEvent.change(datetimeInput, {
      target: {
        value: "2020-01-01T10:00",
      },
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      /start time must be extended by at least 30 minutes/i,
    );

    expect(
      screen.getByRole("button", {
        name: /edit further/i,
      }),
    ).toBeDisabled();

    expect(defaultProps.onExtendAndInvoke).not.toHaveBeenCalled();
  });

  it("closes the validation warning toast", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /extend start date & invoke/i,
      }),
    );

    const datetimeInput = document.querySelector(
      'input[type="datetime-local"]',
    );

    fireEvent.change(datetimeInput, {
      target: {
        value: "2020-01-01T10:00",
      },
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // ==========================================================
  // SUCCESSFUL EXTENSION
  // ==========================================================

  it("extends campaign with a valid future start time", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /extend start date & invoke/i,
      }),
    );

    const datetimeInput = document.querySelector(
      'input[type="datetime-local"]',
    );

    /*
     * 2099 is safely beyond the required
     * current-time + 30-minute threshold.
     */
    fireEvent.change(datetimeInput, {
      target: {
        value: "2099-06-01T10:00",
      },
    });

    const editButton = screen.getByRole("button", {
      name: /edit further/i,
    });

    expect(editButton).toBeEnabled();

    fireEvent.click(editButton);

    await waitFor(() => {
      expect(defaultProps.onExtendAndInvoke).toHaveBeenCalledTimes(1);
    });

    expect(defaultProps.onExtendAndInvoke).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
      "2099-06-01T10:00",
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", {
          name: /extend start time to invoke/i,
        }),
      ).not.toBeInTheDocument();
    });
  });

  // ==========================================================
  // FAILED EXTENSION
  // ==========================================================

  it("shows a warning when campaign rescheduling fails", async () => {
    defaultProps.onExtendAndInvoke = vi.fn().mockResolvedValue(false);

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /extend start date & invoke/i,
      }),
    );

    fireEvent.change(document.querySelector('input[type="datetime-local"]'), {
      target: {
        value: "2099-06-01T10:00",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit further/i,
      }),
    );

    expect(
      await screen.findByText(/could not reschedule this campaign/i),
    ).toBeInTheDocument();

    /*
     * Modal stays open on failure.
     */
    expect(
      screen.getByRole("heading", {
        name: /extend start time to invoke/i,
      }),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // DETAILS MODAL
  // ==========================================================

  it("opens campaign specifications", () => {
    setup();

    // Filter to only CAMP-001
    const searchInput = screen.getByPlaceholderText(
      /search by campaign id or name/i,
    );

    fireEvent.change(searchInput, {
      target: {
        value: "CAMP-001",
      },
    });

    // Confirm correct campaign is now visible
    expect(screen.getByText("CAMP-001")).toBeInTheDocument();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    // There should now be only one details button
    const detailsButton = screen.getByTitle(
      "View Full Specifications & Email Preview",
    );

    fireEvent.click(detailsButton);

    // Verify modal opened using modal-specific elements
    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/start type:/i)).toBeInTheDocument();

    expect(screen.getByText(/type of email:/i)).toBeInTheDocument();

    expect(screen.getByText(/motivator:/i)).toBeInTheDocument();

    expect(screen.getByText(/target audience:/i)).toBeInTheDocument();

    expect(screen.getByText(/recipients:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled start:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled end:/i)).toBeInTheDocument();
  });

  it("shows complete campaign specifications", () => {
    setup();

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or name/i),
      {
        target: {
          value: "CAMP-001",
        },
      },
    );

    fireEvent.click(
      screen.getByTitle("View Full Specifications & Email Preview"),
    );

    // Modal opened
    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();

    // Specification labels
    expect(screen.getByText(/start type:/i)).toBeInTheDocument();

    expect(screen.getByText(/type of email:/i)).toBeInTheDocument();

    expect(screen.getByText(/motivator:/i)).toBeInTheDocument();

    expect(screen.getByText(/target audience:/i)).toBeInTheDocument();

    expect(screen.getByText(/recipients:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled start:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled end:/i)).toBeInTheDocument();
  });

  // ==========================================================
  // DETAILS DATA
  // ==========================================================

  it("shows complete campaign specifications", () => {
    setup();

    const detailsButtons = screen.getAllByTitle(
      "View Full Specifications & Email Preview",
    );

    // Default sorting is Latest Date:
    // CAMP-002 is first and CAMP-001 is second.
    fireEvent.click(detailsButtons[1]);

    expect(screen.getByText("Phishing")).toBeInTheDocument();

    expect(screen.getByText("Urgency")).toBeInTheDocument();

    expect(screen.getByText("Finance")).toBeInTheDocument();

    expect(screen.getByText("Finance Users")).toBeInTheDocument();

    expect(screen.getByText(/start type:/i)).toBeInTheDocument();

    expect(screen.getByText(/type of email:/i)).toBeInTheDocument();

    expect(screen.getByText(/motivator:/i)).toBeInTheDocument();

    expect(screen.getByText(/target audience:/i)).toBeInTheDocument();

    expect(screen.getByText(/recipients:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled start:/i)).toBeInTheDocument();

    expect(screen.getByText(/scheduled end:/i)).toBeInTheDocument();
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
