import {
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import TrainingPathLandingPage from "./TrainingPathLandingPage";

// ============================================================
// MOCK CHILD COMPONENTS
// ============================================================

vi.mock(
  "./TrainingPathAllGallery/TrainingPathAllGallery",
  () => ({
    AllTrainingPathGallery: ({
      paths,
      filteredPaths,
      isCourseTab,
      onCreateClick,
      onEdit,
    }) => (
      <div data-testid="training-gallery">
        <span data-testid="tab-type">
          {isCourseTab ? "Courses" : "Training Paths"}
        </span>

        <span data-testid="paths-count">
          {paths.length}
        </span>

        <span data-testid="filtered-count">
          {filteredPaths.length}
        </span>

        <button
          type="button"
          onClick={onCreateClick}
        >
          Create Training Path
        </button>

        <button
          type="button"
          onClick={() =>
            onEdit({
              TrainingPathID: "TP-001",
              isAlwaysAvailable: false,
            })
          }
        >
          Edit Training Path
        </button>
      </div>
    ),
  })
);

vi.mock(
  "./TrainingPathCreateNew/TrainingPathCreateNew",
  () => ({
    CreateNewTrainingPath: ({
      editingPath,
      defaultAlwaysAvailable,
      onSave,
      onDelete,
      onClose,
    }) => (
      <div data-testid="training-editor">
        <span data-testid="editing-path">
          {editingPath?.TrainingPathID || "New"}
        </span>

        <span data-testid="course-default">
          {String(defaultAlwaysAvailable)}
        </span>

        <button
          type="button"
          onClick={() =>
            onSave({
              TrainingPathID: "TP-NEW",
            })
          }
        >
          Save Training Path
        </button>

        <button
          type="button"
          onClick={() => onDelete("TP-001")}
        >
          Delete Training Path
        </button>

        <button
          type="button"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    ),
  })
);

// ============================================================
// TEST DATA
// ============================================================

const paths = [
  {
    TrainingPathID: "TP-001",
    TrainingPathName: "Phishing Awareness",
    status: "Published",
    isAlwaysAvailable: false,
  },
  {
    TrainingPathID: "TP-002",
    TrainingPathName: "Security Course",
    status: "Published",
    isAlwaysAvailable: true,
  },
  {
    TrainingPathID: "TP-003",
    TrainingPathName: "Draft Training",
    status: "Draft",
    isAlwaysAvailable: false,
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  paths,
  filteredPaths: paths,

  videos: [],
  quizzes: [],
  certificates: [],
  packages: [],

  isDark: false,

  search: "",
  setSearch: vi.fn(),

  editingPath: null,
  setEditingPath: vi.fn(),

  pathsSubTab: "all",

  handleLaunchPathway: vi.fn(),
  onSavePath: vi.fn(),
  onDeletePath: vi.fn(),
  onSendForApproval: vi.fn(),

  onAddVideo: vi.fn(),
  onAddQuiz: vi.fn(),
  onAddCertificate: vi.fn(),
  onAddPackage: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(
    <TrainingPathLandingPage
      {...defaultProps}
      {...props}
    />
  );

// ============================================================
// TESTS
// ============================================================

describe("TrainingPathLandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows only published training paths", () => {
    setup();

    expect(
      screen.getByTestId("training-gallery")
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("tab-type")
    ).toHaveTextContent("Training Paths");

    expect(
      screen.getByTestId("paths-count")
    ).toHaveTextContent("1");
  });

  it("shows only published courses", () => {
    setup({
      pathsSubTab: "courses",
    });

    expect(
      screen.getByTestId("tab-type")
    ).toHaveTextContent("Courses");

    expect(
      screen.getByTestId("paths-count")
    ).toHaveTextContent("1");
  });

  it("opens the create training path editor", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /create training path/i,
      })
    );

    expect(
      screen.getByTestId("training-editor")
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("course-default")
    ).toHaveTextContent("false");
  });

  it("opens the editor with course mode enabled", () => {
    setup({
      pathsSubTab: "courses",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /create training path/i,
      })
    );

    expect(
      screen.getByTestId("course-default")
    ).toHaveTextContent("true");
  });

  it("opens the editor for an existing training path", () => {
    setup({
      editingPath: paths[0],
    });

    expect(
      screen.getByTestId("training-editor")
    ).toBeInTheDocument();

    expect(
      screen.getByTestId("editing-path")
    ).toHaveTextContent("TP-001");
  });

  it("saves a training path", () => {
    setup({
      showPathCreator: true,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /save training path/i,
      })
    );

    expect(
      defaultProps.onSavePath
    ).toHaveBeenCalledWith({
      TrainingPathID: "TP-NEW",
    });

    expect(
      defaultProps.setEditingPath
    ).toHaveBeenCalledWith(null);
  });

  it("deletes a training path", () => {
    setup({
      editingPath: paths[0],
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /delete training path/i,
      })
    );

    expect(
      defaultProps.onDeletePath
    ).toHaveBeenCalledWith("TP-001");

    expect(
      defaultProps.setEditingPath
    ).toHaveBeenCalledWith(null);
  });

  it("closes the editor using Cancel", () => {
    setup({
      editingPath: paths[0],
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /cancel/i,
      })
    );

    expect(
      defaultProps.setEditingPath
    ).toHaveBeenCalledWith(null);
  });
});