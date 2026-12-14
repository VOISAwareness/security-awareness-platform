import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateNewScenario from "./CreateNewScenario";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  toEditFormData: vi.fn(() => ({})),
  get: vi.fn(),
}));

// Scenarios -> Edit hands the editor the list's row: on V3 it has no email.
const LIST_ROW = { scenarioId: "SC-001", scenarioName: "Invoice", ownership: "mine", createdBy: "alice@example.test", version: 3 };

vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => ({
    pathname: "/new-scenario/scenario-details",
    search: "?edit=SC-001",
    state: { row: LIST_ROW, from: "all" },
  }),
  useParams: () => ({ step: "scenario-details" }),
  useSearchParams: () => [new URLSearchParams("edit=SC-001"), vi.fn()],
}));

vi.mock("../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));

vi.mock("../../../services/identity", () => ({
  currentActor: () => ({ id: "user1" }),
}));

vi.mock("../../../services/trainingCatalog", () => ({
  useTrainingCatalog: () => ({ loading: false }),
  trainingSnapshot: () => ({
    paths: [],
    quizzes: [],
  }),
}));

vi.mock("../../../services/scenarioDraftList", () => ({
  scenarioEditorOpening: () => ({
    resume: null,
  }),
}));

vi.mock("../../../services/scenarioDraftSync", () => ({
  openingNeedsServer: () => false,
  loadScenarioEditorOpening: vi.fn(),
  readScenarioDraftItems: () => Promise.resolve([]),
}));

vi.mock("../../../services/useScenarioDraft", () => ({
  useScenarioDraft: () => ({
    offer: null,
    offerOnChange: false,
    draftId: "",
    canSave: false,
    conflictNotice: "",
    resume: vi.fn(),
    startNew: vi.fn(),
    notNow: vi.fn(),
    saveAndPark: vi.fn(),
    clear: vi.fn(),
    dismissConflictNotice: vi.fn(),
  }),
}));

vi.mock("../../../services/coverCatalogue", () => ({
  coverSnapshot: () => [],
  loadCovers: () => Promise.resolve([]),
}));

vi.mock("../../../services/scenarioDraft", () => ({
  formFingerprint: () => "test",
  fromDraft: () => null,
  reusableCoverKey: () => "",
  withUniqueCoverName: (file) => file,
}));

vi.mock("../../../services/scenarioOwnership", () => ({
  canOpenForEdit: () => true,
  conflictMessage: () => "",
  editContext: () => ({ mode: "update" }),
  existingVersionId: () => null,
  idLockHint: () => "",
  nextScenarioId: () => "SC-002",
  refreshEdit: () => null,
  refreshNotice: () => "",
  rowToEdit: () => null,
  savedAudience: () => "",
  toSavePayload: vi.fn(),
}));

vi.mock("../../../services/scenarioMapper", () => ({
  catalogueCoverName: () => "",
  landingPageChoice: () => ({
    kind: "catalogue",
    id: "",
  }),
  toEditFormData: mocks.toEditFormData,
  toStoredScenario: () => ({}),
}));

vi.mock("../../../services/simulationPages", () => ({
  simulationProblem: () => "",
}));

vi.mock("../../../services/api", () => ({
  api: {
    scenarios: {
      list: vi.fn(() => Promise.resolve([])),
      get: mocks.get,
      create: vi.fn(),
      update: vi.fn(),
      publish: vi.fn(),
      uploadCover: vi.fn(),
    },
    landingPages: {
      create: vi.fn(),
    },
  },
}));

vi.mock("./ScenarioConstants", () => ({
  SCENARIO_STEPS: [
    {
      id: 0,
      path: "scenario-details",
      titleLine1: "Scenario",
      titleLine2: "Details",
    },
    {
      id: 1,
      path: "email-details",
      titleLine1: "Email",
      titleLine2: "Details",
    },
    {
      id: 2,
      path: "attach-outcomes",
      titleLine1: "Attach",
      titleLine2: "Outcomes",
    },
    {
      id: 3,
      path: "review",
      titleLine1: "Review",
      titleLine2: "Save",
    },
  ],
}));

vi.mock("./ScenarioDetailsTab/ScenarioDetailsTab", () => ({
  default: ({ formData, setFormData }) => (
    <div>
      <span>Scenario Details Content</span>

      <button
        onClick={() =>
          setFormData({
            ...formData,
            scenarioName: "Test Scenario",
            scenarioId: "SC-001",
            description: "Test description",
            type: "Phishing",
            targetAudience: "Employees",
            motivator: "Urgency",
            difficulty: "Medium",
          })
        }
      >
        Fill Form
      </button>
    </div>
  ),
}));

vi.mock("./EmailDetailsTab/EmailDetailsTab", () => ({
  default: () => <div>Email Details Content</div>,
}));

vi.mock("./AttachOutcomesTab/AttachOutcomesTab", () => ({
  default: () => <div>Attach Outcomes Content</div>,
}));

vi.mock("./ReviewPublishTab/ReviewPublishDashboard", () => ({
  default: () => <div>Review Content</div>,
}));

vi.mock("../../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));

vi.mock("../../../GlobalComponents/DraftDialog", () => ({
  default: () => null,
}));

vi.mock("../../../GlobalComponents/SaveDraftButton", () => ({
  default: () => null,
}));

vi.mock("../../../GlobalComponents/PageLoading", () => ({
  default: () => null,
}));

vi.mock("../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../../shared/dateTime", () => ({
  formatDateTime: () => "",
}));

vi.mock("../scenarioDraftDefaults", () => ({
  DEFAULT_EMAIL_BODY: "Email",
  SCENARIO_DRAFT_DEFAULTS: {},
}));

describe("CreateNewScenario: editing a scenario", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.get.mockResolvedValue({ ...LIST_ROW, emailBody: "<p>full email</p>", browserPageHtml: "<b>page</b>" });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("on V3, opens the scenario read in full, never the list's row without its email", async () => {
    vi.stubEnv("VITE_CONTENT_MODEL", "v3");
    render(<CreateNewScenario />);
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("SC-001"));
    await waitFor(() =>
      expect(mocks.toEditFormData).toHaveBeenCalledWith(
        expect.objectContaining({ scenarioId: "SC-001", emailBody: "<p>full email</p>", browserPageHtml: "<b>page</b>" }),
        expect.anything(),
      ),
    );
    expect(mocks.toEditFormData).not.toHaveBeenCalledWith(
      expect.not.objectContaining({ emailBody: expect.anything() }),
      expect.anything(),
    );
  });

  it("on today's API, opens the list's row as it is (it has the email)", async () => {
    // explicit: .env now sets V3 for the sandbox app
    vi.stubEnv("VITE_CONTENT_MODEL", "");
    render(<CreateNewScenario />);
    await waitFor(() => expect(mocks.toEditFormData).toHaveBeenCalledWith(LIST_ROW, expect.anything()));
    expect(mocks.get).not.toHaveBeenCalled();
  });
});
