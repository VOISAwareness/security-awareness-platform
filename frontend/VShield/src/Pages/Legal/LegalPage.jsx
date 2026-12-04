import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Home,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";

import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { SUPPORT_EMAIL } from "../../appConfig";
import SiteFooter from "../../GlobalComponents/SiteFooter";
import {
  LEGAL_DRAFT,
  LEGAL_ORDER,
  LEGAL_PAGES,
  LEGAL_UPDATED,
  LEGAL_VERSION,
  SITEMAP,
} from "./legalContent";

// The public pages linked from the footer (the five policies and the
// sitemap), in the landing page's design: its header, a title, the text with
// an "On this page" list beside it, and the site footer.

const GRADIENT = "text-transparent bg-clip-text bg-gradient-to-r from-[#E60000] to-[#990099]";

const readingMinutes = (page) => {
  const words = page.sections
    .flatMap((s) => s.body.flatMap((b) => (b.p ? [b.p] : b.ul || [])))
    .join(" ")
    .split(/\s+/).length;
  return Math.max(1, Math.round(words / 200));
};

function Header() {
  const { isDark, setIsDark } = useUserType();
  return (
    <header className="sticky top-0 z-40 h-[50px] px-6 flex items-center border-b border-black/[0.1] dark:border-white/[0.1] bg-slate-50/85 dark:bg-[#030403]/85 backdrop-blur-md">
      <div className="w-full max-w-[1600px] mx-auto px-6 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-3 no-underline">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#E60000]/20 to-[#990099]/20 flex items-center justify-center border border-[#E60000]/30 shadow-sm">
            <ShieldCheck className="w-5 h-5 text-[#E60000]" />
          </div>
          <span className="text-lg font-bold tracking-tight">
            <span className="text-slate-900 dark:text-white">VOIS</span>
            <span className={GRADIENT}>Shield</span>
            <span className="text-slate-900 dark:text-white">.</span>
          </span>
        </Link>

        <div className="flex items-center gap-5">
          <Link
            to="/"
            className="hidden sm:inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#E60000] dark:hover:text-[#E60000] no-underline transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to home
          </Link>
          <div className="flex items-center bg-black/5 dark:bg-white/5 p-1 rounded-full border border-black/5 dark:border-white/10 relative w-14 h-7">
            <button
              type="button"
              aria-label="Light mode"
              onClick={() => setIsDark(false)}
              className={`flex-1 flex justify-center z-10 transition-colors ${!isDark ? "text-black" : "text-slate-400"}`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Dark mode"
              onClick={() => setIsDark(true)}
              className={`flex-1 flex justify-center z-10 transition-colors ${isDark ? "text-white" : "text-slate-400"}`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
            <div
              className={`absolute w-[calc(50%-4px)] h-[calc(100%-8px)] bg-white dark:bg-[#E60000] rounded-full shadow-sm transition-transform duration-300 ease-out ${isDark ? "translate-x-[calc(100%+4px)]" : "translate-x-0"}`}
            />
          </div>
        </div>
      </div>
    </header>
  );
}

function Hero({ crumb, title, tight, summary, pills }) {
  return (
    <div className="pt-12 sm:pt-16 pb-10 sm:pb-12">
      <nav aria-label="Breadcrumb" className="text-[12px] font-semibold text-slate-500 dark:text-slate-400 mb-5">
        <Link to="/" className="hover:text-[#E60000] no-underline text-inherit">Home</Link>
        <span className="mx-2">/</span>
        <span className="text-slate-900 dark:text-white">{crumb}</span>
      </nav>
      <h1 className="m-0 text-[40px] sm:text-[56px] lg:text-[64px] font-black tracking-tighter leading-[0.95] text-slate-900 dark:text-white">
        {title[0]}
        {tight ? "" : " "}
        <span className={GRADIENT}>{title[1]}</span>
      </h1>
      <p className="mt-5 mb-0 max-w-2xl text-[15px] sm:text-[16px] leading-relaxed text-slate-600 dark:text-slate-400">
        {summary}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        {pills.map((p) => (
          <span
            key={p}
            className="px-3 py-1.5 rounded-full text-[11px] font-semibold border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-600 dark:text-slate-300"
          >
            {p}
          </span>
        ))}
      </div>
    </div>
  );
}

function ContactBox() {
  return (
    <div className="mt-12 flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-[10px] bg-[#07090e] dark:bg-white text-white dark:text-slate-900">
      <div>
        <div className="text-[16px] font-bold">Questions about this page?</div>
        <div className="text-[13px] text-white/60 dark:text-slate-500 mt-1">The AIDA team is happy to help.</div>
      </div>
      <a
        href={`mailto:${SUPPORT_EMAIL}`}
        className="group inline-flex items-center gap-3 pl-5 pr-2 py-2 rounded-full bg-white dark:bg-[#07090e] text-[#07090e] dark:text-white font-bold text-[13px] no-underline self-start sm:self-auto"
      >
        Contact us
        <span className="grid place-items-center w-8 h-8 rounded-full bg-gradient-to-br from-[#E60000] to-[#990099] transition-transform group-hover:translate-x-0.5">
          <ArrowRight className="w-4 h-4 text-white" />
        </span>
      </a>
    </div>
  );
}

function PolicyBody({ pageId, page }) {
  const [current, setCurrent] = useState(page.sections[0]?.id);

  // underline the section being read in "On this page"
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting);
        if (seen.length) setCurrent(seen[0].target.id);
      },
      { rootMargin: "-80px 0px -65% 0px" },
    );
    page.sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [page]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-10 lg:gap-16 pb-16">
      <aside className="hidden lg:block">
        <div className="sticky top-[82px]">
          <div className="text-[11px] font-black tracking-[0.18em] uppercase text-slate-400 mb-4">On this page</div>
          <nav aria-label="On this page" className="flex flex-col border-l border-slate-200 dark:border-white/10">
            {page.sections.map((s, i) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className={`-ml-px pl-4 py-1.5 border-l-2 text-[13px] no-underline transition-colors ${
                  current === s.id
                    ? "border-[#E60000] text-slate-900 dark:text-white font-bold"
                    : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium"
                }`}
              >
                {i + 1}. {s.title}
              </a>
            ))}
          </nav>

          <div className="text-[11px] font-black tracking-[0.18em] uppercase text-slate-400 mt-10 mb-4">Other pages</div>
          <nav aria-label="Other pages" className="flex flex-col gap-2">
            {LEGAL_ORDER.filter((id) => id !== pageId).map((id) => (
              <Link
                key={id}
                to={LEGAL_PAGES[id].path}
                className="text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:text-[#E60000] dark:hover:text-[#E60000] no-underline"
              >
                {LEGAL_PAGES[id].title.join(" ")}
              </Link>
            ))}
          </nav>
        </div>
      </aside>

      <article className="max-w-3xl">
        {LEGAL_DRAFT && (
          <div className="mb-10 px-5 py-4 rounded-[10px] border border-amber-300/70 bg-amber-50 text-amber-900 dark:bg-amber-400/10 dark:border-amber-400/30 dark:text-amber-200 text-[13px] leading-relaxed">
            <b>Draft.</b> This wording is a draft and is pending review by the Legal and Privacy teams.
          </div>
        )}

        {page.sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-[90px] mb-10">
            <h2 className="flex items-center gap-3 m-0 mb-4 text-[22px] sm:text-[24px] font-black tracking-tight text-slate-900 dark:text-white">
              <span className="grid place-items-center w-8 h-8 shrink-0 rounded-lg bg-gradient-to-br from-[#E60000] to-[#990099] text-white text-[13px] font-black">
                {i + 1}
              </span>
              {s.title}
            </h2>
            {s.body.map((b, j) =>
              b.p ? (
                <p key={j} className="m-0 mb-4 text-[15px] leading-[1.75] text-slate-600 dark:text-slate-300">
                  {b.p}
                </p>
              ) : (
                <ul key={j} className="m-0 mb-4 pl-0 list-none flex flex-col gap-2.5">
                  {b.ul.map((li) => (
                    <li key={li} className="flex gap-3 text-[15px] leading-[1.7] text-slate-600 dark:text-slate-300">
                      <span className="mt-[11px] w-1.5 h-1.5 shrink-0 rounded-full bg-[#E60000]" />
                      {li}
                    </li>
                  ))}
                </ul>
              ),
            )}
          </section>
        ))}

        <ContactBox />
      </article>
    </div>
  );
}

const SITEMAP_GROUPS = [
  {
    title: "Start here",
    icon: Home,
    links: [
      { label: "Home", to: "/" },
      { label: "Sign in", to: "/" },
    ],
    note: "After you sign in, the menu shows the pages for your role.",
  },
  {
    title: "Policies",
    icon: FileText,
    links: LEGAL_ORDER.map((id) => ({ label: LEGAL_PAGES[id].title.join(" "), to: LEGAL_PAGES[id].path })),
  },
  {
    title: "Help",
    icon: Mail,
    links: [{ label: "Contact the AIDA team", href: `mailto:${SUPPORT_EMAIL}` }],
    note: "Questions about VOIS Shield or your account.",
  },
];

function SitemapBody() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pb-16">
      {SITEMAP_GROUPS.map((g) => {
        const Icon = g.icon;
        return (
          <div
            key={g.title}
            className="p-6 rounded-[10px] bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10"
          >
            <div className="flex items-center gap-3 mb-5">
              <span className="grid place-items-center w-9 h-9 rounded-lg bg-gradient-to-br from-[#E60000] to-[#990099]">
                <Icon className="w-4 h-4 text-white" />
              </span>
              <h2 className="m-0 text-[18px] font-black tracking-tight text-slate-900 dark:text-white">{g.title}</h2>
            </div>
            <ul className="m-0 p-0 list-none flex flex-col gap-3">
              {g.links.map((l) => (
                <li key={l.label}>
                  {l.href ? (
                    <a href={l.href} className="text-[14px] font-semibold text-slate-700 dark:text-slate-200 hover:text-[#E60000] dark:hover:text-[#E60000] no-underline">
                      {l.label}
                    </a>
                  ) : (
                    <Link to={l.to} className="text-[14px] font-semibold text-slate-700 dark:text-slate-200 hover:text-[#E60000] dark:hover:text-[#E60000] no-underline">
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            {g.note && <p className="mt-5 mb-0 text-[12px] text-slate-500 dark:text-slate-400">{g.note}</p>}
          </div>
        );
      })}
    </div>
  );
}

export default function LegalPage({ pageId }) {
  const isSitemap = pageId === "sitemap";
  const page = isSitemap ? SITEMAP : LEGAL_PAGES[pageId];

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${page.title.join(page.tight ? "" : " ")} · VOIS Shield`;
  }, [page]);

  const pills = isSitemap
    ? ["Public pages", "No sign-in needed"]
    : [`Last updated: ${LEGAL_UPDATED}`, LEGAL_VERSION, `${readingMinutes(page)} min read`];

  return (
    <div className="min-h-screen pb-6 bg-slate-50 dark:bg-[#030403] transition-colors duration-500 font-sans">
      <Header />
      <main className="px-6">
        <div className="w-full max-w-[1600px] mx-auto px-0 sm:px-6">
          <Hero
            crumb={isSitemap ? "Sitemap" : page.title.join(" ")}
            title={page.title}
            tight={page.tight}
            summary={page.summary}
            pills={pills}
          />
          {isSitemap ? <SitemapBody /> : <PolicyBody pageId={pageId} page={page} />}
        </div>
      </main>
      <div className="px-6">
        <SiteFooter active={pageId} className="w-full max-w-[1600px] mx-auto" />
      </div>
    </div>
  );
}
