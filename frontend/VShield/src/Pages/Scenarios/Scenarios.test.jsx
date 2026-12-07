import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Scenarios from "./Scenarios";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  list: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  Link: ({ children }) => <>{children}</>,
  useNavigate: () => mocks.navigate,
  useLocation: () => ({
    pathname: "/scenarios",
    state: null,
  }),
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));

vi.mock("../../services/api", () => ({
  api: {
    scenarios: {
      list: mocks.list,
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
  PUBLISH_KINDS: {},
  clonePayload: vi.fn(),

  scenariosForViewer: (rows) => rows,

  cardActions: () => ({
    canEdit: false,
    canClone: true,
    ownership: "template",
    badge: "Template",
    badgeHint: "",
    deleteKind: null,
    publishKind: null,
  }),
}));

vi.mock("../../services/scenarioDraftSync", () => ({
  canSyncDrafts: () => false,
  scenarioDraftsUnavailable: () => true,
  keptScenarioDrafts: () => [],
  inProgressAmong: () => null,
  editedScenarioIds: () => new Set(),
  resolveInProgress: () => Promise.resolve(null),

  loadScenarioDraftsTab: () => ({
    listed: Promise.resolve({
      items: [],
      ok: true,
    }),
    sent: Promise.resolve({
      items: [],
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
  default: () => null,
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

describe("Scenarios", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue([scenario]);
  });

  it("renders scenario", async () => {
    render(<Scenarios />);

    expect(await screen.findByText("Fake Invoice")).toBeInTheDocument();
  });

  it("searches scenarios", async () => {
    render(<Scenarios />);

    await screen.findByText("Fake Invoice");

    fireEvent.change(screen.getByPlaceholderText("Type here"), {
      target: { value: "xyz" },
    });

    expect(screen.getByText("No scenarios found.")).toBeInTheDocument();
  });
});
