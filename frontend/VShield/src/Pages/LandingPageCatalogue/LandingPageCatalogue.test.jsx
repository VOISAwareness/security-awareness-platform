import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LandingPageCatalogue from "./LandingPageCatalogue";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

/* =========================================================
   MOCK FUNCTIONS
========================================================= */

const {
  mockList,
  mockCreate,
  mockUpdate,
  mockRemove,
  mockNavigate,
  mockUseLocation,
} = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockCreate: vi.fn(),
  mockUpdate: vi.fn(),
  mockRemove: vi.fn(),
  mockNavigate: vi.fn(),
  mockUseLocation: vi.fn(),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,

    useNavigate: () => mockNavigate,

    useLocation: () => mockUseLocation(),
  };
});

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/api", () => ({
  api: {
    landingPages: {
      list: mockList,
      create: mockCreate,
      update: mockUpdate,
      remove: mockRemove,
    },
  },
}));

vi.mock("../../appConfig", () => ({
  APP_URL: "http://localhost",
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../services/landingHtml", () => ({
  MAX_LANDING_BYTES: 102400,

  sanitizeLandingHtml: (html) => `<main>${html}</main>`,

  landingBytes: () => 1000,

  splitCanvasBg: (html) => ({
    bg: "#ffffff",
    html,
  }),
}));

vi.mock("./LandingPageCatalogues.json", () => ({
  default: {
    landingPages: [
      {
        LandingPageID: "LP-999",

        LandingPageName: "Fallback Page",

        LandingPageDescription: "Fallback Description",

        LandingPageContent: "<div>Fallback</div>",

        CreatedDate: "30-Nov-2026",
      },
    ],
  },
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message, title, onClose }) => (
    <div role="alert">
      {title && <span>{title}</span>}

      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// The shared canvas (tested on its own) as a plain textarea, showing the
// mode it was opened in.
vi.mock("../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor", () => ({
  default: ({ value, onChange, mode, fillHeight }) => (
    <textarea
      aria-label="Landing Page HTML"
      data-mode={mode}
      data-fill-height={fillHeight ? "yes" : "no"}
      value={value || ""}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock("./LandingPageDesigner", () => ({
  default: ({
    currentView,
    VIEW_EDITOR,
    renderEditorContent,
    showSaveChoiceModal,
    handleCommitSubmit,
  }) => (
    <>
      {currentView === VIEW_EDITOR && (
        <div data-testid="editor">{renderEditorContent()}</div>
      )}

      {showSaveChoiceModal && (
        <div role="dialog" aria-label="Save Landing Page">
          <button type="button" onClick={handleCommitSubmit}>
            Confirm Save
          </button>
        </div>
      )}
    </>
  ),
}));

const getPageNameInput = () => {
  const elements =
    screen.getAllByPlaceholderText("Type here");

  return elements.find(
    (element) =>
      element.tagName.toLowerCase() === "input"
  );
};

const getPageDescriptionInput = () => {
  const elements =
    screen.getAllByPlaceholderText("Type here");

  return elements.find(
    (element) =>
      element.tagName.toLowerCase() === "textarea"
  );
};

const getHtmlEditor = () => {
  return screen.getByRole("textbox", {
    name: /landing page html/i,
  });
};

const pages = [
  {
    LandingPageID: "LP-001",

    LandingPageName: "Microsoft Login",

    LandingPageDescription: "Microsoft phishing page",

    LandingPageContent: "<div>Microsoft Page</div>",

    CreatedDate: "01-Nov-2026",
  },

  {
    LandingPageID: "LP-002",

    LandingPageName: "HR Portal",

    LandingPageDescription: "HR simulation page",

    LandingPageContent: "<div>HR Page</div>",

    CreatedDate: "02-Nov-2026",
  },
];

const createdPage = {
  LandingPageID: "LP-003",

  LandingPageName: "New Landing Page",

  LandingPageDescription: "New Description",

  LandingPageContent: "<html><div>New HTML</div></html>",

  CreatedDate: "30-Nov-2026",
};

const renderPage = () => {
  return render(<LandingPageCatalogue />);
};

const waitForPages = async () => {
  await waitFor(() => {
    expect(screen.getByText("Microsoft Login")).toBeInTheDocument();
  });
};

const openCreate = async () => {
  fireEvent.click(
    screen.getByRole("button", {
      name: /create new/i,
    }),
  );

  expect(await screen.findByTestId("editor")).toBeInTheDocument();
};

describe("LandingPageCatalogue", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,

      user: {
        role: "Admin",
      },
    });

    mockUseLocation.mockReturnValue({
      pathname: "/landing-page-catalogue",

      state: null,
    });

    mockList.mockResolvedValue(pages);

    mockCreate.mockResolvedValue(createdPage);

    mockUpdate.mockResolvedValue(pages[0]);

    mockRemove.mockResolvedValue({
      success: true,
    });

    vi.spyOn(window, "confirm").mockReturnValue(true);

    vi.spyOn(window, "prompt").mockReturnValue("New Landing Page");
  });

  test("loads landing pages", async () => {
    renderPage();

    await waitForPages();

    expect(mockList).toHaveBeenCalledTimes(1);

    expect(screen.getByText("Microsoft Login")).toBeInTheDocument();

    expect(screen.getByText("HR Portal")).toBeInTheDocument();
  });

  test("searches landing pages", async () => {
    renderPage();

    await waitForPages();

    const searchInput = getPageNameInput();

    fireEvent.change(searchInput, {
      target: {
        value: "HR",
      },
    });

    expect(screen.getByText("HR Portal")).toBeInTheDocument();

    expect(screen.queryByText("Microsoft Login")).not.toBeInTheDocument();
  });

  test("opens Create New editor", async () => {
    renderPage();

    await waitForPages();

    await openCreate();

    expect(screen.getByTestId("editor")).toBeInTheDocument();

    expect(screen.getByText("LP-003")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    ).toBeInTheDocument();
  });

  test("opens existing landing page for editing", async () => {
    renderPage();

    await waitForPages();

    fireEvent.click(screen.getAllByTitle("Edit in Designer")[0]);

    expect(screen.getByTestId("editor")).toBeInTheDocument();

    expect(screen.getByDisplayValue("Microsoft Login")).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Microsoft phishing page"),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("textbox", {
        name: /landing page html/i,
      }),
    ).toHaveValue("<main><div>Microsoft Page</div></main>"); // script stripped on the way in
  });

  test("the designer is the shared canvas in its landing page mode, filling the page", async () => {
    renderPage();
    await waitForPages();
    fireEvent.click(screen.getAllByTitle("Edit in Designer")[0]);
    const editor = screen.getByRole("textbox", { name: /landing page html/i });
    expect(editor).toHaveAttribute("data-mode", "landing");
    expect(editor).toHaveAttribute("data-fill-height", "yes");
  });

  test("a page from the earlier editor opens with its training button as the My Training On-Click", async () => {
    mockList.mockResolvedValue([
      {
        ...pages[0],
        LandingPageContent:
          '<div class="vshield-custom-btn" data-action="training" data-url="/my-training"><a href="https://app.example/my-training" target="_top" onclick="return false;">Go</a></div>',
      },
    ]);
    renderPage();
    await waitForPages();
    fireEvent.click(screen.getAllByTitle("Edit in Designer")[0]);
    const value = screen.getByRole("textbox", { name: /landing page html/i }).value;
    expect(value).toContain('data-action="my-training"');
    expect(value).toContain('href="{{trainingLink}}"');
    expect(value).not.toContain("onclick");
  });

  test("a canvas page that is opened and left untouched has no unsaved changes", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPage();
    await waitForPages();
    fireEvent.click(screen.getAllByTitle("Edit in Designer")[0]);
    // the canvas reports its laid-out copy of the page once, on opening
    fireEvent.change(screen.getByRole("textbox", { name: /landing page html/i }), {
      target: { value: '<div class="vshield-page"><div>Microsoft Page</div></div>' },
    });
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  test("Back is labelled Back and, opened from the gallery, returns to it", async () => {
    renderPage();
    await waitForPages();
    fireEvent.click(screen.getAllByTitle("Edit in Designer")[0]);
    const back = screen.getByRole("button", { name: /^back$/i });
    fireEvent.click(back);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.queryByTestId("editor")).not.toBeInTheDocument();
  });

  test("Back returns to Create Scenario when the designer was opened from there", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/landing-page-catalogue",
      state: { createNew: true, returnToScenario: true, returnTo: "/create-scenario/new/outcomes?draft=SD-1" },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^back$/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/create-scenario/new/outcomes?draft=SD-1", undefined);
  });

  test("Back returns to the campaign's Landing Page step, still in the wizard", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/landing-page-catalogue",
      state: { createNew: true, returnTo: "/start-campaign/landing-page", returnState: { fromWizard: true } },
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^back$/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/start-campaign/landing-page", { state: { fromWizard: true } });
  });

  test("a page created from the campaign goes back to it, attached", async () => {
    mockUseLocation.mockReturnValue({
      pathname: "/landing-page-catalogue",
      state: { createNew: true, returnTo: "/start-campaign/landing-page", returnState: { fromWizard: true } },
    });
    renderPage();
    await screen.findByTestId("editor");
    fireEvent.change(getHtmlEditor(), { target: { value: "<div>New HTML</div>" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    fireEvent.click(screen.getByRole("button", { name: /confirm save/i }));
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith("/start-campaign/landing-page", {
        replace: true,
        state: { fromWizard: true, landingPageCreatedFromScenario: false, createdLandingPage: createdPage },
      })
    );
  });

  test("opens and closes preview", async () => {
    renderPage();

    await waitForPages();

    fireEvent.click(
      screen.getAllByRole("button", {
        name: /preview/i,
      })[0],
    );

    expect(screen.getByTitle("Landing Page Preview")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Close Preview"));

    expect(screen.queryByTitle("Landing Page Preview")).not.toBeInTheDocument();
  });

  test("deletes landing page", async () => {
    renderPage();

    await waitForPages();

    fireEvent.click(screen.getAllByTitle("Delete Landing Page")[0]);

    fireEvent.click(
      screen.getByRole("button", {
        name: /confirm delete/i,
      }),
    );

    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith("LP-001");
    });

    expect(screen.queryByText("Microsoft Login")).not.toBeInTheDocument();

    expect(screen.getByRole("alert")).toHaveTextContent("Deleted LP-001");
  });

  test("creates a landing page", async () => {
    renderPage();

    await waitForPages();

    // Open Create editor
    fireEvent.click(
      screen.getByRole("button", {
        name: /create new/i,
      }),
    );

    expect(await screen.findByTestId("editor")).toBeInTheDocument();

    // Get fields
    const nameInput = getPageNameInput();

    const descriptionInput = getPageDescriptionInput();

    const htmlEditor = getHtmlEditor();

    expect(nameInput).toBeTruthy();
    expect(descriptionInput).toBeTruthy();
    expect(htmlEditor).toBeInTheDocument();

    // Fill Page Name
    fireEvent.change(nameInput, {
      target: {
        value: "New Landing Page",
      },
    });

    // Fill Description
    fireEvent.change(descriptionInput, {
      target: {
        value: "New Description",
      },
    });

    // Fill HTML
    fireEvent.change(htmlEditor, {
      target: {
        value: "<div>New HTML</div>",
      },
    });

    expect(nameInput).toHaveValue("New Landing Page");

    expect(descriptionInput).toHaveValue("New Description");

    expect(htmlEditor).toHaveValue("<div>New HTML</div>");

    // Click SAVE
    fireEvent.click(
      screen.getByRole("button", {
        name: /^save$/i,
      }),
    );

    // Save confirmation should open
    expect(
      screen.getByRole("dialog", {
        name: /save landing page/i,
      }),
    ).toBeInTheDocument();

    // Confirm
    fireEvent.click(
      screen.getByRole("button", {
        name: /confirm save/i,
      }),
    );

    // Check API
    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        LandingPageName: "New Landing Page",

        LandingPageDescription: "New Description",

        LandingPageContent: expect.stringContaining("New HTML"),
      }),
    );

    // New page should appear in gallery
    expect(await screen.findByText("New Landing Page")).toBeInTheDocument();

    // Success Toast
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Created 'LP-003' successfully!",
    );
  });

  test("shows fallback pages when API fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mockList.mockRejectedValueOnce(new Error("Server unavailable"));

    renderPage();

    expect(await screen.findByText("Fallback Page")).toBeInTheDocument();

    expect(screen.getByRole("alert")).toHaveTextContent(
      /could not reach the server/i,
    );

    consoleSpy.mockRestore();
  });
});
