import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import PackageCourse from "./PackageCourse";
import { savePackageProgress } from "../../../services/myTraining";

vi.mock("../../../services/myTraining", () => ({
  savePackageProgress: vi.fn(),
}));

vi.mock("../../../services/trainingPackages", () => ({
  fromServer: (pkg) => pkg,
}));

vi.mock("../../Training/components/PackageFrame", () => ({
  default: ({ onProgress }) => (
    <button
      onClick={() =>
        onProgress({
          score: 80,
          progress: 100,
        })
      }
    >
      Report Progress
    </button>
  ),
}));

const allocation = {
  TrainingPathID: "TP-001",
  packageProgress: {
    progress: 50,
  },
  package: {
    PackageID: "PKG-001",
    PackageName: "Security Course",
  },
};

describe("PackageCourse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("shows unavailable message without package", () => {
    render(
      <PackageCourse
        allocation={{
          TrainingPathID: "TP-001",
        }}
      />,
    );

    expect(
      screen.getByText(/package is no longer available/i),
    ).toBeInTheDocument();
  });

  test("saves progress and returns result", async () => {
    const onResult = vi.fn();

    savePackageProgress.mockResolvedValue({
      result: {
        score: 80,
        passed: true,
      },
    });

    render(<PackageCourse allocation={allocation} onResult={onResult} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /report progress/i,
      }),
    );

    await waitFor(() => {
      expect(savePackageProgress).toHaveBeenCalledWith("TP-001", {
        score: 80,
        progress: 100,
      });

      expect(onResult).toHaveBeenCalledWith({
        score: 80,
        passed: true,
      });
    });

    expect(screen.getByRole("status")).toHaveTextContent("Progress saved");
  });

  test("shows error when save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    savePackageProgress.mockRejectedValue(new Error("Failed"));

    render(<PackageCourse allocation={allocation} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /report progress/i,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /couldn't save your progress/i,
      );
    });
  });
});
