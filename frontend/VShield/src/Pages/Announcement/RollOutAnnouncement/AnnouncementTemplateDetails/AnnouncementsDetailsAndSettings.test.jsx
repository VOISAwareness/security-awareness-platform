import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";

import AnnouncementsDetailsAndSettings from "./AnnouncementsDetailsAndSettings";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import { useAnnouncementData } from "../../../../services/announcements";

const { mockNavigate } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../../../services/announcements", () => ({
  useAnnouncementData: vi.fn(),

  announcementTemplatesLive: {
    announcement: [
      {
        id: "1",
        announcementScenarioId: "ANN-001",
        announcementScenarioName: "Phishing Awareness",
        announcementDescription: "Learn how to identify phishing emails.",
      },
      {
        id: "2",
        announcementScenarioId: "ANN-002",
        announcementScenarioName: "Password Security",
        announcementDescription: "Learn how to maintain secure passwords.",
      },
    ],
  },
}));

vi.mock(
  "../../../../assets/GamificationCardLogoStartNewCamapignScreen.png",
  () => ({
    default: "gamification-logo.png",
  }),
);

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message, title, type, onClose }) => (
    <div role="alert" data-type={type}>
      <span>{title}</span>
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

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

const STORAGE_KEY = "voisshield_active_announcement_draft";

const renderPage = () => {
  return render(
    <MemoryRouter initialEntries={["/announcements/details"]}>
      <AnnouncementsDetailsAndSettings />
    </MemoryRouter>,
  );
};

const getTitleField = () => {
  return screen.getAllByPlaceholderText("Type Here")[0];
};

const getDescriptionField = () => {
  return screen.getAllByPlaceholderText("Type Here")[1];
};

const getDateInputs = (container) => {
  return container.querySelectorAll('input[type="datetime-local"]');
};

const fillRequiredForm = (container) => {
  const titleField = getTitleField();
  const descriptionField = getDescriptionField();

  const dateInputs = getDateInputs(container);

  fireEvent.change(titleField, {
    target: {
      value: "Security Awareness Campaign",
    },
  });

  fireEvent.change(descriptionField, {
    target: {
      value: "Announcement for all employees.",
    },
  });

  fireEvent.change(dateInputs[0], {
    target: {
      value: "2026-11-27T10:00",
    },
  });
};

describe("AnnouncementsDetailsAndSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      user: {
        name: "Admin User",
        role: "Admin",
      },
      isDark: false,
      hasAccess: () => true,
    });
  });

  test("renders the page heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      }),
    ).toBeInTheDocument();
  });

  test("calls useAnnouncementData when the page renders", () => {
    renderPage();

    expect(useAnnouncementData).toHaveBeenCalledTimes(1);
  });

  test("renders all campaign steps", () => {
    renderPage();

    expect(screen.getByText("Details &")).toBeInTheDocument();

    expect(screen.getByText("Settings")).toBeInTheDocument();

    expect(
      screen.getByText("Announcement", {
        selector: "span",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Email Template")).toBeInTheDocument();

    expect(screen.getByText("Review &")).toBeInTheDocument();

    expect(screen.getByText("Publish")).toBeInTheDocument();
  });

  test("renders title and description fields empty by default", () => {
    renderPage();

    expect(getTitleField()).toHaveValue("");

    expect(getDescriptionField()).toHaveValue("");
  });

  test("renders acknowledged points with default value 50", () => {
    renderPage();

    expect(screen.getByText("Acknowledged:")).toBeInTheDocument();

    expect(screen.getByText("50")).toBeInTheDocument();
  });

  test("renders the gamification image", () => {
    renderPage();

    expect(
      screen.getByRole("img", {
        name: /gamification controller/i,
      }),
    ).toBeInTheDocument();
  });

  test("keeps Auto End enabled by default", () => {
    renderPage();

    expect(
      screen.getByRole("checkbox", {
        name: /auto end post sending out all emails/i,
      }),
    ).toBeChecked();
  });

  test("keeps Test Campaign disabled by default", () => {
    renderPage();

    expect(
      screen.getByRole("checkbox", {
        name: /test campaign/i,
      }),
    ).not.toBeChecked();
  });

  test("shows title validation error when Next is clicked without a title", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please specify a Announcement Title",
    );

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("shows description validation error when description is empty", () => {
    renderPage();

    fireEvent.change(getTitleField(), {
      target: {
        value: "Security Awareness Campaign",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter a Announcement Description",
    );

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("shows start time validation error when start time is empty", () => {
    renderPage();

    fireEvent.change(getTitleField(), {
      target: {
        value: "Security Awareness Campaign",
      },
    });

    fireEvent.change(getDescriptionField(), {
      target: {
        value: "Announcement for all employees.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please select a Start Time for the Announcement",
    );

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("requires an end time when Auto End is unchecked", () => {
    const { container } = renderPage();

    fillRequiredForm(container);

    const autoEndCheckbox = screen.getByRole("checkbox", {
      name: /auto end post sending out all emails/i,
    });

    fireEvent.click(autoEndCheckbox);

    expect(autoEndCheckbox).not.toBeChecked();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      'Please specify an End Time or check "Auto End post sending out all emails"',
    );

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("closes validation toast", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("clears validation error when the user changes a field", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.change(getTitleField(), {
      target: {
        value: "New Announcement",
      },
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("saves valid details and navigates to the email step", () => {
    const { container } = renderPage();

    fillRequiredForm(container);

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /test campaign/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft).toMatchObject({
      announcementCampaignTitle: "Security Awareness Campaign",

      announcementCampaignDescription: "Announcement for all employees.",

      announcementStartTime: "2026-11-27T10:00",

      announcementEndTime: "",

      isAnnouncementTestCampaign: true,

      autoEndPostSending: true,

      announcementAcknowledged: 50,
    });

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/email");
  });

  test("saves an end time when Auto End is disabled", () => {
    const { container } = renderPage();

    fillRequiredForm(container);

    const dateInputs = getDateInputs(container);

    fireEvent.change(dateInputs[1], {
      target: {
        value: "2026-11-27T18:00",
      },
    });

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /auto end post sending out all emails/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft.announcementStartTime).toBe("2026-11-27T10:00");

    expect(storedDraft.announcementEndTime).toBe("2026-11-27T18:00");

    expect(storedDraft.autoEndPostSending).toBe(false);

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/email");
  });

  test("persists title when the title field changes", () => {
    renderPage();

    fireEvent.change(getTitleField(), {
      target: {
        value: "New Campaign Title",
      },
    });

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft.announcementCampaignTitle).toBe("New Campaign Title");
  });

  test("persists description when the description field changes", () => {
    renderPage();

    fireEvent.change(getDescriptionField(), {
      target: {
        value: "New campaign description",
      },
    });

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft.announcementCampaignDescription).toBe(
      "New campaign description",
    );
  });

  test("persists the start and end times when changed", () => {
    const { container } = renderPage();

    const dateInputs = getDateInputs(container);

    fireEvent.change(dateInputs[0], {
      target: {
        value: "2026-12-01T09:00",
      },
    });

    fireEvent.change(dateInputs[1], {
      target: {
        value: "2026-12-01T17:00",
      },
    });

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft.announcementStartTime).toBe("2026-12-01T09:00");

    expect(storedDraft.announcementEndTime).toBe("2026-12-01T17:00");
  });

  test("persists the Auto End checkbox value", () => {
    renderPage();

    const autoEndCheckbox = screen.getByRole("checkbox", {
      name: /auto end post sending out all emails/i,
    });

    fireEvent.click(autoEndCheckbox);

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft.autoEndPostSending).toBe(false);
  });

  test("persists the Test Campaign checkbox value", () => {
    renderPage();

    const testCampaignCheckbox = screen.getByRole("checkbox", {
      name: /test campaign/i,
    });

    fireEvent.click(testCampaignCheckbox);

    expect(testCampaignCheckbox).toBeChecked();

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    /*
     * Your current component persists "isTestCampaign"
     * during checkbox changes.
     */

    expect(storedDraft.isTestCampaign).toBe(true);
  });

  test("loads custom campaign details from localStorage", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        announcementCampaignTitle: "Previously Saved Custom Campaign",

        announcementCampaignDescription: "Previously saved custom description",

        announcementStartTime: "2026-11-28T09:00",

        announcementEndTime: "2026-11-28T17:00",

        isAnnouncementTestCampaign: true,

        autoEndPostSending: false,
      }),
    );

    const { container } = renderPage();

    expect(getTitleField()).toHaveValue("Previously Saved Custom Campaign");

    expect(getDescriptionField()).toHaveValue(
      "Previously saved custom description",
    );

    const dateInputs = getDateInputs(container);

    expect(dateInputs[0]).toHaveValue("2026-11-28T09:00");

    expect(dateInputs[1]).toHaveValue("2026-11-28T17:00");

    expect(
      screen.getByRole("checkbox", {
        name: /test campaign/i,
      }),
    ).toBeChecked();

    expect(
      screen.getByRole("checkbox", {
        name: /auto end post sending out all emails/i,
      }),
    ).not.toBeChecked();
  });

  test("does not populate the title when the saved title matches a scenario name", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        announcementScenarioName: "Phishing Awareness",

        announcementCampaignTitle: "Phishing Awareness",

        announcementCampaignDescription:
          "Learn how to identify phishing emails.",
      }),
    );

    renderPage();

    expect(getTitleField()).toHaveValue("");

    expect(getDescriptionField()).toHaveValue("");
  });

  test("handles invalid localStorage JSON without crashing", () => {
    localStorage.setItem(STORAGE_KEY, "{invalid-json");

    expect(() => {
      renderPage();
    }).not.toThrow();

    expect(getTitleField()).toHaveValue("");

    expect(getDescriptionField()).toHaveValue("");
  });

  test("saves current values and navigates back when the bottom Back button is clicked", () => {
    const { container } = renderPage();

    fillRequiredForm(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    );

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft).toMatchObject({
      announcementCampaignTitle: "Security Awareness Campaign",

      announcementCampaignDescription: "Announcement for all employees.",

      announcementStartTime: "2026-11-27T10:00",
    });

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  test("navigates to announcements when Back button is clicked", () => {
  renderPage();

  fireEvent.click(
    screen.getByRole("button", {
      name: /^back$/i,
    })
  );

  expect(mockNavigate).toHaveBeenCalledTimes(1);

  expect(mockNavigate).toHaveBeenCalledWith(
    "/announcements"
  );
});

  test("allows acknowledged points to be edited", () => {
    renderPage();

    const acknowledgedLabel = screen.getByText("Acknowledged:");

    const pointsSection = acknowledgedLabel.parentElement;

    const editButton = pointsSection.querySelector("button");

    fireEvent.click(editButton);

    const pointsInput = screen.getByRole("spinbutton");

    expect(pointsInput).toHaveValue(50);

    fireEvent.change(pointsInput, {
      target: {
        value: "100",
      },
    });

    expect(pointsInput).toHaveValue(100);

    const storedDraft = JSON.parse(localStorage.getItem(STORAGE_KEY));

    expect(storedDraft.announcementAcknowledged).toBe("100");
  });

  test("closes acknowledged points editing mode", () => {
    renderPage();

    const acknowledgedLabel = screen.getByText("Acknowledged:");

    const pointsSection = acknowledgedLabel.parentElement;

    fireEvent.click(pointsSection.querySelector("button"));

    expect(screen.getByRole("spinbutton")).toBeInTheDocument();

    const updatedPointsSection =
      screen.getByText("Acknowledged:").parentElement;

    fireEvent.click(updatedPointsSection.querySelector("button"));

    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();

    expect(screen.getByText("50")).toBeInTheDocument();
  });

  test("renders when dark theme is provided through user context", () => {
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
