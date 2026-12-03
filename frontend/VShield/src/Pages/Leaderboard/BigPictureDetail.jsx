import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, Search } from 'lucide-react';

import { breakdown, count } from '../../services/bigPictureFindings';
import { health, recordOf } from '../../services/bigPictureViews';
import { usePicturePeople } from '../../services/bigPictureData';
import { healthWord } from '../../services/glossary';
import { Chip, Pager, PersonRow } from './BigPictureTables';
import { useFitRows } from './useFitRows';
import { TONE_ART } from './bigPictureArt';

// A finding opened. A slim header says what it is and no more: a back
// button, the chapter it belongs to and the finding (the counts are on the
// panes). Below it,
// two panes side by side: the departments, each with its share (so a team
// of 40 and a team of 4,000 compare fairly), and, for admins, the people in
// whichever department is picked. The two panes are built alike (a header,
// column names, rows of one height, a pager), so their lines meet across the
// page; both come a page at a time and are searchable, so it reads the same
// at 100 people or 30,000. The same view serves the organisation and a
// single campaign; the Export menu offers the finding as one file.

const num = (n) => Math.round(n).toLocaleString('en-US');
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${num(Math.abs(n))}`;
const pc = (v) => `${Math.round((v || 0) * 100)}%`;

const EYEBROW = 'text-[8.5px] font-extrabold uppercase tracking-[0.1em] text-[color:var(--muted)]';
const SMALL = 'text-[9.5px] font-semibold text-[color:var(--muted)]';
const SMALL_LG = 'text-[10.5px] font-semibold text-[color:var(--muted)]'; // `small` at 10.5px
const NUM_11 = 'text-[11px] font-bold tabular-nums';
const CHAPTER = { bad: 'Needs attention', good: 'Going well', watch: 'What could happen next' };
// the person takes the room; points, change and what stands out (or a
// chance) keep set widths against the right edge, each in the middle of its
// column under its name
const PEOPLE_COLS = 'minmax(0,1fr) 88px 72px 140px'; // for PersonRow's `cols`
const PEOPLE_GRID = 'grid-cols-[minmax(0,1fr)_88px_72px_140px]';
// a department, the finding's number for it, and its health
const DEPT_GRID = 'grid-cols-[minmax(0,1fr)_72px_92px]';
// a count finding's number is how many of its people are in each department
const VALUE_HEAD = { count: 'People', rate: 'Reported', points: 'Points each' };
const ROW_H = 42; // one row height in both panes, so their lines meet (= `h-[42px]` below)

// A pane's column names, the same height in both panes. `grid` is the columns class.
function Heads({ grid, children }) {
  return <div role="row" className={`grid h-[30px] shrink-0 items-center gap-3 whitespace-nowrap border-b border-[color:var(--hair)] px-3 text-[8.5px] font-extrabold uppercase tracking-[0.05em] text-[color:var(--muted)] ${grid}`}>{children}</div>;
}
const STEADY_INK = '#94A3B8'; // neither good nor bad

// A department's health (health() in bigPictureViews.js): Protected,
// Holding or Not protected, with its Report and Hook Rates on hover.
const HEALTH_TONE = { Protected: 'good', Holding: 'steady', Exposed: 'bad' };
function Health({ of, ink }) {
  const h = health(of);
  if (!h) return <span className={SMALL}>—</span>;
  const color = HEALTH_TONE[h.word] === 'steady' ? STEADY_INK : ink[HEALTH_TONE[h.word]];
  return <Chip color={color} className="w-[112px]" title={`Reported ${pc(h.reportRate)} of emails · clicked ${pc(h.clickRate)}`}>{healthWord(h.word)}</Chip>;
}

// A small search box for a pane's header.
function Find({ value, onChange, label, isDark }) {
  return (
    <label className="relative w-[168px] shrink-0">
      <span className="sr-only">{label}</span>
      <Search size={12} strokeWidth={2.4} aria-hidden className="absolute left-[9px] top-1/2 -translate-y-1/2 text-[color:var(--muted)]" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        className={`box-border h-7 w-full rounded-lg border border-[color:var(--hair)] bg-[color:var(--rail)] py-0 pl-[26px] pr-2 text-[10px] font-semibold text-[color:var(--text)] outline-none ${isDark ? '[color-scheme:dark]' : '[color-scheme:light]'}`}
      />
    </label>
  );
}

// A pane: a header line (title, a search), then its body. How many it
// holds is on its pager.
function Pane({ title, children, tools, label }) {
  return (
    <section aria-label={label || title} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[14px] border border-[color:var(--hair)]">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-[color:var(--hair)] py-0 pl-[14px] pr-2">
        <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[11.5px] font-extrabold text-[color:var(--text)]">{title}</span>
        <span className="ml-auto" />
        {tools}
      </header>
      {children}
    </section>
  );
}

/** `view` is { dept, q, page, deptQ, deptPage }, kept by the sheet so Export knows it. */
export function FindingDetail({ f, r, source, view, onView: setView, canSeePeople, isDark, ink, onBack }) {
  const reduce = useReducedMotion();
  const b = useMemo(() => breakdown(r, f), [r, f]);
  const team = f.link?.dept || null;
  const backRef = useRef(null);
  useEffect(() => { backRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onBack(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  // the department whose people are shown: the one picked, or a team finding's own team
  const picked = view.dept || team;
  // its people, read from the server a page at a time (admins only)
  const [q, setQ] = useState(view.q);
  useEffect(() => {
    const t = setTimeout(() => setQ(view.q), 250); // the search goes once typing rests
    return () => clearTimeout(t);
  }, [view.q]);
  const [peopleBox, peopleSize] = useFitRows(ROW_H);
  const { status, data } = usePicturePeople(source, { finding: f.id, view: { dept: picked, q }, page: view.page || 0, size: peopleSize }, canSeePeople);
  const { rows: shown, total, pages } = data;
  const page = Math.min(view.page, pages - 1);

  const value = (d) => (b.kind === 'count' ? count(d.value) : b.kind === 'rate' ? pc(d.value) : signed(d.value));
  const dq = view.deptQ.trim().toLowerCase();
  const depts = dq ? b.departments.filter((d) => d.name.toLowerCase().includes(dq)) : b.departments;
  const pick = canSeePeople; // departments narrow the people (a team finding starts on its team)
  const everyone = r.peopleCount;
  const overall = useMemo(() => recordOf(r.departments), [r.departments]); // the whole organisation or campaign
  const pinned = pick && !team && !dq; // "All departments" leads every page (not for a team's finding)
  const [deptBox, deptFit] = useFitRows(ROW_H);
  const deptSize = Math.max(1, deptFit - (pinned ? 1 : 0));
  const deptPages = Math.max(1, Math.ceil(depts.length / deptSize));
  const deptPage = Math.min(view.deptPage || 0, deptPages - 1);
  const deptShown = depts.slice(deptPage * deptSize, (deptPage + 1) * deptSize);

  const pickDept = (name) => setView({ ...view, dept: name, page: 0 });
  // A department row: a 3px accent edge when picked, a hairline above (none on the first), tinted when picked or marked.
  const row = (on, mark, first) => [
    'box-border grid h-[42px] w-full shrink-0 items-center gap-3 border-l-[3px] py-0 pl-[9px] pr-3 text-left text-[color:var(--text)]',
    DEPT_GRID,
    on ? 'border-l-[color:var(--bp-accent)]' : 'border-l-transparent',
    first ? '' : 'border-t border-t-[color:var(--hair)]',
    on || (mark && !pick) ? 'bg-[color:var(--bp-soft)]' : 'bg-transparent',
    pick ? 'cursor-pointer' : 'cursor-default',
  ].join(' ');
  const peopleTitle = picked ? `People in ${picked}` : 'Everyone in this finding';

  return (
    <motion.div
      data-bp-detail={f.id}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="flex min-h-0 flex-1 flex-col gap-[14px]"
    >
      {/* what it is */}
      <div data-bp-detail-head className="flex h-[52px] shrink-0 items-center gap-3 rounded-[14px] bg-[color:var(--plate)] py-0 pl-[9px] pr-[14px]">
        <button ref={backRef} type="button" data-bp-back onClick={onBack} aria-label="Back to the overview" title="Back to the overview (Esc)" className="bp-row grid h-[34px] w-[34px] shrink-0 cursor-pointer place-items-center rounded-[10px] border border-[color:var(--hair)] bg-[color:var(--base)] text-[color:var(--text)]">
          <ChevronLeft size={16} strokeWidth={2.6} aria-hidden />
        </button>
        <img src={TONE_ART[f.tone]} alt="" width={24} height={24} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <div className={EYEBROW}>{CHAPTER[f.tone]}</div>
          {/* "3.8% are below zero" reads as a sentence; a team's finding ("IT Security gained the most ground") says it without points: each team's are on the departments pane */}
          <div className="mt-0.5 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-extrabold text-[color:var(--text)]">
            {f.unit ? f.headline : `${f.value} ${f.headline}`}
          </div>
        </div>
      </div>

      {/* where it sits, and who */}
      <div className={`grid min-h-0 flex-1 gap-[14px] ${canSeePeople ? 'grid-cols-[minmax(0,0.9fr)_minmax(0,1.7fr)]' : 'grid-cols-[minmax(0,1fr)]'}`}>
        <Pane
          title="Departments"
          tools={b.departments.length > 8 ? <Find value={view.deptQ} onChange={(deptQ) => setView({ ...view, deptQ, deptPage: 0 })} label="Find a department" isDark={isDark} /> : null}
        >
          <Heads grid={DEPT_GRID}><span>Department</span><span>{VALUE_HEAD[b.kind]}</span><span className="text-center">Health</span></Heads>
          <div ref={deptBox} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {pinned && (
              <button type="button" data-bp-detail-dept="" onClick={() => pickDept(null)} title={`${count(b.count)} of ${count(everyone)} people`} className={row(!view.dept, false, true)}>
                <span className="min-w-0 text-[11px] font-extrabold">All departments</span>
                <strong className={NUM_11}>{count(b.count)}</strong>
                <span className="flex justify-center"><Health of={overall} ink={ink} /></span>
              </button>
            )}
            {deptShown.map((d, i) => {
              const Tag = pick ? 'button' : 'div';
              const on = pick && picked === d.name;
              return (
                <Tag
                  key={d.name}
                  {...(pick ? { type: 'button', onClick: () => pickDept(d.name), 'aria-pressed': on } : null)}
                  data-bp-detail-dept={d.name}
                  className={`${pick ? 'bp-row ' : ''}${row(on, d.mark, !pinned && i === 0)}`}
                  title={b.kind === 'count' ? `${count(d.value)} of ${count(d.size)} people in ${d.name}` : undefined}
                >
                  <span className={`min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] ${d.mark ? 'font-black' : 'font-extrabold'}`}>{d.name}</span>
                  <strong className={NUM_11}>{value(d)}</strong>
                  <span className="flex justify-center"><Health of={d} ink={ink} /></span>
                </Tag>
              );
            })}
            {!depts.length && <div className={`${SMALL_LG} px-[14px] py-4`}>No department matches.</div>}
          </div>
          <div className="shrink-0 px-3 pb-[10px] pt-0">
            <Pager page={deptPage} pages={deptPages} total={depts.length} size={deptSize} onPage={(p) => setView({ ...view, deptPage: p })} what="departments" />
          </div>
        </Pane>

        {canSeePeople && (
          <Pane
            title={peopleTitle}
            label="People"
            tools={<Find value={view.q} onChange={(q) => setView({ ...view, q, page: 0 })} label="Find a person" isDark={isDark} />}
          >
            <Heads grid={PEOPLE_GRID}><span>Person</span><span className="text-center">Points</span><span className="text-center">Change</span><span className="text-center">Stands out</span></Heads>
            <div ref={peopleBox} className="min-h-0 flex-1 overflow-hidden">
              {status === 'failed' && <div role="alert" className={`${SMALL_LG} px-[14px] py-4`}>The people could not be loaded. Try again in a minute.</div>}
              {!shown.length && status === 'ready' && <div className={`${SMALL_LG} px-[14px] py-4`}>No one matches.</div>}
              {shown.map((x, i) => <PersonRow key={x.key} x={x} ink={ink} cols={PEOPLE_COLS} rowH={ROW_H} first={i === 0} flat noRank center dept={!picked} />)}
            </div>
            <div className="shrink-0 px-3 pb-[10px] pt-0">
              <Pager page={page} pages={pages} total={total} size={peopleSize} onPage={(p) => setView({ ...view, page: p })} />
            </div>
          </Pane>
        )}
      </div>
    </motion.div>
  );
}
