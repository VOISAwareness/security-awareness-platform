import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EmailDetailsTab from "./EmailDetailsTab";

const mocks = vi.hoisted(() => ({
  senderList: vi.fn(),
  isDark: false,
}));

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: mocks.isDark,
  }),
}));

vi.mock("../../../../services/api", () => ({
  api: {
    senderIdentities: {
      list: mocks.senderList,
    },
  },
}));

vi.mock("../../../../services/campaignSenders", () => ({
  senderChoices: (rows = [], currentEmail = "") => {
    const choices = rows.map((row) => {
      const email = typeof row === "string" ? row : row.email;

      const verified =
        typeof row === "string"
          ? true
          : row.verified !== false && row.status !== "Pending";

      return {
        email,
        label: verified ? email : `${email} (${row.status || "Pending"})`,
        selectable: verified,
        addedAt: row.addedAt ? new Date(row.addedAt).getTime() : Number.NaN,
      };
    });

    if (
      currentEmail &&
      !choices.some(
        (choice) => choice.email.toLowerCase() === currentEmail.toLowerCase(),
      )
    ) {
      choices.push({
        email: currentEmail,
        label: currentEmail,
        selectable: true,
        addedAt: Number.NaN,
      });
    }

    return choices.sort((a, b) => a.email.localeCompare(b.email));
  },

  noVerifiedSender: (choices = []) =>
    !choices.some((choice) => choice.selectable),

  sortByAdded: (choices = [], order) => {
    const list = [...choices];

    if (order === "newest") {
      return list.sort(
        (a, b) =>
          (Number.isNaN(b.addedAt) ? -Infinity : b.addedAt) -
          (Number.isNaN(a.addedAt) ? -Infinity : a.addedAt),
      );
    }

    if (order === "oldest") {
      return list.sort(
        (a, b) =>
          (Number.isNaN(a.addedAt) ? Infinity : a.addedAt) -
          (Number.isNaN(b.addedAt) ? Infinity : b.addedAt),
      );
    }

    return list.sort((a, b) => a.email.localeCompare(b.email));
  },
}));

vi.mock("../../../../services/simulationPages", () => ({
  SUBJECT_FX: [
    {
      label: "{{userName}}",
      desc: "Employee name",
    },
    {
      label: "{{department}}",
      desc: "Employee department",
    },
  ],
}));

vi.mock("../../ScenariosData.json", () => ({
  default: {
    scenarios: [
      {
        scenarioId: "SC-001",
        senderEmailId: "bundle@example.com",
        senderName: "Bundled Sender",
        emailBody: "<p>Bundled email body</p>",
      },
      {
        scenarioId: "SC-002",
        senderEmailId: "hr@example.com",
        senderName: "HR Team",
        emailBody: "<p>HR email body</p>",
      },
    ],
  },
}));

vi.mock("./EmailBodyRichTextEditor", () => ({
  default: ({
    value,
    onChange,
    previewMeta,
    browserPage,
    onBrowserPageChange,
  }) => (
    <div data-testid="rich-text-editor">
      <div data-testid="email-body-value">{value}</div>

      <div data-testid="preview-sender-name">{previewMeta.senderName}</div>

      <div data-testid="preview-sender-email">{previewMeta.senderEmail}</div>

      <div data-testid="preview-subject">{previewMeta.subject}</div>

      <div data-testid="browser-page-value">{browserPage}</div>

      <button
        type="button"
        onClick={() => onChange("<p>Updated email body</p>")}
      >
        Update email body
      </button>

      <button
        type="button"
        onClick={() => onBrowserPageChange("<h1>Updated browser page</h1>")}
      >
        Update browser page
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const createFormData = (overrides = {}) => ({
  scenarioId: "SC-001",
  emailId: "",
  senderName: "",
  emailSubject: "",
  emailBody: "",
  browserPageHtml: "",
  ...overrides,
});

// ============================================================
// SETUP
// ============================================================

const setup = ({ initialData = createFormData() } = {}) => {
  const setErrorMsg = vi.fn();

  function Wrapper() {
    const [formData, setFormData] = React.useState(initialData);

    return (
      <>
        <EmailDetailsTab
          formData={formData}
          setFormData={setFormData}
          setErrorMsg={setErrorMsg}
        />

        <output data-testid="form-state">{JSON.stringify(formData)}</output>
      </>
    );
  }

  const result = render(<Wrapper />);

  return {
    ...result,
    setErrorMsg,
  };
};

// Your labels aren't associated with their fields through
// htmlFor/id, so these helpers find controls from the existing DOM.
const getInputFromLabel = (labelText) => {
  const label = screen.getByText(new RegExp(`^${labelText}`, "i"));

  return label.parentElement.querySelector("input");
};

const getTextareaFromLabel = (labelText) => {
  const label = screen.getByText(new RegExp(`^${labelText}`, "i"));

  return label.parentElement.querySelector("textarea");
};

// ============================================================
// TESTS
// ============================================================

describe("EmailDetailsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isDark = false;

    mocks.senderList.mockResolvedValue([
      {
        email: "finance@example.com",
        verified: true,
        addedAt: "2026-10-01T10:00:00Z",
      },
      {
        email: "hr@example.com",
        verified: true,
        addedAt: "2026-11-01T10:00:00Z",
      },
      {
        email: "pending@example.com",
        verified: false,
        status: "Pending",
        addedAt: "2026-12-01T10:00:00Z",
      },
    ]);
  });

  // ----------------------------------------------------------
  // Rendering
  // ----------------------------------------------------------

  it("renders email detail controls", async () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    ).toBeInTheDocument();

    expect(getInputFromLabel("Sender Name")).toBeInTheDocument();

    expect(getTextareaFromLabel("Email Subject")).toBeInTheDocument();

    expect(screen.getByTestId("rich-text-editor")).toBeInTheDocument();

    await waitFor(() => {
      expect(mocks.senderList).toHaveBeenCalledTimes(1);
    });
  });

  it("renders existing form values", () => {
    setup({
      initialData: createFormData({
        emailId: "existing@example.com",
        senderName: "Existing Sender",
        emailSubject: "Important notification",
        emailBody: "<p>Existing body</p>",
        browserPageHtml: "<h1>Existing browser page</h1>",
      }),
    });

    expect(
      screen.getByRole("button", {
        name: /existing@example\.com/i,
      }),
    ).toBeInTheDocument();

    expect(getInputFromLabel("Sender Name")).toHaveValue("Existing Sender");

    expect(getTextareaFromLabel("Email Subject")).toHaveValue(
      "Important notification",
    );

    expect(screen.getByTestId("email-body-value")).toHaveTextContent(
      "<p>Existing body</p>",
    );

    expect(screen.getByTestId("browser-page-value")).toHaveTextContent(
      "<h1>Existing browser page</h1>",
    );
  });

  // ----------------------------------------------------------
  // Sender menu
  // ----------------------------------------------------------

  it("opens sender menu and displays sender choices", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    const listbox = await screen.findByRole("listbox", {
      name: "Email IDs",
    });

    expect(
      within(listbox).getByRole("option", {
        name: /finance@example\.com/i,
      }),
    ).toBeInTheDocument();

    expect(
      within(listbox).getByRole("option", {
        name: /hr@example\.com/i,
      }),
    ).toBeInTheDocument();

    expect(
      within(listbox).getByRole("option", {
        name: /pending@example\.com/i,
      }),
    ).toBeDisabled();
  });

  it("shows loading while sender IDs are being loaded", () => {
    mocks.senderList.mockReturnValue(new Promise(() => {}));

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    expect(screen.getByText("Loading Email IDs...")).toBeInTheDocument();
  });

  it("selects a verified sender", async () => {
    const { setErrorMsg } = setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    const hrOption = await screen.findByRole("option", {
      name: /hr@example\.com/i,
    });

    fireEvent.click(hrOption);

    expect(
      screen.getByRole("button", {
        name: /hr@example\.com/i,
      }),
    ).toBeInTheDocument();

    expect(setErrorMsg).toHaveBeenCalledWith("");
  });

  it("automatically fills sender name from bundled scenario data", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    fireEvent.click(
      await screen.findByRole("option", {
        name: /hr@example\.com/i,
      }),
    );

    expect(getInputFromLabel("Sender Name")).toHaveValue("HR Team");
  });

  it("does not allow an unverified sender to be selected", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    const option = await screen.findByRole("option", {
      name: /pending@example\.com/i,
    });

    expect(option).toBeDisabled();

    fireEvent.click(option);

    expect(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    ).toBeInTheDocument();
  });

  it("keeps the current sender in the menu when it is absent from API results", async () => {
    setup({
      initialData: createFormData({
        emailId: "old@example.com",
      }),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /old@example\.com/i,
      }),
    );

    expect(
      await screen.findByRole("option", {
        name: /old@example\.com/i,
      }),
    ).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Sender searching
  // ----------------------------------------------------------

  it("filters sender choices by email ID", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    const search = await screen.findByRole("textbox", {
      name: "Filter email IDs",
    });

    fireEvent.change(search, {
      target: {
        value: "finance",
      },
    });

    expect(
      screen.getByRole("option", {
        name: /finance@example\.com/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("option", {
        name: /hr@example\.com/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows no-match message for sender search", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    fireEvent.change(
      await screen.findByRole("textbox", {
        name: "Filter email IDs",
      }),
      {
        target: {
          value: "unknown",
        },
      },
    );

    expect(
      screen.getByText('No Email ID matches "unknown".'),
    ).toBeInTheDocument();
  });

  it("closes sender menu when Escape is pressed in search", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    const search = await screen.findByRole("textbox", {
      name: "Filter email IDs",
    });

    fireEvent.keyDown(search, {
      key: "Escape",
    });

    expect(
      screen.queryByRole("listbox", {
        name: "Email IDs",
      }),
    ).not.toBeInTheDocument();
  });

  it("closes sender menu when clicking outside", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    expect(
      await screen.findByRole("listbox", {
        name: "Email IDs",
      }),
    ).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(
      screen.queryByRole("listbox", {
        name: "Email IDs",
      }),
    ).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Sender sorting
  // ----------------------------------------------------------

  it("cycles sender sorting order", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    const newestButton = await screen.findByRole("button", {
      name: /sort by date added.*newest/i,
    });

    fireEvent.click(newestButton);

    expect(
      screen.getByRole("button", {
        name: /sorted by date added, newest first/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sorted by date added, newest first/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sorted by date added, oldest first/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /sorted by date added, oldest first/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sort by date added.*newest/i,
      }),
    ).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Sender API fallback
  // ----------------------------------------------------------

  it("uses bundled sender IDs when API loading fails", async () => {
    mocks.senderList.mockRejectedValue(new Error("Network error"));

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    expect(
      await screen.findByRole("option", {
        name: /bundle@example\.com/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("option", {
        name: /hr@example\.com/i,
      }),
    ).toBeInTheDocument();
  });

  it("shows no-verified-sender message when all IDs are unverified", async () => {
    mocks.senderList.mockResolvedValue([
      {
        email: "pending@example.com",
        verified: false,
        status: "Pending",
      },
    ]);

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select email/i,
      }),
    );

    expect(
      await screen.findByText(/no verified email ids yet/i),
    ).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Sender name
  // ----------------------------------------------------------

  it("updates sender name", () => {
    const { setErrorMsg } = setup();

    const senderInput = getInputFromLabel("Sender Name");

    fireEvent.change(senderInput, {
      target: {
        value: "Payroll Team",
      },
    });

    expect(senderInput).toHaveValue("Payroll Team");

    expect(setErrorMsg).toHaveBeenCalledWith("");
  });

  it("does not clear validation error for blank sender name", () => {
    const { setErrorMsg } = setup();

    fireEvent.change(getInputFromLabel("Sender Name"), {
      target: {
        value: "   ",
      },
    });

    expect(setErrorMsg).not.toHaveBeenCalled();
  });

  // ----------------------------------------------------------
  // Subject
  // ----------------------------------------------------------

  it("updates email subject", () => {
    setup();

    const subject = getTextareaFromLabel("Email Subject");

    fireEvent.change(subject, {
      target: {
        value: "Important account update",
      },
    });

    expect(subject).toHaveValue("Important account update");
  });

  it("replaces subject line breaks with spaces", () => {
    setup();

    const subject = getTextareaFromLabel("Email Subject");

    fireEvent.change(subject, {
      target: {
        value: "Important\naccount\r\nupdate",
      },
    });

    expect(subject).toHaveValue("Important account update");
  });

  it("prevents Enter in the email subject", () => {
    setup();

    const subject = getTextareaFromLabel("Email Subject");

    const event = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });

    subject.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  // ----------------------------------------------------------
  // Subject FX menu
  // ----------------------------------------------------------

  it("opens and closes subject FX menu", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    expect(screen.getByText("Insert Into Subject")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /{{userName}}/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    expect(screen.queryByText("Insert Into Subject")).not.toBeInTheDocument();
  });

  it("inserts an FX variable into the email subject", () => {
    vi.useFakeTimers();

    setup({
      initialData: createFormData({
        emailSubject: "Hello team",
      }),
    });

    const subject = getTextareaFromLabel("Email Subject");

    subject.focus();
    subject.setSelectionRange(6, 10);

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /{{userName}}/i,
      }),
    );

    expect(subject).toHaveValue("Hello {{userName}} ");

    vi.runAllTimers();
    vi.useRealTimers();
  });

  it("closes FX menu when clicking outside", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /fx/i,
      }),
    );

    expect(screen.getByText("Insert Into Subject")).toBeInTheDocument();

    fireEvent.mouseDown(document.body);

    expect(screen.queryByText("Insert Into Subject")).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Email body
  // ----------------------------------------------------------

  it("uses the matching bundled scenario email body when form body is empty", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
        emailBody: "",
      }),
    });

    expect(screen.getByTestId("email-body-value")).toHaveTextContent(
      "<p>Bundled email body</p>",
    );
  });

  it("prefers the form email body over bundled scenario body", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
        emailBody: "<p>Custom body</p>",
      }),
    });

    expect(screen.getByTestId("email-body-value")).toHaveTextContent(
      "<p>Custom body</p>",
    );
  });

  it("updates email body from rich-text editor", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Update email body",
      }),
    );

    expect(screen.getByTestId("email-body-value")).toHaveTextContent(
      "<p>Updated email body</p>",
    );
  });

  it("updates browser-page HTML from rich-text editor", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Update browser page",
      }),
    );

    expect(screen.getByTestId("browser-page-value")).toHaveTextContent(
      "<h1>Updated browser page</h1>",
    );
  });

  it("passes sender and subject metadata to rich-text editor", () => {
    setup({
      initialData: createFormData({
        emailId: "hr@example.com",
        senderName: "HR Team",
        emailSubject: "Payroll notification",
      }),
    });

    expect(screen.getByTestId("preview-sender-name")).toHaveTextContent(
      "HR Team",
    );

    expect(screen.getByTestId("preview-sender-email")).toHaveTextContent(
      "hr@example.com",
    );

    expect(screen.getByTestId("preview-subject")).toHaveTextContent(
      "Payroll notification",
    );
  });

  // ----------------------------------------------------------
  // Dark mode
  // ----------------------------------------------------------

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup({
      initialData: createFormData({
        senderName: "HR Team",
        emailSubject: "Test Subject",
      }),
    });

    expect(getInputFromLabel("Sender Name")).toHaveValue("HR Team");

    expect(getTextareaFromLabel("Email Subject")).toHaveValue("Test Subject");
  });
});
