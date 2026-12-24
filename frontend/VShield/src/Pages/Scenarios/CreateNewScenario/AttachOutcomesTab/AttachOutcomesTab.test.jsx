import React, { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AttachOutcomesTab from "./AttachOutcomesTab";

const mocks = vi.hoisted(() => ({
  isDark: false,

  useCovers: vi.fn(),
  coverImageUrl: vi.fn(),

  landingPagesList: vi.fn(),
  fullLandingPage: vi.fn(),

  currentActor: vi.fn(),
  useCardPage: vi.fn(),
  needsFull: vi.fn(),
  isLaidOut: vi.fn(),
}));

// ============================================================
// MOCKS
// ============================================================

// ============================================================
// LANDING PAGE API MOCK
// ============================================================

vi.mock("../../../../services/api", () => ({
  api: {
    landingPages: {
      list: mocks.landingPagesList,
    },
  },
}));

// ============================================================
// IDENTITY MOCK
// ============================================================

vi.mock("../../../../services/identity", () => ({
  currentActor: mocks.currentActor,
}));

// ============================================================
// FULL LANDING PAGE MOCK
// ============================================================

vi.mock("../../../../services/fullRecord", () => ({
  fullLandingPage: mocks.fullLandingPage,
  needsFull: mocks.needsFull,
}));

// ============================================================
// LANDING PAGE CARD HOOK MOCK
// ============================================================

vi.mock("../../../../services/useCardPage", () => ({
  useCardPage: mocks.useCardPage,
}));

// ============================================================
// CANVAS LAYOUT MOCK
// ============================================================

vi.mock("../../../../services/canvasLayout", () => ({
  isLaidOut: mocks.isLaidOut,
}));

// ============================================================
// CANVAS THUMBNAIL MOCK
// ============================================================

vi.mock("../../../LandingPageCatalogue/CanvasPageThumbnail", () => ({
  default: ({ title }) => (
    <div data-testid="canvas-page-thumbnail">
      {title}
    </div>
  ),
}));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: mocks.isDark,
  }),
}));

vi.mock("../../../../services/coverCatalogue", () => ({
  useCovers: mocks.useCovers,
  coverImageUrl: mocks.coverImageUrl,
}));

vi.mock("../../../LandingPageCatalogue/LandingPageCatalogues.json", () => ({
  default: {
    landingPages: [
      {
        LandingPageID: "LP-001",
        LandingPageName: "Microsoft Login",
        LandingPageContent: "<h1>Microsoft Login Page</h1>",
      },
      {
        LandingPageID: "LP-002",
        LandingPageName: "HR Portal",
        LandingPageContent: "<h1>HR Portal Page</h1>",
      },
    ],
  },
}));

vi.mock("../../../CoverImageCatalogue/CoverImageDropzone", () => ({
  default: ({ onClick }) => (
    <button type="button" onClick={onClick}>
      Open cover catalogue
    </button>
  ),
}));

vi.mock("../../../CoverImageCatalogue/CoverImageCatalogueModal", () => ({
  default: ({ isOpen, onClose, onSelect, selectedId }) =>
    isOpen ? (
      <div role="dialog" aria-label="Cover image catalogue">
        <span data-testid="selected-cover-id">{selectedId || ""}</span>

        <button
          type="button"
          onClick={() =>
            onSelect({
              id: "cover-1",
              title: "Security Shield",
              image: "/covers/security-shield.png",
            })
          }
        >
          Select cover
        </button>

        <button type="button" onClick={onClose}>
          Close cover catalogue
        </button>
      </div>
    ) : null,
}));

vi.mock("./TrainingPathGrid", () => ({
  default: ({ onSelect }) => (
    <div data-testid="training-path-grid">
      <button
        type="button"
        onClick={() =>
          onSelect({
            id: "TP-001",
            TrainingPathID: "TP-001",
            trainingCode: "TP-001",
            TrainingPathName: "Phishing Awareness",
            title: "Phishing Awareness",
            Description: "Learn how to recognise phishing emails.",
            description: "Learn how to recognise phishing emails.",
            CreatedOn: "15-Jan-2026",
            "Thumbnail(CoverImage)": "CovImg-001.png",

            videos: 2,
            duration: "10 minutes",
            questions: 5,
            questionCount: 5,
            passingScore: 75,
            certificate: true,

            resolvedVideos: [
              {
                TrainingVideoID: "TV-001",
                TrainingVideoName: "Recognising phishing",
              },
              {
                TrainingVideoID: "TV-002",
                TrainingVideoName: "Reporting phishing",
              },
            ],

            resolvedQuiz: {
              TrainingQuizID: "TQ-001",
              TrainingQuizName: "Phishing Awareness Quiz",
            },

            resolvedCertificate: {
              TrainingCertificateID: "TC-001",
              TrainingCertificateName: "Phishing Awareness Certificate",
            },
          })
        }
      >
        Select training
      </button>
    </div>
  ),
}));

// ============================================================
// TEST DATA
// ============================================================

const createFormData = (overrides = {}) => ({
  // Cover image
  coverImageSource: "",
  coverImage: null,
  coverImageName: "",
  coverImagePreview: "",
  selectedCatalogueImageId: null,
  coverImageKey: "",
  coverImageKeyScenarioId: "",
  coverImageThumbnail: "",
  coverImageReattach: "",
  CoverImageID: "",

  // Landing page
  outcomeSource: "",
  outcomeRichText: "",
  landingPageSource: "",
  landingPageContent: null,
  coverLandingImage: null,
  coverLandingImageName: "",
  coverLandingPagePreview: "",
  selectedLandingCatalogueImageId: null,
  landingPageId: "",
  landingPagePreviewImage: "",

  // Training
  trainingSource: "",
  selectedTrainingPath: null,
  trainingPathId: null,
  trainingPathCode: "",
  trainingPathName: "",
  trainingPathVideos: 0,
  trainingPathDuration: "",
  trainingPathQuestions: 0,
  trainingPathCertificate: false,

  individualTraining: {
    videos: [],
    quiz: null,
    certificate: null,
  },

  ...overrides,
});

// ============================================================
// STATEFUL TEST WRAPPER
// ============================================================

const setup = ({ initialData = createFormData() } = {}) => {
  const onDesignNewLandingPage = vi.fn();

  function Wrapper() {
    const [formData, setFormData] = useState(initialData);

    return (
      <>
        <AttachOutcomesTab
          formData={formData}
          setFormData={setFormData}
          onDesignNewLandingPage={onDesignNewLandingPage}
        />

        <output data-testid="form-state">{JSON.stringify(formData)}</output>
      </>
    );
  }

  const result = render(<Wrapper />);

  return {
    ...result,
    onDesignNewLandingPage,
  };
};

const getFormState = () =>
  JSON.parse(screen.getByTestId("form-state").textContent);

// ============================================================
// TESTS
// ============================================================

describe("AttachOutcomesTab", () => {
  beforeEach(() => {
  vi.clearAllMocks();

  mocks.isDark = false;

  mocks.coverImageUrl.mockImplementation(
    (cover) => `/resolved/${cover}`
  );

  // Mock logged-in actor
  mocks.currentActor.mockReturnValue("test-user");

  // Mock Landing Page API response
  mocks.landingPagesList.mockResolvedValue([
    {
      LandingPageID: "LP-001",
      LandingPageName: "Microsoft Login",
      LandingPageContent: "<h1>Microsoft Login Page</h1>",
    },
    {
      LandingPageID: "LP-002",
      LandingPageName: "HR Portal",
      LandingPageContent: "<h1>HR Portal Page</h1>",
    },
  ]);

  // Return the complete selected Landing Page
  mocks.fullLandingPage.mockImplementation(
    async (item) => item
  );

  // Return the same catalogue item for preview
  mocks.useCardPage.mockImplementation(
    (item) => item
  );

  // Mock preview behavior
  mocks.needsFull.mockReturnValue(false);

  mocks.isLaidOut.mockReturnValue(false);
});

  // ----------------------------------------------------------
  // Basic rendering
  // ----------------------------------------------------------

  it("renders cover, landing-page, and training controls", () => {
    setup();

    expect(
      screen.getByRole("button", {
        name: "Open cover catalogue",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /choose from landing page catalogue/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /design a new one/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /attach training path/i,
      }),
    ).toBeInTheDocument();
  });

  it("loads the cover catalogue", () => {
    setup();

    expect(mocks.useCovers).toHaveBeenCalledTimes(1);
  });

  // ----------------------------------------------------------
  // Cover image
  // ----------------------------------------------------------

  it("opens and closes the cover-image catalogue", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Open cover catalogue",
      }),
    );

    expect(
      screen.getByRole("dialog", {
        name: "Cover image catalogue",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Close cover catalogue",
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: "Cover image catalogue",
      }),
    ).not.toBeInTheDocument();
  });

  it("selects a cover image from the catalogue", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Open cover catalogue",
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Select cover",
      }),
    );

    expect(
      screen.queryByRole("dialog", {
        name: "Cover image catalogue",
      }),
    ).not.toBeInTheDocument();

    const state = getFormState();

    expect(state).toEqual(
      expect.objectContaining({
        coverImageSource: "catalogue",
        coverImage: null,
        coverImageName: "Security Shield",
        coverImagePreview: "/covers/security-shield.png",
        selectedCatalogueImageId: "cover-1",
        coverImageKey: "",
        coverImageKeyScenarioId: "",
        coverImageThumbnail: "",
        coverImageReattach: "",
      }),
    );

    expect(
      screen.getByRole("img", {
        name: "Preview",
      }),
    ).toHaveAttribute("src", "/covers/security-shield.png");
  });

  it("renders an existing cover-image preview", () => {
    setup({
      initialData: createFormData({
        coverImageSource: "catalogue",
        coverImageName: "Security Shield",
        coverImagePreview: "/covers/security-shield.png",
        selectedCatalogueImageId: "cover-1",
      }),
    });

    expect(
      screen.getByRole("img", {
        name: "Preview",
      }),
    ).toHaveAttribute("src", "/covers/security-shield.png");

    expect(screen.getByText("Security Shield")).toBeInTheDocument();
  });

  it("renders stored-cover state when a cover key exists without preview", () => {
    setup({
      initialData: createFormData({
        coverImageSource: "upload",
        coverImageName: "Uploaded Cover",
        coverImageKey: "scenario-covers/SC-001/cover.png",
        coverImagePreview: "",
      }),
    });

    expect(screen.getByText("Uploaded Cover")).toBeInTheDocument();

    expect(
      screen.queryByRole("img", {
        name: "Preview",
      }),
    ).not.toBeInTheDocument();
  });

  it("clears the selected cover when Redo is clicked", () => {
    setup({
      initialData: createFormData({
        coverImageSource: "catalogue",
        coverImageName: "Security Shield",
        coverImagePreview: "/covers/security-shield.png",
        selectedCatalogueImageId: "cover-1",
        coverImageKey: "old-key",
        coverImageKeyScenarioId: "SC-001",
        coverImageThumbnail: "thumbnail",
        coverImageReattach: "old-cover.png",
        CoverImageID: "CovImg-001.png",
      }),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /redo/i,
      }),
    );

    const state = getFormState();

    expect(state).toEqual(
      expect.objectContaining({
        coverImageSource: "",
        coverImage: null,
        coverImageName: "",
        coverImagePreview: "",
        selectedCatalogueImageId: null,
        coverImageKey: "",
        coverImageKeyScenarioId: "",
        coverImageThumbnail: "",
        coverImageReattach: "",
        CoverImageID: "",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: "Open cover catalogue",
      }),
    ).toBeInTheDocument();
  });

  it("shows the cover reattachment warning", () => {
    setup({
      initialData: createFormData({
        coverImageReattach: "my-uploaded-cover.png",
      }),
    });

    expect(
      screen.getByText(/my-uploaded-cover\.png.*was not saved/i),
    ).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Landing page catalogue
  // ----------------------------------------------------------

  it("opens the landing-page catalogue", async () => {
  const { container } = setup();

  fireEvent.click(
    screen.getByRole("button", {
      name: /choose from landing page catalogue/i,
    })
  );

  // Verify modal opened
  expect(
    screen.getByText(/attach landing page from catalogue/i)
  ).toBeInTheDocument();

  // Wait for dynamic API data
  expect(
    await screen.findByText("Microsoft Login")
  ).toBeInTheDocument();

  expect(
    await screen.findByText("HR Portal")
  ).toBeInTheDocument();

  // Verify API was called
  expect(mocks.landingPagesList).toHaveBeenCalledWith(
    "test-user"
  );

  // Verify preview iframes
  const microsoftFrame = container.querySelector(
    'iframe[title="Microsoft Login"]'
  );

  const hrFrame = container.querySelector(
    'iframe[title="HR Portal"]'
  );

  expect(microsoftFrame).toBeInTheDocument();

  expect(hrFrame).toBeInTheDocument();
});

  it("selects a landing page from the catalogue", async () => {
  setup();

  fireEvent.click(
    screen.getByRole("button", {
      name: /choose from landing page catalogue/i,
    })
  );

  // Wait for API catalogue records
  expect(
    await screen.findByText("Microsoft Login")
  ).toBeInTheDocument();

  // Find Select buttons after records are rendered
  const selectButtons = await screen.findAllByRole("button", {
    name: "Select",
  });

  // Select first Landing Page
  fireEvent.click(selectButtons[0]);

  // Wait for fullLandingPage() and formData update
  await waitFor(() => {
    expect(
      screen.queryByText(/attach landing page from catalogue/i)
    ).not.toBeInTheDocument();
  });

  const state = getFormState();

  expect(state).toEqual(
    expect.objectContaining({
      landingPageSource: "catalogue",

      landingPageContent:
        "<h1>Microsoft Login Page</h1>",

      selectedLandingCatalogueImageId: "LP-001",

      landingPageId: "LP-001",

      outcomeSource: "",

      outcomeRichText: "",

      coverLandingImageName: "Microsoft Login",

      coverLandingPagePreview: "",

      landingPagePreviewImage: "",
    })
  );

  expect(
    mocks.fullLandingPage
  ).toHaveBeenCalledWith(
    expect.objectContaining({
      LandingPageID: "LP-001",
    })
  );

  expect(
    screen.getByText("LP-001")
  ).toBeInTheDocument();

  expect(
    screen.getByText("Microsoft Login")
  ).toBeInTheDocument();
});

  it("renders an existing catalogue landing-page preview", () => {
    const { container } = setup({
      initialData: createFormData({
        landingPageSource: "catalogue",
        landingPageContent: "<h1>Existing Landing Page</h1>",
        selectedLandingCatalogueImageId: "LP-100",
        landingPageId: "LP-100",
        coverLandingImageName: "Existing Login Page",
      }),
    });

    expect(screen.getByText("LP-100")).toBeInTheDocument();

    expect(screen.getByText("Existing Login Page")).toBeInTheDocument();

    const iframe = container.querySelector(
      'iframe[title="Existing Login Page"]',
    );

    expect(iframe).toBeInTheDocument();

    expect(iframe).toHaveAttribute(
      "srcdoc",
      expect.stringContaining("Existing Landing Page"),
    );
  });

  it("renders a custom landing-page preview", () => {
    setup({
      initialData: createFormData({
        outcomeSource: "custom",
        outcomeRichText: "<h1>Custom Landing Page</h1>",
      }),
    });

    expect(screen.getByTitle("Selected Landing Page")).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: /choose from landing page catalogue/i,
      }),
    ).not.toBeInTheDocument();
  });

  it("clears the selected landing page when Redo is clicked", () => {
    setup({
      initialData: createFormData({
        outcomeSource: "",
        outcomeRichText: "",
        landingPageSource: "catalogue",
        landingPageContent: "<h1>Existing Landing Page</h1>",
        coverLandingImage: "image",
        coverLandingImageName: "Existing Login Page",
        coverLandingPagePreview: "/preview.png",
        selectedLandingCatalogueImageId: "LP-100",
        landingPageId: "LP-100",
      }),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /redo/i,
      }),
    );

    const state = getFormState();

    expect(state).toEqual(
      expect.objectContaining({
        outcomeSource: "",
        outcomeRichText: "",
        landingPageSource: "",
        landingPageContent: null,
        coverLandingImage: null,
        coverLandingImageName: "",
        coverLandingPagePreview: "",
        selectedLandingCatalogueImageId: null,
        landingPageId: "",
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /choose from landing page catalogue/i,
      }),
    ).toBeInTheDocument();
  });

  it("calls onDesignNewLandingPage", () => {
    const { onDesignNewLandingPage } = setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /design a new one/i,
      }),
    );

    expect(onDesignNewLandingPage).toHaveBeenCalledTimes(1);
  });

  // ----------------------------------------------------------
  // Training path
  // ----------------------------------------------------------

  it("opens and closes the training-path catalogue", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /attach training path/i,
      }),
    );

    expect(screen.getByTestId("training-path-grid")).toBeInTheDocument();

    const unnamedButtons = screen.getAllByRole("button", { name: "" });

    expect(unnamedButtons.length).toBeGreaterThan(0);

    fireEvent.click(unnamedButtons[0]);

    expect(screen.queryByTestId("training-path-grid")).not.toBeInTheDocument();
  });

  it("selects and normalizes a training path", () => {
    setup();

    fireEvent.click(
      screen.getByRole("button", {
        name: /attach training path/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Select training",
      }),
    );

    expect(screen.queryByTestId("training-path-grid")).not.toBeInTheDocument();

    const state = getFormState();

    expect(state.trainingSource).toBe("training-path");

    expect(state.trainingPathId).toBe("TP-001");

    expect(state.trainingPathCode).toBe("TP-001");

    expect(state.trainingPathName).toBe("Phishing Awareness");

    expect(state.trainingPathVideos).toBe(2);

    expect(state.trainingPathDuration).toBe("10 minutes");

    expect(state.trainingPathQuestions).toBe(5);

    expect(state.trainingPathCertificate).toBe(true);

    expect(state.selectedTrainingPath).toEqual(
      expect.objectContaining({
        id: "TP-001",
        title: "Phishing Awareness",
        resolvedVideos: expect.arrayContaining([
          expect.objectContaining({
            TrainingVideoID: "TV-001",
          }),
        ]),
        resolvedCertificate: expect.objectContaining({
          TrainingCertificateID: "TC-001",
        }),
      }),
    );

    expect(state.individualTraining).toEqual({
      videos: [],
      quiz: null,
      certificate: null,
    });
  });

  it("renders the selected training preview", () => {
    setup({
      initialData: createFormData({
        trainingSource: "training-path",
        selectedTrainingPath: {
          TrainingPathID: "TP-001",
          TrainingPathName: "Phishing Awareness",
          Description: "Learn how to recognise phishing.",
          CreatedOn: "15-Jan-2026",
          "Thumbnail(CoverImage)": "CovImg-001.png",
          questionCount: 5,
          passingScore: 75,
          resolvedVideos: [
            {
              TrainingVideoID: "TV-001",
            },
            {
              TrainingVideoID: "TV-002",
            },
          ],
          resolvedCertificate: {
            TrainingCertificateID: "TC-001",
          },
        },
      }),
    });

    expect(screen.getByText("TP-001")).toBeInTheDocument();

    expect(screen.getByText("Phishing Awareness")).toBeInTheDocument();

    expect(screen.getByText("2 Videos")).toBeInTheDocument();

    expect(screen.getByText("5 Qs")).toBeInTheDocument();

    expect(screen.getByText("1 Cert")).toBeInTheDocument();

    expect(screen.getByText("Pass: 75%")).toBeInTheDocument();

    expect(mocks.coverImageUrl).toHaveBeenCalledWith("CovImg-001.png");

    expect(
      screen.getByRole("img", {
        name: "Phishing Awareness",
      }),
    ).toHaveAttribute("src", "/resolved/CovImg-001.png");
  });

  it("shows No Cert when selected training has no certificate", () => {
    setup({
      initialData: createFormData({
        trainingSource: "training-path",
        selectedTrainingPath: {
          TrainingPathID: "TP-002",
          TrainingPathName: "Password Security",
          Description: "Password training.",
          resolvedVideos: [],
          questionCount: 3,
          passingScore: 80,
          resolvedCertificate: null,
          certificate: false,
        },
      }),
    });

    expect(screen.getByText("No Cert")).toBeInTheDocument();
  });

  it("clears the selected training when Redo is clicked", () => {
    setup({
      initialData: createFormData({
        trainingSource: "training-path",
        selectedTrainingPath: {
          TrainingPathID: "TP-001",
          TrainingPathName: "Phishing Awareness",
          resolvedVideos: [],
          questionCount: 5,
          resolvedCertificate: {
            TrainingCertificateID: "TC-001",
          },
        },
        trainingPathId: "TP-001",
        trainingPathCode: "TP-001",
        trainingPathName: "Phishing Awareness",
        trainingPathVideos: 2,
        trainingPathDuration: "10 minutes",
        trainingPathQuestions: 5,
        trainingPathCertificate: true,
      }),
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /redo/i,
      }),
    );

    const state = getFormState();

    expect(state).toEqual(
      expect.objectContaining({
        trainingSource: "",
        selectedTrainingPath: null,
        trainingPathId: null,
        trainingPathCode: "",
        trainingPathName: "",
        trainingPathVideos: 0,
        trainingPathDuration: "",
        trainingPathQuestions: 0,
        trainingPathCertificate: false,
        individualTraining: {
          videos: [],
          quiz: null,
          certificate: null,
        },
      }),
    );

    expect(
      screen.getByRole("button", {
        name: /attach training path/i,
      }),
    ).toBeInTheDocument();
  });

  // ----------------------------------------------------------
  // Dark mode
  // ----------------------------------------------------------

  it("renders successfully in dark mode", () => {
    mocks.isDark = true;

    setup();

    expect(
      screen.getByRole("button", {
        name: "Open cover catalogue",
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /choose from landing page catalogue/i,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /attach training path/i,
      }),
    ).toBeInTheDocument();
  });
});
