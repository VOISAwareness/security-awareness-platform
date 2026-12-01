import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import Campaigns from "./Campaigns";
import { useCampaigns } from "../../services/useCampaigns";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  send: vi.fn(),
  cancel: vi.fn(),
  reinvoke: vi.fn(),
  hold: vi.fn(),
  resume: vi.fn(),
}));

vi.mock("../../services/useCampaigns", () => ({
  useCampaigns: vi.fn(),
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/identity", () => ({
  actorFor: () => "admin@vodafone.com",
}));

vi.mock("../../services/campaignDesign", () => ({
  DESIGN_STATUS: {
    PUBLISHED: "PUBLISHED",
    CANCELLED: "CANCELLED",
    FAILED: "FAILED",
    ON_HOLD: "ON_HOLD",
  },

  toDesignCampaign: (c) => c,
}));

vi.mock("../../services/campaignStatus", () => ({
  PHASE: {
    LIVE: "LIVE",
    COMPLETED: "COMPLETED",
    SCHEDULED: "SCHEDULED",
  },
}));

vi.mock("../../services/campaignWizard", () => ({
  lastSaved: (c) => c.LastModified || c.CreationDate || "",
}));

vi.mock("../../services/campaignEmail", () => ({
  useCampaignEmail: () => ({
    loading: false,
    html: "<p>Email body</p>",
  }),
}));

vi.mock("../../shared/dateTime", () => ({
  formatDate: (v) => v || "",
  formatDateTime: (v) => v || "",
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../appConfig", () => ({
  DEMO_USER: {
    name: "Demo User",
    email: "demo@vodafone.com",
  },
}));

vi.mock("./CampaignGalleryCard", () => ({
  default: ({ camp, onDetails, actions }) => (
    <div data-testid={`campaign-${camp.campaignId}`}>
      <span>{camp.CampaignTitle}</span>

      <button type="button" onClick={() => onDetails(camp)}>
        Details
      </button>

      {actions}
    </div>
  ),
}));

vi.mock("./ViewAnalyticsModal", () => ({
  default: () => null,
}));

vi.mock("../../GlobalComponents/ScheduleDialog", () => ({
  default: () => null,
}));

vi.mock("../../GlobalComponents/PageLoading", () => ({
  default: ({ show }) => (show ? <div>Loading</div> : null),
}));

vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));

vi.mock("../../assets/CampaignsAssets/OnGoingCampaignsImage.png", () => ({
  default: "ongoing.png",
}));

vi.mock("../../assets/CampaignsAssets/ScheduledCampaignsImage.png", () => ({
  default: "scheduled.png",
}));

vi.mock("../../assets/CampaignsAssets/HistoricalCampaignsImage.png", () => ({
  default: "historical.png",
}));

vi.mock("../../assets/CampaignsAssets/CancelledCampaignsImage.png", () => ({
  default: "cancelled.png",
}));

vi.mock("../../assets/clay/campaigns/on-hold-campaigns.webp", () => ({
  default: "hold.webp",
}));

const campaigns = [
  {
    campaignId: "CAMP-001",
    CampaignTitle: "Live Security Campaign",
    CampaignDescription: "Live campaign",
    CampaignStatus: "PUBLISHED",
    status: "PUBLISHED",
    phase: "LIVE",
    CreationDate: "2026-11-01",
    StartTime: "2026-11-10",
    EndTime: "2026-12-10",
    CreatedBy: "Admin",
  },
  {
    campaignId: "CAMP-002",
    CampaignTitle: "Scheduled Campaign",
    CampaignDescription: "Scheduled campaign",
    CampaignStatus: "PUBLISHED",
    status: "APPROVED",
    phase: "SCHEDULED",
    CreationDate: "2026-11-02",
    StartTime: "2026-12-20",
    EndTime: "2026-12-30",
    CreatedBy: "Admin",
  },
];

/* ================= SETUP ================= */

describe("Campaigns", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,
      user: {},
    });

    useCampaigns.mockReturnValue({
      campaigns,
      loading: false,
      error: null,
      pendingAction: null,
      ...mocks,
    });
  });

  test("renders ongoing campaign", () => {
    render(<Campaigns />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /^campaigns$/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Live Security Campaign")).toBeInTheDocument();
  });

  test("switches to scheduled campaigns", () => {
    render(<Campaigns />);

    fireEvent.click(screen.getByText("Scheduled Campaigns"));

    expect(screen.getByText("Scheduled Campaign")).toBeInTheDocument();
  });

  test("searches campaigns", () => {
    render(<Campaigns />);

    fireEvent.change(
      screen.getByPlaceholderText(/search by campaign id or campaign name/i),
      {
        target: {
          value: "missing",
        },
      },
    );

    expect(
      screen.getByText(/no on going campaigns found/i),
    ).toBeInTheDocument();
  });

  test("opens and closes campaign details", () => {
    render(<Campaigns />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /details/i,
      }),
    );

    expect(
      screen.getByText("Email Dispatch Details & Payloads"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^close$/i,
      }),
    );

    expect(
      screen.queryByText("Email Dispatch Details & Payloads"),
    ).not.toBeInTheDocument();
  });

  test("retries when campaigns fail to load", () => {
    useCampaigns.mockReturnValue({
      campaigns: [],
      loading: false,
      error: new Error("Server unavailable"),
      pendingAction: null,
      ...mocks,
    });

    render(<Campaigns />);

    expect(
      screen.getByText(/could not load campaigns: server unavailable/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /retry/i,
      }),
    );

    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});
