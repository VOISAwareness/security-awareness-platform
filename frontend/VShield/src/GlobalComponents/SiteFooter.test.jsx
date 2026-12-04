import { render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import SiteFooter from "./SiteFooter";
import { FOOTER_LINKS } from "./siteFooterLinks";

vi.mock("../appConfig", () => ({ SUPPORT_EMAIL: "support@vodafone.com" }));

describe("SiteFooter", () => {
  test("lists the footer's pages in order", () => {
    render(<SiteFooter />);
    const nav = screen.getByRole("navigation", { name: "Footer" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Code of Conduct",
      "Policy",
      "Privacy Policy",
      "Cookie Notice",
      "Terms and Conditions",
      "Sitemap",
    ]);
    expect(FOOTER_LINKS).toHaveLength(6);
  });

  test("Contact us writes to the support address", () => {
    render(<SiteFooter />);
    expect(screen.getByRole("link", { name: /Contact us/ })).toHaveAttribute("href", "mailto:support@vodafone.com");
  });

  test("the brand line is plain text: VOISShield, Think twice, Powered by AIDA | VOIS", () => {
    const { container } = render(<SiteFooter />);
    // the header's wordmark, cased like the rest of the app
    expect(screen.getByLabelText("VOIS Shield")).toHaveTextContent("VOISShield.");
    expect(container.textContent).not.toContain("VOIS SHIELD");
    expect(screen.getByText(/Think/)).toHaveTextContent("Think twice.");
    const text = container.textContent.replace(/\s+/g, " ");
    expect(text).toContain("Powered by AIDA|VOIS");
    expect(text).toContain(`© ${new Date().getFullYear()} VOIS. All rights reserved.`);
    expect(text).not.toContain("_VOIS");
    expect(text).not.toContain("Vodafone Intelligent Solutions");
  });

  test("the page being shown is marked", () => {
    render(<SiteFooter active="privacy-policy" />);
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Policy" })).not.toHaveAttribute("aria-current");
  });
});
