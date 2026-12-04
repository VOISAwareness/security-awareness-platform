import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

import AddTrainingPath from "./AddTrainingPath";

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));

vi.mock("../../services/useCampaignDraft", () => ({
  useCampaignDraft: () => ({
    draft: {
      campaignName: "Q4 Phishing Drill",
      endTime: "2026-12-20T18:00",
    },
    update: vi.fn(),
    flush: vi.fn(() => Promise.resolve()),
    loading: false,
  }),
}));

vi.mock("../../services/useSaveCampaignAsDraft", () => ({
  useSaveCampaignAsDraft: () => ({
    saveAsDraft: vi.fn(),
    saving: false,
  }),
}));

vi.mock("../../services/coverCatalogue", () => ({
  useCovers: () => {},
  coverImageUrl: () => "/cover.png",
}));

vi.mock("../Training/components/shared/VideoThumbnail", () => ({
  VideoThumbnail: () => <div data-testid="video-thumb" />,
}));

vi.mock("../Training/components/shared/CertificateThumbnail", () => ({
  CertificateThumbnail: () => <div data-testid="cert-thumb" />,
}));

vi.mock("../Training/components/modals/PackageViewerModal", () => ({
  default: ({ pkg, onClose }) => (
    <div data-testid="package-viewer-modal">
      <span>{pkg?.PackageName}</span>
      <button type="button" onClick={onClose}>
        Close Modal
      </button>
    </div>
  ),
}));

vi.mock("../Training/components/utility/db", () => ({
  getPackages: vi.fn(() => Promise.resolve([])),
}));

vi.mock("../../services/api", () => ({
  api: {
    trainingPackages: {
      list: vi.fn(() =>
        Promise.resolve([
          {
            PackageID: "SP-001",
            PackageName: "Interactive Phish Lab",
            Description: "SCORM simulation package",
            Duration: 15,
            PackageURL: "https://example.com/pkg.zip",
          },
        ]),
      ),
    },
  },
}));

vi.mock("../../services/trainingCatalog", () => ({
  useTrainingCatalog: () => ({
    paths: [
      {
        TrainingPathID: "TP-STD",
        TrainingPathName: "Standard Video Path",
        Description: "Videos, quiz, and certificate",
        CreatedOn: "01-Nov-2026",
        TrainingVideoAttached: ["TV-1", "TV-2", "TV-3", "TV-4"],
        TrainingQuizAttached: ["TQ-1"],
        TrainingCertificateAttached: ["TC-1"],
      },
      {
        TrainingPathID: "TP-NOQUIZ",
        TrainingPathName: "Video Only Path",
        Description: "Videos and certificate without quiz",
        CreatedOn: "02-Nov-2026",
        TrainingVideoAttached: ["TV-1", "TV-2"],
        TrainingQuizAttached: [],
        TrainingCertificateAttached: ["TC-1"],
      },
      {
        TrainingPathID: "TP-ZIP",
        TrainingPathName: "Zip Package Path",
        Description: "SCORM zip package and certificate",
        CreatedOn: "03-Nov-2026",
        isZipPath: true,
        attachedZipID: "SP-001",
        TrainingVideoAttached: [],
        TrainingQuizAttached: [],
        TrainingCertificateAttached: ["TC-1"],
      },
    ],
    videos: [
      { TrainingVideoID: "TV-1", TrainingVideoName: "Video 1", Description: "Desc 1" },
      { TrainingVideoID: "TV-2", TrainingVideoName: "Video 2", Description: "Desc 2" },
      { TrainingVideoID: "TV-3", TrainingVideoName: "Video 3", Description: "Desc 3" },
      { TrainingVideoID: "TV-4", TrainingVideoName: "Video 4", Description: "Desc 4" },
    ],
    quizzes: [
      {
        TrainingQuizID: "TQ-1",
        TrainingQuizName: "Awareness Quiz",
        Description: "Check your knowledge",
        TrainingCompletionThreshold: 80,
        QuizData: { q1: { question: "Q1" } },
      },
    ],
    certificates: [
      {
        TrainingCertificateID: "TC-1",
        TrainingCertificateName: "Completion Cert",
        Description: "Awarded upon completion",
      },
    ],
  }),
}));

describe("AddTrainingPath Step 5 configure layout", () => {
  test("renders 2-row Zip Training Package + Certificate layout and previews package", async () => {
    render(<AddTrainingPath />);

    fireEvent.click(screen.getByText("Zip Package Path"));

    await waitFor(() => {
      expect(screen.getByText("1 Zip Package · 1 Certificate")).toBeInTheDocument();
    });
    expect(screen.getByText("Training Package")).toBeInTheDocument();
    expect(screen.getByText("Interactive Phish Lab")).toBeInTheDocument();
    expect(screen.getByText("Certificate")).toBeInTheDocument();
    expect(screen.queryByText("Videos")).not.toBeInTheDocument();
    expect(screen.queryByText("Quiz")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByTestId("package-viewer-modal")).toHaveTextContent(
      "Interactive Phish Lab",
    );
  });

  test("renders scrollable video section while keeping left pane non-scrollable", async () => {
    const { container } = render(<AddTrainingPath />);

    fireEvent.click(screen.getByText("Standard Video Path"));

    await waitFor(() => {
      expect(screen.getByText("4 Videos · 1 Quiz · 1 Certificate")).toBeInTheDocument();
    });
    expect(screen.getByText("Videos")).toBeInTheDocument();
    expect(screen.getByText("Quiz")).toBeInTheDocument();
    expect(screen.getByText("Certificate")).toBeInTheDocument();

    const leftPane = container.querySelector(".lg\\:col-span-7");
    expect(leftPane).toHaveClass("lg:overflow-hidden");
    expect(leftPane).not.toHaveClass("overflow-y-auto");

    const videoScrollContainer = screen
      .getByText("Video 1")
      .closest(".overflow-y-auto");
    expect(videoScrollContainer).toBeInTheDocument();
  });

  test("omits Quiz card when path has zero quizzes", async () => {
    render(<AddTrainingPath />);

    fireEvent.click(screen.getByText("Video Only Path"));

    await waitFor(() => {
      expect(screen.getByText("2 Videos · 1 Certificate")).toBeInTheDocument();
    });
    expect(screen.getByText("Videos")).toBeInTheDocument();
    expect(screen.getByText("Certificate")).toBeInTheDocument();
    expect(screen.queryByText("Quiz")).not.toBeInTheDocument();
  });
});
