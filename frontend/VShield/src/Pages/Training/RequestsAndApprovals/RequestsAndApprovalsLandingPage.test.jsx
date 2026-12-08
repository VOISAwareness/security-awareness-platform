import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import RequestsAndApprovals from "./RequestsAndApprovalsLandingPage";

// ============================================================
// MOCK STATE
// ============================================================

const mocks = vi.hoisted(() => ({
  user: {
    role: "Campaign Manager",
    email: "manager@vodafone.com",
  },

  showToast: vi.fn(),
  savePath: vi.fn(),
}));

// ============================================================
// USER CONTEXT
// ============================================================

vi.mock("@/UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    user: mocks.user,
  }),
}));

// ============================================================
// TRAINING CONTEXT
// ============================================================

vi.mock("../TrainingContext", () => ({
  useTraining: () => ({
    showToast: mocks.showToast,
  }),
}));

// ============================================================
// DATABASE
// ============================================================

vi.mock("../components/utility/db", () => ({
  savePath: mocks.savePath,
}));

// ============================================================
// NAV BUTTON STYLES
// ============================================================

vi.mock("../components/shared/navButtonClasses", () => ({
  navButtonClasses: () => "",
  navButtonSubtitleClasses: () => "",
}));

// ============================================================
// GALLERY COMPONENTS
// ============================================================

vi.mock("./components/ApprovalQueueGallery", () => ({
  default: ({ paths, onApprove, onReject }) => (
    <div data-testid="approval-gallery">
      <span>Approval Queue Gallery</span>

      {paths.map((path) => (
        <div key={path.TrainingPathID}>
          <button type="button" onClick={() => onApprove(path)}>
            Approve {path.TrainingPathID}
          </button>

          <button type="button" onClick={() => onReject(path)}>
            Reject {path.TrainingPathID}
          </button>
        </div>
      ))}
    </div>
  ),
}));

vi.mock("./components/RequestedQueueGallery", () => ({
  default: () => (
    <div data-testid="requested-gallery">Requested Queue Gallery</div>
  ),
}));

vi.mock("./components/RejectedPathsGallery", () => ({
  default: () => (
    <div data-testid="rejected-gallery">Rejected Paths Gallery</div>
  ),
}));

vi.mock("./components/ApprovedPathsGallery", () => ({
  default: () => (
    <div data-testid="approved-gallery">Approved Paths Gallery</div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const paths = [
  {
    TrainingPathID: "TP-001",
    TrainingPathName: "Security Awareness",
    status: "Pending",
    createdBy: "creator@vodafone.com",
  },
];

// ============================================================
// DEFAULT PROPS
// ============================================================

const defaultProps = {
  paths,

  setPaths: vi.fn(),

  isDark: false,

  videos: [],
  quizzes: [],
  certificates: [],

  onEdit: vi.fn(),
  onSendForApproval: vi.fn(),
  onLaunch: vi.fn(),
};

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) =>
  render(<RequestsAndApprovals {...defaultProps} {...props} />);

// ============================================================
// TESTS
// ============================================================

describe("Training RequestsAndApprovals", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.user = {
      role: "Campaign Manager",
      email: "manager@vodafone.com",
    };

    mocks.savePath.mockResolvedValue();
  });

  // ==========================================================
  // APPROVER VIEW
  // ==========================================================

  it("renders the approval queue for a Campaign Manager", () => {
    setup();

    expect(screen.getByTestId("approval-gallery")).toBeInTheDocument();

    expect(screen.getByText("Approval Queue")).toBeInTheDocument();
  });

  // ==========================================================
  // CREATOR VIEW
  // ==========================================================

  it("renders the request queue for a Campaign Creator", () => {
    mocks.user = {
      role: "Campaign Creator",
      email: "creator@vodafone.com",
    };

    setup();

    expect(screen.getByTestId("requested-gallery")).toBeInTheDocument();

    expect(screen.getByText("Request Queue")).toBeInTheDocument();
  });

  // ==========================================================
  // TAB SWITCHING
  // ==========================================================

  it("switches between rejected and approved tabs", () => {
    setup();

    fireEvent.click(screen.getByText("Rejected Training"));

    expect(screen.getByTestId("rejected-gallery")).toBeInTheDocument();

    fireEvent.click(screen.getByText("My Approved Training"));

    expect(screen.getByTestId("approved-gallery")).toBeInTheDocument();
  });

  // ==========================================================
  // APPROVE PATH
  // ==========================================================

  it("approves a training path", async () => {
    const setPaths = vi.fn();

    setup({ setPaths });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve TP-001",
      }),
    );

    await waitFor(() => {
      expect(mocks.savePath).toHaveBeenCalledWith(
        expect.objectContaining({
          TrainingPathID: "TP-001",
          status: "Published",
          approvedBy: "manager@vodafone.com",
        }),
      );
    });

    expect(setPaths).toHaveBeenCalledWith(expect.any(Function));

    expect(mocks.showToast).toHaveBeenCalledWith(
      expect.stringContaining("approved and published"),
      "success",
    );
  });

  // ==========================================================
  // REJECT MODAL
  // ==========================================================

  it("opens the rejection confirmation", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject TP-001",
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /reject this learning path/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByPlaceholderText(/the creator sees this/i),
    ).toBeInTheDocument();
  });

  // ==========================================================
  // REJECTION VALIDATION
  // ==========================================================

  it("requires a reason before rejecting", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject TP-001",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /^reject$/i,
      }),
    );

    expect(
      screen.getByText(/please provide a reason so the creator knows why/i),
    ).toBeInTheDocument();

    expect(mocks.savePath).not.toHaveBeenCalled();
  });

  // ==========================================================
  // REJECT PATH
  // ==========================================================

  it("rejects a training path with a reason", async () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject TP-001",
      }),
    );

    fireEvent.change(screen.getByPlaceholderText(/the creator sees this/i), {
      target: {
        value: "Training content is incomplete.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^reject$/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.savePath).toHaveBeenCalledWith(
        expect.objectContaining({
          TrainingPathID: "TP-001",
          status: "Rejected",
          rejectionMessage: "Training content is incomplete.",
          NotificationMessage: "Training content is incomplete.",
        }),
      );
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("heading", {
          name: /reject this learning path/i,
        }),
      ).not.toBeInTheDocument();
    });
  });

  // ==========================================================
  // CANCEL REJECTION
  // ==========================================================

  it("closes rejection confirmation using Go Back", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject TP-001",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(
      screen.queryByRole("heading", {
        name: /reject this learning path/i,
      }),
    ).not.toBeInTheDocument();

    expect(mocks.savePath).not.toHaveBeenCalled();
  });

  // ==========================================================
  // ERROR HANDLING
  // ==========================================================

  it("shows an error when rejecting fails", async () => {
    mocks.savePath.mockRejectedValue(new Error("Database unavailable"));

    vi.spyOn(console, "error").mockImplementation(() => {});

    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Reject TP-001",
      }),
    );

    fireEvent.change(screen.getByPlaceholderText(/the creator sees this/i), {
      target: {
        value: "Incomplete training.",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /^reject$/i,
      }),
    );

    expect(
      await screen.findByText(/could not reject that learning path/i),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /reject this learning path/i,
      }),
    ).toBeInTheDocument();
  });
});
