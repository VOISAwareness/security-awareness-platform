import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import TrainingPathGrid from "./TrainingPathGrid";

const mocks = vi.hoisted(() => ({
  exportCertificateAsPdf: vi.fn(),
  resolveCertificateHtml: vi.fn(),
  coverImageUrl: vi.fn(),
  useCovers: vi.fn(),
  isDark: false,
}));

// ============================================================
// MOCK DATA
// ============================================================

const trainingPaths = [
  {
    TrainingPathID: "TP-001",
    TrainingPathName: "Phishing Awareness",
    Description: "Learn how to identify phishing emails.",
    CreatedOn: "15-Jan-2026",
    Duration: "10 minutes",
    "Thumbnail(CoverImage)": "CovImg-001.png",
    TrainingVideoAttached: ["TV-001", "TV-002"],
    TrainingQuizAttached: ["TQ-001"],
    TrainingCertificateAttached: ["TC-001"],
  },
  {
    TrainingPathID: "TP-002",
    TrainingPathName: "Password Security",
    Description: "Learn how to create strong passwords.",
    CreatedOn: "20-Jan-2026",
    Duration: "8 minutes",
    "Thumbnail(CoverImage)": "CovImg-002.png",
    TrainingVideoAttached: ["TV-003"],
    TrainingQuizAttached: ["TQ-002"],
    TrainingCertificateAttached: ["TC-002"],
  },
];

const trainingVideos = [
  {
    TrainingVideoID: "TV-001",
    TrainingVideoName: "Recognising phishing",
    Description: "How to recognise phishing emails.",
    VideoURL: "https://example.com/video-1.mp4",
  },
  {
    TrainingVideoID: "TV-002",
    TrainingVideoName: "Reporting phishing",
    Description: "How to report suspicious emails.",
    VideoURL: "https://example.com/video-2.mp4",
  },
  {
    TrainingVideoID: "TV-003",
    TrainingVideoName: "Strong passwords",
    Description: "How to create a strong password.",
    VideoURL: "https://example.com/video-3.mp4",
  },
];

const trainingQuizzes = [
  {
    TrainingQuizID: "TQ-001",
    TrainingQuizName: "Phishing Awareness Quiz",
    TrainingCompletionThreshold: 75,
    QuizData: {
      question1: {
        question: "What should you do with a suspicious email?",
        optionA: "Report it",
        optionB: "Ignore it",
        optionC: "Forward it",
        optionD: "Reply to it",
        Answer: "optionA",
      },
      question2: {
        question: "Which link is safest?",
        optionA: "Unknown shortened URL",
        optionB: "Verified company URL",
        optionC: "Unexpected login page",
        optionD: "Unverified attachment",
        Answer: "optionB",
      },
    },
  },
  {
    TrainingQuizID: "TQ-002",
    TrainingQuizName: "Password Security Quiz",
    TrainingCompletionThreshold: 80,
    QuizData: {
      question1: {
        question: "Which password is strongest?",
        optionA: "password",
        optionB: "123456",
        optionC: "A long unique passphrase",
        optionD: "companyname",
        Answer: "optionC",
      },
    },
  },
];

const trainingCertificates = [
  {
    TrainingCertificateID: "TC-001",
    TrainingCertificateName: "Phishing Awareness Certificate",
    Description: "Certificate for phishing training completion.",
    CertificateHTML: "<h1>Phishing Certificate</h1>",
  },
  {
    TrainingCertificateID: "TC-002",
    TrainingCertificateName: "Password Security Certificate",
    Description: "Certificate for password training completion.",
    CertificateHTML: "<h1>Password Certificate</h1>",
  },
];

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../../../services/trainingCatalog", () => ({
  useTrainingCatalog: () => ({
    paths: trainingPaths,
    videos: trainingVideos,
    quizzes: trainingQuizzes,
    certificates: trainingCertificates,
  }),
}));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: mocks.isDark,
  }),
}));

vi.mock("../../../../services/coverCatalogue", () => ({
  useCovers: mocks.useCovers,
  coverImageUrl: mocks.coverImageUrl,
}));

vi.mock("../../../../services/certificateExport", () => ({
  exportCertificateAsPdf: mocks.exportCertificateAsPdf,

  resolveCertificateHtml: mocks.resolveCertificateHtml,
}));

vi.mock("../../../Training/components/shared/ScaledCertificateFrame", () => ({
  ScaledCertificateFrame: ({ html, title }) => (
    <div data-testid="certificate-frame" aria-label={title}>
      {html}
    </div>
  ),
}));

vi.mock("../../../../appConfig", () => ({
  DEMO_USER: {
    name: "Kartik Samantaray",
    email: "kartik@example.com",
  },
}));

vi.mock("../../../../assets/VideoImageStartACampaign.png", () => ({
  default: "video-asset.png",
}));

vi.mock("../../../../assets/QuizImageStartANewCampaign.png", () => ({
  default: "quiz-asset.png",
}));

vi.mock("../../../../assets/CertificateImageStartANewCampaign.png", () => ({
  default: "certificate-asset.png",
}));

// ============================================================
// SETUP
// ============================================================

const setup = () => {
  const onSelect = vi.fn();

  const result = render(<TrainingPathGrid onSelect={onSelect} />);

  return {
    ...result,
    onSelect,
  };
};

// ============================================================
// TESTS
// ============================================================

describe("TrainingPathGrid", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.isDark = false;

    mocks.coverImageUrl.mockImplementation((name) => `/covers/${name}`);

    mocks.resolveCertificateHtml.mockReturnValue(
      "<h1>Resolved Certificate</h1>",
    );
  });

  // ----------------------------------------------------------
  // Initial rendering
  // ----------------------------------------------------------

  it("loads the cover catalogue", () => {
    setup();

    expect(mocks.useCovers).toHaveBeenCalled();
  });

  it("renders all training-path cards", () => {
    setup();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("Password Security")).toBeInTheDocument();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(screen.getByText("TP-002")).toBeInTheDocument();

    expect(
      screen.getByText("Learn how to identify phishing emails."),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Learn how to create strong passwords."),
    ).toBeInTheDocument();
  });

  it("resolves the cover for every training path", () => {
    setup();

    expect(mocks.coverImageUrl).toHaveBeenCalledWith("CovImg-001.png");

    expect(mocks.coverImageUrl).toHaveBeenCalledWith("CovImg-002.png");

    expect(
      screen.getByRole("img", {
        name: "Phishing Awareness",
      }),
    ).toHaveAttribute("src", "/covers/CovImg-001.png");

    expect(
      screen.getByRole("img", {
        name: "Password Security",
      }),
    ).toHaveAttribute("src", "/covers/CovImg-002.png");
  });

  // ----------------------------------------------------------
  // Training selection
  // ----------------------------------------------------------

  it("selects a training path", () => {
    const { onSelect } = setup();

    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Select This",
      })[0],
    );

    expect(onSelect).toHaveBeenCalledTimes(1);

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        TrainingPathID: "TP-001",
        id: "TP-001",
        trainingCode: "TP-001",
        title: "Phishing Awareness",
        description: "Learn how to identify phishing emails.",
        videos: 2,
        duration: "10 minutes",
        questions: 2,
        certificate: true,
        questionCount: 2,
        passingScore: 75,
        originalTrainingPath: trainingPaths[0],
      }),
    );
  });

  it("includes resolved training resources in selected data", () => {
    const { onSelect } = setup();

    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Select This",
      })[0],
    );

    const selected = onSelect.mock.calls[0][0];

    expect(selected.resolvedVideos).toEqual([
      trainingVideos[0],
      trainingVideos[1],
    ]);

    expect(selected.resolvedQuiz).toEqual(trainingQuizzes[0]);

    expect(selected.resolvedCertificate).toEqual(trainingCertificates[0]);
  });

  it("marks the selected training path as selected", () => {
    setup();

    const selectButtons = screen.getAllByRole("button", {
      name: "Select This",
    });

    fireEvent.click(selectButtons[0]);

    expect(screen.getByText("Selected")).toBeInTheDocument();

    expect(
      screen.queryAllByRole("button", {
        name: "Select This",
      }),
    ).toHaveLength(1);
  });

  it("allows selecting a different training path", () => {
    const { onSelect } = setup();

    const initialButtons = screen.getAllByRole("button", {
      name: "Select This",
    });

    fireEvent.click(initialButtons[0]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Select This",
      }),
    );

    expect(onSelect).toHaveBeenCalledTimes(2);

    expect(onSelect.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        id: "TP-002",
        trainingCode: "TP-002",
        title: "Password Security",
        videos: 1,
        questions: 1,
        passingScore: 80,
      }),
    );
  });

  // ----------------------------------------------------------
  // Detail popup
  // ----------------------------------------------------------

  it("opens training details", () => {
    setup();

    const expandButtons = screen.getAllByTitle("Expand in Sheet Pop-up");

    fireEvent.click(expandButtons[0]);

    expect(screen.getAllByText("Phishing Awareness").length).toBeGreaterThan(1);

    expect(
      screen.getByRole("button", {
        name: "Go Back",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Below are the videos present in this training path"),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Below is the quiz present in this training path"),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/below is the certificate present/i),
    ).toBeInTheDocument();
  });

  it("closes training details with Go Back", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    expect(
      screen.getByRole("button", {
        name: "Go Back",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Go Back",
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: "Go Back",
      }),
    ).not.toBeInTheDocument();
  });

  it("selects a training path from its detail popup", () => {
    const { onSelect } = setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    const popupSelect = screen
      .getAllByRole("button", {
        name: "Select This",
      })
      .at(-1);

    fireEvent.click(popupSelect);

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "TP-001",
        title: "Phishing Awareness",
      }),
    );

    expect(screen.getAllByText("Selected").length).toBeGreaterThan(0);
  });

  // ----------------------------------------------------------
  // Resolved training details
  // ----------------------------------------------------------

  it("shows attached videos in the detail popup", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    expect(screen.getByText("Recognising phishing")).toBeInTheDocument();

    expect(screen.getByText("Reporting phishing")).toBeInTheDocument();

    expect(screen.getByText("TV-001")).toBeInTheDocument();

    expect(screen.getByText("TV-002")).toBeInTheDocument();
  });

  it("shows quiz and certificate details", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    expect(screen.getByText("Phishing Awareness Quiz")).toBeInTheDocument();

    expect(screen.getByText("TQ-001")).toBeInTheDocument();

    expect(
      screen.getByText("Phishing Awareness Certificate"),
    ).toBeInTheDocument();

    expect(screen.getByText("TC-001")).toBeInTheDocument();

    expect(screen.getByText("2")).toBeInTheDocument();

    expect(screen.getByText("Passing Score: 75%")).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Quiz preview
  // ----------------------------------------------------------

  it("opens the quiz preview", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    const previewButtons = screen.getAllByRole("button", {
      name: "Preview",
    });

    // First Preview is the quiz, second is the certificate.
    fireEvent.click(previewButtons[0]);

    expect(
      screen.getByText(/quiz preview: phishing awareness quiz/i),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/what should you do with a suspicious email/i),
    ).toBeInTheDocument();

    expect(screen.getByText("Report it")).toBeInTheDocument();

    expect(screen.getByText(/which link is safest/i)).toBeInTheDocument();

    expect(screen.getByText("Verified company URL")).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Certificate preview
  // ----------------------------------------------------------

  it("opens the certificate preview", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    const previewButtons = screen.getAllByRole("button", {
      name: "Preview",
    });

    fireEvent.click(previewButtons[1]);

    expect(
      screen.getByText(/certificate preview: phishing awareness certificate/i),
    ).toBeInTheDocument();

    expect(mocks.resolveCertificateHtml).toHaveBeenCalledWith(
      trainingCertificates[0],
      {
        userName: "Kartik Samantaray",
        trainingPathName: "Phishing Awareness",
        completionDate: "15-Jan-2026",
      },
    );

    expect(screen.getByTestId("certificate-frame")).toHaveTextContent(
      "Resolved Certificate",
    );
  });

  it("downloads the certificate as PDF", () => {
    setup();

    fireEvent.click(screen.getAllByTitle("Expand in Sheet Pop-up")[0]);

    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Preview",
      })[1],
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /download as pdf/i,
      }),
    );

    expect(mocks.exportCertificateAsPdf).toHaveBeenCalledTimes(1);

    expect(mocks.exportCertificateAsPdf).toHaveBeenCalledWith(
      trainingCertificates[0],
      {
        userName: "Kartik Samantaray",
        trainingPathName: "Phishing Awareness",
        completionDate: "15-Jan-2026",
      },
    );
  });

  // ----------------------------------------------------------
  // Missing catalogue references
  // ----------------------------------------------------------

  it("creates fallback video information for an unknown video ID", () => {
    trainingPaths[0].TrainingVideoAttached = ["TV-UNKNOWN"];

    const { onSelect } = setup();

    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Select This",
      })[0],
    );

    expect(onSelect.mock.calls[0][0].resolvedVideos[0]).toEqual({
      TrainingVideoID: "TV-UNKNOWN",
      TrainingVideoName: "Security Awareness Module",
      Description:
        "Comprehensive training video module on identifying phishing lures.",
    });

    // Restore shared fixture for other tests.
    trainingPaths[0].TrainingVideoAttached = ["TV-001", "TV-002"];
  });

  // ----------------------------------------------------------
  // Dark mode
  // ----------------------------------------------------------

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("Password Security")).toBeInTheDocument();
  });
});
