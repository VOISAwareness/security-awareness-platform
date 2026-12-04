import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Clock,
  Moon,
  Printer,
  ShieldCheck,
  Sun,
} from "lucide-react";

import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { SUPPORT_EMAIL } from "../../appConfig";
import SiteFooter from "../../GlobalComponents/SiteFooter";
import { LEGAL_EFFECTIVE, LEGAL_ORDER, LEGAL_OWNER, LEGAL_PAGES, SITEMAP } from "./legalContent";

// The public pages linked from the footer (the five policies and the
// sitemap), in the landing page's design: its header, a title band, the text
// with a contents list beside it, related pages, and the site footer.

const GRADIENT = "text-transparent bg-clip-text bg-gradient-to-r from-[#E60000] to-[#990099]";

const pageName = (page) => page.title.join(page.tight ? "" : " ");

const readingMinutes = (page) => {
  const text = page.sections
    .flatMap((s) =>
      s.body.flatMap((b) => [b.p, b.h3, ...(b.ul || []), ...(b.table ? b.table.rows.flat() : [])]),
    )
    .filter(Boolean)
    .join(" ");
  return Math.max(1, Math.round(text.split(/\s+/).length / 200));
};

function Header() {
  const { isDark, setIsDark } = useUserType();
  return (
    <header className="print:hidden sticky top-0 z-40 h-[50px] px-6 flex items-center border-b border-black/[0.08] dark:border-white/[0.08] bg-slate-50/85 dark:bg-[#030403]/85 backdrop-blur-md">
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

// The title band: the cards' black on the light theme, white on the dark one,
// like the landing page's Know More panel. It holds everything about the page
// at a glance: title, summary, key points, date, reading time and print.
function TitleBand({ crumb, title, tight, summary, keyPoints, meta, onPrint }) {
  return (
    <section className="relative isolate overflow-hidden rounded-[10px] mt-6 px-6 sm:px-12 lg:px-16 pt-10 sm:pt-12 pb-8 bg-[#07090e] dark:bg-white text-white dark:text-slate-900 print:bg-white print:text-black print:px-0">
      <div
        aria-hidden="true"
        className="print:hidden pointer-events-none absolute -z-10 w-[640px] h-[640px] -right-[200px] -top-[360px] rounded-full bg-[radial-gradient(closest-side,rgba(230,0,0,0.35),rgba(153,0,153,0.15)_55%,transparent_75%)] dark:bg-[radial-gradient(closest-side,rgba(230,0,0,0.12),rgba(153,0,153,0.06)_55%,transparent_75%)]"
      />
      <nav aria-label="Breadcrumb" className="print:hidden text-[12px] font-semibold text-white/55 dark:text-slate-500 mb-6">
        <Link to="/" className="hover:text-white dark:hover:text-slate-900 no-underline text-inherit">Home</Link>
        <span className="mx-2">/</span>
        <span className="text-white/85 dark:text-slate-700">{crumb}</span>
      </nav>

      <div className={`grid gap-10 ${keyPoints ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-16 items-center" : ""}`}>
        <div>
          <h1 className="m-0 text-[40px] sm:text-[56px] lg:text-[64px] font-black tracking-tighter leading-[0.95]">
            {title[0]}
            {tight ? "" : " "}
            <span className={GRADIENT}>{title[1]}</span>
          </h1>
          <p className="mt-5 mb-0 max-w-xl text-[15px] sm:text-[17px] leading-relaxed text-white/70 dark:text-slate-600 print:text-black">
            {summary}
          </p>
        </div>

        {keyPoints && (
          <div>
            <div className="text-[11px] font-black tracking-[0.2em] uppercase text-[#ff3b3b] mb-4">Key points</div>
            <ul className="m-0 p-0 list-none flex flex-col gap-3">
              {keyPoints.map((k) => (
                <li key={k} className="flex gap-3 text-[14px] leading-relaxed text-white/85 dark:text-slate-700 print:text-black">
                  <ShieldCheck className="w-4 h-4 mt-[3px] shrink-0 text-[#ff3b3b]" />
                  {k}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {(meta || onPrint) && (
        <div className="mt-10 pt-5 border-t border-white/10 dark:border-slate-900/10 flex flex-wrap items-center gap-x-8 gap-y-3 text-[13px]">
          {meta?.map(({ icon: Icon, label, value }) => (
            <span key={label} className="inline-flex items-center gap-2">
              <Icon className="w-4 h-4 text-[#ff3b3b]" />
              <span className="text-white/45 dark:text-slate-400">{label}</span>
              <span className="font-semibold text-white dark:text-slate-900 print:text-black">{value}</span>
            </span>
          ))}
          {onPrint && (
            <button
              type="button"
              onClick={onPrint}
              className="print:hidden sm:ml-auto inline-flex items-center gap-2 px-4 py-2 rounded-full border border-white/15 dark:border-slate-900/15 text-white dark:text-slate-900 font-semibold hover:bg-white/10 dark:hover:bg-slate-900/5 transition-colors"
            >
              <Printer className="w-4 h-4" />
              Print or save as PDF
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Block({ block }) {
  if (block.h3) {
    return <h3 className="m-0 mt-6 mb-3 text-[16px] font-bold text-slate-900 dark:text-white">{block.h3}</h3>;
  }
  if (block.ul) {
    return (
      <ul className="m-0 mb-5 pl-0 list-none flex flex-col gap-2.5">
        {block.ul.map((li) => (
          <li key={li} className="flex gap-3 text-[15.5px] leading-[1.75] text-slate-600 dark:text-slate-300">
            <span className="mt-[12px] w-[5px] h-[5px] shrink-0 rounded-full bg-[#E60000]" />
            {li}
          </li>
        ))}
      </ul>
    );
  }
  if (block.table) {
    return (
      <div className="mb-5 overflow-x-auto rounded-[10px] border border-slate-200 dark:border-white/10">
        <table className="w-full border-collapse text-left text-[14px]">
          <thead className="bg-slate-100/80 dark:bg-white/[0.04]">
            <tr>
              {block.table.head.map((h) => (
                <th key={h} scope="col" className="px-4 py-3 text-[11px] font-black tracking-[0.12em] uppercase text-slate-500 dark:text-slate-400">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.table.rows.map((row) => (
              <tr key={row[0]} className="border-t border-slate-200 dark:border-white/10 align-top">
                {row.map((cell, i) => (
                  <td
                    key={i}
                    className={`px-4 py-3.5 leading-relaxed ${i === 0 ? "font-semibold text-slate-900 dark:text-white whitespace-nowrap" : "text-slate-600 dark:text-slate-300"}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <p className="m-0 mb-5 text-[15.5px] leading-[1.8] text-slate-600 dark:text-slate-300">{block.p}</p>;
}

function PolicyBody({ pageId, page }) {
  const [current, setCurrent] = useState(page.sections[0]?.id);

  // mark the section being read in the contents list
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

  const label = "text-[11px] font-black tracking-[0.2em] uppercase text-slate-400 mb-4";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-10 lg:gap-20 pt-12 sm:pt-16 pb-16">
      {/* one quiet column for finding your way: this page, then the others */}
      <aside className="hidden lg:block print:hidden">
        <div className="sticky top-[82px]">
          <div className={label}>Contents</div>
          <nav aria-label="Contents" className="flex flex-col border-l border-slate-200 dark:border-white/10">
            {page.sections.map((s, i) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className={`-ml-px pl-4 py-1.5 border-l-2 text-[13px] leading-snug no-underline transition-colors ${
                  current === s.id
                    ? "border-[#E60000] text-slate-900 dark:text-white font-semibold"
                    : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <span className="tabular-nums text-slate-400 mr-2">{i + 1}.</span>
                {s.title}
              </a>
            ))}
          </nav>

          <div className={`${label} mt-10`}>Other policies</div>
          <nav aria-label="Other policies" className="flex flex-col gap-2.5">
            {LEGAL_ORDER.filter((id) => id !== pageId).map((id) => (
              <Link
                key={id}
                to={LEGAL_PAGES[id].path}
                className="group inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 dark:text-slate-300 hover:text-[#E60000] dark:hover:text-[#E60000] no-underline"
              >
                {pageName(LEGAL_PAGES[id])}
                <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
              </Link>
            ))}
          </nav>
        </div>
      </aside>

      <article className="max-w-[760px]">
        {page.sections.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-[90px] mb-12 last:mb-0">
            <h2 className="flex items-baseline gap-3 m-0 mb-4 text-[22px] sm:text-[24px] font-black tracking-tight leading-tight text-slate-900 dark:text-white">
              <span className="text-[15px] font-black tabular-nums text-[#E60000]">{i + 1}.</span>
              {s.title}
            </h2>
            {s.body.map((b, j) => (
              <Block key={j} block={b} />
            ))}
          </section>
        ))}

        <div className="print:hidden">
          <ContactStrip />
        </div>
      </article>
    </div>
  );
}

function ContactStrip() {
  return (
    <div className="mt-16 flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-5 rounded-[10px] border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04]">
      <div>
        <div className="text-[15px] font-bold text-slate-900 dark:text-white">Questions about this page?</div>
        <div className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">Contact the AIDA team, who look after VOIS Shield.</div>
      </div>
      <a
        href={`mailto:${SUPPORT_EMAIL}`}
        className="group inline-flex items-center gap-3 pl-5 pr-2 py-2 rounded-full bg-[#07090e] dark:bg-white text-white dark:text-[#07090e] font-bold text-[13px] no-underline self-start sm:self-auto"
      >
        Contact us
        <span className="grid place-items-center w-8 h-8 rounded-full bg-gradient-to-br from-[#E60000] to-[#990099] transition-transform group-hover:translate-x-0.5">
          <ArrowRight className="w-4 h-4 text-white" />
        </span>
      </a>
    </div>
  );
}

const SITEMAP_GROUPS = [
  {
    title: "General",
    links: [
      { label: "Home", to: "/", desc: "The VOIS Shield home page." },
      { label: "Sign in", to: "/", desc: "Sign in with your VOIS account. The menu then shows the pages for your role." },
    ],
  },
  {
    title: "Policies and notices",
    links: LEGAL_ORDER.map((id) => ({
      label: pageName(LEGAL_PAGES[id]),
      to: LEGAL_PAGES[id].path,
      desc: LEGAL_PAGES[id].summary,
    })),
  },
  {
    title: "Support",
    links: [
      { label: "Contact the AIDA team", href: `mailto:${SUPPORT_EMAIL}`, desc: "Questions about VOIS Shield or your account." },
    ],
  },
];

function SitemapBody() {
  return (
    <div className="pt-12 sm:pt-16 pb-16">
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1.4fr_1fr] rounded-[10px] border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-white/10">
        {SITEMAP_GROUPS.map((g) => (
          <section key={g.title} aria-labelledby={`map-${g.title}`} className="p-6 sm:p-8">
            <h2 id={`map-${g.title}`} className="m-0 mb-6 text-[11px] font-black tracking-[0.2em] uppercase text-slate-400">
              {g.title}
            </h2>
            <ul className="m-0 p-0 list-none flex flex-col gap-5">
              {g.links.map((l) => {
                const inner = (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-[15px] font-bold text-slate-900 dark:text-white group-hover:text-[#E60000] transition-colors">
                      {l.label}
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#E60000]" />
                    </span>
                    <span className="block mt-1 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">{l.desc}</span>
                  </>
                );
                return (
                  <li key={l.label}>
                    {l.href ? (
                      <a href={l.href} className="group block no-underline">{inner}</a>
                    ) : (
                      <Link to={l.to} className="group block no-underline">{inner}</Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export default function LegalPage({ pageId }) {
  const isSitemap = pageId === "sitemap";
  const page = isSitemap ? SITEMAP : LEGAL_PAGES[pageId];

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = `${pageName(page)} · VOIS Shield`;
  }, [page]);

  const meta = isSitemap
    ? null
    : [
        { icon: CalendarDays, label: "Effective", value: LEGAL_EFFECTIVE },
        { icon: Clock, label: "Reading time", value: `${readingMinutes(page)} min` },
        { icon: ShieldCheck, label: "Owner", value: LEGAL_OWNER },
      ];

  return (
    <div className="min-h-screen pb-6 bg-slate-50 dark:bg-[#030403] transition-colors duration-500 font-sans print:bg-white">
      <Header />
      <main className="px-6">
        <div className="w-full max-w-[1600px] mx-auto">
          <TitleBand
            crumb={pageName(page)}
            title={page.title}
            tight={page.tight}
            summary={page.summary}
            keyPoints={page.keyPoints}
            meta={meta}
            onPrint={isSitemap ? null : () => window.print()}
          />
          <div className="px-0 sm:px-6">
            {isSitemap ? <SitemapBody /> : <PolicyBody pageId={pageId} page={page} />}
          </div>
        </div>
      </main>
      <div className="px-6 print:hidden">
        <SiteFooter active={pageId} className="w-full max-w-[1600px] mx-auto" />
      </div>
    </div>
  );
}
