import React from "react";
import {
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

import {
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import "@testing-library/jest-dom";

import AnnouncementsAttachTrainingPath from "./AnnouncementsAttachTrainingPath";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

// ============================================================
// HOISTED MOCKS
// ============================================================

const {
  mockNavigate,
  mockUseTrainingCatalog,
  mockWantsTrainingPath,
  mockLegacyPathIn,
  mockTrainingStepProblem,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseTrainingCatalog: vi.fn(),
  mockWantsTrainingPath: vi.fn(),
  mockLegacyPathIn: vi.fn(),
  mockTrainingStepProblem: vi.fn(),
}));

// ============================================================
// ROUTER
// ============================================================

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");

  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// ============================================================
// USER CONTEXT
// ============================================================

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

// ============================================================
// TRAINING CATALOG
// ============================================================

vi.mock("../../../../services/trainingCatalog", () => ({
  useTrainingCatalog: mockUseTrainingCatalog,
}));

// ============================================================
// ANNOUNCEMENT ACTIONS
// ============================================================

vi.mock("../../../../services/announcementActions", () => ({
  wantsTrainingPath: mockWantsTrainingPath,
  legacyPathIn: mockLegacyPathIn,
}));

// ============================================================
// TRAINING SERVICES
// ============================================================

vi.mock("../../../../services/announcementTraining", () => ({
  MAX_EXPIRE_DAYS: 365,

  choiceFromDraft: (draft) => ({
    pathId: draft.trainingPathAttached || "",
    pathName: draft.trainingPathName || "",
    mandatory: draft.mandatory || "",
    expireType: draft.expireType || "",
    expireDate: draft.expireDate || "",
    expireDays: draft.expireDays || "",
  }),

  expiryPreview: (choice) => ({
    text: choice.expireType === "DAYS"
      ? `${choice.expireDays} days`
      : choice.expireType === "DATE"
      ? choice.expireDate || "Select date"
      : "Not selected",
    warning: "",
  }),

  isoDay: () => "2026-12-16",

  rolloutSteps: () => [
    {
      id: "details",
      step: 1,
      titleLine1: "Details &",
      titleLine2: "Settings",
    },
    {
      id: "email",
      step: 2,
      titleLine1: "Announcement",
      titleLine2: "Email",
    },
    {
      id: "training",
      step: 3,
      titleLine1: "Attach Training",
      titleLine2: "Path",
    },
    {
      id: "review",
      step: 4,
      titleLine1: "Review &",
      titleLine2: "Publish",
    },
  ],

  stepNumber: () => 3,

  trainingFields: (choice) => ({
    training: "Yes",
    trainingPathAttached: choice.pathId,
    trainingPathName: choice.pathName,
    mandatory: choice.mandatory,
    expireType: choice.expireType,
    expireDate: choice.expireDate,
    expireDays: choice.expireDays,
  }),

  trainingStepProblem: mockTrainingStepProblem,
}));

// ============================================================
// TRAINING PATH GALLERY
// ============================================================

vi.mock("../../../StartCampaign/TrainingPathGallery", () => ({
  default: ({ selectedPathId, onSelect }) => (
    <div data-testid="training-gallery">
      <span data-testid="selected-path">
        {selectedPathId || "No path selected"}
      </span>

      <button
        type="button"
        onClick={() =>
          onSelect({
            TrainingPathID: "TP-001",
            TrainingPathName: "Security Awareness Training",
          })
        }
      >
        Select Security Training
      </button>

      <button
        type="button"
        onClick={() =>
          onSelect({
            TrainingPathID: "TP-999",
            TrainingPathName: "Unavailable Training",
          })
        }
      >
        Select Unavailable Training
      </button>
    </div>
  ),
}));

// ============================================================
// DATE TIME FIELD
// ============================================================

vi.mock("../../../../GlobalComponents/DateTimeField", () => ({
  default: ({ value, onChange, ariaLabel }) => (
    <input
      type="date"
      aria-label={ariaLabel}
      value={value || ""}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

// ============================================================
// TOAST
// ============================================================

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message, onClose }) => (
    <div role="alert">
      <span>{message}</span>

      <button type="button" onClick={onClose}>
        Close Toast
      </button>
    </div>
  ),
}));

// ============================================================
// SHARED UTILITIES
// ============================================================

vi.mock("../../../../shared/dateTime", () => ({
  formatDateTime: (value) => value,
}));

vi.mock("../../../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

// ============================================================
// TEST DATA
// ============================================================

const STORAGE_KEY = "voisshield_active_announcement_draft";

const validDraft = {
  announcementEmailBody:
    '<a href="{{ackLink}}?then=path">Acknowledge</a>',
  announcementEndTime: "2026-12-30T18:00",
};

// ============================================================
// HELPERS
// ============================================================

const renderPage = (draft = validDraft) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));

  return render(<AnnouncementsAttachTrainingPath />);
};

const selectTraining = () => {
  fireEvent.click(
    screen.getByRole("button", {
      name: /select security training/i,
    })
  );
};

const fillValidTraining = () => {
  selectTraining();

  fireEvent.click(
    screen.getByRole("radio", {
      name: /^mandatory$/i,
    })
  );

  fireEvent.click(
    screen.getByRole("radio", {
      name: /number of days/i,
    })
  );

  fireEvent.change(
    screen.getByRole("spinbutton", {
      name: /days to complete the training/i,
    }),
    {
      target: {
        value: "7",
      },
    }
  );
};

const clickNext = () => {
  fireEvent.click(
    screen.getByRole("button", {
      name: /^next$/i,
    })
  );
};

// ============================================================
// LOCAL STORAGE MOCK
// ============================================================

const localStorageMock = (() => {
  let store = {};

  return {
    getItem: vi.fn((key) => {
      return Object.prototype.hasOwnProperty.call(store, key)
        ? store[key]
        : null;
    }),

    setItem: vi.fn((key, value) => {
      store[key] = String(value);
    }),

    removeItem: vi.fn((key) => {
      delete store[key];
    }),

    clear: vi.fn(() => {
      store = {};
    }),
  };
})();

Object.defineProperty(window, "localStorage", {
  value: localStorageMock,
  configurable: true,
});

// ============================================================
// TEST SUITE
// ============================================================

describe("AnnouncementsAttachTrainingPath", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    localStorage.clear();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      isDark: false,
    });

    mockUseTrainingCatalog.mockReturnValue({
      paths: [
        {
          TrainingPathID: "TP-001",
          TrainingPathName: "Security Awareness Training",
        },
      ],
    });

    mockWantsTrainingPath.mockReturnValue(true);
    mockLegacyPathIn.mockReturnValue("");

    mockTrainingStepProblem.mockImplementation((choice) => {
      if (!choice.pathId) return "Please select a training path";
      if (!choice.mandatory) return "Please select completion type";
      if (!choice.expireType) return "Please select expiration type";
      if (choice.expireType === "DAYS" && !choice.expireDays) {
        return "Please enter expiration days";
      }
      if (choice.expireType === "DATE" && !choice.expireDate) {
        return "Please select expiration date";
      }
      return "";
    });
  });

  // ==========================================================
  // RENDERING
  // ==========================================================

  test("renders page heading", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      })
    ).toBeInTheDocument();
  });

  test("renders training gallery", () => {
    renderPage();

    expect(
      screen.getByTestId("training-gallery")
    ).toBeInTheDocument();
  });

  test("shows no training path selected initially", () => {
    renderPage();

    expect(
      screen.getByText("Select one below")
    ).toBeInTheDocument();
  });

  // ==========================================================
  // TRAINING PATH SELECTION
  // ==========================================================

  test("selects a training path", () => {
    renderPage();

    selectTraining();

    expect(
      screen.getByTestId("selected-path")
    ).toHaveTextContent("TP-001");
  });

  test("shows selected training path name", () => {
    renderPage();

    selectTraining();

    expect(
      screen.getByText(/Security Awareness Training/i)
    ).toBeInTheDocument();
  });

  // ==========================================================
  // MANDATORY
  // ==========================================================

  test("selects Mandatory completion", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("radio", {
        name: /^mandatory$/i,
      })
    );

    expect(
      screen.getByRole("radio", {
        name: /^mandatory$/i,
      })
    ).toHaveAttribute("aria-checked", "true");
  });

  test("selects Not Mandatory completion", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("radio", {
        name: /^not mandatory$/i,
      })
    );

    expect(
      screen.getByRole("radio", {
        name: /^not mandatory$/i,
      })
    ).toHaveAttribute("aria-checked", "true");
  });

  // ==========================================================
  // EXPIRATION
  // ==========================================================

  test("selects expiration by number of days", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("radio", {
        name: /number of days/i,
      })
    );

    expect(
      screen.getByRole("spinbutton", {
        name: /days to complete the training/i,
      })
    ).toBeEnabled();
  });

  test("updates expiration days", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("radio", {
        name: /number of days/i,
      })
    );

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: /days to complete the training/i,
      }),
      {
        target: {
          value: "7",
        },
      }
    );

    expect(
      screen.getByRole("spinbutton", {
        name: /days to complete the training/i,
      })
    ).toHaveValue(7);
  });

  test("selects expiration by date", () => {
  renderPage();

  fireEvent.click(
    screen.getByRole("radio", {
      name: /set date/i,
    })
  );

  const dateInput = screen.getByLabelText(
    "Training expiration date"
  );

  fireEvent.change(dateInput, {
    target: {
      value: "2026-12-25",
    },
  });

  expect(dateInput).toHaveValue("2026-12-25");
});

  // ==========================================================
  // VALIDATION
  // ==========================================================

  test("shows validation when training path is missing", () => {
    renderPage();

    clickNext();

    expect(
      screen.getByRole("alert")
    ).toHaveTextContent("Please select a training path");
  });

  test("shows validation when mandatory choice is missing", () => {
    renderPage();

    selectTraining();
    clickNext();

    expect(
      screen.getByRole("alert")
    ).toHaveTextContent("Please select completion type");
  });

  test("shows validation when expiration is missing", () => {
    renderPage();

    selectTraining();

    fireEvent.click(
      screen.getByRole("radio", {
        name: /^mandatory$/i,
      })
    );

    clickNext();

    expect(
      screen.getByRole("alert")
    ).toHaveTextContent("Please select expiration type");
  });

  test("shows error when training path no longer exists", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /select unavailable training/i,
      })
    );

    fireEvent.click(
      screen.getByRole("radio", {
        name: /^mandatory$/i,
      })
    );

    fireEvent.click(
      screen.getByRole("radio", {
        name: /number of days/i,
      })
    );

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: /days to complete the training/i,
      }),
      {
        target: {
          value: "7",
        },
      }
    );

    clickNext();

    expect(
      screen.getByRole("alert")
    ).toHaveTextContent(
      "That training path no longer exists"
    );
  });

  // ==========================================================
  // NAVIGATION
  // ==========================================================

  test("navigates to review when valid", () => {
    renderPage();

    fillValidTraining();
    clickNext();

    expect(mockNavigate).toHaveBeenCalledWith(
      "/announcements/review"
    );
  });

  test("navigates back to email step", () => {
    renderPage();

    fireEvent.click(
      screen.getByRole("button", {
        name: /^back$/i,
      })
    );

    expect(mockNavigate).toHaveBeenCalledWith(
      "/announcements/email"
    );
  });

  test("redirects to review when training is not required", () => {
    mockWantsTrainingPath.mockReturnValue(false);

    renderPage();

    expect(mockNavigate).toHaveBeenCalledWith(
      "/announcements/review",
      { replace: true }
    );
  });

  // ==========================================================
  // DRAFT PERSISTENCE
  // ==========================================================

  test("saves training details to localStorage", () => {
    renderPage();

    fillValidTraining();
    clickNext();

    const savedDraft = JSON.parse(
      localStorage.getItem(STORAGE_KEY)
    );

    expect(savedDraft).toMatchObject({
      training: "Yes",
      trainingPathAttached: "TP-001",
      trainingPathName: "Security Awareness Training",
      mandatory: "Yes",
      expireType: "DAYS",
      expireDays: "7",
    });
  });

  test("preserves existing draft values", () => {
    renderPage({
      ...validDraft,
      announcementCampaignTitle: "Security Campaign",
    });

    fillValidTraining();
    clickNext();

    const savedDraft = JSON.parse(
      localStorage.getItem(STORAGE_KEY)
    );

    expect(savedDraft.announcementCampaignTitle).toBe(
      "Security Campaign"
    );
  });

  // ==========================================================
  // TOAST
  // ==========================================================

  test("closes validation toast", () => {
    renderPage();

    clickNext();

    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close toast/i,
      })
    );

    expect(
      screen.queryByRole("alert")
    ).not.toBeInTheDocument();
  });

  // ==========================================================
  // DARK MODE
  // ==========================================================

  test("renders in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,
    });

    renderPage();

    expect(
      screen.getByRole("heading", {
        name: /rollout new announcement/i,
      })
    ).toBeInTheDocument();
  });
});