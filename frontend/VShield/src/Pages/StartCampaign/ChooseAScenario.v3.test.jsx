import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import ChooseAScenario from "./ChooseAScenario";

// Start New Campaign, step 1, on the V3 API: a scenario's email is copied into
// the campaign when it is picked, and V3 list rows carry no HTML (D1). So the
// scenario must be read in full first, or the campaign gets an empty email.

const { navigate, update, flush, startNew, scenariosApi } = vi.hoisted(() => ({
  navigate: vi.fn(),
  update: vi.fn(),
  flush: vi.fn(() => Promise.resolve()),
  startNew: vi.fn(() => Promise.resolve()),
  scenariosApi: { list: vi.fn(), get: vi.fn() },
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ pathname: "/start-campaign", state: { fromWizard: true } }),
}));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: () => ({ isDark: false }) }));
vi.mock("../../services/api", () => ({ api: { scenarios: scenariosApi } }));
vi.mock("../../services/useCampaignDraft", () => ({
  openCampaignDraft: vi.fn(),
  parkCampaignDraft: vi.fn(),
  useCampaignDraft: () => ({ draft: null, loading: false, error: null, update, flush, startNew, campaignId: "" }),
}));
vi.mock("../../services/useCampaigns", () => ({
  useCampaigns: () => ({ campaigns: [], loading: false, pendingAction: null, remove: vi.fn() }),
}));
vi.mock("../../services/identity", () => ({ currentActor: () => "alice@example.test" }));
vi.mock("../../services/coverCatalogue", () => ({ useCovers: () => [], coverImageUrl: () => "" }));
vi.mock("../../GlobalComponents/PageLoading", () => ({ default: () => null }));
vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));

const ROW = {
  scenarioId: "SC-00042", scenarioName: "Invoice overdue", description: "Pay now", campaignType: "Data Entry",
  difficulty: "Medium", ownership: "shared", isShared: true, createdBy: "bob@example.test",
  senderEmailId: "billing@example.test", emailSubject: "Invoice", landingPageId: "LP-00001", version: 2,
};
const FULL = { ...ROW, emailBody: "<p>Please pay the invoice</p>", browserPageHtml: "<b>Portal</b>" };

const useThis = async () => {
  const name = await screen.findByText("Invoice overdue");
  let card = name.parentElement;
  while (card && !within(card).queryByRole("button", { name: /use this/i })) card = card.parentElement;
  fireEvent.click(within(card).getByRole("button", { name: /use this/i }));
};

describe("Start New Campaign: choosing a scenario, on the V3 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_CONTENT_MODEL", "v3");
    scenariosApi.list.mockResolvedValue([ROW]);
    scenariosApi.get.mockResolvedValue(FULL);
  });
  afterEach(() => vi.unstubAllEnvs());

  test("the scenario is read in full, and its email goes into the campaign", async () => {
    render(<ChooseAScenario />);
    await useThis();
    await waitFor(() => expect(scenariosApi.get).toHaveBeenCalledWith("SC-00042"));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          scenarioId: "SC-00042",
          emailBody: "<p>Please pay the invoice</p>",
          browserPageHtml: "<b>Portal</b>",
          landingPageId: "LP-00001",
          wizardStep: 2,
        }),
      ),
    );
    expect(navigate).toHaveBeenCalledWith("/start-campaign/details", expect.anything());
  });

  test("a scenario that can't be read starts nothing: no campaign with an empty email", async () => {
    scenariosApi.get.mockRejectedValue(new Error("offline"));
    render(<ChooseAScenario />);
    await useThis();
    expect(await screen.findByText(/Could not open SC-00042/)).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalledWith("/start-campaign/details", expect.anything());
  });
});
