import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Building2, CalendarDays, Check, ChevronDown, ChevronRight, Copy, Download, FileSpreadsheet, FileText, LayoutGrid, Minus, Users } from 'lucide-react';

import { breakdown, count, findings, share, story } from '../../services/bigPictureFindings';
import { departmentsBook, findingBook, peopleBook, reportBook } from '../../services/bigPictureExport';
import { departmentsShown, peopleFiltered, verdict } from '../../services/bigPictureViews';
import { downloadXlsx, xlsxName } from '../../services/xlsx';
import { allPicturePeople } from '../../services/bigPictureData';
import { progress } from '../../services/bigPictureTrend';
import { FindingDetail } from './BigPictureDetail';
import { DepartmentPeople, DepartmentTable, PeopleTable } from './BigPictureTables';
import { REPORT_INK } from './reportInk';
import { TONE_ART, TONE_TINT, VERDICT_ART } from './bigPictureArt';

// The Big Picture: the leaderboard's reporting view for leaders and admins.
//
// It reports what the board shows; it never says what to do. It reads as a
// story, top to bottom and then left to right:
//   - along the top, the Security Pulse (the Campaign Pulse for one
//     campaign): are people improving through the phishing simulations?
//     The verdict, then per person, in the app's own terms: Avg Points
//     (and from what), Report Points earned and Hook Points lost;
//   - needs attention, going well, what could happen next: three findings
//     at most in each, every one a number, a line and where it sits.
// A finding opens to its detail: by department, and (admins) who exactly.
// People and Departments list everyone one by one. Their tabs, and the one
// Export menu (what you are looking at, the full report, a summary to
// paste), sit in the top-right corner, so the base is all story.
//
// Colours: teal for better, red for worse, checked for colour-blind
// separation on both themes; every arrow has its number beside it and every
// tone its own clay icon and word, never colour alone.

// Small caps label (colour added where used) and the small grey line
const EYEBROW = 'text-[8.5px] font-extrabold uppercase tracking-[0.1em] text-[color:var(--muted)]';
const SMALL = 'text-[9.5px] font-semibold text-[color:var(--muted)]';
const SMALL_LG = 'text-[10.5px] font-semibold text-[color:var(--muted)]'; // `small` at 10.5px

// Verdict word and the colour of its clay tile (full class names, one per verdict)
const VERDICT = {
  improving: { word: 'Improving', tile: 'bg-[#D0FBDF]' },
  steady: { word: 'Steady', tile: 'bg-[#F3E7FD]' },
  slipping: { word: 'Declining', tile: 'bg-[#FBD3D3]' },
};
const whole = (n) => Math.round(n).toLocaleString('en-US');
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${whole(Math.abs(n))}`;

// Along the top: one slim strip answering the first question, are people
// improving through the phishing simulations? The verdict with its clay
// trend, then the numbers behind it, per person, named as the rest of the
// app names them (Report Rate, Hook Rate): Avg Points now (and before),
// Report Points earned by reporting, Hook Points lost to clicks and
// details given away. Over the organisation's period (30, 60 or 90 days);
// from one campaign for it.
function ProgressStrip({ r, campaign, ink, isDark }) {
  const p = progress(r, { campaign });
  const { word, tile } = VERDICT[p.word];
  const Arrow = p.word === 'improving' ? ArrowUpRight : p.word === 'slipping' ? ArrowDownRight : Minus;
  const arrow = p.word === 'improving' ? ink.good : p.word === 'slipping' ? ink.bad : 'var(--muted)';
  const cells = [
    { id: 'average', label: 'Avg Points', value: whole(p.to), sub: `from ${whole(p.from)}`, hint: 'Average points per person, now and at the start' },
    { id: 'earned', label: 'Report Points', value: `+${whole(p.earned)}`, sub: 'pts each', Icon: ArrowUpRight, color: ink.good, hint: 'Points earned per person by reporting phishing emails' },
    { id: 'lost', label: 'Hook Points', value: `−${whole(p.lost)}`, sub: 'pts each', Icon: ArrowDownRight, color: ink.bad, hint: 'Points lost per person to clicks and details given away' },
  ];
  return (
    <div data-bp-progress={p.word} className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.45fr)_repeat(3,minmax(0,1fr))] items-center rounded-[14px] bg-[color:var(--plate)]">
      <div className="flex min-w-0 items-center gap-3 py-0 pl-3 pr-4">
        <span aria-hidden className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${tile}`}>
          <img src={VERDICT_ART[p.word]} alt="" width={26} height={26} />
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-1">
          <span className="vs-rank whitespace-nowrap text-[20px] font-medium leading-[1.05] tracking-[-0.02em] text-[color:var(--text)]">{word}</span>
          <span className={`inline-flex h-5 items-center gap-[3px] whitespace-nowrap rounded-full px-2 text-[9.5px] font-bold text-[color:var(--text)] ${isDark ? 'bg-white/[0.08]' : 'bg-white'}`}>
            <Arrow size={11} strokeWidth={3} color={arrow} aria-hidden />{signed(p.change)} pts each
          </span>
        </span>
      </div>
      {cells.map((c) => (
        <div key={c.id} data-bp-progress-cell={c.id} title={c.hint} className="min-w-0 border-l border-[color:var(--hair)] px-4 py-0.5">
          <div className={`${EYEBROW} overflow-hidden text-ellipsis whitespace-nowrap`}>{c.label}</div>
          <div className="mt-[5px] flex items-baseline gap-[5px] whitespace-nowrap">
            {c.Icon && <c.Icon size={12} strokeWidth={3} color={c.color} aria-hidden className="self-center" />}
            <span className="vs-rank text-[18px] font-medium leading-none tracking-[-0.02em] text-[color:var(--text)]">{c.value}</span>
            <span className={`${SMALL} overflow-hidden text-ellipsis`}>{c.sub}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

// The three parts of the story, in reading order.
const CHAPTER_OF = { bad: 'Needs attention', good: 'Going well', watch: 'What could happen next' };
const CHAPTERS = [
  { id: 'wrong', title: 'Needs attention', sub: (when) => `What went wrong ${when}`, tone: 'bad' },
  { id: 'right', title: 'Going well', sub: (when) => `What went right ${when}`, tone: 'good' },
  { id: 'next', title: 'What could happen next', sub: () => 'If everyone gets one more email', tone: 'watch' },
];

// One finding: its number and one line. The whole item opens its detail,
// where the rest (how many, where) is.
function Item({ f, onOpen }) {
  const Tag = f.link ? 'button' : 'div';
  return (
    <Tag
      {...(f.link ? { type: 'button', onClick: onOpen, 'aria-label': `${f.value} ${f.unit} ${f.headline}. ${f.sub}. See the detail` } : null)}
      data-bp-finding={f.id}
      className={`${f.link ? 'bp-finding cursor-pointer' : 'cursor-default'} relative -mx-3 box-border flex min-h-0 w-[calc(100%+24px)] flex-col justify-center gap-1.5 rounded-xl bg-transparent py-0 pl-3 pr-[34px] text-left text-[color:var(--text)]`}
    >
      <span className="flex items-baseline gap-[5px]">
        {/* `!` so this font beats the `.vs-rank` rule, as the old inline style did */}
        <span className="vs-rank text-[26px] font-extrabold leading-none tracking-[-0.02em] ![font-family:Outfit,sans-serif]">{f.value}</span>
        {f.unit && <span className={`${SMALL} !font-extrabold`}>{f.unit}</span>}
      </span>
      <span className="text-[12px] font-extrabold leading-[1.3]">{f.headline}</span>
      {f.link && <ChevronRight className="bp-go absolute right-[10px] top-1/2 -translate-y-1/2 text-[color:var(--muted)]" size={16} strokeWidth={2.4} aria-hidden />}
    </Tag>
  );
}

// One part of the story: a slim tinted header with its clay icon and title,
// then its findings.
function Chapter({ c, items, when, isDark, onOpen }) {
  const t = (isDark ? TONE_TINT.dark : TONE_TINT.light)[c.tone];
  return (
    <section aria-label={c.title} data-bp-chapter={c.id} className="flex min-h-0 min-w-0 flex-col">
      {/* DATA-DRIVEN: the header's wash and edge come from TONE_TINT (./bigPictureArt) */}
      <header className="box-border flex h-[46px] shrink-0 items-center gap-[10px] rounded-xl border px-3 py-0" style={{ background: t.wash, borderColor: t.edge }}>
        <img src={TONE_ART[c.tone]} alt="" width={24} height={24} className="shrink-0" />
        <span className="min-w-0">
          <span className="block overflow-hidden text-ellipsis whitespace-nowrap text-[12px] font-extrabold tracking-[-0.005em] text-[color:var(--text)]">{c.title}</span>
          <span className={`${SMALL} mt-px block`}>{c.sub(when)}</span>
        </span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col px-1 pb-0 pt-1.5">
        {items.length
          ? items.map((f, i) => (
            <div key={f.id} className={`flex h-[33.333%] min-h-0 flex-none items-stretch ${i ? 'border-t border-[color:var(--hair)]' : ''}`}>
              <Item f={f} onOpen={() => onOpen(f)} />
            </div>
          ))
          : <p className={`${SMALL_LG} mx-0 mb-0 mt-[14px]`}>Nothing stands out here.</p>}
      </div>
    </section>
  );
}

/** The picture as plain text, for "Copy a short summary". */
function summaryText(r, title, campaign) {
  const v = verdict(r);
  const p = progress(r, { campaign });
  return [
    title,
    `${campaign ? 'From this campaign' : `Over the last ${r.basis.days} days`}: ${VERDICT[p.word].word.toLowerCase()}, ${signed(p.change)} points per person.`,
    `${campaign ? 'In this campaign' : `In the last ${r.basis.days} days`}: ${share(r.moved.climbed, r.basis.people)} moved up a level, ${share(r.moved.slipped, r.basis.people)} down (${VERDICT[v.word].word.toLowerCase()}).`,
    '',
    'What stands out:',
    ...findings(r, { campaign }).map((f) => `- ${f.value}${f.unit ? ` ${f.unit}` : ''} ${f.headline} (${f.sub}).`),
  ].join('\n');
}

// The organisation's period: a month, two months or a quarter, chosen on
// the top row beside the Security Pulse it sets. The pulse, the story, the
// lists and the exports all read the window chosen here.
const PERIODS = [
  { days: 30, title: 'Monthly' },
  { days: 60, title: 'Every two months' },
  { days: 90, title: 'Quarterly' },
];
function PeriodPicker({ days, onDays }) {
  return (
    <div role="radiogroup" aria-label="Period" data-bp-period className="inline-flex shrink-0 items-center gap-0.5 rounded-[10px] bg-[color:var(--track)] p-0.5">
      <CalendarDays size={12} strokeWidth={2.4} aria-hidden className="my-0 ml-1.5 mr-1 text-[color:var(--muted)]" />
      {PERIODS.map((p) => {
        const on = p.days === days;
        return (
          <button
            key={p.days}
            type="button"
            role="radio"
            aria-checked={on}
            data-bp-days={p.days}
            title={`${p.title}: the last ${p.days} days`}
            onClick={() => onDays(p.days)}
            className={`h-[26px] whitespace-nowrap rounded-lg border-0 px-[10px] text-[10.5px] font-extrabold ${on ? 'cursor-default bg-[color:var(--base)] text-[color:var(--text)] shadow-[0_1px_3px_rgba(15,23,42,0.12)]' : 'cursor-pointer bg-transparent text-[color:var(--muted)] shadow-none'}`}
          >
            {p.days} days
          </button>
        );
      })}
    </div>
  );
}

/**
 * The one Export button: a short menu of at most three lines. What you are
 * looking at first, then the full report, then a summary to paste. `items`
 * are { id, label, meta, Icon, run, doneLabel, apart }.
 */
export function ExportMenu({ items, picked = 0 }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(null); // the item just run, for a moment
  const box = useRef(null);
  const first = useRef(null);
  // closing also drops a pending "Downloaded", so its timer can't close the menu once reopened
  const close = () => { setOpen(false); setDone(null); };
  useEffect(() => {
    if (!open) return undefined;
    first.current?.focus();
    const onDown = (e) => { if (!box.current?.contains(e.target)) { setOpen(false); setDone(null); } };
    // in the capture phase, so Escape closes the menu and nothing else
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); setDone(null); } };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [open]);
  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => { setDone(null); setOpen(false); }, 900);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <div ref={box} className="relative">
      <button type="button" data-bp-export onClick={() => (open ? close() : setOpen(true))} aria-haspopup="menu" aria-expanded={open} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-[color:var(--ink)] py-0 pl-3 pr-[10px] text-[10.5px] font-extrabold text-[color:var(--ink-on)]">
        <Download size={13} strokeWidth={2.6} aria-hidden /> Export
        {picked > 0 && <span data-bp-export-count aria-label={`${picked} selected`} title={`${picked} selected: Export takes them`} className="box-border inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[color:var(--bp-accent)] px-[5px] text-[9.5px] font-black tabular-nums text-[color:var(--ink-on)]">{count(picked)}</span>}
        <ChevronDown size={13} strokeWidth={2.6} aria-hidden className={`[transition:transform_.15s_ease] ${open ? 'rotate-180' : 'rotate-0'}`} />
      </button>
      {open && (
        <div role="menu" aria-label="Export" data-bp-export-menu className="absolute right-0 top-[34px] z-30 w-[268px] rounded-xl border border-[color:var(--hair)] bg-[color:var(--base)] p-[5px] shadow-[0_16px_36px_rgba(15,23,42,0.16)]">
          {items.map((it, i) => {
            const Icon = done === it.id ? Check : it.Icon || FileSpreadsheet;
            return (
              <button
                key={it.id}
                ref={i === 0 ? first : undefined}
                type="button"
                role="menuitem"
                data-bp-export-item={it.id}
                className={`bp-row flex h-[34px] w-full cursor-pointer items-center gap-[10px] bg-transparent px-[10px] text-left text-[color:var(--text)] ${it.apart ? 'mt-[5px] rounded-[0_0_8px_8px] border-t border-[color:var(--hair)]' : 'mt-0 rounded-lg'}`}
                onClick={() => { it.run(); setDone(it.id); }}
              >
                <Icon size={14} strokeWidth={2.4} aria-hidden className="shrink-0 text-[color:var(--muted)]" />
                <span className="flex-1 shrink-0 whitespace-nowrap text-[11px] font-extrabold">{done === it.id ? it.doneLabel || 'Downloaded' : it.label}</span>
                {it.meta && <span className={`${SMALL} min-w-0 max-w-[140px] shrink overflow-hidden text-ellipsis whitespace-nowrap`}>{it.meta}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * The Big Picture, in the board's L shape: a colour tile top left naming what
 * it covers; along the arm, a title with the tabs (Overview, People,
 * Departments) and the Export menu in its corner, and under them a strip
 * saying whether people are improving; below, the story in three parts.
 */
export function BigPictureSheet({ r, source, campaign, isDark, canSeePeople, shell, onDays, opening = null }) {
  const ink = isDark ? REPORT_INK.dark : REPORT_INK.light;
  const { FILLET } = shell; // the other shell sizes are classes below (see the notes at the top)
  const scopeKey = campaign ? campaign.id : 'org';
  const fresh = () => ({
    scope: scopeKey,
    tab: 'overview',
    detail: null, // the finding opened, by id
    detailView: { dept: null, q: '', page: 0, deptQ: '', deptPage: 0 },
    people: { show: 'all', dept: 'all', level: 'all', q: '', sort: { key: 'points', dir: 'asc' }, page: 0 },
    picked: new Map(), // the people ticked for export: key -> their row (they may be on other pages)
    depts: { sort: { key: 'perPerson', dir: 'asc' }, q: '', page: 0, open: null, openView: { q: '', page: 0 } },
    deptPicked: new Set(),
  });
  // opened from Insights ("See the people"): straight to People, narrowed
  // to its department and campaign type (`opening`)
  const [kept, setState] = useState(() => {
    const s = fresh();
    if (!opening || campaign || !canSeePeople) return s;
    return { ...s, tab: opening.tab || 'people', people: { ...s.people, ...opening.people } };
  });
  const state = kept.scope === scopeKey ? kept : fresh(); // a new scope starts afresh
  const { tab } = state;
  const set = (patch) => setState({ ...state, ...patch });
  // how many people the People list shows with its filters (it reads them a page at a time)
  const [peopleTotal, setPeopleTotal] = useState(null);

  const openDept = (name) => set({ depts: { ...state.depts, open: name, openView: { q: '', page: 0 } } });
  const closeDept = () => set({ depts: { ...state.depts, open: null } });
  const openFinding = (f) => set({ detail: f.id, detailView: { dept: f.link?.dept || null, q: '', page: 0, deptQ: '', deptPage: 0 } });

  const parts = story(r, { campaign: Boolean(campaign) });
  const days = r.basis.days; // the organisation's period; null for a campaign
  const when = campaign ? 'in this campaign' : `in the last ${days} days`;
  const opened = state.detail ? [...parts.wrong, ...parts.right, ...parts.next].find((f) => f.id === state.detail) : null;
  const deptOpen = tab === 'departments' && canSeePeople && state.depts.open && r.departments.some((d) => d.name === state.depts.open) ? state.depts.open : null;
  const title = campaign ? `The big picture: ${campaign.name}` : `The big picture: the organisation, last ${days} days`;
  const scopeName = campaign ? campaign.name : 'organisation';
  const scopeTitle = campaign ? campaign.name : 'The organisation';
  const file = (...what) => xlsxName('big picture', scopeName, ...what);
  // the sheet's tokens, set as CSS variables by arbitrary-property classes
  const tokens = isDark
    ? '[--bp-accent:#5EEAD4] [--bp-soft:rgba(94,234,212,0.14)] [--bp-ink:#5EEAD4]'
    : '[--bp-accent:#0F766E] [--bp-soft:#D5F5F0] [--bp-ink:#0F766E]';
  const TABS = [
    { id: 'overview', label: 'Overview', Icon: LayoutGrid },
    ...(canSeePeople ? [{ id: 'people', label: 'People', Icon: Users, count: r.peopleCount }] : []),
    { id: 'departments', label: 'Departments', Icon: Building2, count: r.departments.length },
  ];

  // The Export menu: what you are looking at (a finding, the people or
  // departments shown, or those ticked), then the full report, then a summary.
  const here = [];
  // (the people in an export are read from the server, every page of them)
  if (tab === 'overview' && opened) {
    const b = breakdown(r, opened);
    // the department shown: the one picked, or a team finding's own team
    const narrowed = state.detailView.dept || opened.link?.dept || null;
    const inDept = narrowed ? b.departments.find((d) => d.name === narrowed) : null;
    const n = narrowed ? (b.kind === 'count' ? inDept?.value : inDept?.size) ?? 0 : b.count;
    const howMany = canSeePeople ? `${count(n)} ${n === 1 ? 'person' : 'people'}` : `${b.departments.length} depts`;
    const query = { finding: opened.id, view: { dept: narrowed, q: state.detailView.q } };
    here.push({ id: 'finding', Icon: FileSpreadsheet, label: 'This finding', meta: narrowed ? `${narrowed} · ${howMany}` : howMany, run: async () => downloadXlsx(file(opened.headline, narrowed), findingBook(opened, b, canSeePeople ? await allPicturePeople(source, query) : null, { scope: scopeTitle, chapter: CHAPTER_OF[opened.tone], dept: narrowed })) });
  }
  if (tab === 'people' && canSeePeople) {
    const ticked = state.picked.size > 0;
    const shown = peopleTotal ?? r.peopleCount;
    const what = ticked ? 'Selected people' : peopleFiltered(state.people) ? 'People shown with your filters' : 'Everyone';
    const listOf = async () => (ticked ? [...state.picked.values()] : allPicturePeople(source, { view: state.people }));
    here.push({ id: ticked ? 'people-selected' : 'people-shown', Icon: Users, label: ticked ? 'Selected people' : peopleFiltered(state.people) ? 'People shown' : 'Everyone', meta: count(ticked ? state.picked.size : shown), run: async () => downloadXlsx(file(ticked ? 'selected people' : 'people'), peopleBook(await listOf(), { scope: scopeTitle, what })) });
  }
  if (deptOpen) {
    const view = { show: 'all', dept: deptOpen, level: 'all', q: state.depts.openView.q, sort: { key: 'points', dir: 'asc' } };
    const size = r.departments.find((d) => d.name === deptOpen)?.people ?? 0;
    here.push({ id: 'department-people', Icon: Users, label: 'This department', meta: state.depts.openView.q.trim() ? deptOpen : `${deptOpen} · ${count(size)}`, run: async () => downloadXlsx(file(deptOpen, 'people'), peopleBook(await allPicturePeople(source, { view }), { scope: scopeTitle, what: state.depts.openView.q.trim() ? `People in ${deptOpen} matching your search` : `People in ${deptOpen}` })) });
  }
  if (tab === 'departments' && !deptOpen) {
    const ticked = state.deptPicked.size > 0;
    const list = ticked ? r.departments.filter((d) => state.deptPicked.has(d.name)) : departmentsShown(r, state.depts);
    here.push({ id: ticked ? 'departments-selected' : 'departments-shown', Icon: Building2, label: ticked ? 'Selected departments' : state.depts.q.trim() ? 'Departments shown' : 'All departments', meta: count(list.length), run: () => downloadXlsx(file(ticked ? 'selected departments' : 'departments'), departmentsBook(list, { scope: scopeTitle, what: ticked ? 'Selected departments' : state.depts.q.trim() ? 'Departments shown with your search' : 'All departments' })) });
  }
  const exportItems = [
    ...here,
    { id: 'report', Icon: FileText, label: 'Full report', meta: 'Excel', run: async () => downloadXlsx(file('report'), reportBook({ ...r, people: canSeePeople ? await allPicturePeople(source, { view: {} }) : [] }, { title: `The Big Picture · ${scopeTitle}`, scope: campaign ? `${campaign.name} · started ${campaign.started}` : `The organisation · last ${days} days`, withPeople: canSeePeople, campaign })) },
    { id: 'copy', Icon: Copy, label: 'Copy a summary', doneLabel: 'Copied', apart: true, run: () => navigator.clipboard?.writeText(summaryText(r, title, Boolean(campaign))).catch(() => {}) },
  ];

  // The top-right corner: the tabs, and Export beside them. Inside a finding
  // or an opened department the tabs step aside: the back button leads out.
  const inFinding = (tab === 'overview' && Boolean(opened)) || Boolean(deptOpen);
  const toolbar = (
    <div className="ml-auto flex shrink-0 items-center gap-2">
      {!inFinding && <div role="tablist" aria-label="The big picture" className="flex items-center gap-0.5 rounded-[10px] bg-[color:var(--track)] p-0.5">
        {TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              data-bp-tab={t.id}
              onClick={() => set({ tab: t.id, detail: null })}
              className={`inline-flex h-[26px] cursor-pointer items-center gap-1.5 rounded-lg border-0 px-[11px] text-[10.5px] font-extrabold ${on ? 'bg-[color:var(--base)] text-[color:var(--text)] shadow-[0_1px_3px_rgba(15,23,42,0.12)]' : 'bg-transparent text-[color:var(--muted)] shadow-none'}`}
            >
              <t.Icon size={12} strokeWidth={2.4} aria-hidden />{t.label}
              {t.count !== undefined && <span className="text-[9px] font-extrabold text-[color:var(--muted)]">{count(t.count)}</span>}
            </button>
          );
        })}
      </div>}
      <ExportMenu items={exportItems} picked={tab === 'people' && canSeePeople ? state.picked.size : tab === 'departments' && !deptOpen ? state.deptPicked.size : 0} />
    </div>
  );

  return (
    <div data-lb-reports={campaign ? 'campaign' : 'org'} className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${tokens}`}>
      {/* the colour tile: CAP_W 224 × CAP_H 136; in dark mode it keeps its pastel (`lb-pastel`) */}
      <div className={`absolute left-0 top-0 z-[2] flex h-[136px] w-[224px] flex-col justify-center gap-1.5 overflow-hidden rounded-[10px] bg-[color:var(--cap-reports)] px-4 py-0 ${isDark ? 'lb-pastel' : ''}`}>
        <div className={`${EYEBROW} flex items-center gap-1.5 !text-[color:var(--t-reports)]`}>
          {campaign ? <span className="h-[7px] w-[7px] rounded-full bg-[#16A34A]" /> : <Building2 size={12} strokeWidth={2.6} aria-hidden />}
          The big picture
        </div>
        <div className="text-[13.5px] font-extrabold leading-[1.16] tracking-[-0.01em] text-[color:var(--text)]">{campaign ? campaign.name : 'The organisation'}</div>
        <div className="max-w-[196px] text-[9.5px] font-semibold leading-[1.35] text-[color:var(--muted)]">{campaign ? `Started ${campaign.started}` : `Last ${days} days`}</div>
      </div>
      {/* the concave fillet: top = CAP_H − L_R = 126px, left = CAP_W − L_R = 214px */}
      <svg aria-hidden width={FILLET} height={FILLET} viewBox={`0 0 ${FILLET} ${FILLET}`} className="absolute left-[214px] top-[126px] z-[1] block">
        <path d={`M 0 ${FILLET} A ${FILLET} ${FILLET} 0 0 0 ${FILLET} 0 V ${FILLET} H 0 Z`} fill="var(--base)" />
      </svg>

      {/* the arm: a title and, in the corner, the tabs and Export; under them, are people improving.
          Starts CAP_W + L_GAP = 231px in, CAP_H + L_GAP = 143px tall; bottom padding L_GAP + 3 = 10px */}
      <div data-bp-standing className="ml-[231px] box-border flex h-[143px] shrink-0 flex-col gap-[10px] rounded-t-[10px] border-r border-t border-[color:var(--hair)] bg-[color:var(--base)] pb-[10px] pl-[22px] pr-4 pt-3">
        <div className="flex h-[30px] shrink-0 items-center gap-3">
          <span className="inline-flex min-w-0 items-center gap-2 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-extrabold text-[color:var(--text)]">
            <span aria-hidden className="h-[14px] w-[3px] shrink-0 rounded-sm bg-[color:var(--bp-accent)]" />
            {campaign ? 'Campaign Pulse' : 'Security Pulse'}
            {(campaign || !onDays) && <span className="font-semibold text-[color:var(--muted)]">{campaign ? `· since ${campaign.started}` : `· last ${days} days`}</span>}
          </span>
          {!campaign && onDays && <PeriodPicker days={days} onDays={onDays} />}
          {toolbar}
        </div>
        <ProgressStrip r={r} campaign={Boolean(campaign)} ink={ink} isDark={isDark} />
      </div>

      {/* the base: the story in three parts, or a full list */}
      <div data-bp-body className="flex min-h-0 flex-1 flex-col gap-[18px] rounded-[10px_0_10px_10px] border-x border-b border-[color:var(--hair)] bg-[color:var(--base)] pb-[18px] pl-[22px] pr-4 pt-[14px]">
        {tab === 'overview' && opened && (
          <FindingDetail
            key={`${scopeKey}-${opened.id}`}
            f={opened}
            r={r}
            source={source}
            view={state.detailView}
            onView={(detailView) => set({ detailView })}
            canSeePeople={canSeePeople}
            isDark={isDark}
            ink={ink}
            onBack={() => set({ detail: null })}
          />
        )}
        {tab === 'overview' && !opened && (
          <div data-bp-story className="grid min-h-0 flex-1 grid-cols-3 gap-[14px]">
            {CHAPTERS.map((c) => <Chapter key={c.id} c={c} items={parts[c.id]} when={when} isDark={isDark} onOpen={openFinding} />)}
          </div>
        )}
        {tab === 'people' && canSeePeople && (
          <PeopleTable r={r} source={source} view={state.people} onView={(people) => set({ people })} selected={state.picked} onSelected={(picked) => set({ picked })} onTotal={setPeopleTotal} isDark={isDark} ink={ink} />
        )}
        {deptOpen && (
          <DepartmentPeople
            key={`${scopeKey}-${deptOpen}`}
            r={r}
            source={source}
            name={deptOpen}
            view={state.depts.openView}
            onView={(openView) => set({ depts: { ...state.depts, openView } })}
            onBack={closeDept}
            isDark={isDark}
            ink={ink}
          />
        )}
        {tab === 'departments' && !deptOpen && (
          <DepartmentTable
            r={r}
            view={state.depts}
            onView={(depts) => set({ depts })}
            isDark={isDark}
            selected={state.deptPicked}
            onSelected={(deptPicked) => set({ deptPicked })}
            onOpen={canSeePeople ? openDept : null}
          />
        )}
      </div>
    </div>
  );
}

/** Staff see this where colleagues see How to earn points: the story's opening line from each part. */
export function BigPictureTeaser({ r, onOpen }) {
  const parts = story(r);
  const top = CHAPTERS.map((c) => parts[c.id][0]).filter(Boolean);
  return (
    <div data-bp-teaser className="flex min-h-0 flex-1 flex-col rounded-2xl border border-[color:var(--hair)] bg-[color:var(--rail)] px-4 py-[14px]">
      <span className="text-[13px] font-extrabold text-[color:var(--text)]">The big picture</span>
      <span className={`${SMALL} mt-0.5`}>The last {r.basis.days} days on the board</span>
      <div className="mt-1.5 flex max-h-[250px] min-h-0 flex-1 flex-col justify-around">
        {top.map((f) => (
          <div key={f.id} className="flex items-center gap-[10px] border-t border-[color:var(--hair)] py-2">
            <img src={TONE_ART[f.tone]} alt="" width={24} height={24} className="shrink-0" />
            <span className="min-w-0 text-[10.5px] font-semibold leading-[1.4] text-[color:var(--text)]">
              <strong className="vs-rank text-[12.5px] font-black">{f.value}{f.unit ? ` ${f.unit}` : ''}</strong> {f.headline}
            </span>
          </div>
        ))}
      </div>
      <button type="button" data-bp-open onClick={onOpen} className="mt-[10px] inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 self-stretch rounded-[10px] border border-[color:var(--hair)] bg-[color:var(--track)] text-[10.5px] font-extrabold text-[color:var(--text)]">
        Open the big picture <ArrowRight size={13} strokeWidth={2.6} aria-hidden />
      </button>
    </div>
  );
}
