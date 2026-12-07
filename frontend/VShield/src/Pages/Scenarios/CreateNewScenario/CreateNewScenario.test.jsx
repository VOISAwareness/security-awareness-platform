import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CreateNewScenario from "./CreateNewScenario";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => ({
    pathname: "/new-scenario/scenario-details",
    search: "",
    state: null,
  }),
  useParams: () => ({ step: "scenario-details" }),
  useSearchParams: () => [new URLSearchParams()],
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
  toEditFormData: () => ({}),
  toStoredScenario: () => ({}),
}));

vi.mock("../../../services/simulationPages", () => ({
  simulationProblem: () => "",
}));

vi.mock("../../../services/api", () => ({
  api: {
    scenarios: {
      list: vi.fn(() => Promise.resolve([])),
      get: vi.fn(),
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

describe("CreateNewScenario", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders first step", () => {
    render(<CreateNewScenario />);

    expect(screen.getByText("Scenario Details Content")).toBeInTheDocument();
  });

  it("validates empty form", () => {
    render(<CreateNewScenario />);

    fireEvent.click(screen.getByRole("button", { name: "NEXT" }));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Please specify a Scenario Name",
    );
  });

  it("moves to email details", () => {
    render(<CreateNewScenario />);

    fireEvent.click(screen.getByRole("button", { name: "Fill Form" }));

    fireEvent.click(screen.getByRole("button", { name: "NEXT" }));

    expect(screen.getByText("Email Details Content")).toBeInTheDocument();
  });

  it("navigates back", () => {
    render(<CreateNewScenario />);

    fireEvent.click(screen.getByRole("button", { name: "BACK" }));

    expect(mocks.navigate).toHaveBeenCalledWith("/create-scenario", {
      state: {
        view: "all",
        fromEditor: true,
      },
    });
  });
});
