import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import GamificationEngine from "./GamificationEngine";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { useGamificationRules } from "../../services/useGamificationRules";

const {
  mockNavigate,
  mockUseLocation,
  mockUpdateRule,
  mockActorFor,
  mockEventName,
  mockGetCampaign,
  mockSetPoints,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseLocation: vi.fn(),
  mockUpdateRule: vi.fn(),
  mockActorFor: vi.fn(),
  mockEventName: vi.fn(),
  mockGetCampaign: vi.fn(),
  mockSetPoints: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,

    useNavigate: () => mockNavigate,

    useLocation: () => mockUseLocation(),
  };
});

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/useGamificationRules", () => ({
  useGamificationRules: vi.fn(),
}));

vi.mock("../../services/api", () => ({
  api: {
    gamificationRules: {
      update: mockUpdateRule,
    },
    campaigns: {
      get: mockGetCampaign,
      setPoints: mockSetPoints,
    },
  },
}));

vi.mock("../../services/identity", () => ({
  actorFor: mockActorFor,
}));

vi.mock("../../services/gamificationPoints", () => ({
  GAMIFICATION_EVENTS: ["Opened", "Clicked", "Compromised", "Reported", "Trained", "Evaluated"],
  eventName: mockEventName,
}));

vi.mock("./GamificationData.json", () => ({
  default: [
    {
      EventOperation: "opened",
      PointsAssigned: 5,
      LastModifiedOn: "10-Nov-2026",
      ModifiedBy: "initial.admin@vodafone.com",
    },
    {
      EventOperation: "clicked",
      PointsAssigned: -25,
      LastModifiedOn: "11-Nov-2026",
      ModifiedBy: "initial.admin@vodafone.com",
    },
    {
      EventOperation: "compromised",
      PointsAssigned: -60,
      LastModifiedOn: "12-Nov-2026",
      ModifiedBy: "initial.admin@vodafone.com",
    },
    {
      EventOperation: "reported",
      PointsAssigned: 90,
      LastModifiedOn: "13-Nov-2026",
      ModifiedBy: "initial.admin@vodafone.com",
    },
    {
      EventOperation: "trained",
      PointsAssigned: 35,
      LastModifiedOn: "14-Nov-2026",
      ModifiedBy: "initial.admin@vodafone.com",
    },
    {
      EventOperation: "evaluated",
      PointsAssigned: 40,
      LastModifiedOn: "15-Nov-2026",
      ModifiedBy: "initial.admin@vodafone.com",
    },
  ],
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => <>{children}</>,

  motion: {
    div: ({ children, initial, animate, transition, exit, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message, type, duration, onClose }) => (
    <div role="alert" data-type={type} data-duration={duration}>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

const savedRules = [
  {
    EventOperation: "opened",
    PointsAssigned: 10,
    LastModifiedOn: "20-Nov-2026",
    ModifiedBy: "admin@vodafone.com",
  },
  {
    EventOperation: "clicked",
    PointsAssigned: -35,
    LastModifiedOn: "21-Nov-2026",
    ModifiedBy: "admin@vodafone.com",
  },
  {
    EventOperation: "compromised",
    PointsAssigned: -55,
    LastModifiedOn: "22-Nov-2026",
    ModifiedBy: "admin@vodafone.com",
  },
  {
    EventOperation: "reported",
    PointsAssigned: 85,
    LastModifiedOn: "23-Nov-2026",
    ModifiedBy: "admin@vodafone.com",
  },
  {
    EventOperation: "trained",
    PointsAssigned: 30,
    LastModifiedOn: "24-Nov-2026",
    ModifiedBy: "admin@vodafone.com",
  },
  {
    EventOperation: "evaluated",
    PointsAssigned: 45,
    LastModifiedOn: "25-Nov-2026",
    ModifiedBy: "admin@vodafone.com",
  },
];

const currentUser = {
  email: "admin@vodafone.com",
  name: "Admin User",
  role: "Admin",
};

const currentActorData = {
  email: "admin@vodafone.com",
  name: "Admin User",
  role: "Admin",
};

/* =========================================================
   HELPERS
========================================================= */

const renderPage = () => {
  return render(<GamificationEngine />);
};

const getPointInputs = () => {
  return screen.getAllByRole("spinbutton");
};

const getUpdateButtons = () => {
  return screen.getAllByRole("button", {
    name: /^update$/i,
  });
};

const getOpenedInput = () => {
  return getPointInputs()[0];
};

const getClickedInput = () => {
  return getPointInputs()[1];
};

const getOpenedUpdateButton = () => {
  return getUpdateButtons()[0];
};

describe("GamificationEngine", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      isDark: false,
      user: currentUser,
    });

    mockUseLocation.mockReturnValue({
      pathname: "/gamification",
      state: null,
    });

    useGamificationRules.mockReturnValue({
      rows: savedRules,
      error: null,
    });

    mockActorFor.mockReturnValue(currentActorData);

    mockEventName.mockImplementation(
      (id) => `GAMIFICATION_${id.toUpperCase()}`,
    );

    mockUpdateRule.mockResolvedValue({
      EventOperation: "opened",
      PointsAssigned: 15,
      LastModifiedOn: "30-Nov-2026",
      ModifiedBy: "admin@vodafone.com",
    });
  });

  test("renders the page heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /gamification engine/i,
      }),
    ).toBeInTheDocument();
  });

  test("renders all six gamification rules", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /^opened$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /^clicked$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /^compromised$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /^reported$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /^trained$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /^evaluated$/i,
      }),
    ).toBeInTheDocument();

    expect(getPointInputs()).toHaveLength(6);

    expect(getUpdateButtons()).toHaveLength(6);
  });

  /* =====================================================
     SAVED RULE SYNCHRONIZATION
  ===================================================== */

  test("loads saved rule values from useGamificationRules", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    expect(getClickedInput()).toHaveValue(-35);

    expect(getPointInputs()[2]).toHaveValue(-55);

    expect(getPointInputs()[3]).toHaveValue(85);

    expect(getPointInputs()[4]).toHaveValue(30);

    expect(getPointInputs()[5]).toHaveValue(45);
  });

  test("uses bundled JSON values when saved rules have not loaded", () => {
    useGamificationRules.mockReturnValue({
      rows: null,
      error: null,
    });

    renderPage();

    expect(getOpenedInput()).toHaveValue(5);

    expect(getClickedInput()).toHaveValue(-25);

    expect(getPointInputs()[2]).toHaveValue(-60);

    expect(getPointInputs()[3]).toHaveValue(90);
  });

  test("uses default value when a saved rule is missing", async () => {
    useGamificationRules.mockReturnValue({
      rows: [
        {
          EventOperation: "opened",
          PointsAssigned: 12,
          LastModifiedOn: "30-Nov-2026",
        },
      ],
      error: null,
    });

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(12);
    });

    // CLICKED falls back to BASE_RULES_CONFIG
    expect(getClickedInput()).toHaveValue(-30);
  });

  test("shows a warning when saved rules cannot be loaded", () => {
    useGamificationRules.mockReturnValue({
      rows: null,
      error: new Error("Rules service unavailable"),
    });

    renderPage();

    expect(
      screen.getByText(/could not load the saved scores/i),
    ).toHaveTextContent("Rules service unavailable");

    expect(screen.getByText(/showing the default scores/i)).toBeInTheDocument();
  });

  test("increases opened points by five", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    const increaseButtons = screen.getAllByTitle("Increase 5 pts");

    fireEvent.click(increaseButtons[0]);

    expect(getOpenedInput()).toHaveValue(15);
  });

  test("decreases clicked points by five", async () => {
    renderPage();

    await waitFor(() => {
      expect(getClickedInput()).toHaveValue(-35);
    });

    const decreaseButtons = screen.getAllByTitle("Decrease 5 pts");

    fireEvent.click(decreaseButtons[1]);

    expect(getClickedInput()).toHaveValue(-40);
  });

  test("allows direct numeric input", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "25",
      },
    });

    expect(getOpenedInput()).toHaveValue(25);
  });

  test("rejects an empty points value", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "",
      },
    });

    fireEvent.click(getOpenedUpdateButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a whole number of points for OPENED",
    );

    expect(screen.getByRole("alert")).toHaveAttribute("data-type", "error");

    expect(mockUpdateRule).not.toHaveBeenCalled();
  });

  test("rejects a decimal points value", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "12.5",
      },
    });

    fireEvent.click(getOpenedUpdateButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a whole number of points for OPENED",
    );

    expect(mockUpdateRule).not.toHaveBeenCalled();
  });

  test("updates a gamification rule", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "15",
      },
    });

    fireEvent.click(getOpenedUpdateButton());

    await waitFor(() => {
      expect(mockUpdateRule).toHaveBeenCalledWith(
        "GAMIFICATION_OPENED",
        15,
        currentActorData,
        undefined, // no version read (an older API): nothing to check against
      );
    });

    expect(mockEventName).toHaveBeenCalledWith("opened");

    expect(mockActorFor).toHaveBeenCalledWith(currentUser);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Updated OPENED to +15 points",
    );

    expect(screen.getByRole("alert")).toHaveAttribute("data-type", "success");
  });

  test("uses the points returned by the API", async () => {
    mockUpdateRule.mockResolvedValueOnce({
      EventOperation: "opened",
      PointsAssigned: 20,
      LastModifiedOn: "30-Nov-2026",
      ModifiedBy: "security.admin@vodafone.com",
    });

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "15",
      },
    });

    fireEvent.click(getOpenedUpdateButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Updated OPENED to +20 points",
    );

    expect(screen.getByText("+20")).toBeInTheDocument();

    expect(
      screen.getByText(/last modified on: 30-Nov-2026/i),
    ).toBeInTheDocument();
  });

  test("formats negative points without a plus sign", async () => {
    mockUpdateRule.mockResolvedValueOnce({
      EventOperation: "clicked",
      PointsAssigned: -40,
      LastModifiedOn: "30-Nov-2026",
    });

    renderPage();

    await waitFor(() => {
      expect(getClickedInput()).toHaveValue(-35);
    });

    fireEvent.change(getClickedInput(), {
      target: {
        value: "-40",
      },
    });

    fireEvent.click(getUpdateButtons()[1]);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Updated CLICKED to -40 points",
    );
  });

  test("shows saving state while update is running", async () => {
    let resolveUpdate;

    mockUpdateRule.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "15",
      },
    });

    fireEvent.click(getOpenedUpdateButton());

    const savingButton = await screen.findByRole("button", {
      name: /saving/i,
    });

    expect(savingButton).toBeDisabled();

    // Only the rule being saved should be disabled.
    const otherUpdateButtons = screen.getAllByRole("button", {
      name: /^update$/i,
    });

    expect(otherUpdateButtons[0]).toBeEnabled();

    resolveUpdate({
      EventOperation: "opened",
      PointsAssigned: 15,
      LastModifiedOn: "30-Nov-2026",
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("button", {
          name: /saving/i,
        }),
      ).not.toBeInTheDocument();
    });

    expect(
      screen.getAllByRole("button", {
        name: /^update$/i,
      }),
    ).toHaveLength(6);
  });

  test("prevents the same rule from being submitted again while saving", async () => {
    mockUpdateRule.mockImplementationOnce(() => new Promise(() => {}));

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.click(getOpenedUpdateButton());

    const savingButton = await screen.findByRole("button", {
      name: /saving/i,
    });

    fireEvent.click(savingButton);

    expect(mockUpdateRule).toHaveBeenCalledTimes(1);
  });

  test("shows an error Toast when update fails", async () => {
    mockUpdateRule.mockRejectedValueOnce(
      new Error("Unable to save gamification rule"),
    );

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.click(getOpenedUpdateButton());

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent("Unable to save gamification rule");

    expect(alert).toHaveAttribute("data-type", "error");

    expect(getOpenedUpdateButton()).toBeEnabled();
  });

  test("uses default error message when API error has no message", async () => {
    mockUpdateRule.mockRejectedValueOnce({});

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.click(getOpenedUpdateButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not update OPENED",
    );
  });

  test("closes the Toast", async () => {
    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    fireEvent.change(getOpenedInput(), {
      target: {
        value: "",
      },
    });

    fireEvent.click(getOpenedUpdateButton());

    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("does not show Back to campaign without returnTo route state", () => {
    renderPage();

    expect(
      screen.queryByRole("button", {
        name: /back to campaign/i,
      }),
    ).not.toBeInTheDocument();
  });

  test("shows Back to campaign when returnTo is supplied", () => {
    mockUseLocation.mockReturnValue({
      pathname: "/gamification",

      state: {
        returnTo: "/start-campaign/details",
      },
    });

    renderPage();

    expect(
      screen.getByRole("button", {
        name: /back to campaign/i,
      }),
    ).toBeInTheDocument();
  });

  test("navigates to the supplied campaign route", () => {
    mockUseLocation.mockReturnValue({
      pathname: "/gamification",

      state: {
        returnTo: "/start-campaign/details",
      },
    });

    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to campaign/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/start-campaign/details");
  });

  test("renders successfully in dark mode", async () => {
    useUserType.mockReturnValue({
      isDark: true,
      user: currentUser,
    });

    renderPage();

    await waitFor(() => {
      expect(getOpenedInput()).toHaveValue(10);
    });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /gamification engine/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /^opened$/i,
      }),
    ).toBeInTheDocument();
  });
});


describe("GamificationEngine: two people changing the points", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUserType.mockReturnValue({ isDark: false, user: currentUser });
    mockUseLocation.mockReturnValue({ pathname: "/gamification", state: null });
    mockActorFor.mockReturnValue(currentActorData);
    mockEventName.mockImplementation((id) => `GAMIFICATION_${id.toUpperCase()}`);
  });

  test("sends back the version it read, and shows the rules as they are now when someone saved first", async () => {
    useGamificationRules.mockReturnValue({ rows: savedRules, version: 4, error: null });
    const now = savedRules.map((r, i) => (i === 0 ? { ...r, PointsAssigned: 7, ModifiedBy: "b@x.com" } : r));
    mockUpdateRule.mockRejectedValueOnce(
      Object.assign(new Error("Someone else changed the Gamification Engine's points"), {
        status: 409,
        payload: { data: now, version: 5 },
      }),
    );
    renderPage();
    await waitFor(() => expect(getOpenedInput()).toHaveValue(10));
    fireEvent.change(getOpenedInput(), { target: { value: "15" } });
    fireEvent.click(getOpenedUpdateButton());
    await waitFor(() =>
      expect(mockUpdateRule).toHaveBeenCalledWith("GAMIFICATION_OPENED", 15, currentActorData, 4),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed");
    await waitFor(() => expect(getOpenedInput()).toHaveValue(7));

    // the next change goes against the version handed back
    mockUpdateRule.mockResolvedValueOnce({ data: { ...now[0], PointsAssigned: 20 }, version: 6 });
    fireEvent.change(getOpenedInput(), { target: { value: "20" } });
    fireEvent.click(getOpenedUpdateButton());
    await waitFor(() =>
      expect(mockUpdateRule).toHaveBeenLastCalledWith("GAMIFICATION_OPENED", 20, currentActorData, 5),
    );
  });
});


describe("GamificationEngine: one campaign's own points (opened from the wizard)", () => {
  const OWN = { Opened: 5, Clicked: -10, Compromised: -20, Reported: 100, Trained: 40, Evaluated: 40 };
  const campaign = {
    campaignId: "CMP-1",
    campaignTitle: "Payroll check",
    status: "DRAFT",
    createdBy: "cara@x.example",
    pointsRules: OWN,
    pointsVersion: 3,
  };
  const creator = { role: "Campaign Creator", UserEMailID: "cara@x.example" };

  beforeEach(() => {
    vi.clearAllMocks();
    useUserType.mockReturnValue({ isDark: false, user: creator });
    mockUseLocation.mockReturnValue({
      pathname: "/gamification",
      state: { returnTo: "/start-campaign/details", campaignId: "CMP-1" },
    });
    useGamificationRules.mockReturnValue({ rows: savedRules, version: 1, points: {}, error: null });
    mockActorFor.mockReturnValue("cara@x.example");
    mockEventName.mockImplementation((id) => id.charAt(0).toUpperCase() + id.slice(1));
  });

  test("shows this campaign's points on the same cards and saves them on the campaign, not the engine", async () => {
    mockGetCampaign.mockResolvedValue(campaign);
    mockSetPoints.mockResolvedValue({ pointsRules: { ...OWN, Opened: 15 }, pointsVersion: 4 });
    renderPage();
    expect(await screen.findByText(/GAMIFICATION POINTS · Payroll check/)).toBeInTheDocument();
    await waitFor(() => expect(getOpenedInput()).toHaveValue(5));
    expect(getClickedInput()).toHaveValue(-10);
    expect(screen.getByTestId("points-scope")).toHaveTextContent("for this campaign only");

    fireEvent.change(getOpenedInput(), { target: { value: "15" } });
    fireEvent.click(getOpenedUpdateButton());
    await waitFor(() =>
      expect(mockSetPoints).toHaveBeenCalledWith("CMP-1", {
        points: { ...OWN, Opened: 15 },
        pointsVersion: 3,
        actor: "cara@x.example",
        role: "Campaign Creator",
      }),
    );
    expect(mockUpdateRule).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("for this campaign");

    fireEvent.click(screen.getByRole("button", { name: /back to campaign/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/start-campaign/details");
  });

  test("when someone else saved first, shows their points", async () => {
    mockGetCampaign.mockResolvedValue(campaign);
    mockSetPoints.mockRejectedValueOnce(
      Object.assign(new Error("Someone else changed this campaign's points. Reload to see them."), {
        status: 409,
        payload: { data: { pointsRules: { ...OWN, Opened: 50 }, pointsVersion: 4 } },
      }),
    );
    renderPage();
    await waitFor(() => expect(getOpenedInput()).toHaveValue(5));
    fireEvent.change(getOpenedInput(), { target: { value: "15" } });
    fireEvent.click(getOpenedUpdateButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed");
    await waitFor(() => expect(getOpenedInput()).toHaveValue(50));
  });

  test("an approved campaign's points are shown but fixed", async () => {
    mockGetCampaign.mockResolvedValue({ ...campaign, status: "APPROVED" });
    renderPage();
    await waitFor(() => expect(getOpenedInput()).toHaveValue(5));
    expect(screen.getByTestId("points-scope")).toHaveTextContent("fixed");
    expect(getOpenedUpdateButton()).toBeDisabled();
  });

  test("as the wizard's pop-up: its campaign, Done closes it, saved points go back to the wizard", async () => {
    mockUseLocation.mockReturnValue({ pathname: "/start-campaign/details", state: null });
    mockGetCampaign.mockResolvedValue(campaign);
    const saved = { pointsRules: { ...OWN, Opened: 15 }, pointsVersion: 4 };
    mockSetPoints.mockResolvedValue(saved);
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(<GamificationEngine campaignId="CMP-1" onClose={onClose} onSaved={onSaved} />);
    expect(await screen.findByText(/GAMIFICATION POINTS · Payroll check/)).toBeInTheDocument();
    await waitFor(() => expect(getOpenedInput()).toHaveValue(5));
    fireEvent.change(getOpenedInput(), { target: { value: "15" } });
    fireEvent.click(getOpenedUpdateButton());
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(screen.queryByRole("button", { name: /back to campaign/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /done/i }));
    expect(onClose).toHaveBeenCalled();
  });

  test("opened from the menu it is the engine: the defaults for new campaigns", async () => {
    mockUseLocation.mockReturnValue({ pathname: "/gamification", state: null });
    useUserType.mockReturnValue({ isDark: false, user: { role: "Admin" } });
    renderPage();
    expect(screen.getByText("GAMIFICATION ENGINE")).toBeInTheDocument();
    expect(screen.getByTestId("points-scope")).toHaveTextContent("every new campaign starts with these");
    expect(mockGetCampaign).not.toHaveBeenCalled();
  });
});
