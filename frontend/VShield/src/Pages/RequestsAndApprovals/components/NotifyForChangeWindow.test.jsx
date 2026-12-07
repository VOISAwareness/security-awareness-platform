import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import NotifyForChangeWindow from "./NotifyForChangeWindow";

// ============================================================
// FRAMER MOTION MOCK
// ============================================================

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,

  motion: {
    div: ({ children, initial, animate, exit, transition, ...props }) => (
      <div {...props}>{children}</div>
    ),
  },
}));

// ============================================================
// DATE MOCK
// ============================================================

vi.mock("../../../shared/dateTime", () => ({
  formatShortDate: vi.fn((value) => {
    if (value === "2026-01-10T10:00:00Z") {
      return "10-Jan-26";
    }

    return value || "";
  }),
}));

// ============================================================
// IMAGE MOCK
// ============================================================

vi.mock(
  "../../../assets/RequestAndApprovalsAssets/NotifyForChangeImage.png",
  () => ({
    default: "notify-image.png",
  }),
);

// ============================================================
// TEST DATA
// ============================================================

const campaign = {
  campaignId: "CAMP-001",

  CampaignTitle: "Payroll Security Campaign",

  CampaignDescription: "Payroll security awareness campaign",

  CreationDate: "2026-01-10T10:00:00Z",

  CreatedBy: "creator@vodafone.com",

  NotificationMessage: "",
};

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  isOpen: true,
  campaign,
  busy: false,
  error: "",
  onClose: vi.fn(),
  onSubmit: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<NotifyForChangeWindow {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("NotifyForChangeWindow", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    defaultProps.onClose = vi.fn();
    defaultProps.onSubmit = vi.fn();
  });

  // ==========================================================
  // CONDITIONAL RENDERING
  // ==========================================================

  it("renders nothing when isOpen is false", () => {
    const { container } = setup({
      isOpen: false,
    });

    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when campaign is missing", () => {
    const { container } = setup({
      campaign: null,
    });

    expect(container.firstChild).toBeNull();
  });

  // ==========================================================
  // BASIC CONTENT
  // ==========================================================

  it("renders campaign information", () => {
    setup();

    expect(
      screen.getByRole("heading", {
        name: /add a note and send/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("CAMP-001")).toBeInTheDocument();

    expect(screen.getByText("Payroll Security Campaign")).toBeInTheDocument();

    expect(
      screen.getByText("Payroll security awareness campaign"),
    ).toBeInTheDocument();

    expect(screen.getByText("creator@vodafone.com")).toBeInTheDocument();

    expect(screen.getByText("10-Jan-26")).toBeInTheDocument();
  });

  it("renders the notification illustration", () => {
    setup();

    expect(screen.getByAltText("Notify Announcement")).toBeInTheDocument();
  });

  // ==========================================================
  // EMPTY NOTE
  // ==========================================================

  it("disables Send when note is empty", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /^send$/i,
      }),
    ).toBeDisabled();
  });

  it("disables Send when note contains only spaces", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/type the note here/i), {
      target: {
        value: "     ",
      },
    });

    expect(
      screen.getByRole("button", {
        name: /^send$/i,
      }),
    ).toBeDisabled();

    expect(defaultProps.onSubmit).not.toHaveBeenCalled();
  });

  // ==========================================================
  // NOTE INPUT
  // ==========================================================

  it("updates the notification note", () => {
    setup();

    const textarea = screen.getByPlaceholderText(/type the note here/i);

    fireEvent.change(textarea, {
      target: {
        value: "Please correct the campaign dates.",
      },
    });

    expect(textarea).toHaveValue("Please correct the campaign dates.");

    expect(
      screen.getByRole("button", {
        name: /^send$/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // SUBMIT
  // ==========================================================

  it("submits the notification note", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/type the note here/i), {
      target: {
        value: "Please correct the campaign dates.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^send$/i,
      }),
    );

    expect(defaultProps.onSubmit).toHaveBeenCalledTimes(1);

    expect(defaultProps.onSubmit).toHaveBeenCalledWith(
      campaign,
      "Please correct the campaign dates.",
    );
  });

  it("trims the note before submitting", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText(/type the note here/i), {
      target: {
        value: "   Please update the recipients.   ",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^send$/i,
      }),
    );

    expect(defaultProps.onSubmit).toHaveBeenCalledWith(
      campaign,
      "Please update the recipients.",
    );
  });

  // ==========================================================
  // EXISTING NOTIFICATION
  // ==========================================================

  it("pre-fills an existing notification message", () => {
    const campaignWithMessage = {
      ...campaign,

      NotificationMessage: "Please update the landing page.",
    };

    setup({
      campaign: campaignWithMessage,
    });

    expect(screen.getByPlaceholderText(/type the note here/i)).toHaveValue(
      "Please update the landing page.",
    );

    expect(
      screen.getByRole("button", {
        name: /^send$/i,
      }),
    ).toBeEnabled();
  });

  // ==========================================================
  // GO BACK
  // ==========================================================

  it("calls onClose when Go Back is clicked", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  // ==========================================================
  // BUSY STATE
  // ==========================================================

  it("shows Sending and disables button while busy", () => {
    setup({
      busy: true,
    });

    expect(
      screen.getByRole("button", {
        name: /sending/i,
      }),
    ).toBeDisabled();
  });

  it("does not submit while busy", () => {
    const campaignWithMessage = {
      ...campaign,

      NotificationMessage: "Please update this campaign.",
    };

    setup({
      campaign: campaignWithMessage,
      busy: true,
    });

    const sendingButton = screen.getByRole("button", {
      name: /sending/i,
    });

    expect(sendingButton).toBeDisabled();

    fireEvent.click(sendingButton);

    expect(defaultProps.onSubmit).not.toHaveBeenCalled();
  });

  // ==========================================================
  // ERROR
  // ==========================================================

  it("shows the supplied error message", () => {
    setup({
      error: "Could not send that notification.",
    });

    expect(
      screen.getByText("Could not send that notification."),
    ).toBeInTheDocument();
  });

  it("does not render an error when error is empty", () => {
    setup({
      error: "",
    });

    expect(
      screen.queryByText("Could not send that notification."),
    ).not.toBeInTheDocument();
  });
});
