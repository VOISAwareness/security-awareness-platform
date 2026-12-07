import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ReviewPublishDashboard from "./ReviewPublishDashboard";

const mocks = vi.hoisted(() => ({
  isDark: false,
}));

// ============================================================
// MOCKS
// ============================================================

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: mocks.isDark,
  }),
}));

vi.mock("../../../../appConfig", () => ({
  DEMO_USER: {
    name: "Kartik Samantaray",
    email: "kartik@example.com",
  },
}));

vi.mock("../../../../services/scenarioOptions", () => ({
  EMAIL_TYPES: [
    {
      value: "phishing",
      label: "Phishing",
    },
  ],

  MOTIVATORS: [
    {
      value: "urgency",
      label: "Urgency",
    },
  ],

  TARGET_AUDIENCES: [
    {
      value: "employees",
      label: "Employees",
    },
  ],

  labelFor: (options, value) =>
    options.find((option) => option.value === value)?.label || value,
}));

vi.mock("../../../../services/simulationPages", () => ({
  isBlankHtml: (html) =>
    !html ||
    !String(html)
      .replace(/<[^>]*>/g, "")
      .trim(),
}));

vi.mock("../EmailDetailsTab/EmailPreviewModal", () => ({
  default: ({ open, onClose, senderName, senderEmail, subject, html }) =>
    open ? (
      <div role="dialog" aria-label="Email preview">
        <span>{senderName}</span>
        <span>{senderEmail}</span>
        <span>{subject}</span>
        <div>{html}</div>

        <button type="button" onClick={onClose}>
          Close email preview
        </button>
      </div>
    ) : null,
}));

vi.mock("../EmailDetailsTab/BrowserPagePreview", () => ({
  default: ({ html, onClose }) => (
    <div role="dialog" aria-label="Browser page preview">
      <div>{html}</div>

      <button type="button" onClick={onClose}>
        Close browser preview
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const createFormData = (overrides = {}) => ({
  scenarioId: "SC-001",
  scenarioName: "Payroll Update",
  description: "A simulated payroll phishing scenario",
  type: "phishing",
  motivator: "urgency",
  targetAudience: "employees",
  difficulty: "Medium",

  senderName: "HR Team",
  emailId: "hr@example.com",
  emailSubject: "Important payroll update",
  emailBody: "<p>Please review your payroll.</p>",
  browserPageHtml: "<h1>Payroll login</h1><button>Submit</button>",

  landingPageId: "LP-001",
  landingPageSource: "catalogue",
  landingPageContent:
    "<h1>Hello {{userName}}</h1>" +
    "<p>{{userEmailID}}</p>" +
    "<p>{{department}}</p>" +
    '<a href="{{phishLink}}">Continue</a>',
  outcomeRichText: "",

  trainingSource: "training-path",
  selectedTrainingPath: {
    trainingCode: "TP-001",
    title: "Phishing Awareness",
  },

  individualTraining: {
    duration: "5min:12sec",
    videos: [],
    quiz: null,
    certificate: null,
  },

  ...overrides,
});

// ============================================================
// SETUP
// ============================================================

const setup = (overrides = {}) => {
  const formData = createFormData(overrides);

  render(<ReviewPublishDashboard formData={formData} />);

  return { formData };
};

// ============================================================
// TESTS
// ============================================================

describe("ReviewPublishDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isDark = false;
  });

  // ----------------------------------------------------------
  // Main rendering
  // ----------------------------------------------------------

  it("renders scenario, email, landing page and training summaries", () => {
    setup();

    // Scenario summary
    expect(screen.getByText("SC-001")).toBeInTheDocument();
    expect(screen.getByText("Payroll Update")).toBeInTheDocument();
    expect(
      screen.getByText("A simulated payroll phishing scenario"),
    ).toBeInTheDocument();

    expect(screen.getByText("Phishing")).toBeInTheDocument();
    expect(screen.getByText("Urgency")).toBeInTheDocument();
    expect(screen.getByText("Employees")).toBeInTheDocument();
    expect(screen.getByText("Medium")).toBeInTheDocument();

    // Email summary
    expect(screen.getByText("HR Team")).toBeInTheDocument();
    expect(screen.getByText("hr@example.com")).toBeInTheDocument();
    expect(screen.getByText("Important payroll update")).toBeInTheDocument();

    // Landing page
    expect(screen.getByText("LP-001")).toBeInTheDocument();

    // Training
    expect(screen.getByText("TP-001")).toBeInTheDocument();
    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Email summary
  // ----------------------------------------------------------

  it("renders sender and email details", () => {
    setup();

    expect(screen.getByText("HR Team")).toBeInTheDocument();

    expect(screen.getByText("hr@example.com")).toBeInTheDocument();

    expect(screen.getByText("Important payroll update")).toBeInTheDocument();
  });

  it("opens and closes email preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /email body.*click here/i,
      }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Email preview",
    });

    expect(dialog).toBeInTheDocument();

    expect(within(dialog).getByText("HR Team")).toBeInTheDocument();

    expect(within(dialog).getByText("hr@example.com")).toBeInTheDocument();

    expect(
      within(dialog).getByText("Important payroll update"),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Close email preview",
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: "Email preview",
      }),
    ).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Browser-page preview
  // ----------------------------------------------------------

  it("shows Browser Page button when browser HTML exists", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: /browser page.*page 2/i,
      }),
    ).toBeInTheDocument();
  });

  it("does not show Browser Page button when browser HTML is blank", () => {
    setup({
      browserPageHtml: "<p>   </p>",
    });

    expect(
      screen.queryByRole("button", {
        name: /browser page.*page 2/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("opens and closes browser-page preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /browser page.*page 2/i,
      }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Browser page preview",
    });

    expect(dialog).toBeInTheDocument();

    expect(within(dialog).getByText(/payroll login/i)).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Close browser preview",
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: "Browser page preview",
      }),
    ).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Landing page
  // ----------------------------------------------------------

  it("renders attached landing-page ID", () => {
    setup();

    expect(screen.getByText("LP-001")).toBeInTheDocument();
  });

  it("shows Not Attached when landing-page ID and source are missing", () => {
    setup({
      landingPageId: "",
      landingPageSource: "",
    });

    expect(screen.getByText("Not Attached")).toBeInTheDocument();
  });

  it("opens landing-page full-screen preview", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /full screen view/i,
      }),
    );

    const frame = screen.getByTitle("Full Screen Live Landing Page");

    expect(frame).toBeInTheDocument();

    expect(frame).toHaveAttribute(
      "srcdoc",
      expect.stringContaining("Kartik Samantaray"),
    );

    expect(frame).toHaveAttribute(
      "srcdoc",
      expect.stringContaining("kartik@example.com"),
    );

    expect(frame).toHaveAttribute(
      "srcdoc",
      expect.stringContaining("AI & Data Analytics"),
    );

    expect(frame).toHaveAttribute(
      "srcdoc",
      expect.stringContaining("#training"),
    );
  });

  it("uses formData userName in landing-page preview", () => {
    setup({
      userName: "Riya Sharma",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /full screen view/i,
      }),
    );

    expect(screen.getByTitle("Full Screen Live Landing Page")).toHaveAttribute(
      "srcdoc",
      expect.stringContaining("Riya Sharma"),
    );
  });

  it("closes landing-page preview using Go Back", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /full screen view/i,
      }),
    );

    expect(
      screen.getByTitle("Full Screen Live Landing Page"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /go back/i,
      }),
    );

    expect(
      screen.queryByTitle("Full Screen Live Landing Page"),
    ).not.toBeInTheDocument();
  });

  it("closes landing-page preview using Close button", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /full screen view/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /close landing page preview/i,
      }),
    );

    expect(
      screen.queryByTitle("Full Screen Live Landing Page"),
    ).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Training path
  // ----------------------------------------------------------

  it("renders selected training-path details", () => {
    setup();

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("4 Videos")).toBeInTheDocument();

    expect(screen.getByText("1 Quiz")).toBeInTheDocument();

    expect(screen.getByText("1 Certificate")).toBeInTheDocument();
  });

  it("does not render selected training path when training source is different", () => {
    setup({
      trainingSource: "",
      selectedTrainingPath: null,
    });

    expect(screen.queryByText("TP-001")).not.toBeInTheDocument();

    expect(screen.queryByText("Phishing Awareness")).not.toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // No training state
  // ----------------------------------------------------------

  it("shows no-training state when trainingSource is empty", () => {
    setup({
      trainingSource: "",
      selectedTrainingPath: null,
      individualTraining: null,
    });

    expect(screen.getByText("No training attached")).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Individual training
  // ----------------------------------------------------------

  it("renders individual-training summary", () => {
    setup({
      trainingSource: "individual-training",
      selectedTrainingPath: null,
      individualTraining: {
        duration: "12min:30sec",
        videos: [
          {
            id: "video-1",
            title: "Recognising phishing",
          },
          {
            id: "video-2",
            title: "Reporting phishing",
          },
        ],
        quiz: {
          id: "quiz-1",
          title: "Phishing Quiz",
          totalQuestions: 5,
        },
        certificate: {
          id: "certificate-1",
          title: "Awareness Certificate",
        },
      },
    });

    expect(screen.getByText("Individual Training")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /2 videos.*12min:30sec/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /1 quiz.*5/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /1 certificate.*downloadable/i,
      }),
    ).toBeInTheDocument();
  });

  it("expands and collapses individual training videos", () => {
    setup({
      trainingSource: "individual-training",
      selectedTrainingPath: null,
      individualTraining: {
        duration: "12min:30sec",
        videos: [
          {
            id: "video-1",
            title: "Recognising phishing",
          },
        ],
        quiz: null,
        certificate: null,
      },
    });

    const videosButton = screen.getByRole("button", {
      name: /1 videos.*12min:30sec/i,
    });

    expect(screen.queryByText("Recognising phishing")).not.toBeInTheDocument();

    fireEvent.click(videosButton);

    expect(screen.getByText("Recognising phishing")).toBeInTheDocument();

    fireEvent.click(videosButton);

    expect(screen.queryByText("Recognising phishing")).not.toBeInTheDocument();
  });

  it("shows empty-video message when no videos are attached", () => {
    setup({
      trainingSource: "individual-training",
      selectedTrainingPath: null,
      individualTraining: {
        duration: "",
        videos: [],
        quiz: null,
        certificate: null,
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /0 videos/i,
      }),
    );

    expect(screen.getByText("No videos attached")).toBeInTheDocument();
  });

  it("expands quiz details", () => {
    setup({
      trainingSource: "individual-training",
      selectedTrainingPath: null,
      individualTraining: {
        duration: "5min",
        videos: [],
        quiz: {
          id: "quiz-1",
          title: "Security Awareness Quiz",
          totalQuestions: 10,
        },
        certificate: null,
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /1 quiz.*10/i,
      }),
    );

    expect(screen.getByText("Security Awareness Quiz")).toBeInTheDocument();
  });

  it("expands certificate details", () => {
    setup({
      trainingSource: "individual-training",
      selectedTrainingPath: null,
      individualTraining: {
        duration: "5min",
        videos: [],
        quiz: null,
        certificate: {
          id: "certificate-1",
          title: "Completion Certificate",
        },
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /1 certificate.*downloadable/i,
      }),
    );

    expect(screen.getByText("Completion Certificate")).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Missing values
  // ----------------------------------------------------------

  it("shows NA for missing scenario and email summary values", () => {
    setup({
      scenarioId: "",
      scenarioName: "",
      description: "",
      type: "",
      motivator: "",
      targetAudience: "",
      difficulty: "",
      senderName: "",
      emailId: "",
      emailSubject: "",
    });

    expect(screen.getAllByText("NA").length).toBeGreaterThan(0);
  });

  // ----------------------------------------------------------
  // Dark theme
  // ----------------------------------------------------------

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(screen.getByText("Payroll Update")).toBeInTheDocument();

    expect(screen.getByText("Important payroll update")).toBeInTheDocument();
  });
});
