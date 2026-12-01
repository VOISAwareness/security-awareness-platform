import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import AnnouncementRequestsApprovals from "./AnnouncementRequestsApprovals";
import { useUserType } from "../../../UserTypeContext/UserTypeContext";

const {
  mockNavigate,
  mockList,
  mockDecide,
  mockUpdate,
  mockCurrentActor,
  mockDraftFromRollout,
  mockFromRollout,
  mockCanApprove,
  mockNorm,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),

  mockList: vi.fn(),

  mockDecide: vi.fn(),

  mockUpdate: vi.fn(),

  mockCurrentActor: vi.fn(),

  mockDraftFromRollout: vi.fn(),

  mockFromRollout: vi.fn(),

  mockCanApprove: vi.fn(),

  mockNorm: vi.fn(),
}));

/* =========================================================
   ROUTER MOCK
========================================================= */

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,

    useNavigate: () => mockNavigate,
  };
});

/* =========================================================
   USER CONTEXT MOCK
========================================================= */

vi.mock("../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

/* =========================================================
   API MOCK
========================================================= */

vi.mock("../../../services/api", () => ({
  api: {
    announcements: {
      list: mockList,
      decide: mockDecide,
      update: mockUpdate,
    },
  },
}));

/* =========================================================
   IDENTITY MOCK
========================================================= */

vi.mock("../../../services/identity", () => ({
  currentActor: mockCurrentActor,
}));

/* =========================================================
   ANNOUNCEMENT HELPERS MOCK
========================================================= */

vi.mock("../../../services/announcements", () => ({
  fromRollout: mockFromRollout,

  draftFromRollout: mockDraftFromRollout,
}));

/* =========================================================
   LOCAL HELPERS MOCK
========================================================= */

vi.mock("./Components/announcementHelpers", () => ({
  canApprove: mockCanApprove,

  norm: mockNorm,
}));

/* =========================================================
   PAGE LOADING MOCK
========================================================= */

vi.mock("../../../GlobalComponents/PageLoading", () => ({
  default: ({ show, isDark }) => (
    <div
      data-testid="page-loading"
      data-show={String(show)}
      data-dark={String(isDark)}
    >
      Loading announcements
    </div>
  ),
}));

/* =========================================================
   TOAST MOCK
========================================================= */

vi.mock("../../../GlobalComponents/Toast", () => ({
  default: ({ message, type, title, onClose }) => (
    <div role="alert" data-type={type}>
      {title && <strong>{title}</strong>}

      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

/* =========================================================
   GALLERY MOCKS

   These mocks expose the callbacks passed by the parent.
========================================================= */

vi.mock("./Components/ApprovalQueueGallery", () => ({
  default: ({ announcements, isDark, onApprove, onReject, onNotify }) => (
    <section data-testid="approval-queue-gallery">
      <h2>Approval Queue Gallery</h2>

      <div data-testid="approval-gallery-theme">{String(isDark)}</div>

      {announcements.map((announcement) => (
        <article
          key={announcement.announcementId}
          data-testid={`approval-${announcement.announcementId}`}
        >
          <span>{announcement.AnnouncementTitle}</span>

          <button type="button" onClick={() => onApprove(announcement)}>
            Approve {announcement.AnnouncementTitle}
          </button>

          <button type="button" onClick={() => onReject(announcement)}>
            Reject {announcement.AnnouncementTitle}
          </button>

          <button type="button" onClick={() => onNotify(announcement)}>
            Notify {announcement.AnnouncementTitle}
          </button>
        </article>
      ))}
    </section>
  ),
}));

vi.mock("./Components/RequestedQueueGallery", () => ({
  default: ({ announcements, userEmail }) => (
    <section data-testid="requested-queue-gallery">
      <h2>Requested Queue Gallery</h2>

      <div data-testid="requested-user-email">{userEmail}</div>

      {announcements.map((announcement) => (
        <div key={announcement.announcementId}>
          {announcement.AnnouncementTitle}
        </div>
      ))}
    </section>
  ),
}));

vi.mock("./Components/RejectedPathsGallery", () => ({
  default: ({
    announcements,
    userEmail,
    isManager,
    onEdit,
    onSendForApproval,
  }) => (
    <section data-testid="rejected-gallery">
      <h2>Rejected Announcements Gallery</h2>

      <div data-testid="rejected-user-email">{userEmail}</div>

      <div data-testid="rejected-is-manager">{String(isManager)}</div>

      {announcements.map((announcement) => (
        <article key={announcement.announcementId}>
          <span>{announcement.AnnouncementTitle}</span>

          <button type="button" onClick={() => onEdit(announcement)}>
            Edit {announcement.AnnouncementTitle}
          </button>

          <button type="button" onClick={() => onSendForApproval(announcement)}>
            Resend {announcement.AnnouncementTitle}
          </button>
        </article>
      ))}
    </section>
  ),
}));

vi.mock("./Components/ApprovedPathsGallery", () => ({
  default: ({ announcements, userEmail, isManager }) => (
    <section data-testid="approved-gallery">
      <h2>Approved Announcements Gallery</h2>

      <div data-testid="approved-user-email">{userEmail}</div>

      <div data-testid="approved-is-manager">{String(isManager)}</div>

      {announcements.map((announcement) => (
        <div key={announcement.announcementId}>
          {announcement.AnnouncementTitle}
        </div>
      ))}
    </section>
  ),
}));

/* =========================================================
   NOTIFY WINDOW MOCK
========================================================= */

vi.mock("./Components/NotifyForChangeWindow", () => ({
  default: ({ isOpen, announcement, onClose, onSubmit }) => {
    if (!isOpen) {
      return <div data-testid="notify-window-closed" />;
    }

    return (
      <div role="dialog" aria-label="Notify for changes">
        <span>{announcement?.AnnouncementTitle}</span>

        <button
          type="button"
          onClick={() =>
            onSubmit(announcement, "Please update the announcement content.")
          }
        >
          Submit Change Request
        </button>

        <button type="button" onClick={onClose}>
          Close Change Window
        </button>
      </div>
    );
  },
}));

/* =========================================================
   ASSET MOCKS
========================================================= */

vi.mock("@/assets/RequestAndApprovalsAssets/ApprovalQueueImage.png", () => ({
  default: "approval-queue.png",
}));

vi.mock("@/assets/RequestAndApprovalsAssets/RequestQueueImage.png", () => ({
  default: "request-queue.png",
}));

vi.mock(
  "@/assets/RequestAndApprovalsAssets/RejectedCampaignsImage.png",
  () => ({
    default: "rejected.png",
  }),
);

vi.mock(
  "@/assets/RequestAndApprovalsAssets/MyApprovedCampaignsImage.png",
  () => ({
    default: "approved.png",
  }),
);

/* =========================================================
   LOCAL STORAGE MOCK
========================================================= */

const localStorageMock = (() => {
  let store = {};

  return {
    getItem: vi.fn((key) => {
      return Object.prototype.hasOwnProperty.call(store, key)
        ? store[key]
        : null;
    }),

    setItem: vi.fn((key, value) => {
      store[key] = String(value);
    }),

    removeItem: vi.fn((key) => {
      delete store[key];
    }),

    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", {
  value: localStorageMock,
  configurable: true,
});

/* =========================================================
   TEST DATA
========================================================= */

const apiRows = [
  {
    announcementId: "ROLLOUT-001",

    announcementScenarioId: "ANN-001",

    announcementTitle: "Password Awareness Rollout",

    announcementCreatedBy: "creator@vodafone.com",

    status: "PENDING",
  },

  {
    announcementId: "ROLLOUT-002",

    announcementScenarioId: "ANN-002",

    announcementTitle: "Phishing Awareness Rollout",

    announcementCreatedBy: "other.creator@vodafone.com",

    status: "REJECTED",
  },
];

const galleryItems = [
  {
    announcementId: "ROLLOUT-001",

    AnnouncementTitle: "Password Awareness Rollout",

    AnnouncementCreatedBy: "creator@vodafone.com",

    AnnouncementStatus: "PENDING",
  },

  {
    announcementId: "ROLLOUT-002",

    AnnouncementTitle: "Phishing Awareness Rollout",

    AnnouncementCreatedBy: "other.creator@vodafone.com",

    AnnouncementStatus: "REJECTED",
  },
];

const approvedApiRow = {
  ...apiRows[0],
  status: "APPROVED",
};

const approvedGalleryItem = {
  ...galleryItems[0],
  AnnouncementStatus: "APPROVED",
};

const rejectedApiRow = {
  ...apiRows[0],
  status: "REJECTED",
};

const rejectedGalleryItem = {
  ...galleryItems[0],
  AnnouncementStatus: "REJECTED",
};

const actorData = {
  email: "manager@vodafone.com",
  name: "Campaign Manager",
};

/* =========================================================
   USER HELPERS
========================================================= */

const mockManagerUser = () => {
  useUserType.mockReturnValue({
    user: {
      email: "manager@vodafone.com",
      role: "Campaign Manager",
    },

    isDark: false,
  });

  mockCanApprove.mockReturnValue(true);
};

const mockAdminUser = () => {
  useUserType.mockReturnValue({
    user: {
      email: "admin@vodafone.com",
      role: "Admin",
    },

    isDark: false,
  });

  mockCanApprove.mockReturnValue(true);
};

const mockCreatorUser = () => {
  useUserType.mockReturnValue({
    user: {
      email: "creator@vodafone.com",
      role: "Campaign Creator",
    },

    isDark: false,
  });

  mockCanApprove.mockReturnValue(false);
};

/* =========================================================
   RENDER HELPERS
========================================================= */

const renderPage = (props = {}) => {
  return render(<AnnouncementRequestsApprovals {...props} />);
};

const waitForReady = async () => {
  await waitFor(() => {
    expect(screen.queryByTestId("page-loading")).not.toBeInTheDocument();
  });
};

const renderManagerPage = async (props = {}) => {
  mockManagerUser();

  const result = renderPage(props);

  await waitForReady();

  return result;
};

const renderCreatorPage = async (props = {}) => {
  mockCreatorUser();

  const result = renderPage(props);

  await waitForReady();

  return result;
};

/* =========================================================
   TEST SUITE
========================================================= */

describe("AnnouncementRequestsApprovals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    document.documentElement.classList.remove("dark");

    mockCurrentActor.mockReturnValue(actorData);

    mockNorm.mockImplementation((value) =>
      String(value || "")
        .trim()
        .toLowerCase(),
    );

    mockFromRollout.mockImplementation((row) => {
      if (row.announcementId === "ROLLOUT-001") {
        return row.status === "APPROVED"
          ? approvedGalleryItem
          : row.status === "REJECTED"
            ? rejectedGalleryItem
            : galleryItems[0];
      }

      return galleryItems[1];
    });

    mockDraftFromRollout.mockImplementation((row) => ({
      announcementId: row.announcementId,

      announcementScenarioId: row.announcementScenarioId,

      announcementCampaignTitle: row.announcementTitle,
    }));

    mockList.mockResolvedValue(apiRows);

    mockDecide.mockResolvedValue(approvedApiRow);

    mockUpdate.mockResolvedValue(apiRows[0]);

    mockManagerUser();
  });

  /* =====================================================
       INITIAL RENDERING AND LOADING
    ===================================================== */

  test("renders the page heading", async () => {
    await renderManagerPage();

    expect(
      screen.getByRole("heading", {
        level: 1,

        name: /announcement requests and approvals/i,
      }),
    ).toBeInTheDocument();
  });

  test("shows loading state while announcements are loading", () => {
    mockList.mockImplementation(() => new Promise(() => {}));

    mockManagerUser();

    renderPage();

    expect(screen.getByTestId("page-loading")).toBeInTheDocument();

    expect(screen.getByText("Loading announcements")).toBeInTheDocument();
  });

  test("loads rollout announcements from the API", async () => {
    await renderManagerPage();

    expect(mockList).toHaveBeenCalledTimes(1);

    expect(mockList).toHaveBeenCalledWith("ROLLOUT");

    expect(mockFromRollout).toHaveBeenCalledWith(apiRows[0], {
      emails: true,
    });

    expect(screen.getByText("Password Awareness Rollout")).toBeInTheDocument();
  });

  test("shows failure message when loading announcements fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockList.mockRejectedValueOnce(new Error("Network unavailable"));

    mockManagerUser();

    renderPage();

    expect(
      await screen.findByText(/couldn't load the announcements/i),
    ).toBeInTheDocument();

    expect(screen.queryByTestId("page-loading")).not.toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  test("handles non-array API response as an empty list", async () => {
    mockList.mockResolvedValueOnce(null);

    await renderManagerPage();

    expect(screen.getByTestId("approval-queue-gallery")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Awareness Rollout"),
    ).not.toBeInTheDocument();
  });

  /* =====================================================
       HEADER NAVIGATION
    ===================================================== */

  test("navigates back to announcements", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to announcement/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  /* =====================================================
       ROLE-BASED QUEUE
    ===================================================== */

  test("shows My Approvals and ApprovalQueueGallery for a manager", async () => {
    await renderManagerPage();

    expect(screen.getByText("My Approvals")).toBeInTheDocument();

    expect(screen.getByTestId("approval-queue-gallery")).toBeInTheDocument();

    expect(
      screen.queryByTestId("requested-queue-gallery"),
    ).not.toBeInTheDocument();
  });

  test("shows My Requests and RequestedQueueGallery for a creator", async () => {
    await renderCreatorPage();

    expect(screen.getByText("My Requests")).toBeInTheDocument();

    expect(screen.getByTestId("requested-queue-gallery")).toBeInTheDocument();

    expect(
      screen.queryByTestId("approval-queue-gallery"),
    ).not.toBeInTheDocument();

    expect(screen.getByTestId("requested-user-email")).toHaveTextContent(
      "creator@vodafone.com",
    );
  });

  test("uses alternate email field from user context", async () => {
    useUserType.mockReturnValue({
      user: {
        UserEMailID: "Alternate.User@Vodafone.com",

        role: "Campaign Creator",
      },

      isDark: false,
    });

    mockCanApprove.mockReturnValue(false);

    renderPage();

    await waitForReady();

    expect(screen.getByTestId("requested-user-email")).toHaveTextContent(
      "alternate.user@vodafone.com",
    );
  });

  /* =====================================================
       TAB SWITCHING
    ===================================================== */

  test("opens rejected announcements using mouse click", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /rejected announcements/i,
      }),
    );

    expect(screen.getByTestId("rejected-gallery")).toBeInTheDocument();

    expect(screen.getByTestId("rejected-is-manager")).toHaveTextContent("true");
  });

  test("opens approved announcements using Enter key", async () => {
    await renderManagerPage();

    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /my approved announcements/i,
      }),
      {
        key: "Enter",
      },
    );

    expect(screen.getByTestId("approved-gallery")).toBeInTheDocument();
  });

  test("opens approved announcements using Space key", async () => {
    await renderCreatorPage();

    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /my approved announcements/i,
      }),
      {
        key: " ",
      },
    );

    expect(screen.getByTestId("approved-gallery")).toBeInTheDocument();

    expect(screen.getByTestId("approved-is-manager")).toHaveTextContent(
      "false",
    );
  });

  /* =====================================================
       APPROVE ACTION
    ===================================================== */

  test("approves an announcement as Campaign Manager", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /approve password awareness rollout/i,
      }),
    );

    await waitFor(() => {
      expect(mockDecide).toHaveBeenCalledWith(
        "ROLLOUT-001",
        actorData,
        "approve",
        "",
        "Campaign Manager",
      );
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"Password Awareness Rollout" approved and published.',
    );
  });

  test("approves an announcement as Admin", async () => {
    mockAdminUser();

    renderPage();

    await waitForReady();

    fireEvent.click(
      screen.getByRole("button", {
        name: /approve password awareness rollout/i,
      }),
    );

    await waitFor(() => {
      expect(mockDecide).toHaveBeenCalledWith(
        "ROLLOUT-001",
        actorData,
        "approve",
        "",
        "Admin",
      );
    });
  });

  test("shows error Toast when approve API fails", async () => {
    mockDecide.mockRejectedValueOnce(
      new Error("You cannot approve this rollout."),
    );

    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /approve password awareness rollout/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You cannot approve this rollout.",
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't do that");
  });

  /* =====================================================
       REJECT ACTION
    ===================================================== */

  test("opens reject dialog for a manager", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /reject password awareness rollout/i,
      }),
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /reject this campaign/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText("The creator sees this on the Rejected tab"),
    ).toBeInTheDocument();
  });

  test("requires a reason before rejecting", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /reject password awareness rollout/i,
      }),
    );

    fireEvent.click(withinDialogButton("Reject"));

    expect(
      screen.getByText("Please provide a reason so the creator knows why."),
    ).toBeInTheDocument();

    expect(mockDecide).not.toHaveBeenCalled();
  });

  test("rejects an announcement with a trimmed reason", async () => {
    mockDecide.mockResolvedValueOnce(rejectedApiRow);

    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /reject password awareness rollout/i,
      }),
    );

    fireEvent.change(
      screen.getByPlaceholderText("The creator sees this on the Rejected tab"),
      {
        target: {
          value: "  Please correct the sender details.  ",
        },
      },
    );

    fireEvent.click(withinDialogButton("Reject"));

    await waitFor(() => {
      expect(mockDecide).toHaveBeenCalledWith(
        "ROLLOUT-001",
        actorData,
        "reject",
        "Please correct the sender details.",
        "Campaign Manager",
      );
    });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"Password Awareness Rollout" has been rejected.',
    );
  });

  test("closes reject dialog using Go Back", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /reject password awareness rollout/i,
      }),
    );

    fireEvent.change(
      screen.getByPlaceholderText("The creator sees this on the Rejected tab"),
      {
        target: {
          value: "Temporary reason",
        },
      },
    );

    fireEvent.click(withinDialogButton("Go Back"));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    expect(mockDecide).not.toHaveBeenCalled();
  });

  /* =====================================================
       NOTIFY FOR CHANGES
    ===================================================== */

  test("opens Notify for Change window", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /notify password awareness rollout/i,
      }),
    );

    expect(
      screen.getByRole("dialog", {
        name: /notify for changes/i,
      }),
    ).toBeInTheDocument();
  });

  test("submits request for changes", async () => {
    mockDecide.mockResolvedValueOnce(rejectedApiRow);

    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /notify password awareness rollout/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /submit change request/i,
      }),
    );

    await waitFor(() => {
      expect(mockDecide).toHaveBeenCalledWith(
        "ROLLOUT-001",
        actorData,
        "reject",
        "Please update the announcement content.",
        "Campaign Manager",
      );
    });

    expect(
      screen.queryByRole("dialog", {
        name: /notify for changes/i,
      }),
    ).not.toBeInTheDocument();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"Password Awareness Rollout" sent back for changes.',
    );
  });

  test("closes Notify for Change window", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /notify password awareness rollout/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close change window/i,
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: /notify for changes/i,
      }),
    ).not.toBeInTheDocument();
  });

  /* =====================================================
       EDIT REJECTED ANNOUNCEMENT
    ===================================================== */

  test("stores rejected rollout draft and navigates to details for its creator", async () => {
    await renderCreatorPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /rejected announcements/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit password awareness rollout/i,
      }),
    );

    expect(mockDraftFromRollout).toHaveBeenCalledWith(apiRows[0]);

    expect(localStorage.setItem).toHaveBeenCalledWith(
      "voisshield_active_announcement_draft",
      JSON.stringify({
        announcementId: "ROLLOUT-001",

        announcementScenarioId: "ANN-001",

        announcementCampaignTitle: "Password Awareness Rollout",
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/details");
  });

  test("prevents a different creator from editing the rollout", async () => {
    useUserType.mockReturnValue({
      user: {
        email: "different.creator@vodafone.com",

        role: "Campaign Creator",
      },

      isDark: false,
    });

    mockCanApprove.mockReturnValue(false);

    renderPage();

    await waitForReady();

    fireEvent.click(
      screen.getByRole("button", {
        name: /rejected announcements/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit password awareness rollout/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Only the person who created it can change it.",
    );

    expect(localStorage.setItem).not.toHaveBeenCalled();

    expect(mockNavigate).not.toHaveBeenCalledWith("/announcements/details");
  });

  test("calls supplied onEdit callback instead of internal edit handler", async () => {
    const onEdit = vi.fn();

    await renderCreatorPage({
      onEdit,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /rejected announcements/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /edit password awareness rollout/i,
      }),
    );

    expect(onEdit).toHaveBeenCalledWith(galleryItems[0]);

    expect(mockNavigate).not.toHaveBeenCalledWith("/announcements/details");
  });

  /* =====================================================
       RESEND FOR APPROVAL
    ===================================================== */

  test("resends a rejected announcement for approval", async () => {
    await renderCreatorPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /rejected announcements/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /resend password awareness rollout/i,
      }),
    );

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith("ROLLOUT-001", {
        actor: actorData,
      });
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"Password Awareness Rollout" sent for approval.',
    );
  });

  test("shows API error when resend fails", async () => {
    mockUpdate.mockRejectedValueOnce(
      new Error("Unable to resend announcement."),
    );

    await renderCreatorPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /rejected announcements/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /resend password awareness rollout/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to resend announcement.",
    );
  });

  /* =====================================================
       TOAST
    ===================================================== */

  test("closes an action Toast", async () => {
    await renderManagerPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /approve password awareness rollout/i,
      }),
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  /* =====================================================
       THEME
    ===================================================== */

  test("uses isDark prop when explicitly supplied", async () => {
    mockManagerUser();

    renderPage({
      isDark: true,
    });

    await waitForReady();

    expect(screen.getByTestId("approval-gallery-theme")).toHaveTextContent(
      "true",
    );
  });

  test("renders successfully with dark theme from user context", async () => {
    useUserType.mockReturnValue({
      user: {
        email: "manager@vodafone.com",

        role: "Campaign Manager",
      },

      isDark: true,
    });

    mockCanApprove.mockReturnValue(true);

    renderPage();

    await waitForReady();

    expect(
      screen.getByRole("heading", {
        level: 1,

        name: /announcement requests and approvals/i,
      }),
    ).toBeInTheDocument();
  });
});

/* =========================================================
   DIALOG BUTTON HELPER

   Both the gallery and dialog can contain Reject buttons.
   This ensures the button is found only inside the open dialog.
========================================================= */

function withinDialogButton(buttonName) {
  const dialog = screen.getByRole("dialog");

  const buttons = dialog.querySelectorAll("button");

  return Array.from(buttons).find(
    (button) =>
      button.textContent.trim().toLowerCase() === buttonName.toLowerCase(),
  );
}
