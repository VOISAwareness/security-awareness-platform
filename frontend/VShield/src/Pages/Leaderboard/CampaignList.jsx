import { useState } from 'react';
import { Building2, Search } from 'lucide-react';

// Small caps label used above the list (size is set where it's used: 9px or 8.5px).
const EYEBROW = 'font-extrabold uppercase tracking-[0.1em] text-[color:var(--muted)]';

// The two colour treatments of a picked row. Each value is a full class name,
// because Tailwind can only see class names written out in full in the source.
//   camp    : Campaign Wise Leaderboard (indigo)
//   reports : The Big Picture (teal; its edge is lighter in dark mode)
const TONES = {
  camp: {
    fill: 'bg-[color:var(--cap-camp)]',
    edgeLight: 'border-[#818CF8]',
    edgeDark: 'border-[#818CF8]',
    glow: 'shadow-[0_4px_12px_rgba(129,140,248,0.18)]',
  },
  reports: {
    fill: 'bg-[color:var(--cap-reports)]',
    edgeLight: 'border-[#14B8A6]',
    edgeDark: 'border-[#5EEAD4]',
    glow: 'shadow-[0_4px_12px_rgba(20,184,166,0.18)]',
  },
};

// A picked row on a dark page is white, so it flips the text, muted and track
// colours back to the light theme's ink. Tailwind sets the CSS variables directly.
const PICKED_DARK_INK = '[--text:#0F172A] [--muted:#475569] [--track:rgba(15,23,42,0.08)]';

/**
 * A searchable list of campaigns for the rail. `meta(c)` is the second line;
 * with `org`, an Organisation row comes first.
 *
 * `tone` is 'camp' or 'reports' (it replaces the old `tint` object, whose
 * colours were passed in as run-time values that classes can't carry).
 */
export function CampaignList({ campaigns, selected, onSelect, meta, isDark, tone = 'camp', org, label }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? campaigns.filter((c) => c.name.toLowerCase().includes(q) || c.type.toLowerCase().includes(q)) : campaigns;
  const t = TONES[tone] || TONES.camp;

  // Border, fill and shadow of a row, picked or not.
  const pick = (sel) => (sel
    ? `border-[1.5px] ${isDark ? `${t.edgeDark} bg-white ${PICKED_DARK_INK}` : `${t.edgeLight} ${t.fill}`} ${t.glow}`
    : 'border border-[color:var(--hair)] bg-[color:var(--rail)] shadow-none');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-1 pb-1.5 pt-0.5">
        <span className={`${EYEBROW} text-[9px]`}>{label}</span>
      </div>
      <label className="relative mb-2 mr-1 block shrink-0">
        <span className="sr-only">Search campaigns</span>
        <Search size={13} strokeWidth={2.4} aria-hidden className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[color:var(--muted)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${campaigns.length} campaigns`}
          className="box-border h-8 w-full rounded-[10px] border border-[color:var(--hair)] bg-[color:var(--rail)] py-0 pl-[30px] pr-[10px] text-[10.5px] font-semibold text-[color:var(--text)] outline-none"
        />
      </label>
      <div className="lb-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain pb-3 pr-1">
        {org && !q && (
          <button
            type="button"
            onClick={() => onSelect('org')}
            aria-pressed={selected === 'org'}
            className={`flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-3 py-[9px] text-left text-[color:var(--text)] ${pick(selected === 'org')}`}
          >
            <span aria-hidden className="grid h-[26px] w-[26px] place-items-center rounded-lg bg-[color:var(--track)] text-[color:var(--text)]"><Building2 size={14} strokeWidth={2.4} /></span>
            <span className="min-w-0">
              <span className="block text-[11.5px] font-extrabold">{org.title}</span>
              <span className="block text-[9.5px] font-semibold text-[color:var(--muted)]">{org.sub}</span>
            </span>
          </button>
        )}
        {org && !q && <div className={`${EYEBROW} px-1 pb-0 pt-1.5 text-[8.5px]`}>{org.listLabel}</div>}
        {shown.map((c) => {
          const sel = c.id === selected;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelect(c.id)}
              aria-pressed={sel}
              className={`shrink-0 cursor-pointer rounded-xl px-3 py-2 text-left text-[color:var(--text)] ${pick(sel)}`}
            >
              <span className="flex items-center gap-2">
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#16A34A]" />
                <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-extrabold leading-[1.25]">{c.name}</span>
              </span>
              <span className="mt-[3px] block overflow-hidden text-ellipsis whitespace-nowrap pl-[14px] text-[9.5px] font-semibold text-[color:var(--muted)]">{meta(c)}</span>
            </button>
          );
        })}
        {!shown.length && <div className="px-1 py-[10px] text-[10px] font-semibold text-[color:var(--muted)]">No campaign matches “{query}”.</div>}
      </div>
    </div>
  );
}
