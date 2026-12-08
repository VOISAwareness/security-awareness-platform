import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import NotifiedCampaignsGallery from "./NotifiedCampaignsGallery";

// ============================================================
// HOISTED MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  user: {
    role: "Campaign Creator",
    email: "creator@vodafone.com",
  },
  isDark: false,
}));

// ============================================================
// USER CONTEXT MOCK
// ============================================================

vi.mock("../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: mocks.user,
    isDark: mocks.isDark,
  }),
}));

// ============================================================
// FRAMER MOTION MOCK
// ============================================================

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,

  motion: {
    div: ({ children, initial, animate, exit, transition, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

// ============================================================
// TEST DATA
// ============================================================

const creatorCampaign = {
  campaignId: "CAMP-001",
  CampaignTitle: "Payroll Security Campaign",
  CampaignDescription: "Payroll security awareness campaign",
  CampaignStatus: "Notified",

  CreatedBy: "creator@vodafone.com",
  NotifiedBy: "approver@vodafone.com",

  CreationDate: "2026-01-10 10:00:00",
  LastModified: "2026-01-20 12:00:00",

  NotificationMessage: "Please correct the campaign start date.",
};

const otherUserCampaign = {
  campaignId: "CAMP-002",
  CampaignTitle: "Password Security Campaign",
  CampaignDescription: "Password security awareness campaign",
  CampaignStatus: "Notified",

  CreatedBy: "other.user@vodafone.com",
  NotifiedBy: "manager@vodafone.com",

  CreationDate: "2026-01-15 10:00:00",
  LastModified: "2026-01-10 12:00:00",

  NotificationMessage: "Please update the recipient list.",
};

const notifiedWithoutMessage = {
  campaignId: "CAMP-003",
  CampaignTitle: "Email Security Campaign",
  CampaignDescription: "Email security awareness campaign",
  CampaignStatus: "Notified",

  CreatedBy: "creator@vodafone.com",
  NotifiedBy: "approver@vodafone.com",

  CreationDate: "2026-01-05 10:00:00",
  LastModified: "2026-01-05 12:00:00",
};

const pendingCampaign = {
  campaignId: "CAMP-004",
  CampaignTitle: "Pending Campaign",
  CampaignDescription: "Campaign still pending",
  CampaignStatus: "Pending",

  CreatedBy: "creator@vodafone.com",
  NotifiedBy: "approver@vodafone.com",

  CreationDate: "2026-01-25 10:00:00",
  LastModified: "2026-01-25 12:00:00",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  isOpen: true,

  campaigns: [creatorCampaign, otherUserCampaign, pendingCampaign],

  currentUserEmail: "creator@vodafone.com",

  onClose: vi.fn(),
  onEdit: vi.fn(),

  isDark: false,
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<NotifiedCampaignsGallery {...defaultProps} {...props} />);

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

const openMessageForCampaign = (campaignId) => {
  searchForCampaign(campaignId);

  fireEvent.click(
    screen.getByRole("button", {
      name: /check message/i,
    }),
  );
};

// ============================================================
// TESTS
// ============================================================

describe("NotifiedCampaignsGallery", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.user = {
      role: "Campaign Creator",
      email: "creator@vodafone.com",
    };

    mocks.isDark = false;

    defaultProps.onClose = vi.fn();
    defaultProps.onEdit = vi.fn();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders notified campaigns", () => {
    setup();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();
  });

  it("does not render campaigns with another status", () => {
    setup();

    expect(screen.queryByText("Pending Campaign")).not.toBeInTheDocument();
  });

  it("shows the number of notified campaigns", () => {
    setup();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  it("renders nothing when isOpen is false", () => {
    const { container } = setup({
      isOpen: false,
    });

    expect(container.firstChild).toBeNull();
  });

  it("handles non-array campaigns safely", () => {
    setup({
      campaigns: null,
    });

    expect(
      screen.getByText(/no campaigns currently notified for changes/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY STATE
  // ==========================================================

  it("shows the empty state when there are no notified campaigns", () => {
    setup({
      campaigns: [pendingCampaign],
    });

    expect(
      screen.getByText(/no campaigns currently notified for changes/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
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

    searchForCampaign("other.user@vodafone.com");

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Payroll Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("filters campaigns by notifier email", () => {
    setup();

    searchForCampaign("manager@vodafone.com");

    expect(screen.getByText("Password Security Campaign")).toBeInTheDocument();

    expect(
      screen.queryByText("Payroll Security Campaign"),
    ).not.toBeInTheDocument();
  });

  it("shows empty state when the search has no match", () => {
    setup();

    searchForCampaign("UNKNOWN-CAMPAIGN");

    expect(
      screen.getByText(/no campaigns currently notified for changes/i),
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
        name: /sort: latest notified date/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Latest Notified Date",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Oldest Notified Date",
      }),
    ).toBeInTheDocument();
  });

  it("changes sorting to oldest notified date", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: latest notified date/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Oldest Notified Date",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sort: oldest notified date/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: "Latest Notified Date",
      }),
    ).not.toBeInTheDocument();
  });

  it("renders the latest notified campaign first by default", () => {
    setup();

    const campaignIds = screen
      .getAllByText(/CAMP-00[12]/)
      .map((element) => element.textContent);

    expect(campaignIds).toEqual(["CAMP-001", "CAMP-002"]);
  });

  it("sorts campaigns by oldest notified date", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort: latest notified date/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Oldest Notified Date",
      }),
    );

    const campaignIds = screen
      .getAllByText(/CAMP-00[12]/)
      .map((element) => element.textContent);

    expect(campaignIds).toEqual(["CAMP-002", "CAMP-001"]);
  });

  // ==========================================================
  // EDIT OWNERSHIP
  // ==========================================================

  it("enables Edit for a campaign created by the current user", () => {
    setup();

    searchForCampaign("CAMP-001");

    expect(
      screen.getByRole("button", {
        name: /^edit$/i,
      }),
    ).toBeEnabled();
  });

  it("disables Edit for a campaign created by another user", () => {
    setup();

    searchForCampaign("CAMP-002");

    const editButton = screen.getByRole("button", {
      name: /^edit$/i,
    });

    expect(editButton).toBeDisabled();

    expect(editButton).toHaveAttribute(
      "title",
      "Only the campaign creator can edit this campaign",
    );
  });

  it("calls onClose and onEdit when creator edits their campaign", () => {
    setup();

    searchForCampaign("CAMP-001");

    fireEvent.click(
      screen.getByRole("button", {
        name: /^edit$/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);

    expect(defaultProps.onEdit).toHaveBeenCalledTimes(1);

    expect(defaultProps.onEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("does not edit a campaign belonging to another user", () => {
    setup();

    searchForCampaign("CAMP-002");

    const editButton = screen.getByRole("button", {
      name: /^edit$/i,
    });

    fireEvent.click(editButton);

    expect(defaultProps.onClose).not.toHaveBeenCalled();

    expect(defaultProps.onEdit).not.toHaveBeenCalled();
  });

  // ==========================================================
  // NOTIFICATION MESSAGE
  // ==========================================================

  it("opens the notification message", () => {
    setup();

    openMessageForCampaign("CAMP-001");

    expect(
      screen.getByText("Notification Message (CAMP-001)"),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Please correct the campaign start date."),
    ).toBeInTheDocument();
  });

  it("closes the notification message using Close", () => {
    setup();

    openMessageForCampaign("CAMP-001");

    expect(
      screen.getByText("Notification Message (CAMP-001)"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^close$/i,
      }),
    );

    expect(
      screen.queryByText("Notification Message (CAMP-001)"),
    ).not.toBeInTheDocument();
  });

  it("shows fallback text when notification message is unavailable", () => {
    setup({
      campaigns: [notifiedWithoutMessage],
    });

    openMessageForCampaign("CAMP-003");

    expect(
      screen.getByText(/no specific feedback notes attached/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // EDIT FROM MESSAGE MODAL
  // ==========================================================

  it("allows creator to edit from the notification modal", () => {
    setup();

    openMessageForCampaign("CAMP-001");

    const proceedButton = screen.getByRole("button", {
      name: /proceed to edit campaign/i,
    });

    expect(proceedButton).toBeEnabled();

    fireEvent.click(proceedButton);

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);

    expect(defaultProps.onEdit).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CAMP-001",
      }),
    );
  });

  it("disables modal Edit action for a campaign owned by another user", () => {
    setup();

    openMessageForCampaign("CAMP-002");

    const proceedButton = screen.getByRole("button", {
      name: /proceed to edit campaign/i,
    });

    expect(proceedButton).toBeDisabled();

    expect(proceedButton).toHaveAttribute(
      "title",
      "Only the campaign creator can edit this campaign",
    );
  });

  // ==========================================================
  // CONTEXT FALLBACK
  // ==========================================================

  it("uses the user email from context when currentUserEmail is not supplied", () => {
    setup({
      currentUserEmail: undefined,
    });

    searchForCampaign("CAMP-001");

    expect(
      screen.getByRole("button", {
        name: /^edit$/i,
      }),
    ).toBeEnabled();
  });

  it("uses another supported user email field from context", () => {
    mocks.user = {
      role: "Campaign Creator",
      UserEmailD_CamapignCreator: "creator@vodafone.com",
    };

    setup({
      currentUserEmail: undefined,
    });

    searchForCampaign("CAMP-001");

    expect(
      screen.getByRole("button", {
        name: /^edit$/i,
      }),
    ).toBeEnabled();
  });

  it("disables all Edit actions when active user email is unavailable", () => {
    mocks.user = {
      role: "Campaign Creator",
    };

    setup({
      currentUserEmail: undefined,
    });

    const editButtons = screen.getAllByRole("button", {
      name: /^edit$/i,
    });

    editButtons.forEach((button) => {
      expect(button).toBeDisabled();
    });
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
        name: /sort: latest notified date/i,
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
});
