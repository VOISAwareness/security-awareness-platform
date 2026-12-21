import { useState } from "react";

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import "@testing-library/jest-dom";

import AnnouncementEmailDetailsTab from "./AnnouncementEmailDetailsTab";

import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

import { useAnnouncementData } from "../../../../services/announcements";

// ============================================================
// HOISTED MOCKS
// ============================================================

const { mockSenderIdentitiesList } = vi.hoisted(() => ({
  mockSenderIdentitiesList: vi.fn(),
}));

// ============================================================
// USER CONTEXT MOCK
// ============================================================

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

// ============================================================
// ANNOUNCEMENT DATA MOCK
// ============================================================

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
        announcementEmailSubject:
          "Security Awareness Notification",
        announcementEmailBody:
          "<p>Hello {{userName}}</p>",
      },
      {
        id: "2",
        announcementScenarioId: "ANN-002",
        announcementScenarioName: "Password Policy",
        announcementSenderEmailId: "policy@vodafone.com",
        announcementSenderName: "Policy Team",
        announcementEmailSubject:
          "Password Policy Notification",
        announcementEmailBody:
          "<p>Please review the password policy.</p>",
      },
    ],
  },
}));

// ============================================================
// API MOCK
// ============================================================

vi.mock("../../../../services/api", () => ({
  api: {
    senderIdentities: {
      list: mockSenderIdentitiesList,
    },
  },
}));

// ============================================================
// CAMPAIGN SENDERS MOCK
// ============================================================

vi.mock("../../../../services/campaignSenders", () => ({
  senderChoices: (rows, savedEmail) => {
    const choices = rows.map((row) => ({
      email: row.email,
      label: row.verified
        ? row.email
        : `${row.email} (Unverified)`,
      selectable: Boolean(row.verified),
      addedAt: row.addedAt ?? null,
    }));

    if (
      savedEmail &&
      !choices.some(
        (choice) =>
          choice.email.toLowerCase() ===
          savedEmail.toLowerCase()
      )
    ) {
      choices.unshift({
        email: savedEmail,
        label: savedEmail,
        selectable: true,
        addedAt: null,
      });
    }

    return choices;
  },

  noVerifiedSender: (choices) =>
    !choices.some((choice) => choice.selectable),

  sortByAdded: (options, order) => {
    const sorted = [...options];

    if (order === "newest") {
      return sorted.sort(
        (a, b) =>
          (b.addedAt ?? 0) - (a.addedAt ?? 0)
      );
    }

    if (order === "oldest") {
      return sorted.sort(
        (a, b) =>
          (a.addedAt ?? 0) - (b.addedAt ?? 0)
      );
    }

    return sorted.sort((a, b) =>
      a.email.localeCompare(b.email)
    );
  },
}));

// ============================================================
// SUBJECT FX MOCK
// ============================================================

vi.mock("../../../../services/simulationPages", () => ({
  SUBJECT_FX: [
    { label: "@UserName", desc: "User Name" },
    { label: "@UserEmailID", desc: "User Email" },
    { label: "@UserDepartment", desc: "Department" },
    { label: "@UserCountry", desc: "Country" },
    { label: "@ManagerName", desc: "Manager Name" },
    { label: "@EmployeeID", desc: "Employee ID" },
    { label: "@CurrentDate", desc: "Current Date" },
  ],
}));

// ============================================================
// RICH TEXT EDITOR MOCK
// ============================================================

vi.mock(
  "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor",
  () => ({
    default: ({ value, onChange, placeholder }) => (
      <textarea
        aria-label="Email Body Editor"
        value={value || ""}
        placeholder={placeholder}
        onChange={(event) =>
          onChange(event.target.value)
        }
      />
    ),
  })
);

// ============================================================
// LOCAL STORAGE MOCK
// ============================================================

const localStorageMock = (() => {
  let store = {};

  return {
    getItem: vi.fn((key) =>
      Object.prototype.hasOwnProperty.call(store, key)
        ? store[key]
        : null
    ),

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

const STORAGE_KEY =
  "voisshield_active_announcement_draft";

const defaultFormData = {
  announcementScenarioId: "ANN-001",
  announcementSenderEmailId: "",
  announcementSenderName: "",
  announcementEmailSubject: "",
  announcementEmailBody: "",
};

const senderRows = [
  {
    email: "security@vodafone.com",
    verified: true,
    addedAt: Date.UTC(2026, 0, 20),
  },
  {
    email: "policy@vodafone.com",
    verified: true,
    addedAt: Date.UTC(2025, 0, 10),
  },
  {
    email: "unverified@vodafone.com",
    verified: false,
    addedAt: Date.UTC(2025, 5, 10),
  },
];

// ============================================================
// TEST WRAPPER
// ============================================================

const TestWrapper = ({
  initialFormData = defaultFormData,
  errorSetter = vi.fn(),
}) => {
  const [formData, setFormData] =
    useState(initialFormData);

  return (
    <>
      <AnnouncementEmailDetailsTab
        formData={formData}
        setFormData={setFormData}
        setErrorMsg={errorSetter}
      />

      <output
        data-testid="current-form-data"
        style={{ display: "none" }}
      >
        {JSON.stringify(formData)}
      </output>
    </>
  );
};

// ============================================================
// HELPERS
// ============================================================

const renderComponent = ({
  initialFormData = defaultFormData,
  errorSetter = vi.fn(),
} = {}) =>
  render(
    <TestWrapper
      initialFormData={initialFormData}
      errorSetter={errorSetter}
    />
  );

const readCurrentFormData = () =>
  JSON.parse(
    screen.getByTestId("current-form-data").textContent
  );

const readSavedDraft = () => {
  const stored = localStorage.getItem(STORAGE_KEY);

  return stored ? JSON.parse(stored) : null;
};

const openEmailSelect = () => {
  fireEvent.click(
    screen.getByRole("button", {
      name: "Email ID",
    })
  );

  return screen.getByRole("listbox", {
    name: "Email ID",
  });
};

const getSenderNameInput = (container) =>
  container.querySelector('input[type="text"]');

const getSubjectInput = (container) =>
  container.querySelector("textarea");

const waitForSenderLoading = async () => {
  await waitFor(() => {
    expect(
      screen.queryByText("Loading Email IDs...")
    ).not.toBeInTheDocument();
  });
};

// ============================================================
// TEST CASES
// ============================================================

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

    mockSenderIdentitiesList.mockResolvedValue(
      senderRows
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ==========================================================
  // TEST 1
  // ==========================================================

  test("renders Email Details section", () => {
    renderComponent();

    expect(
      screen.getByRole("heading", {
        level: 3,
      })
    ).toHaveTextContent(/Email/i);

    expect(
      screen.getByRole("button", {
        name: "Email ID",
      })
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

  // ==========================================================
  // TEST 2
  // ==========================================================

  test("calls useAnnouncementData on render", () => {
    renderComponent();

    expect(
      useAnnouncementData
    ).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // TEST 3
  // ==========================================================

  test("renders rich-text editor", () => {
    renderComponent();

    expect(
      screen.getByRole("textbox", {
        name: "Email Body Editor",
      })
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 4
  // ==========================================================

  test("loads sender identities from API", async () => {
    renderComponent();

    expect(
      mockSenderIdentitiesList
    ).toHaveBeenCalledTimes(1);

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    expect(listbox).toHaveTextContent(
      "security@vodafone.com"
    );

    expect(listbox).toHaveTextContent(
      "policy@vodafone.com"
    );
  });

  // ==========================================================
  // TEST 5
  // ==========================================================

  test("displays loading state before API resolves", () => {
    mockSenderIdentitiesList.mockImplementation(
      () => new Promise(() => {})
    );

    renderComponent();

    const listbox = openEmailSelect();

    expect(
      within(listbox).getByText(
        "Loading Email IDs..."
      )
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 6
  // ==========================================================

  test("disables unverified sender identities", async () => {
    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    const option = within(listbox).getByRole(
      "option",
      {
        name: /unverified@vodafone.com/i,
      }
    );

    expect(option).toBeDisabled();

    fireEvent.click(option);

    expect(
      readCurrentFormData().announcementSenderEmailId
    ).toBe("");
  });

  // ==========================================================
  // TEST 7
  // ==========================================================

  test("shows no verified sender message", async () => {
    mockSenderIdentitiesList.mockResolvedValue([
      {
        email: "pending@vodafone.com",
        verified: false,
      },
    ]);

    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    expect(
      within(listbox).getByText(
        /No verified Email IDs yet/i
      )
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 8
  // ==========================================================

  test("uses template senders when API fails", async () => {
    mockSenderIdentitiesList.mockRejectedValueOnce(
      new Error("API unavailable")
    );

    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    expect(listbox).toHaveTextContent(
      "security@vodafone.com"
    );

    expect(listbox).toHaveTextContent(
      "policy@vodafone.com"
    );
  });

  // ==========================================================
  // TEST 9
  // ==========================================================

  test("opens and closes sender dropdown", () => {
    renderComponent();

    openEmailSelect();

    expect(
      screen.getByRole("listbox", {
        name: "Email ID",
      })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Email ID",
      })
    );

    expect(
      screen.queryByRole("listbox", {
        name: "Email ID",
      })
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // TEST 10
  // ==========================================================

  test("filters sender Email IDs", async () => {
    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    fireEvent.change(
      within(listbox).getByRole("textbox", {
        name: "Filter email IDs",
      }),
      {
        target: {
          value: "security",
        },
      }
    );

    expect(
      within(listbox).getByRole("option", {
        name: /security@vodafone.com/i,
      })
    ).toBeInTheDocument();

    expect(
      within(listbox).queryByRole("option", {
        name: /policy@vodafone.com/i,
      })
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // TEST 11
  // ==========================================================

  test("shows no search results message", async () => {
    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    fireEvent.change(
      within(listbox).getByRole("textbox", {
        name: "Filter email IDs",
      }),
      {
        target: {
          value: "unknown@example.com",
        },
      }
    );

    expect(
      within(listbox).getByText(
        'No Email ID matches "unknown@example.com".'
      )
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 12
  // ==========================================================

  test("sorts sender IDs newest first", async () => {
    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    fireEvent.click(
      within(listbox).getByRole("button", {
        name: /sort by date added/i,
      })
    );

    const options =
      within(listbox).getAllByRole("option");

    expect(options[0]).toHaveTextContent(
      "security@vodafone.com"
    );
  });

  // ==========================================================
  // TEST 13
  // ==========================================================

  test("sorts sender IDs oldest first", async () => {
    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    fireEvent.click(
      within(listbox).getByRole("button", {
        name: /sort by date added/i,
      })
    );

    fireEvent.click(
      within(listbox).getByRole("button", {
        name: /newest first/i,
      })
    );

    const options =
      within(listbox).getAllByRole("option");

    expect(options[0]).toHaveTextContent(
      "policy@vodafone.com"
    );
  });

  // ==========================================================
  // TEST 14
  // ==========================================================

  test("returns to default sorting", async () => {
    renderComponent();

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    fireEvent.click(
      within(listbox).getByRole("button", {
        name: /sort by date added/i,
      })
    );

    fireEvent.click(
      within(listbox).getByRole("button", {
        name: /newest first/i,
      })
    );

    fireEvent.click(
      within(listbox).getByRole("button", {
        name: /oldest first/i,
      })
    );

    const options =
      within(listbox).getAllByRole("option");

    expect(options[0]).toHaveTextContent(
      "policy@vodafone.com"
    );
  });

  // ==========================================================
  // TEST 15
  // ==========================================================

  test("selects verified Email ID and sender name", async () => {
    const setErrorMsg = vi.fn();

    renderComponent({
      errorSetter: setErrorMsg,
    });

    await waitForSenderLoading();

    const listbox = openEmailSelect();

    fireEvent.click(
      within(listbox).getByRole("option", {
        name: /security@vodafone.com/i,
      })
    );

    expect(readCurrentFormData()).toMatchObject({
      announcementSenderEmailId:
        "security@vodafone.com",
      announcementSenderName:
        "Security Team",
    });

    expect(setErrorMsg).toHaveBeenCalledWith("");

    expect(readSavedDraft()).toMatchObject({
      announcementSenderEmailId:
        "security@vodafone.com",
      announcementSenderName:
        "Security Team",
    });
  });

  // ==========================================================
  // TEST 16
  // ==========================================================

  test("closes sender dropdown on outside click", () => {
    renderComponent();

    openEmailSelect();

    fireEvent.mouseDown(document.body);

    expect(
      screen.queryByRole("listbox", {
        name: "Email ID",
      })
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // TEST 17
  // ==========================================================

  test("closes sender dropdown on Escape", () => {
    renderComponent();

    const listbox = openEmailSelect();

    fireEvent.keyDown(
      within(listbox).getByRole("textbox", {
        name: "Filter email IDs",
      }),
      {
        key: "Escape",
      }
    );

    expect(
      screen.queryByRole("listbox", {
        name: "Email ID",
      })
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // TEST 18
  // ==========================================================

  test("updates sender name", () => {
    const { container } = renderComponent();

    const input = getSenderNameInput(container);

    fireEvent.change(input, {
      target: {
        value: "Custom Security Team",
      },
    });

    expect(input).toHaveValue(
      "Custom Security Team"
    );

    expect(
      readCurrentFormData().announcementSenderName
    ).toBe("Custom Security Team");

    expect(
      readSavedDraft().announcementSenderName
    ).toBe("Custom Security Team");
  });

  // ==========================================================
  // TEST 19
  // ==========================================================

  test("does not clear error for empty sender name", () => {
    const setErrorMsg = vi.fn();

    const { container } = renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementSenderName: "Existing Sender",
      },
      errorSetter: setErrorMsg,
    });

    fireEvent.change(
      getSenderNameInput(container),
      {
        target: {
          value: " ",
        },
      }
    );

    expect(setErrorMsg).not.toHaveBeenCalled();
  });

  // ==========================================================
  // TEST 20
  // ==========================================================

  test("updates email subject", () => {
    const { container } = renderComponent();

    const subjectInput = getSubjectInput(container);

    fireEvent.change(subjectInput, {
      target: {
        value: "Security Notification",
      },
    });

    expect(
      readCurrentFormData().announcementEmailSubject
    ).toBe("Security Notification");

    expect(
      readSavedDraft().announcementEmailSubject
    ).toBe("Security Notification");
  });

  // ==========================================================
  // TEST 21
  // ==========================================================

  test("removes line breaks from subject", () => {
    const { container } = renderComponent();

    const subjectInput = getSubjectInput(container);

    fireEvent.change(subjectInput, {
      target: {
        value: "Policy\nUpdate",
      },
    });

    expect(subjectInput).toHaveValue(
      "Policy Update"
    );
  });

  // ==========================================================
  // TEST 22
  // ==========================================================

  test("opens subject FX menu", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      })
    );

    expect(
      screen.getByText("Insert Into Subject")
    ).toBeInTheDocument();

    expect(
      screen.getByText("@UserName")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TEST 23
  // ==========================================================

  test("inserts FX parameter into subject", async () => {
    const { container } = renderComponent({
      initialFormData: {
        ...defaultFormData,
        announcementEmailSubject:
          "Hello Employee",
      },
    });

    const subjectInput = getSubjectInput(container);

    subjectInput.focus();

    subjectInput.setSelectionRange(6, 14);

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      })
    );

    fireEvent.click(
      screen.getByText("@UserName")
    );

    await waitFor(() => {
      expect(subjectInput).toHaveValue(
        "Hello @UserName "
      );
    });
  });

  // ==========================================================
  // TEST 24
  // ==========================================================

  test("closes FX menu on outside click", () => {
    renderComponent();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      })
    );

    fireEvent.mouseDown(document.body);

    expect(
      screen.queryByText("Insert Into Subject")
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // TEST 25
  // ==========================================================

  test("updates and persists email body", () => {
    renderComponent();

    const editor = screen.getByRole("textbox", {
      name: "Email Body Editor",
    });

    fireEvent.change(editor, {
      target: {
        value:
          "<p>Updated announcement email</p>",
      },
    });

    expect(
      readCurrentFormData().announcementEmailBody
    ).toBe(
      "<p>Updated announcement email</p>"
    );

    expect(
      readSavedDraft().announcementEmailBody
    ).toBe(
      "<p>Updated announcement email</p>"
    );
  });

  // ==========================================================
  // TEST 26
  // ==========================================================

  test("uses email body from localStorage", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        announcementEmailBody:
          "<p>Body from localStorage</p>",
      })
    );

    renderComponent();

    expect(
      screen.getByRole("textbox", {
        name: "Email Body Editor",
      })
    ).toHaveValue(
      "<p>Body from localStorage</p>"
    );
  });

  // ==========================================================
  // TEST 27
  // ==========================================================

  test("renders successfully in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,
    });

    renderComponent();

    expect(
      screen.getByRole("heading", {
        level: 3,
      })
    ).toHaveTextContent(/Email/i);
  });
});