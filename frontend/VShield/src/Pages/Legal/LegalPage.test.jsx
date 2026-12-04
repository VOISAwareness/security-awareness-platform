import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LegalPage from "./LegalPage";
import { LEGAL_ORDER, LEGAL_PAGES } from "./legalContent";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: vi.fn() }));
vi.mock("../../appConfig", () => ({ SUPPORT_EMAIL: "support@vodafone.com" }));

const show = (pageId) =>
  render(
    <MemoryRouter>
      <LegalPage pageId={pageId} />
    </MemoryRouter>,
  );

beforeEach(() => {
  useUserType.mockReturnValue({ isDark: false, setIsDark: vi.fn() });
  window.scrollTo = vi.fn();
});

describe("LegalPage", () => {
  test.each(LEGAL_ORDER)("%s shows its title, every section and the footer marks it", (id) => {
    const page = LEGAL_PAGES[id];
    show(id);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(page.title.join(" "));
    page.sections.forEach((s) => {
      expect(screen.getByRole("heading", { level: 2, name: new RegExp(s.title) })).toBeInTheDocument();
    });
    const footer = screen.getByRole("navigation", { name: "Footer" });
    expect(within(footer).getByRole("link", { current: "page" })).toHaveAttribute("href", page.path);
  });

  test.each([...LEGAL_ORDER, "sitemap"])("%s carries no draft label or version", (id) => {
    const { container } = show(id);
    expect(container.textContent).not.toMatch(/draft 0\.|pending review|version \d/i);
  });

  test("a policy shows its key points and effective date", () => {
    show("privacy-policy");
    expect(screen.getByText("Key points")).toBeInTheDocument();
    expect(screen.getAllByText(/4 December 2026/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Print or save as PDF/ })).toBeInTheDocument();
  });

  test("the sitemap lists only public pages", () => {
    show("sitemap");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Sitemap");
    LEGAL_ORDER.forEach((id) => {
      const label = LEGAL_PAGES[id].title.join(" ");
      expect(screen.getAllByRole("link", { name: new RegExp(`^${label}`) }).length).toBeGreaterThan(0);
    });
    expect(screen.getByRole("link", { name: /^Contact the AIDA team/ })).toHaveAttribute("href", "mailto:support@vodafone.com");
  });

  // Everyone can open these pages, including the people the awareness
  // exercises are for: they must not explain how those exercises work.
  test.each([...LEGAL_ORDER, "sitemap"])("%s does not give the exercises away", (id) => {
    const { container } = show(id);
    const text = container.textContent.toLowerCase();
    ["phish", "simulat", "campaign", "fake", "test email", "lure", "bait", "click rate", "clicked", "trick"].forEach((word) => {
      expect(text).not.toContain(word);
    });
  });
});
