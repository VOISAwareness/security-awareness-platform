import { useEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LandingPageDetails from "./LandingPageDetails";

const { navigate, update, flush, draftState, editorProps, locationState, landingApi } = vi.hoisted(() => ({
  navigate: vi.fn(),
  update: vi.fn(),
  flush: vi.fn(() => Promise.resolve()),
  draftState: { draft: null },
  editorProps: { current: null },
  locationState: { current: null },
  landingApi: { list: vi.fn(), get: vi.fn(), update: vi.fn() },
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ pathname: "/start-campaign/landing-page", state: locationState.current }),
}));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: () => ({ isDark: false }) }));
vi.mock("../../services/api", () => ({ api: { landingPages: landingApi } }));
vi.mock("../../services/useCampaignDraft", () => ({
  useCampaignDraft: () => ({ draft: draftState.draft, update, flush, loading: false }),
}));
vi.mock("../../services/useSaveCampaignAsDraft", () => ({
  useSaveCampaignAsDraft: () => ({ saveAsDraft: vi.fn(), saving: false }),
}));
vi.mock("../../GlobalComponents/PageLoading", () => ({ default: () => null }));
vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));
vi.mock("../LandingPageCatalogue/CanvasPageThumbnail", () => ({ default: () => null }));

// The shared canvas (tested on its own): like it, it reports its laid-out
// copy of HTML handed in from outside once, then the author's edits.
const laidOut = { current: false };
const LAID_OUT = (html) => `<div class="vshield-page">${html}</div>`;
vi.mock("../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor", () => ({
  default: function MockCanvas(props) {
    editorProps.current = props;
    const { value, onChange } = props;
    useEffect(() => {
      if (!/vshield-page/.test(value)) {
        onChange(LAID_OUT(value));
        laidOut.current = true;
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);
    return <textarea aria-label="Landing Page Canvas" value={value} onChange={(e) => onChange(e.target.value)} />;
  },
}));

// V3 catalogue rows: no HTML (decision D1), a preview picture instead.
const PAGES = [
  { LandingPageID: "LP-001", LandingPageName: "Caught", previewImageUrl: "https://s3.example/lp-001.jpg" },
  { LandingPageID: "LP-002", LandingPageName: "Oops" },
];
const FULL = {
  "LP-001": { LandingPageID: "LP-001", LandingPageName: "Caught", LandingPageContent: "<p>Caught</p>", version: 2 },
  "LP-002": { LandingPageID: "LP-002", LandingPageName: "Oops", LandingPageContent: "<p>Oops</p>", version: 1 },
};
const BASE = { campaignId: "CMP-1", scenarioId: "start-fresh", isStartFresh: true };

const pressNext = () => fireEvent.click(screen.getByRole("button", { name: /next/i }));
const canvas = () => screen.findByLabelText("Landing Page Canvas");
// The step takes the first thing the canvas reports for a page handed in from
// outside as the canvas's own layout of it, not as an edit. So an edit made
// before that report would be swallowed (and the test would see no update): wait
// until the canvas has reported its layout.
const laidOutCanvas = async () => {
  const el = await canvas();
  await waitFor(() => expect(laidOut.current).toBe(true));
  return el;
};

describe("Start New Campaign: Landing Page, on the V3 API", () => {
  beforeAll(() => vi.stubEnv("VITE_CONTENT_MODEL", "v3"));
  afterAll(() => vi.unstubAllEnvs());

  beforeEach(() => {
    vi.clearAllMocks();
    laidOut.current = false;
    draftState.draft = { ...BASE };
    locationState.current = null;
    landingApi.list.mockResolvedValue(PAGES);
    landingApi.get.mockImplementation((id) => Promise.resolve(FULL[id]));
  });

  test("the page the step opens on is read in full, and the campaign keeps its HTML", async () => {
    render(<LandingPageDetails />);
    await waitFor(() => expect(editorProps.current?.value || "").toContain("Caught"));
    expect(landingApi.get).toHaveBeenCalledWith("LP-001");
    await laidOutCanvas();
    pressNext();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/start-campaign/training", expect.anything()));
    // the campaign's own copy, which the tracking page serves (it can't find a V3 page by ID)
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ landingPageId: "LP-001", landingPageContent: expect.stringContaining("Caught") })
    );
  });

  test("a page picked from the catalogue is read in full before it is attached", async () => {
    render(<LandingPageDetails />);
    await canvas();
    fireEvent.click(screen.getByTitle("Choose from Existing Landing Page Catalogue"));
    const pickerCards = await screen.findAllByRole("button", { name: /select/i });
    fireEvent.click(pickerCards[1]);
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({ landingPageId: "LP-002", landingPageContent: expect.stringContaining("Oops") })
      )
    );
    expect(landingApi.get).toHaveBeenCalledWith("LP-002");
  });

  test("the picker shows each page's preview picture, never an empty frame", async () => {
    render(<LandingPageDetails />);
    await canvas();
    fireEvent.click(screen.getByTitle("Choose from Existing Landing Page Catalogue"));
    await screen.findAllByRole("button", { name: /select/i });
    const pictures = [...document.querySelectorAll('img[src="https://s3.example/lp-001.jpg"]')];
    expect(pictures.length).toBeGreaterThan(0);
    // LP-002 has no picture yet (a copied page): read and drawn as today
    await waitFor(() =>
      expect([...document.querySelectorAll("iframe")].some((f) => (f.getAttribute("srcdoc") || "").includes("Oops"))).toBe(true)
    );
  });

  test("a page that can't be read stops the step: no campaign without its page", async () => {
    landingApi.get.mockRejectedValue(new Error("offline"));
    render(<LandingPageDetails />);
    expect(await screen.findByText(/Could not open LP-001/)).toBeInTheDocument();
    await canvas();
    pressNext();
    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalledWith("/start-campaign/training", expect.anything());
  });
});
