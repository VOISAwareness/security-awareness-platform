import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import UserListUploadViaDL from "./UserListUploadViaDL";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

const { mockNavigate, mockGetSearchParam } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockGetSearchParam: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,

  useSearchParams: () => [
    {
      get: mockGetSearchParam,
    },
  ],
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/people", () => ({
  usePeople: () => ({
    loading: false,

    byEmail: new Map([
      [
        "kartik@vodafone.com",
        {
          UserName: "Kartik Samantaray",
          Department: "Technology",
          Country: "India",
          "HookRate%": 20,
          "ReportRate%": 80,
        },
      ],

      [
        "riya@vodafone.com",
        {
          UserName: "Riya Sharma",
          Department: "Finance",
          Country: "UK",
          "HookRate%": 40,
          "ReportRate%": 60,
        },
      ],
    ]),
  }),
}));

vi.mock("./UserDLsData.json", () => ({
  default: {
    syncedDistributionLists: [
      {
        dlId: "security-team@vodafone.com",

        members: ["kartik@vodafone.com", "riya@vodafone.com"],
      },

      {
        dlId: "empty-list@vodafone.com",
        members: [],
      },
    ],

    savedUserLists: [],
  },
}));

vi.mock("../../appConfig", () => ({
  DEMO_USER: {
    email: "demo@vodafone.com",
  },
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock(
  "../../assets/UserListScreenAssets/ExchangeIconUserListScreens.png",
  () => ({
    default: "exchange-icon.png",
  }),
);

vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message, title, type, onClose }) => (
    <div role="alert" data-type={type}>
      {title && <strong>{title}</strong>}

      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

const renderPage = () => render(<UserListUploadViaDL />);

const selectAndLoadDL = async () => {
  const dlInput = screen.getByPlaceholderText(
    "search for distribution lists here",
  );

  fireEvent.focus(dlInput);

  const option = await screen.findByText("security-team@vodafone.com");

  fireEvent.click(option);

  await waitFor(() => {
    expect(dlInput).toHaveValue("security-team@vodafone.com");
  });

  fireEvent.click(
    screen.getByRole("button", {
      name: /^load$/i,
    }),
  );

  await waitFor(() => {
    expect(screen.getByText("Total Users: 2")).toBeInTheDocument();
  });
};

const localStorageMock = (() => {
  let store = {};

  return {
    getItem: vi.fn((key) => {
      return store[key] ?? null;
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

const getCohortNameInput = () =>
  screen
    .getAllByPlaceholderText("Type here")
    .find((el) => el.tagName.toLowerCase() === "input");

const getDescriptionInput = () =>
  screen
    .getAllByPlaceholderText("Type here")
    .find((el) => el.tagName.toLowerCase() === "textarea");

describe("UserListUploadViaDL", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    localStorage.removeItem("voisshield_user_dls_data");

    vi.useRealTimers();

    mockGetSearchParam.mockReturnValue(null);

    useUserType.mockReturnValue({
      isDark: false,
      userEmail: "kartik@vodafone.com",
    });
  });

  test("renders page and navigates back", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /recipients lists/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/user-dls");
  });

  test("shows validation when Load is clicked without selecting a DL", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^load$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please select a Distribution List first!",
    );
  });

  test("selects a DL and loads its members", async () => {
    renderPage();

    await selectAndLoadDL();

    expect(screen.getByText("Total Users: 2")).toBeInTheDocument();

    expect(
      screen.getByText("Loaded 2 users from Active Directory"),
    ).toBeInTheDocument();
  });

  test("deletes a loaded member", async () => {
    renderPage();

    await selectAndLoadDL();

    const deleteButtons = screen.getAllByTitle(/^Delete /i);

    expect(deleteButtons.length).toBe(2);

    // Delete second loaded recipient
    fireEvent.click(deleteButtons[1]);

    expect(screen.getByText(/removed successfully/i)).toBeInTheDocument();

    expect(screen.getByText("Total Users: 1")).toBeInTheDocument();
  });

  test("saves a loaded distribution list", async () => {
    renderPage();

    await selectAndLoadDL();

    fireEvent.change(getCohortNameInput(), {
      target: {
        value: "Security Team",
      },
    });

    fireEvent.change(getDescriptionInput(), {
      target: {
        value: "Security recipients",
      },
    });

    const saveButton = screen.getByRole("button", {
      name: /save.*submit/i,
    });

    await waitFor(() => {
      expect(saveButton).toBeEnabled();
    });

    fireEvent.click(saveButton);

    await waitFor(() => {
      const messages = screen.getAllByRole("alert");

      expect(
        messages.some((element) =>
          element.textContent.includes(
            "Saved User List 'Security Team' successfully!",
          ),
        ),
      ).toBe(true);
    });

    const savedData = JSON.parse(
      localStorage.getItem("voisshield_user_dls_data"),
    );

    expect(savedData[0]).toEqual(
      expect.objectContaining({
        UserListName: "Security Team",
        UploadType: "Distribution List",
        dlId: "security-team@vodafone.com",
        UserListsDescription: "Security recipients",
        TotalEmailIDsCount: 2,
        EMailIDs: ["kartik@vodafone.com", "riya@vodafone.com"],
      }),
    );
  });

  test("shows warning when selected DL has no members", () => {
    renderPage();

    const dlInput = screen.getByPlaceholderText(
      "search for distribution lists here",
    );

    fireEvent.focus(dlInput);

    fireEvent.click(screen.getByText("empty-list@vodafone.com"));

    fireEvent.click(
      screen.getByRole("button", {
        name: /^load$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "No user records found in this Distribution List",
    );

    expect(
      screen.getByRole("button", {
        name: /save.*submit/i,
      }),
    ).toBeDisabled();
  });
});
