import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Scenarios from "./Scenarios";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  list: vi.fn(),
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

const newer = {
  scenarioId: "SC-002",
  scenarioName: "Parcel Delivery",
  campaignType: "Phishing",
  difficulty: "High",
  CreatedOn: "09 Dec 2026",
};

describe("Scenarios", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.list.mockResolvedValue([scenario]);
    mocks.locationState = null;
    mocks.drafts = [];
  });

  // Two drafts, made a day apart (their ids carry when they were made); the
  // older one was saved last.
  const draft = (id, made, name, savedAt) => ({
    id: `SD-${Date.UTC(2026, 11, made).toString(36)}abcd01`,
    summary: {
      scenarioId: id,
      name,
      description: "",
      savedAt,
      step: 1,
      stepCount: 4,
      stepName: "Template Details",
    },
  });

  it("labels a published card For all and an unpublished one Only for you, instead of Created on", async () => {
    mocks.list.mockResolvedValue([scenario, { ...newer, createdBy: "user1" }]);
    render(<Scenarios />);
    await screen.findByText("Fake Invoice");

    expect(screen.getByText("For all")).toBeInTheDocument();
    expect(screen.getByText("Only for you")).toHaveAttribute(
      "title",
      "Can be made available for all after Publishing",
    );
    expect(screen.queryByText(/Created on/)).not.toBeInTheDocument();
  });

  it("gives Drafts the search and creation-date sort, the scenario card size and the draft art, but no Filters", async () => {
    mocks.locationState = { view: "drafts" };
    mocks.drafts = [
      draft("SC-101", 1, "Older draft", "2026-12-09T10:00:00Z"),
      draft("SC-102", 2, "Newer draft", "2026-12-03T10:00:00Z"),
    ];
    render(<Scenarios />);

    const titles = () => screen.getAllByRole("listitem").map((n) => n.textContent);
    await waitFor(() => expect(titles()).toEqual(["Newer draft", "Older draft"]));
    expect(screen.queryByRole("button", { name: /Filters/ })).not.toBeInTheDocument();
    expect(screen.getByRole("list").dataset.minCardWidth).toBe("240");
    for (const item of screen.getAllByRole("listitem")) {
      expect(item.dataset.image).toMatch(/EmailBodyDraftImage/);
    }

    fireEvent.click(screen.getByRole("button", { name: /Sort By Creation Date/ }));
    expect(titles()).toEqual(["Older draft", "Newer draft"]);

    fireEvent.change(screen.getByPlaceholderText("Type a scenario ID"), {
      target: { value: "sc-102" },
    });
    expect(titles()).toEqual(["Newer draft"]);
  });

  it("renders scenario", async () => {
    render(<Scenarios />);

    expect(await screen.findByText("Fake Invoice")).toBeInTheDocument();
  });

  it("searches scenarios", async () => {
    render(<Scenarios />);

    await screen.findByText("Fake Invoice");

    fireEvent.change(screen.getByPlaceholderText("Type a scenario ID"), {
      target: { value: "xyz" },
    });

    expect(screen.getByText("No scenarios found.")).toBeInTheDocument();
  });

  it("searches by ID by default and by title when chosen", async () => {
    mocks.list.mockResolvedValue([scenario, newer]);
    render(<Scenarios />);
    await screen.findByText("Fake Invoice");

    fireEvent.change(screen.getByPlaceholderText("Type a scenario ID"), {
      target: { value: "parcel" },
    });
    expect(screen.getByText("No scenarios found.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Search by: Search by ID/ }));
    fireEvent.click(screen.getByRole("button", { name: "Search by Title" }));
    expect(screen.getByText("Parcel Delivery")).toBeInTheDocument();
    expect(screen.queryByText("Fake Invoice")).not.toBeInTheDocument();
  });

  it("sorts newest first and flips on Sort", async () => {
    mocks.list.mockResolvedValue([scenario, newer]);
    render(<Scenarios />);
    await screen.findByText("Fake Invoice");

    const order = () =>
      screen.getAllByText(/Fake Invoice|Parcel Delivery/).map((n) => n.textContent);
    expect(order()).toEqual(["Parcel Delivery", "Fake Invoice"]);

    fireEvent.click(screen.getByRole("button", { name: /Sort By Creation Date/ }));
    expect(order()).toEqual(["Fake Invoice", "Parcel Delivery"]);
  });

  it("filters by difficulty from the floating Filters panel", async () => {
    mocks.list.mockResolvedValue([scenario, newer]);
    render(<Scenarios />);
    await screen.findByText("Fake Invoice");

    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    fireEvent.click(screen.getByRole("button", { name: /Difficulty/ }));
    fireEvent.click(screen.getByLabelText("High"));

    expect(screen.getByText("Parcel Delivery")).toBeInTheDocument();
    expect(screen.queryByText("Fake Invoice")).not.toBeInTheDocument();
  });

  it("keeps only the viewer's unpublished scenarios when both checkboxes are ticked", async () => {
    mocks.list.mockResolvedValue([scenario, { ...newer, createdBy: "user1" }]);
    render(<Scenarios />);
    await screen.findByText("Fake Invoice");

    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    fireEvent.click(screen.getByLabelText("Created by Me"));
    expect(screen.queryByText("Fake Invoice")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Not Published Yet"));
    expect(screen.getByText("Parcel Delivery")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByText("Fake Invoice")).toBeInTheDocument();
  });

  it("opens one filter section at a time", async () => {
    render(<Scenarios />);
    await screen.findByText("Fake Invoice");

    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    const section = (name) => screen.getByRole("button", { name: new RegExp(name) });
    expect(section("Campaign Type")).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(section("Motivator"));
    expect(section("Motivator")).toHaveAttribute("aria-expanded", "true");
    expect(section("Campaign Type")).toHaveAttribute("aria-expanded", "false");
  });
});
