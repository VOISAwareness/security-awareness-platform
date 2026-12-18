import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RequestAndApprovals from "./RequestAndApprovals";

// ============================================================
// SHARED MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),

  refresh: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  notify: vi.fn(),
  reschedule: vi.fn(),
  remove: vi.fn(),

  campaignGet: vi.fn(),
  campaignCreate: vi.fn(),

  openCampaignDraft: vi.fn(),

  isDark: false,

  user: {
    role: "Approver",
    email: "approver@vodafone.com",
  },

  location: {
    key: "location-1",
    state: null,
  },

  campaigns: [],
  loading: false,
  error: null,
  pendingAction: null,
}));

// ============================================================
// ROUTER
// ============================================================

vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => mocks.location,
}));

// ============================================================
// USER CONTEXT
// ============================================================

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: mocks.isDark,
    user: mocks.user,
  }),
}));

// ============================================================
// CAMPAIGN HOOK
// ============================================================

vi.mock("../../services/useCampaigns", () => ({
  useCampaigns: () => ({
    campaigns: mocks.campaigns,
    loading: mocks.loading,
    error: mocks.error,
    pendingAction: mocks.pendingAction,

    refresh: mocks.refresh,
    approve: mocks.approve,
    reject: mocks.reject,
    notify: mocks.notify,
    reschedule: mocks.reschedule,
    remove: mocks.remove,
  }),
}));

// ============================================================
// CAMPAIGN SERVICES
// ============================================================

vi.mock("../../services/api", () => ({
  api: {
    campaigns: {
      get: mocks.campaignGet,
      create: mocks.campaignCreate,
    },
  },
}));

vi.mock("../../services/useCampaignDraft", () => ({
  openCampaignDraft: mocks.openCampaignDraft,
}));

vi.mock("../../services/campaignWizard", () => ({
  IN_WIZARD: {
    state: {
      inWizard: true,
    },
  },

  copyForNewDraft: (campaign, actor) => ({
    ...campaign,
    copiedBy: actor,
  }),

  routeForStep: (step) => `/campaign-wizard/step-${step}`,
}));

vi.mock("../../services/campaignDesign", () => ({
  toDesignCampaign: (campaign) => campaign,
}));

vi.mock("../../services/identity", () => ({
  actorFor: (user) => String(user?.email || "").toLowerCase(),
}));

// ============================================================
// GLOBAL COMPONENTS
// ============================================================

vi.mock("../../GlobalComponents/PageLoading", () => ({
  default: ({ show }) =>
    show ? <div data-testid="page-loading">Loading page</div> : null,
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

// ============================================================
// GALLERY COMPONENTS
// ============================================================

vi.mock("./components/ApprovalQueueGallery", () => ({
  default: ({
    campaigns,
    onApprove,
    onNotify,
    onReject,
    onOpenNotifiedModal,
  }) => (
    <div data-testid="approval-gallery">
      <span>Approval gallery</span>

      {campaigns.map((campaign) => (
        <div key={campaign.campaignId}>
          <span>{campaign.CampaignTitle}</span>

          <button type="button" onClick={() => onApprove(campaign)}>
            Approve {campaign.campaignId}
          </button>

          <button type="button" onClick={() => onNotify(campaign)}>
            Notify {campaign.campaignId}
          </button>

          <button type="button" onClick={() => onReject(campaign)}>
            Reject {campaign.campaignId}
          </button>
        </div>
      ))}

      <button type="button" onClick={onOpenNotifiedModal}>
        Open notified campaigns
      </button>
    </div>
  ),
}));

vi.mock("./components/RequestedQueueGallery", () => ({
  default: ({ campaigns, onOpenNotifiedModal }) => (
    <div data-testid="requested-gallery">
      <span>Requested queue gallery</span>

      {campaigns.map((campaign) => (
        <span key={campaign.campaignId}>{campaign.CampaignTitle}</span>
      ))}

      <button type="button" onClick={onOpenNotifiedModal}>
        Open notified campaigns
      </button>
    </div>
  ),
}));

vi.mock("./components/RejectedCampaignsGallery", () => ({
  default: ({ campaigns, onDelete, onCopy }) => (
    <div data-testid="rejected-gallery">
      <span>Rejected gallery</span>

      {campaigns.map((campaign) => (
        <div key={campaign.campaignId}>
          <button type="button" onClick={() => onDelete(campaign)}>
            Delete rejected {campaign.campaignId}
          </button>

          <button type="button" onClick={() => onCopy(campaign)}>
            Copy rejected {campaign.campaignId}
          </button>
        </div>
      ))}
    </div>
  ),
}));

vi.mock("./components/NotifiedCampaignsGallery", () => ({
  default: ({ campaigns, onEdit }) => (
    <div data-testid="notified-gallery">
      <span>Notified gallery</span>

      {campaigns.map((campaign) => (
        <button
          key={campaign.campaignId}
          type="button"
          onClick={() => onEdit(campaign)}
        >
          Edit notified {campaign.campaignId}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("./components/ExpiredCampaignsGallery", () => ({
  default: ({ campaigns, onExtendAndInvoke }) => (
    <div data-testid="expired-gallery">
      <span>Expired gallery</span>

      {campaigns.map((campaign) => (
        <button
          key={campaign.campaignId}
          type="button"
          onClick={() => onExtendAndInvoke(campaign, "2026-12-20T10:00:00Z")}
        >
          Extend {campaign.campaignId}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("./components/ApprovedCampaignsGallery", () => ({
  default: ({ campaigns }) => (
    <div data-testid="approved-gallery">
      <span>Approved gallery</span>

      {campaigns.map((campaign) => (
        <span key={campaign.campaignId}>{campaign.CampaignTitle}</span>
      ))}
    </div>
  ),
}));

// ============================================================
// NOTIFICATION MODAL
// ============================================================

vi.mock("./components/NotifyForChangeWindow", () => ({
  default: ({ isOpen, campaign, busy, error, onClose, onSubmit }) =>
    isOpen ? (
      <div role="dialog" aria-label="Notify for changes">
        <span>Notify {campaign?.CampaignTitle}</span>

        {busy && <span>Sending</span>}

        {error && <div role="alert">{error}</div>}

        <button
          type="button"
          onClick={() => onSubmit(campaign, "Please update the campaign.")}
        >
          Submit notification
        </button>

        <button type="button" onClick={onClose}>
          Close notification
        </button>
      </div>
    ) : null,
}));

// ============================================================
// IMAGE MOCKS
// ============================================================

vi.mock(
  "../../assets/RequestAndApprovalsAssets/ApprovalQueueImage.png",
  () => ({
    default: "approval.png",
  }),
);

vi.mock("../../assets/RequestAndApprovalsAssets/RequestQueueImage.png", () => ({
  default: "request.png",
}));

vi.mock(
  "../../assets/RequestAndApprovalsAssets/RejectedCampaignsImage.png",
  () => ({
    default: "rejected.png",
  }),
);

vi.mock(
  "../../assets/RequestAndApprovalsAssets/NotifyForChangeImage.png",
  () => ({
    default: "notify.png",
  }),
);

vi.mock(
  "../../assets/RequestAndApprovalsAssets/ExpiredCampaignsBeforeApproval.png",
  () => ({
    default: "expired.png",
  }),
);

vi.mock(
  "../../assets/RequestAndApprovalsAssets/MyApprovedCampaignsImage.png",
  () => ({
    default: "approved.png",
  }),
);

// ============================================================
// TEST DATA
// ============================================================

const campaigns = [
  {
    campaignId: "CMP-001",
    CampaignTitle: "Payroll Campaign",
    CreatedBy: "creator1@vodafone.com",
    Approver: "approver1@vodafone.com",
    wizardStep: 3,
  },
  {
    campaignId: "CMP-002",
    CampaignTitle: "Password Campaign",
    CreatedBy: "creator2@vodafone.com",
    Approver: "approver1@vodafone.com,approver2@vodafone.com",
    "Approved/RejectedBy": "manager@vodafone.com",
    wizardStep: 4,
  },
];

// ============================================================
// SETUP
// ============================================================

const setup = () => render(<RequestAndApprovals />);

// ============================================================
// TESTS
// ============================================================

describe("RequestAndApprovals", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.isDark = false;

    mocks.user = {
      role: "Approver",
      email: "approver@vodafone.com",
    };

    mocks.location = {
      key: "location-1",
      state: null,
    };

    mocks.campaigns = campaigns;
    mocks.loading = false;
    mocks.error = null;
    mocks.pendingAction = null;

    mocks.approve.mockResolvedValue();
    mocks.reject.mockResolvedValue();
    mocks.notify.mockResolvedValue();
    mocks.reschedule.mockResolvedValue();
    mocks.remove.mockResolvedValue();
    mocks.refresh.mockResolvedValue();

    mocks.campaignGet.mockResolvedValue({
      campaignId: "CMP-001",
      CampaignTitle: "Payroll Campaign",
    });

    mocks.campaignCreate.mockResolvedValue({
      campaignId: "CMP-COPY-001",
    });
  });

  // ----------------------------------------------------------
  // Basic rendering
  // ----------------------------------------------------------

  it("renders the page and approval queue for an approver", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: /requests & approvals/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Approval Queue")).toBeInTheDocument();

    expect(screen.getByTestId("approval-gallery")).toBeInTheDocument();

    expect(screen.getByText("Payroll Campaign")).toBeInTheDocument();

    expect(screen.getByText("Password Campaign")).toBeInTheDocument();
  });

  it("renders the request queue for a Campaign Creator", () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator1@vodafone.com",
    };

    setup();

    expect(screen.getByText("Request Queue")).toBeInTheDocument();

    expect(screen.getByTestId("requested-gallery")).toBeInTheDocument();

    expect(screen.queryByTestId("approval-gallery")).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Tab switching
  // ----------------------------------------------------------

  it("switches between gallery tabs", () => {
    setup();

    fireEvent.click(screen.getByText("Rejected Campaigns"));

    expect(screen.getByTestId("rejected-gallery")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Notified Campaigns"));

    expect(screen.getByTestId("notified-gallery")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Expired Campaigns"));

    expect(screen.getByTestId("expired-gallery")).toBeInTheDocument();

    fireEvent.click(screen.getByText("My Approved Campaigns"));

    expect(screen.getByTestId("approved-gallery")).toBeInTheDocument();
  });

  it("opens the tab supplied through router state", () => {
    mocks.location = {
      key: "location-rejected",
      state: {
        tab: "rejected",
      },
    };

    setup();

    expect(screen.getByTestId("rejected-gallery")).toBeInTheDocument();

    expect(screen.queryByTestId("approval-gallery")).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Approve
  // ----------------------------------------------------------

  it("approves a campaign", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve CMP-001",
      }),
    );

    await waitFor(() => {
      // the points as seen on its card: none of its own yet (0)
      expect(mocks.approve).toHaveBeenCalledWith("CMP-001", "", { pointsVersion: 0 });
    });

    expect(mocks.approve).toHaveBeenCalledTimes(1);
  });

  it("does not send another action while one is pending", () => {
    mocks.pendingAction = "CMP-002";

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve CMP-001",
      }),
    );

    expect(mocks.approve).not.toHaveBeenCalled();
  });

  // ----------------------------------------------------------
  // Notification
  // ----------------------------------------------------------

  it("opens and submits the notification modal", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Notify CMP-001",
      }),
    );

    expect(
      screen.getByRole("dialog", {
        name: "Notify for changes",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Notify Payroll Campaign")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Submit notification",
      }),
    );

    await waitFor(() => {
      expect(mocks.notify).toHaveBeenCalledWith(
        "CMP-001",
        "Please update the campaign.",
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", {
          name: "Notify for changes",
        }),
      ).not.toBeInTheDocument();
    });
  });

  it("closes the notification modal", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Notify CMP-001",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Close notification",
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: "Notify for changes",
      }),
    ).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Reject
  // ----------------------------------------------------------

  it("opens the reject confirmation", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject CMP-001",
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /reject this campaign/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/the creator sees this/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^reject$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    ).toBeInTheDocument();
  });

  it("requires a reason before rejecting", () => {
    setup();

    // Open reject modal
    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject CMP-001",
      }),
    );

    // Click Reject without entering a reason
    fireEvent.click(
      screen.getByRole("button", {
        name: /^reject$/i,
      }),
    );

    // The same error is rendered in the modal
    // and in the page-level error banner.
    const errors = screen.getAllByText("Give a reason: the creator sees it.");

    expect(errors.length).toBeGreaterThan(0);

    // Reject API must not be called
    expect(mocks.reject).not.toHaveBeenCalled();
  });

  it("rejects a campaign with the entered reason", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject CMP-001",
      }),
    );

    fireEvent.change(screen.getByPlaceholderText(/the creator sees this/i), {
      target: {
        value: "The campaign dates are incorrect.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^reject$/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.reject).toHaveBeenCalledWith(
        "CMP-001",
        "The campaign dates are incorrect.",
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", {
          name: /reject this campaign/i,
        }),
      ).not.toBeInTheDocument();
    });
  });

  it("closes the reject confirmation", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject CMP-001",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(
      screen.queryByRole("heading", {
        name: /reject this campaign/i,
      }),
    ).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Action errors
  // ----------------------------------------------------------

  it("shows an approval error", async () => {
    mocks.approve.mockRejectedValue(new Error("Approval failed"));

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve CMP-001",
      }),
    );

    expect(await screen.findByText("Approval failed")).toBeInTheDocument();
  });

  it("shows approval validation problems", async () => {
    mocks.approve.mockRejectedValue({
      message: "Campaign is not ready to approve",
      problems: ["Landing page is missing", "Training path is missing"],
    });

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve CMP-001",
      }),
    );

    expect(
      await screen.findByText(
        /landing page is missing; training path is missing/i,
      ),
    ).toBeInTheDocument();

    expect(screen.getByText(/reject with notification/i)).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Loading and page errors
  // ----------------------------------------------------------

  it("shows the initial loading state", () => {
    mocks.campaigns = [];
    mocks.loading = true;

    setup();

    expect(screen.getByTestId("page-loading")).toBeInTheDocument();

    expect(screen.getByText("Loading campaigns…")).toBeInTheDocument();
  });

  it("shows the campaign loading error and retries", () => {
    mocks.campaigns = [];
    mocks.error = new Error("Network unavailable");

    setup();

    expect(
      screen.getByText(/could not load campaigns: network unavailable/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /retry/i,
      }),
    );

    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  // ----------------------------------------------------------
  // Creator actions
  // ----------------------------------------------------------

  it("deletes a rejected campaign", async () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator1@vodafone.com",
    };

    setup();

    fireEvent.click(screen.getByText("Rejected Campaigns"));

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete rejected CMP-001",
      }),
    );

    await waitFor(() => {
      expect(mocks.remove).toHaveBeenCalledWith("CMP-001");
    });
  });

  it("copies a rejected campaign and opens it in the wizard", async () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator1@vodafone.com",
    };

    setup();

    fireEvent.click(screen.getByText("Rejected Campaigns"));

    fireEvent.click(
      screen.getByRole("button", {
        name: "Copy rejected CMP-001",
      }),
    );

    await waitFor(() => {
      expect(mocks.campaignGet).toHaveBeenCalledWith("CMP-001");
    });

    expect(mocks.campaignCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: "CMP-001",
        copiedBy: "creator1@vodafone.com",
      }),
    );

    await waitFor(() => {
      expect(mocks.openCampaignDraft).toHaveBeenCalledWith("CMP-COPY-001");
    });

    expect(mocks.navigate).toHaveBeenCalledWith("/campaign-wizard/step-2", {
      state: {
        inWizard: true,
      },
    });
  });

  it("opens a notified campaign in the wizard", () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator1@vodafone.com",
    };

    setup();

    fireEvent.click(screen.getByText("Notified Campaigns"));

    fireEvent.click(
      screen.getByRole("button", {
        name: "Edit notified CMP-001",
      }),
    );

    expect(mocks.openCampaignDraft).toHaveBeenCalledWith("CMP-001");

    expect(mocks.navigate).toHaveBeenCalledWith("/campaign-wizard/step-3", {
      state: {
        inWizard: true,
      },
    });
  });

  it("reschedules an expired campaign and opens it in the wizard", async () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator1@vodafone.com",
    };

    setup();

    fireEvent.click(screen.getByText("Expired Campaigns"));

    fireEvent.click(
      screen.getByRole("button", {
        name: "Extend CMP-001",
      }),
    );

    await waitFor(() => {
      expect(mocks.reschedule).toHaveBeenCalledWith(
        "CMP-001",
        "2026-12-20T10:00:00Z",
      );
    });

    expect(mocks.openCampaignDraft).toHaveBeenCalledWith("CMP-001");

    expect(mocks.navigate).toHaveBeenCalledWith("/campaign-wizard/step-3", {
      state: {
        inWizard: true,
      },
    });
  });

  // ----------------------------------------------------------
  // Ratio
  // ----------------------------------------------------------

  it("calculates unique creator and approver counts", () => {
    setup();

    const ratioHeading = screen.getByRole("heading", {
      name: /total approvers to creators ratio/i,
    });

    const ratioCard = ratioHeading.parentElement;

    // Two unique creators.
    expect(ratioCard).toHaveTextContent("2");

    // Three unique approvers:
    // approver1, approver2, and manager.
    expect(ratioCard).toHaveTextContent("3");
  });

  // ----------------------------------------------------------
  // Dark mode
  // ----------------------------------------------------------

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(
      screen.getByRole("heading", {
        name: /requests & approvals/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByTestId("approval-gallery")).toBeInTheDocument();
  });
});
