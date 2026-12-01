import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { beforeEach, afterEach, describe, expect, test, vi } from "vitest";

import "@testing-library/jest-dom";

import AnnouncementHistory from "./AnnouncementHistory";

import { useUserType } from "../../../UserTypeContext/UserTypeContext";

import {
  toAnalyticsOutcome,
  useRollouts,
} from "../../../services/announcements";

import { api } from "../../../services/api";
import { currentActor } from "../../../services/identity";

/* =========================================================
   HOISTED MOCKS
========================================================= */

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
   ANNOUNCEMENT SERVICE MOCK
========================================================= */

vi.mock("../../../services/announcements", () => ({
  useRollouts: mockUseRollouts,

  toAnalyticsOutcome: mockToAnalyticsOutcome,
}));

/* =========================================================
   API MOCK
========================================================= */

vi.mock("../../../services/api", () => ({
  api: {
    announcements: {
      outcome: mockOutcome,

      cancel: mockCancel,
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
   PAGE SCALE MOCK
========================================================= */

vi.mock("../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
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

/* =========================================================
   DRAFT DIALOG MOCK
========================================================= */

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
    if (!open) {
      return null;
    }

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

/* =========================================================
   TAB CONFIG MOCK
========================================================= */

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

/* =========================================================
   ANNOUNCEMENT CARD MOCK
========================================================= */

vi.mock("./Components/AnnouncementGalleryCard", () => ({
  parseDate: (value) => new Date(value),

  default: ({ camp, tab, actions, background, onDetails, onAnalytics }) => (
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

/* =========================================================
   ANALYTICS MODAL MOCK
========================================================= */

vi.mock("./Components/ViewAnalyticsModal", () => ({
  default: ({ announcement, outcome, note, ended, isDark, onClose }) => (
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

/* =========================================================
   TEST DATES
========================================================= */

const NOW = new Date("2026-11-30T10:00:00.000Z").getTime();

/* =========================================================
   TEST DATA
========================================================= */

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
      <a href="{{phishLink}}">
        Start Training
      </a>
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

  AnnouncementStatus: "Published",

  AnnouncementStartTime: "2026-12-10T09:00:00.000Z",

  AnnouncementEndTime: "2026-12-20T18:00:00.000Z",

  startMs: NOW + 10 * 24 * 60 * 60 * 1000,

  endMs: NOW + 20 * 24 * 60 * 60 * 1000,
};

const historicalAnnouncement = {
  ...ongoingAnnouncement,

  announcementId: "ANN-HISTORICAL-001",

  AnnouncementTitle: "Historical Policy Announcement",

  AnnouncementStatus: "Published",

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

  AnnouncementStatus: "Published",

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

/* =========================================================
   USER HELPERS
========================================================= */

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

const mockDifferentCreator = () => {
  useUserType.mockReturnValue({
    user: {
      email: "different.creator@vodafone.com",

      role: "Campaign Creator",
    },

    isDark: false,
  });
};

/* =========================================================
   ROLLOUT HOOK HELPER
========================================================= */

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

/* =========================================================
   RENDER HELPER
========================================================= */

const renderPage = (props = {}) => {
  return render(<AnnouncementHistory {...props} />);
};

/* =========================================================
   TAB HELPER
========================================================= */

const openTab = (tabName) => {
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(tabName, "i"),
    }),
  );
};

/* =========================================================
   TEST SUITE
========================================================= */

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

  /* =====================================================
     BASIC RENDERING
  ===================================================== */

  test("renders the page heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,

        name: /announcement template history/i,
      }),
    ).toBeInTheDocument();
  });

  test("renders all history category tabs", () => {
    renderPage();

    expect(screen.getByText("On Going Announcements")).toBeInTheDocument();

    expect(screen.getByText("Scheduled Announcements")).toBeInTheDocument();

    expect(screen.getByText("Historical Announcements")).toBeInTheDocument();

    expect(screen.getByText("Cancelled Announcements")).toBeInTheDocument();
  });

  test("navigates back to announcements", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to announcement/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  /* =====================================================
     LOADING AND ERROR STATES
  ===================================================== */

  test("shows loading state", () => {
    setRolloutState({
      items: [],
      loading: true,
    });

    renderPage();

    expect(screen.getByTestId("page-loading")).toBeInTheDocument();

    expect(screen.getByText("Loading announcements")).toBeInTheDocument();
  });

  test("shows error state", () => {
    setRolloutState({
      items: [],
      error: new Error("Unable to load announcements"),
    });

    renderPage();

    expect(
      screen.getByText(/couldn't load the announcements/i),
    ).toBeInTheDocument();
  });

  test("shows empty state when category has no announcements", () => {
    setRolloutState({
      items: [],
    });

    renderPage();

    expect(
      screen.getByText(/no on going announcements found matching criteria/i),
    ).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  /* =====================================================
     ANNOUNCEMENT CATEGORIZATION
  ===================================================== */

  test("shows ongoing announcements on the default tab", () => {
    renderPage();

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-001"),
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-002"),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("announcement-card-ANN-SCHEDULED-001"),
    ).not.toBeInTheDocument();

    expect(screen.getByText("02")).toBeInTheDocument();
  });

  test("shows scheduled announcements", () => {
    renderPage();

    openTab("Scheduled Announcements");

    expect(
      screen.getByTestId("announcement-card-ANN-SCHEDULED-001"),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("announcement-card-ANN-ONGOING-001"),
    ).not.toBeInTheDocument();
  });

  test("shows historical announcements", () => {
    renderPage();

    openTab("Historical Announcements");

    expect(
      screen.getByTestId("announcement-card-ANN-HISTORICAL-001"),
    ).toBeInTheDocument();
  });

  test("shows cancelled announcements based on status or cancellation reason", () => {
    renderPage();

    openTab("Cancelled Announcements");

    expect(
      screen.getByTestId("announcement-card-ANN-CANCELLED-001"),
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("announcement-card-ANN-CANCELLED-002"),
    ).toBeInTheDocument();
  });

  test("does not show Pending announcements in history tabs", () => {
    renderPage();

    expect(screen.queryByText("Pending Announcement")).not.toBeInTheDocument();

    openTab("Scheduled Announcements");

    expect(screen.queryByText("Pending Announcement")).not.toBeInTheDocument();

    openTab("Historical Announcements");

    expect(screen.queryByText("Pending Announcement")).not.toBeInTheDocument();

    openTab("Cancelled Announcements");

    expect(screen.queryByText("Pending Announcement")).not.toBeInTheDocument();
  });

  test("supports tab switching using Enter key", () => {
    renderPage();

    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /scheduled announcements/i,
      }),
      {
        key: "Enter",
      },
    );

    expect(
      screen.getByTestId("announcement-card-ANN-SCHEDULED-001"),
    ).toBeInTheDocument();
  });

  test("supports tab switching using Space key", () => {
    renderPage();

    fireEvent.keyDown(
      screen.getByRole("button", {
        name: /historical announcements/i,
      }),
      {
        key: " ",
      },
    );

    expect(
      screen.getByTestId("announcement-card-ANN-HISTORICAL-001"),
    ).toBeInTheDocument();
  });

  /* =====================================================
     SEARCH
  ===================================================== */

  test("searches by announcement title", () => {
    renderPage();

    const searchInput = screen.getByPlaceholderText(
      "Search by Announcement ID or Name",
    );

    fireEvent.change(searchInput, {
      target: {
        value: "Second Ongoing",
      },
    });

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-002"),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("announcement-card-ANN-ONGOING-001"),
    ).not.toBeInTheDocument();

    expect(screen.getByText("01")).toBeInTheDocument();
  });

  test("searches by announcement ID", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText("Search by Announcement ID or Name"),
      {
        target: {
          value: "ANN-ONGOING-001",
        },
      },
    );

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-001"),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("announcement-card-ANN-ONGOING-002"),
    ).not.toBeInTheDocument();
  });

  test("searches by creator name", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText("Search by Announcement ID or Name"),
      {
        target: {
          value: "Another Creator",
        },
      },
    );

    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-002"),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("announcement-card-ANN-ONGOING-001"),
    ).not.toBeInTheDocument();
  });

  test("shows empty search result message", () => {
    renderPage();

    fireEvent.change(
      screen.getByPlaceholderText("Search by Announcement ID or Name"),
      {
        target: {
          value: "Unknown Announcement",
        },
      },
    );

    expect(
      screen.getByText(/no on going announcements found matching criteria/i),
    ).toBeInTheDocument();
  });

  /* =====================================================
     SORTING
  ===================================================== */

  test("opens the sort dropdown", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by: shortest expiring/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /latest updated/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /latest created date/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /oldest created date/i,
      }),
    ).toBeInTheDocument();
  });

  test("sorts ongoing announcements by latest updated date", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by: shortest expiring/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /latest updated/i,
      }),
    );

    const cards = screen.getAllByTestId(/announcement-card-/i);

    expect(cards[0]).toHaveAttribute(
      "data-testid",
      "announcement-card-ANN-ONGOING-002",
    );

    expect(cards[1]).toHaveAttribute(
      "data-testid",
      "announcement-card-ANN-ONGOING-001",
    );
  });

  test("sorts ongoing announcements by oldest created date", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sort by: shortest expiring/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /oldest created date/i,
      }),
    );

    const cards = screen.getAllByTestId(/announcement-card-/i);

    expect(cards[0]).toHaveAttribute(
      "data-testid",
      "announcement-card-ANN-ONGOING-001",
    );
  });

  /* =====================================================
     DETAILS MODAL
  ===================================================== */

  test("opens announcement details modal", () => {
    renderPage();

    // Open details modal
    fireEvent.click(
      screen.getByRole("button", {
        name: /details ongoing security announcement/i,
      }),
    );

    // Verify modal-specific content instead of the duplicated title
    expect(
      screen.getByText("Email Dispatch Details & Payloads"),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^close$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/current security awareness announcement/i),
    ).toBeInTheDocument();

    expect(screen.getByText("security@vodafone.com")).toBeInTheDocument();

    expect(
      screen.getByText("Security Awareness Notification"),
    ).toBeInTheDocument();

    expect(screen.getByText("TPL-001")).toBeInTheDocument();

    expect(screen.getByText("LIST-001")).toBeInTheDocument();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /preview email body/i,
      }),
    ).toBeInTheDocument();
  });

  test("closes announcement details modal", () => {
    renderPage();

    // Open details modal
    fireEvent.click(
      screen.getByRole("button", {
        name: /details ongoing security announcement/i,
      }),
    );

    // The modal has a unique Close button
    const closeButton = screen.getByRole("button", {
      name: /^close$/i,
    });

    expect(closeButton).toBeInTheDocument();

    // Close modal
    fireEvent.click(closeButton);

    // Modal-specific elements should disappear
    expect(
      screen.queryByRole("button", {
        name: /^close$/i,
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByText("Email Dispatch Details & Payloads"),
    ).not.toBeInTheDocument();

    // The announcement card itself should remain
    expect(
      screen.getByTestId("announcement-card-ANN-ONGOING-001"),
    ).toBeInTheDocument();
  });

  /* =====================================================
     EMAIL PREVIEW
  ===================================================== */

  test("opens simulated email preview", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /details ongoing security announcement/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /preview email body/i,
      }),
    );

    expect(
      screen.getByText("Simulated Email Payload Preview"),
    ).toBeInTheDocument();

    const iframe = screen.getByTitle("Email preview");

    expect(iframe).toBeInTheDocument();

    expect(iframe).toHaveAttribute("sandbox", "");

    expect(iframe.getAttribute("srcdoc")).toContain("Alex Morgan");

    expect(iframe.getAttribute("srcdoc")).toContain("#simulated-phish-link");
  });

  test("closes simulated email preview", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /details ongoing security announcement/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /preview email body/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close email preview/i,
      }),
    );

    expect(
      screen.queryByText("Simulated Email Payload Preview"),
    ).not.toBeInTheDocument();
  });

  /* =====================================================
     ANALYTICS
  ===================================================== */

  test("loads analytics for an ongoing announcement", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics ongoing security announcement/i,
      }),
    );

    expect(
      screen.getByRole("dialog", {
        name: /announcement analytics/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByTestId("analytics-note")).toHaveTextContent("Loading…");

    await waitFor(() => {
      expect(mockOutcome).toHaveBeenCalledWith(
        "ANN-ONGOING-001",
        "creator@vodafone.com",
        "Admin",
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId("analytics-outcome")).toHaveTextContent(
        '"delivered":100',
      );
    });

    expect(mockToAnalyticsOutcome).toHaveBeenCalledWith({
      deliveredCount: 100,
      openedCount: 75,
    });

    expect(screen.getByTestId("analytics-ended")).toHaveTextContent("false");
  });

  test("shows analytics error note when analytics API fails", async () => {
    mockOutcome.mockRejectedValueOnce(new Error("Analytics unavailable"));

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics ongoing security announcement/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("analytics-note")).toHaveTextContent(
        "Analytics unavailable",
      );
    });

    expect(screen.getByTestId("analytics-outcome")).toHaveTextContent(
      "No outcome",
    );
  });

  test("marks historical analytics as ended", async () => {
    renderPage();

    openTab("Historical Announcements");

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics historical policy announcement/i,
      }),
    );

    expect(screen.getByTestId("analytics-ended")).toHaveTextContent("true");
  });

  test("does not show analytics action for scheduled announcements", () => {
    renderPage();

    openTab("Scheduled Announcements");

    expect(
      screen.queryByRole("button", {
        name: /analytics scheduled password announcement/i,
      }),
    ).not.toBeInTheDocument();
  });

  test("closes analytics modal", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /analytics ongoing security announcement/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close analytics/i,
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: /announcement analytics/i,
      }),
    ).not.toBeInTheDocument();
  });

  /* =====================================================
     CANCELLATION PERMISSIONS
  ===================================================== */

  test("shows Cancel action for an Admin", () => {
    mockAdminUser();

    renderPage();

    expect(
      screen.getAllByRole("button", {
        name: /^cancel$/i,
      }).length,
    ).toBeGreaterThan(0);
  });

  test("shows Cancel action for a Campaign Manager", () => {
    mockManagerUser();

    renderPage();

    expect(
      screen.getAllByRole("button", {
        name: /^cancel$/i,
      }).length,
    ).toBeGreaterThan(0);
  });

  test("shows Cancel action to the announcement creator", () => {
    mockCreatorUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    expect(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    ).toBeInTheDocument();
  });

  test("does not show Cancel action to a different creator", () => {
    useUserType.mockReturnValue({
      user: {
        email: "different.creator@vodafone.com",
        role: "Campaign Creator",
      },

      isDark: false,
    });

    // IMPORTANT:
    // canCancel() uses currentActor(),
    // so this must also represent the different creator.
    mockCurrentActor.mockReturnValue("different.creator@vodafone.com");

    renderPage();

    expect(
      screen.queryAllByRole("button", {
        name: /^cancel$/i,
      }),
    ).toHaveLength(0);
  });

  test("does not show Cancel action on historical tab", () => {
    mockAdminUser();

    renderPage();

    openTab("Historical Announcements");

    expect(
      screen.queryByRole("button", {
        name: /^cancel$/i,
      }),
    ).not.toBeInTheDocument();
  });

  /* =====================================================
     CANCEL DIALOG
  ===================================================== */

  test("opens cancellation dialog", () => {
    mockAdminUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    expect(
      screen.getByRole("dialog", {
        name: /cancel this announcement/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText("Shown on the Cancelled tab"),
    ).toBeInTheDocument();
  });

  test("requires a cancellation reason", () => {
    mockAdminUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
      }),
    );

    expect(
      screen.getByText("Please give a reason; it shows on the Cancelled tab."),
    ).toBeInTheDocument();

    expect(mockCancel).not.toHaveBeenCalled();
  });

  test("closes cancellation dialog using Keep it", () => {
    mockAdminUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /keep it/i,
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: /cancel this announcement/i,
      }),
    ).not.toBeInTheDocument();

    expect(mockCancel).not.toHaveBeenCalled();
  });

  test("cancels an announcement with a trimmed reason", async () => {
    mockAdminUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    fireEvent.change(
      screen.getByPlaceholderText("Shown on the Cancelled tab"),
      {
        target: {
          value: "  Campaign is no longer required.  ",
        },
      },
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
      }),
    );

    await waitFor(() => {
      expect(mockCancel).toHaveBeenCalledWith(
        "ANN-ONGOING-001",
        "creator@vodafone.com",
        "Campaign is no longer required.",
        "Admin",
      );
    });

    expect(mockReplaceRollout).toHaveBeenCalledWith({
      announcementId: "ANN-ONGOING-001",

      status: "Cancelled",
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      '"Ongoing Security Announcement" was cancelled.',
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Announcement cancelled",
    );
  });

  test("shows error Toast when cancellation fails", async () => {
    mockCancel.mockRejectedValueOnce(new Error("Cancellation was refused"));

    mockAdminUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    fireEvent.change(
      screen.getByPlaceholderText("Shown on the Cancelled tab"),
      {
        target: {
          value: "Incorrect campaign details",
        },
      },
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cancellation was refused",
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't cancel the announcement",
    );

    expect(mockReplaceRollout).not.toHaveBeenCalled();
  });

  test("closes cancellation Toast", async () => {
    mockAdminUser();

    renderPage();

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-001");

    fireEvent.click(
      within(card).getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    fireEvent.change(
      screen.getByPlaceholderText("Shown on the Cancelled tab"),
      {
        target: {
          value: "Campaign no longer required",
        },
      },
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel announcement/i,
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

  test("uses explicitly supplied dark-mode prop", () => {
    renderPage({
      isDark: true,
    });

    const card = screen.getByTestId("announcement-card-ANN-ONGOING-002");

    expect(card).toHaveAttribute("data-background", "#2E200C");
  });

  test("renders successfully with dark theme from user context", () => {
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
        level: 1,

        name: /announcement template history/i,
      }),
    ).toBeInTheDocument();
  });
});
