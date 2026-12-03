import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, Building2, CheckCircle2, ChevronLeft, ChevronRight, ListChecks, Search, X } from 'lucide-react';

import LevelBadge from '../../GlobalComponents/LevelBadge';
import Toast from '../../GlobalComponents/Toast';
import { LEVEL_BY_ID, rankName } from '../../services/levels';
import { GROUPS, PEOPLE_FILTERS } from '../../services/bigPicture';
import { count, share } from '../../services/bigPictureFindings';
import { departmentsShown, standsOut } from '../../services/bigPictureViews';
import { allPicturePeople, usePicturePeople } from '../../services/bigPictureData';
import { PointsPlate } from './PointsPlate';
import { useFitRows } from './useFitRows';

// The Big Picture's lists: everyone one by one (People, for admins) and
// department by department. Built for tens of thousands: a page that fits
// the screen at a time, a few columns that matter (the export has them all),
// filters and search to find anyone, and selection that can take in every
// match, not just the page. A department opens, from anywhere on its row
// but its checkbox, to its people (admins). What they show (and what is
// selected) is what the one Export menu offers to download.
//

const num = (n) => Math.round(n).toLocaleString('en-US');
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${num(Math.abs(n))}`;
const pc = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
const pts = (n) => (n < 0 ? `−${num(-n)}` : num(n));

// Text styles
const SMALL = 'text-[9.5px] font-semibold text-[color:var(--muted)]';
const SMALL_LG = 'text-[10.5px] font-semibold text-[color:var(--muted)]'; // `small` at 10.5px
const HEAD_BASE = 'text-[8.5px] font-extrabold uppercase tracking-[0.05em]'; // column headings, colour added where used
const HEAD = `${HEAD_BASE} text-[color:var(--muted)]`;
const HEAD_WIDE = 'text-[8.5px] font-extrabold uppercase tracking-[0.1em] text-[color:var(--muted)]'; // "Department" label

// The lists' rows are cards, as on the Leaderboard, a little apart; every
// column reads from its left. ROW_GAP 6 = `gap-1.5`.
const ROW_GAP = 6;
const card = (picked) => `box-border rounded-xl border ${picked ? 'border-[color:var(--bp-accent)] bg-[color:var(--bp-soft)]' : 'border-[color:var(--row-hair)] bg-[color:var(--row)]'}`;
const wash = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

// Search boxes and selects. `pad` is the side padding; `weight` the font weight.
const control = (isDark, pad = 'px-2', weight = 'font-bold') => `h-[30px] min-w-0 rounded-[9px] border border-[color:var(--hair)] bg-[color:var(--rail)] ${pad} text-[10.5px] ${weight} text-[color:var(--text)] outline-none ${isDark ? '[color-scheme:dark]' : '[color-scheme:light]'}`;
const SEARCH_INPUT = (isDark) => `${control(isDark, 'pl-7 pr-2', 'font-semibold')} box-border w-full`;
const SEARCH_ICON = 'absolute left-[9px] top-1/2 -translate-y-1/2 text-[color:var(--muted)]';

const action = (primary = false) => `inline-flex h-[28px] cursor-pointer items-center gap-[5px] whitespace-nowrap rounded-[9px] px-[11px] text-[10px] font-extrabold ${primary ? 'border-0 bg-[color:var(--ink)] text-[color:var(--ink-on)]' : 'border border-[color:var(--hair)] bg-[color:var(--base)] text-[color:var(--text)]'}`;

// A tip that slides in when a list opens, says how it works, and goes by
// itself after a few seconds (Toast holds while hovered and closes via ×),
// so it never sits on the page for good. Each shows once per visit (`id`).
const tipsSeen = new Set();
const TIP_MS = 4500;
function Tip({ id, title, sub }) {
  const [open, setOpen] = useState(() => !tipsSeen.has(id));
  useEffect(() => { tipsSeen.add(id); }, [id]);
  if (!open) return null;
  return (
    <Toast
      type="info"
      title="Tip"
      message={`${title}. ${sub}`}
      duration={TIP_MS}
      onClose={() => setOpen(false)}
      data-bp-tip={id}
    />
  );
}

// While some are selected, a bar floats up over the foot of the list: how
// many, Select all and Clear (and `tools`). Exporting stays with the one
// Export button at the top, which counts the selection. The bar slides
// away when the selection is cleared.
const ON_INK = 'inline-flex h-[28px] cursor-pointer items-center gap-[5px] whitespace-nowrap rounded-[9px] border border-[color-mix(in_srgb,var(--ink-on)_28%,transparent)] bg-transparent px-[11px] text-[10px] font-extrabold text-inherit';
function SelectionBar({ n, total, noun, allIn, onAll, onClear, tools = null }) {
  const reduce = useReducedMotion();
  const word = n === 1 ? noun[0] : noun[1];
  return (
    <AnimatePresence>
      {n > 0 && (
        <motion.div
          data-bp-selection
          role="region"
          aria-label="Selected for export"
          initial={reduce ? { opacity: 0, x: '-50%' } : { opacity: 0, y: 18, x: '-50%' }}
          animate={{ opacity: 1, y: 0, x: '-50%' }}
          exit={reduce ? { opacity: 0, x: '-50%' } : { opacity: 0, y: 18, x: '-50%' }}
          transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
          className="absolute bottom-[50px] left-1/2 z-[6] flex items-center gap-1.5 whitespace-nowrap rounded-[14px] bg-[color:var(--ink)] py-1.5 pl-3 pr-1.5 text-[color:var(--ink-on)] shadow-[0_14px_32px_rgba(15,23,42,0.28)]"
        >
          <span data-bp-picked className="mr-1 inline-flex items-center gap-1.5 text-[10.5px] font-extrabold">
            <CheckCircle2 size={14} strokeWidth={2.6} aria-hidden />{count(n)} {word} selected
          </span>
          {!allIn && <button type="button" data-bp-select-all onClick={onAll} className={ON_INK}>Select all {count(total)}</button>}
          <button type="button" data-bp-clear onClick={onClear} className={ON_INK}>Clear</button>
          {tools}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// "1–12 of 30,000"  ‹ 1 2 3 … 2,500 ›, always one height (buttons or not),
// so two pagers side by side line up.
const pagerCell = (on) => `h-[26px] min-w-[26px] cursor-pointer rounded-lg px-1.5 text-[10px] font-extrabold tabular-nums ${on ? 'border-0 bg-[color:var(--ink)] text-[color:var(--ink-on)]' : 'border border-[color:var(--hair)] bg-transparent text-[color:var(--text)]'}`;
export function Pager({ page, pages, total, size, onPage, what = 'people' }) {
  const from = total ? page * size + 1 : 0;
  const to = Math.min(total, (page + 1) * size);
  const near = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((p) => p >= 0 && p < pages).sort((a, b) => a - b);
  return (
    <div className="flex shrink-0 items-center justify-between gap-[10px] border-t border-[color:var(--hair)] pt-[10px]">
      <span className={`${SMALL} leading-[26px]`}><strong className="text-[color:var(--text)]">{num(from)}–{num(to)}</strong> of {num(total)} {total !== 1 ? what : what === 'people' ? 'person' : what.replace(/s$/, '')}</span>
      {pages > 1 && (
        <span className="flex items-center gap-1">
          <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)} className={`${pagerCell(false)} ${page === 0 ? 'opacity-40' : 'opacity-100'}`}><ChevronLeft size={12} strokeWidth={2.8} /></button>
          {near.map((p, i) => (
            <span key={p} className="flex items-center gap-1">
              {i > 0 && p - near[i - 1] > 1 && <span className={SMALL}>…</span>}
              <button type="button" aria-label={`Page ${p + 1}`} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)} className={pagerCell(p === page)}>{num(p + 1)}</button>
            </span>
          ))}
          <button type="button" aria-label="Next page" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} className={`${pagerCell(false)} ${page >= pages - 1 ? 'opacity-40' : 'opacity-100'}`}><ChevronRight size={12} strokeWidth={2.8} /></button>
        </span>
      )}
    </div>
  );
}

// A column heading that sorts its column; again, the other way.
const SORT_ALIGN = {
  left: 'justify-start text-left',
  center: 'justify-center text-center',
  right: 'justify-end text-right',
};
function SortHead({ label, k, sort, onSort, align = 'left' }) {
  const on = sort.key === k;
  const Icon = sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(k)}
      aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`flex w-full cursor-pointer items-center gap-[3px] border-0 bg-transparent p-0 leading-[1.2] ${SORT_ALIGN[align]} ${HEAD_BASE} ${on ? 'text-[color:var(--text)]' : 'text-[color:var(--muted)]'}`}
    >
      {label}
      {on && <Icon size={10} strokeWidth={3} aria-hidden className="shrink-0" />}
    </button>
  );
}


// A soft chip with a dot in its colour: what stands out, or a chance.
// `width` (a number, from other lists) or `className` (e.g. `w-[128px]`) gives
// every chip in a column the same size; what it says sits in its middle. Its
// tint lies on the page's own surface, so it reads the same on a selected
// (tinted) card.
// CALLER-DRIVEN: `color` is handed in at run time (the page's `ink` colours),
// so the tint and the dot's colour are set inline; `width` too, when given.
export function Chip({ color, children, width, title, className = '' }) {
  return (
    <span
      title={title}
      className={`box-border inline-flex h-[22px] min-w-0 max-w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-[9px] text-[10px] font-bold text-[color:var(--text)] ${title ? 'cursor-help' : ''} ${className}`}
      style={{ background: `linear-gradient(${wash(color, 0.13)}, ${wash(color, 0.13)}), var(--base)`, width }}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="min-w-0 overflow-hidden text-ellipsis">{children}</span>
    </span>
  );
}

// What stands out about a person (standsOut in bigPictureViews.js, as the
// export says it), on a chip as wide as the longest name (FLAG_W 128px),
// with what it means on hover.
function Flag({ x, ink }) {
  const s = standsOut(x);
  return s ? <Chip color={s.bad ? ink.bad : ink.good} className="w-[128px]" title={s.hint}>{s.text}</Chip> : <span className={SMALL}>—</span>;
}

// A rank on a plate, as on the Leaderboard.
function RankPlate({ n }) {
  return <span className="vs-rank box-border inline-grid h-6 min-w-[32px] place-items-center rounded-lg bg-[color:var(--plate)] px-[7px] text-[11px] font-extrabold leading-none tabular-nums text-[color:var(--text)]">{num(n)}</span>;
}

// One person: rank, badge (its level's name on hover), name, points, change,
// and what stands out (or `note`, when the list is about one thing). Under
// the name, their department, when the list spans departments (`dept`). A
// card, as on the Leaderboard; `flat` is a plain line, for a pane that is
// already a box. `noRank` leaves rank out; `center` sets points, change and
// what stands out in the middle of their columns. With `onPick`, the card
// itself picks the person for export (click, Enter or Space): no tick, the
// card shows it.
// CALLER-DRIVEN: `rowH` (a number) and `cols` (a grid-template-columns string)
// are passed in by each list, so they are the one inline style on the row.
export function PersonRow({ x, ink, cols, rowH = 44, first = false, picked = false, note = null, noRank = false, flat = false, dept = true, center = false, onPick = null }) {
  const level = LEVEL_BY_ID[x.levelId];
  const justify = center ? 'justify-center' : 'justify-start';
  const look = flat
    ? `${first ? '' : 'border-t border-[color:var(--hair)]'} ${picked ? 'bg-[color:var(--bp-soft)]' : 'bg-transparent'}`
    : card(picked);
  const pick = onPick ? {
    tabIndex: 0,
    'aria-selected': picked,
    title: picked ? 'Selected for export: click to leave out' : 'Click to select for export',
    onClick: onPick,
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } },
  } : null;
  const hooks = flat ? '' : onPick ? 'lb-row bp-pick' : 'lb-row';
  return (
    <div
      role="row"
      data-bp-person={x.key}
      {...pick}
      className={`${hooks} grid shrink-0 items-center gap-3 px-3 ${look} ${onPick ? 'cursor-pointer' : ''}`}
      style={{ height: rowH, gridTemplateColumns: cols }}
    >
      {!noRank && <span className="flex"><RankPlate n={x.rank} /></span>}
      <span className="flex min-w-0 items-center gap-2.5">
        <span title={level ? rankName(level) : undefined} className="grid w-[26px] shrink-0 place-items-center">{level && <LevelBadge level={level} size={26} tilt={false} decorative />}</span>
        <span className="min-w-0">
          <span className="block overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-extrabold text-[color:var(--text)]">{x.name || x.key}</span>
          {dept && <span className={`mt-px block overflow-hidden text-ellipsis whitespace-nowrap ${SMALL}`}>{x.dept}</span>}
        </span>
      </span>
      <span className={`flex ${justify}`}><PointsPlate pts={pts(x.points)} compact /></span>
      <span className={`inline-flex items-center gap-[3px] text-[10.5px] font-extrabold tabular-nums text-[color:var(--text)] ${justify}`}>
        {x.change ? <>{x.change > 0 ? <ArrowUpRight size={12} strokeWidth={3} color={ink.good} aria-hidden /> : <ArrowDownRight size={12} strokeWidth={3} color={ink.bad} aria-hidden />}{signed(x.change)}</> : <span className={SMALL}>—</span>}
      </span>
      <span className={`flex min-w-0 ${justify}`}>{note ?? <Flag x={x} ink={ink} />}</span>
    </div>
  );
}

// rank and the person on the left, taking the room; points, change and
// what stands out at set widths against the right edge, each in the middle
// of its column under its name (as inside a finding).
// PEOPLE_COLS goes to PersonRow's `cols`; PEOPLE_GRID is the same columns as a
// class, for the heading rows.
const PEOPLE_COLS = '56px minmax(0,1fr) 88px 72px 140px';
const PEOPLE_GRID = 'grid-cols-[56px_minmax(0,1fr)_88px_72px_140px]';
const ROW_H = 46;

// how long typing rests before a search is sent to the server
const SEARCH_REST_MS = 250;

// A search box's text, sent once typing rests.
function useRested(value, ms = SEARCH_REST_MS) {
  const [rested, setRested] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setRested(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return rested;
}

// A table body that fades while loading
const tableFade = (loading) => `[transition:opacity_.15s_ease] ${loading ? 'opacity-60' : 'opacity-100'}`;

/**
 * Everyone, one by one, read from the server a page at a time (`source`,
 * services/bigPictureData.js). `view` holds the filters, sort and page
 * ({ show, dept, level, q, sort, page }); `selected` is a Map of the people
 * ticked (key -> row), who may be on other pages; `onTotal` hears how many
 * the filters leave.
 */
export function PeopleTable({ r, source, view, onView, selected, onSelected, onTotal, isDark, ink }) {
  // the departments as the picture counts them (everyone's)
  const depts = useMemo(() => r.departments.map((d) => d.name).sort(), [r.departments]);
  const q = useRested(view.q);
  const { page: wanted, ...filters } = { ...view, q };

  const [box, size] = useFitRows(ROW_H, 3, ROW_GAP);
  const { status, data } = usePicturePeople(source, { view: filters, page: wanted || 0, size });
  const { rows: shown, total, pages } = data;
  const page = Math.min(wanted || 0, pages - 1);
  useEffect(() => { if (status === 'ready') onTotal?.(total); }, [status, total, onTotal]);
  const change = (patch) => onView({ ...view, page: 0, ...patch });
  const onSort = (key) => change({ sort: { key, dir: view.sort.key === key && view.sort.dir === 'asc' ? 'desc' : 'asc' } });

  // nothing selected: Export takes everyone shown; click cards to take only them
  const allPicked = total > 0 && selected.size >= total && shown.every((x) => selected.has(x.key));
  const toggle = (x) => {
    const next = new Map(selected);
    if (next.has(x.key)) next.delete(x.key); else next.set(x.key, x);
    onSelected(next);
  };
  const pickAll = async () => {
    const everyone = await allPicturePeople(source, { view: filters });
    const next = new Map(selected);
    everyone.forEach((x) => next.set(x.key, x));
    onSelected(next);
  };
  return (
    <div data-bp-people className="relative flex min-h-0 flex-1 flex-col gap-3">
      <Tip id="people" title="Click people to select them for export" sub="With none selected, Export takes everyone shown." />
      <div className="flex shrink-0 items-center gap-2">
        <label className="relative w-[200px]">
          <span className="sr-only">Search people</span>
          <Search size={13} strokeWidth={2.4} aria-hidden className={SEARCH_ICON} />
          <input type="search" value={view.q} onChange={(e) => change({ q: e.target.value })} placeholder="Find a person" className={SEARCH_INPUT(isDark)} />
        </label>
        <select aria-label="Show" value={view.show} onChange={(e) => change({ show: e.target.value })} className={`${control(isDark)} w-[210px]`}>
          {PEOPLE_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <select aria-label="Department" value={view.dept} onChange={(e) => change({ dept: e.target.value })} className={`${control(isDark)} w-[170px]`}>
          <option value="all">All departments</option>
          {depts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select aria-label="Level" value={view.level} onChange={(e) => change({ level: e.target.value })} className={`${control(isDark)} w-[150px]`}>
          <option value="all">All levels</option>
          {GROUPS.map((g) => <option key={g.id} value={g.id}>{g.brief}</option>)}
        </select>
        {/* a campaign type asked for from Insights ("See the people"): a chip, cleared with its ✕ */}
        {view.lure && (
          <button type="button" data-bp-lure onClick={() => change({ lure: null })} aria-label={`Clicked a ${view.lure}: show everyone again`} className={`${control(isDark, 'px-[10px]')} inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap`}>
            Clicked a {view.lure}
            <X size={12} strokeWidth={2.6} aria-hidden />
          </button>
        )}
      </div>

      <SelectionBar
        n={selected.size}
        total={total}
        noun={['person', 'people']}
        allIn={allPicked}
        onAll={() => { pickAll().catch(() => {}); }}
        onClear={() => onSelected(new Map())}
      />

      <div role="table" aria-label="People" aria-rowcount={total} aria-busy={status === 'loading'} data-bp-people-status={status} className={`flex min-h-0 flex-1 flex-col ${tableFade(status === 'loading')}`}>
        <div role="row" className={`grid shrink-0 items-center gap-3 px-[13px] pb-2 ${PEOPLE_GRID}`}>
          <SortHead label="Rank" k="rank" sort={view.sort} onSort={onSort} />
          <span className={HEAD}>Person</span>
          <SortHead label="Points" k="points" sort={view.sort} onSort={onSort} align="center" />
          <SortHead label="Change" k="change" sort={view.sort} onSort={onSort} align="center" />
          <span className={`${HEAD} text-center`}>Stands out</span>
        </div>
        <div ref={box} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {status === 'failed' && <div role="alert" className={`${SMALL_LG} px-3 py-[18px]`}>The people could not be loaded. Try again in a minute.</div>}
          {!shown.length && status === 'ready' && (
            <div data-bp-none className={`${SMALL_LG} px-3 py-[18px]`}>
              {view.lure ? `No one${view.dept && view.dept !== 'all' ? ` in ${view.dept}` : ''} clicked a ${view.lure} in this period.` : 'No one matches.'}
              {view.lure && <> <button type="button" onClick={() => change({ lure: null })} className="cursor-pointer border-0 bg-transparent p-0 font-extrabold text-[color:var(--text)] underline underline-offset-2">Show {view.dept && view.dept !== 'all' ? `everyone in ${view.dept}` : 'everyone'}</button></>}
            </div>
          )}
          {shown.map((x) => (
            <PersonRow key={x.key} x={x} ink={ink} cols={PEOPLE_COLS} rowH={ROW_H} center dept={view.dept === 'all'} picked={selected.has(x.key)} onPick={() => toggle(x)} />
          ))}
        </div>
        <Pager page={page} pages={pages} total={total} size={size} onPage={(p) => onView({ ...view, page: p })} />
      </div>
    </div>
  );
}

// The departments table: [key, heading, how to show it].
const DEPT_FIELDS = [
  ['people', 'People', (d) => count(d.people)],
  ['perPerson', 'Points each', (d) => signed(d.perPerson)],
  ['belowZeroShare', 'Below zero', (d) => share(d.belowZero, d.people)],
  ['slippedShare', 'Slipped', (d) => share(d.slipped, d.tookPart)],
  ['reportRate', 'Reported', (d) => pc(d.reportRate)],
  ['clickRate', 'Clicked', (d) => pc(d.clickRate)],
];
const D_ROW_H = 44; // = `h-[44px]` on the row below
// Columns: the name, six figures, and (admins, who can open a department) an arrow
const DEPT_GRID = 'grid-cols-[minmax(0,1.7fr)_repeat(6,minmax(62px,0.6fr))]';
const DEPT_GRID_OPEN = 'grid-cols-[minmax(0,1.7fr)_repeat(6,minmax(62px,0.6fr))_16px]';

/**
 * Department by department. `view` holds { sort, q, page }; `selected` is a
 * Set of department names; `onOpen(name)` (admins only) opens its people,
 * from anywhere on the row but its checkbox.
 */
export function DepartmentTable({ r, view, onView, selected, onSelected, onOpen, isDark }) {
  const rows = useMemo(() => departmentsShown(r, view), [r, view]);
  const [box, size] = useFitRows(D_ROW_H, 3, ROW_GAP);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(view.page || 0, pages - 1);
  const shown = rows.slice(page * size, (page + 1) * size);
  // A click opens a department (admins); "Select departments" turns clicks
  // into selecting, for export, until Done. Without opening, clicks select.
  const [selecting, setSelecting] = useState(selected.size > 0);
  const picking = !onOpen || selecting;
  const grid = onOpen ? DEPT_GRID_OPEN : DEPT_GRID;
  const change = (patch) => onView({ ...view, page: 0, ...patch });
  const sortBy = (key) => change({ sort: { key, dir: view.sort.key === key && view.sort.dir === 'asc' ? 'desc' : 'asc' } });
  const allPicked = rows.length > 0 && rows.every((d) => selected.has(d.name));
  const toggle = (name) => {
    const next = new Set(selected);
    if (next.has(name)) next.delete(name); else next.add(name);
    onSelected(next);
  };
  const done = () => { setSelecting(false); onSelected(new Set()); };
  const modeButton = onOpen && (selecting
    ? <button type="button" data-bp-select-done onClick={done} className={`${action(true)} ml-auto`}>Done</button>
    : <button type="button" data-bp-select-mode onClick={() => setSelecting(true)} className={`${action()} ml-auto`}><ListChecks size={13} strokeWidth={2.4} aria-hidden />Select departments</button>);
  return (
    <div data-bp-departments data-bp-selecting={picking ? 'true' : undefined} className="relative flex min-h-0 flex-1 flex-col gap-3">
      {!onOpen && <Tip id="departments-pick" title="Click departments to select them for export" sub="With none selected, Export takes every department shown." />}
      {onOpen && !selecting && <Tip id="departments" title="Click a department to see its people" sub="To export several, use Select departments, then click the ones you want." />}
      {onOpen && selecting && <Tip id="departments-select" title="Click departments to select them" sub="Then take them from Export at the top. Done when you're finished." />}
      <div className="flex shrink-0 items-center gap-2">
        <label className="relative w-[200px]">
          <span className="sr-only">Search departments</span>
          <Search size={13} strokeWidth={2.4} aria-hidden className={SEARCH_ICON} />
          <input type="search" value={view.q} onChange={(e) => change({ q: e.target.value })} placeholder="Find a department" className={SEARCH_INPUT(isDark)} />
        </label>
        <span className={SMALL}>Least ground gained per person first</span>
        {modeButton}
      </div>
      <SelectionBar
        n={selected.size}
        total={rows.length}
        noun={['department', 'departments']}
        allIn={allPicked}
        onAll={() => onSelected(new Set([...selected, ...rows.map((d) => d.name)]))}
        onClear={() => onSelected(new Set())}
      />
      <div role="table" aria-label="Departments" className="flex min-h-0 flex-1 flex-col">
        <div role="row" className={`grid shrink-0 items-center gap-3 px-[13px] pb-2 ${grid}`}>
          <SortHead label="Department" k="name" sort={view.sort} onSort={sortBy} />
          {DEPT_FIELDS.map(([k, label]) => <SortHead key={k} label={label} k={k} sort={view.sort} onSort={sortBy} />)}
          {onOpen && <span />}
        </div>
        <div ref={box} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {!rows.length && <div className={`${SMALL_LG} px-3 py-[18px]`}>No department matches.</div>}
          {shown.map((d) => {
            const on = selected.has(d.name);
            const select = picking ? {
              tabIndex: 0,
              'aria-selected': on,
              title: on ? 'Selected for export: click to leave out' : 'Click to select for export',
              onClick: () => toggle(d.name),
              onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(d.name); } },
            } : { onClick: () => onOpen(d.name), title: `See the people in ${d.name}` };
            return (
              <div key={d.name} role="row" data-bp-dept={d.name} {...select} className={`${picking ? 'lb-row bp-pick' : 'lb-row'} grid h-[44px] shrink-0 cursor-pointer items-center gap-3 px-3 ${grid} ${card(on)}`}>
                {picking
                  ? <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-extrabold">{d.name}</span>
                  : <button type="button" data-bp-dept-open={d.name} onClick={(e) => { e.stopPropagation(); onOpen(d.name); }} aria-label={`See the people in ${d.name}`} className="min-w-0 cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap border-0 bg-transparent p-0 text-left text-[11px] font-extrabold text-[color:var(--text)]">{d.name}</button>}
                {DEPT_FIELDS.map(([k, , show]) => (
                  <span key={k} className={`text-[10.5px] tabular-nums ${k === 'people' || k === 'perPerson' ? 'font-extrabold' : 'font-semibold'}`}>{show(d)}</span>
                ))}
                {onOpen && (picking ? <span /> : <ChevronRight size={14} strokeWidth={2.4} aria-hidden className="justify-self-end text-[color:var(--muted)]" />)}
              </div>
            );
          })}
        </div>
        <Pager page={page} pages={pages} total={rows.length} size={size} onPage={(p) => onView({ ...view, page: p })} what="departments" />
      </div>
    </div>
  );
}

const DEPT_PEOPLE_GRID = PEOPLE_GRID;
const DEPT_PEOPLE_COLS = PEOPLE_COLS;
// what the department's row said, kept in its header
const DEPT_STATS = [
  ['People', (d) => count(d.people)],
  ['Points each', (d) => signed(d.perPerson)],
  ['Reported', (d) => pc(d.reportRate)],
  ['Clicked', (d) => pc(d.clickRate)],
];

/**
 * One department opened (admins): its people, bottom of the board first,
 * with the People tab's columns (rank, the person, points, change, what
 * stands out), searchable and a page at a time. `view` is { q, page }; the
 * back button (or Esc) returns to the departments.
 */
export function DepartmentPeople({ r, source, name, view, onView, onBack, isDark, ink }) {
  const d = r.departments.find((x) => x.name === name);
  const q = useRested(view.q);
  const [box, size] = useFitRows(ROW_H, 3, ROW_GAP);
  const { status, data } = usePicturePeople(source, { view: { show: 'all', dept: name, level: 'all', q, sort: { key: 'points', dir: 'asc' } }, page: view.page || 0, size });
  const { rows: shown, total, pages } = data;
  const page = Math.min(view.page || 0, pages - 1);
  const backRef = useRef(null);
  useEffect(() => { backRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onBack(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <div data-bp-dept-people={name} className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex h-14 shrink-0 items-center gap-3 rounded-[14px] bg-[color:var(--plate)] py-0 pl-[10px] pr-1.5">
        <button ref={backRef} type="button" data-bp-back onClick={onBack} aria-label="Back to the departments" title="Back to the departments (Esc)" className="bp-row grid h-[34px] w-[34px] shrink-0 cursor-pointer place-items-center rounded-[10px] border border-[color:var(--row-hair)] bg-[color:var(--base)] text-[color:var(--text)]">
          <ChevronLeft size={16} strokeWidth={2.6} aria-hidden />
        </button>
        <span aria-hidden className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[9px] bg-[color:var(--bp-soft)] text-[color:var(--bp-ink)]"><Building2 size={15} strokeWidth={2.4} /></span>
        <div className="min-w-0">
          <div className={HEAD_WIDE}>Department</div>
          <div className="mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap text-[13.5px] font-extrabold text-[color:var(--text)]">{name}</div>
        </div>
        {d && (
          <dl className="mb-0 ml-auto mt-0 flex shrink-0 items-center">
            {DEPT_STATS.map(([label, show], i) => (
              <div key={label} data-bp-dept-stat={label} className={`min-w-[76px] px-4 ${i ? 'border-l border-[color:var(--row-hair)]' : ''}`}>
                <dt className={HEAD}>{label}</dt>
                <dd className="vs-rank mx-0 mb-0 mt-1 text-[14px] font-extrabold leading-none tabular-nums text-[color:var(--text)]">{show(d)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <label className="relative w-[200px]">
          <span className="sr-only">Find a person in {name}</span>
          <Search size={13} strokeWidth={2.4} aria-hidden className={SEARCH_ICON} />
          <input type="search" value={view.q} onChange={(e) => onView({ ...view, q: e.target.value, page: 0 })} placeholder="Find a person" className={SEARCH_INPUT(isDark)} />
        </label>
        <span className={SMALL}>Fewest points first</span>
      </div>
      <div role="table" aria-label={`People in ${name}`} aria-rowcount={total} aria-busy={status === 'loading'} className={`flex min-h-0 flex-1 flex-col ${tableFade(status === 'loading')}`}>
        <div role="row" className={`grid shrink-0 items-center gap-3 px-[13px] pb-2 ${DEPT_PEOPLE_GRID} ${HEAD}`}>
          <span>Rank</span><span>Person</span><span className="text-center">Points</span><span className="text-center">Change</span><span className="text-center">Stands out</span>
        </div>
        <div ref={box} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {status === 'failed' && <div role="alert" className={`${SMALL_LG} px-3 py-[18px]`}>The people could not be loaded. Try again in a minute.</div>}
          {!shown.length && status === 'ready' && <div className={`${SMALL_LG} px-3 py-[18px]`}>No one matches.</div>}
          {shown.map((x) => <PersonRow key={x.key} x={x} ink={ink} cols={DEPT_PEOPLE_COLS} rowH={ROW_H} center dept={false} />)}
        </div>
        <Pager page={page} pages={pages} total={total} size={size} onPage={(p) => onView({ ...view, page: p })} />
      </div>
    </div>
  );
}
