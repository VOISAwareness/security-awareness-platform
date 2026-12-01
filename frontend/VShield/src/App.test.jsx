import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

import App from "./App";
import { useUserType } from "./UserTypeContext/UserTypeContext";

vi.mock("./UserTypeContext/UserTypeContext", () => ({
  UserTypeProvider: ({ children }) => (
    <div data-testid="user-type-provider">{children}</div>
  ),

  useUserType: vi.fn(),
}));

vi.mock("./services/pagePrefetch", () => {
  const createLazyPage = (pageName) => {
    return () =>
      Promise.resolve({
        default: () => <div data-testid={`page-${pageName}`}>{pageName}</div>,
      });
  };

  return {
    pageCode: {
      "/home": createLazyPage("Mocked Home Screen"),

      "/create-scenario": createLazyPage("Mocked Scenarios Page"),

      "/my-space": createLazyPage("Mocked My Space"),

      "/gamification": createLazyPage("Mocked Gamification Engine"),

      "/email-domains": createLazyPage("Mocked Email IDs And Domains"),

      "/landing-page-catalogue": createLazyPage(
        "Mocked Landing Page Catalogue",
      ),

      "/analytics": createLazyPage("Mocked Insights"),

      "/campaigns": createLazyPage("Mocked Campaigns"),

      "/requests-approvals": createLazyPage("Mocked Requests And Approvals"),

      "/announcements": createLazyPage("Mocked Announcements"),

      "/leaderboard": createLazyPage("Mocked Leaderboard"),

      "/training": createLazyPage("Mocked Training"),

      "/start-campaign": createLazyPage("Mocked Choose A Scenario"),

      "/user-dls": createLazyPage("Mocked User Lists"),

      "/my-training": createLazyPage("Mocked My Training"),
    },
  };
});

vi.mock("./Pages/LandingPage/LandingPage", () => ({
  default: () => <div data-testid="landing-page">Mocked Landing Page</div>,
}));

vi.mock("./GlobalComponents/Layout", async () => {
  const actualRouter = await vi.importActual("react-router-dom");

  const { Outlet } = actualRouter;

  return {
    default: () => (
      <div data-testid="application-layout">
        <div>Mocked Sidebar Layout</div>

        <main data-testid="layout-outlet">
          <Outlet />
        </main>
      </div>
    ),
  };
});

vi.mock("./GlobalComponents/PageLoading", () => ({
  default: ({ show, surface }) => (
    <div
      data-testid="page-loading"
      data-show={String(show)}
      data-surface={surface}
    >
      Loading Page
    </div>
  ),
}));

vi.mock("./GlobalComponents/ErrorBoundary", () => ({
  default: ({ children }) => <div data-testid="error-boundary">{children}</div>,
}));

vi.mock("./Pages/Scenarios/CreateNewScenario/CreateNewScenario", () => ({
  default: () => <div>Mocked New Scenario</div>,
}));

vi.mock(
  "./Pages/Announcement/AnnouncementRequestsApprovals/AnnouncementRequestsApprovals",
  () => ({
    default: () => <div>Mocked Announcement Requests And Approvals</div>,
  }),
);

vi.mock(
  "./Pages/Announcement/RollOutAnnouncement/AnnouncementTemplateDetails/AnnouncementsDetailsAndSettings",
  () => ({
    default: () => <div>Mocked Announcement Details And Settings</div>,
  }),
);

vi.mock(
  "./Pages/Announcement/RollOutAnnouncement/AnnouncementTemplateEmail/AnnouncementTemplateEmail",
  () => ({
    default: () => <div>Mocked Announcement Template Email</div>,
  }),
);

vi.mock(
  "./Pages/Announcement/RollOutAnnouncement/AnnouncementTemplateReview/AnnouncementsReviewPublish",
  () => ({
    default: () => <div>Mocked Announcement Review Publish</div>,
  }),
);

vi.mock(
  "./Pages/Announcement/CreateAnnouncement/AnnouncementTemplateDetails/AnnouncementTemplateDetails",
  () => ({
    default: () => <div>Mocked Create Announcement Template</div>,
  }),
);

vi.mock("./Pages/StartCampaign/DetailsAndSettings", () => ({
  default: () => <div>Mocked Campaign Details And Settings</div>,
}));

vi.mock("./Pages/StartCampaign/CampaignEmail", () => ({
  default: () => <div>Mocked Campaign Email</div>,
}));

vi.mock("./Pages/StartCampaign/LandingPageDetails", () => ({
  default: () => <div>Mocked Landing Page Details</div>,
}));

vi.mock("./Pages/StartCampaign/AddTrainingPath", () => ({
  default: () => <div>Mocked Add Training Path</div>,
}));

vi.mock("./Pages/StartCampaign/ReviewAndPublishCampaign", () => ({
  default: () => <div>Mocked Review And Publish Campaign</div>,
}));

vi.mock("./Pages/UserDLs/UserListUploadViaDL", () => ({
  default: () => <div>Mocked User List Upload Via DL</div>,
}));

vi.mock("./Pages/UserDLs/UserListViaBulkUpload", () => ({
  default: () => <div>Mocked User List Bulk Upload</div>,
}));

vi.mock("./Pages/MyTraining/PendingTraining/StartNewTraining", () => ({
  default: () => <div>Mocked Training Details</div>,
}));

vi.mock("./Pages/Announcement/AnnouncementHistory/AnnouncementHistory", () => ({
  default: () => <div>Mocked Announcement History</div>,
}));

const setUrl = (path) => {
  window.history.pushState({}, "", path);
};

const renderApp = () => {
  return render(<App />);
};

const mockLoggedOutUser = () => {
  useUserType.mockReturnValue({
    user: null,

    isDark: false,

    hasAccess: vi.fn(() => false),

    getDefaultRoute: vi.fn(() => "/"),
  });
};

const mockAdminUser = ({ hasAccess = true, defaultRoute = "/home" } = {}) => {
  useUserType.mockReturnValue({
    user: {
      name: "Admin User",
      role: "Admin",
    },

    isDark: false,

    hasAccess: vi.fn(() => hasAccess),

    getDefaultRoute: vi.fn(() => defaultRoute),
  });
};

const mockStandardUser = ({
  accessibleScreens = [],
  defaultRoute = "/my-space",
} = {}) => {
  useUserType.mockReturnValue({
    user: {
      name: "Standard User",
      role: "User",
    },

    isDark: false,

    hasAccess: vi.fn((screenName) => accessibleScreens.includes(screenName)),

    getDefaultRoute: vi.fn(() => defaultRoute),
  });
};

describe("App Routing and Protected Routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    setUrl("/");
  });

  test("renders Landing Page at root route", async () => {
    mockLoggedOutUser();

    renderApp();

    expect(await screen.findByText("Mocked Landing Page")).toBeInTheDocument();

    expect(screen.queryByText("Mocked Sidebar Layout")).not.toBeInTheDocument();
  });

  test("renders Landing Page through ErrorBoundary", async () => {
    mockLoggedOutUser();

    renderApp();

    expect(await screen.findByTestId("error-boundary")).toBeInTheDocument();

    expect(screen.getByText("Mocked Landing Page")).toBeInTheDocument();
  });

  /* =====================================================
       UNAUTHENTICATED PROTECTED ROUTES
    ===================================================== */

  test("redirects unauthenticated user from home to Landing Page", async () => {
    setUrl("/home");

    mockLoggedOutUser();

    renderApp();

    expect(await screen.findByText("Mocked Landing Page")).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
    });

    expect(screen.queryByText("Mocked Home Screen")).not.toBeInTheDocument();
  });

  test("redirects unauthenticated user from announcements to Landing Page", async () => {
    setUrl("/announcements");

    mockLoggedOutUser();

    renderApp();

    expect(await screen.findByText("Mocked Landing Page")).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
    });
  });

  test("redirects unauthenticated user from training to Landing Page", async () => {
    setUrl("/training");

    mockLoggedOutUser();

    renderApp();

    expect(await screen.findByText("Mocked Landing Page")).toBeInTheDocument();

    expect(screen.queryByText("Mocked Training")).not.toBeInTheDocument();
  });

  /* =====================================================
       AUTHORIZED HOME ROUTE
    ===================================================== */

  test("renders Home Screen inside Layout for authorized user", async () => {
    setUrl("/home");

    mockAdminUser({
      hasAccess: true,
    });

    renderApp();

    expect(await screen.findByText("Mocked Home Screen")).toBeInTheDocument();

    expect(screen.getByText("Mocked Sidebar Layout")).toBeInTheDocument();

    expect(screen.getByTestId("application-layout")).toBeInTheDocument();
  });

  test("calls hasAccess with home for protected Home route", async () => {
    setUrl("/home");

    const hasAccessMock = vi.fn(() => true);

    useUserType.mockReturnValue({
      user: {
        name: "Admin User",
        role: "Admin",
      },

      hasAccess: hasAccessMock,

      getDefaultRoute: vi.fn(() => "/home"),
    });

    renderApp();

    expect(await screen.findByText("Mocked Home Screen")).toBeInTheDocument();

    expect(hasAccessMock).toHaveBeenCalledWith("home");
  });

  /* =====================================================
       UNAUTHORIZED HOME ROUTE
    ===================================================== */

  test("redirects unauthorized user from home to their default route", async () => {
    setUrl("/home");

    mockStandardUser({
      accessibleScreens: [],
      defaultRoute: "/my-space",
    });

    renderApp();

    expect(await screen.findByText("Mocked My Space")).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe("/my-space");
    });

    expect(screen.queryByText("Mocked Home Screen")).not.toBeInTheDocument();

    expect(screen.getByText("Mocked Sidebar Layout")).toBeInTheDocument();
  });

  /* =====================================================
       LEADERBOARD PERMISSION
    ===================================================== */

  test("renders Leaderboard for an authorized user", async () => {
    setUrl("/leaderboard");

    mockStandardUser({
      accessibleScreens: ["leaderboard"],

      defaultRoute: "/my-space",
    });

    renderApp();

    expect(await screen.findByText("Mocked Leaderboard")).toBeInTheDocument();

    expect(screen.getByText("Mocked Sidebar Layout")).toBeInTheDocument();
  });

  test("redirects unauthorized user from Leaderboard to default route", async () => {
    setUrl("/leaderboard");

    mockStandardUser({
      accessibleScreens: [],
      defaultRoute: "/my-space",
    });

    renderApp();

    expect(await screen.findByText("Mocked My Space")).toBeInTheDocument();

    expect(screen.queryByText("Mocked Leaderboard")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe("/my-space");
    });
  });

  /* =====================================================
       STANDARD PROTECTED ROUTES
    ===================================================== */

  test("renders My Space inside Layout", async () => {
    setUrl("/my-space");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked My Space")).toBeInTheDocument();

    expect(screen.getByText("Mocked Sidebar Layout")).toBeInTheDocument();
  });

  test("renders Gamification Engine route", async () => {
    setUrl("/gamification");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Gamification Engine"),
    ).toBeInTheDocument();
  });

  test("renders Email IDs and Domains route", async () => {
    setUrl("/email-domains");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Email IDs And Domains"),
    ).toBeInTheDocument();
  });

  test("renders Analytics route", async () => {
    setUrl("/analytics");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked Insights")).toBeInTheDocument();
  });

  test("renders Campaigns route", async () => {
    setUrl("/campaigns");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked Campaigns")).toBeInTheDocument();
  });

  test("renders Training route", async () => {
    setUrl("/training");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked Training")).toBeInTheDocument();
  });

  test("renders My Training route", async () => {
    setUrl("/my-training");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked My Training")).toBeInTheDocument();
  });

  /* =====================================================
       PLACEHOLDER ROUTE
    ===================================================== */

  test("renders Training Matrix placeholder page", () => {
    setUrl("/add-training");

    mockAdminUser();

    renderApp();

    expect(
      screen.getByRole("heading", {
        name: /training matrix/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/security module is currently in active development/i),
    ).toBeInTheDocument();
  });

  /* =====================================================
       ANNOUNCEMENT ROUTES
    ===================================================== */

  test("renders Announcements route", async () => {
    setUrl("/announcements");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked Announcements")).toBeInTheDocument();
  });

  test("renders Announcement approvals route", async () => {
    setUrl("/announcements/approvals");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Announcement Requests And Approvals"),
    ).toBeInTheDocument();
  });

  test("renders Announcement history route", async () => {
    setUrl("/announcements/history");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Announcement History"),
    ).toBeInTheDocument();
  });

  test("renders Announcement details route", async () => {
    setUrl("/announcements/details");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Announcement Details And Settings"),
    ).toBeInTheDocument();
  });

  test("renders Announcement email route", async () => {
    setUrl("/announcements/email");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Announcement Template Email"),
    ).toBeInTheDocument();
  });

  test("renders Announcement review route", async () => {
    setUrl("/announcements/review");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Announcement Review Publish"),
    ).toBeInTheDocument();
  });

  test("renders new Announcement Template route", async () => {
    setUrl("/new-announcement");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Create Announcement Template"),
    ).toBeInTheDocument();
  });

  test("renders parameterized new Announcement route", async () => {
    setUrl("/new-announcement/details");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Create Announcement Template"),
    ).toBeInTheDocument();
  });

  /* =====================================================
       START CAMPAIGN ROUTES
    ===================================================== */

  test("renders Start Campaign route", async () => {
    setUrl("/start-campaign");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Choose A Scenario"),
    ).toBeInTheDocument();
  });

  test("renders Campaign Details route", async () => {
    setUrl("/start-campaign/details");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Campaign Details And Settings"),
    ).toBeInTheDocument();
  });

  test("renders Campaign Email route", async () => {
    setUrl("/start-campaign/email");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Campaign Email"),
    ).toBeInTheDocument();
  });

  test("renders Campaign Review route", async () => {
    setUrl("/start-campaign/review");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Review And Publish Campaign"),
    ).toBeInTheDocument();
  });

  /* =====================================================
       PARAMETERIZED ROUTES
    ===================================================== */

  test("renders parameterized New Scenario route", async () => {
    setUrl("/new-scenario/details");

    mockAdminUser();

    renderApp();

    expect(await screen.findByText("Mocked New Scenario")).toBeInTheDocument();
  });

  test("renders parameterized Training Details route", async () => {
    setUrl("/my-training/details/TP-001");

    mockAdminUser();

    renderApp();

    expect(
      await screen.findByText("Mocked Training Details"),
    ).toBeInTheDocument();
  });

  /* =====================================================
       DASHBOARD FALLBACK
    ===================================================== */

  test("redirects unknown protected route to authenticated user's default route", async () => {
    setUrl("/unknown-dashboard-page");

    mockAdminUser({
      hasAccess: true,
      defaultRoute: "/home",
    });

    renderApp();

    expect(await screen.findByText("Mocked Home Screen")).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe("/home");
    });
  });

  test("redirects unknown route to Landing Page for logged-out user", async () => {
    setUrl("/unknown-dashboard-page");

    mockLoggedOutUser();

    renderApp();

    expect(await screen.findByText("Mocked Landing Page")).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe("/");
    });
  });
});
