import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import ReviewAndPublishCampaign from "./ReviewAndPublishCampaign";

const { draftState } = vi.hoisted(() => ({ draftState: { draft: null } }));

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false, user: {} }),
}));
vi.mock("../../services/api", () => ({
  api: {
    campaigns: { submit: vi.fn() },
    userLists: { list: () => Promise.resolve([]) },
    landingPages: { list: () => Promise.resolve([]) },
  },
}));
vi.mock("../../services/trainingCatalog", () => ({
  useTrainingCatalog: () => ({
    paths: [],
    videos: [],
    quizzes: [],
    certificates: [],
  }),
}));
vi.mock("../../services/useGamificationRules", () => ({
  useGamificationRules: () => ({
    rows: [],
    points: {},
    loading: false,
    error: null,
  }),
}));
vi.mock("../../services/useCampaignDraft", () => ({
  useCampaignDraft: () => ({
    draft: draftState.draft,
    flush: vi.fn(),
    campaignId: "CMP-1",
    loading: false,
  }),
  clearActiveCampaign: vi.fn(),
}));
vi.mock("../../services/useSaveCampaignAsDraft", () => ({
  useSaveCampaignAsDraft: () => ({ saveAsDraft: vi.fn(), saving: false }),
}));
vi.mock("../../GlobalComponents/PageLoading", () => ({ default: () => null }));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));
// The shared mail client preview (tested with the editor): what it is given.
vi.mock(
  "../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal",
  () => ({
    default: ({ html, senderName, senderEmail, subject, onClose }) => (
      <div role="dialog" aria-label="Mail client preview">
        <span>{`${senderName} <${senderEmail}>: ${subject}`}</span>
        <span data-testid="preview-html">{html}</span>
        <button type="button" onClick={onClose}>
          Close preview
        </button>
      </div>
    ),
  }),
);

vi.mock("../GamificationEngine/GamificationPointsPopup", () => ({
  default: ({ campaignId, onClose }) => (
    <div role="dialog" aria-label="Gamification points">
      <span>{`Points for ${campaignId}`}</span>
      <button type="button" onClick={onClose}>
        Done
      </button>
    </div>
  ),
}));

const BASE = {
  campaignId: "CMP-1",
  status: "DRAFT",
  scenarioId: "SCN-X",
  campaignName: "Password expiry",
  senderEmailId: "it@x.example",
  senderName: "IT Service Desk",
  emailSubject: "Your password expires today",
  emailBody: '<p>Hello</p><a href="{{phishLink}}">Keep it</a>',
  browserPageHtml: "",
};

describe("Start New Campaign: Review & Publish points", () => {
  test("Edit points opens the Gamification Engine screen for this campaign as a pop-up", () => {
    // signed in with no email: the actor is the "wizard-user" stand-in, the campaign's creator here
    draftState.draft = {
      ...BASE,
      createdBy: "wizard-user",
      pointsRules: { Clicked: -10 },
      pointsVersion: 2,
    };
    render(<ReviewAndPublishCampaign />);
    expect(screen.getByText("Clicked: -10")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit points" }));
    expect(
      screen.getByRole("dialog", { name: "Gamification points" }),
    ).toHaveTextContent("Points for CMP-1");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(
      screen.queryByRole("dialog", { name: "Gamification points" }),
    ).not.toBeInTheDocument();
  });
});

describe("Start New Campaign: Review & Publish previews", () => {
  beforeEach(() => {
    draftState.draft = { ...BASE };
  });

  test("Email Body opens the Outlook-style mail client preview with the campaign's email", () => {
    render(<ReviewAndPublishCampaign />);
    expect(
      screen.queryByRole("dialog", { name: "Mail client preview" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Click to view rendered email payload"));
    const preview = screen.getByRole("dialog", { name: "Mail client preview" });
    expect(preview).toHaveTextContent(
      "IT Service Desk <it@x.example>: Your password expires today",
    );
    expect(screen.getByTestId("preview-html")).toHaveTextContent(
      '<a href="{{phishLink}}">Keep it</a>',
    );
    fireEvent.click(screen.getByText("Close preview"));
    expect(
      screen.queryByRole("dialog", { name: "Mail client preview" }),
    ).not.toBeInTheDocument();
  });

  test("a campaign without a browser page shows no Browser Page", () => {
    render(<ReviewAndPublishCampaign />);
    expect(
      screen.queryByTitle("Click to view the browser page"),
    ).not.toBeInTheDocument();
  });

  test("a campaign with a browser page shows it full screen, as the employee's browser does", () => {
    draftState.draft = {
      ...BASE,
      browserPageHtml: "<p>Sign in to continue</p>",
    };
    render(<ReviewAndPublishCampaign />);
    fireEvent.click(screen.getByTitle("Click to view the browser page"));
    const preview = screen.getByRole("dialog", {
      name: "Browser page preview",
    });
    expect(preview).toHaveClass("fixed", "inset-0");
    const frame = screen.getByTitle("Browser page preview");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("Sign in to continue");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Browser page preview" }),
    ).not.toBeInTheDocument();
  });

  it("renders the full-screen landing page preview in a sandboxed iframe", async () => {
    render(<ReviewAndPublishCampaign />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /full screen view/i,
      }),
    );

    const iframe = screen.getByTitle("Full Screen Live Landing Page");

    expect(iframe).toBeInTheDocument();

    expect(iframe).toHaveAttribute("sandbox", "");
  });
});
