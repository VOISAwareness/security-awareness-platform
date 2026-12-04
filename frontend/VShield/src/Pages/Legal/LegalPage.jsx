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
// like the landing page's Know More panel
function TitleBand({ crumb, title, tight, summary, meta, onPrint }) {
  return (
    <section className="relative isolate overflow-hidden rounded-[10px] mt-6 px-6 sm:px-12 lg:px-16 py-12 sm:py-16 bg-[#07090e] dark:bg-white text-white dark:text-slate-900 print:bg-white print:text-black print:px-0 print:py-4">
      <div
        aria-hidden="true"
        className="print:hidden pointer-events-none absolute -z-10 w-[640px] h-[640px] -right-[200px] -top-[360px] rounded-full bg-[radial-gradient(closest-side,rgba(230,0,0,0.35),rgba(153,0,153,0.15)_55%,transparent_75%)] dark:bg-[radial-gradient(closest-side,rgba(230,0,0,0.12),rgba(153,0,153,0.06)_55%,transparent_75%)]"
      />
      <nav aria-label="Breadcrumb" className="print:hidden text-[12px] font-semibold text-white/55 dark:text-slate-500 mb-6">
        <Link to="/" className="hover:text-white dark:hover:text-slate-900 no-underline text-inherit">Home</Link>
        <span className="mx-2">/</span>
        <span className="text-white/85 dark:text-slate-700">{crumb}</span>
      </nav>
      <div className="text-[11px] font-black tracking-[0.22em] uppercase text-white/50 dark:text-slate-400 mb-3">
        VOIS Shield · Policies and notices
      </div>
      <h1 className="m-0 text-[40px] sm:text-[56px] lg:text-[64px] font-black tracking-tighter leading-[0.95]">
        {title[0]}
        {tight ? "" : " "}
        <span className={GRADIENT}>{title[1]}</span>
      </h1>
      <p className="mt-5 mb-0 max-w-2xl text-[15px] sm:text-[17px] leading-relaxed text-white/70 dark:text-slate-600 print:text-black">
        {summary}
      </p>
      {(meta || onPrint) && (
        <div className="mt-8 pt-6 border-t border-white/10 dark:border-slate-900/10 flex flex-wrap items-center gap-x-8 gap-y-3 text-[13px] text-white/65 dark:text-slate-600">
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

  const related = LEGAL_ORDER.filter((id) => id !== pageId);

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-10 lg:gap-20 pt-12 sm:pt-16 pb-16">
        <aside className="hidden lg:block print:hidden">
          <div className="sticky top-[82px]">
            <div className="text-[11px] font-black tracking-[0.2em] uppercase text-slate-400 mb-4">Contents</div>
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
                  <span className="tabular-nums text-slate-400 mr-2">{String(i + 1).padStart(2, "0")}</span>
                  {s.title}
                </a>
              ))}
            </nav>
          </div>
        </aside>

        <article className="max-w-[760px]">
          {page.keyPoints && (
            <div className="mb-12 p-6 sm:p-7 rounded-[10px] bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10">
              <div className="text-[11px] font-black tracking-[0.2em] uppercase text-[#E60000] mb-4">Key points</div>
              <ul className="m-0 p-0 list-none grid gap-3 sm:grid-cols-2">
                {page.keyPoints.map((k) => (
                  <li key={k} className="flex gap-3 text-[14px] leading-relaxed text-slate-700 dark:text-slate-200">
                    <ShieldCheck className="w-4 h-4 mt-[3px] shrink-0 text-[#E60000]" />
                    {k}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {page.sections.map((s, i) => (
            <section
              key={s.id}
              id={s.id}
              className={`scroll-mt-[90px] ${i ? "pt-10 mt-10 border-t border-slate-200 dark:border-white/10" : ""}`}
            >
              <div className="text-[12px] font-black tracking-[0.18em] tabular-nums text-[#E60000] mb-2">
                {String(i + 1).padStart(2, "0")}
              </div>
              <h2 className="m-0 mb-5 text-[24px] sm:text-[26px] font-black tracking-tight leading-tight text-slate-900 dark:text-white">
                {s.title}
              </h2>
              {s.body.map((b, j) => (
                <Block key={j} block={b} />
              ))}
            </section>
          ))}

          <p className="mt-12 mb-0 pt-6 border-t border-slate-200 dark:border-white/10 text-[12.5px] text-slate-500 dark:text-slate-400">
            Effective {LEGAL_EFFECTIVE}. Owned by the {LEGAL_OWNER}.
          </p>
        </article>
      </div>

      <section aria-labelledby="related" className="print:hidden pb-16">
        <h2 id="related" className="m-0 mb-5 text-[13px] font-black tracking-[0.2em] uppercase text-slate-400">
          Related policies and notices
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {related.map((id) => (
            <Link
              key={id}
              to={LEGAL_PAGES[id].path}
              className="group flex flex-col justify-between gap-6 p-5 rounded-[10px] bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 hover:border-[#E60000]/40 no-underline transition-colors"
            >
              <div>
                <div className="text-[16px] font-bold text-slate-900 dark:text-white mb-2">{pageName(LEGAL_PAGES[id])}</div>
                <div className="text-[13px] leading-relaxed text-slate-500 dark:text-slate-400 line-clamp-3">
                  {LEGAL_PAGES[id].summary}
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#E60000]">
                Read
                <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </Link>
          ))}
        </div>

        <ContactStrip />
      </section>
    </>
  );
}

function ContactStrip() {
  return (
    <div className="mt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-5 rounded-[10px] border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04]">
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
    <div className="pt-12 sm:pt-16 pb-16 flex flex-col gap-12">
      {SITEMAP_GROUPS.map((g) => (
        <section key={g.title} aria-labelledby={`map-${g.title}`}>
          <h2 id={`map-${g.title}`} className="m-0 mb-4 text-[13px] font-black tracking-[0.2em] uppercase text-slate-400">
            {g.title}
          </h2>
          <ul className="m-0 p-0 list-none rounded-[10px] border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] divide-y divide-slate-200 dark:divide-white/10">
            {g.links.map((l) => {
              const inner = (
                <>
                  <span className="min-w-0">
                    <span className="block text-[16px] font-bold text-slate-900 dark:text-white">{l.label}</span>
                    <span className="block mt-1 text-[13.5px] leading-relaxed text-slate-500 dark:text-slate-400">{l.desc}</span>
                  </span>
                  <ArrowUpRight className="w-4 h-4 shrink-0 text-slate-400 group-hover:text-[#E60000] transition-colors" />
                </>
              );
              const cls = "group flex items-center justify-between gap-6 px-6 py-5 no-underline hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors first:rounded-t-[10px] last:rounded-b-[10px]";
              return (
                <li key={l.label}>
                  {l.href ? (
                    <a href={l.href} className={cls}>{inner}</a>
                  ) : (
                    <Link to={l.to} className={cls}>{inner}</Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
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
