import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, test, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom";
import { BrowserRouter } from "react-router-dom";

import Announcement from "./Announcement";

/* USER TYPE MOCK */

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: {
      name: "Admin User",
      role: "Admin",
    },
    isDark: false,
    hasAccess: () => true,
  }),
}));

/* ANNOUNCEMENT SERVICE MOCK */

vi.mock("../../services/announcements", () => ({
  announcementTemplatesLive: {
    announcement: [
      {
        id: "1",

        announcementScenarioId: "ANN-001",

        announcementScenarioName: "Phishing Alert Notice",

        announcementDescription: "Learn how to identify phishing emails.",

        announcementCampaignDescription: "Phishing awareness campaign",

        announcementCampaignType: "Email",

        announcementTargetAudience: "All Employees",

        announcementDifficulty: "Low",

        announcementCreatedOn: "2-Jan-26",

        announcementSenderEmailId: "security@vodafone.com",

        announcementSenderName: "Security Team",

        announcementEmailSubject: "Phishing Alert",

        announcementEmailBody: "<p>Hello {{userName}}</p>",

        announcementCoverImageID: "cover1.png",

        announcementLandingPageId: "LP-001",

        announcementTrainingId: "TP-001",

        intensityColor: "red",
      },

      {
        id: "2",

        announcementScenarioId: "ANN-002",

        announcementScenarioName: "Password Policy Update",

        announcementDescription: "Password security policy update.",

        announcementCampaignDescription: "Password policy campaign",

        announcementCampaignType: "Policy",

        announcementTargetAudience: "IT Staff",

        announcementDifficulty: "Medium",

        announcementCreatedOn: "5-Jan-26",

        announcementSenderEmailId: "policy@vodafone.com",

        announcementSenderName: "Policy Team",

        announcementEmailSubject: "Password Policy Update",

        announcementEmailBody: "<p>Password policy content</p>",

        announcementCoverImageID: "",

        announcementLandingPageId: "LP-002",

        announcementTrainingId: "TP-002",

        intensityColor: "green",
      },
    ],
  },

  useAnnouncementData: vi.fn(),
}));

/* CAMPAIGN TYPE MOCK */

vi.mock("../../services/campaignTypes", () => ({
  TYPE_NAMES: ["Email", "Policy"],
}));

/* TARGET AUDIENCE MOCK */

vi.mock("../../services/scenarioOptions", () => ({
  TARGET_AUDIENCES: [
    {
      name: "All Employees",
    },
    {
      name: "IT Staff",
    },
  ],

  namesOf: (arr) => arr.map((item) => item.name),
}));

/* NAVIGATION MOCK */

const mockNavigate = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,

    useNavigate: () => mockNavigate,
  };
});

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

/* TEST SUITE */

describe("Announcement Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    localStorage.clear();

    document.documentElement.classList.remove("dark");
  });

  /* COMMON RENDER METHOD */

  const renderPage = () =>
    render(
      <BrowserRouter>
        <Announcement />
      </BrowserRouter>,
    );

  /* TEST 1: PAGE SHOULD RENDER */

  test("renders Announcement Template heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /announcement template/i,
      }),
    ).toBeInTheDocument();
  });

  /* TEST 2: ANNOUNCEMENTS SHOULD RENDER */

  test("renders mocked announcement templates on screen", () => {
    renderPage();

    expect(screen.getByText("Phishing Alert Notice")).toBeInTheDocument();

    expect(screen.getByText("Password Policy Update")).toBeInTheDocument();
  });

  /* TEST 3: SCENARIO IDs SHOULD RENDER */

  test("renders announcement scenario IDs", () => {
    renderPage();

    expect(screen.getByText("ANN-001")).toBeInTheDocument();

    expect(screen.getByText("ANN-002")).toBeInTheDocument();
  });

  /* TEST 4: CAMPAIGN FILTER SHOULD BE OPEN */

  test("campaign type filter is open by default", () => {
    renderPage();

    expect(
      screen.getByRole("checkbox", {
        name: "Email",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("checkbox", {
        name: "Policy",
      }),
    ).toBeInTheDocument();
  });

  /* TEST 5: FILTER BY EMAIL */

  test("filters templates when Email checkbox is clicked", () => {
    renderPage();

    const emailCheckbox = screen.getByRole("checkbox", {
      name: "Email",
    });

    fireEvent.click(emailCheckbox);

    expect(emailCheckbox).toBeChecked();

    expect(screen.getByText("Phishing Alert Notice")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Policy Update"),
    ).not.toBeInTheDocument();
  });

  /* TEST 6: FILTER BY POLICY */

  test("filters templates when Policy checkbox is clicked", () => {
    renderPage();

    const policyCheckbox = screen.getByRole("checkbox", {
      name: "Policy",
    });

    fireEvent.click(policyCheckbox);

    expect(policyCheckbox).toBeChecked();

    expect(screen.getByText("Password Policy Update")).toBeInTheDocument();

    expect(screen.queryByText("Phishing Alert Notice")).not.toBeInTheDocument();
  });

  /* TEST 7: SEARCH */

  test("filters announcements using search input", () => {
    renderPage();

    const searchInput = screen.getByPlaceholderText("Type here");

    fireEvent.change(searchInput, {
      target: {
        value: "Phishing",
      },
    });

    expect(screen.getByText("Phishing Alert Notice")).toBeInTheDocument();

    expect(
      screen.queryByText("Password Policy Update"),
    ).not.toBeInTheDocument();
  });

  /* TEST 8: NO RESULTS */

  test("shows no announcements found when search does not match", () => {
    renderPage();

    const searchInput = screen.getByPlaceholderText("Type here");

    fireEvent.change(searchInput, {
      target: {
        value: "Not Existing Announcement",
      },
    });

    expect(screen.getByText("No announcements found.")).toBeInTheDocument();
  });

  /* TEST 9: CLEAR ALL */

  test("clears selected filters", () => {
    renderPage();

    const emailCheckbox = screen.getByRole("checkbox", {
      name: "Email",
    });

    const clearButton = screen.getByRole("button", {
      name: /clear all/i,
    });

    expect(clearButton).toBeDisabled();

    fireEvent.click(emailCheckbox);

    expect(clearButton).toBeEnabled();

    expect(
      screen.queryByText("Password Policy Update"),
    ).not.toBeInTheDocument();

    fireEvent.click(clearButton);

    expect(screen.getByText("Phishing Alert Notice")).toBeInTheDocument();

    expect(screen.getByText("Password Policy Update")).toBeInTheDocument();
  });

  /* TEST 10: HISTORY NAVIGATION */

  test("navigates to announcement history", () => {
    renderPage();

    const historyButton = screen.getByRole("button", {
      name: /all announcement/i,
    });

    fireEvent.click(historyButton);

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/history");
  });

  /* TEST 11: USE THIS */

  test("navigates to details when Use This is clicked", () => {
    renderPage();

    const useButtons = screen.getAllByRole("button", {
      name: /use this/i,
    });

    fireEvent.click(useButtons[0]);

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/details");
  });

  /* TEST 12: LOCAL STORAGE */

  test("stores selected announcement in localStorage when Use This is clicked", () => {
    renderPage();

    const useButtons = screen.getAllByRole("button", {
      name: /use this/i,
    });

    fireEvent.click(useButtons[0]);

    const draft = JSON.parse(
      localStorage.getItem("voisshield_active_announcement_draft"),
    );

    expect(draft.announcementScenarioId).toBe("ANN-001");

    expect(draft.announcementScenarioName).toBe("Phishing Alert Notice");

    expect(draft.announcementCampaignType).toBe("Email");

    expect(draft.announcementTargetAudience).toBe("All Employees");
  });

  /* TEST 13: DETAILS MODAL */

  test("opens scenario details modal", () => {
    renderPage();

    const detailsButtons = screen.getAllByTitle("View Full Scenario Details");

    fireEvent.click(detailsButtons[0]);

    expect(
      screen.getByText("Email & Target Users Information"),
    ).toBeInTheDocument();

    expect(screen.getByText("security@vodafone.com")).toBeInTheDocument();

    expect(screen.getByText("Security Team")).toBeInTheDocument();
  });

  /* TEST 14: CLOSE DETAILS MODAL */

  test("closes scenario details modal", () => {
    renderPage();

    const detailsButtons = screen.getAllByTitle("View Full Scenario Details");

    fireEvent.click(detailsButtons[0]);

    expect(
      screen.getByText("Email & Target Users Information"),
    ).toBeInTheDocument();

    const goBackButton = screen.getByRole("button", {
      name: /go back/i,
    });

    fireEvent.click(goBackButton);

    expect(
      screen.queryByText("Email & Target Users Information"),
    ).not.toBeInTheDocument();
  });
});
