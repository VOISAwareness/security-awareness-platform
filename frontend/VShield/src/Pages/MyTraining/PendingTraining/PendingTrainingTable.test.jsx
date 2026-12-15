import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import MyTrainingTableData from "./PendingTrainingTable";
import { useMyTraining } from "../../../services/myTraining";

vi.mock("../../../services/myTraining", () => ({
  useMyTraining: vi.fn(),

  catalogLive: {
    paths: [
      {
        TrainingPathID: "TP-1",
        TrainingPathName: "Phishing Basics",
      },
      {
        TrainingPathID: "TP-2",
        TrainingPathName: "Security Awareness",
      },
    ],
  },
}));

vi.mock("../../../shared/dateTime", () => ({
  formatDate: (v) => v || "",
}));

const rows = [
  {
    userId: "U1",
    TrainingID: "T1",
    TrainingPathID: "TP-1",
    trainingStatus: "pending",
    assignedDate: "2026-11-01",
    dueDate: "2026-12-10",
    dueInDays: 9,
  },
  {
    userId: "U1",
    TrainingID: "T2",
    TrainingPathID: "TP-2",
    trainingStatus: "ongoing",
    assignedDate: "2026-11-10",
    dueDate: "2026-12-20",
    dueInDays: 19,
  },
  {
    userId: "U1",
    TrainingID: "T3",
    TrainingPathID: "TP-3",
    trainingStatus: "completed",
  },
];

const renderTable = (props = {}) =>
  render(
    <MemoryRouter>
      <MyTrainingTableData {...props} />
    </MemoryRouter>,
  );

describe("MyTrainingTableData", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useMyTraining.mockReturnValue({
      trainings: rows,
    });
  });

  test("renders pending/ongoing rows and count", () => {
    const onCountChange = vi.fn();

    renderTable({ onCountChange });

    expect(screen.getByText("Phishing Basics")).toBeInTheDocument();

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(screen.queryByText("Training TP-3")).not.toBeInTheDocument();

    expect(onCountChange).toHaveBeenCalledWith(2);
  });

  test("filters training by search", () => {
    renderTable({
      searchTerm: "Phishing",
    });

    expect(screen.getByText("Phishing Basics")).toBeInTheDocument();

    expect(screen.queryByText("Security Awareness")).not.toBeInTheDocument();
  });

  test("renders correct status and training link", () => {
    renderTable();

    expect(
      screen.getByRole("link", {
        name: "Start Training",
      }),
    ).toHaveAttribute("href", "/my-training/details/T1");

    expect(
      screen.getByRole("link", {
        name: "Continue Training",
      }),
    ).toHaveAttribute("href", "/my-training/details/T2");
  });

  test("shows empty state", () => {
    renderTable({
      searchTerm: "Not Found",
    });

    expect(
      screen.getByText(/no matching training assignments found/i),
    ).toBeInTheDocument();
  });

  test("shows the training type, and no expiry for a course", () => {
    useMyTraining.mockReturnValue({
      trainings: [
        rows[0],
        { ...rows[1], dueDate: "", dueInDays: "", noExpiry: true, trainingType: "COURSE" },
      ],
    });
    const { container } = renderTable();

    expect(screen.getByRole("button", { name: /training type/i })).toBeInTheDocument();
    const allocated = container.querySelector('[data-training-type="allocated"]');
    const course = container.querySelector('[data-training-type="course"]');
    expect(allocated).toHaveTextContent("Allocated Training");
    expect(allocated).toHaveTextContent("Mandatory");
    expect(course).toHaveTextContent("Course");
    expect(course).toHaveTextContent("Non-Mandatory");
    expect(screen.getAllByText("No expiry")).toHaveLength(2);
  });

  test("Due Soonest puts the nearest due date first and no-expiry courses last", () => {
    useMyTraining.mockReturnValue({
      trainings: [
        { ...rows[0], TrainingPathName: "Course", dueDate: "", noExpiry: true, trainingType: "COURSE" },
        { ...rows[1], TrainingPathName: "Later", dueDate: "2026-12-20" },
        { ...rows[0], TrainingID: "T9", TrainingPathName: "Sooner", dueDate: "2026-12-10" },
      ],
    });
    const { container } = renderTable({ sortBy: "Due Soonest" });
    const names = [...container.querySelectorAll("tbody tr td:first-child strong")].map((n) => n.textContent);
    expect(names[0]).toMatch(/^Sooner/);
    expect(names[1]).toMatch(/^Later/);
    expect(names[2]).toMatch(/^Course/);
  });
});
