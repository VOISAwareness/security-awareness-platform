import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import GetTrainedDetail from "./GetTrainedDetail";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";
import { recordVideoWatched } from "../../../../services/myTraining";

const { mockPathId } = vi.hoisted(() => ({
  mockPathId: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({
    trainingPathID: mockPathId(),
  }),
}));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../../../services/myTraining", () => ({
  recordVideoWatched: vi.fn(),

  myTrainingLive: {
    trainings: [
      {
        TrainingPathID: "TP-1",
        TrainingVideoID: "VID-1",
        trainingStatus: "ongoing",
        campaignTitle: "Security Campaign",
        assignedDate: "2026-11-01",
        dueDate: "2026-12-01",
        dueInDays: 10,
      },
    ],
  },

  catalogLive: {
    paths: [
      {
        TrainingPathID: "TP-1",
        TrainingPathName: "Phishing Awareness",
        Description: "Learn how to detect phishing.",
      },
    ],

    videos: [
      {
        TrainingVideoID: "VID-1",
        TrainingVideoName: "Phishing Video",
        TrainingVideoURL: "/training.mp4",
      },
    ],
  },
}));

const renderPage = (props = {}) => render(<GetTrainedDetail {...props} />);

describe("GetTrainedDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockPathId.mockReturnValue("TP-1");

    useUserType.mockReturnValue({
      isDark: false,
    });

    recordVideoWatched.mockResolvedValue({});

    // JSDOM does not implement video playback.
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue();

    HTMLMediaElement.prototype.pause = vi.fn();
  });

  test("renders training details", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        name: "Phishing Awareness",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Learn how to detect phishing."),
    ).toBeInTheDocument();

    expect(screen.getAllByText("Ongoing").length).toBeGreaterThan(0);

    expect(screen.getByLabelText("Phishing Video")).toBeInTheDocument();
  });

  test("shows training not found", () => {
    mockPathId.mockReturnValue("UNKNOWN");

    renderPage();

    expect(screen.getByText("Training not found")).toBeInTheDocument();

    expect(screen.getByText(/UNKNOWN/)).toBeInTheDocument();
  });

  test("records completed video", async () => {
    const onVideoCompleted = vi.fn();

    renderPage({ onVideoCompleted });

    const video = screen.getByLabelText("Phishing Video");

    Object.defineProperty(video, "duration", {
      configurable: true,
      value: 120,
    });

    fireEvent.loadedMetadata(video);
    fireEvent.ended(video);

    expect(onVideoCompleted).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(recordVideoWatched).toHaveBeenCalledWith("TP-1", "VID-1");
    });

    expect(screen.getByText("2:00 / 2:00")).toBeInTheDocument();
  });
});
