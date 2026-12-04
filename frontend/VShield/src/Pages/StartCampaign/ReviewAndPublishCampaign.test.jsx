import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import ReviewAndPublishCampaign from "./ReviewAndPublishCampaign";

const { draftState } = vi.hoisted(() => ({ draftState: { draft: null } }));

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: () => ({ isDark: false, user: {} }) }));
vi.mock("../../services/api", () => ({ api: { campaigns: { submit: vi.fn() }, userLists: { list: () => Promise.resolve([]) }, landingPages: { list: () => Promise.resolve([]) } } }));
vi.mock("../../services/trainingCatalog", () => ({
  useTrainingCatalog: () => ({ paths: [], videos: [], quizzes: [], certificates: [] }),
}));
vi.mock("../../services/useGamificationRules", () => ({ useGamificationRules: () => ({ rows: [], points: {}, loading: false, error: null }) }));
vi.mock("../../services/useCampaignDraft", () => ({
  useCampaignDraft: () => ({ draft: draftState.draft, flush: vi.fn(), campaignId: "CMP-1", loading: false }),
  clearActiveCampaign: vi.fn(),
}));
vi.mock("../../services/useSaveCampaignAsDraft", () => ({
  useSaveCampaignAsDraft: () => ({ saveAsDraft: vi.fn(), saving: false }),
}));
vi.mock("../../GlobalComponents/PageLoading", () => ({ default: () => null }));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));
// The shared mail client preview (tested with the editor): what it is given.
vi.mock("../Scenarios/CreateNewScenario/EmailDetailsTab/EmailPreviewModal", () => ({
  default: ({ html, senderName, senderEmail, subject, onClose }) => (
    <div role="dialog" aria-label="Mail client preview">
      <span>{`${senderName} <${senderEmail}>: ${subject}`}</span>
      <span data-testid="preview-html">{html}</span>
      <button type="button" onClick={onClose}>Close preview</button>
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

describe("Start New Campaign: Review & Publish previews", () => {
  beforeEach(() => {
    draftState.draft = { ...BASE };
  });

  test("Email Body opens the Outlook-style mail client preview with the campaign's email", () => {
    render(<ReviewAndPublishCampaign />);
    expect(screen.queryByRole("dialog", { name: "Mail client preview" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Click to view rendered email payload"));
    const preview = screen.getByRole("dialog", { name: "Mail client preview" });
    expect(preview).toHaveTextContent("IT Service Desk <it@x.example>: Your password expires today");
    expect(screen.getByTestId("preview-html")).toHaveTextContent('<a href="{{phishLink}}">Keep it</a>');
    fireEvent.click(screen.getByText("Close preview"));
    expect(screen.queryByRole("dialog", { name: "Mail client preview" })).not.toBeInTheDocument();
  });

  test("a campaign without a browser page shows no Browser Page", () => {
    render(<ReviewAndPublishCampaign />);
    expect(screen.queryByTitle("Click to view the browser page")).not.toBeInTheDocument();
  });

  test("a campaign with a browser page can show it", () => {
    draftState.draft = { ...BASE, browserPageHtml: "<p>Sign in to continue</p>" };
    render(<ReviewAndPublishCampaign />);
    fireEvent.click(screen.getByTitle("Click to view the browser page"));
    expect(screen.getByText("Page 2 · Browser page")).toBeInTheDocument();
    expect(screen.getByText("Sign in to continue")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Close browser page"));
    expect(screen.queryByText("Page 2 · Browser page")).not.toBeInTheDocument();
  });
});
