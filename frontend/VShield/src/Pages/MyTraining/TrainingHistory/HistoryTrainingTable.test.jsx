import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import "@testing-library/jest-dom";

import MyTrainingTableData from "./HistoryTrainingTable";
import { useMyTraining } from "../../../services/myTraining";

vi.mock("../../../services/myTraining", () => ({
  useMyTraining: vi.fn(),

  catalogLive: {
    paths: [
      {
        TrainingPathID: "TP-001",
        TrainingPathName: "Phishing Training",
      },
      {
        TrainingPathID: "TP-002",
        TrainingPathName: "Security Training",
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
    TrainingPathID: "TP-001",
    trainingStatus: "evaluted",
    assignedDate: "2026-01-01",
    dueDate: "2026-03-10",
    trainingPoints: 10,
    evaluationPoints: 20,
    trainingTotalPoints: 30,
  },
  {
    userId: "U1",
    TrainingPathID: "TP-002",
    trainingStatus: "failed",
    assignedDate: "2026-02-01",
    dueDate: "2026-04-10",
    trainingPoints: 15,
    evaluationPoints: 25,
    trainingTotalPoints: 40,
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

  test("renders training rows and count", () => {
    const onCountChange = vi.fn();

    renderTable({ onCountChange });

    expect(screen.getByText("Phishing Training")).toBeInTheDocument();

    expect(screen.getByText("Security Training")).toBeInTheDocument();

    expect(onCountChange).toHaveBeenCalledWith(2);
  });

  test("filters by search", () => {
    renderTable({
      searchTerm: "Phishing",
    });

    expect(screen.getByText("Phishing Training")).toBeInTheDocument();

    expect(screen.queryByText("Security Training")).not.toBeInTheDocument();
  });

  test("shows empty state", () => {
    renderTable({
      searchTerm: "missing",
    });

    expect(
      screen.getByText(/no matching training assignments found/i),
    ).toBeInTheDocument();
  });

  test("sorts training names", () => {
    renderTable();

    fireEvent.click(
      screen.getByRole("button", {
        name: /training name/i,
      }),
    );

    const links = screen.getAllByRole("link");

    expect(links[0]).toHaveTextContent("Phishing Training");
  });

  test("Total Points shows the points scored, and Most Points sorts by them", () => {
    const { container } = renderTable({ sortBy: "Most Points" });
    const totals = [...container.querySelectorAll("tbody tr")].map((r) => r.children[4].textContent);
    expect(totals).toEqual(["+40", "+30"]);
    expect(container.textContent).not.toMatch(/\d%/);
  });
});
