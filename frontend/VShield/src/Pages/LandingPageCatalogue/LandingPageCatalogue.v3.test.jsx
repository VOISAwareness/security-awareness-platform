import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LandingPageCatalogue from "./LandingPageCatalogue";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { landingPageDraftSync } from "../../services/landingPageDrafts";

const ALICE = "alice@example.test";

const { api } = vi.hoisted(() => ({
  api: {
    landingPages: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      publish: vi.fn(),
      remove: vi.fn(),
    },
    landingPageDrafts: {
      list: vi.fn(),
      get: vi.fn(),
      save: vi.fn(),
      remove: vi.fn(),
    },
  },
}));

// Built for the V3 API: contentV3 is set.
vi.mock("../../services/api", () => ({ api, contentV3: {} }));
vi.mock("../../services/identity", () => ({ currentActor: () => "alice@example.test" }));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: vi.fn() }));
vi.mock("../../appConfig", () => ({ APP_URL: "http://localhost" }));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));
vi.mock("../../services/landingHtml", () => ({
  MAX_LANDING_BYTES: 102400,
  sanitizeLandingHtml: (html) => html,
  landingBytes: () => 1000,
  splitCanvasBg: (html) => ({ bg: "#ffffff", html }),
}));
vi.mock("./LandingPageCatalogues.json", () => ({
  default: { landingPages: [{ LandingPageID: "LP-999", LandingPageName: "Fallback Page", LandingPageContent: "<p>f</p>" }] },
}));
vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message, title }) => (
    <div role="status">
      {title && <span>{title}</span>}
      <span>{message}</span>
    </div>
  ),
}));
// The shared canvas (tested on its own) as a plain textarea, showing its mode.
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
vi.mock("./CanvasPageThumbnail", () => ({ default: () => <div /> }));
vi.mock("../Scenarios/CreateNewScenario/EmailDetailsTab/FittedPageFrame", () => ({
  default: ({ title, html }) => <div title={title} data-html={html} />,
}));

// V3 list rows: no HTML (decision D1); the preview picture's link instead.
const ROWS = [
  { LandingPageID: "LP-001", LandingPageName: "Microsoft Login", ownership: "template", previewImageUrl: "https://s3.example/lp-001.jpg", version: 1 },
  { LandingPageID: "LP-002", LandingPageName: "HR Portal", ownership: "mine", isShared: false, createdBy: ALICE, version: 3 },
];

let where;
const track = (location) => {
  where = location;
};
function Where() {
  const location = useLocation();
  useEffect(() => track(location), [location]);
  return null;
}

const renderAt = (entry = "/landing-page-catalogue") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/landing-page-catalogue" element={<><LandingPageCatalogue /><Where /></>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );

const card = async (name) => (await screen.findByText(name)).closest('[data-testid="landing-card"]');

// The drafts routes as the server keeps them: what is saved is listed and read back.
let serverDrafts;
const fakeDraftServer = () => {
  serverDrafts = new Map();
  api.landingPageDrafts.list.mockImplementation(async () =>
    [...serverDrafts.values()].map(({ draftId, rev, savedAt, summary }) => ({ draftId, rev, savedAt, summary }))
  );
  api.landingPageDrafts.get.mockImplementation(async (id) => {
    const row = serverDrafts.get(id);
    if (!row) throw Object.assign(new Error("Draft not found"), { status: 404 });
    return row;
  });
  api.landingPageDrafts.save.mockImplementation(async (id, body) => {
    const row = {
      draftId: id,
      rev: body.baseRev + 1,
      saveId: body.saveId,
      savedAt: body.draft.savedAt,
      activeTab: 0,
      version: 1,
      summary: body.summary,
      formData: body.draft.formData,
      edit: body.draft.edit || null,
    };
    serverDrafts.set(id, row);
    return { draftId: id, rev: row.rev, saveId: row.saveId, savedAt: row.savedAt };
  });
  api.landingPageDrafts.remove.mockImplementation(async (id) => {
    serverDrafts.delete(id);
    return null;
  });
};

beforeEach(() => {
  // Built for V3: the build switch the services read, as well as the api mock.
  vi.stubEnv("VITE_CONTENT_MODEL", "v3");
  localStorage.clear();
  vi.clearAllMocks();
  landingPageDraftSync.resetScenarioDraftSync();
  useUserType.mockReturnValue({ isDark: false });
  api.landingPages.list.mockResolvedValue(ROWS);
  fakeDraftServer();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("LandingPageCatalogue on the V3 API", () => {
  test("a card shows the page's preview picture; a page with none yet is read and drawn as today", async () => {
    api.landingPages.get.mockResolvedValue({ ...ROWS[1], LandingPageContent: "<p>HR page</p>" });
    renderAt();
    const withPicture = await card("Microsoft Login");
    expect(withPicture.querySelector("img")).toHaveAttribute("src", "https://s3.example/lp-001.jpg");
    expect(withPicture.querySelector("iframe")).toBeNull();
    const without = await card("HR Portal");
    await waitFor(() => expect(without.querySelector("iframe")?.getAttribute("srcdoc") || "").toContain("HR page"));
    expect(without.querySelector("img")).toBeNull();
    expect(api.landingPages.get).toHaveBeenCalledWith("LP-002");
    expect(api.landingPages.get).not.toHaveBeenCalledWith("LP-001"); // it has a picture: never read for its card
  });

  test("Preview reads the page in full first", async () => {
    api.landingPages.get.mockResolvedValue({ ...ROWS[0], LandingPageContent: "<p>the page</p>" });
    renderAt();
    fireEvent.click(within(await card("Microsoft Login")).getByRole("button", { name: /Preview/ }));
    await waitFor(() =>
      expect(screen.getByTitle("Landing Page Preview")).toHaveAttribute("data-html", "<p>the page</p>")
    );
    expect(api.landingPages.get).toHaveBeenCalledWith("LP-001");
  });

  test("Clone asks the server to copy the page (a list row has no HTML to send)", async () => {
    api.landingPages.create.mockResolvedValue({ LandingPageID: "LP-010", LandingPageName: "Microsoft Login", createdBy: ALICE, ownership: "mine" });
    renderAt();
    fireEvent.click(within(await card("Microsoft Login")).getByRole("button", { name: "Clone LP-001" }));
    await waitFor(() =>
      expect(api.landingPages.create).toHaveBeenCalledWith(expect.objectContaining({ copyOf: "LP-001", createdBy: ALICE }))
    );
    await waitFor(() => expect(where.search).toBe("?edit=LP-010"));
  });

  test("the designer opens the page read in full, never an empty one", async () => {
    api.landingPages.get.mockResolvedValue({ ...ROWS[1], LandingPageContent: "<p>full page</p>" });
    renderAt("/landing-page-catalogue?edit=LP-002");
    expect(await screen.findByDisplayValue("<p>full page</p>")).toBeInTheDocument();
    expect(api.landingPages.get).toHaveBeenCalledWith("LP-002");
  });
});
