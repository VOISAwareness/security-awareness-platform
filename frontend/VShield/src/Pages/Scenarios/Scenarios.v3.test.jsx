import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Scenarios from "./Scenarios";
import { clonePayload } from "../../services/scenarioOwnership";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  locationState: null,
  drafts: [],
}));

vi.mock("react-router-dom", () => ({
  Link: ({ children }) => <>{children}</>,
  useNavigate: () => mocks.navigate,
  useLocation: () => ({
    pathname: "/scenarios",
    state: mocks.locationState,
  }),
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));

vi.mock("../../services/api", () => ({
  api: {
    scenarios: {
      list: mocks.list,
      get: mocks.get,
      remove: vi.fn(),
      publish: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock("../../services/identity", () => ({
  currentActor: () => ({ id: "user1" }),
}));

vi.mock("../../services/scenarioOwnership", () => ({
  DELETE_KINDS: {},
  PUBLISH_KINDS: { publish: { label: "Publish", hint: "", busy: "Publishing" } },
  clonePayload: vi.fn(),

  scenariosForViewer: (rows) => rows,

  // A row of user1's own is an unpublished draft; anything else a template.
  cardActions: (row) => ({
    canEdit: false,
    canClone: true,
    ...(row?.createdBy === "user1"
      ? { ownership: "mine", publishKind: "publish" }
      : { ownership: "template", publishKind: null }),
    badge: "Template",
    badgeHint: "",
    deleteKind: null,
  }),
}));

vi.mock("../../services/scenarioDraftSync", () => ({
  canSyncDrafts: () => false,
  scenarioDraftsUnavailable: () => true,
  keptScenarioDrafts: () => mocks.drafts,
  inProgressAmong: () => null,
  editedScenarioIds: () => new Set(),
  resolveInProgress: () => Promise.resolve(null),

  loadScenarioDraftsTab: () => ({
    listed: Promise.resolve({
      items: mocks.drafts,
      ok: true,
    }),
    sent: Promise.resolve({
      items: mocks.drafts,
      ok: true,
    }),
  }),

  deleteScenarioDraftEverywhere: vi.fn(),
  removeEditDraftsEverywhere: vi.fn(),
}));

vi.mock("../../services/resumePrompt", () => ({
  wasAsked: () => true,
  markAsked: vi.fn(),
  markDeferred: vi.fn(),
}));

vi.mock("../../services/scenarioDraftList", () => ({
  setActiveScenarioDraftId: vi.fn(),
}));

vi.mock("../../services/campaignTypes", () => ({
  TYPE_NAMES: ["Phishing"],
}));

vi.mock("../../services/scenarioOptions", () => ({
  MOTIVATORS: [],
  TARGET_AUDIENCES: [],
  namesOf: () => [],
}));

vi.mock("../../services/coverCatalogue", () => ({
  useCovers: vi.fn(),
  coverImageUrl: () => "",
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  default: () => null,
}));

vi.mock("../../GlobalComponents/DraftDialog", () => ({
  default: () => null,
}));

vi.mock("../../GlobalComponents/DraftCards", () => ({
  default: ({ items, minCardWidth }) => (
    <ul data-min-card-width={minCardWidth}>
      {items.map((d) => (
        <li key={d.id} data-image={d.image}>
          {d.title}
        </li>
      ))}
    </ul>
  ),
}));

vi.mock("../../GlobalComponents/PageLoading", () => ({
  default: () => null,
}));

vi.mock("../../GlobalComponents/ViewTabs", () => ({
  default: () => null,
}));

vi.mock("../../GlobalComponents/ScenarioCardBody", () => ({
  default: ({ name }) => <div>{name}</div>,
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("./scenarioDraftDefaults", () => ({
  SCENARIO_DRAFT_DEFAULTS: {},
}));

const scenario = {
  scenarioId: "SC-001",
  scenarioName: "Fake Invoice",
  description: "Invoice phishing test",
  campaignType: "Phishing",
  intensityColor: "red",
  CreatedOn: "2-Jan-26",
};

// On V3 a list row has no email (D1): the details and Clone read it in full.
describe("Scenarios on the V3 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VITE_CONTENT_MODEL", "v3");
    mocks.list.mockResolvedValue([scenario]);
    mocks.get.mockResolvedValue({ ...scenario, emailBody: "<p>full email</p>" });
    mocks.locationState = null;
    mocks.drafts = [];
  });
  afterEach(() => vi.unstubAllEnvs());

  it("opening a scenario's details reads it in full, and Clone copies the full scenario", async () => {
    render(<Scenarios />);
    fireEvent.click(await screen.findByText("Fake Invoice"));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("SC-001"));
    const clones = await screen.findAllByRole("button", { name: /clone/i });
    fireEvent.click(clones[clones.length - 1]); // the one in the details
    await waitFor(() =>
      expect(clonePayload).toHaveBeenCalledWith(
        expect.objectContaining({ scenarioId: "SC-001", emailBody: "<p>full email</p>" }),
        expect.anything(),
      ),
    );
  });
});
