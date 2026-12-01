import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import EmailIDsAndDomains from "./EmailIDsAndDomains";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

/* =========================================================
   HOISTED MOCKS
========================================================= */

const {
  mockList,
  mockCreate,
  mockRemove,
  mockUpdate,
  mockSendVerification,
  mockNowInAppZone,
  mockIsVerifiableEmail,
  mockCanSendVerification,
  mockVerificationMessage,
  mockVerificationOf,
} = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockCreate: vi.fn(),
  mockRemove: vi.fn(),
  mockUpdate: vi.fn(),
  mockSendVerification: vi.fn(),

  mockNowInAppZone: vi.fn(),

  mockIsVerifiableEmail: vi.fn(),
  mockCanSendVerification: vi.fn(),
  mockVerificationMessage: vi.fn(),
  mockVerificationOf: vi.fn(),
}));

/* =========================================================
   USER CONTEXT MOCK
========================================================= */

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

/* =========================================================
   API MOCK
========================================================= */

vi.mock("../../services/api", () => ({
  api: {
    senderIdentities: {
      list: mockList,
      create: mockCreate,
      remove: mockRemove,
      update: mockUpdate,
      sendVerification: mockSendVerification,
    },
  },
}));

/* =========================================================
   VERIFICATION HELPERS MOCK
========================================================= */

vi.mock("../../services/senderVerification", () => ({
  isVerifiableEmail: mockIsVerifiableEmail,

  canSendVerification: mockCanSendVerification,

  verificationMessage: mockVerificationMessage,

  verificationOf: mockVerificationOf,
}));

/* =========================================================
   FRAMER MOTION MOCK
========================================================= */

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => <>{children}</>,

  motion: {
    div: ({ children, initial, animate, exit, layout, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

/* =========================================================
   TOAST MOCK
========================================================= */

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

/* =========================================================
   SHARED STYLE MOCK
========================================================= */

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

/* =========================================================
   DATE UTILITY MOCK
========================================================= */

vi.mock("../../shared/dateTime", () => ({
  nowInAppZone: mockNowInAppZone,
}));

/* =========================================================
   DEFAULT JSON MOCK
========================================================= */

vi.mock("./EmailIDsAndDomains.json", () => ({
  default: [
    {
      id: "DEFAULT-001",
      email: "fallback@vodafone.com",
      description: "Bundled fallback sender",
      createdDate: "November 1st, 2026",
      verificationStatus: "Verified",
      verificationEmailSent: true,
    },
  ],
}));

/* =========================================================
   ASSET MOCKS
========================================================= */

vi.mock(
  "../../assets/EmailIDsAndDomainsAssets/EmailIDsAndDomainsDarkModeIcon.png",
  () => ({
    default: "email-dark-icon.png",
  }),
);

vi.mock(
  "../../assets/EmailIDsAndDomainsAssets/EmailIDsAndDomainsLightModeIcon.png",
  () => ({
    default: "email-light-icon.png",
  }),
);

/* =========================================================
   TEST DATA
========================================================= */

const verifiedSender = {
  id: "EMAIL-001",
  email: "security@vodafone.com",
  description: "Security campaign sender",
  createdDate: "November 1st, 2026",
  status: "Active",
  usageCount: 5,
  verificationStatus: "Verified",
  verificationEmailSent: true,
};

const pendingSender = {
  id: "EMAIL-002",
  email: "awareness@notify.hub",
  description: "Awareness notifications",
  createdDate: "November 2nd, 2026",
  status: "Active",
  usageCount: 1,
  verificationStatus: "Pending",
  verificationEmailSent: true,
};

const unverifiedSender = {
  id: "EMAIL-003",
  email: "training@internal.secure",
  description: "Training sender",
  createdDate: "November 3rd, 2026",
  status: "Active",
  usageCount: 0,
  verificationStatus: "Not verified",
  verificationEmailSent: false,
};

const placeholderSender = {
  id: "EMAIL-004",
  email: "placeholder@domain",
  description: "Placeholder sender",
  createdDate: "November 4th, 2026",
  status: "Active",
  usageCount: 0,
  verificationStatus: "Not verified",
  verificationEmailSent: false,
};

const initialSenders = [
  verifiedSender,
  pendingSender,
  unverifiedSender,
  placeholderSender,
];

const createdSender = {
  id: "EMAIL-NEW",
  email: "new.sender@vodafone.com",
  description: "New phishing simulation sender",
  createdDate: "November 30th, 2026",
  status: "Active",
  usageCount: 0,
  verificationStatus: "Pending",
  verificationEmailSent: true,
};

/* =========================================================
   HELPERS
========================================================= */

const renderPage = () => {
  return render(<EmailIDsAndDomains />);
};

const waitForEmailsToLoad = async () => {
  await waitFor(() => {
    expect(screen.getByText("security@vodafone.com")).toBeInTheDocument();
  });
};

const getFormTextareas = () => {
  return screen.getAllByPlaceholderText("Type here..");
};

const getLocalPartInput = () => {
  return getFormTextareas()[0];
};

const getDomainPartInput = () => {
  return getFormTextareas()[1];
};

const getDescriptionInput = () => {
  return getFormTextareas()[2];
};

const getSubmitButton = () => {
  return document.querySelector("[data-sender-submit]");
};

const fillCreateForm = ({
  local = "new.sender",
  domain = "@vodafone.com",
  description = "New phishing simulation sender",
} = {}) => {
  fireEvent.change(getLocalPartInput(), {
    target: {
      value: local,
    },
  });

  fireEvent.change(getDomainPartInput(), {
    target: {
      value: domain,
    },
  });

  fireEvent.change(getDescriptionInput(), {
    target: {
      value: description,
    },
  });
};

const getSenderCard = (email) => {
  const emailElement = screen.getByText(email);

  return emailElement.closest("div.p-3\\.5");
};

const getActionButtonForEmail = (email, title) => {
  const emailElement = screen.getByText(email);

  const card = emailElement.closest("div.p-3\\.5");

  return within(card).getByTitle(title);
};

/* =========================================================
   TEST SUITE
========================================================= */

describe("EmailIDsAndDomains", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      isDark: false,
      user: {
        name: "Admin User",
        role: "Admin",
      },
    });

    mockNowInAppZone.mockReturnValue(new Date("2026-11-30T10:00:00.000Z"));

    mockList.mockResolvedValue(initialSenders);

    mockCreate.mockResolvedValue(createdSender);

    mockRemove.mockResolvedValue({
      success: true,
    });

    mockUpdate.mockImplementation(async (id, patch) => ({
      id,
      ...patch,
    }));

    mockSendVerification.mockResolvedValue({
      ...unverifiedSender,
      verificationStatus: "Pending",
      verificationEmailSent: true,
    });

    mockIsVerifiableEmail.mockImplementation((email) => {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    });

    mockCanSendVerification.mockImplementation(
      (item) =>
        item.verificationStatus !== "Verified" &&
        mockIsVerifiableEmail(item.email),
    );

    mockVerificationOf.mockImplementation((item) => {
      if (item.verificationStatus === "Verified") {
        return {
          label: "Verified",
          tone: "good",
          hint: "Verified in SES",
        };
      }

      if (item.verificationStatus === "Pending") {
        return {
          label: "Pending",
          tone: "warn",
          hint: "Verification pending",
        };
      }

      return {
        label: "Not verified",
        tone: "bad",
        hint: "Not verified in SES",
      };
    });

    mockVerificationMessage.mockImplementation((item) => {
      if (item.verificationStatus === "Verified") {
        return {
          text: "Email ID is verified.",
          tone: "good",
        };
      }

      if (item.verificationError) {
        return {
          text: item.verificationError,
          tone: "bad",
        };
      }

      return {
        text: "Verification email sent.",
        tone: "warn",
      };
    });
  });

  /* =====================================================
       BASIC RENDERING
    ===================================================== */

  test("renders the page heading", async () => {
    renderPage();

    await waitForEmailsToLoad();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /email ids & domains/i,
      }),
    ).toBeInTheDocument();
  });

  test("loads sender identities from the API", async () => {
    renderPage();

    await waitForEmailsToLoad();

    expect(mockList).toHaveBeenCalledTimes(1);

    expect(screen.getByText("security@vodafone.com")).toBeInTheDocument();

    expect(screen.getByText("awareness@notify.hub")).toBeInTheDocument();

    expect(screen.getByText("training@internal.secure")).toBeInTheDocument();
  });

  test("renders total email and unique-domain counts", async () => {
    renderPage();

    await waitForEmailsToLoad();

    expect(screen.getByText("04")).toBeInTheDocument();

    expect(screen.getByText(/total unique domains:\s*04/i)).toBeInTheDocument();
  });

  test("renders verified SES summary", async () => {
    renderPage();

    await waitForEmailsToLoad();

    expect(
      screen.getByText(/verified in ses:\s*1\s*of\s*4/i),
    ).toBeInTheDocument();
  });

  /* =====================================================
       API FALLBACK
    ===================================================== */

  test("uses bundled JSON when the list API fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockList.mockRejectedValueOnce(new Error("Server unavailable"));

    renderPage();

    expect(
      await screen.findByText("fallback@vodafone.com"),
    ).toBeInTheDocument();

    expect(screen.queryByText("security@vodafone.com")).not.toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  test("handles non-array API response as empty list", async () => {
    mockList.mockResolvedValueOnce(null);

    renderPage();

    expect(await screen.findByText("No Email IDs found.")).toBeInTheDocument();

    expect(screen.getByText("00")).toBeInTheDocument();
  });

  /* =====================================================
       LIVE PREVIEW
    ===================================================== */

  test("shows the entered email preview", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(getLocalPartInput(), {
      target: {
        value: "security.notification",
      },
    });

    fireEvent.change(getDomainPartInput(), {
      target: {
        value: "vodafone.com",
      },
    });

    expect(
      screen.getByText("security.notification@vodafone.com"),
    ).toBeInTheDocument();
  });

  test("uses placeholder local part in preview when only domain is entered", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(getDomainPartInput(), {
      target: {
        value: "@vodafone.com",
      },
    });

    expect(screen.getByText("username@vodafone.com")).toBeInTheDocument();
  });

  test("uses placeholder domain in preview when only local part is entered", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(getLocalPartInput(), {
      target: {
        value: "sender",
      },
    });

    expect(screen.getByText("sender@domain")).toBeInTheDocument();
  });

  /* =====================================================
       DOMAIN DROPDOWN
    ===================================================== */

  test("opens domain dropdown and chooses a preset domain", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select from existing/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "@vodafone.com",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "@internal.secure",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "@vodafone.com",
      }),
    );

    expect(getDomainPartInput()).toHaveValue("@vodafone.com");

    expect(
      screen.queryByRole("button", {
        name: "@internal.secure",
      }),
    ).not.toBeInTheDocument();
  });

  /* =====================================================
       CREATE VALIDATION
    ===================================================== */

  test("requires the local part", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getSubmitButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter the local part of the Email ID",
    );

    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("requires the domain part", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(getLocalPartInput(), {
      target: {
        value: "new.sender",
      },
    });

    fireEvent.click(getSubmitButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please enter the domain part of the Email ID",
    );

    expect(screen.getByRole("alert")).toHaveAttribute("data-type", "error");

    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("rejects an invalid SES email address", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm({
      local: "sender",
      domain: "@invalid",
      description: "Invalid sender",
    });

    fireEvent.click(getSubmitButton());

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(
      /is not a full email address SES can verify/i,
    );

    expect(alert).toHaveAttribute("data-type", "error");

    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("rejects duplicate email ID ignoring case", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm({
      local: "SECURITY",
      domain: "@VODAFONE.COM",
    });

    fireEvent.click(getSubmitButton());

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This Email ID already exists in repository!",
    );

    expect(mockCreate).not.toHaveBeenCalled();
  });

  /* =====================================================
       CREATE SUCCESS
    ===================================================== */

  test("creates a new sender identity", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm();

    fireEvent.click(getSubmitButton());

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith({
        email: "new.sender@vodafone.com",

        description: "New phishing simulation sender",

        createdDate: "November 30th, 2026",

        status: "Active",

        usageCount: 0,
      });
    });

    expect(
      await screen.findByText("new.sender@vodafone.com"),
    ).toBeInTheDocument();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Saved. Verification email sent.",
    );
  });

  test("uses No description when description is blank", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm({
      description: "   ",
    });

    fireEvent.click(getSubmitButton());

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "No description",
        }),
      );
    });
  });

  test("clears fields after successful creation", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm();

    fireEvent.click(getSubmitButton());

    await screen.findByText("new.sender@vodafone.com");

    expect(getLocalPartInput()).toHaveValue("");

    expect(getDomainPartInput()).toHaveValue("");

    expect(getDescriptionInput()).toHaveValue("");
  });

  test("shows saving state while create request runs", async () => {
    let resolveCreate;

    mockCreate.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm();

    // Click using the stable custom attribute already present
    const submitButton = document.querySelector("[data-sender-submit]");

    expect(submitButton).toBeInTheDocument();

    fireEvent.click(submitButton);

    // Wait for React to update isSaving
    await waitFor(() => {
      expect(submitButton).toBeDisabled();
    });

    expect(submitButton).toHaveTextContent(/sending/i);

    expect(submitButton).toHaveTextContent(/to ses/i);

    expect(mockCreate).toHaveBeenCalledTimes(1);

    // Resolve the pending request
    resolveCreate(createdSender);

    // Wait until request finishes
    await waitFor(() => {
      expect(submitButton).toBeEnabled();
    });

    expect(
      await screen.findByText("new.sender@vodafone.com"),
    ).toBeInTheDocument();
  });

  test("shows server error when creation fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockCreate.mockRejectedValueOnce(new Error("Sender already exists in SES"));

    renderPage();

    await waitForEmailsToLoad();

    fillCreateForm();

    fireEvent.click(getSubmitButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sender already exists in SES",
    );

    expect(screen.getByRole("alert")).toHaveAttribute("data-type", "error");

    consoleSpy.mockRestore();
  });

  /* =====================================================
       SEARCH
    ===================================================== */

  test("filters records by email address", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(screen.getByPlaceholderText("Search by Email ID"), {
      target: {
        value: "awareness",
      },
    });

    expect(screen.getByText("awareness@notify.hub")).toBeInTheDocument();

    expect(screen.queryByText("security@vodafone.com")).not.toBeInTheDocument();
  });

  test("filters records by description", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(screen.getByPlaceholderText("Search by Email ID"), {
      target: {
        value: "Training sender",
      },
    });

    expect(screen.getByText("training@internal.secure")).toBeInTheDocument();

    expect(screen.queryByText("security@vodafone.com")).not.toBeInTheDocument();
  });

  test("shows empty result message when search has no match", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.change(screen.getByPlaceholderText("Search by Email ID"), {
      target: {
        value: "missing@example.com",
      },
    });

    expect(screen.getByText("No Email IDs found.")).toBeInTheDocument();
  });

  /* =====================================================
       DELETE
    ===================================================== */

  test("deletes an email sender identity", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Delete"));

    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith("EMAIL-001");
    });

    expect(screen.queryByText("security@vodafone.com")).not.toBeInTheDocument();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Deleted security@vodafone.com",
    );
  });

  test("shows an error when delete fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockRemove.mockRejectedValueOnce(new Error("Delete failed"));

    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Delete"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not delete Email ID. Please try again.",
    );

    expect(screen.getByText("security@vodafone.com")).toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  /* =====================================================
       EDIT
    ===================================================== */

  test("opens the edit dialog", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Edit"));

    expect(
      screen.getByRole("heading", {
        name: /edit email record/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("security@vodafone.com"),
    ).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Security campaign sender"),
    ).toBeInTheDocument();
  });

  test("closes the edit dialog using Cancel", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Edit"));

    fireEvent.click(
      screen.getByRole("button", {
        name: /^cancel$/i,
      }),
    );

    expect(
      screen.queryByRole("heading", {
        name: /edit email record/i,
      }),
    ).not.toBeInTheDocument();
  });

  test("updates an email record", async () => {
    const updatedSender = {
      ...verifiedSender,

      email: "updated.security@vodafone.com",

      description: "Updated security sender",

      // Important:
      // Make sure this test follows
      // the normal update branch.
      verificationEmailSent: false,

      verificationError: null,
    };

    mockUpdate.mockResolvedValueOnce(updatedSender);

    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Edit"));

    const emailInput = screen.getByDisplayValue("security@vodafone.com");

    const descriptionInput = screen.getByDisplayValue(
      "Security campaign sender",
    );

    fireEvent.change(emailInput, {
      target: {
        value: "updated.security@vodafone.com",
      },
    });

    fireEvent.change(descriptionInput, {
      target: {
        value: "Updated security sender",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /save changes/i,
      }),
    );

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        "EMAIL-001",
        expect.objectContaining({
          email: "updated.security@vodafone.com",

          description: "Updated security sender",
        }),
      );
    });

    expect(
      await screen.findByText("updated.security@vodafone.com"),
    ).toBeInTheDocument();

    expect(screen.queryByText("security@vodafone.com")).not.toBeInTheDocument();

    expect(screen.getByRole("alert")).toHaveTextContent("Updated Email record");
  });

  test("shows verification feedback when update sends verification", async () => {
    const updatedSender = {
      ...verifiedSender,
      email: "changed@vodafone.com",
      verificationStatus: "Pending",
      verificationEmailSent: true,
    };

    mockUpdate.mockResolvedValueOnce(updatedSender);

    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Edit"));

    fireEvent.change(screen.getByDisplayValue("security@vodafone.com"), {
      target: {
        value: "changed@vodafone.com",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /save changes/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Updated. Verification email sent.",
    );
  });

  test("shows error when update fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockUpdate.mockRejectedValueOnce(new Error("Update request failed"));

    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(getActionButtonForEmail("security@vodafone.com", "Edit"));

    fireEvent.click(
      screen.getByRole("button", {
        name: /save changes/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Update request failed",
    );

    consoleSpy.mockRestore();
  });

  /* =====================================================
       REFRESH VERIFICATION STATUS
    ===================================================== */

  test("refreshes sender verification statuses", async () => {
    renderPage();

    await waitForEmailsToLoad();

    mockList.mockResolvedValueOnce([
      {
        ...pendingSender,
        verificationStatus: "Verified",
      },
    ]);

    fireEvent.click(
      screen.getByRole("button", {
        name: /refresh status/i,
      }),
    );

    await waitFor(() => {
      expect(mockList).toHaveBeenCalledTimes(2);
    });

    expect(
      await screen.findByText(/verified in ses:\s*1\s*of\s*1/i),
    ).toBeInTheDocument();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Verification status updated from SES",
    );
  });

  test("disables refresh button while request is running", async () => {
    let resolveRefresh;

    renderPage();

    await waitForEmailsToLoad();

    mockList.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /refresh status/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /refresh status/i,
      }),
    ).toBeDisabled();

    resolveRefresh(initialSenders);

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /refresh status/i,
        }),
      ).toBeEnabled();
    });
  });

  test("shows error when status refresh fails", async () => {
    renderPage();

    await waitForEmailsToLoad();

    mockList.mockRejectedValueOnce(new Error("Refresh failed"));

    fireEvent.click(
      screen.getByRole("button", {
        name: /refresh status/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not reach the server. Please try again.",
    );
  });

  /* =====================================================
       SEND VERIFICATION
    ===================================================== */

  test("sends verification email for unverified sender", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^send verification$/i,
      }),
    );

    await waitFor(() => {
      expect(mockSendVerification).toHaveBeenCalledWith("EMAIL-003");
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Verification email sent.",
    );
  });

  test("resends verification for pending sender", async () => {
    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^resend$/i,
      }),
    );

    await waitFor(() => {
      expect(mockSendVerification).toHaveBeenCalledWith("EMAIL-002");
    });
  });

  test("shows Sending state while verification request runs", async () => {
    let resolveVerification;

    mockSendVerification.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveVerification = resolve;
        }),
    );

    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^send verification$/i,
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /sending/i,
      }),
    ).toBeDisabled();

    resolveVerification({
      ...unverifiedSender,
      verificationStatus: "Pending",
      verificationEmailSent: true,
    });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  test("shows error when verification request fails", async () => {
    mockSendVerification.mockRejectedValueOnce(
      new Error("SES verification failed"),
    );

    renderPage();

    await waitForEmailsToLoad();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^send verification$/i,
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "SES verification failed",
    );

    expect(screen.getByRole("alert")).toHaveAttribute("data-type", "error");
  });

  /* =====================================================
       VERIFICATION DISPLAY
    ===================================================== */

  test("renders verification badges", async () => {
    renderPage();

    await waitForEmailsToLoad();

    expect(screen.getByText("Verified")).toBeInTheDocument();

    expect(screen.getByText("Pending")).toBeInTheDocument();

    expect(screen.getAllByText("Not verified").length).toBeGreaterThanOrEqual(
      1,
    );
  });

  test("shows placeholder message for non-verifiable address", async () => {
    renderPage();

    await waitForEmailsToLoad();

    expect(screen.getByText("Placeholder address")).toBeInTheDocument();
  });

  /* =====================================================
       TOAST
    ===================================================== */

  test("closes Toast notification", async () => {
    renderPage();

    await waitForEmailsToLoad();

    // Intentionally submit empty form
    // to trigger local-part validation Toast
    fireEvent.click(getSubmitButton());

    const toast = await screen.findByRole("alert");

    expect(toast).toBeInTheDocument();

    expect(toast).toHaveTextContent(
      "Please enter the local part of the Email ID",
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      }),
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  /* =====================================================
       DARK MODE
    ===================================================== */

  test("renders successfully in dark mode", async () => {
    useUserType.mockReturnValue({
      isDark: true,
      user: {
        name: "Admin User",
        role: "Admin",
      },
    });

    renderPage();

    await waitForEmailsToLoad();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /email ids & domains/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("img", {
        name: /email ids & domains/i,
      }),
    ).toHaveAttribute("src", "email-dark-icon.png");
  });
});
