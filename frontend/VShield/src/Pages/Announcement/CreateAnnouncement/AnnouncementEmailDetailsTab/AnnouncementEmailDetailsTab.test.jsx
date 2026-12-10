import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import AnnouncementEmailDetailsTab from "./AnnouncementEmailDetailsTab";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import { useAnnouncementData } from "../../../../services/announcements";

const { mockSenderIdentitiesList } = vi.hoisted(() => ({
  mockSenderIdentitiesList: vi.fn(),
}));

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
        announcementSenderEmailId: "security@vodafone.com",
        announcementSenderName: "Security Team",
        announcementEmailSubject: "Security Awareness Notification",
        announcementEmailBody: "<p>Hello {{userName}}</p>",
      },
      {
        id: "2",
        announcementScenarioId: "ANN-002",
        announcementScenarioName: "Password Policy",
        announcementSenderEmailId: "policy@vodafone.com",
        announcementSenderName: "Policy Team",
        announcementEmailSubject: "Password Policy Notification",
        announcementEmailBody: "<p>Please review the password policy.</p>",
      },
    ],
  },
}));

vi.mock("../../../../services/api", () => ({
  api: {
    senderIdentities: {
      list: mockSenderIdentitiesList,
    },
  },
}));

vi.mock("../../../../services/campaignSenders", () => ({
  senderChoices: (rows, savedEmail) => {
    const choices = rows.map((row) => ({
      email: row.email,
      label: row.verified ? row.email : `${row.email} - Unverified`,
      selectable: Boolean(row.verified),
    }));

    if (savedEmail && !choices.some((choice) => choice.email === savedEmail)) {
      choices.unshift({
        email: savedEmail,
        label: savedEmail,
        selectable: true,
      });
    }

    return choices;
  },

  noVerifiedSender: (choices) => {
    return !choices.some((choice) => choice.selectable);
  },
}));

vi.mock(
  "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor",
  () => ({
    default: ({ value, onChange, placeholder }) => (
      <textarea
        aria-label="Email Body Editor"
        value={value || ""}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    ),
  }),
);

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

const defaultFormData = {
  announcementScenarioId: "ANN-001",
  announcementSenderEmailId: "",
  announcementSenderName: "",
  announcementEmailSubject: "",
  announcementEmailBody: "",
};

const TestWrapper = ({
  initialFormData = defaultFormData,
  errorSetter = vi.fn(),
}) => {
  const [formData, setFormData] = useState(initialFormData);

  return (
    <>
      <AnnouncementEmailDetailsTab
        formData={formData}
        setFormData={setFormData}
        setErrorMsg={errorSetter}
      />

      <output data-testid="current-form-data" style={{ display: "none" }}>
        {JSON.stringify(formData)}
      </output>
    </>
  );
};

const renderComponent = ({
  initialFormData = defaultFormData,
  errorSetter = vi.fn(),
} = {}) => {
  return render(
    <TestWrapper initialFormData={initialFormData} errorSetter={errorSetter} />,
  );
};

const readCurrentFormData = () => {
  return JSON.parse(screen.getByTestId("current-form-data").textContent);
};

const readSavedDraft = () => {
  const storedValue = localStorage.getItem(STORAGE_KEY);

  return storedValue ? JSON.parse(storedValue) : null;
};

// The Email ID dropdown (GlobalComponents/DropdownSelect), opened: its list.
const openEmailSelect = () => {
  fireEvent.click(screen.getByRole("button", { name: /select email/i }));
  return screen.getByRole("listbox", { name: "Email ID" });
};

const getSenderNameInput = (container) => {
  return container.querySelectorAll('input[type="text"]')[0];
};

const getSubjectInput = (container) => {
  // The subject is a 3-row textarea, as Create Scenario's is.
  return container.querySelector("textarea");
};

const waitForSenderLoading = async () => {
  await waitFor(() => {
    expect(
      screen.queryByText(
        "Loading Email IDs…"
      )
    ).not.toBeInTheDocument();
  });
};

describe("AnnouncementEmailDetailsTab", () => {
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

    mockSenderIdentitiesList.mockResolvedValue([
      {
        email: "security@vodafone.com",
        verified: true,
      },
      {
        email: "policy@vodafone.com",
        verified: true,
      },
      {
        email: "unverified@vodafone.com",
        verified: false,
      },
    ]);
  });

  test("renders the Email Details section", async () => {
  renderComponent();

  await waitForSenderLoading();

  expect(
    screen.getByText(/^Email ID$/i)
  ).toBeInTheDocument();

  expect(
    screen.getByText(/^Sender Name$/i)
  ).toBeInTheDocument();

  expect(
    screen.getByText(/^Email Subject$/i)
  ).toBeInTheDocument();

  expect(
    screen.getByText(/^Email Body$/i)
  ).toBeInTheDocument();
});

  test("calls useAnnouncementData when rendered", () => {
    renderComponent();
    

    expect(useAnnouncementData).toHaveBeenCalledTimes(1);
  });

  test("renders the rich-text editor", () => {
    renderComponent();

    expect(
      screen.getByRole("textbox", {
        name: /email body editor/i,
      }),
    ).toBeInTheDocument();
  });

  test("loads sender identities from the API", async () => {
    renderComponent();

    expect(mockSenderIdentitiesList).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.queryByText("Loading Email IDs…")).not.toBeInTheDocument();
    });

    const senderSelect = openEmailSelect();

    expect(senderSelect).toHaveTextContent("security@vodafone.com");

    expect(senderSelect).toHaveTextContent("policy@vodafone.com");
  });

  test("displays loading option before sender API resolves", () => {
    mockSenderIdentitiesList.mockImplementation(() => new Promise(() => {}));

    renderComponent();

    expect(screen.getByText("Loading Email IDs…")).toBeInTheDocument();
  });

  test("disables an unverified sender identity", async () => {
    renderComponent();

    await waitFor(() => {
      expect(screen.queryByText("Loading Email IDs…")).not.toBeInTheDocument();
    });

    openEmailSelect();

    const unverifiedOption = screen.getByRole("option", { name: /unverified@vodafone\.com/ });

    expect(unverifiedOption).toBeDisabled();

    // choosing it does nothing
    fireEvent.click(unverifiedOption);
    expect(readCurrentFormData()?.announcementSenderEmailId || "").toBe("");
  });

  test("shows no verified sender message when all senders are unverified", async () => {
    mockSenderIdentitiesList.mockResolvedValue([
      {
        email: "pending@vodafone.com",
        verified: false,
      },
    ]);

    renderComponent();

    await waitFor(() => {
      expect(screen.queryByText("Loading Email IDs…")).not.toBeInTheDocument();
    });
    openEmailSelect();

    expect(
      await screen.findByText(/No verified Email IDs yet/i),
    ).toBeInTheDocument();
  });

  test("uses scenario senders when sender API fails", async () => {
    mockSenderIdentitiesList.mockRejectedValueOnce(
      new Error("API unavailable"),
    );

    renderComponent();

    await waitFor(() => {
      expect(screen.queryByText("Loading Email IDs…")).not.toBeInTheDocument();
    });

    const senderSelect = openEmailSelect();

    expect(senderSelect).toHaveTextContent("security@vodafone.com");

    expect(senderSelect).toHaveTextContent("policy@vodafone.com");
  });

  test("updates sender email and matching sender name", async () => {
    const setErrorMsg = vi.fn();

    renderComponent({
      errorSetter: setErrorMsg,
    });

    await waitFor(() => {
      expect(screen.queryByText("Loading Email IDs…")).not.toBeInTheDocument();
    });

    openEmailSelect();
    fireEvent.click(screen.getByRole("option", { name: /^security@vodafone\.com/ }));

    await waitFor(() => {
      expect(readCurrentFormData()).toMatchObject({
        announcementSenderEmailId: "security@vodafone.com",
        announcementSenderName: "Security Team",
      });
    });

    expect(setErrorMsg).toHaveBeenCalledWith("");

    expect(readSavedDraft()).toMatchObject({
      announcementSenderEmailId: "security@vodafone.com",
      announcementSenderName: "Security Team",
    });
  });

  test("updates sender name when the user types", () => {
    const setErrorMsg = vi.fn();

    const { container } = renderComponent({
      errorSetter: setErrorMsg,
    });

    const senderNameInput = getSenderNameInput(container);

    fireEvent.change(senderNameInput, {
      target: {
        value: "Custom Security Team",
      },
    });

    expect(senderNameInput).toHaveValue("Custom Security Team");

    expect(readCurrentFormData().announcementSenderName).toBe(
      "Custom Security Team",
    );

    expect(readSavedDraft().announcementSenderName).toBe(
      "Custom Security Team",
    );

    expect(setErrorMsg).toHaveBeenCalledWith("");
  });

  test("does not clear validation error for an empty sender name", () => {
    const setErrorMsg = vi.fn();

    const { container } = renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementSenderName: "Existing Sender",
      },
      errorSetter: setErrorMsg,
    });

    fireEvent.change(getSenderNameInput(container), {
      target: {
        value: "   ",
      },
    });

    expect(setErrorMsg).not.toHaveBeenCalled();
  });

  test("updates and persists email subject", () => {
    const { container } = renderComponent();

    const subjectInput = getSubjectInput(container);

    fireEvent.change(subjectInput, {
      target: {
        value: "Important Security Notification",
      },
    });

    expect(subjectInput).toHaveValue("Important Security Notification");

    expect(readCurrentFormData().announcementEmailSubject).toBe(
      "Important Security Notification",
    );

    expect(readSavedDraft().announcementEmailSubject).toBe(
      "Important Security Notification",
    );
  });

  test("opens the subject FX menu", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    expect(screen.getByText("Insert Into Subject")).toBeInTheDocument();

    expect(screen.getByText("@UserName")).toBeInTheDocument();

    // the same fx as a scenario's subject; never a phish link
    for (const fx of ["@UserEmailID", "@UserDepartment", "@UserCountry", "@ManagerName", "@EmployeeID", "@CurrentDate"]) {
      expect(screen.getByText(fx)).toBeInTheDocument();
    }
    expect(screen.queryByText("@PhishLink")).not.toBeInTheDocument();
  });

  test("the subject stays one line: Enter and pasted line breaks become spaces", () => {
    const { container } = renderComponent();
    const subjectInput = getSubjectInput(container);
    fireEvent.change(subjectInput, { target: { value: "Policy\nupdate" } });
    expect(subjectInput).toHaveValue("Policy update");
  });

  test("inserts an FX parameter at the subject cursor position", async () => {
    const { container } = renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementEmailSubject: "Hello Employee",
      },
    });

    const subjectInput = getSubjectInput(container);

    subjectInput.focus();

    subjectInput.setSelectionRange(6, 14);

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    fireEvent.click(screen.getByText("@UserName"));

    await waitFor(() => {
      expect(subjectInput).toHaveValue("Hello @UserName ");
    });

    expect(readCurrentFormData().announcementEmailSubject).toBe(
      "Hello @UserName ",
    );

    expect(readSavedDraft().announcementEmailSubject).toBe("Hello @UserName ");

    expect(screen.queryByText("Insert Into Subject")).not.toBeInTheDocument();
  });

  test("closes subject FX menu when clicking outside", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    expect(screen.getByText("Insert Into Subject")).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByText("Insert Into Subject")).not.toBeInTheDocument();
  });

  test("updates and persists email body", () => {
    renderComponent();

    const editor = screen.getByRole("textbox", {
      name: /email body editor/i,
    });

    fireEvent.change(editor, {
      target: {
        value: "<p>Updated announcement email</p>",
      },
    });

    expect(editor).toHaveValue("<p>Updated announcement email</p>");

    expect(readCurrentFormData().announcementEmailBody).toBe(
      "<p>Updated announcement email</p>",
    );

    expect(readSavedDraft().announcementEmailBody).toBe(
      "<p>Updated announcement email</p>",
    );
  });

  test("uses email body from localStorage when form body is empty", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        announcementEmailBody: "<p>Body from localStorage</p>",
      }),
    );

    renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementEmailBody: "",
      },
    });

    expect(
      screen.getByRole("textbox", {
        name: /email body editor/i,
      }),
    ).toHaveValue("<p>Body from localStorage</p>");
  });

  test("uses matched scenario email body when form and draft bodies are empty", () => {
    renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementScenarioId: "ANN-002",
        announcementEmailBody: "",
      },
    });

    expect(
      screen.getByRole("textbox", {
        name: /email body editor/i,
      }),
    ).toHaveValue("<p>Please review the password policy.</p>");
  });

  test("prioritizes form email body over localStorage and scenario body", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        announcementEmailBody: "<p>Draft body</p>",
      }),
    );

    renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementScenarioId: "ANN-001",
        announcementEmailBody: "<p>Form body</p>",
      },
    });

    expect(
      screen.getByRole("textbox", {
        name: /email body editor/i,
      }),
    ).toHaveValue("<p>Form body</p>");
  });

  /* =====================================================
     LOCAL STORAGE
  ===================================================== */

  test("handles invalid localStorage JSON without crashing", () => {
    localStorage.setItem(STORAGE_KEY, "{invalid-json");

    expect(() => {
      renderComponent();
    }).not.toThrow();

    // Verify that the component still rendered successfully
    expect(screen.getByText("Sender Name")).toBeInTheDocument();

    expect(screen.getByText("Email Subject")).toBeInTheDocument();

    expect(screen.getByText("Email Body")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /select email|loading email ids/i })).toBeInTheDocument();
  });

  test("logs an error if draft persistence fails", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    localStorage.setItem.mockImplementationOnce(() => {
      throw new Error("Storage unavailable");
    });

    const { container } = renderComponent();

    fireEvent.change(getSenderNameInput(container), {
      target: {
        value: "Updated Sender",
      },
    });

    expect(consoleSpy).toHaveBeenCalledWith(
      "Unable to save email draft:",
      expect.any(Error),
    );

    consoleSpy.mockRestore();
  });

  test("renders successfully in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,
      user: {
        name: "Admin User",
        role: "Admin",
      },
    });

    renderComponent();

    const heading = screen.getByRole("heading", {
      level: 3,
    });

    expect(heading).toBeInTheDocument();

    expect(heading.textContent.replace(/\s+/g, "")).toBe("EmailDetails");
  });
});
