import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import AnnouncementsCampaignEmail from "./AnnouncementTemplateEmail";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

const { mockNavigate, mockMembers } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockMembers: vi.fn(),
}));

/* Router */

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

/* Context */

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

/* API */

vi.mock("../../../../services/api", () => ({
  api: {
    userLists: {
      members: mockMembers,
    },
  },
}));

/* Announcement data */

vi.mock("../../../../services/announcements", () => ({
  useAnnouncementData: vi.fn(),

  announcementTemplatesLive: {
    announcement: [
      {
        announcementScenarioId: "SCN-001",
        announcementSenderEmailId: "security@vodafone.com",
        announcementSenderName: "Security Team",
        announcementEmailSubject: "Security Notification",
        announcementEmailBody: "<p>Hello {{userName}}</p>",
      },
    ],
  },

  userListsLive: {
    savedUserLists: [
      {
        id: "LIST-001",
        name: "Security Team List",
        description: "Security recipients",
        type: "Bulk Upload",
        totalUsers: 2,
        aggregatedHookRate: "20%",
        aggregatedReportRate: "70%",
        departmentBreakdown: [
          {
            dept: "Technology",
            count: 2,
          },
        ],
        locationBreakdown: [
          {
            location: "India",
            count: 2,
          },
        ],
        users: [],
      },
    ],

    syncedDistributionLists: [],
  },
}));

/* People search */

vi.mock("../../../../services/people", () => ({
  usePeopleSearch: () => ({
    people: [],
    loading: false,
    hasMore: false,
  }),
}));

vi.mock("../../../../GlobalComponents/PeopleSearchFooter", () => ({
  default: () => null,
}));

/* Toast */

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message, title, onClose }) => (
    <div role="alert">
      {title && <strong>{title}</strong>}
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

/* The shared canvas editor (tested on its own) as a plain textarea. */

vi.mock("../../../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor", () => ({
  default: ({ value, onChange, mode, halfWidth }) => (
    <textarea
      aria-label="Email Body Editor"
      data-mode={mode}
      data-half-width={halfWidth ? "yes" : "no"}
      value={value || ""}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

/* localStorage */

const storage = (() => {
  let data = {};

  return {
    getItem: vi.fn((key) => data[key] ?? null),

    setItem: vi.fn((key, value) => {
      data[key] = String(value);
    }),

    removeItem: vi.fn((key) => {
      delete data[key];
    }),

    clear: vi.fn(() => {
      data = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", {
  value: storage,
  configurable: true,
});

/* Helpers */

const renderPage = () => render(<AnnouncementsCampaignEmail />);

// The Sender Email ID dropdown (GlobalComponents/DropdownSelect).
const chooseSender = (email) => {
  fireEvent.click(screen.getAllByText("Select from dropdown")[0]);
  fireEvent.click(screen.getByRole("option", { name: email }));
};

const selectAndLoadList = async () => {
  const dropdowns = screen.getAllByText("Select from dropdown");

  // Recipient List dropdown (the last one: the sender's no longer says it once chosen)
  fireEvent.click(dropdowns[dropdowns.length - 1]);

  fireEvent.click(await screen.findByText("Security Team List"));

  fireEvent.click(
    screen.getByRole("button", {
      name: /^load$/i,
    }),
  );

  await waitFor(() => {
    expect(mockMembers).toHaveBeenCalledWith("LIST-001", { max: 1000 });
  });
};

describe("AnnouncementsCampaignEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.clear();

    // Start with an empty form.
    storage.setItem(
      "voisshield_active_announcement_draft",
      JSON.stringify({
        isStartFresh: true,
        announcementScenarioId: "start-fresh",
      }),
    );

    useUserType.mockReturnValue({
      isDark: false,
    });

    mockMembers.mockResolvedValue([
      {
        email: "kartik@vodafone.com",
        department: "Technology",
        location: "India",
      },
      {
        email: "riya@vodafone.com",
        department: "Technology",
        location: "India",
      },
    ]);

    // JSDOM may not provide this editor API.
    document.execCommand = vi.fn();
  });

  test("renders and navigates back", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /rollout new announcement/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/details");
  });

  test("validates required sender email", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please specify a Sender Email ID",
    );

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("Sender Name is required", () => {
    renderPage();

    chooseSender("security@vodafone.com");
    fireEvent.change(screen.getByLabelText("Sender Name"), {
      target: { value: "   " },
    });

    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please specify a Sender Name",
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("selects and loads recipient list", async () => {
    renderPage();

    await selectAndLoadList();

    expect(screen.getByText("Security Team List")).toBeInTheDocument();

    expect(screen.getByText("Total Recipients")).toBeInTheDocument();

    expect(mockMembers).toHaveBeenCalledWith("LIST-001", { max: 1000 });
  });

  test("saves draft and proceeds to review", async () => {
    renderPage();

    chooseSender("security@vodafone.com");

    // There are two Type Here inputs:
    // Sender Name and Email Subject.
    const textInputs = screen.getAllByPlaceholderText("Type Here");

    fireEvent.change(textInputs[1], {
      target: {
        value: "Important Security Update",
      },
    });

    await selectAndLoadList();

    // The email needs an acknowledgement On-Click before it can go on.
    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/On-Click/);

    const editor = screen.getByLabelText("Email Body Editor");
    expect(editor).toHaveAttribute("data-mode", "announcement");
    // half of the page: a one-row ribbon until expanded
    expect(editor).toHaveAttribute("data-half-width", "yes");
    fireEvent.change(editor, {
      target: { value: '<a href="{{ackLink}}?then=myspace">I acknowledge</a>' },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/review");

    const savedDraft = JSON.parse(
      storage.getItem("voisshield_active_announcement_draft"),
    );

    expect(savedDraft).toEqual(
      expect.objectContaining({
        announcementSenderEmailId: "security@vodafone.com",

        announcementEmailSubject: "Important Security Update",

        selectedListId: "LIST-001",

        selectedListName: "Security Team List",

        isListLoaded: true,

        announcementEmailBody: '<a href="{{ackLink}}?then=myspace">I acknowledge</a>',
        // no path attached: the roll-out's training columns say so
        training: "No",
        mandatory: "NA",
        trainingPathAttached: "",
        announcementAcknowledged: 0,
      }),
    );
  });

  test("Attach Training Path goes to step 3 with the On-Click's points", async () => {
    renderPage();
    chooseSender("security@vodafone.com");
    fireEvent.change(screen.getAllByPlaceholderText("Type Here")[1], { target: { value: "Policy update" } });
    await selectAndLoadList();

    // the step strip shows step 3 as soon as the On-Click asks for it
    expect(screen.queryByText("Attach Training")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Email Body Editor"), {
      target: { value: '<div data-ack-points="20"><a href="{{ackLink}}?then=path">I acknowledge</a></div>' },
    });
    expect(screen.getByText("Attach Training")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^next$/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/announcements/training");
    const savedDraft = JSON.parse(storage.getItem("voisshield_active_announcement_draft"));
    expect(savedDraft.announcementAcknowledged).toBe(20);
  });

  test("the chosen template's edited email is already on the canvas", () => {
    storage.setItem(
      "voisshield_active_announcement_draft",
      JSON.stringify({
        announcementScenarioId: "SCN-001",
        announcementEmailBody: '<p>Edited</p><a href="{{ackLink}}">OK</a>',
      }),
    );
    renderPage();
    expect(screen.getByLabelText("Email Body Editor")).toHaveValue('<p>Edited</p><a href="{{ackLink}}">OK</a>');
  });
});
