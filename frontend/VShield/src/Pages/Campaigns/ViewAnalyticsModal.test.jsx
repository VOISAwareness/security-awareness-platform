import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import ViewAnalyticsModal from "./ViewAnalyticsModal";
import { useCampaignResults } from "../../services/campaignResults";

vi.mock("../../services/campaignResults", () => ({
  useCampaignResults: vi.fn(),
}));

vi.mock("../../shared/dateTime", () => ({
  formatDateTime: (value) => (value ? `Formatted ${value}` : ""),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  BarChart: ({ children }) => <div>{children}</div>,
  Bar: () => <div />,
  XAxis: () => null,
  YAxis: () => null,
}));

const campaign = {
  campaignId: "CMP-001",
  CampaignTitle: "Security Campaign",
  UserList: "Security Team",
  sentAt: "2026-11-20",
};

const recipients = [
  {
    email: "a@vodafone.com",
    opened: true,
    trapped: true,
    reported: false,
    compromised: true,
    trained: true,
    country: "India",
    department: "Technology",
  },
  {
    email: "b@vodafone.com",
    opened: true,
    trapped: false,
    reported: true,
    compromised: false,
    trained: false,
    country: "UK",
    department: "Finance",
  },
];

const renderPage = (props = {}) =>
  render(
    <ViewAnalyticsModal campaign={campaign} onClose={vi.fn()} {...props} />,
  );

describe("ViewAnalyticsModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useCampaignResults.mockReturnValue({
      rows: recipients,
      loading: false,
      error: null,
    });
  });

  test("renders campaign analytics", () => {
    renderPage();

    expect(screen.getByText("CMP-001")).toBeInTheDocument();

    expect(screen.getByText("Security Campaign")).toBeInTheDocument();

    expect(screen.getByRole("status")).toHaveTextContent("2 recipients");

    expect(screen.getByText("Emails Sent")).toBeInTheDocument();

    expect(screen.getByText("India")).toBeInTheDocument();

    expect(screen.getByText("Technology")).toBeInTheDocument();
  });

  test("calculates campaign rates", () => {
    renderPage();

    expect(screen.getAllByText("50.0%").length).toBeGreaterThan(0);
  });

  test("shows loading and ended status", () => {
    useCampaignResults.mockReturnValue({
      rows: [],
      loading: true,
      error: null,
    });

    renderPage({ ended: true });

    expect(screen.getByRole("status")).toHaveTextContent("Loading results");

    expect(screen.getByText("Campaign Ended")).toBeInTheDocument();
  });

  test("shows results error", () => {
    useCampaignResults.mockReturnValue({
      rows: [],
      loading: false,
      error: new Error("Failed"),
    });

    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent(
      "Couldn't load this campaign's results",
    );
  });

  test("closes modal", () => {
    const onClose = vi.fn();

    renderPage({ onClose });

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
