import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import {
  beforeEach,
  afterEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import "@testing-library/jest-dom";

import AnnouncementHistory from "./AnnouncementHistory";
import { useUserType } from "../../../UserTypeContext/UserTypeContext";
import {
  toAnalyticsOutcome,
  useRollouts,
} from "../../../services/announcements";

// ============================================================
// HOISTED MOCKS
// ============================================================

const {
  mockNavigate,
  mockUseRollouts,
  mockReplaceRollout,
  mockOutcome,
  mockCancel,
  mockCurrentActor,
  mockToAnalyticsOutcome,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseRollouts: vi.fn(),
  mockReplaceRollout: vi.fn(),
  mockOutcome: vi.fn(),
  mockCancel: vi.fn(),
  mockCurrentActor: vi.fn(),
  mockToAnalyticsOutcome: vi.fn(),
}));

// ============================================================
// ROUTER MOCK
// ============================================================

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// ============================================================
// USER CONTEXT
// ============================================================

vi.mock("../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

// ============================================================
// ANNOUNCEMENT SERVICES
// ============================================================

vi.mock("../../../services/announcements", () => ({
  useRollouts: mockUseRollouts,
  toAnalyticsOutcome: mockToAnalyticsOutcome,
}));

// ============================================================
// API
// ============================================================

vi.mock("../../../services/api", () => ({
  api: {
    announcements: {
      outcome: mockOutcome,
      cancel: mockCancel,
    },
  },
}));

// ============================================================
// IDENTITY
// ============================================================

vi.mock("../../../services/identity", () => ({
  currentActor: mockCurrentActor,
}));

// ============================================================
// SHARED STYLES
// ============================================================

vi.mock("../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

// ============================================================
// PAGE LOADING
// ============================================================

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

// ============================================================
// TOAST
// ============================================================

vi.mock("../../../GlobalComponents/Toast", () => ({
  default: ({ message, title, type, onClose }) => (
    <div role="alert" data-type={type}>
      {title && <strong>{title}</strong>}
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// ============================================================
// DRAFT DIALOG
// ============================================================

vi.mock("../../../GlobalComponents/DraftDialog", () => ({
  default: ({
    open,
    title,
    body,
    detail,
    primaryLabel,
    secondaryLabel,
    onPrimary,
    onSecondary,
  }) => {
    if (!open) return null;

    return (
      <div role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <p>{body}</p>

        <div data-testid="draft-dialog-detail">{detail}</div>

        <button type="button" onClick={onPrimary}>
          {primaryLabel}
        </button>

        <button type="button" onClick={onSecondary}>
          {secondaryLabel}
        </button>
      </div>
    );
  },
}));

// ============================================================
// EMAIL PREVIEW MODAL - CORRECTED MOCK
// ============================================================

vi.mock(
  "../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal",
  () => ({
    default: ({
      open,
      onClose,
      html,
      title,
      subject,
      senderName,
      senderEmail,
      initialView,
      variant,
    }) =>
      open ? (
        <div
          role="dialog"
          aria-label="Email Body Preview"
          data-testid="email-preview-modal"
        >
          <h2>{title}</h2>

          <p data-testid="preview-subject">{subject}</p>

          <p data-testid="preview-sender-name">{senderName}</p>

          <p data-testid="preview-sender-email">{senderEmail}</p>

          <div data-testid="preview-html">{html}</div>

          <span data-testid="preview-view">{initialView}</span>

          <span data-testid="preview-variant">{variant}</span>

          <button type="button" onClick={onClose}>
            Close Email Preview
          </button>
        </div>
      ) : null,
  })
);

// ============================================================
// TAB CONFIG
// ============================================================

vi.mock("./Components/AnnouncementHostoryTabConstant", () => ({
  TAB_CONFIG: {
    ongoing: {
      title: "On Going Announcements",
      subtitle: "Announcements currently running",
      counterColor: "#16A34A",
      img: "ongoing.png",
    },

    scheduled: {
      title: "Scheduled Announcements",
      subtitle: "Announcements scheduled for later",
      counterColor: "#7C3AED",
      img: "scheduled.png",
    },

    historical: {
      title: "Historical Announcements",
      subtitle: "Announcements that have ended",
      counterColor: "#2563EB",
      img: "historical.png",
    },

    cancelled: {
      title: "Cancelled Announcements",
      subtitle: "Announcements that were cancelled",
      counterColor: "#E60000",
      img: "cancelled.png",
    },
  },
}));

// ============================================================
// ANNOUNCEMENT CARD
// ============================================================

vi.mock("./Components/AnnouncementGalleryCard", () => ({
  parseDate: (value) => new Date(value),

  default: ({
    camp,
    tab,
    actions,
    background,
    onDetails,
    onAnalytics,
  }) => (
    <article
      data-testid={`announcement-card-${camp.announcementId}`}
      data-tab={tab}
      data-background={background}
    >
      <h2>{camp.AnnouncementTitle}</h2>

      <span>{camp.announcementId}</span>
      <span>{camp.AnnouncementCreatedBy}</span>

      <div>{actions}</div>

      <button type="button" onClick={() => onDetails(camp)}>
        Details {camp.AnnouncementTitle}
      </button>

      {onAnalytics && (
        <button type="button" onClick={onAnalytics}>
          Analytics {camp.AnnouncementTitle}
        </button>
      )}
    </article>
  ),
}));

// ============================================================
// ANALYTICS MODAL
// ============================================================

vi.mock("./Components/ViewAnalyticsModal", () => ({
  default: ({
    announcement,
    outcome,
    note,
    ended,
    isDark,
    onClose,
  }) => (
    <div role="dialog" aria-label="Announcement analytics">
      <h2>Analytics Modal</h2>

      <span data-testid="analytics-announcement">
        {announcement.AnnouncementTitle}
      </span>

      <span data-testid="analytics-outcome">
        {outcome ? JSON.stringify(outcome) : "No outcome"}
      </span>

      <span data-testid="analytics-note">{note}</span>

      <span data-testid="analytics-ended">{String(ended)}</span>

      <span data-testid="analytics-theme">{String(isDark)}</span>

      <button type="button" onClick={onClose}>
        Close Analytics
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const NOW = new Date("2026-11-30T10:00:00.000Z").getTime();

const ongoingAnnouncement = {
  announcementId: "ANN-ONGOING-001",
  AnnouncementTitle: "Ongoing Security Announcement",
  AnnouncementDescription: "Current security awareness announcement.",
  AnnouncementCreatedBy: "Kartik Samantaray",
  AnnouncementCreatorEmail: "creator@vodafone.com",
  AnnouncementStatus: "Published",
  AnnouncementReasonForCancel: "NA",
  AnnouncementCreationDate: "2026-11-01T09:00:00.000Z",
  AnnouncementLastModified: "2026-11-29T09:00:00.000Z",
  AnnouncementStartTime: "2026-11-29T09:00:00.000Z",
  AnnouncementEndTime: "2026-12-05T18:00:00.000Z",
  startMs: NOW - 24 * 60 * 60 * 1000,
  endMs: NOW + 5 * 24 * 60 * 60 * 1000,
  AnnouncementStartType: "Scheduled",
  AnnouncementRecipientGroupType: "Distribution List",
  AnnouncementSenderName: "Security Team",
  AnnouncementSenderEmailID: "security@vodafone.com",
  AnnouncementEmailSubject: "Security Awareness Notification",
  AnnouncementEmailBody: `
    <p>Hello {{userName}}</p>
    <a href="{{phishLink}}">Start Training</a>
  `,
  AnnouncementTemplateID: "TPL-001",
  AnnouncementUserListID: "LIST-001",
  AnnouncementTrainingPathID: "TP-001",
};

const secondOngoingAnnouncement = {
  ...ongoingAnnouncement,
  announcementId: "ANN-ONGOING-002",
  AnnouncementTitle: "Second Ongoing Announcement",
  AnnouncementCreatedBy: "Another Creator",
  AnnouncementCreationDate: "2026-11-10T09:00:00.000Z",
  AnnouncementLastModified: "2026-11-30T08:00:00.000Z",
  AnnouncementEndTime: "2026-12-02T18:00:00.000Z",
  startMs: NOW - 2 * 24 * 60 * 60 * 1000,
  endMs: NOW + 2 * 24 * 60 * 60 * 1000,
};

const scheduledAnnouncement = {
  ...ongoingAnnouncement,
  announcementId: "ANN-SCHEDULED-001",
  AnnouncementTitle: "Scheduled Password Announcement",
  AnnouncementStartTime: "2026-12-10T09:00:00.000Z",
  AnnouncementEndTime: "2026-12-20T18:00:00.000Z",
  startMs: NOW + 10 * 24 * 60 * 60 * 1000,
  endMs: NOW + 20 * 24 * 60 * 60 * 1000,
};

const historicalAnnouncement = {
  ...ongoingAnnouncement,
  announcementId: "ANN-HISTORICAL-001",
  AnnouncementTitle: "Historical Policy Announcement",
  AnnouncementStartTime: "2026-10-01T09:00:00.000Z",
  AnnouncementEndTime: "2026-10-20T18:00:00.000Z",
  startMs: NOW - 60 * 24 * 60 * 60 * 1000,
  endMs: NOW - 40 * 24 * 60 * 60 * 1000,
};

const cancelledAnnouncement = {
  ...ongoingAnnouncement,
  announcementId: "ANN-CANCELLED-001",
  AnnouncementTitle: "Cancelled Training Announcement",
  AnnouncementStatus: "Cancelled",
  AnnouncementReasonForCancel: "Campaign priorities changed.",
};

const cancelledByReasonAnnouncement = {
  ...ongoingAnnouncement,
  announcementId: "ANN-CANCELLED-002",
  AnnouncementTitle: "Cancelled By Reason Announcement",
  AnnouncementReasonForCancel: "Incorrect recipient group",
};

const pendingAnnouncement = {
  ...ongoingAnnouncement,
  announcementId: "ANN-PENDING-001",
  AnnouncementTitle: "Pending Announcement",
  AnnouncementStatus: "Pending",
};

const allAnnouncements = [
  ongoingAnnouncement,
  secondOngoingAnnouncement,
  scheduledAnnouncement,
  historicalAnnouncement,
  cancelledAnnouncement,
  cancelledByReasonAnnouncement,
  pendingAnnouncement,
];

// ============================================================
// HELPERS
// ============================================================

const mockAdminUser = () => {
  useUserType.mockReturnValue({
    user: {
      email: "admin@vodafone.com",
      role: "Admin",
    },
    isDark: false,
  });
};

const mockManagerUser = () => {
  useUserType.mockReturnValue({
    user: {
      email: "manager@vodafone.com",
      role: "Campaign Manager",
    },
    isDark: false,
  });
};

const mockCreatorUser = () => {
  useUserType.mockReturnValue({
    user: {
      email: "creator@vodafone.com",
      role: "Campaign Creator",
    },
    isDark: false,
  });
};

const setRolloutState = ({
  items = allAnnouncements,
  loading = false,
  error = null,
} = {}) => {
  mockUseRollouts.mockReturnValue({
    items,
    loading,
    error,
    replace: mockReplaceRollout,
  });
};

const renderPage = (props = {}) =>
  render(<AnnouncementHistory {...props} />);

const openTab = (tabName) => {
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(tabName, "i"),
    })
  );
};

const openDetails = () => {
  fireEvent.click(
    screen.getByRole("button", {
      name: /details ongoing security announcement/i,
    })
  );
};

const openEmailPreview = () => {
  openDetails();

  fireEvent.click(
    screen.getByRole("button", {
      name: /preview email body/i,
    })
  );
};

// ============================================================
// TEST SUITE
// ============================================================

describe("AnnouncementHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    document.documentElement.classList.remove("dark");

    vi.spyOn(Date, "now").mockReturnValue(NOW);

    mockCurrentActor.mockReturnValue("creator@vodafone.com");

    mockToAnalyticsOutcome.mockImplementation((value) => ({
      delivered: value.deliveredCount,
      opened: value.openedCount,
    }));

    mockOutcome.mockResolvedValue({
      deliveredCount: 100,
      openedCount: 75,
    });

    mockCancel.mockResolvedValue({
      announcementId: "ANN-ONGOING-001",
      status: "Cancelled",
    });

    mockAdminUser();
    setRolloutState();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  test("renders the page heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /announcement template history/i,
      })
    ).toBeInTheDocument();
  });

  test("renders all history category tabs", () => {
    renderPage();

    expect(
      screen.getByText("On Going Announcements")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Scheduled Announcements")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Historical Announcements")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Cancelled Announcements")
    ).toBeInTheDocument();
  });

  test("navigates back to announcements", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      })
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  // ==========================================================
  // LOADING AND ERROR
  // ==========================================================

  test("shows loading state", () => {
    setRolloutState({
      items: [],
      loading: true,
    });

    renderPage();

    expect(
      screen.getByTestId("page-loading")
    ).toBeInTheDocument();
  });

  test("shows error state", () => {
    setRolloutState({
      items: [],
      error: new Error("Unable to load announcements"),
    });

    renderPage();

    expect(
      screen.getByText(/couldn't load the announcements/i)
    ).toBeInTheDocument();
  });

  test("shows empty state", () => {
    setRolloutState({
      items: [],
    });

    renderPage();

    expect(
      screen.getByText(
        /no on going announcements found matching criteria/i
      )
    ).toBeInTheDocument();
  });

  // ==========================================================
  // CATEGORIES
  // ==========================================================

  test("shows ongoing announcements", () => {
    renderPage();

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-001")
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-002")
    ).toBeInTheDocument();
  });

  test("shows scheduled announcements", () => {
    renderPage();

    openTab("Scheduled Announcements");

    expect(
      screen.getByTestId("announcement-card-ANN-SCHEDULED-001")
    ).toBeInTheDocument();
  });

  test("shows historical announcements", () => {
    renderPage();

    openTab("Historical Announcements");

    expect(
      screen.getByTestId("announcement-card-ANN-HISTORICAL-001")
    ).toBeInTheDocument();
  });

  test("shows cancelled announcements", () => {
    renderPage();

    openTab("Cancelled Announcements");

    expect(
      screen.getByTestId("announcement-card-ANN-CANCELLED-001")
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("announcement-card-ANN-CANCELLED-002")
    ).toBeInTheDocument();
  });

  test("excludes pending announcements", () => {
    renderPage();

    expect(
      screen.queryByText("Pending Announcement")
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // SEARCH
  // ==========================================================

  test("searches by announcement title", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText(
        "Search by Announcement ID or Name"
      ),
      {
        target: {
          value: "Second Ongoing",
        },
      }
    );

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-002")
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("announcement-card-ANN-ONGOING-001")
    ).not.toBeInTheDocument();
  });

  test("searches by announcement ID", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText(
        "Search by Announcement ID or Name"
      ),
      {
        target: {
          value: "ANN-ONGOING-001",
        },
      }
    );

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-001")
    ).toBeInTheDocument();
  });

  test("searches by creator", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText(
        "Search by Announcement ID or Name"
      ),
      {
        target: {
          value: "Another Creator",
        },
      }
    );

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-002")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // SORTING
  // ==========================================================

  test("opens sorting dropdown", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by: shortest expiring/i,
      })
    );

    expect(
      screen.getByRole("button", {
        name: /latest updated/i,
      })
    ).toBeInTheDocument();
  });

  test("sorts by latest updated", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by: shortest expiring/i,
      })
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /latest updated/i,
      })
    );

    const cards = screen.getAllByTestId(/announcement-card-/i);

    expect(cards[0]).toHaveAttribute(
      "data-testid",
      "announcement-card-ANN-ONGOING-002"
    );
  });

  // ==========================================================
  // DETAILS MODAL
  // ==========================================================

  test("opens announcement details modal", () => {
    renderPage();

    openDetails();

    expect(
      screen.getByText("Email Dispatch Details & Payloads")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Security Awareness Notification")
    ).toBeInTheDocument();
  });

  test("closes announcement details modal", () => {
    renderPage();

    openDetails();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^close$/i,
      })
    );

    expect(
      screen.queryByText("Email Dispatch Details & Payloads")
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // EMAIL PREVIEW - FIXED
  // ==========================================================

  test("opens simulated email preview", () => {
    renderPage();

    openEmailPreview();

    expect(
      screen.getByTestId("email-preview-modal")
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: "Email Body Preview",
      })
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("preview-subject")
    ).toHaveTextContent("Security Awareness Notification");

    expect(
      screen.getByTestId("preview-sender-name")
    ).toHaveTextContent("Security Team");

    expect(
      screen.getByTestId("preview-sender-email")
    ).toHaveTextContent("security@vodafone.com");

    expect(
      screen.getByTestId("preview-html")
    ).toHaveTextContent("Hello {{userName}}");

    expect(
      screen.getByTestId("preview-view")
    ).toHaveTextContent("pane");
  });

  test("closes simulated email preview", () => {
    renderPage();

    openEmailPreview();

    expect(
      screen.getByTestId("email-preview-modal")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close email preview/i,
      })
    );

    expect(
      screen.queryByTestId("email-preview-modal")
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // ANALYTICS
  // ==========================================================

  test("loads analytics", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics ongoing security announcement/i,
      })
    );

    await waitFor(() => {
      expect(mockOutcome).toHaveBeenCalledWith(
        "ANN-ONGOING-001",
        "creator@vodafone.com",
        "Admin"
      );
    });

    await waitFor(() => {
      expect(
        screen.getByTestId("analytics-outcome")
      ).toHaveTextContent('"delivered":100');
    });
  });

  test("shows analytics error", async () => {
    mockOutcome.mockRejectedValueOnce(
      new Error("Analytics unavailable")
    );

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics ongoing security announcement/i,
      })
    );

    await waitFor(() => {
      expect(
        screen.getByTestId("analytics-note")
      ).toHaveTextContent("Analytics unavailable");
    });
  });

  test("closes analytics modal", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics ongoing security announcement/i,
      })
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close analytics/i,
      })
    );

    expect(
      screen.queryByRole("dialog", {
        name: /announcement analytics/i,
      })
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // CANCELLATION
  // ==========================================================

  test("shows Cancel for Admin", () => {
    renderPage();

    expect(
      screen.getAllByRole("button", {
        name: /^cancel$/i,
      }).length
    ).toBeGreaterThan(0);
  });

  test("shows Cancel for Campaign Manager", () => {
    mockManagerUser();

    renderPage();

    expect(
      screen.getAllByRole("button", {
        name: /^cancel$/i,
      }).length
    ).toBeGreaterThan(0);
  });

  test("shows Cancel for creator", () => {
    mockCreatorUser();

    renderPage();

    const card = screen.getByTestId(
      "announcement-card-ANN-ONGOING-001"
    );

    expect(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      })
    ).toBeInTheDocument();
  });

  test("does not show Cancel for different creator", () => {
    useUserType.mockReturnValue({
      user: {
        email: "different.creator@vodafone.com",
        role: "Campaign Creator",
      },
      isDark: false,
    });

    mockCurrentActor.mockReturnValue(
      "different.creator@vodafone.com"
    );

    renderPage();

    expect(
      screen.queryAllByRole("button", {
        name: /^cancel$/i,
      })
    ).toHaveLength(0);
  });

  test("opens cancellation dialog", () => {
    renderPage();

    const card = screen.getByTestId(
      "announcement-card-ANN-ONGOING-001"
    );

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      })
    );

    expect(
      screen.getByRole("dialog", {
        name: /cancel this announcement/i,
      })
    ).toBeInTheDocument();
  });

  test("requires cancellation reason", () => {
    renderPage();

    const card = screen.getByTestId(
      "announcement-card-ANN-ONGOING-001"
    );

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      })
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
      })
    );

    expect(
      screen.getByText(
        "Please give a reason; it shows on the Cancelled tab."
      )
    ).toBeInTheDocument();
  });

  test("cancels announcement successfully", async () => {
    renderPage();

    const card = screen.getByTestId(
      "announcement-card-ANN-ONGOING-001"
    );

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      })
    );

    fireEvent.change(
      screen.getByPlaceholderText(
        "Shown on the Cancelled tab"
      ),
      {
        target: {
          value: "Campaign no longer required",
        },
      }
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
      })
    );

    await waitFor(() => {
      expect(mockCancel).toHaveBeenCalled();
    });

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent("Announcement cancelled");
  });

  test("shows cancellation error", async () => {
    mockCancel.mockRejectedValueOnce(
      new Error("Cancellation was refused")
    );

    renderPage();

    const card = screen.getByTestId(
      "announcement-card-ANN-ONGOING-001"
    );

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      })
    );

    fireEvent.change(
      screen.getByPlaceholderText(
        "Shown on the Cancelled tab"
      ),
      {
        target: {
          value: "Incorrect details",
        },
      }
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
      })
    );

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent("Cancellation was refused");
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  test("uses dark mode prop", () => {
    renderPage({ isDark: true });

    const card = screen.getByTestId(
      "announcement-card-ANN-ONGOING-002"
    );

    expect(card).toHaveAttribute(
      "data-background",
      "#2E200C"
    );
  });

  test("renders with dark context", () => {
    useUserType.mockReturnValue({
      user: {
        email: "admin@vodafone.com",
        role: "Admin",
      },
      isDark: true,
    });

    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /announcement template history/i,
      })
    ).toBeInTheDocument();
  });
});