import { useEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LandingPageDetails from "./LandingPageDetails";

const {
  navigate,
  update,
  flush,
  draftState,
  editorProps,
  locationState,
  landingApi,
  currentActorMock,
} = vi.hoisted(() => ({
  navigate: vi.fn(),
  update: vi.fn(),
  flush: vi.fn(() => Promise.resolve()),

  draftState: { draft: null },
  editorProps: { current: null },
  locationState: { current: null },

  landingApi: {
    list: vi.fn(),
    update: vi.fn(),
  },

  currentActorMock: vi.fn(),
}));

vi.mock("../../services/identity", () => ({
  currentActor: currentActorMock,
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useLocation: () => ({
    pathname: "/start-campaign/landing-page",
    state: locationState.current,
  }),
}));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));
vi.mock("../../services/api", () => ({ api: { landingPages: landingApi } }));
vi.mock("../../services/useCampaignDraft", () => ({
  useCampaignDraft: () => ({
    draft: draftState.draft,
    update,
    flush,
    loading: false,
  }),
}));
vi.mock("../../services/useSaveCampaignAsDraft", () => ({
  useSaveCampaignAsDraft: () => ({ saveAsDraft: vi.fn(), saving: false }),
}));
vi.mock("../../GlobalComponents/PageLoading", () => ({ default: () => null }));
vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));
vi.mock("../LandingPageCatalogue/CanvasPageThumbnail", () => ({
  default: () => null,
}));

// The shared canvas (tested on its own): like it, it reports its laid-out
// copy of HTML handed in from outside once, then the author's edits.
const laidOut = { current: false };
const LAID_OUT = (html) => `<div class="vshield-page">${html}</div>`;
vi.mock(
  "../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor",
  () => ({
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
      return (
        <textarea
          aria-label="Landing Page Canvas"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    },
  }),
);

const PAGES = [
  {
    LandingPageID: "LP-001",
    LandingPageName: "Caught",
    LandingPageContent: "<p>Caught</p>",
  },
  {
    LandingPageID: "LP-002",
    LandingPageName: "Oops",
    LandingPageContent: "<p>Oops</p>",
  },
];
const BASE = {
  campaignId: "CMP-1",
  scenarioId: "start-fresh",
  isStartFresh: true,
};

const pressNext = () =>
  fireEvent.click(screen.getByRole("button", { name: /next/i }));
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

describe("Start New Campaign: Landing Page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    laidOut.current = false;
    draftState.draft = { ...BASE };
    locationState.current = null;
    landingApi.list.mockResolvedValue(PAGES);
    landingApi.update.mockImplementation((id, patch) =>
      Promise.resolve({ LandingPageID: id, ...patch }),
    );
    currentActorMock.mockReturnValue("test@example.com");
  });

  test("the canvas is the Landing Page Catalogue's editor, filling the step", async () => {
    render(<LandingPageDetails />);
    await canvas();
    expect(editorProps.current.mode).toBe("landing");
    expect(editorProps.current.fillHeight).toBe(true);
    expect(editorProps.current.value).toContain("Caught");
    expect(screen.getByText("LP-001")).toBeInTheDocument();
  });

  test("the header says edits here update the stored landing page", async () => {
    render(<LandingPageDetails />);
    await canvas();
    expect(screen.getByRole("note")).toHaveTextContent(
      /update the saved landing page LP-001 in the catalogue/,
    );
  });

  test("a page restored from the draft opens as the draft has it", async () => {
    draftState.draft = {
      ...BASE,
      landingPageId: "LP-002",
      landingPageContent: "<p>Mine</p>",
    };
    render(<LandingPageDetails />);
    expect((await canvas()).value).toContain("Mine");
  });

  test("an untouched page goes on without changing the stored page", async () => {
    render(<LandingPageDetails />);
    await canvas();
    pressNext();
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        "/start-campaign/training",
        expect.anything(),
      ),
    );
    expect(landingApi.update).not.toHaveBeenCalled();
  });

  test("an edited page stays with the campaign: the catalogue page is never changed", async () => {
    render(<LandingPageDetails />);
    fireEvent.change(await laidOutCanvas(), {
      target: { value: '<div class="vshield-page"><p>Edited</p></div>' },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ landingPageEdited: true }),
    );
    pressNext();
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        "/start-campaign/training",
        expect.anything(),
      ),
    );
    expect(landingApi.update).not.toHaveBeenCalled();
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        landingPageId: "LP-001",
        landingPageContent: expect.stringContaining("Edited"),
      }),
    );
  });

  test("edits kept on the draft from an earlier visit go on with the campaign, not the catalogue", async () => {
    draftState.draft = {
      ...BASE,
      landingPageId: "LP-002",
      landingPageContent: "<p>Mine</p>",
      landingPageEdited: true,
    };
    render(<LandingPageDetails />);
    await canvas();
    pressNext();
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        "/start-campaign/training",
        expect.anything(),
      ),
    );
    expect(landingApi.update).not.toHaveBeenCalled();
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        landingPageContent: expect.stringContaining("Mine"),
      }),
    );
  });

 test("the picker lists what this person may pick", async () => {
  currentActorMock.mockReturnValue("alice@example.test");
  render(<LandingPageDetails />);
  await canvas();
  await waitFor(() => {
    expect(landingApi.list).toHaveBeenCalledWith(
      "alice@example.test"
    );
  });
});

  test("Create New One opens the catalogue designer, which returns here", async () => {
    render(<LandingPageDetails />);
    await canvas();
    fireEvent.click(
      screen.getByTitle("Design a Fresh Landing Page in Catalogue"),
    );
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith("/landing-page-catalogue", {
        state: expect.objectContaining({
          createNew: true,
          returnTo: "/start-campaign/landing-page",
          returnState: { fromWizard: true },
        }),
      }),
    );
  });

  test("a page just created in the catalogue arrives attached", async () => {
    locationState.current = {
      fromWizard: true,
      createdLandingPage: {
        LandingPageID: "LP-003",
        LandingPageName: "Fresh",
        LandingPageContent: "<p>Fresh</p>",
      },
    };
    render(<LandingPageDetails />);
    await waitFor(() => expect(screen.getByText("LP-003")).toBeInTheDocument());
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        landingPageId: "LP-003",
        landingPageEdited: false,
      }),
    );
    expect(navigate).toHaveBeenCalledWith("/start-campaign/landing-page", {
      replace: true,
      state: { fromWizard: true },
    });
  });
});
