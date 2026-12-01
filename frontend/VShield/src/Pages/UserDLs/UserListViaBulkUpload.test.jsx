import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import UserListViaBulkUpload from "./UserListViaBulkUpload";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

/* ================= MOCKS ================= */

const { navigate, getParam, lookupPeople, upload } = vi.hoisted(() => ({
  navigate: vi.fn(),
  getParam: vi.fn(),
  lookupPeople: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useSearchParams: () => [{ get: getParam }],
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/people", () => ({
  lookupPeople,

  usePeopleSearch: () => ({
    people: [],
    loading: false,
    error: null,
  }),
}));

vi.mock("../../services/api", () => ({
  api: {
    userLists: {
      upload,
      update: vi.fn(),
      list: vi.fn(),
      members: vi.fn(),
    },
  },
}));

vi.mock("../../appConfig", () => ({
  DEMO_USER: {
    name: "Demo",
    email: "demo@vodafone.com",
  },
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock(
  "../../assets/UserListScreenAssets/ExcelIconUserListsScreen.png",
  () => ({
    default: "excel.png",
  }),
);

vi.mock("../../assets/UserListScreenAssets/CSVIconUserListsScreen.png", () => ({
  default: "csv.png",
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));

/* ================= DATA ================= */

const people = new Map([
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
  [
    "riya@vodafone.com",
    {
      UserName: "Riya",
      Department: "Finance",
      Country: "UK",
      "HookRate%": 40,
      "ReportRate%": 60,
    },
  ],
]);

/* ================= HELPERS ================= */

const renderPage = () => render(<UserListViaBulkUpload />);

const csvFile = () => {
  const text = [
    "User Name,Email ID,Department,Location",
    "Kartik,kartik@vodafone.com,Technology,India",
    "Riya,riya@vodafone.com,Finance,UK",
  ].join("\n");

  const file = new File([text], "security.csv", { type: "text/csv" });

  // Makes CSV reading reliable in jsdom.
  Object.defineProperty(file, "text", {
    value: vi.fn().mockResolvedValue(text),
  });

  return file;
};

const loadCsv = async () => {
  fireEvent.change(document.querySelector('input[type="file"]'), {
    target: {
      files: [csvFile()],
    },
  });

  fireEvent.click(
    screen.getByRole("button", {
      name: /^load$/i,
    }),
  );

  await screen.findByText("kartik@vodafone.com");
};

/* ================= TESTS ================= */

describe("UserListViaBulkUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    getParam.mockReturnValue(null);

    useUserType.mockReturnValue({
      isDark: false,
      userEmail: "admin@vodafone.com",
    });

    lookupPeople.mockResolvedValue(people);

    upload.mockResolvedValue({
      totalUsers: 2,
    });
  });

  test("renders and navigates back", () => {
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

    expect(navigate).toHaveBeenCalledWith("/user-dls");
  });

  test("validates Load without file", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^load$/i,
      }),
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /please select an excel or csv file first/i,
    );
  });

  test("loads CSV recipients", async () => {
    renderPage();

    await loadCsv();

    expect(screen.getByText("riya@vodafone.com")).toBeInTheDocument();

    expect(screen.getByText("Total Users: 2")).toBeInTheDocument();

    expect(screen.getByText("30.0%")).toBeInTheDocument();

    expect(screen.getByText("70.0%")).toBeInTheDocument();
  });

  test("deletes recipient", async () => {
    renderPage();

    await loadCsv();

    fireEvent.click(screen.getByTitle("Delete Riya"));

    expect(screen.queryByText("riya@vodafone.com")).not.toBeInTheDocument();

    expect(
      screen.getByText(/recipient riya removed successfully/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Total Users: 1")).toBeInTheDocument();
  });

  test("saves uploaded list", async () => {
    renderPage();

    await loadCsv();

    const nameInput = screen
      .getAllByPlaceholderText("Type here")
      .find((el) => el.tagName === "INPUT");

    fireEvent.change(nameInput, {
      target: {
        value: "Security Team",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /save.*submit/i,
      }),
    );

    await waitFor(() => {
      expect(upload).toHaveBeenCalledTimes(1);
    });

    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Security Team",
        listId: undefined,
        file: expect.any(File),
      }),
    );

    expect(
      screen.getByText(/saved 'security team' with 2 recipients/i),
    ).toBeInTheDocument();
  });
});
