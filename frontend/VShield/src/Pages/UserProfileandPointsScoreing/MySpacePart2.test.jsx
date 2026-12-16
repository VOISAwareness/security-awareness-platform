import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import MySpacePart2 from "./MySpacePart2";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

const mocks = vi.hoisted(() => ({
  catalog: { paths: [], loading: false, error: null, reload: () => {} },
  trainings: [],
  enrol: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: vi.fn() }));
vi.mock("../../GlobalComponents/useIsWide", () => ({ default: () => true }));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("../../services/trainingCatalog", () => ({ useTrainingCatalog: () => mocks.catalog }));
vi.mock("../../services/myTraining", () => ({ useMyTraining: () => ({ trainings: mocks.trainings }) }));
vi.mock("../../services/coverCatalogue", () => ({ useCovers: () => [], coverImageUrl: () => "" }));
vi.mock("../../services/identity", () => ({ currentActor: () => "me@example.com" }));
vi.mock("../../services/api", () => ({ api: { myTraining: { enrol: (...a) => mocks.enrol(...a) } } }));
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    // framer's own props are dropped; the rest reach the div
    div: ({ children, ...props }) => {
      const motionProps = ["layout", "layoutId", "whileHover", "initial", "animate", "exit", "transition"];
      const rest = Object.fromEntries(Object.entries(props).filter(([k]) => !motionProps.includes(k)));
      return <div {...rest}>{children}</div>;
    },
  },
}));

const path = (id, name, over = {}) => ({
  TrainingPathID: id,
  TrainingPathName: name,
  Description: `${name} description`,
  isAlwaysAvailable: true,
  status: "Published",
  TrainingVideoAttached: ["V1"],
  TrainingQuizAttached: ["Q1"],
  TrainingCertificateAttached: ["C1"],
  CompletionPoints: 50,
  ...over,
});

describe("MySpacePart2", () => {
  beforeEach(() => {
    useUserType.mockReturnValue({ isDark: false });
    mocks.catalog = {
      paths: [
        path("TP-1", "Phishing Basics"),
        path("TP-2", "Ransomware 101", { isZipPath: true, TrainingVideoAttached: [], TrainingQuizAttached: [], CompletionPoints: 80 }),
        path("TP-3", "Campaign Path", { isAlwaysAvailable: false }),
        path("TP-4", "Draft Course", { status: "Pending" }),
      ],
      loading: false,
      error: null,
      reload: () => {},
    };
    mocks.trainings = [{ TrainingPathID: "TP-1", evalutionStatus: "passed" }];
    mocks.enrol.mockReset().mockResolvedValue({});
    mocks.navigate.mockReset();
  });

  test("shows only published All Courses courses", () => {
    render(<MySpacePart2 />);
    expect(screen.getByText("Phishing Basics")).toBeInTheDocument();
    expect(screen.getByText("Ransomware 101")).toBeInTheDocument();
    expect(screen.queryByText("Campaign Path")).not.toBeInTheDocument();
    expect(screen.queryByText("Draft Course")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /all \(2\)/i })).toBeInTheDocument();
  });

  test("a video course lists its steps; a package says complete the course", () => {
    render(<MySpacePart2 />);
    const video = document.querySelector('[data-course="TP-1"]');
    expect(video).toHaveTextContent("Complete Watching Training Videos.");
    expect(video).toHaveTextContent("Pass the Evaluation Round Successfully.");
    expect(video).toHaveTextContent("Download Certificate.");
    const pkg = document.querySelector('[data-course="TP-2"]');
    expect(pkg).toHaveTextContent("Complete the course.");
    expect(pkg).not.toHaveTextContent("Watching Training Videos");
    expect(pkg).toHaveTextContent("+80");
  });

  test("filters completed courses", () => {
    render(<MySpacePart2 />);
    fireEvent.click(screen.getByRole("button", { name: /completed \(1\)/i }));
    expect(screen.getByText("Phishing Basics")).toBeInTheDocument();
    expect(screen.queryByText("Ransomware 101")).not.toBeInTheDocument();
  });

  test("Start Course enrols, then opens My Training's course screen", async () => {
    render(<MySpacePart2 />);
    fireEvent.click(screen.getByRole("button", { name: /start course: ransomware 101/i }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith("/my-training/details/TP-2"));
    expect(mocks.enrol).toHaveBeenCalledWith("me@example.com", "TP-2");
  });

  test("a failed start says so and stays here", async () => {
    mocks.enrol.mockRejectedValue(new Error("offline"));
    render(<MySpacePart2 />);
    fireEvent.click(screen.getByRole("button", { name: /start course: ransomware 101/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't be started: offline/i);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  test("searches and shows the empty state", () => {
    render(<MySpacePart2 />);
    const search = screen.getByPlaceholderText("Search courses...");
    fireEvent.change(search, { target: { value: "ransom" } });
    expect(screen.getByText("Ransomware 101")).toBeInTheDocument();
    expect(screen.queryByText("Phishing Basics")).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: "xyz123" } });
    expect(screen.getByText("No Courses Found")).toBeInTheDocument();
  });
});
