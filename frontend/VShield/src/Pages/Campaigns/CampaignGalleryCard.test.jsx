import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import CampaignGalleryCard from "./CampaignGalleryCard";

vi.mock("../../shared/dateTime", () => ({
  formatShortDate: (v) => v || "",
  formatDateTime: (v) => v || "",
}));

const camp = {
  campaignId: "CAMP-001",
  CampaignTitle: "Security Campaign",
  CampaignDescription: "Test campaign",
  CreationDate: "2026-11-01",
  StartTime: "2026-11-10",
  EndTime: "2026-12-10",
  CreatedBy: "Admin",
  ApprovedBy: "Manager",
  approvedAt: "2026-11-05",
};

const renderCard = (props = {}) =>
  render(
    <CampaignGalleryCard
      camp={camp}
      tab="ongoing"
      background="#fff"
      onDetails={vi.fn()}
      {...props}
    />,
  );

describe("CampaignGalleryCard", () => {
  test("renders campaign details", () => {
    renderCard();

    expect(screen.getByText("Security Campaign")).toBeInTheDocument();

    expect(screen.getByText("CAMP-001")).toBeInTheDocument();

    expect(screen.getByText(/Test campaign/i)).toBeInTheDocument();
  });

  test("opens campaign details", () => {
    const onDetails = vi.fn();

    renderCard({ onDetails });

    fireEvent.click(screen.getByTitle(/view full specifications/i));

    expect(onDetails).toHaveBeenCalledWith(camp);
  });

  test("opens analytics", () => {
    const onAnalytics = vi.fn();

    renderCard({ onAnalytics });

    fireEvent.click(
      screen.getByRole("button", {
        name: /view analytics/i,
      }),
    );

    expect(onAnalytics).toHaveBeenCalledWith(camp);
  });

  test("shows cancelled campaign details", () => {
    renderCard({
      tab: "cancelled",

      camp: {
        ...camp,
        ReasonForCancel: "Campaign no longer required",
        CancelledBy: "Admin",
        CancelledDate: "2026-11-20",
      },
    });

    expect(screen.getByText("Campaign Cancelled")).toBeInTheDocument();

    expect(
      screen.getByText(/Campaign no longer required/i),
    ).toBeInTheDocument();

    expect(screen.getByText(/Cancelled By:/i)).toBeInTheDocument();
  });
});
