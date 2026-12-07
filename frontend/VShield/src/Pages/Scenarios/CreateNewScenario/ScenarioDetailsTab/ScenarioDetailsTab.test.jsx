import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ScenarioDetailsTab from "./ScenarioDetailsTab";

const mocks = vi.hoisted(() => ({
  scenarioList: vi.fn(),
  draftList: vi.fn(),
  currentActor: vi.fn(),
}));

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: false,
  }),
}));

vi.mock("../../../../services/api", () => ({
  api: {
    scenarios: {
      list: mocks.scenarioList,
    },
  },
}));

vi.mock("../../../../services/identity", () => ({
  currentActor: mocks.currentActor,
}));

vi.mock("../../../../services/scenarioDraftSync", () => ({
  readScenarioDraftItems: mocks.draftList,
}));

vi.mock("../../../../services/campaignTypes", () => ({
  typeOptions: (current) => {
    const values = [
      { value: "Phishing", label: "Phishing" },
      { value: "Smishing", label: "Smishing" },
    ];

    if (current && !values.some((item) => item.value === current)) {
      return [
        ...values,
        {
          value: current,
          label: current,
        },
      ];
    }

    return values;
  },
}));

vi.mock("../../../../services/scenarioOptions", () => ({
  MOTIVATORS: [
    { value: "Urgency", label: "Urgency" },
    { value: "Fear", label: "Fear" },
  ],

  TARGET_AUDIENCES: [
    { value: "Employees", label: "Employees" },
    { value: "Finance", label: "Finance" },
  ],

  optionsWith: (options, current) => {
    const list = [...options];

    if (current && !list.some((item) => item.value === current)) {
      list.push({
        value: current,
        label: current,
      });
    }

    return list;
  },
}));

// We mock DropdownSelect because its own behavior should be tested
// in DropdownSelect.test.jsx. Here we only need to verify that
// ScenarioDetailsTab sends/receives values correctly.
vi.mock("../../../../GlobalComponents/DropdownSelect", () => ({
  default: ({ value, onChange, options = [], ariaLabel }) => (
    <select aria-label={ariaLabel} value={value} onChange={onChange}>
      <option value="">Select</option>

      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const createFormData = (overrides = {}) => ({
  scenarioId: "",
  scenarioName: "",
  type: "",
  targetAudience: "",
  motivator: "",
  difficulty: "",
  description: "",
  ...overrides,
});

// ============================================================
// WRAPPER
// ============================================================

const setup = ({ initialData = createFormData(), idLockedHint = "" } = {}) => {
  const setErrorMsg = vi.fn();

  function Wrapper() {
    const [formData, setFormData] = React.useState(initialData);

    return (
      <>
        <ScenarioDetailsTab
          formData={formData}
          setFormData={setFormData}
          setErrorMsg={setErrorMsg}
          idLockedHint={idLockedHint}
        />

        {/* Only for observing the component state in tests */}
        <div data-testid="form-state">{JSON.stringify(formData)}</div>
      </>
    );
  }

  render(<Wrapper />);

  return { setErrorMsg };
};

// Because FormInput does not currently associate its <label>
// with its <input>, this helper finds an input using the visible
// label and its surrounding container.
const getInputByLabelText = (label) => {
  const labelElement = screen.getByText(new RegExp(`^${label}`, "i"));

  const container = labelElement.parentElement;

  return container.querySelector("input");
};

// Same reason for FormTextarea.
const getTextareaByLabelText = (label) => {
  const labelElement = screen.getByText(new RegExp(`^${label}`, "i"));

  return labelElement.parentElement.querySelector("textarea");
};

// ============================================================
// TESTS
// ============================================================

describe("ScenarioDetailsTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.currentActor.mockReturnValue({
      id: "user-1",
      email: "kartik@test.com",
    });

    mocks.scenarioList.mockResolvedValue([
      {
        scenarioId: "SC-001",
      },
      {
        scenarioId: "SC-002",
      },
    ]);

    mocks.draftList.mockResolvedValue([]);
  });

  // ----------------------------------------------------------
  // Basic rendering
  // ----------------------------------------------------------

  it("renders all scenario detail fields", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    expect(
      screen.getByRole("heading", {
        name: /scenario\s*details/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/^Scenario ID/i)).toBeInTheDocument();

    expect(screen.getByText(/^Scenario Name/i)).toBeInTheDocument();

    expect(
      screen.getByRole("combobox", {
        name: "Type",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("combobox", {
        name: "Target Audience",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("combobox", {
        name: "Motivator",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("combobox", {
        name: "Difficulty",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/^Description/i)).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Scenario ID
  // ----------------------------------------------------------

  it("automatically generates the next scenario ID", async () => {
    setup();

    await waitFor(() => {
      expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-003");
    });

    expect(mocks.scenarioList).toHaveBeenCalled();

    expect(mocks.draftList).toHaveBeenCalled();
  });

  it("includes scenario draft IDs when generating the next ID", async () => {
    mocks.scenarioList.mockResolvedValue([
      { scenarioId: "SC-001" },
      { scenarioId: "SC-002" },
    ]);

    mocks.draftList.mockResolvedValue([
      {
        summary: {
          scenarioId: "SC-010",
        },
      },
    ]);

    setup();

    await waitFor(() => {
      expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-011");
    });
  });

  it("starts with SC-001 when no existing scenario IDs exist", async () => {
    mocks.scenarioList.mockResolvedValue([]);
    mocks.draftList.mockResolvedValue([]);

    setup();

    await waitFor(() => {
      expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-001");
    });
  });

  it("ignores IDs that do not match SC-number format", async () => {
    mocks.scenarioList.mockResolvedValue([
      { scenarioId: "ABC-999" },
      { scenarioId: "SC-005" },
      { scenarioId: "TEST" },
    ]);

    mocks.draftList.mockResolvedValue([]);

    setup();

    await waitFor(() => {
      expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-006");
    });
  });

  it("does not replace an existing scenario ID", async () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-100",
      }),
    });

    await waitFor(() => {
      expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-100");
    });

    expect(mocks.scenarioList).not.toHaveBeenCalled();
  });

  it("does not generate an ID when editing with idLockedHint", async () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-050",
      }),

      idLockedHint: "Scenario ID cannot be changed while editing.",
    });

    expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-050");

    await waitFor(() => {
      expect(mocks.scenarioList).not.toHaveBeenCalled();
    });
  });

  it("keeps Scenario ID disabled", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-010",
      }),
    });

    expect(getInputByLabelText("Scenario ID")).toBeDisabled();
  });

  // ----------------------------------------------------------
  // Scenario Name
  // ----------------------------------------------------------

  it("updates scenario name", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    const input = getInputByLabelText("Scenario Name");

    fireEvent.change(input, {
      target: {
        value: "Credential Phishing",
      },
    });

    expect(input).toHaveValue("Credential Phishing");
  });

  it("clears validation error when scenario name changes", () => {
    const { setErrorMsg } = setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    fireEvent.change(getInputByLabelText("Scenario Name"), {
      target: {
        value: "New Scenario",
      },
    });

    expect(setErrorMsg).toHaveBeenCalledWith("");
  });

  // ----------------------------------------------------------
  // Type
  // ----------------------------------------------------------

  it("updates scenario type", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    const select = screen.getByRole("combobox", {
      name: "Type",
    });

    fireEvent.change(select, {
      target: {
        value: "Phishing",
      },
    });

    expect(select).toHaveValue("Phishing");
  });

  // ----------------------------------------------------------
  // Target Audience
  // ----------------------------------------------------------

  it("updates predefined target audience", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    const select = screen.getByRole("combobox", {
      name: "Target Audience",
    });

    fireEvent.change(select, {
      target: {
        value: "Employees",
      },
    });

    expect(select).toHaveValue("Employees");
  });

  it("switches target audience to custom input", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
        targetAudience: "Employees",
      }),
    });

    fireEvent.click(screen.getByTitle("Add custom target audience"));

    expect(
      screen.queryByRole("combobox", {
        name: "Target Audience",
      }),
    ).not.toBeInTheDocument();

    expect(getInputByLabelText("Target Audience")).toBeInTheDocument();

    // Switching mode clears old value.
    expect(getInputByLabelText("Target Audience")).toHaveValue("");
  });

  it("updates custom target audience", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    fireEvent.click(screen.getByTitle("Add custom target audience"));

    const input = getInputByLabelText("Target Audience");

    fireEvent.change(input, {
      target: {
        value: "Finance Managers",
      },
    });

    expect(input).toHaveValue("Finance Managers");
  });

  it("switches custom target audience back to predefined values", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    fireEvent.click(screen.getByTitle("Add custom target audience"));

    fireEvent.change(getInputByLabelText("Target Audience"), {
      target: {
        value: "Finance Managers",
      },
    });

    fireEvent.click(screen.getByTitle("Use predefined target audience"));

    expect(
      screen.getByRole("combobox", {
        name: "Target Audience",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("combobox", {
        name: "Target Audience",
      }),
    ).toHaveValue("");
  });

  // ----------------------------------------------------------
  // Motivator
  // ----------------------------------------------------------

  it("updates predefined motivator", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    const select = screen.getByRole("combobox", {
      name: "Motivator",
    });

    fireEvent.change(select, {
      target: {
        value: "Urgency",
      },
    });

    expect(select).toHaveValue("Urgency");
  });

  it("switches motivator to custom input", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
        motivator: "Urgency",
      }),
    });

    fireEvent.click(screen.getByTitle("Add custom motivator"));

    expect(
      screen.queryByRole("combobox", {
        name: "Motivator",
      }),
    ).not.toBeInTheDocument();

    expect(getInputByLabelText("Motivator")).toHaveValue("");
  });

  it("updates custom motivator", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    fireEvent.click(screen.getByTitle("Add custom motivator"));

    const input = getInputByLabelText("Motivator");

    fireEvent.change(input, {
      target: {
        value: "Reward",
      },
    });

    expect(input).toHaveValue("Reward");
  });

  it("switches custom motivator back to predefined values", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    fireEvent.click(screen.getByTitle("Add custom motivator"));

    fireEvent.change(getInputByLabelText("Motivator"), {
      target: {
        value: "Reward",
      },
    });

    fireEvent.click(screen.getByTitle("Use predefined motivator"));

    expect(
      screen.getByRole("combobox", {
        name: "Motivator",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("combobox", {
        name: "Motivator",
      }),
    ).toHaveValue("");
  });

  // ----------------------------------------------------------
  // Difficulty
  // ----------------------------------------------------------

  it("updates difficulty", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    const select = screen.getByRole("combobox", {
      name: "Difficulty",
    });

    fireEvent.change(select, {
      target: {
        value: "high",
      },
    });

    expect(select).toHaveValue("high");
  });

  // ----------------------------------------------------------
  // Description
  // ----------------------------------------------------------

  it("updates description", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-001",
      }),
    });

    const textarea = getTextareaByLabelText("Description");

    fireEvent.change(textarea, {
      target: {
        value: "Scenario used to test credential phishing.",
      },
    });

    expect(textarea).toHaveValue("Scenario used to test credential phishing.");
  });

  // ----------------------------------------------------------
  // Existing saved values
  // ----------------------------------------------------------

  it("renders existing form values", () => {
    setup({
      initialData: createFormData({
        scenarioId: "SC-050",
        scenarioName: "Existing Scenario",
        type: "Phishing",
        targetAudience: "Employees",
        motivator: "Urgency",
        difficulty: "medium",
        description: "Existing description",
      }),
    });

    expect(getInputByLabelText("Scenario ID")).toHaveValue("SC-050");

    expect(getInputByLabelText("Scenario Name")).toHaveValue(
      "Existing Scenario",
    );

    expect(
      screen.getByRole("combobox", {
        name: "Type",
      }),
    ).toHaveValue("Phishing");

    expect(
      screen.getByRole("combobox", {
        name: "Target Audience",
      }),
    ).toHaveValue("Employees");

    expect(
      screen.getByRole("combobox", {
        name: "Motivator",
      }),
    ).toHaveValue("Urgency");

    expect(
      screen.getByRole("combobox", {
        name: "Difficulty",
      }),
    ).toHaveValue("medium");

    expect(getTextareaByLabelText("Description")).toHaveValue(
      "Existing description",
    );
  });
});
