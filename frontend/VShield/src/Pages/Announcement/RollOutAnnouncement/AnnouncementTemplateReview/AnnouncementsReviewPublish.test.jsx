import React from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";

import {
  describe,
  test,
  expect,
  vi,
  beforeEach,
  afterEach,
} from "vitest";

import "@testing-library/jest-dom";

import AnnouncementsReviewPublish from "./AnnouncementsReviewPublish";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import { useAnnouncementData } from "../../../../services/announcements";

// ============================================================
// HOISTED MOCKS
// ============================================================

const {
  mockNavigate,
  mockSaveRollout,
  mockUpdateRollout,
  mockRolloutMissing,
  mockWantsTrainingPath,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockSaveRollout: vi.fn(),
  mockUpdateRollout: vi.fn(),
  mockRolloutMissing: vi.fn(),
  mockWantsTrainingPath: vi.fn(),
}));

// ============================================================
// REACT ROUTER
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

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

// ============================================================
// ANNOUNCEMENT SERVICES
// ============================================================

vi.mock("../../../../services/announcements", () => ({
  useAnnouncementData: vi.fn(),

  saveRollout: mockSaveRollout,

  updateRollout: mockUpdateRollout,

  announcementTemplatesLive: {
    announcement: [
      {
        announcementScenarioId: "ANC-001",
        announcementScenarioName: "Security Awareness",
        announcementCampaignDescription: "Security training campaign",
        announcementSenderName: "Security Team",
        announcementSenderEmailId: "security@vodafone.com",
        announcementEmailSubject: "Security Awareness Email",
        announcementEmailBody: "<p>Security awareness email</p>",
      },
    ],
  },

  userListsLive: {
    savedUserLists: [
      {
        id: "LIST-001",
        name: "All Employees",
        description: "Employee distribution list",
        totalUsers: 100,
        aggregatedHookRate: "10%",
        aggregatedReportRate: "20%",
        users: [],
      },
    ],
    syncedDistributionLists: [],
  },
}));

// ============================================================
// ANNOUNCEMENT ACTIONS
// ============================================================

vi.mock("../../../../services/announcementActions", () => ({
  wantsTrainingPath: mockWantsTrainingPath,
}));

// ============================================================
// TRAINING SERVICES
// ============================================================

vi.mock("../../../../services/announcementTraining", () => ({
  expiryText: () => "30 Days",

  rolloutMissing: mockRolloutMissing,

  stepNumber: (step, needsTraining) =>
    step === "review" ? (needsTraining ? 4 : 3) : 1,

  rolloutSteps: (needsTraining) => [
    {
      id: "details",
      step: 1,
      path: "/announcements/details",
      titleLine1: "Details &",
      titleLine2: "Settings",
    },
    {
      id: "email",
      step: 2,
      path: "/announcements/email",
      titleLine1: "Announcement",
      titleLine2: "Email",
    },
    ...(needsTraining
      ? [
          {
            id: "training",
            step: 3,
            path: "/announcements/training",
            titleLine1: "Attach Training",
            titleLine2: "Path",
          },
        ]
      : []),
    {
      id: "review",
      step: needsTraining ? 4 : 3,
      path: "/announcements/review",
      titleLine1: "Review &",
      titleLine2: "Publish",
    },
  ],
}));

// ============================================================
// EMAIL PREVIEW MODAL
// ============================================================

vi.mock(
  "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal",
  () => ({
    default: ({ open, onClose, subject, html }) =>
      open ? (
        <div data-testid="email-preview-modal">
          <p>{subject}</p>
          <p>{html}</p>

          <button type="button" onClick={onClose}>
            Close Email Preview
          </button>
        </div>
      ) : null,
  })
);

// ============================================================
// TOAST
// ============================================================

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ title, message, onClose }) => (
    <div role="alert">
      <strong>{title}</strong>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// ============================================================
// ASSETS AND SHARED STYLES
// ============================================================

vi.mock(
  "../../../../assets/GamificationCardLogoStartNewCamapignScreen.png",
  () => ({
    default: "gamification-logo.png",
  })
);

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../../../shared/dateTime", () => ({
  formatDateTime: (value) => value,
}));

// ============================================================
// LOCAL STORAGE MOCK
// ============================================================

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

// ============================================================
// TEST DATA
// ============================================================

const STORAGE_KEY = "voisshield_active_announcement_draft";

const validDraft = {
  announcementScenarioId: "ANC-001",
  announcementScenarioName: "Security Awareness",

  announcementCampaignTitle: "Security Awareness Campaign",
  announcementCampaignDescription: "Security training campaign",

  announcementStartTime: "2026-12-20T10:00",
  announcementEndTime: "2026-12-21T18:00",

  announcementAcknowledged: 25,

  announcementSenderName: "Security Team",
  announcementSenderEmailId: "security@vodafone.com",
  announcementEmailSubject: "Security Awareness Email",
  announcementEmailBody: "<p>Security awareness email</p>",

  selectedListId: "LIST-001",
  isListLoaded: true,
};

// ============================================================
// HELPERS
// ============================================================

const renderPage = (draft = validDraft) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));

  return render(<AnnouncementsReviewPublish />);
};

const publishButton = () =>
  screen.getByRole("button", {
    name: /publish announcement/i,
  });

const approvalButton = () =>
  screen.getByRole("button", {
    name: /send for approval/i,
  });

// ============================================================
// TEST SUITE
// ============================================================

describe("AnnouncementsReviewPublish", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    localStorage.clear();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      isDark: false,
      user: {
        role: "Admin",
      },
    });

    mockSaveRollout.mockResolvedValue({
      success: true,
    });

    mockUpdateRollout.mockResolvedValue({
      success: true,
    });

    mockRolloutMissing.mockReturnValue(null);

    mockWantsTrainingPath.mockReturnValue(false);

    // ResizeObserver is not available in JSDOM.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // ==========================================================
  // RENDERING
  // ==========================================================

  test("renders page heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      })
    ).toBeInTheDocument();
  });

  test("calls useAnnouncementData", () => {
    renderPage();

    expect(useAnnouncementData).toHaveBeenCalledTimes(1);
  });

  test("renders announcement details", () => {
    renderPage();

    expect(
      screen.getByText("Security Awareness Campaign")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Security training campaign")
    ).toBeInTheDocument();

    expect(
      screen.getByText("ANC-001")
    ).toBeInTheDocument();
  });

  test("renders sender details", () => {
    renderPage();

    expect(
      screen.getByText("Security Team")
    ).toBeInTheDocument();

    expect(
      screen.getByText("security@vodafone.com")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Security Awareness Email")
    ).toBeInTheDocument();
  });

  test("renders acknowledged points", () => {
    renderPage();

    expect(
      screen.getByText("Acknowledged: 25")
    ).toBeInTheDocument();
  });

  test("renders recipient list", () => {
    renderPage();

    expect(
      screen.getByText("All Employees")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // EMAIL PREVIEW
  // ==========================================================

  test("opens email preview modal", () => {
    renderPage();

    fireEvent.click(
      screen.getByText("Click here to view full email body")
    );

    expect(
      screen.getByTestId("email-preview-modal")
    ).toBeInTheDocument();
  });

  test("closes email preview modal", () => {
    renderPage();

    fireEvent.click(
      screen.getByText("Click here to view full email body")
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Close Email Preview",
      })
    );

    expect(
      screen.queryByTestId("email-preview-modal")
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // RECIPIENT LIST MODAL
  // ==========================================================

  test("opens recipient list modal", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /view full list/i,
      })
    );

    expect(
      screen.getByText("Audience List: All Employees")
    ).toBeInTheDocument();

    expect(
      screen.getByText("Total Recipients")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // NAVIGATION
  // ==========================================================

  test("navigates back to email step", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^previous$/i,
      })
    );

    expect(mockNavigate).toHaveBeenCalledWith(
      "/announcements/email"
    );
  });

  test("navigates back to training step when training is required", () => {
    mockWantsTrainingPath.mockReturnValue(true);

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^previous$/i,
      })
    );

    expect(mockNavigate).toHaveBeenCalledWith(
      "/announcements/training"
    );
  });

  // ==========================================================
  // PUBLISH
  // ==========================================================

  test("publishes announcement as Admin", async () => {
    renderPage();

    fireEvent.click(publishButton());

    await waitFor(() => {
      expect(mockSaveRollout).toHaveBeenCalledWith(
        validDraft,
        "approve",
        expect.objectContaining({
          id: "LIST-001",
        })
      );
    });
  });

  test("shows publish success modal", async () => {
    renderPage();

    fireEvent.click(publishButton());

    expect(
      await screen.findByRole("heading", {
        name: /announcement campaign launched/i,
      })
    ).toBeInTheDocument();
  });

  // ==========================================================
  // APPROVAL
  // ==========================================================

  test("shows Send for Approval for non-admin", () => {
    useUserType.mockReturnValue({
      isDark: false,
      user: {
        role: "Employee",
      },
    });

    renderPage();

    expect(approvalButton()).toBeInTheDocument();
  });

  test("sends announcement for approval", async () => {
    useUserType.mockReturnValue({
      isDark: false,
      user: {
        role: "Employee",
      },
    });

    renderPage();

    fireEvent.click(approvalButton());

    await waitFor(() => {
      expect(mockSaveRollout).toHaveBeenCalledWith(
        validDraft,
        "request",
        expect.objectContaining({
          id: "LIST-001",
        })
      );
    });
  });

  // ==========================================================
  // EDIT MODE
  // ==========================================================

  test("updates existing rollout", async () => {
    renderPage({
      ...validDraft,
      editingRolloutId: "ROLL-001",
    });

    fireEvent.click(approvalButton());

    await waitFor(() => {
      expect(mockUpdateRollout).toHaveBeenCalledWith(
        "ROLL-001",
        expect.objectContaining({
          editingRolloutId: "ROLL-001",
        }),
        expect.objectContaining({
          id: "LIST-001",
        })
      );
    });
  });

  // ==========================================================
  // VALIDATION
  // ==========================================================

  test("shows validation error for missing required fields", () => {
    mockRolloutMissing.mockReturnValue({
      message: "Please complete required fields",
    });

    renderPage();

    fireEvent.click(publishButton());

    expect(
      screen.getByRole("alert")
    ).toHaveTextContent("Please complete required fields");

    expect(mockSaveRollout).not.toHaveBeenCalled();
  });

  test("shows error when training is required but not attached", () => {
    mockWantsTrainingPath.mockReturnValue(true);

    renderPage();

    fireEvent.click(publishButton());

    expect(
      screen.getByRole("alert")
    ).toHaveTextContent(
      "Attach the training path first"
    );

    expect(mockSaveRollout).not.toHaveBeenCalled();
  });

  // ==========================================================
  // FAILURE
  // ==========================================================

  test("shows error when publishing fails", async () => {
    mockSaveRollout.mockRejectedValueOnce(
      new Error("Server error")
    );

    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    renderPage();

    fireEvent.click(publishButton());

    expect(
      await screen.findByRole("alert")
    ).toHaveTextContent(
      "Couldn't save the announcement: Server error"
    );

    consoleSpy.mockRestore();
  });

  // ==========================================================
  // RETURN NAVIGATION
  // ==========================================================

  test("removes draft after successful publishing", async () => {
    renderPage();

    fireEvent.click(publishButton());

    const returnButton = await screen.findByRole("button", {
      name: /return to announcements page/i,
    });

    fireEvent.click(returnButton);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    expect(mockNavigate).toHaveBeenCalledWith(
      "/announcements"
    );
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  test("renders in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,
      user: {
        role: "Admin",
      },
    });

    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      })
    ).toBeInTheDocument();
  });
});