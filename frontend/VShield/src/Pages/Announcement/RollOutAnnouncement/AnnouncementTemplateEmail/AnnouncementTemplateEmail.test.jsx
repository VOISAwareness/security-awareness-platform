// @vitest-environment jsdom
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ============================================================
// SAFE IN-MEMORY LOCALSTORAGE POLYFILL (Fixes Node 22+ / Vitest stub)
// ============================================================
const createLocalStorageMock = () => {
  let store = {};
  return {
    getItem: vi.fn((key) => (key in store ? store[key] : null)),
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
};

const localStorageMock = createLocalStorageMock();
Object.defineProperty(globalThis, "localStorage", {
  value: localStorageMock,
  writable: true,
  configurable: true,
});
if (typeof window !== "undefined") {
  Object.defineProperty(window, "localStorage", {
    value: localStorageMock,
    writable: true,
    configurable: true,
  });
}

// ============================================================
// MODULE MOCKS
// ============================================================

const mockNavigate = vi.fn();

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(() => ({ isDark: false })),
}));

vi.mock("../../../../services/api", () => ({
  api: {
    senderIdentities: {
      list: vi.fn(),
    },
    userLists: {
      members: vi.fn(),
    },
  },
}));

vi.mock("../../../../services/campaignSenders", () => ({
  senderChoices: vi.fn((rows = []) =>
    rows.map((r) => ({
      email: r.email,
      label: r.selectable === false ? `${r.email} (Unverified)` : r.email,
      selectable: r.selectable !== false,
      addedAt: r.addedAt ?? NaN,
    }))
  ),
  sortByAdded: vi.fn((list, order) => {
    if (!order) return list;
    return [...list].sort((a, b) =>
      order === "newest" ? b.addedAt - a.addedAt : a.addedAt - b.addedAt
    );
  }),
  noVerifiedSender: vi.fn(
    (options) => options.length === 0 || options.every((o) => !o.selectable)
  ),
}));

vi.mock("../../../../services/announcements", () => ({
  useAnnouncementData: vi.fn(),
  announcementTemplatesLive: {
    announcement: [
      {
        announcementScenarioId: "scn-1",
        announcementScenarioName: "Security Policy Update",
        announcementSenderEmailId: "security@company.com",
        announcementSenderName: "Security Team",
        announcementEmailSubject: "Important Security Update",
        announcementEmailBody: "<p>Please review the policy.</p>",
      },
      {
        announcementScenarioId: "scn-2",
        announcementScenarioName: "IT Maintenance",
        announcementSenderEmailId: "it-ops@company.com",
        announcementSenderName: "IT Operations",
        announcementEmailSubject: "Scheduled Downtime",
        announcementEmailBody: "<p>Maintenance tonight.</p>",
      },
    ],
  },
  userListsLive: {
    savedUserLists: [
      {
        id: "list-1",
        name: "Engineering Users",
        description: "All Eng Staff",
        type: "Bulk Upload",
        totalUsers: 2,
        aggregatedHookRate: "12%",
        aggregatedReportRate: "65%",
        departmentBreakdown: [{ dept: "Engineering", count: 2 }],
        locationBreakdown: [{ location: "India", count: 2 }],
        users: [
          { email: "dev1@company.com", department: "Engineering", location: "India" },
          { email: "dev2@company.com", department: "Engineering", location: "India" },
        ],
      },
    ],
    syncedDistributionLists: [
      {
        dlId: "dl-1",
        dlName: "Global HR DL",
        description: "HR Distribution List",
        members: [{ email: "hr1@company.com", department: "HR", country: "UK" }],
      },
    ],
  },
}));

vi.mock("../../../../services/people", () => ({
  usePeopleSearch: vi.fn(() => ({
    people: [
      {
        UserID: "u-101",
        UserEMailID: "alice@company.com",
        UserName: "Alice Smith",
        Department: "Finance",
        "HookRate%": 18,
      },
    ],
    loading: false,
  })),
}));

vi.mock("../../../../services/simulationPages", () => ({
  SUBJECT_FX: [
    { label: "{{FirstName}}", desc: "Recipient first name" },
    { label: "{{Department}}", desc: "Recipient department" },
  ],
}));

vi.mock("../../../../services/announcementActions", () => ({
  announcementProblem: vi.fn(() => null),
  rolloutAckPoints: vi.fn(() => 30),
  wantsTrainingPath: vi.fn(() => false),
}));

vi.mock("../../../../services/announcementTraining", () => ({
  NO_TRAINING: { trainingAssigned: false },
  rolloutSteps: vi.fn(() => [
    { id: "s1", step: 1, titleLine1: "Scenario", titleLine2: "Details" },
    { id: "s2", step: 2, titleLine1: "Email", titleLine2: "Template" },
    { id: "s3", step: 3, titleLine1: "Review", titleLine2: "Launch" },
  ]),
}));

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../../../GlobalComponents/AnchoredPanel", () => ({
  default: ({ open, children }) =>
    open ? <div data-testid="anchored-panel">{children}</div> : null,
}));

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message, title, onClose }) => (
    <div role="alert" data-testid="error-toast">
      <span>{title}</span>
      <span>{message}</span>
      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

vi.mock("../../../../GlobalComponents/PeopleSearchFooter", () => ({
  default: () => <div data-testid="people-search-footer" />,
}));

vi.mock(
  "../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor",
  () => ({
    default: ({ value, onChange, placeholder }) => (
      <textarea
        data-testid="rich-text-editor"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    ),
  })
);

// Import Component & Mocked Services
import AnnouncementTemplateEmail from "./AnnouncementTemplateEmail";
import { api } from "../../../../services/api";
import {
  announcementProblem,
  wantsTrainingPath,
} from "../../../../services/announcementActions";

const DRAFT_STORAGE_KEY = "voisshield_active_announcement_draft";

describe("AnnouncementTemplateEmail Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorageMock.clear();

    api.senderIdentities.list.mockResolvedValue([
      {
        email: "security@company.com",
        selectable: true,
        addedAt: new Date("2026-01-10").getTime(),
      },
      {
        email: "it-ops@company.com",
        selectable: true,
        addedAt: new Date("2026-03-15").getTime(),
      },
      {
        email: "pending@company.com",
        selectable: false,
        addedAt: new Date("2026-02-01").getTime(),
      },
    ]);

    api.userLists.members.mockResolvedValue([
      { email: "dev1@company.com", department: "Engineering", location: "India" },
      { email: "dev2@company.com", department: "Engineering", location: "India" },
    ]);

    announcementProblem.mockReturnValue(null);
    wantsTrainingPath.mockReturnValue(false);
  });

  afterEach(() => {
    cleanup();
    localStorageMock.clear();
  });

  // ============================================================
  // 1. INITIALIZATION & DRAFT PRE-FILLING
  // ============================================================
  describe("Initialization & Draft State", () => {
    it("pre-fills fields from the default matched scenario when localStorage draft is empty", async () => {
      render(<AnnouncementTemplateEmail />);

      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      expect(screen.queryByText("ROLLOUT NEW ANNOUNCEMENT")).not.toBeNull();
      expect(screen.queryByText("security@company.com")).not.toBeNull();
      expect(screen.getByLabelText("Sender Name").value).toBe("Security Team");
      expect(screen.queryByDisplayValue("Important Security Update")).not.toBeNull();
      expect(screen.getByTestId("rich-text-editor").value).toBe(
        "<p>Please review the policy.</p>"
      );
    });

    it("initializes empty fields when draft is set to Start Fresh", async () => {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ announcementScenarioId: "start-fresh", isStartFresh: true })
      );

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      expect(screen.getByLabelText("Sender Name").value).toBe("");
      expect(screen.getByTestId("rich-text-editor").value).toBe("");
      expect(screen.getAllByText("Select from dropdown").length).toBeGreaterThanOrEqual(2);
    });

    it("restores saved values from localStorage draft over template defaults", async () => {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          announcementSenderEmailId: "custom@company.com",
          announcementSenderName: "Custom Sender",
          announcementEmailSubject: "Custom Draft Subject",
          announcementEmailBody: "<p>Saved draft body</p>",
        })
      );

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      expect(screen.queryByText("custom@company.com")).not.toBeNull();
      expect(screen.getByLabelText("Sender Name").value).toBe("Custom Sender");
      expect(screen.queryByDisplayValue("Custom Draft Subject")).not.toBeNull();
      expect(screen.getByTestId("rich-text-editor").value).toBe("<p>Saved draft body</p>");
    });
  });

  // ============================================================
  // 2. SENDER EMAIL ID DROPDOWN (SEARCH, SORT, SELECT, FALLBACK)
  // ============================================================
  describe("Sender Email ID Dropdown", () => {
    it("shows loading state before sender identities API resolves", () => {
      api.senderIdentities.list.mockReturnValue(new Promise(() => {}));

      render(<AnnouncementTemplateEmail />);

      const triggerBtn = screen.getByRole("button", { expanded: false });
      fireEvent.click(triggerBtn);

      expect(screen.queryByText("Loading Email IDs...")).not.toBeNull();
    });

    it("filters sender emails by search query, disables unverified emails, and closes on Escape", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      const triggerBtn = screen.getByRole("button", { expanded: false });
      fireEvent.click(triggerBtn);

      // Wait for sender rows state update to render options
      const unverifiedOption = await screen.findByRole("option", {
        name: /pending@company\.com/i,
      });
      expect(unverifiedOption.disabled).toBe(true);

      const filterInput = screen.getByLabelText("Filter email IDs");
      fireEvent.change(filterInput, { target: { value: "nonexistent" } });
      expect(
        screen.queryByText('No Email ID matches "nonexistent".')
      ).not.toBeNull();

      fireEvent.change(filterInput, { target: { value: "it-ops" } });
      expect(
        screen.queryByRole("option", { name: /it-ops@company\.com/i })
      ).not.toBeNull();

      fireEvent.keyDown(filterInput, { key: "Escape" });
      expect(
        screen.queryByRole("listbox", { name: "Sender Email ID" })
      ).toBeNull();
    });

    it("selects a verified email, auto-populates matching Sender Name, and persists to localStorage", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { expanded: false }));

      const itOpsOption = await screen.findByRole("option", {
        name: /it-ops@company\.com/i,
      });
      fireEvent.click(itOpsOption);

      expect(
        screen.queryByRole("listbox", { name: "Sender Email ID" })
      ).toBeNull();
      expect(screen.getByLabelText("Sender Name").value).toBe("IT Operations");

      const savedDraft = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY));
      expect(savedDraft.announcementSenderEmailId).toBe("it-ops@company.com");
      expect(savedDraft.announcementSenderName).toBe("IT Operations");
    });

    it("cycles through sort states (newest -> oldest -> default) when sort button is clicked", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { expanded: false }));

      const sortBtn = screen.getByRole("button", {
        name: /Sort by date added\. Click to show the newest/i,
      });

      // Click 1 -> Newest first
      fireEvent.click(sortBtn);
      expect(
        screen.queryByRole("button", {
          name: /Sorted by date added, newest first/i,
        })
      ).not.toBeNull();

      // Click 2 -> Oldest first
      fireEvent.click(
        screen.getByRole("button", {
          name: /Sorted by date added, newest first/i,
        })
      );
      expect(
        screen.queryByRole("button", {
          name: /Sorted by date added, oldest first/i,
        })
      ).not.toBeNull();
    });

    it("falls back to bundled scenario sender emails if api.senderIdentities.list fails", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      api.senderIdentities.list.mockRejectedValueOnce(new Error("Network Error"));

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { expanded: false }));

      expect(
        await screen.findByRole("option", { name: /security@company\.com/i })
      ).not.toBeNull();
      expect(
        screen.queryByRole("option", { name: /it-ops@company\.com/i })
      ).not.toBeNull();

      consoleSpy.mockRestore();
    });
  });

  // ============================================================
  // 3. SUBJECT INPUT, DYNAMIC FX PARAMETERS & RICH TEXT EDITOR
  // ============================================================
  describe("Subject, FX Parameters & Email Body", () => {
    it("strips line breaks in Email Subject and inserts dynamic FX tokens", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      const subjectTextarea = screen.getByDisplayValue("Important Security Update");

      fireEvent.change(subjectTextarea, { target: { value: "Hello\nWorld" } });
      expect(subjectTextarea.value).toBe("Hello World");

      const fxTrigger = screen.getByTitle("Add Dynamic Parameter to Subject");
      fireEvent.click(fxTrigger);

      const firstNameToken = screen.getByText("{{FirstName}}");
      fireEvent.click(firstNameToken);

      expect(subjectTextarea.value).toContain("{{FirstName}}");

      const savedDraft = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY));
      expect(savedDraft.announcementEmailSubject).toContain("{{FirstName}}");
    });

    it("persists changes when Sender Name and Email Body are edited", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.change(screen.getByLabelText("Sender Name"), {
        target: { value: "Global Comms" },
      });
      fireEvent.change(screen.getByTestId("rich-text-editor"), {
        target: { value: "<p>Updated announcement HTML</p>" },
      });

      const savedDraft = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY));
      expect(savedDraft.announcementSenderName).toBe("Global Comms");
      expect(savedDraft.announcementEmailBody).toBe("<p>Updated announcement HTML</p>");
    });
  });

  // ============================================================
  // 4. RECIPIENT LIST LOADING & SINGLE USER PICKER
  // ============================================================
  describe("Recipients & Analytics Breakdown", () => {
    it("selects a Recipient List, loads members, and renders summary stats & charts", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      expect(
        screen.queryByText("Load the User List to View the Details")
      ).not.toBeNull();

      fireEvent.click(screen.getByText("Select from dropdown"));
      fireEvent.click(screen.getByText("Engineering Users"));
      fireEvent.click(screen.getByRole("button", { name: /Load/i }));

      await waitFor(() =>
        expect(api.userLists.members).toHaveBeenCalledWith("list-1", { max: 1000 })
      );

      await waitFor(() => {
        expect(screen.queryByText("Total Recipients")).not.toBeNull();
        expect(screen.queryByText("12%")).not.toBeNull();
        expect(screen.queryByText("65%")).not.toBeNull();
        expect(screen.queryByText("Engineering")).not.toBeNull();
        expect(screen.queryByText("INDIA")).not.toBeNull();
      });
    });

    it("allows selecting an individual user from the Single User dropdown", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByText("Add email IDs one by one"));
      fireEvent.click(screen.getByText("alice@company.com"));

      expect(screen.queryByText("alice@company.com")).not.toBeNull();
    });
  });

  // ============================================================
  // 5. VALIDATION TOASTS & NAVIGATION (NEXT / BACK)
  // ============================================================
  describe("Form Validation & Step Navigation", () => {
    it("shows validation error toasts sequentially for missing required fields", async () => {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({ announcementScenarioId: "start-fresh", isStartFresh: true })
      );

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      const nextBtn = screen.getByRole("button", { name: /NEXT/i });

      // 1. Missing Sender Email ID
      fireEvent.click(nextBtn);
      expect(
        screen.queryByText("Please specify a Sender Email ID")
      ).not.toBeNull();

      // Select a Sender Email ID
      fireEvent.click(screen.getByRole("button", { expanded: false }));
      const secOption = await screen.findByRole("option", {
        name: /security@company\.com/i,
      });
      fireEvent.click(secOption);

      // 2. Missing Sender Name
      fireEvent.change(screen.getByLabelText("Sender Name"), {
        target: { value: "   " },
      });
      fireEvent.click(nextBtn);
      expect(screen.queryByText("Please specify a Sender Name")).not.toBeNull();

      // 3. Missing Subject
      fireEvent.change(screen.getByLabelText("Sender Name"), {
        target: { value: "Security Team" },
      });
      fireEvent.click(nextBtn);
      expect(
        screen.queryByText("Please specify an Email Subject")
      ).not.toBeNull();

      // 4. Missing Loaded Recipient List
      const textareas = screen.getAllByPlaceholderText("Type Here");
      const subjectTextarea = textareas.find((el) => el.tagName === "TEXTAREA");
      fireEvent.change(subjectTextarea, { target: { value: "Urgent Notice" } });

      fireEvent.click(nextBtn);
      expect(
        screen.queryByText("Please select and load a Recipient List to proceed")
      ).not.toBeNull();
    });

    it("shows error toast when announcementProblem returns a body validation issue", async () => {
      announcementProblem.mockReturnValue("Email body cannot be empty.");

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByText("Select from dropdown"));
      fireEvent.click(screen.getByText("Engineering Users"));
      fireEvent.click(screen.getByRole("button", { name: /Load/i }));
      await waitFor(() => expect(api.userLists.members).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { name: /NEXT/i }));
      expect(screen.queryByText("Email body cannot be empty.")).not.toBeNull();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("navigates to /announcements/review when valid and wantsTrainingPath is false", async () => {
      wantsTrainingPath.mockReturnValue(false);

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByText("Select from dropdown"));
      fireEvent.click(screen.getByText("Engineering Users"));
      fireEvent.click(screen.getByRole("button", { name: /Load/i }));
      await waitFor(() => expect(api.userLists.members).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { name: /NEXT/i }));

      expect(mockNavigate).toHaveBeenCalledWith("/announcements/review");
      const savedDraft = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY));
      expect(savedDraft.trainingAssigned).toBe(false);
      expect(savedDraft.isListLoaded).toBe(true);
    });

    it("navigates to /announcements/training when valid and wantsTrainingPath is true", async () => {
      wantsTrainingPath.mockReturnValue(true);

      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByText("Select from dropdown"));
      fireEvent.click(screen.getByText("Engineering Users"));
      fireEvent.click(screen.getByRole("button", { name: /Load/i }));
      await waitFor(() => expect(api.userLists.members).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { name: /NEXT/i }));

      expect(mockNavigate).toHaveBeenCalledWith("/announcements/training");
    });

    it("saves current draft state and navigates to /announcements/details when Back is clicked", async () => {
      render(<AnnouncementTemplateEmail />);
      await waitFor(() => expect(api.senderIdentities.list).toHaveBeenCalled());

      fireEvent.click(screen.getByRole("button", { name: /Previous/i }));

      expect(mockNavigate).toHaveBeenCalledWith("/announcements/details");
      const savedDraft = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY));
      expect(savedDraft.announcementSenderEmailId).toBe("security@company.com");
    });
  });
});