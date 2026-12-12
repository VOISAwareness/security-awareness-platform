import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

vi.mock("../../services/api", () => ({ api, contentV3: null }));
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
  default: ({ title }) => <div title={title} />,
}));

const ROWS = [
  { LandingPageID: "LP-001", LandingPageName: "Microsoft Login", LandingPageContent: "<p>a</p>", ownership: "template" },
  { LandingPageID: "LP-002", LandingPageName: "HR Portal", LandingPageContent: "<p>b</p>", ownership: "mine", isShared: false, createdBy: ALICE },
  { LandingPageID: "LP-003", LandingPageName: "Payroll Notice", LandingPageContent: "<p>c</p>", ownership: "mine", isShared: true, createdBy: ALICE },
  { LandingPageID: "LP-004", LandingPageName: "Bob's Page", LandingPageContent: "<p>d</p>", ownership: "shared", isShared: true, createdBy: "bob@example.test" },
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
  localStorage.clear();
  vi.clearAllMocks();
  landingPageDraftSync.resetScenarioDraftSync();
  useUserType.mockReturnValue({ isDark: false });
  api.landingPages.list.mockResolvedValue(ROWS);
  fakeDraftServer();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("LandingPageCatalogue: the gallery", () => {
  test("lists the pages this person may see, asking as them", async () => {
    renderAt();
    expect(await screen.findByText("Microsoft Login")).toBeInTheDocument();
    expect(api.landingPages.list).toHaveBeenCalledWith(ALICE);
  });

  test("each card offers what its owner rules allow", async () => {
    renderAt();
    const template = await card("Microsoft Login");
    expect(within(template).getByRole("button", { name: "Clone LP-001" })).toBeInTheDocument();
    expect(within(template).queryByRole("button", { name: /Edit LP-001/ })).toBeNull();
    expect(within(template).queryByRole("button", { name: /Delete/ })).toBeNull();

    const mine = await card("HR Portal");
    expect(within(mine).getByRole("button", { name: "Edit LP-002" })).toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: "Publish LP-002" })).toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: "Delete LP-002" })).toBeInTheDocument();

    const published = await card("Payroll Notice");
    expect(within(published).getByRole("button", { name: "Edit LP-003" })).toBeInTheDocument();
    expect(within(published).queryByRole("button", { name: /Publish/ })).toBeNull();

    const others = await card("Bob's Page");
    expect(within(others).getByRole("button", { name: "Clone LP-004" })).toBeInTheDocument();
    expect(within(others).getByText(/Published by Bob/)).toBeInTheDocument();
  });

  test("searches by name", async () => {
    renderAt();
    await screen.findByText("Microsoft Login");
    fireEvent.change(screen.getByLabelText("Search landing pages"), { target: { value: "hr" } });
    expect(screen.getByText("HR Portal")).toBeInTheDocument();
    expect(screen.queryByText("Microsoft Login")).toBeNull();
  });

  test("Publish shares a page of one's own", async () => {
    api.landingPages.publish.mockResolvedValue({});
    renderAt();
    fireEvent.click(within(await card("HR Portal")).getByRole("button", { name: "Publish LP-002" }));
    await waitFor(() => expect(api.landingPages.publish).toHaveBeenCalledWith("LP-002", ALICE));
  });

  test("Clone makes a page of one's own and opens it in the designer", async () => {
    api.landingPages.create.mockResolvedValue({ LandingPageID: "LP-010", LandingPageName: "Microsoft Login", createdBy: ALICE, ownership: "mine" });
    renderAt();
    fireEvent.click(within(await card("Microsoft Login")).getByRole("button", { name: "Clone LP-001" }));
    await waitFor(() =>
      expect(api.landingPages.create).toHaveBeenCalledWith({
        LandingPageName: "Microsoft Login",
        LandingPageDescription: "",
        LandingPageContent: "<p>a</p>",
        createdBy: ALICE,
      })
    );
    await waitFor(() => expect(where.search).toBe("?edit=LP-010"));
  });

  test("deleting a published page asks first, as its owner", async () => {
    api.landingPages.remove.mockResolvedValue(null);
    renderAt();
    fireEvent.click(within(await card("Payroll Notice")).getByRole("button", { name: "Delete LP-003" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/won't be able to pick this landing page/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(api.landingPages.remove).toHaveBeenCalledWith("LP-003", ALICE));
    await waitFor(() => expect(screen.queryByText("Payroll Notice")).toBeNull());
  });

  test("previews a page and closes it", async () => {
    renderAt();
    const row = await card("Microsoft Login");
    fireEvent.click(within(row).getByRole("button", { name: /Preview/ }));
    expect(screen.getByTitle("Landing Page Preview")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Close Preview"));
    expect(screen.queryByTitle("Landing Page Preview")).toBeNull();
  });

  test("shows the bundled samples when the API can't be reached", async () => {
    api.landingPages.list.mockRejectedValue(new Error("offline"));
    renderAt();
    expect(await screen.findByText("Fallback Page")).toBeInTheDocument();
    expect(screen.getByText(/Could not reach the server/)).toBeInTheDocument();
  });
});

describe("LandingPageCatalogue: the designer and its drafts", () => {
  const typeName = (name) => fireEvent.change(screen.getByLabelText(/Landing\s*Page Name/), { target: { value: name } });
  const typeHtml = (html) => fireEvent.change(screen.getByLabelText("Landing Page HTML"), { target: { value: html } });

  test("Create New opens the shared canvas in its landing page mode", async () => {
    renderAt();
    fireEvent.click(await screen.findByRole("button", { name: /Create New/ }));
    const canvas = await screen.findByLabelText("Landing Page HTML");
    expect(canvas).toHaveAttribute("data-mode", "landing");
    expect(canvas).toHaveAttribute("data-fill-height", "yes");
    expect(where.search).toBe("?new=1");
  });

  test("Save makes a new page of the author's own, private until published", async () => {
    api.landingPages.create.mockResolvedValue({ LandingPageID: "LP-011", LandingPageName: "Prize Draw" });
    renderAt("/landing-page-catalogue?new=1");
    await screen.findByLabelText("Landing Page HTML");
    typeName("Prize Draw");
    typeHtml("<div>Win</div>");
    fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    fireEvent.click(await screen.findByText("Submit"));
    await waitFor(() =>
      expect(api.landingPages.create).toHaveBeenCalledWith({
        LandingPageName: "Prize Draw",
        LandingPageDescription: "",
        LandingPageContent: "<div>Win</div>",
        createdBy: ALICE,
      })
    );
    await waitFor(() => expect(where.search).toBe(""));
  });

  test("editing one's published page saves unpublished changes (a revision)", async () => {
    api.landingPages.create.mockResolvedValue({ LandingPageID: "LP-012", revisionOf: "LP-003" });
    renderAt("/landing-page-catalogue?edit=LP-003");
    expect(await screen.findByDisplayValue("Payroll Notice")).toBeInTheDocument();
    typeHtml("<p>c v2</p>");
    fireEvent.click(screen.getByRole("button", { name: "SAVE CHANGES" }));
    fireEvent.click(await screen.findByText("Submit"));
    await waitFor(() =>
      expect(api.landingPages.create).toHaveBeenCalledWith(
        expect.objectContaining({ revisionOf: "LP-003", createdBy: ALICE, LandingPageContent: "<p>c v2</p>" })
      )
    );
  });

  test("editing one's unpublished page saves onto it, as its owner", async () => {
    api.landingPages.update.mockResolvedValue({ LandingPageID: "LP-002", LandingPageName: "HR Portal 2" });
    renderAt("/landing-page-catalogue?edit=LP-002");
    await screen.findByDisplayValue("HR Portal");
    typeName("HR Portal 2");
    fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    fireEvent.click(await screen.findByText("Submit"));
    await waitFor(() =>
      expect(api.landingPages.update).toHaveBeenCalledWith(
        "LP-002",
        expect.objectContaining({ LandingPageName: "HR Portal 2" }),
        ALICE
      )
    );
  });

  test("work left unsaved waits under Drafts and is offered back once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const first = renderAt("/landing-page-catalogue?new=1");
    await screen.findByLabelText("Landing Page HTML");
    typeName("Half done");
    typeHtml("<p>wip</p>");
    await act(async () => {
      vi.advanceTimersByTime(600); // the browser copy is written
    });
    first.unmount();

    renderAt();
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Continue your landing page?");
    expect(dialog).toHaveTextContent("Half done");
    // Closing it answers it: not asked again on the next visit.
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("tab", { name: /Drafts/ }));
    expect(await screen.findByText("Half done")).toBeInTheDocument();
  });

  test("Save as draft keeps the work and lands on Drafts", async () => {
    renderAt("/landing-page-catalogue?new=1");
    await screen.findByLabelText("Landing Page HTML");
    typeName("Parked page");
    typeHtml("<p>later</p>");
    fireEvent.click(screen.getByRole("button", { name: /Save as draft/ }));
    expect(await screen.findByText(/saved as a draft/)).toBeInTheDocument();
    expect(await screen.findByText("Parked page")).toBeInTheDocument();
    expect(api.landingPages.create).not.toHaveBeenCalled();
  });

  test("a page created from the campaign goes back to it, attached", async () => {
    api.landingPages.create.mockResolvedValue({ LandingPageID: "LP-020", LandingPageName: "From campaign" });
    renderAt({
      pathname: "/landing-page-catalogue",
      state: { createNew: true, returnTo: "/start-campaign/landing-page", returnState: { fromWizard: true } },
    });
    await screen.findByLabelText("Landing Page HTML");
    typeName("From campaign");
    typeHtml("<p>x</p>");
    fireEvent.click(screen.getByRole("button", { name: "SAVE" }));
    fireEvent.click(await screen.findByText("Submit"));
    await waitFor(() => expect(where.pathname).toBe("/start-campaign/landing-page"));
    expect(where.state).toEqual(
      expect.objectContaining({ fromWizard: true, createdLandingPage: { LandingPageID: "LP-020", LandingPageName: "From campaign" } })
    );
  });

  test("Back returns to where the designer was opened from", async () => {
    renderAt({
      pathname: "/landing-page-catalogue",
      state: { createNew: true, returnTo: "/create-scenario/new/outcomes", returnState: { fromScenario: true } },
    });
    await screen.findByLabelText("Landing Page HTML");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(where.pathname).toBe("/create-scenario/new/outcomes"));
  });
});
