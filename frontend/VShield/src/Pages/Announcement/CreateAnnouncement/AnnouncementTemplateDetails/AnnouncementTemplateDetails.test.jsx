import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import AnnouncementTemplateDetails from "./AnnouncementTemplateDetails";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import {
  useAnnouncementData,
} from "../../../../services/announcements";

const {
  mockNavigate,
  mockUseLocation,
  mockUseParams,
  mockPublishTemplate,
  mockUpdateTemplate,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseLocation: vi.fn(),
  mockUseParams: vi.fn(),
  mockPublishTemplate: vi.fn(),
  mockUpdateTemplate: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,

    useNavigate: () => mockNavigate,

    useLocation: () => mockUseLocation(),

    useParams: () => mockUseParams(),
  };
});

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../../../services/announcements", () => ({
  useAnnouncementData: vi.fn(),
  useNextAnnouncementId: (kind) => (kind === "TEMPLATE" ? "ANC-007" : ""),

  publishTemplate: mockPublishTemplate,

  updateTemplate: mockUpdateTemplate,

  announcementTemplatesLive: {
    announcement: [
      {
        announcementScenarioId: "ANC-001",

        announcementScenarioName: "Default Security Template",

        announcementDescription: "Default announcement description",

        announcementCampaignType: "Security Awareness",

        announcementTargetAudience: "All Employees",

        announcementSenderEmailId: "security@vodafone.com",

        announcementSenderName: "Security Team",

        announcementEmailSubject: "Security awareness notification",

        announcementEmailBody: "<p>Default security email body</p>",
      },
    ],
  },
}));

vi.mock("../../../../services/scenarioOptions", () => ({
  EMAIL_TYPES: [
    {
      name: "Security Awareness",
    },
    {
      name: "Policy Update",
    },
  ],

  TARGET_AUDIENCES: [
    {
      name: "All Employees",
    },
    {
      name: "Managers",
    },
  ],

  nameOptions: (options, selectedValue) => {
    const mappedOptions = options.map((option) => {
      const value =
        typeof option === "string" ? option : option.name || option.value;

      return {
        value,
        label: value,
      };
    });

    if (
      selectedValue &&
      !mappedOptions.some((option) => option.value === selectedValue)
    ) {
      mappedOptions.push({
        value: selectedValue,
        label: selectedValue,
      });
    }

    return mappedOptions;
  },
}));

vi.mock("../AnnouncementConstants", () => ({
  ANNOUNCEMENT_STEPS: [
    {
      id: 0,
      path: "details",
      titleLine1: "Template",
      titleLine2: "Details",
    },

    {
      id: 1,
      path: "email",
      titleLine1: "Email",
      titleLine2: "Details",
    },

    {
      id: 2,
      path: "review",
      titleLine1: "Review &",
      titleLine2: "Publish",
    },
  ],
}));

vi.mock("../AnnouncementEmailDetailsTab/AnnouncementEmailDetailsTab", () => ({
  default: ({ formData, setFormData, setErrorMsg }) => (
    <section data-testid="email-details-tab">
      <h2>Email Details Mock</h2>

      <p data-testid="email-sender-value">
        {formData.announcementSenderEmailId}
      </p>

      <p data-testid="email-subject-value">
        {formData.announcementEmailSubject}
      </p>

      <p data-testid="email-body-value">{formData.announcementEmailBody}</p>

      <button
        type="button"
        onClick={() => {
          setFormData((previous) => ({
            ...previous,

            announcementSenderEmailId: "security@vodafone.com",

            announcementSenderName: "Security Team",

            announcementEmailSubject: "Security awareness notification",

            announcementEmailBody: '<p>Security awareness email body</p><a href="{{ackLink}}">I acknowledge</a>',
          }));

          setErrorMsg("");
        }}
      >
        Fill Valid Email Details
      </button>

      <button
        type="button"
        onClick={() => {
          setFormData((previous) => ({
            ...previous,

            announcementSenderEmailId: "",

            announcementEmailSubject: "",

            announcementEmailBody: "",
          }));
        }}
      >
        Clear Email Details
      </button>

      <button
        type="button"
        onClick={() => {
          setFormData((previous) => ({
            ...previous,
            announcementSenderEmailId: "security@vodafone.com",
            announcementEmailSubject: "Security awareness notification",
            announcementEmailBody: "<p>No On-Click anywhere</p>",
          }));
        }}
      >
        Fill Email Without On-Click
      </button>
    </section>
  ),
}));

vi.mock(
  "../AnnouncementReviewPublishDashboard/AnnouncementReviewPublishDashboard",
  () => ({
    default: ({ formData }) => (
      <section data-testid="review-dashboard">
        <h2>Review Dashboard Mock</h2>

        <p data-testid="review-template-id">
          {formData.announcementScenarioId}
        </p>

        <p data-testid="review-template-name">
          {formData.announcementScenarioName}
        </p>

        <p data-testid="review-email-subject">
          {formData.announcementEmailSubject}
        </p>
      </section>
    ),
  }),
);

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ title, message, type, onClose }) => (
    <div role="alert" data-type={type}>
      <strong>{title}</strong>

      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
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

const editTemplateData = {
  announcementId: "DB-ANN-500",

  announcementScenarioId: "ANC-EDIT-500",

  announcementScenarioName: "Existing Security Template",

  announcementDescription: "Existing template description",

  announcementCampaignType: "Policy Update",

  announcementTargetAudience: "Managers",

  announcementSenderEmailId: "existing.sender@vodafone.com",

  announcementSenderName: "Existing Sender",

  announcementEmailSubject: "Existing subject",

  announcementEmailBody: '<p>Existing email body</p><a href="{{ackLink}}">I acknowledge</a>',
};

const renderPage = () => {
  return render(<AnnouncementTemplateDetails />);
};

const getTemplateIdInput = () => {
  return screen.getByPlaceholderText("Assigned when saved");
};

const getTemplateNameInput = () => {
  const inputs = screen.getAllByPlaceholderText("Type here");

  return inputs.find((element) => element.tagName.toLowerCase() === "input");
};

const getDescriptionInput = () => {
  const inputs = screen.getAllByPlaceholderText("Type here");

  return inputs.find((element) => element.tagName.toLowerCase() === "textarea");
};

// The Type and Target Audience dropdowns (GlobalComponents/DropdownSelect).
const getScenarioSelects = (container) => {
  return container.querySelectorAll('button[aria-haspopup="listbox"]');
};

const choose = (container, index, label) => {
  fireEvent.click(getScenarioSelects(container)[index]);
  fireEvent.click(screen.getByRole("option", { name: label }));
};

const fillValidScenarioDetails = (container) => {
  const templateIdInput = getTemplateIdInput();

  const templateNameInput = getTemplateNameInput();

  const descriptionInput = getDescriptionInput();

  expect(templateIdInput).toBeTruthy();
  expect(templateNameInput).toBeTruthy();
  expect(descriptionInput).toBeTruthy();

  fireEvent.change(templateNameInput, {
    target: {
      value: "Security Awareness Template",
    },
  });

  fireEvent.change(descriptionInput, {
    target: {
      value: "A security awareness announcement template.",
    },
  });

  choose(container, 0, "Security Awareness");

  choose(container, 1, "All Employees");
};

const moveToEmailStep = async (container, { fillDetails = true } = {}) => {
  if (fillDetails) {
    fillValidScenarioDetails(container);
  }

  fireEvent.click(
    screen.getByRole("button", {
      name: /^next$/i,
    }),
  );

  await waitFor(() => {
    expect(screen.getByTestId("email-details-tab")).toBeInTheDocument();
  });
};

const moveToReviewStep = async (
  container,
  { fillDetails = true, fillEmail = true } = {},
) => {
  await moveToEmailStep(container, {
    fillDetails,
  });

  if (fillEmail) {
    fireEvent.click(
      screen.getByRole("button", {
        name: /fill valid email details/i,
      }),
    );
  }

  fireEvent.click(
    screen.getByRole("button", {
      name: /^next$/i,
    }),
  );

  await waitFor(() => {
    expect(screen.getByTestId("review-dashboard")).toBeInTheDocument();
  });
};

describe("AnnouncementTemplateDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    localStorage.clear();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      isDark: false,

      user: {
        name: "Admin User",
        role: "Admin",
      },
    });

    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: null,
    });

    mockUseParams.mockReturnValue({
      step: "details",
    });

    mockPublishTemplate.mockResolvedValue({
      success: true,
    });

    mockUpdateTemplate.mockResolvedValue({
      success: true,
    });
  });

  test("renders create heading in create mode", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,

        name: /create new announcement template/i,
      }),
    ).toBeInTheDocument();
  });

  test("calls useAnnouncementData when rendered", () => {
    renderPage();

    expect(useAnnouncementData).toHaveBeenCalledTimes(1);
  });

  test("renders empty template fields in create mode", () => {
    renderPage();

    // the id it will be saved under, read-only: the server numbers it
    expect(getTemplateIdInput()).toHaveValue("ANC-007");

    expect(getTemplateIdInput()).toBeDisabled();

    expect(getTemplateNameInput()).toHaveValue("");

    expect(getDescriptionInput()).toHaveValue("");
  });

  test("shows scenario-name validation when create form is empty", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please specify a Scenario Name",
    );
  });

  test("with only a name, asks for the description next (no Template ID to type)", () => {
    renderPage();

    fireEvent.change(getTemplateNameInput(), {
      target: {
        value: "New Template",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter a Scenario Description",
    );
  });

  test("shows Email ID validation on email step", async () => {
    const { container } = renderPage();

    await moveToEmailStep(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please select an Email ID",
    );
  });

  test("needs an acknowledgement On-Click before leaving the email step", async () => {
    const { container } = renderPage();

    await moveToEmailStep(container);
    fireEvent.click(screen.getByRole("button", { name: /fill email without on-click/i }));
    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(/On-Click/);
    expect(screen.queryByTestId("review-dashboard")).not.toBeInTheDocument();
  });

  test("publishes new template using publishTemplate", async () => {
    const { container } = renderPage();

    await moveToReviewStep(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /^publish$/i,
      }),
    );

    await waitFor(() => {
      expect(mockPublishTemplate).toHaveBeenCalledTimes(1);
    });

    expect(mockUpdateTemplate).not.toHaveBeenCalled();

    expect(mockPublishTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        // none typed: the server numbers it
        announcementScenarioId: "",

        announcementScenarioName: "Security Awareness Template",

        announcementDescription: "A security awareness announcement template.",

        announcementCampaignType: "Security Awareness",

        announcementTargetAudience: "All Employees",

        announcementSenderEmailId: "security@vodafone.com",

        announcementSenderName: "Security Team",

        announcementEmailSubject: "Security awareness notification",

        announcementEmailBody: '<p>Security awareness email body</p><a href="{{ackLink}}">I acknowledge</a>',
      }),
    );
  });

  test("shows Template Launched modal after create succeeds", async () => {
    const { container } = renderPage();

    await moveToReviewStep(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /^publish$/i,
      }),
    );

    expect(
      await screen.findByRole("heading", {
        name: /template launched/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/has been successfully scheduled and published/i),
    ).toBeInTheDocument();
  });

  test("renders edit heading when edit template is provided", () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,

        name: /edit announcement template/i,
      }),
    ).toBeInTheDocument();
  });

  test("prefills fields from edit template", () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    expect(getTemplateIdInput()).toHaveValue("ANC-EDIT-500");

    expect(getTemplateNameInput()).toHaveValue("Existing Security Template");

    expect(getDescriptionInput()).toHaveValue("Existing template description");

    const selects = getScenarioSelects(container);

    expect(selects[0]).toHaveTextContent("Policy Update");

    expect(selects[1]).toHaveTextContent("Managers");
  });

  test("disables Template ID in edit mode", () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    renderPage();

    expect(getTemplateIdInput()).toBeDisabled();
  });

  test("Template ID is read-only in create mode too, showing the next ANC id", () => {
    renderPage();

    expect(getTemplateIdInput()).toBeDisabled();
    expect(getTemplateIdInput()).toHaveValue("ANC-007");
  });

  test("loads existing email values on email step in edit mode", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToEmailStep(container, {
      fillDetails: false,
    });

    expect(screen.getByTestId("email-sender-value")).toHaveTextContent(
      "existing.sender@vodafone.com",
    );

    expect(screen.getByTestId("email-subject-value")).toHaveTextContent(
      "Existing subject",
    );

    expect(screen.getByTestId("email-body-value")).toHaveTextContent(
      "Existing email body",
    );
  });

  test("shows Save button on review step in edit mode", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    expect(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /^publish$/i,
      }),
    ).not.toBeInTheDocument();
  });

  test("updates existing template instead of creating a new one", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    await waitFor(() => {
      expect(mockUpdateTemplate).toHaveBeenCalledTimes(1);
    });

    expect(mockPublishTemplate).not.toHaveBeenCalled();

    expect(mockUpdateTemplate).toHaveBeenCalledWith(
      "DB-ANN-500",

      expect.objectContaining({
        announcementScenarioId: "ANC-EDIT-500",

        announcementScenarioName: "Existing Security Template",

        announcementDescription: "Existing template description",

        announcementCampaignType: "Policy Update",

        announcementTargetAudience: "Managers",

        announcementSenderEmailId: "existing.sender@vodafone.com",

        announcementSenderName: "Existing Sender",

        announcementEmailSubject: "Existing subject",

        announcementEmailBody: '<p>Existing email body</p><a href="{{ackLink}}">I acknowledge</a>',
      }),
    );
  });

  test("uses scenario ID as update ID when announcement ID is missing", async () => {
    const editWithoutDatabaseId = {
      ...editTemplateData,

      announcementId: undefined,

      announcementScenarioId: "ANC-FALLBACK-900",
    };

    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editWithoutDatabaseId,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    await waitFor(() => {
      expect(mockUpdateTemplate).toHaveBeenCalledWith(
        "ANC-FALLBACK-900",

        expect.objectContaining({
          announcementScenarioId: "ANC-FALLBACK-900",
        }),
      );
    });
  });

  test("shows Template Updated modal after edit succeeds", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    expect(
      await screen.findByRole("heading", {
        name: /template updated/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/has been saved/i)).toBeInTheDocument();
  });

  test("shows Saving state while update request is running", async () => {
    let resolveUpdate;

    mockUpdateTemplate.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpdate = resolve;
        }),
    );

    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    const savingButton = await screen.findByRole("button", {
      name: /saving/i,
    });

    expect(savingButton).toBeDisabled();

    resolveUpdate({
      success: true,
    });

    expect(
      await screen.findByRole("heading", {
        name: /template updated/i,
      }),
    ).toBeInTheDocument();
  });

  /* =====================================================
       UPDATE FAILURE
    ===================================================== */

  test("shows error Toast when update fails", async () => {
    mockUpdateTemplate.mockRejectedValueOnce(new Error("Update failed"));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save the template: Update failed",
    );

    expect(
      screen.queryByRole("heading", {
        name: /template updated/i,
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    ).toBeEnabled();

    consoleSpy.mockRestore();
  });

  test("shows error Toast when create fails", async () => {
    mockPublishTemplate.mockRejectedValueOnce(new Error("Publish failed"));

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = renderPage();

    await moveToReviewStep(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /^publish$/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save the template: Publish failed",
    );

    expect(
      screen.getByRole("button", {
        name: /^publish$/i,
      }),
    ).toBeEnabled();

    consoleSpy.mockRestore();
  });

  test("removes draft and returns to announcements after create succeeds", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        temporary: true,
      }),
    );

    const { container } = renderPage();

    await moveToReviewStep(container);

    fireEvent.click(
      screen.getByRole("button", {
        name: /^publish$/i,
      }),
    );

    const returnButton = await screen.findByRole("button", {
      name: /return to announcement page/i,
    });

    fireEvent.click(returnButton);

    expect(localStorage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  test("removes draft and returns to announcements after edit succeeds", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        temporary: true,
      }),
    );

    mockUseLocation.mockReturnValue({
      pathname: "/new-announcement/details",

      state: {
        editTemplate: editTemplateData,
      },
    });

    const { container } = renderPage();

    await moveToReviewStep(container, {
      fillDetails: false,
      fillEmail: false,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    const returnButton = await screen.findByRole("button", {
      name: /return to announcement page/i,
    });

    fireEvent.click(returnButton);

    expect(localStorage.removeItem).toHaveBeenCalledWith(STORAGE_KEY);

    expect(mockNavigate).toHaveBeenCalledWith("/announcements");
  });

  test("navigates to announcements from header button", () => {
  renderPage();

  const backButtons = screen.getAllByRole("button", {
    name: /^back$/i,
  });

  fireEvent.click(backButtons[0]);

  expect(mockNavigate).toHaveBeenCalledWith("/announcements");
});

  test("navigates to announcements when bottom Back is clicked on first step", () => {
  renderPage();

  const backButtons = screen.getAllByRole("button", {
    name: /^back$/i,
  });

  fireEvent.click(backButtons[1]);

  expect(mockNavigate).toHaveBeenCalledWith("/announcements");
});

  test("renders successfully in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,

      user: {
        name: "Admin User",
        role: "Admin",
      },
    });

    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,

        name: /create new announcement template/i,
      }),
    ).toBeInTheDocument();

    expect(getTemplateIdInput()).toBeInTheDocument();
  });

  test("only from Review & Publish can an earlier step be clicked", async () => {
    const { container } = renderPage();
    await moveToEmailStep(container);
    // on the email step the step strip doesn't navigate
    expect(screen.queryByRole("button", { name: /^Go to step 1:/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /fill valid email details/i }));
    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^Go to step 2:/ }));
    expect(screen.getByTestId("email-details-tab")).toBeInTheDocument();
  });
});
