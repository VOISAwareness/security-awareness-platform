import { ShieldCheck } from "lucide-react";
import { Link, useInRouterContext } from "react-router-dom";
import { SUPPORT_EMAIL } from "../appConfig";
import { FOOTER_LINKS } from "./siteFooterLinks";

// The site's footer: one panel that always stands apart from the page,
// dark on the light theme and light on the dark one (the app's `dark` class).
//
// The links are FOOTER_LINKS (siteFooterLinks.js). `active` underlines the
// page being shown (one of the links' ids), for when those pages use it too.

const GRADIENT_TEXT = {
  backgroundImage: "linear-gradient(90deg, #ff2a2a, #c21bc2)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

// a page link: moves within the app when there is a router, else a plain link
function FooterLink({ href, ...rest }) {
  return useInRouterContext() ? <Link to={href} {...rest} /> : <a href={href} {...rest} />;
}

export default function SiteFooter({ active = null, className = "" }) {
  return (
    <footer
      // the oversized name below is sized to the footer's own width (cqw)
      style={{ containerType: "inline-size" }}
      className={`site-footer relative isolate overflow-hidden rounded-[10px] select-none transition-colors duration-500
        bg-[#08080a] text-white
        dark:bg-[#f7f7f9] dark:text-slate-900 dark:shadow-[0_0_0_1px_rgba(255,255,255,0.06)] ${className}`}
    >
      {/* the glow, top right: red on the dark panel, a soft pink on the light one */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -z-10 w-[720px] h-[720px] -right-[220px] -top-[380px] rounded-full
          bg-[radial-gradient(closest-side,rgba(230,0,0,0.40),rgba(153,0,153,0.18)_55%,transparent_75%)]
          dark:bg-[radial-gradient(closest-side,rgba(230,0,0,0.16),rgba(153,0,153,0.08)_55%,transparent_75%)]"
      />

      <div className="px-6 pt-8 sm:px-12 sm:pt-12 lg:px-16 lg:pt-14">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
          <div>
            {/* the same mark as the page header: the shield in its tinted box
                and the VOISShield wordmark */}
            <div className="flex items-center gap-3 mb-5">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#E60000]/20 to-[#990099]/20 flex items-center justify-center border border-[#E60000]/30 shadow-sm">
                <ShieldCheck className="w-5 h-5 text-[#E60000]" />
              </div>
              <span className="text-lg font-bold tracking-tight" aria-label="VOIS Shield">
                <span className="text-white dark:text-slate-900">VOIS</span>
                <span style={GRADIENT_TEXT}>Shield</span>
                <span className="text-white dark:text-slate-900">.</span>
              </span>
            </div>
            <p className="m-0 font-black whitespace-nowrap text-[40px] sm:text-[58px] lg:text-[68px] leading-[0.95] tracking-tighter">
              Think <span style={GRADIENT_TEXT}>twice.</span>
            </p>
          </div>

          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="group inline-flex w-full sm:w-auto items-center justify-between gap-3 rounded-full px-6 py-4 text-[15px] font-bold no-underline transition-colors
              bg-white/[0.06] border border-white/15 text-white hover:bg-white/10
              dark:bg-white dark:border-slate-900/10 dark:text-slate-900 dark:shadow-[0_6px_18px_rgba(15,23,42,0.06)] dark:hover:bg-slate-50"
          >
            Contact us
            <span className="grid place-items-center w-[30px] h-[30px] rounded-full bg-gradient-to-br from-[#E60000] to-[#990099] transition-transform group-hover:translate-x-0.5">
              <svg viewBox="0 0 24 24" className="w-[15px] h-[15px]" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </a>
        </div>

        <nav
          aria-label="Footer"
          className="mt-8 sm:mt-12 py-6 border-t border-white/10 dark:border-slate-900/10
            grid grid-cols-2 gap-x-3 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-9 sm:gap-y-2.5"
        >
          {FOOTER_LINKS.map((link) => {
            const on = link.id === active;
            return (
              <FooterLink
                key={link.id}
                href={link.href}
                aria-current={on ? "page" : undefined}
                className={`relative justify-self-start text-[14.5px] font-semibold no-underline transition-colors hover:text-[#E60000] dark:hover:text-[#E60000]
                  ${on ? "text-white dark:text-slate-900" : "text-white/75 dark:text-slate-600"}`}
              >
                {link.label}
                {on && (
                  <span className="absolute left-0 right-0 -bottom-[7px] h-[2px] rounded bg-gradient-to-r from-[#E60000] to-[#990099]" />
                )}
              </FooterLink>
            );
          })}
        </nav>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between py-5 border-t border-white/10 dark:border-slate-900/10 text-[13px] font-medium text-white/55 dark:text-slate-500">
          <span>© {new Date().getFullYear()} VOIS. All rights reserved.</span>
          <span>
            Powered by AIDA
            <span className="mx-2.5 text-white/30 dark:text-slate-400" aria-hidden="true">|</span>
            VOIS
          </span>
        </div>
      </div>

      {/* the name, oversized, fading into the panel's lower edge */}
      <div
        aria-hidden="true"
        style={{ fontSize: "17.4cqw", marginBottom: "-3.2cqw" }}
        className="site-footer-giant font-black whitespace-nowrap text-center leading-[0.9] tracking-[-0.06em] mt-1"
      >
        VOIS<span className="site-footer-giant-accent">Shield</span>
      </div>
    </footer>
  );
}
