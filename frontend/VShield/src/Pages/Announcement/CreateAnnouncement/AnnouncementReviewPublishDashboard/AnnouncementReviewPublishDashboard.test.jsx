import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import AnnouncementReviewPublishDashboard from "./AnnouncementReviewPublishDashboard";
import { useUserType } from "../../../../UserTypeContext/UserTypeContext";

/* =========================================================
   USER CONTEXT MOCK
========================================================= */

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

/* =========================================================
   TEST DATA
========================================================= */

const completeFormData = {
  announcementScenarioId: "ANN-001",

  announcementScenarioName: "Phishing Awareness Template",

  announcementDescription: "A template for phishing awareness announcements.",

  announcementCampaignType: "Security Awareness",

  announcementTargetAudience: "All Employees",

  announcementSenderName: "Vodafone Security Team",

  announcementSenderEmailId: "security@vodafone.com",

  announcementEmailSubject: "Important Security Awareness Notification",

  announcementEmailBody: `
    <div>
      <h2>Security Awareness</h2>
      <p>Hello Abhay H S</p>
      <p>Please complete your security awareness training.</p>
    </div>
  `,

  landingPageContent: `
    <main>
      <h1>Hello {{userName}}</h1>
      <p>Department: {{department}}</p>
      <a href="{{phishLink}}">Start Training</a>
    </main>
  `,

  outcomeRichText: "<p>Fallback landing-page content</p>",

  userName: "Kartik Samantaray",
};

/* =========================================================
   RENDER HELPER
========================================================= */

const renderDashboard = (formData = completeFormData) => {
  return render(<AnnouncementReviewPublishDashboard formData={formData} />);
};

/* =========================================================
   TEST SUITE
========================================================= */

describe("AnnouncementReviewPublishDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    document.documentElement.classList.remove("dark");

    useUserType.mockReturnValue({
      isDark: false,

      user: {
        name: "Admin User",
        role: "Admin",
      },
    });
  });

  /* =====================================================
       BASIC RENDERING
    ===================================================== */

  test("renders template and email summary sections", () => {
    renderDashboard();

    const headings = screen.getAllByRole("heading", {
      level: 3,
    });

    expect(headings).toHaveLength(2);

    expect(headings[0].textContent.replace(/\s+/g, "").toLowerCase()).toBe(
      "templatesummary",
    );

    expect(headings[1].textContent.replace(/\s+/g, "").toLowerCase()).toBe(
      "emailsummary",
    );
  });

  test("renders all template summary labels", () => {
    renderDashboard();

    expect(screen.getByText("Template ID")).toBeInTheDocument();

    expect(screen.getByText("Template Name")).toBeInTheDocument();

    expect(screen.getByText("Template Description")).toBeInTheDocument();

    expect(screen.getByText("Template Type")).toBeInTheDocument();

    expect(screen.getByText("Template Target Audience")).toBeInTheDocument();
  });

  test("renders all email summary labels", () => {
    renderDashboard();

    expect(screen.getByText("Sender Details")).toBeInTheDocument();

    expect(screen.getByText("Sender Name")).toBeInTheDocument();

    expect(screen.getByText("Sender Email ID")).toBeInTheDocument();

    expect(screen.getByText("Email Subject")).toBeInTheDocument();

    /*
     * Email Body appears twice:
     * 1. As the field label
     * 2. Inside the preview button
     */
    expect(screen.getAllByText("Email Body")).toHaveLength(2);
  });

  /* =====================================================
       TEMPLATE DATA
    ===================================================== */

  test("renders template details from formData", () => {
    renderDashboard();

    expect(screen.getByText("ANN-001")).toBeInTheDocument();

    expect(screen.getByText("Phishing Awareness Template")).toBeInTheDocument();

    expect(
      screen.getByText("A template for phishing awareness announcements."),
    ).toBeInTheDocument();

    expect(screen.getByText("Security Awareness")).toBeInTheDocument();

    expect(screen.getByText("All Employees")).toBeInTheDocument();
  });

  test("renders email details from formData", () => {
    renderDashboard();

    expect(screen.getByText("Vodafone Security Team")).toBeInTheDocument();

    expect(screen.getByText("security@vodafone.com")).toBeInTheDocument();

    expect(
      screen.getByText("Important Security Awareness Notification"),
    ).toBeInTheDocument();
  });

  /* =====================================================
       FALLBACK VALUES
    ===================================================== */

  test("renders NA when template values are missing", () => {
    renderDashboard({});

    const naValues = screen.getAllByText("NA");

    /*
     * Missing values:
     * Template ID
     * Template Name
     * Template Description
     * Template Type
     * Target Audience
     * Sender Name
     * Sender Email ID
     * Email Subject
     */

    expect(naValues.length).toBeGreaterThanOrEqual(8);
  });

  test("renders only missing properties as NA", () => {
    renderDashboard({
      announcementScenarioId: "ANN-099",

      announcementScenarioName: "Custom Template",

      announcementCampaignType: "Policy Update",
    });

    expect(screen.getByText("ANN-099")).toBeInTheDocument();

    expect(screen.getByText("Custom Template")).toBeInTheDocument();

    expect(screen.getByText("Policy Update")).toBeInTheDocument();

    expect(screen.getAllByText("NA").length).toBeGreaterThan(0);
  });

  /* =====================================================
       EMAIL-BODY PREVIEW
    ===================================================== */

  test("renders the email-body preview button", () => {
    renderDashboard();

    const previewButton = screen.getByRole("button", {
      name: /click here to view full email body/i,
    });

    expect(previewButton).toBeInTheDocument();
  });

  test("opens the email-body preview modal", () => {
    renderDashboard();

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      }),
    );

    expect(screen.getByText("Email Body Preview")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", {
        name: /security awareness/i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText("Hello Abhay H S")).toBeInTheDocument();

    expect(
      screen.getByText(/Please complete your security awareness training/i),
    ).toBeInTheDocument();
  });

  test("renders fallback message when email body is empty", () => {
    renderDashboard({
      ...completeFormData,

      announcementEmailBody: "",
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      }),
    );

    expect(screen.getByText("No email body available.")).toBeInTheDocument();
  });

  test("closes the email-body preview modal", () => {
    renderDashboard();

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      }),
    );

    const modalHeading = screen.getByText("Email Body Preview");

    expect(modalHeading).toBeInTheDocument();

    /*
     * Move from:
     *
     * Email Body Preview span
     * -> header div
     *
     * Then find the icon-only close button
     * inside that modal header.
     */

    const modalHeader = modalHeading.parentElement.parentElement;

    const closeButton = within(modalHeader).getByRole("button");

    fireEvent.click(closeButton);

    expect(screen.queryByText("Email Body Preview")).not.toBeInTheDocument();
  });

  test("does not show email preview before the button is clicked", () => {
    renderDashboard();

    expect(screen.queryByText("Email Body Preview")).not.toBeInTheDocument();
  });

  /* =====================================================
       HTML CONTENT
    ===================================================== */

  test("renders email HTML using dangerouslySetInnerHTML", () => {
    renderDashboard({
      ...completeFormData,

      announcementEmailBody: `
            <div>
              <strong data-testid="email-important-text">
                Important message
              </strong>

              <a href="#training">
                Open Training
              </a>
            </div>
          `,
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      }),
    );

    expect(screen.getByText("Important message")).toBeInTheDocument();

    expect(
      screen.getByRole("link", {
        name: /open training/i,
      }),
    ).toHaveAttribute("href", "#training");
  });

  /* =====================================================
       DARK THEME
    ===================================================== */

  test("renders successfully in dark mode", () => {
    useUserType.mockReturnValue({
      isDark: true,

      user: {
        name: "Admin User",
        role: "Admin",
      },
    });

    renderDashboard();

    expect(screen.getByText("ANN-001")).toBeInTheDocument();

    expect(screen.getByText("Vodafone Security Team")).toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: /click here to view full email body/i,
      }),
    ).toBeInTheDocument();
  });

  test("uses light mode when context is unavailable", () => {
    useUserType.mockReturnValue(undefined);

    expect(() => {
      renderDashboard();
    }).not.toThrow();

    expect(screen.getByText("ANN-001")).toBeInTheDocument();
  });
});
