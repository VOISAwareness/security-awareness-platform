import { fireEvent, render, screen } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { CreateNewTrainingPath } from "./TrainingPathCreateNew";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  covers: [],
  confirm: vi.fn(),
}));

vi.mock("../../components/modals/helpers", () => ({
  useIsDarkMode: () => false,
}));

vi.mock("../../../../services/coverCatalogue", () => ({
  useCovers: () => mocks.covers,
  coverImageUrl: (name) => `/covers/${name}`,
}));

vi.mock("../../../../services/scenarioMapper", () => ({
  catalogueCoverName: (name) => name,
}));

vi.mock("../../../../shared/dateTime", () => ({
  nowInAppZone: () => new Date("2026-12-08T10:00:00Z"),
}));

// ============================================================
// MOCK COVER COMPONENTS
// ============================================================

vi.mock("../../../CoverImageCatalogue/CoverImageDropzone", () => ({
  default: ({ onClick }) => (
    <button type="button" onClick={onClick}>
      Choose Cover Image
    </button>
  ),
}));

vi.mock("../../../CoverImageCatalogue/CoverImageCatalogueModal", () => ({
  default: ({ isOpen, onSelect, onClose }) =>
    isOpen ? (
      <div data-testid="cover-catalogue">
        <button
          type="button"
          onClick={() =>
            onSelect({
              image: "CovImg-001.png",
              title: "Security Cover",
            })
          }
        >
          Select Cover
        </button>

        <button type="button" onClick={onClose}>
          Close Catalogue
        </button>
      </div>
    ) : null,
}));

// ============================================================
// MOCK TRAINING CARDS
// ============================================================

vi.mock("../../components/cards/TrainingVideoCard", () => ({
  TrainingVideoCard: ({ video, onSelect, onPreview }) => (
    <div>
      <span>{video.TrainingVideoName}</span>

      <button type="button" onClick={onSelect}>
        Select Video
      </button>

      <button type="button" onClick={() => onPreview(video)}>
        Preview Video
      </button>
    </div>
  ),
}));

vi.mock("../../components/cards/TrainingQuizCard", () => ({
  TrainingQuizCard: ({ quiz, onSelect, onPreview }) => (
    <div>
      <span>{quiz.TrainingQuizName}</span>

      <button type="button" onClick={onSelect}>
        Select Quiz
      </button>

      <button type="button" onClick={() => onPreview(quiz)}>
        Preview Quiz
      </button>
    </div>
  ),
}));

vi.mock("../../components/cards/TrainingCertificateCard", () => ({
  TrainingCertificateCard: ({ certificate, onSelect, onPreview }) => (
    <div>
      <span>{certificate.TrainingCertificateName}</span>

      <button type="button" onClick={onSelect}>
        Select Certificate
      </button>

      <button type="button" onClick={() => onPreview(certificate)}>
        Preview Certificate
      </button>
    </div>
  ),
}));

// ============================================================
// MOCK PREVIEW MODALS
// ============================================================

vi.mock("../../components/modals/VideoPlayerModal", () => ({
  VideoPlayerModal: ({ onClose }) => (
    <div data-testid="video-preview">
      <button type="button" onClick={onClose}>
        Close Video
      </button>
    </div>
  ),
}));

vi.mock("../../components/modals/QuizTakerModal", () => ({
  QuizTakerModal: ({ onClose }) => (
    <div data-testid="quiz-preview">
      <button type="button" onClick={onClose}>
        Close Quiz
      </button>
    </div>
  ),
}));

vi.mock("../../components/modals/CertificateViewerModal", () => ({
  CertificateViewerModal: ({ onClose }) => (
    <div data-testid="certificate-preview">
      <button type="button" onClick={onClose}>
        Close Certificate
      </button>
    </div>
  ),
}));

// ============================================================
// MOCK NESTED CREATORS
// ============================================================

vi.mock("../../InvidualTrainings/IndividualVideos/CreateNewVideos", () => ({
  default: ({ onSave, onClose }) => (
    <div data-testid="video-creator">
      <button
        type="button"
        onClick={() =>
          onSave({
            TrainingVideoID: "VID-NEW",
          })
        }
      >
        Save Video
      </button>

      <button type="button" onClick={onClose}>
        Cancel Video
      </button>
    </div>
  ),
}));

vi.mock("../../InvidualTrainings/IndividualQuiz/CreateNewQuiz", () => ({
  default: ({ onSave, onClose }) => (
    <div data-testid="quiz-creator">
      <button
        type="button"
        onClick={() =>
          onSave({
            TrainingQuizID: "QUIZ-NEW",
          })
        }
      >
        Save Quiz
      </button>

      <button type="button" onClick={onClose}>
        Cancel Quiz
      </button>
    </div>
  ),
}));

vi.mock(
  "../../InvidualTrainings/IndividualCertificates/CreateNewCertificates",
  () => ({
    default: ({ onSave, onClose }) => (
      <div data-testid="certificate-creator">
        <button
          type="button"
          onClick={() =>
            onSave({
              TrainingCertificateID: "CERT-NEW",
            })
          }
        >
          Save Certificate
        </button>

        <button type="button" onClick={onClose}>
          Cancel Certificate
        </button>
      </div>
    ),
  }),
);

vi.mock("../../InvidualTrainings/IndividualPackages/CreateNewPackages", () => ({
  ZipUploader: ({ onSave, onClose }) => (
    <div data-testid="package-creator">
      <button
        type="button"
        onClick={() =>
          onSave({
            PackageID: "PKG-NEW",
          })
        }
      >
        Save Package
      </button>

      <button type="button" onClick={onClose}>
        Cancel Package
      </button>
    </div>
  ),
}));

// ============================================================
// MOCK PACKAGE FRAME
// ============================================================

vi.mock("../../components/PackageFrame", () => ({
  default: () => <div data-testid="package-frame" />,
}));

// ============================================================
// MOCK OVERLAY
// ============================================================

vi.mock("../../../../GlobalComponents/Overlay", () => ({
  default: ({ children }) => <div>{children}</div>,
}));

// ============================================================
// TEST DATA
// ============================================================

const videos = [
  {
    TrainingVideoID: "VID-001",
    TrainingVideoName: "Phishing Video",
  },
];

const quizzes = [
  {
    TrainingQuizID: "QUIZ-001",
    TrainingQuizName: "Security Quiz",
  },
];

const certificates = [
  {
    TrainingCertificateID: "CERT-001",
    TrainingCertificateName: "Security Certificate",
  },
];

const packages = [
  {
    PackageID: "PKG-001",
    PackageName: "SCORM Package",
    FileName: "training.zip",
    Size: "5 MB",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  videos,
  quizzes,
  certificates,
  packages,

  editingPath: null,
  defaultAlwaysAvailable: false,
  isInline: true,

  onSave: vi.fn(),
  onClose: vi.fn(),
  onDelete: vi.fn(),

  onAddVideo: vi.fn(),
  onAddQuiz: vi.fn(),
  onAddCertificate: vi.fn(),
  onAddPackage: vi.fn(),
};

// ============================================================
// HELPERS
// ============================================================

const setup = (props = {}) =>
  render(<CreateNewTrainingPath {...defaultProps} {...props} />);

const enterPathName = () => {
  fireEvent.change(screen.getByPlaceholderText(/advanced multi-factor/i), {
    target: {
      value: "Security Awareness Path",
    },
  });
};

const next = () =>
  fireEvent.click(
    screen.getByRole("button", {
      name: /^next$/i,
    }),
  );

const goToAssets = () => {
  enterPathName();
  next();
  next();
};

const goToCover = () => {
  goToAssets();

  fireEvent.click(
    screen.getByRole("button", {
      name: "Select Video",
    }),
  );

  next();
};

// ============================================================
// TESTS
// ============================================================

describe("CreateNewTrainingPath", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.covers = [];

    mocks.confirm.mockReturnValue(true);

    vi.stubGlobal("confirm", mocks.confirm);
  });

  // ==========================================================
  // INITIAL RENDERING
  // ==========================================================

  it("renders the first wizard step", () => {
    setup();

    expect(
      screen.getByPlaceholderText(/advanced multi-factor/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // NAME VALIDATION
  // ==========================================================

  it("enables Next after entering a path name", () => {
    setup();

    enterPathName();

    expect(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // TYPE SELECTION
  // ==========================================================

  it("shows learning path type options", () => {
    setup();

    enterPathName();
    next();

    expect(screen.getByText("Videos & Quizzes")).toBeInTheDocument();

    expect(screen.getByText("Import Package (Zip)")).toBeInTheDocument();
  });

  // ==========================================================
  // ASSET VALIDATION
  // ==========================================================

  it("requires a video before continuing", () => {
    setup();

    goToAssets();

    expect(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // VIDEO SELECTION
  // ==========================================================

  it("allows selecting a training video", () => {
    setup();

    goToAssets();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Select Video",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /^next$/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // COVER IMAGE
  // ==========================================================

  it("opens the cover image catalogue", () => {
    setup();

    goToCover();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Choose Cover Image",
      }),
    );

    expect(screen.getByTestId("cover-catalogue")).toBeInTheDocument();
  });

  it("selects a cover image", () => {
    setup();

    goToCover();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Choose Cover Image",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Select Cover",
      }),
    );

    expect(screen.getByAltText("Security Cover")).toBeInTheDocument();
  });

  // ==========================================================
  // PUBLISH
  // ==========================================================

  it("requests approval for a training path", () => {
    setup();

    goToCover();

    next();

    fireEvent.click(
      screen.getByRole("button", {
        name: /request approval/i,
      }),
    );

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathName: "Security Awareness Path",
        status: "Pending",
        isAlwaysAvailable: false,
        TrainingVideoAttached: ["VID-001"],
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it("sets a course's completion points in the last step", () => {
    setup({ defaultAlwaysAvailable: true });

    fireEvent.change(screen.getByPlaceholderText(/executive cybersecurity/i), {
      target: { value: "Phishing Basics" },
    });
    next();
    next();
    fireEvent.click(screen.getByRole("button", { name: "Select Video" }));
    next();
    next();

    const slider = screen.getByRole("slider", { name: /completion points/i });
    expect(slider).toHaveValue("50");
    fireEvent.change(slider, { target: { value: "80" } });

    // typing past the top stops at +100
    fireEvent.change(screen.getByRole("spinbutton", { name: /completion points/i }), {
      target: { value: "250" },
    });

    fireEvent.click(screen.getByRole("button", { name: /request approval/i }));

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathName: "Phishing Basics",
        isAlwaysAvailable: true,
        CompletionPoints: 100,
      }),
    );
  });

  it("keeps an edited course's points", () => {
    setup({
      editingPath: {
        TrainingPathID: "TP-77777",
        TrainingPathName: "Old Course",
        isAlwaysAvailable: true,
        TrainingVideoAttached: ["VID-001"],
        CompletionPoints: 30,
      },
    });
    next();
    next();
    next();
    next();

    expect(screen.getByRole("slider", { name: /completion points/i })).toHaveValue("30");
  });

  it("has no points step for a learning path", () => {
    setup();
    goToCover();
    next();

    expect(screen.queryByRole("slider", { name: /completion points/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /request approval/i }));
    expect(defaultProps.onSave.mock.calls[0][0].CompletionPoints).toBeUndefined();
  });

  // ==========================================================
  // EDITING
  // ==========================================================

  it("pre-fills an existing training path", () => {
    setup({
      editingPath: {
        TrainingPathID: "TP-001",
        TrainingPathName: "Existing Path",
        Description: "Existing description",
        TrainingVideoAttached: ["VID-001"],
        TrainingQuizAttached: ["QUIZ-001"],
        TrainingCertificateAttached: ["CERT-001"],
        isAlwaysAvailable: false,
      },
    });

    expect(screen.getByDisplayValue("Existing Path")).toBeInTheDocument();

    expect(
      screen.getByDisplayValue("Existing description"),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // DELETE
  // ==========================================================

  it("deletes an existing training path", () => {
    setup({
      editingPath: {
        TrainingPathID: "TP-001",
        TrainingPathName: "Existing Path",
        Description: "Existing description",
        isAlwaysAvailable: false,
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /delete learning path/i,
      }),
    );

    expect(mocks.confirm).toHaveBeenCalled();

    expect(defaultProps.onDelete).toHaveBeenCalledWith("TP-001");

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // CLOSE
  // ==========================================================

  it("closes the wizard using Back on step one", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });
});
