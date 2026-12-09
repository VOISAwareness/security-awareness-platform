import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import PathwaySequencePlayerModal from "./PathwaySequencePlayerModal";

// ============================================================
// MOCKS
// ============================================================

const mocks = vi.hoisted(() => ({
  user: {
    UserName: "Kartik Samantaray",
  },

  exportCertificateAsPdf: vi.fn(),
  resolveCertificateHtml: vi.fn(),
  resolveCertificateUserName: vi.fn(),
}));

// ============================================================
// USER CONTEXT
// ============================================================

vi.mock("@/UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: mocks.user,
  }),
}));

// ============================================================
// CERTIFICATE SERVICES
// ============================================================

vi.mock("../../../../services/certificateExport", () => ({
  exportCertificateAsPdf: mocks.exportCertificateAsPdf,
  resolveCertificateHtml: mocks.resolveCertificateHtml,
  resolveCertificateUserName: mocks.resolveCertificateUserName,
}));

// ============================================================
// PACKAGE FRAME
// ============================================================

vi.mock("../PackageFrame", () => ({
  default: ({ pkg }) => (
    <div data-testid="package-frame">{pkg.PackageName}</div>
  ),
}));

// ============================================================
// CERTIFICATE FRAME
// ============================================================

vi.mock("../shared/ScaledCertificateFrame", () => ({
  ScaledCertificateFrame: ({ html }) => (
    <div data-testid="certificate-frame">{html}</div>
  ),
}));

// ============================================================
// OVERLAY
// ============================================================

vi.mock("../../../../GlobalComponents/Overlay", () => ({
  default: ({ children, onClose }) => (
    <div data-testid="pathway-overlay">
      {children}

      <button type="button" onClick={onClose}>
        Close Overlay
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const videos = [
  {
    TrainingVideoID: "VID-001",
    TrainingVideoName: "Phishing Video",
    TrainingVideo: "/videos/phishing.mp4",
  },
];

const quizzes = [
  {
    TrainingQuizID: "QUIZ-001",
    TrainingQuizName: "Security Quiz",
    Description: "Security awareness assessment",
    TrainingCompletionThreshold: 70,

    QuizData: {
      Question01: {
        question: "Which email is suspicious?",
        optionA: "Company newsletter",
        optionB: "Email requesting passwords",
        optionC: "Meeting invitation",
        optionD: "Internal notification",
        Answer: "optionB",
      },
    },
  },
];

const certificates = [
  {
    TrainingCertificateID: "CERT-001",
    TrainingCertificateName: "Security Certificate",
    "Certificate(html)": "<h1>Certificate</h1>",
  },
];

const packages = [
  {
    PackageID: "PKG-001",
    PackageName: "SCORM Package",
  },
];

const path = {
  TrainingPathID: "TP-001",
  TrainingPathName: "Security Awareness Path",
  status: "Published",

  TrainingVideoAttached: ["VID-001"],
  TrainingQuizAttached: ["QUIZ-001"],
  TrainingCertificateAttached: ["CERT-001"],

  isZipPath: false,
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  path,
  videos,
  quizzes,
  certificates,
  packages,

  isDark: false,
  isInline: true,

  onClose: vi.fn(),
  onSendForApproval: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<PathwaySequencePlayerModal {...defaultProps} {...props} />);

// ============================================================
// HELPERS
// ============================================================

const openQuiz = () => {
  fireEvent.click(screen.getByText("Security Quiz"));
};

const openCertificate = () => {
  fireEvent.click(screen.getByText("Security Certificate"));
};

// ============================================================
// TEST CASES
// ============================================================

describe("PathwaySequencePlayerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onClose = vi.fn();
    defaultProps.onSendForApproval = vi.fn();

    mocks.resolveCertificateUserName.mockReturnValue("Kartik Samantaray");

    mocks.resolveCertificateHtml.mockReturnValue("Generated Certificate HTML");
  });

  // ==========================================================
  // BASIC RENDERING
  // ==========================================================

  it("renders training pathway details", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: "Security Awareness Path",
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Modules")).toBeInTheDocument();

    expect(screen.getByText("Phishing Video")).toBeInTheDocument();
  });

  // ==========================================================
  // VIDEO PLAYER
  // ==========================================================

  it("renders the first training video", () => {
    const { container } = setup();

    const video = container.querySelector("video");

    expect(video).toBeInTheDocument();

    expect(video).toHaveAttribute("src", "/videos/phishing.mp4");
  });

  // ==========================================================
  // QUIZ NAVIGATION
  // ==========================================================

  it("opens quiz from the module list", () => {
    setup();

    openQuiz();

    expect(screen.getByText("Which email is suspicious?")).toBeInTheDocument();

    expect(screen.getByText("Passing Threshold: 70%")).toBeInTheDocument();
  });

  // ==========================================================
  // QUIZ VALIDATION
  // ==========================================================

  it("disables Finish until an answer is selected", () => {
    setup();

    openQuiz();

    expect(
      screen.getByRole("button", {
        name: /^finish$/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // QUIZ ANSWER
  // ==========================================================

  it("enables Finish after selecting an answer", () => {
    setup();

    openQuiz();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Email requesting passwords",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /^finish$/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // QUIZ PASSED
  // ==========================================================

  it("shows assessment passed for correct answer", () => {
    setup();

    openQuiz();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Email requesting passwords",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^finish$/i,
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /assessment passed/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  // ==========================================================
  // QUIZ FAILED
  // ==========================================================

  it("shows failure when assessment criteria are not met", () => {
    setup();

    openQuiz();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Company newsletter",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^finish$/i,
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /criteria not met/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("0%")).toBeInTheDocument();
  });

  // ==========================================================
  // RETRY QUIZ
  // ==========================================================

  it("retries a failed quiz", () => {
    setup();

    openQuiz();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Company newsletter",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^finish$/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^retry$/i,
      }),
    );

    expect(screen.getByText("Which email is suspicious?")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /^finish$/i,
      }),
    ).toBeDisabled();
  });

  // ==========================================================
  // CERTIFICATE
  // ==========================================================

  it("opens certificate viewer", () => {
    setup();

    openCertificate();

    expect(screen.getByTestId("certificate-frame")).toBeInTheDocument();

    expect(mocks.resolveCertificateHtml).toHaveBeenCalledWith(certificates[0], {
      userName: "Kartik Samantaray",
      trainingPathName: "Security Awareness Path",
      completionDate: "18-Sep-2026",
    });
  });

  // ==========================================================
  // CERTIFICATE DOWNLOAD
  // ==========================================================

  it("downloads certificate as PDF", () => {
    setup();

    openCertificate();

    fireEvent.click(
      screen.getByRole("button", {
        name: /download as pdf/i,
      }),
    );

    expect(mocks.exportCertificateAsPdf).toHaveBeenCalledWith(certificates[0], {
      userName: "Kartik Samantaray",
      trainingPathName: "Security Awareness Path",
      completionDate: "18-Sep-2026",
    });
  });

  // ==========================================================
  // ZIP PACKAGE
  // ==========================================================

  it("renders ZIP package player", () => {
    setup({
      path: {
        ...path,
        isZipPath: true,
        attachedZipID: "PKG-001",
        TrainingVideoAttached: [],
        TrainingQuizAttached: [],
        TrainingCertificateAttached: [],
      },
    });

    expect(screen.getByTestId("package-frame")).toHaveTextContent(
      "SCORM Package",
    );
  });

  // ==========================================================
  // CLOSE
  // ==========================================================

  it("closes pathway viewer using Exit", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^exit$/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // APPROVAL
  // ==========================================================

  it("submits draft pathway for approval", () => {
    const draftPath = {
      ...path,
      status: "Draft",
    };

    setup({
      path: draftPath,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /send for approval/i,
      }),
    );

    expect(defaultProps.onSendForApproval).toHaveBeenCalledWith(draftPath);

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // APPROVAL VISIBILITY
  // ==========================================================

  it("hides approval button for published pathways", () => {
    setup();

    expect(
      screen.queryByRole("button", {
        name: /send for approval/i,
      }),
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // INLINE MODE
  // ==========================================================

  it("renders inline without overlay", () => {
    setup({
      isInline: true,
    });

    expect(screen.queryByTestId("pathway-overlay")).not.toBeInTheDocument();
  });

  // ==========================================================
  // MODAL MODE
  // ==========================================================

  it("renders inside overlay", () => {
    setup({
      isInline: false,
    });

    expect(screen.getByTestId("pathway-overlay")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY PATH
  // ==========================================================

  it("renders nothing when pathway has no valid modules", () => {
    const { container } = setup({
      path: {
        TrainingPathID: "TP-EMPTY",
        TrainingPathName: "Empty Path",
        TrainingVideoAttached: [],
        TrainingQuizAttached: [],
        TrainingCertificateAttached: [],
      },
    });

    expect(container.firstChild).toBeNull();
  });
});
