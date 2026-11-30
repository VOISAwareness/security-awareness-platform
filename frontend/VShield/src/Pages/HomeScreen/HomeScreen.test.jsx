import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import HomeScreen from "./HomeScreen";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { useHomeDashboard } from "../../services/useHomeDashboard";

/* =========================================================
   HOISTED MOCKS
========================================================= */

const { mockNavigate, mockUseHomeDashboard, mockLongDate, mockShowRate } =
  vi.hoisted(() => ({
    mockNavigate: vi.fn(),

    mockUseHomeDashboard: vi.fn(),

    mockLongDate: vi.fn(),

    mockShowRate: vi.fn(),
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

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

/* =========================================================
   HOME DASHBOARD HOOK MOCK
========================================================= */

vi.mock("../../services/useHomeDashboard", () => ({
  useHomeDashboard: mockUseHomeDashboard,
}));

/* =========================================================
   HOME DASHBOARD HELPERS MOCK
========================================================= */

vi.mock("../../services/homeDashboard", () => ({
  PERIODS: ["Current Quarter", "Previous Quarter", "Current Year"],

  longDate: mockLongDate,

  showRate: mockShowRate,
}));

/* =========================================================
   APP CONFIG MOCK
========================================================= */

vi.mock("../../appConfig", () => ({
  DEMO_USER: {
    name: "Demo User",
  },
}));

/* =========================================================
   SHARED STYLE MOCK
========================================================= */

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

/* =========================================================
   FRAMER MOTION MOCK
========================================================= */

vi.mock("framer-motion", () => ({
  motion: {
    button: ({ children, whileHover, whileTap, ...props }) => (
      <button {...props}>{children}</button>
    ),

    circle: ({ initial, animate, transition, ...props }) => (
      <circle {...props} />
    ),
  },
}));

/* =========================================================
   MAP MOCK

   This avoids loading the external world-map JSON during
   the unit test while preserving marker rendering.
========================================================= */

vi.mock("react-simple-maps", () => ({
  ComposableMap: ({ children, ...props }) => (
    <svg data-testid="world-map" {...props}>
      {children}
    </svg>
  ),

  Geographies: ({ children }) => (
    <g data-testid="map-geographies">
      {children({
        geographies: [
          {
            rsmKey: "mock-country",
          },
        ],
      })}
    </g>
  ),

  Geography: ({ geography, ...props }) => (
    <path data-testid={`geography-${geography.rsmKey}`} {...props} />
  ),

  Marker: ({ children, coordinates }) => (
    <g data-testid="map-marker" data-coordinates={JSON.stringify(coordinates)}>
      {children}
    </g>
  ),
}));

/* =========================================================
   ASSET MOCKS
========================================================= */

vi.mock("../../assets/HomeScreenCardLightMode.webp", () => ({
  default: "home-card-light.webp",
}));

vi.mock("../../assets/HomeScreenCardDarkMode.webp", () => ({
  default: "home-card-dark.webp",
}));

vi.mock("../../assets/HomeScreenQuoteCard2LightMode.png", () => ({
  default: "quote-card-light.png",
}));

vi.mock("../../assets/HomeScreenQuoteCard2DarkMode.png", () => ({
  default: "quote-card-dark.png",
}));

/* =========================================================
   TEST DATA
========================================================= */

const defaultSummary = {
  evaluated: 7,

  reportRate: 68.5,

  hookRate: 12.4,

  noInteractRate: 19.1,

  total: 10,

  active: 3,

  closed: 7,

  reachRate: 96.5,

  openRate: 72.3,

  compromisedRate: 11.2,

  trainedRate: 84.7,
};

const defaultLatest = {
  loaded: true,

  id: "CMP-2026-001",

  name: "November Phishing Awareness",

  type: "Credential Harvesting",

  startedAt: "2026-11-10T09:00:00.000Z",

  endTime: "2026-12-10T18:00:00.000Z",

  live: true,

  sent: 1000,

  opened: 720,

  clicked: 125,

  reported: 410,

  openPercent: 72,

  clickedPercent: 17.4,

  reportedPercent: 56.9,

  hookRate: 17.4,

  locations: [
    {
      name: "India",
      hookRate: 12.4,
    },

    {
      name: "United Kingdom",
      hookRate: 8.2,
    },

    {
      name: "Atlantis",
      hookRate: 25,
    },
  ],
};

const defaultDashboardData = {
  loading: false,

  error: null,

  summary: defaultSummary,

  latest: defaultLatest,
};

/* =========================================================
   HELPERS
========================================================= */

const renderPage = () => {
  return render(<HomeScreen />);
};

const mockAdminUser = () => {
  useUserType.mockReturnValue({
    isDark: false,

    user: {
      UserName: "admin",
      email: "admin@vodafone.com",
      role: "Admin",
    },
  });
};

const setDashboardData = (overrides = {}) => {
  mockUseHomeDashboard.mockReturnValue({
    ...defaultDashboardData,
    ...overrides,
  });
};

/* =========================================================
   TEST SUITE
========================================================= */

describe("HomeScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    document.documentElement.classList.remove("dark");

    mockAdminUser();

    setDashboardData();

    mockLongDate.mockImplementation((value) => {
      if (!value) {
        return "N/A";
      }

      const values = {
        "2026-11-10T09:00:00.000Z": "10 November 2026",

        "2026-12-10T18:00:00.000Z": "10 December 2026",
      };

      return values[value] || value;
    });

    mockShowRate.mockImplementation((value, decimals = 0) => {
      if (value === null || value === undefined) {
        return "—";
      }

      return `${Number(value).toFixed(decimals)}%`;
    });
  });

  /* =====================================================
     BASIC RENDERING
  ===================================================== */

  test("renders the personalized greeting", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /hi admin/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /welcome/i,
      }),
    ).toBeInTheDocument();
  });

  test("uses DEMO_USER when user name is unavailable", () => {
    useUserType.mockReturnValue({
      isDark: false,

      user: {},
    });

    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /hi demo user/i,
      }),
    ).toBeInTheDocument();
  });

  test("renders main dashboard sections", () => {
    renderPage();

    expect(screen.getByText("Security Health Pulse")).toBeInTheDocument();

    expect(screen.getByText("Latest Campaign")).toBeInTheDocument();

    expect(screen.getByText("Email Reach Rate")).toBeInTheDocument();

    expect(screen.getByText("Open Rate")).toBeInTheDocument();

    expect(screen.getByText("Compromised Rate")).toBeInTheDocument();

    expect(screen.getByText("Trained Rate")).toBeInTheDocument();
  });

  test("calls useHomeDashboard with the initial period", () => {
    renderPage();

    expect(mockUseHomeDashboard).toHaveBeenCalledWith("Current Quarter");
  });

  /* =====================================================
     QUICK ACCESS NAVIGATION
  ===================================================== */

  test("navigates to Start Campaign", () => {
    renderPage();

    const button = screen
      .getByText("New", {
        selector: "span",
      })
      .closest("button");

    expect(button).toBeInTheDocument();

    expect(button).toHaveTextContent(/new\s*campaign/i);

    fireEvent.click(button);

    expect(mockNavigate).toHaveBeenCalledWith("/start-campaign");
  });

  test("navigates to Create Scenario", () => {
    renderPage();

    const button = screen
      .getByText("Create", {
        selector: "span",
      })
      .closest("button");

    expect(button).toBeInTheDocument();

    expect(button).toHaveTextContent(/create\s*scenario/i);

    fireEvent.click(button);

    expect(mockNavigate).toHaveBeenCalledWith("/create-scenario");
  });

  test("navigates to My Space", () => {
    renderPage();

    const button = screen
      .getByText("My", {
        selector: "span",
      })
      .closest("button");

    expect(button).toBeInTheDocument();

    expect(button).toHaveTextContent(/my\s*space/i);

    fireEvent.click(button);

    expect(mockNavigate).toHaveBeenCalledWith("/my-space");
  });

  /* =====================================================
     SUMMARY VALUES
  ===================================================== */

  test("renders campaign summary values", () => {
    renderPage();

    // Number of evaluated campaigns
    expect(screen.getByText(/Out of 7 Campaigns/i)).toBeInTheDocument();

    // Total campaign breakdown
    expect(screen.getByText("Active 3")).toBeInTheDocument();

    expect(screen.getByText("Closed 7")).toBeInTheDocument();

    // Security fitness rates
    expect(screen.getByText("68.5%")).toBeInTheDocument();

    expect(screen.getAllByText("12.4%").length).toBeGreaterThanOrEqual(1);

    expect(screen.getByText("19.1%")).toBeInTheDocument();

    // Mini gauges
    expect(screen.getByText("97%")).toBeInTheDocument();

    expect(screen.getByText("72%")).toBeInTheDocument();

    expect(screen.getByText("11%")).toBeInTheDocument();

    expect(screen.getByText("85%")).toBeInTheDocument();
  });

  test("renders singular Campaign label when evaluated count is one", () => {
    setDashboardData({
      summary: {
        ...defaultSummary,
        evaluated: 1,
      },
    });

    renderPage();

    expect(screen.getByText("Out of 1 Campaign")).toBeInTheDocument();
  });

  test("renders plural Campaigns label when evaluated count is greater than one", () => {
    renderPage();

    expect(screen.getByText("Out of 7 Campaigns")).toBeInTheDocument();
  });

  /* =====================================================
     LOADING AND ERROR STATES
  ===================================================== */

  test("shows loading values while dashboard is loading", () => {
    setDashboardData({
      loading: true,

      latest: {
        ...defaultLatest,

        loaded: false,

        // Important:
        // Loading text is rendered only
        // when there are no locations.
        locations: [],
      },
    });

    renderPage();

    expect(screen.getAllByText("…").length).toBeGreaterThan(0);

    expect(screen.getByText("Loading…")).toBeInTheDocument();

    expect(mockUseHomeDashboard).toHaveBeenCalledWith("Current Quarter");
  });

  test("shows dashboard error message", () => {
    setDashboardData({
      error: new Error("Dashboard unavailable"),
    });

    renderPage();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load the campaigns",
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The numbers below are empty",
    );
  });

  /* =====================================================
     PERIOD MENU
  ===================================================== */

  test("opens period selection menu", () => {
    renderPage();

    const button = screen.getByRole("button", {
      name: /choose the period/i,
    });

    expect(button).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(button);

    expect(button).toHaveAttribute("aria-expanded", "true");

    expect(screen.getByRole("listbox")).toBeInTheDocument();

    expect(
      screen.getByRole("option", {
        name: "Previous Quarter",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("option", {
        name: "Current Year",
      }),
    ).toBeInTheDocument();
  });

  test("changes the selected period", async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /choose the period/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("option", {
        name: "Previous Quarter",
      }),
    );

    expect(screen.getByText("Previous Quarter")).toBeInTheDocument();

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(mockUseHomeDashboard).toHaveBeenLastCalledWith("Previous Quarter");
    });
  });

  test("closes the period menu when clicking outside", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /choose the period/i,
      }),
    );

    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  test("does not close period menu when clicking inside it", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /choose the period/i,
      }),
    );

    const listbox = screen.getByRole("listbox");

    fireEvent.mouseDown(listbox);

    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  /* =====================================================
     LATEST CAMPAIGN
  ===================================================== */

  test("renders latest campaign details", () => {
    renderPage();

    expect(screen.getByText(/CMP-2026-001/i)).toBeInTheDocument();

    expect(
      screen.getByText(/November Phishing Awareness/i),
    ).toBeInTheDocument();

    expect(screen.getByText(/Credential Harvesting/i)).toBeInTheDocument();

    expect(screen.getByText(/10 November 2026/i)).toBeInTheDocument();

    expect(screen.getByText(/Live \(Not Ended\)/i)).toBeInTheDocument();

    expect(screen.getByText("Live")).toBeInTheDocument();
  });

  test("renders latest campaign metrics", () => {
    renderPage();

    expect(screen.getByText("Emails Sent")).toBeInTheDocument();

    expect(screen.getByText("Opened/Read")).toBeInTheDocument();

    expect(screen.getByText("Phished/Trapped")).toBeInTheDocument();

    expect(screen.getByText("Reported")).toBeInTheDocument();

    expect(screen.getAllByText("1000").length).toBeGreaterThanOrEqual(1);

    expect(screen.getByText("720")).toBeInTheDocument();

    expect(screen.getByText("125")).toBeInTheDocument();

    expect(screen.getByText("410")).toBeInTheDocument();

    expect(screen.getByText("17.4%")).toBeInTheDocument();
  });

  test("shows Completed when latest campaign is no longer live", () => {
    setDashboardData({
      latest: {
        ...defaultLatest,
        live: false,
      },
    });

    renderPage();

    expect(screen.getByText("Completed")).toBeInTheDocument();

    expect(screen.getByText(/10 December 2026/i)).toBeInTheDocument();
  });

  test("shows empty latest-campaign values when no campaign exists", () => {
    setDashboardData({
      latest: null,
    });

    renderPage();

    expect(
      screen.getByText(/no campaign has been sent yet/i),
    ).toBeInTheDocument();

    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    expect(screen.getByText("No locations yet")).toBeInTheDocument();
  });

  test("shows waiting state when latest campaign has not loaded", () => {
    setDashboardData({
      latest: {
        loaded: false,
        live: true,
        locations: [],
      },
    });

    renderPage();

    expect(screen.getByText("Loading…")).toBeInTheDocument();

    expect(screen.getAllByText("…").length).toBeGreaterThan(0);
  });

  /* =====================================================
     LOCATIONS AND MAP
  ===================================================== */

  test("renders campaign target locations", () => {
    renderPage();

    expect(screen.getByText("India - Hook Rate 12.4%")).toBeInTheDocument();

    expect(
      screen.getByText("United Kingdom - Hook Rate 8.2%"),
    ).toBeInTheDocument();

    expect(screen.getByText("Atlantis - Hook Rate 25.0%")).toBeInTheDocument();
  });

  test("renders map markers only for known country coordinates", () => {
    renderPage();

    const markers = screen.getAllByTestId("map-marker");

    // India and United Kingdom have coordinates.
    // Atlantis is listed but does not have map coordinates.
    expect(markers).toHaveLength(2);

    expect(markers[0]).toHaveAttribute(
      "data-coordinates",
      JSON.stringify([78.96, 20.59]),
    );

    expect(markers[1]).toHaveAttribute(
      "data-coordinates",
      JSON.stringify([-2.24, 54.5]),
    );
  });

  test("renders the world map", () => {
    renderPage();

    expect(screen.getByTestId("world-map")).toBeInTheDocument();

    expect(screen.getByTestId("geography-mock-country")).toBeInTheDocument();
  });

  /* =====================================================
     PROGRESS WIDTHS
  ===================================================== */

  test("clamps percentage progress widths between zero and one hundred", () => {
    setDashboardData({
      latest: {
        ...defaultLatest,

        openPercent: 150,

        clickedPercent: -20,

        reportedPercent: 55,
      },
    });

    const { container } = renderPage();

    const progressBars = Array.from(
      container.querySelectorAll('div[style*="width"]'),
    );

    expect(progressBars.some((element) => element.style.width === "100%")).toBe(
      true,
    );

    expect(progressBars.some((element) => element.style.width === "0%")).toBe(
      true,
    );

    expect(progressBars.some((element) => element.style.width === "55%")).toBe(
      true,
    );
  });

  /* =====================================================
     THEME
  ===================================================== */

  test("uses light-mode background image", () => {
    const { container } = renderPage();

    const lightCard = Array.from(container.querySelectorAll("div")).find(
      (element) =>
        element.style.backgroundImage.includes("home-card-light.webp"),
    );

    expect(lightCard).toBeTruthy();
  });

  test("uses dark-mode background image", () => {
    useUserType.mockReturnValue({
      isDark: true,

      user: {
        UserName: "admin",
        role: "Admin",
      },
    });

    const { container } = renderPage();

    const darkCard = Array.from(container.querySelectorAll("div")).find(
      (element) =>
        element.style.backgroundImage.includes("home-card-dark.webp"),
    );

    expect(darkCard).toBeTruthy();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /hi admin/i,
      }),
    ).toBeInTheDocument();
  });
});
