import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";

import AnnouncementsReviewPublish from "./AnnouncementsReviewPublish";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import {
  saveRollout,
  useAnnouncementData,
} from "../../../../services/announcements";

/* =========================================================
   HOISTED MOCKS
========================================================= */

const { mockNavigate, mockSaveRollout } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockSaveRollout: vi.fn(),
}));

/* =========================================================
   REACT ROUTER MOCK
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

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

/* =========================================================
   ANNOUNCEMENT SERVICE MOCK
========================================================= */

vi.mock("../../../../services/announcements", () => ({
  useAnnouncementData: vi.fn(),

  saveRollout: mockSaveRollout,

  announcementTemplatesLive: {
    announcement: [
      {
        id: "1",

        announcementScenarioId: "ANN-001",

        announcementScenarioName: "Phishing Awareness",

        announcementCampaignDescription: "A phishing awareness campaign.",

        announcementAcknowledged: 50,

        announcementSenderName: "Vodafone Security Team",

        announcementSenderEmailId: "security@vodafone.com",

        announcementEmailSubject: "Important security announcement",

        announcementEmailBody:
          "<p>Hello {{userName}}</p><p>Department: {{department}}</p><a href='{{phishLink}}'>Start Training</a>",

        landingPageId: "LP-001",
      },

      {
        id: "2",

        announcementScenarioId: "ANN-002",

        announcementScenarioName: "Password Policy Update",

        announcementCampaignDescription: "A password policy update campaign.",

        announcementAcknowledged: 75,

        announcementSenderName: "Vodafone Policy Team",

        announcementSenderEmailId: "policy@vodafone.com",

        announcementEmailSubject: "Password policy update",

        announcementEmailBody:
          "<p>Please review the latest password policy.</p>",

        landingPageId: "LP-002",
      },
    ],
  },

  userListsLive: {
    savedUserLists: [
      {
        id: "LIST-001",

        name: "Engineering Employees",

        dlId: "engineering@vodafone.com",

        type: "Bulk Upload",

        totalUsers: 120,

        aggregatedHookRate: "35%",

        aggregatedReportRate: "62%",

        users: [
          {
            UserID: "USER-001",

            UserEMailID: "employee1@vodafone.com",
          },
        ],
      },
    ],

    syncedDistributionLists: [
      {
        dlId: "DL-002",

        dlName: "Finance Distribution List",

        description: "Finance employees",

        totalUsers: 80,

        aggregatedHookRate: "20%",

        aggregatedReportRate: "70%",

        members: [
          {
            UserID: "USER-002",

            UserEMailID: "finance1@vodafone.com",
          },
        ],
      },
    ],
  },
}));

/* =========================================================
   LANDING PAGE CATALOGUE MOCK
========================================================= */

vi.mock("../../../LandingPageCatalogue/LandingPageCatalogues.json", () => ({
  default: {
    landingPages: [
      {
        LandingPageID: "LP-001",

        LandingPageName: "Security Training Page",
      },

      {
        LandingPageID: "LP-002",

        LandingPageName: "Password Policy Page",
      },
    ],
  },
}));

/* =========================================================
   ASSET MOCK
========================================================= */

vi.mock(
  "../../../../assets/GamificationCardLogoStartNewCamapignScreen.png",
  () => ({
    default: "gamification-logo.png",
  }),
);

/* =========================================================
   SHARED STYLE MOCK
========================================================= */

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

/* =========================================================
   DATE FORMATTER MOCK
========================================================= */

vi.mock("../../../../shared/dateTime", () => ({
  formatDateTime: vi.fn((value) => {
    const formattedDates = {
      "2026-11-27T10:00": "27/11/2026 10:00 AM",

      "2026-11-30T18:00": "30/11/2026 6:00 PM",
    };

    return formattedDates[value] || value;
  }),
}));

/* =========================================================
   TOAST MOCK
========================================================= */

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ title, message, type, onClose }) => (
    <div role="alert" data-type={type}>
      <span>{title}</span>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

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
   CONSTANTS
========================================================= */

const STORAGE_KEY = "voisshield_active_announcement_draft";

const completeDraft = {
  announcementScenarioId: "ANN-001",

  announcementScenarioName: "Phishing Awareness",

  announcementCampaignTitle: "November Security Awareness",

  announcementCampaignDescription: "Security announcement for all employees.",

  announcementAcknowledged: 100,

  announcementStartTime: "2026-11-27T10:00",

  announcementEndTime: "2026-11-30T18:00",

  autoEndPostSending: false,

  announcementSenderName: "Custom Security Team",

  announcementSenderEmailId: "custom.security@vodafone.com",

  announcementEmailSubject: "Important security training",

  announcementEmailBody:
    "<p>Hello {{userName}}</p><p>Department: {{department}}</p><a href='{{phishLink}}'>Start Training</a>",

  selectedListId: "LIST-001",

  selectedListName: "Engineering Employees",

  isListLoaded: true,

  loadedData: {
    id: "LIST-001",

    name: "Engineering Employees",

    subText: "engineering@vodafone.com",

    type: "Bulk Upload",

    totalUsers: 120,

    hookRate: "35%",

    reportRate: "62%",

    users: [
      {
        UserID: "USER-001",

        UserEMailID: "employee1@vodafone.com",
      },
    ],
  },

  landingPageId: "LP-001",
};

/* =========================================================
   TEST HELPERS
========================================================= */

const saveDraft = (draft = completeDraft) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
};

const renderPage = () => {
  return render(
    <MemoryRouter initialEntries={["/announcements/review"]}>
      <AnnouncementsReviewPublish />
    </MemoryRouter>,
  );
};

const mockAdminUser = () => {
  useUserType.mockReturnValue({
    user: {
      name: "Admin User",
      role: "Admin",
    },

    isDark: false,

    hasAccess: () => true,
  });
};

const mockCampaignManager = () => {
  useUserType.mockReturnValue({
    user: {
      name: "Campaign Manager User",
      role: "Campaign Manager",
    },

    isDark: false,

    hasAccess: () => true,
  });
};

const mockNormalUser = () => {
  useUserType.mockReturnValue({
    user: {
      name: "Standard User",
      role: "User",
    },

    isDark: false,

    hasAccess: () => true,
  });
};

/* =========================================================
   TEST SUITE
========================================================= */

describe("AnnouncementsReviewPublish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    document.documentElement.classList.remove("dark");

    mockAdminUser();

    mockSaveRollout.mockResolvedValue({
      success: true,
    });
  });

  /* =====================================================
       INITIAL RENDERING
    ===================================================== */

  test("renders the page heading", () => {
    saveDraft();

    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      }),
    ).toBeInTheDocument();
  });

  test("calls useAnnouncementData when the page renders", () => {
    saveDraft();

    renderPage();

    expect(useAnnouncementData).toHaveBeenCalledTimes(1);
  });

  test("renders all campaign step labels", () => {
    saveDraft();

    renderPage();

    expect(screen.getByText("Details &")).toBeInTheDocument();

    expect(screen.getByText("Settings")).toBeInTheDocument();

    expect(screen.getByText("Email Template")).toBeInTheDocument();

    expect(screen.getByText("Review &")).toBeInTheDocument();

    expect(screen.getByText("Publish")).toBeInTheDocument();
  });

  /* =====================================================
       DRAFT VALUES
    ===================================================== */

  test("renders announcement details from localStorage", () => {
    saveDraft();

    renderPage();

    expect(screen.getByText("ANN-001")).toBeInTheDocument();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("November Security Awareness")).toBeInTheDocument();

    expect(
      screen.getByText("Security announcement for all employees."),
    ).toBeInTheDocument();
  });

  test("renders sender and email details from localStorage", () => {
    saveDraft();

    renderPage();

    expect(screen.getByText("Custom Security Team")).toBeInTheDocument();

    expect(
      screen.getByText("custom.security@vodafone.com"),
    ).toBeInTheDocument();

    expect(screen.getByText("Important security training")).toBeInTheDocument();
  });

  test("renders formatted start and end dates", () => {
    saveDraft();

    renderPage();

    expect(screen.getByText("27/11/2026 10:00 AM")).toBeInTheDocument();

    expect(screen.getByText("30/11/2026 6:00 PM")).toBeInTheDocument();
  });

  test("renders acknowledged points from draft", () => {
    saveDraft();

    renderPage();

    expect(screen.getByText("Acknowledged: 100")).toBeInTheDocument();
  });

  test("renders the selected recipient list", () => {
    saveDraft();

    renderPage();

    expect(screen.getByText("Engineering Employees")).toBeInTheDocument();

    expect(screen.getByText("engineering@vodafone.com")).toBeInTheDocument();

    expect(screen.getByText("LIST-001")).toBeInTheDocument();

    expect(screen.getByText("Bulk Upload")).toBeInTheDocument();
  });

  test("renders gamification image", () => {
    saveDraft();

    renderPage();

    expect(
      screen.getByRole("img", {
        name: /gamification controller/i,
      }),
    ).toBeInTheDocument();
  });

  /* =====================================================
       FALLBACK VALUES
    ===================================================== */

  test("uses scenario values when draft values are missing", () => {
    saveDraft({
      announcementScenarioId: "ANN-002",
    });

    renderPage();

    expect(screen.getByText("ANN-002")).toBeInTheDocument();

    expect(
      screen.getAllByText("Password Policy Update").length,
    ).toBeGreaterThanOrEqual(1);

    expect(screen.getByText("Vodafone Policy Team")).toBeInTheDocument();

    expect(screen.getByText("policy@vodafone.com")).toBeInTheDocument();

    expect(screen.getByText("Password policy update")).toBeInTheDocument();

    expect(screen.getByText("Acknowledged: 75")).toBeInTheDocument();
  });

  test("handles invalid draft JSON without crashing", () => {
    localStorage.setItem(STORAGE_KEY, "{invalid-json");

    expect(() => {
      renderPage();
    }).not.toThrow();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      }),
    ).toBeInTheDocument();
  });

  /* =====================================================
       BACK NAVIGATION
    ===================================================== */

  test("navigates back to announcement email step", () => {
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/email");
  });

  test("from Review, a step before it opens that step's page", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /^Go to step 1:/ }));
    expect(mockNavigate).toHaveBeenCalledWith("/announcements/details");

    fireEvent.click(screen.getByRole("button", { name: /^Go to step 2:/ }));
    expect(mockNavigate).toHaveBeenCalledWith("/announcements/email");
    // Review itself is not a link
    expect(screen.queryByRole("button", { name: /^Go to step 3:/ })).not.toBeInTheDocument();
  });

  test("with a training path attached: step 4, Back to step 3, and the choice shown", () => {
    saveDraft({
      ...completeDraft,
      announcementEmailBody: '<a href="{{ackLink}}?then=path">I acknowledge</a>',
      training: "Yes",
      mandatory: "Yes",
      trainingPathAttached: "TP-00002",
      trainingPathName: "Phishing 101",
      trainingExpireType: "DAYS",
      trainingExpireDate: 4,
    });
    renderPage();

    expect(screen.getByText("Attach Training")).toBeInTheDocument();
    expect(screen.getByText("TP-00002 · Phishing 101")).toBeInTheDocument();
    expect(screen.getByText("Mandatory")).toBeInTheDocument();
    expect(screen.getByText("Expires: 4 days after acknowledging")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^back$/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/announcements/training");
  });

  test("won't save a roll-out whose training step was skipped", async () => {
    mockAdminUser();
    saveDraft({ ...completeDraft, announcementEmailBody: '<a href="{{ackLink}}?then=path">I acknowledge</a>' });
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /publish announcement/i }));

    expect(await screen.findByText(/Attach the training path first/)).toBeInTheDocument();
    expect(mockSaveRollout).not.toHaveBeenCalled();
  });

  /* =====================================================
       EMAIL PREVIEW MODAL
    ===================================================== */

  test("opens simulated email preview modal", () => {
    saveDraft();

    renderPage();

    fireEvent.click(screen.getByTitle("Click to view rendered email payload"));

    expect(
      screen.getByText("Simulated Email Payload Preview"),
    ).toBeInTheDocument();
  });

  test("replaces dynamic placeholders in email preview", () => {
    saveDraft();

    renderPage();

    fireEvent.click(screen.getByTitle("Click to view rendered email payload"));

    expect(screen.getByText(/Hello Abhay H S/i)).toBeInTheDocument();

    expect(
      screen.getByText(/Department: AI & Data Analytics/i),
    ).toBeInTheDocument();

    const trainingLink = screen.getByRole("link", {
      name: /start training/i,
    });

    expect(trainingLink).toHaveAttribute("href", "#training");
  });

  /* =====================================================
       RECIPIENT LIST MODAL
    ===================================================== */

  test("opens the recipient-list details modal", () => {
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /view full list/i,
      }),
    );

    expect(
      screen.getByText(/Audience List: Engineering Employees/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Total Recipients")).toBeInTheDocument();

    expect(screen.getByText("Aggregated Hook Rate")).toBeInTheDocument();

    expect(screen.getByText("Aggregated Report Rate")).toBeInTheDocument();

    expect(screen.getByText("120")).toBeInTheDocument();

    expect(screen.getByText("35%")).toBeInTheDocument();

    expect(screen.getByText("62%")).toBeInTheDocument();
  });

  /* =====================================================
       ADMIN PUBLISHING
    ===================================================== */

  test("shows Publish Announcement button for Admin", () => {
    mockAdminUser();
    saveDraft();

    renderPage();

    expect(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /send for approval/i,
      }),
    ).not.toBeInTheDocument();
  });

  test("won't publish while a required field is missing", () => {
    mockAdminUser();
    saveDraft({ ...completeDraft, announcementSenderName: "" });

    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /publish announcement/i }));

    expect(mockSaveRollout).not.toHaveBeenCalled();
    expect(screen.getByText(/Sender Name is required/)).toBeInTheDocument();
  });

  test("publishes announcement as Admin", async () => {
    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    await waitFor(() => {
      expect(mockSaveRollout).toHaveBeenCalledTimes(1);
    });

    expect(mockSaveRollout).toHaveBeenCalledWith(
      completeDraft,
      "approve",
      completeDraft.loadedData,
    );
  });

  test("shows published-success modal after Admin publish succeeds", async () => {
    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    expect(
      await screen.findByRole("heading", {
        name: /announcement campaign launched/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getAllByText(/November Security Awareness/));

    expect(
      screen.getByRole("button", {
        name: /return to announcements page/i,
      }),
    ).toBeInTheDocument();
  });

  test("removes draft and returns to announcements page after successful publishing", async () => {
    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    const returnButton = await screen.findByRole("button", {
      name: /return to announcements page/i,
    });

    fireEvent.click(returnButton);

    expect(localStorage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  /* =====================================================
       CAMPAIGN MANAGER PUBLISHING
    ===================================================== */

  test("allows Campaign Manager to publish directly", async () => {
    mockCampaignManager();
    saveDraft();

    renderPage();

    const publishButton = screen.getByRole("button", {
      name: /publish announcement/i,
    });

    expect(publishButton).toBeInTheDocument();

    fireEvent.click(publishButton);

    await waitFor(() => {
      expect(mockSaveRollout).toHaveBeenCalledWith(
        completeDraft,
        "approve",
        completeDraft.loadedData,
      );
    });
  });

  /* =====================================================
       NORMAL USER APPROVAL REQUEST
    ===================================================== */

  test("shows Send For Approval button for non-publishing user", () => {
    mockNormalUser();
    saveDraft();

    renderPage();

    expect(
      screen.getByRole("button", {
        name: /send for approval/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /publish announcement/i,
      }),
    ).not.toBeInTheDocument();
  });

  test("submits approval request for a normal user", async () => {
    mockNormalUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /send for approval/i,
      }),
    );

    await waitFor(() => {
      expect(mockSaveRollout).toHaveBeenCalledWith(
        completeDraft,
        "request",
        completeDraft.loadedData,
      );
    });
  });

  test("shows saved-success modal after approval request succeeds", async () => {
    mockNormalUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /send for approval/i,
      }),
    );

    expect(
      await screen.findByRole("heading", {
        name: /announcement campaign saved/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /return to campaigns history/i,
      }),
    ).toBeInTheDocument();
  });

  test("removes draft and navigates to campaigns after approval request", async () => {
    mockNormalUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /send for approval/i,
      }),
    );

    const returnButton = await screen.findByRole("button", {
      name: /return to campaigns history/i,
    });

    fireEvent.click(returnButton);

    expect(localStorage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);

    expect(mockNavigate).toHaveBeenCalledWith("/campaigns");
  });

  /* =====================================================
       PROCESSING STATE
    ===================================================== */

  test("shows processing state while publishing", async () => {
    let resolvePublish;

    mockSaveRollout.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePublish = resolve;
        }),
    );

    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    const processingButton = screen.getByRole("button", {
      name: /processing/i,
    });

    expect(processingButton).toBeDisabled();

    expect(processingButton).toHaveTextContent("PROCESSING...");

    resolvePublish({
      success: true,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: /announcement campaign launched/i,
        }),
      ).toBeInTheDocument();
    });
  });

  test("prevents a second submission while publishing", () => {
    mockSaveRollout.mockImplementation(() => new Promise(() => {}));

    mockAdminUser();
    saveDraft();

    renderPage();

    const publishButton = screen.getByRole("button", {
      name: /publish announcement/i,
    });

    fireEvent.click(publishButton);

    const processingButton = screen.getByRole("button", {
      name: /processing/i,
    });

    fireEvent.click(processingButton);

    expect(mockSaveRollout).toHaveBeenCalledTimes(1);
  });

  /* =====================================================
       PUBLISH FAILURE
    ===================================================== */

  test("shows error Toast when publishing fails", async () => {
    mockSaveRollout.mockRejectedValueOnce(new Error("Server unavailable"));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Publish Failed",
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't save the announcement: Server unavailable",
    );

    expect(
      screen.queryByRole("heading", {
        name: /announcement campaign launched/i,
      }),
    ).not.toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  test("closes publish error Toast", async () => {
    mockSaveRollout.mockRejectedValueOnce(new Error("Network error"));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    expect(await screen.findByRole("alert")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  test("restores publish button after publishing fails", async () => {
    mockSaveRollout.mockRejectedValueOnce(new Error("Save failed"));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockAdminUser();
    saveDraft();

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /publish announcement/i,
      }),
    );

    await screen.findByRole("alert");

    const publishButton = screen.getByRole("button", {
      name: /publish announcement/i,
    });

    expect(publishButton).toBeEnabled();

    consoleSpy.mockRestore();
  });

  /* =====================================================
       DARK MODE
    ===================================================== */

  test("renders successfully in dark mode", () => {
    saveDraft();

    useUserType.mockReturnValue({
      user: {
        name: "Admin User",
        role: "Admin",
      },

      isDark: true,

      hasAccess: () => true,
    });

    expect(() => {
      renderPage();
    }).not.toThrow();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      }),
    ).toBeInTheDocument();
  });
});
