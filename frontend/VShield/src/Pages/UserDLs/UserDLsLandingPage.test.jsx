import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import UserDLsLandingPage from "./UserDLsLandingPage";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

/* ==================== MOCKS ==================== */

const { navigate, list, membersPage, remove, summary } = vi.hoisted(() => ({
  navigate: vi.fn(),
  list: vi.fn(),
  membersPage: vi.fn(),
  remove: vi.fn(),
  summary: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/api", () => ({
  api: {
    userLists: {
      list,
      membersPage,
      remove,
    },
    campaigns: {
      summary,
    },
  },
}));

vi.mock("../../services/people", () => ({
  usePeopleByEmail: () => ({
    byEmail: new Map([
      [
        "kartik@vodafone.com",
        {
          UserName: "Kartik",
          Department: "Technology",
          Country: "India",
          "HookRate%": 20,
          "ReportRate%": 80,
        },
      ],
    ]),
  }),
}));

vi.mock("../../services/listUsage", () => ({
  listUsageCounts: () => ({
    "LIST-001": 2,
    "DL-001": 1,
  }),

  timesUsed: (item, counts) => counts?.[item.id] ?? item.usedCount ?? 0,
}));

vi.mock("../../shared/dateTime", () => ({
  formatDateTime: (value) => value,
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../GlobalComponents/PageLoading", () => ({
  default: ({ show }) =>
    show ? <div data-testid="loading">Loading</div> : null,
}));

vi.mock("../../GlobalComponents/ViewTabs", () => ({
  default: ({ tabs, onChange }) => (
    <div>
      {tabs.map((tab) => (
        <button key={tab.id} onClick={() => onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("../../GlobalComponents/DraftDialog", () => ({
  default: ({ open, title, detail, onPrimary, onSecondary }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {detail}

        <button onClick={onPrimary}>Delete</button>

        <button onClick={onSecondary}>Cancel</button>
      </div>
    ) : null,
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  Toast: ({ title, message, onClose }) => (
    <div role="alert">
      <strong>{title}</strong>
      <span>{message}</span>

      <button onClick={onClose}>Close Toast</button>
    </div>
  ),
}));

/* ==================== DATA ==================== */

const lists = [
  {
    userListId: "LIST-001",
    name: "Security Team",
    type: "Bulk Upload",
    description: "Security users",
    totalUsers: 10,
    createdBy: "admin@vodafone.com",
  },
  {
    dlId: "DL-001",
    dlName: "Managers DL",
    listType: "SYNCED",
    description: "Management users",
    totalUsers: 20,
    createdBy: "manager@vodafone.com",
  },
];

/* ==================== HELPERS ==================== */

const renderPage = (props = {}) => render(<UserDLsLandingPage {...props} />);

const ready = () => screen.findByText("Security Team");

/* ==================== TESTS ==================== */

describe("UserDLsLandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,
    });

    list.mockResolvedValue(lists);
    summary.mockResolvedValue([]);
    membersPage.mockResolvedValue({
      data: [
        {
          email: "kartik@vodafone.com",
        },
      ],
      next: null,
    });
    remove.mockResolvedValue({});
  });

  test("loads recipient lists", async () => {
    renderPage();

    expect(screen.getByTestId("loading")).toBeInTheDocument();

    await ready();

    expect(screen.getByText("Managers DL")).toBeInTheDocument();

    expect(screen.getByText("02 Saved Lists")).toBeInTheDocument();
  });

  test("navigates to bulk and DL pages", async () => {
    renderPage();
    await ready();

    fireEvent.click(
      screen
        .getByRole("heading", {
          name: /upload user list via/i,
        })
        .closest('[role="button"]'),
    );

    expect(navigate).toHaveBeenCalledWith("/user-lists/bulk-upload");

    fireEvent.click(
      screen
        .getByRole("heading", {
          name: /add user list via prepared distribution/i,
        })
        .closest('[role="button"]'),
    );

    expect(navigate).toHaveBeenCalledWith("/user-lists/add-dl");
  });

  test("searches and filters lists", async () => {
    renderPage();
    await ready();

    fireEvent.change(
      screen.getByPlaceholderText(/search by id, name, or creator/i),
      {
        target: {
          value: "Managers",
        },
      },
    );

    expect(screen.getByText("Managers DL")).toBeInTheDocument();

    expect(screen.queryByText("Security Team")).not.toBeInTheDocument();

    fireEvent.change(
      screen.getByPlaceholderText(/search by id, name, or creator/i),
      {
        target: {
          value: "",
        },
      },
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Bulk Upload",
      }),
    );

    expect(screen.getByText("Security Team")).toBeInTheDocument();

    expect(screen.queryByText("Managers DL")).not.toBeInTheDocument();
  });

  test("the members pop-up shows more a page at a time", async () => {
    membersPage
      .mockResolvedValueOnce({ data: [{ email: "kartik@vodafone.com" }], next: "kartik@vodafone.com" })
      .mockResolvedValueOnce({ data: [{ email: "zoya@vodafone.com", userName: "Zoya" }], next: null });
    renderPage();
    await ready();

    fireEvent.click(screen.getAllByTitle("View Recipient Members")[0]);
    expect(await screen.findByText("Kartik")).toBeInTheDocument();

    fireEvent.click(await screen.findByText(/Show more/));
    expect(await screen.findByText("Zoya")).toBeInTheDocument();
    expect(screen.getByText("Kartik")).toBeInTheDocument(); // the first page stays
    expect(membersPage).toHaveBeenLastCalledWith("LIST-001", { size: 100, after: "kartik@vodafone.com" });
    expect(screen.queryByText(/Show more/)).not.toBeInTheDocument();
  });

  test("opens members modal", async () => {
    renderPage();
    await ready();

    fireEvent.click(screen.getAllByTitle("View Recipient Members")[0]);

    expect(await screen.findByText("Kartik")).toBeInTheDocument();

    // the pop-up reads one page, not the whole list
    expect(membersPage).toHaveBeenCalledWith("LIST-001", { size: 100, after: null });
    expect(screen.queryByText(/Show more/)).not.toBeInTheDocument(); // nothing more to show

    expect(screen.getByText("Technology")).toBeInTheDocument();

    expect(screen.getByText("20%")).toBeInTheDocument();

    expect(screen.getByText("80%")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^close$/i,
      }),
    );

    expect(screen.queryByText("Kartik")).not.toBeInTheDocument();
  });

  test("opens correct edit routes", async () => {
    renderPage();
    await ready();

    const buttons = screen.getAllByTitle("Edit List");

    fireEvent.click(buttons[0]);

    expect(navigate).toHaveBeenCalledWith(
      "/user-lists/bulk-upload?edit=LIST-001",
    );

    fireEvent.click(buttons[1]);

    expect(navigate).toHaveBeenCalledWith("/user-lists/add-dl?edit=DL-001");
  });

  test("deletes a recipient list", async () => {
    renderPage();
    await ready();

    fireEvent.click(screen.getAllByTitle("Delete List")[0]);

    const dialog = screen.getByRole("dialog", {
      name: /delete this recipient list/i,
    });

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: /^delete$/i,
      }),
    );

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith("LIST-001");
    });

    expect(screen.queryByText("Security Team")).not.toBeInTheDocument();

    expect(
      screen.getByText('"Security Team" was deleted.'),
    ).toBeInTheDocument();
  });
});
