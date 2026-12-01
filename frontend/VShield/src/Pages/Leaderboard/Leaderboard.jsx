import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { ClipboardCheck, Flag, GraduationCap, KeyRound, MailOpen, MousePointerClick, Users } from 'lucide-react';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import useIsWide from '../../GlobalComponents/useIsWide';
import { useGamificationRules } from '../../services/useGamificationRules';
import { formatPoints } from '../../services/gamificationPoints';
import LevelBadge from '../../GlobalComponents/LevelBadge';
import DeptCrest from '../../GlobalComponents/DeptCrest';
import { DEPT_CODE } from '../../GlobalComponents/deptCodes';
import AllBadges from '../../GlobalComponents/AllBadges';
import { useMyStanding } from '../../services/useMyStanding';
import { visibleLevel } from '../../services/levels';
import { useGlobalBoard } from '../../services/useGlobalBoard';
import { gradeName, levelAltText, progressFor, rangeText } from '../../services/levels';

// Clay-model corner artwork, reused from the existing asset set so the
// leaderboard reads like the Campaigns / Requests & Approvals screens.
import GlobalTrophy from '../../assets/LeaderboardAssets/GlobalTrophy.png';
import CampaignMegaphone from '../../assets/LeaderboardAssets/CampaignMegaphone.png';
import ReportsChart from '../../assets/LeaderboardAssets/ReportsChart.png';
import { BigPictureSheet, BigPictureTeaser } from './BigPicture';
import { CampaignList } from './CampaignList';
import { PointsPlate } from './PointsPlate';
import { ongoing, rulePoints, useCampaignsView } from '../../services/leaderboardData';
import { usePicture } from '../../services/bigPictureData';

// =============================================================================
// VOIS Shield — Leaderboard (design prototype)
//
// The global board comes from useGlobalBoard: the points ledger (GET
// /leaderboard), ranked on the server a page at a time. The campaign boards come from GET /insights/campaigns
// (services/leaderboardData.js useCampaignsView): each campaign's recipients
// ranked on the server by the points it gave them, by the gamification
// rules, the podium and one page at a time. The Big Picture (and its teaser
// on the Global view) reads GET /insights/picture: worked out on the server,
// without the people, whose lists read a page at a time. Shown by name.
//
// Everyone's level badge leads their row, in the place of an avatar (like a
// game's ranking: rank, this week's move, badge, the person, their points),
// and stands on the podium as the hero of each place. Kept clean: no level
// names and no report rates on the board; the badge says the level (its name
// shows on hover). A level below zero is shown only to
// its owner and to Admins; other viewers see a locked, empty badge and no
// points at all (the live board doesn't even send them).
// Clicking any badge on the board opens it in All badges
// (GlobalComponents/AllBadges), with every level and grade.
//
// A full page, opened from the My Space LEADERBOARD button (there is no nav
// item); "My Space" in its top bar goes back. My Campaigns (the ongoing
// campaigns and how each is going) is for every role but Regular User: a
// Regular User sees the Global Leaderboard only.
//
// Layout follows Requests & Approvals: a left rail (your standing on top, then
// the Global / My Campaigns scope capsules with clay corner art, then the live
// points rules or the list of ongoing campaigns) and a right L-shaped "sheet":
// the title capsule (with the head count), the Top people / Top departments
// switch at the top of the arm, the podium centred under it (rising into the
// arm), and the paginated ranked list. The switch flips the whole board between
// people and departments. Campaign rates live on the dashboard. The viewer is highlighted red in light mode and
// white in dark mode.
//
// The page is locked to the viewport: nothing scrolls except the campaign list
// in the rail. The ranked list is paged instead, sized to however many rows fit,
// with the viewer's own position pinned bottom-left of the sheet.
// =============================================================================

const FONT_IMPORT = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=JetBrains+Mono:wght@500;600;700;800&display=swap');
  .lb-exb  { font-family: 'Vodafone ExB', 'Vodafone', 'Montserrat', sans-serif; font-weight: 900; }
  .lb-mono { font-family: 'JetBrains Mono', monospace; }
  .lb-page { font-family: 'Segoe UI', Arial, sans-serif; --lb-cols: 82px 50px minmax(0, 1fr) 112px; }
  /* Phones and tablets: narrower rank and points columns, so the name keeps room */
  @media (max-width: 1023px) { .lb-page { --lb-cols: 52px 40px minmax(0, 1fr) 80px; } }
  .lb-scroll::-webkit-scrollbar { width: 7px; }
  .lb-scroll::-webkit-scrollbar-thumb { background: rgba(120,130,145,0.35); border-radius: 999px; }
  .lb-pg:disabled { cursor: default; opacity: 0.4; }

  /* Scope capsules: the card pops a little on hover; its clay art sits still
     in the bottom-right corner, as on Campaigns and Requests & Approvals */
  .lb-cap { transition: transform .2s cubic-bezier(.16,1,.3,1), box-shadow .2s ease; }
  .lb-cap:hover { transform: scale(1.02); }
  .lb-cap:active { transform: scale(.97); }
  .lb-cap-only:hover, .lb-cap-only:active { transform: none; }

  /* The Big Picture: findings and rows light up, their arrow nudges, on hover */
  .bp-finding, .bp-row { transition: background .15s ease; }
  .bp-finding:hover, .bp-row:hover { background: var(--track) !important; }
  .bp-finding .bp-go svg { transition: transform .2s ease; }
  .bp-finding:hover .bp-go svg { transform: translateX(3px); }
  .bp-finding:hover .bp-go { color: var(--text) !important; }
  .bp-finding:focus-visible, .bp-row:focus-visible, .bp-link:focus-visible, .bp-pick:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
  .bp-link:hover { text-decoration: underline; }

  /* Badges: lift on hover; rows lift a little too */
  .lb-badge-btn img { transition: transform .25s ease; }
  .lb-badge-btn:hover img { transform: translateY(-3px) scale(1.07); }
  .lb-badge-btn:focus-visible { outline: 2px solid var(--text); outline-offset: 3px; border-radius: 999px; }
  .lb-row { transition: box-shadow .15s ease; }
  .lb-row:hover { box-shadow: 0 6px 16px rgba(15,23,42,0.08); }

  /* Department crests: a band of light sweeps across now and then */
  @keyframes lb-shine { 0%, 62% { transform: translateX(-60px) skewX(-18deg); } 100% { transform: translateX(150px) skewX(-18deg); } }
  .lb-shine { animation: lb-shine 5.5s ease-in-out infinite; }

  /* Your standing: the badge turns the card over to your rank, and back */
  .lb-flip { transition: transform .55s cubic-bezier(.2,.75,.25,1); }
  .lb-hero-badge img { transition: transform .25s ease; }
  .lb-hero-badge:hover img { transform: translateY(-3px) scale(1.05); }
  .lb-hero-badge:hover > span { transform: scale(1.04); }
  .lb-hero-badge > span { transition: transform .25s ease; }
  .lb-hero-badge:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }

  /* Viewer's own pill in the footer: click to jump to their page */
  .lb-me { transition: box-shadow .15s ease, transform .15s ease; }
  .lb-me[aria-disabled="false"]:hover { box-shadow: var(--you-glow); transform: translateY(-1px); }

  /* Points rules: drop the one-line descriptions when the rail runs short,
     and tighten the rows when it runs shorter still, so all six fit */
  .lb-rules { container-type: size; }
  /* Narrower windows: the card grows with its rules (size containment would give it no height) */
  @media (max-width: 1023px) { .lb-rules { container-type: normal; } }
  @container (max-height: 360px) { .lb-rule-desc { display: none !important; } }
  @container (max-height: 330px) {
    .lb-rule { padding: 4px 0 !important; }
    .lb-rule-ico { width: 27px !important; height: 27px !important; border-radius: 9px !important; }
  }

  @media (prefers-reduced-motion: reduce) {
    .lb-cap, .lb-cap *, .lb-me, .lb-badge-btn img, .lb-row, .lb-flip, .lb-hero-badge img, .bp-finding, .bp-finding svg, .bp-row { animation: none !important; transition: none !important; }
    .lb-shine { animation: none !important; opacity: 0; }
  }
`;

// A board with no one on it, while the campaigns are read or if there are none.
const EMPTY_BOARD = { podium: { first: null, second: null, third: null }, rows: [], total: 0, youRank: null, sample: false };
// "6 Nov", from the API's ISO date
const dayText = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

const MEDAL = { first: '#E8B30B', second: '#8A94A6', third: '#C2772E' };
const toNum = (s) => Number(String(s).replace(/,/g, '')) || 0;

// The podium: each place's badge stands in a ring of light (`halo` px) on a
// gold, silver or bronze pedestal (`h` px). The badge takes `badge` px of
// height; its picture is a quarter taller, the clear space above the stars
// reaching up out of the box, so the badge itself fills it. Under it, only the
// name, the department and the points: the badge says the level.
const PLACE = {
  first: { w: 196, h: 52, num: 20, badge: 88, halo: 142, av: 60, metal: 'gold', delay: 0.26 },
  second: { w: 176, h: 38, num: 17, badge: 68, halo: 124, av: 50, metal: 'silver', delay: 0.08 },
  third: { w: 176, h: 28, num: 15, badge: 68, halo: 124, av: 50, metal: 'bronze', delay: 0.16 },
};
const BADGE_HEADROOM = 1.25;
// [pedestal fill, numeral colour] for light and dark, and the ring's light.
const METAL = {
  gold: {
    light: ['linear-gradient(180deg, #FBE08A 0%, #E9B949 45%, #C9922A 100%)', '#6B4A00'],
    dark: ['linear-gradient(180deg, #7C5F18 0%, #4A370D 100%)', '#F6D06B'],
    ray: 'rgba(214,160,30,0.30)', glow: 'rgba(255,204,84,0.55)',
  },
  silver: {
    light: ['linear-gradient(180deg, #F3F5F8 0%, #D3D8E0 45%, #AEB6C2 100%)', '#46505E'],
    dark: ['linear-gradient(180deg, #4A515C 0%, #2B3038 100%)', '#D5DAE3'],
    ray: 'rgba(140,150,165,0.26)', glow: 'rgba(205,212,224,0.62)',
  },
  bronze: {
    light: ['linear-gradient(180deg, #F6CFA9 0%, #DE9A63 45%, #B9733E 100%)', '#6A3A16'],
    dark: ['linear-gradient(180deg, #7A4A24 0%, #4A2C14 100%)', '#F0B88A'],
    ray: 'rgba(190,110,50,0.26)', glow: 'rgba(240,172,120,0.50)',
  },
};
const NUMERAL = { first: '1', second: '2', third: '3' };
// The sheet's title tile keeps its pastel in dark mode, as on the app's other
// screens, so its words take the light theme's ink.
const PASTEL_INK = { '--text': '#0F172A', '--muted': '#475569', '--chip': 'rgba(255,255,255,0.72)', '--t-green': '#15803D' };
// DEPT_CODE lives in GlobalComponents/deptCodes.js, shared with Insights.
// Rank (and this week's move) | Badge | Person | Points
const COLS = 'var(--lb-cols)'; // set on .lb-page (FONT_IMPORT), narrower on phones
const ROW_PAD = 14; // row side padding; the column header lines up with it

// L-shape sheet, built like Requests & Approvals: the colour capsule is its own
// rounded tile and the white sheet wraps round it with a small even gap.
// HERO_H is shared with the "Your standing" card so the two line up top and bottom.
const HERO_H = 136;
const CAP_W = 224;
const CAP_H = HERO_H;
const L_GAP = 7;
const L_R = 10;
const FILLET = L_R + L_GAP; // concave corner, concentric with the capsule's
const STAGE_RAISE = 34; // the podium rises this far into the arm, under the switch

// Rows are a fixed height so the page size can be worked out from the space
// the list actually has.
const ROW_H = 48;
const ROW_GAP = 6;
const FIRST_LIST_RANK = 4; // ranks 1–3 stand on the podium

// Department board, worked out from whichever people board is showing: every
// department ranked by average points per person (so team size doesn't decide
// it), in the same row shape as people so the podium and list can show either.
// The viewer's own row (`youRank`) counts for their own department, whatever
// the board says, so their department is always there to find.
// A campaign board ranked on the server brings its departments already
// ranked (`board.depts`, the same rule), as it brings only one page of people.
function boardInsights(board, youDept, youRank) {
  let ranked;
  let everyone;
  if (board.depts) {
    ranked = board.depts.map((d) => ({ dept: d.name, avg: d.avg, n: d.n }));
    everyone = board.total;
  } else {
    const all = [board.podium.first, board.podium.second, board.podium.third, ...board.rows].filter(Boolean);
    const byDept = {};
    all.forEach((r) => {
      const dept = youDept && r.rank === youRank ? youDept : r.dept;
      const d = byDept[dept] || (byDept[dept] = { pts: 0, np: 0, n: 0 });
      if (!r.hidden) { // a live row below zero comes without points
        d.pts += toNum(r.pts);
        d.np += 1;
      }
      d.n += 1;
    });
    ranked = Object.entries(byDept)
      .map(([dept, d]) => ({ dept, avg: d.np ? Math.round(d.pts / d.np) : 0, n: d.n }))
      .sort((a, b) => b.avg - a.avg || a.dept.localeCompare(b.dept));
    everyone = all.length;
  }
  ranked = ranked
    .map((d, i) => ({
      rank: i + 1,
      name: d.dept,
      initials: DEPT_CODE[d.dept] || d.dept.slice(0, 3).toUpperCase(),
      dept: `${d.n.toLocaleString()} ${d.n === 1 ? 'person' : 'people'}`,
      pts: d.avg.toLocaleString(),
      move: ((d.dept.length * 7 + d.n * 3 + everyone) % 7) - 3, // sample week-on-week movement
    }));
  return {
    deptPodium: ranked.length >= 3 ? { first: ranked[0], second: ranked[1], third: ranked[2] } : null,
    deptRows: ranked.slice(3),
    deptTotal: ranked.length,
    youDept: ranked.find((d) => d.name === youDept) || null,
  };
}

const ordinalSuffix = (n) => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return 'th';
  return { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
};

// How each tracked event scores, in the order a person meets them.
const RULES = [
  { event: 'Reported', label: 'Report a phishing email', desc: 'Flag a suspicious email', Icon: Flag },
  { event: 'Trained', label: 'Complete a training', desc: 'Finish an assigned module', Icon: GraduationCap },
  { event: 'Evaluated', label: 'Pass an evaluation', desc: 'Pass the follow-up quiz', Icon: ClipboardCheck },
  { event: 'Opened', label: 'Open a simulation', desc: 'Opening a simulated email', Icon: MailOpen },
  { event: 'Clicked', label: 'Click a simulated link', desc: 'A link inside a simulation', Icon: MousePointerClick },
  { event: 'Compromised', label: 'Submit your details', desc: 'On a fake login page', Icon: KeyRound },
];

// Page buttons with ellipses: 1 … 4 5 6 … 19
function pageList(cur, count) {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const keep = new Set([0, count - 1, cur - 1, cur, cur + 1]);
  if (cur <= 2) [1, 2, 3].forEach((i) => keep.add(i));
  if (cur >= count - 3) [count - 4, count - 3, count - 2].forEach((i) => keep.add(i));
  const pages = [...keep].filter((i) => i >= 0 && i < count).sort((a, b) => a - b);
  const out = [];
  pages.forEach((p, idx) => {
    if (idx > 0 && p - pages[idx - 1] > 1) out.push(`gap-${p}`);
    out.push(p);
  });
  return out;
}

// --- presentational pieces (module scope) ------------------------------------

const Avatar = ({ initials, size = 32, ring, you }) => (
  <span
    className="lb-mono"
    style={{
      width: size, height: size, borderRadius: 999, background: '#fff',
      color: you ? 'var(--you-avatar)' : '#0F172A', fontWeight: 800,
      fontSize: (size >= 58 ? 19 : size >= 48 ? 16 : size >= 30 ? 11.5 : 9.5) * (String(initials).length > 2 ? 0.8 : 1),
      display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      boxShadow: you ? 'inset 0 0 0 2px var(--you)' : ring ? `inset 0 0 0 3px ${ring}` : '0 1px 2px rgba(15,23,42,0.1)',
    }}
  >
    {initials}
  </span>
);

const SPARKLES = [
  { top: -10, left: -16, s: 12, d: 0 },
  { top: -14, right: -10, s: 9, d: 0.6 },
  { bottom: -2, right: -18, s: 10, d: 1.2 },
];

// A level the viewer may not see (below zero, someone else's): a dashed,
// locked shield in the badge's place.
const PrivateLevel = ({ size = 30 }) => (
  <span
    role="img"
    aria-label="Level private"
    data-below-zero-hidden
    style={{ width: size + 8, height: size + 8, borderRadius: 999, border: '1.5px dashed var(--muted)', display: 'grid', placeItems: 'center', opacity: 0.75, flexShrink: 0 }}
  >
    <svg width={size * 0.56} height={size * 0.62} viewBox="0 0 18 20" fill="none" aria-hidden>
      <path d="M9 1 L16.5 4 V9.5 C16.5 14 13.4 17.3 9 19 C4.6 17.3 1.5 14 1.5 9.5 V4 Z" stroke="var(--muted)" strokeWidth="1.5" />
      <rect x="6" y="8.6" width="6" height="5" rx="1" fill="var(--muted)" />
      <path d="M7.3 8.6 V7.4 A1.7 1.7 0 0 1 10.7 7.4 V8.6" stroke="var(--muted)" strokeWidth="1.3" />
    </svg>
  </span>
);

// A badge you can click to open it in All badges.
// `headroom` lets the picture's clear top run up out of the button.
const BadgeButton = ({ level, size, who, onOpen, float = false, glow = false, headroom = 1 }) => (
  <button
    type="button"
    className="lb-badge-btn"
    onClick={() => onOpen(level, who)}
    aria-label={`${who ? `${who}: ` : ''}${levelAltText(level)}. See all badges`}
    title={`${gradeName(level)} · ${rangeText(level)}. Click to see all badges`}
    style={{ position: 'relative', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', lineHeight: 0, display: 'grid', placeItems: 'center' }}
  >
    <span className={float ? 'vs-float' : undefined} style={{ display: 'block', marginTop: -Math.round(size * (headroom - 1)) }}>
      <LevelBadge level={level} size={Math.round(size * headroom)} glow={glow} tilt={false} decorative style={float ? { filter: 'drop-shadow(0 10px 12px rgba(40,20,0,0.30))' } : undefined} />
    </span>
  </button>
);

// DeptCrest lives in GlobalComponents/DeptCrest.jsx, shared with Insights.

const Pedestal = ({ person: p, place, reduce, level, hidden, dept = false, isDark, onBadge }) => {
  const c = PLACE[place];
  const m = METAL[c.metal];
  const [fill, ink] = m[isDark ? 'dark' : 'light'];
  const first = place === 'first';
  const crest = dept && !level; // a department: its crest stands where a badge would
  const flair = first && !reduce && Boolean(level || crest); // sparkles round the champion
  return (
    <motion.div
      initial={reduce ? false : { y: 60, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 150, damping: 17, delay: c.delay }}
      style={{ width: c.w, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}
    >
      <span style={{ position: 'relative', display: 'grid', placeItems: 'center', height: c.badge, width: c.w }}>
        {(level || crest) && (
          <>
            <span
              aria-hidden
              className="vs-rays"
              style={{
                position: 'absolute', left: '50%', top: '50%', width: c.halo, height: c.halo, marginLeft: -c.halo / 2, marginTop: -c.halo / 2, borderRadius: 999, pointerEvents: 'none',
                background: `repeating-conic-gradient(${m.ray} 0deg 5deg, transparent 5deg 15deg)`,
                WebkitMaskImage: 'radial-gradient(circle, #000 28%, transparent 68%)', maskImage: 'radial-gradient(circle, #000 28%, transparent 68%)',
              }}
            />
            <span
              aria-hidden
              style={{ position: 'absolute', left: '50%', top: '50%', width: c.halo * 0.7, height: c.halo * 0.7, marginLeft: -c.halo * 0.35, marginTop: -c.halo * 0.35, borderRadius: 999, pointerEvents: 'none', background: `radial-gradient(circle, ${m.glow} 0%, transparent 70%)` }}
            />
          </>
        )}
        {flair && SPARKLES.map((sp, i) => (
          <motion.span
            key={i}
            aria-hidden
            animate={{ opacity: [0, 1, 0], scale: [0.5, 1, 0.5] }}
            transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut', delay: sp.d }}
            style={{ position: 'absolute', top: sp.top !== undefined ? sp.top + 6 : undefined, left: sp.left !== undefined ? sp.left + 58 : undefined, right: sp.right !== undefined ? sp.right + 58 : undefined, bottom: sp.bottom, lineHeight: 0 }}
          >
            <svg width={sp.s} height={sp.s} viewBox="0 0 24 24" fill={MEDAL.first}><path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z" /></svg>
          </motion.span>
        ))}
        {level ? (
          <BadgeButton level={level} size={c.badge} who={p.name} onOpen={onBadge} float={!reduce} headroom={BADGE_HEADROOM} />
        ) : hidden ? (
          <PrivateLevel size={Math.round(c.badge * 0.5)} />
        ) : crest ? (
          <span role="img" aria-label={`${p.name} crest`} className={reduce ? undefined : 'vs-float'} style={{ display: 'block', position: 'relative' }}>
            <DeptCrest code={p.initials} size={c.badge} metal={c.metal} shine={!reduce} />
          </span>
        ) : (
          <Avatar initials={p.initials} size={c.av} ring={MEDAL[place]} />
        )}
      </span>
      <div style={{ fontSize: first ? 13.5 : 12.5, fontWeight: 800, marginTop: 4, textAlign: 'center', lineHeight: 1.15, color: 'var(--text)' }}>{p.name}</div>
      <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--muted)', marginTop: 1 }}>{p.dept}</div>
      <div style={{ display: 'flex', alignItems: 'center', marginTop: 5 }}>
        <PointsPlate pts={p.pts} hidden={hidden} big={first} />
      </div>
      <div
        style={{
          width: '100%', height: c.h, marginTop: 8, background: fill,
          borderRadius: '14px 14px 0 0', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: isDark ? 'inset 0 2px 0 rgba(255,255,255,0.12)' : 'inset 0 2px 0 rgba(255,255,255,0.7), inset 0 -10px 16px rgba(0,0,0,0.08)',
        }}
      >
        <span className="vs-rank" style={{ fontSize: c.num, fontWeight: 800, color: ink, lineHeight: 1, textShadow: isDark ? 'none' : '0 1px 0 rgba(255,255,255,0.6)' }}>{NUMERAL[place]}</span>
      </div>
    </motion.div>
  );
};

// This week's move, under the rank: up / down with the places, or a dash.
const Move = ({ n }) => {
  if (!n) return <span className="lb-mono" aria-label="No change this week" style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>—</span>;
  const up = n > 0;
  return (
    <span
      aria-label={`${up ? 'Up' : 'Down'} ${Math.abs(n)} this week`}
      style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 1, fontSize: 9.5, fontWeight: 800, lineHeight: 1, color: up ? 'var(--t-green)' : 'var(--t-red)' }}
    >
      <svg width="10" height="8" viewBox="0 0 14 12" aria-hidden><path d={up ? 'M7 1 L13 11 H1 Z' : 'M7 11 L13 1 H1 Z'} fill="currentColor" /></svg>
      <span className="lb-mono">{Math.abs(n)}</span>
    </span>
  );
};

// A ranked row: rank and move, the badge (an avatar for departments), the
// person with their level, the rates, the points.
const RankRow = ({ r, you, level, hidden, people, isDark, onBadge }) => (
  <div
    data-lb-row={r.rank}
    className="lb-row"
    style={{
      height: ROW_H, flexShrink: 0,
      background: you ? 'var(--base)' : 'var(--row)',
      border: you ? '1.5px solid var(--you)' : '1px solid var(--row-hair)',
      borderRadius: 12, display: 'grid', gridTemplateColumns: COLS, gap: 12, alignItems: 'center',
      padding: `0 ${ROW_PAD}px`, boxShadow: you ? 'var(--you-glow)' : 'none',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
      <span
        className="vs-rank"
        style={{ minWidth: 34, height: 30, padding: '0 6px', boxSizing: 'border-box', borderRadius: 9, display: 'grid', placeItems: 'center', fontSize: 12.5, fontWeight: 800, lineHeight: 1, background: you ? 'var(--you)' : 'var(--plate)', color: you ? 'var(--you-ink)' : 'var(--text)' }}
      >
        {r.rank}
      </span>
      <Move n={r.move} />
    </div>
    <div data-row-level={people ? (level ? level.id : 'hidden') : undefined} style={{ display: 'grid', placeItems: 'center' }}>
      {!people ? (
        <DeptCrest code={r.initials} size={36} compact metal={isDark ? 'steelDark' : 'steel'} edge={you ? (isDark ? '#F8FAFC' : '#E60000') : undefined} />
      ) : level ? (
        <BadgeButton level={level} size={38} who={you ? null : r.name} onOpen={onBadge} glow={isDark ? 'dark' : true} />
      ) : (
        <PrivateLevel size={28} />
      )}
    </div>
    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 2 }}>
      <span style={{ fontWeight: 800, fontSize: 12, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.dept}</span>
    </span>
    <div style={{ justifySelf: 'end' }}>
      <PointsPlate pts={r.pts} hidden={hidden} />
    </div>
  </div>
);

// People / Departments switch for the podium, at the top of the sheet's arm.
const STAGES = [{ id: 'people', label: 'Top people' }, { id: 'depts', label: 'Top departments' }];

const StageSwitch = ({ value, onChange, canDepts }) => (
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
    }}
  >
    <div
      role="tablist"
      aria-label="Podium"
      style={{
        display: 'inline-flex',
        padding: 3,
        gap: 2,
        borderRadius: 999,
        background: 'var(--track)',
      }}
    >
      {STAGES.map((st) => {
        const on = value === st.id;
        const disabled = st.id === 'depts' && !canDepts;

        return (
          <motion.button
            key={st.id}
            type="button"
            role="tab"
            aria-selected={on}
            disabled={disabled}
            onClick={() => onChange(st.id)}
            className="lb-pg"

            animate={{
              scale: on ? 1.06 : 1,
            }}

            whileHover={
              !disabled && !on
                ? { scale: 1.03 }
                : undefined
            }

            whileTap={
              !disabled
                ? { scale: 0.97 }
                : undefined
            }

            transition={{
              type: 'spring',
              stiffness: 350,
              damping: 24,
            }}

            style={{
              height: 26,
              padding: '0 13px',
              borderRadius: 999,
              border: 'none',
              cursor: disabled
                ? 'default'
                : on
                  ? 'default'
                  : 'pointer',

              fontSize: 10,
              fontWeight: 700,
              whiteSpace: 'nowrap',

              background: on
                ? 'var(--base)'
                : 'transparent',

              color: on
                ? 'var(--text)'
                : 'var(--muted)',

              boxShadow: on
                ? '0 2px 6px rgba(15,23,42,0.14)'
                : 'none',
            }}
          >
            {st.label}
          </motion.button>
        );
      })}
    </div>
  </div>
);

const Chevron = ({ left }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    <polyline points={left ? '15 6 9 12 15 18' : '9 6 15 12 9 18'} />
  </svg>
);

const pagerBtn = (active) => ({
  minWidth: 28, height: 28, padding: '0 6px', borderRadius: 8, cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  fontSize: 10.5, fontWeight: 800,
  border: active ? '1px solid var(--ink)' : '1px solid var(--hair)',
  background: active ? 'var(--ink)' : 'var(--base)',
  color: active ? 'var(--ink-on)' : 'var(--text)',
});

const Pager = ({ page, pageCount, onPage }) => (
  <nav aria-label="Leaderboard pages" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
    <button type="button" className="lb-pg" aria-label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)} style={pagerBtn(false)}>
      <Chevron left />
    </button>
    {pageList(page, pageCount).map((p) => (typeof p === 'string' ? (
      <span key={p} style={{ minWidth: 18, textAlign: 'center', fontSize: 10.5, fontWeight: 800, color: 'var(--muted)' }}>…</span>
    ) : (
      <button
        key={p}
        type="button"
        className="lb-mono"
        aria-current={p === page ? 'page' : undefined}
        onClick={() => onPage(p)}
        style={pagerBtn(p === page)}
      >
        {p + 1}
      </button>
    )))}
    <button type="button" className="lb-pg" aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)} style={pagerBtn(false)}>
      <Chevron />
    </button>
  </nav>
);

// Your standing, as a card with two sides, each laid out the same way: a line
// on top, then a figure, your badge or medal in the middle, and a figure, then
// a line below. The front is you: your name, your points, your badge and the
// points to your next badge, with the bar to it. Click the badge and the card
// turns over to your rank: this week's move, your place on a gold medal,
// your percentile (never how many are on the board), and what moves you up
// next. The medal turns it round again. Nothing on the card says it turns:
// the badge and the medal lift a little under the
// pointer. No level or badge names on either side. The front's points are your
// own total (what your badge is earned with); the back's rank is on whichever
// board is showing, global or a campaign's.
const StandingCard = ({ name, initials, dept, pts, level, rank, total, move, badgeGoal, rankGoal, isDark }) => {
  const [flipped, setFlipped] = useState(false);
  const turn = () => setFlipped((f) => !f);
  const topPct = rank && total ? Math.max(1, Math.ceil((rank / total) * 100)) : null;
  // the line under the medal: what moves you up next
  const next = !rank ? 'Report a phishing email to get on the board'
    : rank === 1 ? 'You lead the board. Keep it up to stay first'
      : rankGoal ? `${rankGoal.pts.toLocaleString()} ${rankGoal.pts === 1 ? 'pt' : 'pts'} to overtake ${rankGoal.place}${ordinalSuffix(rankGoal.place)} place`
        : 'Every report moves you up';
  const up = move > 0;
  const face = {
    position: 'absolute', inset: 0, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'space-between',
    padding: '9px 16px 11px', background: 'var(--cap-standing)', border: '1px solid var(--standing-edge)', borderRadius: L_R, boxShadow: 'var(--standing-shadow)',
    overflow: 'hidden', backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden',
  };
  const line = { fontSize: 10, fontWeight: 700, color: 'var(--standing-ink)', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.2 };
  const middle = { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', columnGap: 10 };
  const fig = (value, unit, note, color = 'var(--text)', align = 'left') => (
    <div style={{ minWidth: 0, textAlign: align }}>
      <div className="vs-rank" style={{ fontSize: 17, fontWeight: 900, color, lineHeight: 1, whiteSpace: 'nowrap' }}>
        {value}{unit && <span style={{ fontSize: 9, fontWeight: 800, marginLeft: 2 }}>{unit}</span>}
      </div>
      {note && <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--muted)', marginTop: 4, lineHeight: 1.2 }}>{note}</div>}
    </div>
  );
  const suffix = rank ? ordinalSuffix(rank) : '';
  return (
    <div data-lb-standing={flipped ? 'rank' : 'badge'} style={{ flexShrink: 0, height: HERO_H, marginBottom: 10, perspective: 1100 }}>
      <div className="lb-flip" style={{ position: 'relative', width: '100%', height: '100%', transformStyle: 'preserve-3d', transform: flipped ? 'rotateY(180deg)' : 'none' }}>

        {/* front: you and your badge */}
        <div data-lb-face="badge" inert={flipped} style={face}>
          <div style={line}>
            <span style={{ color: 'var(--text)', fontWeight: 800 }}>{name}</span>
            {dept && <span style={{ fontWeight: 600 }}> · {dept}</span>}
          </div>
          <div style={middle}>
            {fig(pts, 'pts', 'Your points')}
            <button
              type="button"
              className="lb-hero-badge"
              onClick={turn}
              aria-label={`Your badge${level ? `: ${levelAltText(level)}` : ''}. Show your rank`}
              style={{
                position: 'relative', width: 84, height: 80, border: 0, padding: 0, margin: 0, borderRadius: 999, cursor: 'pointer',
                background: level ? `radial-gradient(closest-side, ${level.color}${isDark ? '59' : '38'}, transparent 80%)` : 'transparent',
                display: 'grid', placeItems: 'center',
              }}
            >
              {level
                ? <LevelBadge level={level} size={78} tilt={false} glow={isDark ? 'dark' : true} decorative />
                : <Avatar initials={initials} size={52} you />}
            </button>
            {badgeGoal && (badgeGoal.isTop
              ? fig('Top', '', 'Badge reached', 'var(--standing-num)', 'right')
              : fig(badgeGoal.toNext.toLocaleString(), 'pts', 'To next badge', 'var(--standing-num)', 'right'))}
          </div>
          {badgeGoal ? (
            <div role="progressbar" aria-label={badgeGoal.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={badgeGoal.pct} style={{ height: 4, borderRadius: 999, background: 'var(--standing-track)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${badgeGoal.pct}%`, background: 'linear-gradient(90deg,#E8B30B,#F6D06B)', borderRadius: 999 }} />
            </div>
          ) : <span />}
        </div>

        {/* back: your rank */}
        <div data-lb-face="rank" inert={!flipped} style={{ ...face, transform: 'rotateY(180deg)' }}>
          <div style={{ ...line, fontSize: 9, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase' }}>Your rank</div>
          <div style={middle}>
            {move
              ? fig(
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points={up ? '6 15 12 9 18 15' : '6 9 12 15 18 9'} /></svg>
                  {Math.abs(move)}
                </span>,
                '', up ? 'Up this week' : 'Down this week', up ? 'var(--t-green)' : 'var(--t-red)')
              : fig('—', '', 'Same as last week', 'var(--muted)')}
            <button
              type="button"
              className="lb-hero-badge"
              onClick={turn}
              aria-label={rank ? `Rank ${rank}. Show your badge` : 'Show your badge'}
              style={{ width: 84, height: 80, border: 0, padding: 0, margin: 0, background: 'transparent', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
            >
              <span style={{ width: 76, height: 76, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'conic-gradient(from 210deg, #F6D06B, #E8B30B, #B8860B, #E8B30B, #F6D06B)', boxShadow: '0 5px 12px rgba(184,134,11,0.28)' }}>
                <span style={{ width: 63, height: 63, borderRadius: 999, background: 'var(--standing-medal-in)', display: 'grid', placeItems: 'center', lineHeight: 1 }}>
                  <span className="lb-exb" style={{ fontSize: rank && rank > 99 ? 19 : 23, color: 'var(--standing-num)', whiteSpace: 'nowrap' }}>
                    {rank || '—'}<span style={{ fontSize: 10, marginLeft: 1 }}>{suffix}</span>
                  </span>
                </span>
              </span>
            </button>
            {fig(topPct ? `Top ${topPct}%` : '—', '', '', 'var(--standing-num)', 'right')}
          </div>
          <div style={{ ...line, color: 'var(--text)' }}>{next}</div>
        </div>
      </div>
    </div>
  );
};

const Leaderboard = () => {
  const { isDark, user, hasAccess } = useUserType() || {};
  // Phones and tablets: the rail stacks above the board and the page scrolls,
  // instead of the two columns locked to the window.
  const isWide = useIsWide();
  const SIDE = isWide ? 24 : 10; // the sheet's side padding
  const navigate = useNavigate();
  // My Campaigns is for every role but Regular User, who sees Global only.
  const canCampaigns = Boolean(hasAccess && hasAccess('leaderboard-campaigns'));
  // The Big Picture (what the board shows) is for the same staff roles. Staff
  // know how points are given, so How to earn points is for colleagues only.
  const canReports = Boolean(hasAccess && hasAccess('leaderboard-reports'));
  // Its People list names everyone, below-zero levels included, so it is for
  // admins only, as below-zero badges and risk are everywhere else.
  const canSeePeople = Boolean(hasAccess && hasAccess('leaderboard-people'));
  const reduce = useReducedMotion();
  const rules = useGamificationRules();
  const mine = useMyStanding(); // the viewer's points, rank and level
  const viewerRole = user?.role;
  const youDept = mine.department || user?.Department || '';
  const [badges, setBadges] = useState(null); // All badges: null, or { selected, subject }
  const closeBadges = useCallback(() => setBadges(null), []);
  // A badge on the board: open it in All badges, saying whose it is.
  const openBadge = useCallback((level, who) => setBadges({ selected: level.id, subject: who ? { name: who, levelId: level.id } : null }), []);
  // Insights can open The Big Picture directly ("See the people"): on its
  // People, narrowed (`people`: { dept, lure }), with the way back to the
  // view it came from (`back`: { path, label, restore })
  const opening = useLocation().state;
  const back = opening?.back || null;
  const [pickedView, setView] = useState(opening?.view === 'reports' ? 'reports' : 'global'); // 'global' | 'campaign' | 'reports'
  const view = (pickedView === 'campaign' && canCampaigns) || (pickedView === 'reports' && canReports) ? pickedView : 'global';
  const [pictureOf, setPictureOf] = useState('org'); // The Big Picture: 'org' or a campaign id
  const [pictureDays, setPictureDays] = useState(30); // the organisation's period: 30, 60 or 90 days
  const [campaignId, setCampaignId] = useState(null);
  const [page, setPage] = useState(0);
  const [stage, setStage] = useState('people'); // podium shows 'people' or 'depts'
  const [rowsPerPage, setRowsPerPage] = useState(7);
  // the global board, ranked on the server a page at a time (people; the
  // departments come whole)
  const globalBoard = useGlobalBoard(mine.email, user?.role, { page: view === 'global' && stage === 'people' ? page : 0, size: rowsPerPage });
  const boardShown = view !== 'reports';
  // The Big Picture, worked out on the server: the organisation's (also the
  // teaser on the Global view), and a campaign's while one is picked
  const pts = rulePoints(rules.points);
  const orgSource = { role: user?.role, campaign: '', days: pictureDays, pts };
  const campaignSource = { role: user?.role, campaign: pictureOf === 'org' ? '' : pictureOf, days: 30, pts }; // a campaign has no period
  const orgPicture = usePicture(orgSource, canReports && view !== 'campaign').r;
  const campaignState = usePicture(campaignSource, canReports && view === 'reports' && pictureOf !== 'org');
  // My Campaigns: the campaigns, and the chosen one's board, a page at a time
  // (the page follows the people list; the departments come whole)
  const camp = useCampaignsView(user?.role, mine.email, {
    campaign: campaignId || '', page: stage === 'people' ? page : 0, size: rowsPerPage, pts: rulePoints(rules.points), dept: youDept,
  }, canCampaigns && view === 'campaign').view;
  const listRef = useRef(null);

  // Fit the page size to the list's real height; re-run on any resize.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      const h = el.clientHeight;
      setRowsPerPage(Math.max(1, Math.floor((h + ROW_GAP) / (ROW_H + ROW_GAP))));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [boardShown]); // the board's list comes back after The Big Picture: measure it again

  const chooseView = (id) => { setView(id); setPage(0); };
  const chooseCampaign = (id) => { setCampaignId(id); setPage(0); };

  const youName = (user && user.UserName) ? user.UserName : 'You';
  const youInitials = youName.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || 'YOU';

  // the campaigns still open, or (when none is) the latest ones
  const open = useMemo(() => (camp ? ongoing(camp) : []), [camp]);
  const railCampaigns = useMemo(() => (open.length ? open : (camp?.campaigns || []).slice(0, 12)).map((c) => ({ ...c, startedText: dayText(c.started) })), [open, camp]);
  const allCampaigns = useMemo(() => (orgPicture?.campaigns || camp?.campaigns || []).map((c) => ({ ...c, startedText: dayText(c.started) })), [orgPicture, camp]);
  const campaign = useMemo(() => railCampaigns.find((c) => c.id === campaignId) || railCampaigns[0] || null, [railCampaigns, campaignId]);

  // The Big Picture: every campaign's results, read over everyone for the
  // organisation, or over a campaign's own recipients, from what each person
  // did with each email.
  const pictureCampaign = allCampaigns.find((c) => c.id === pictureOf) || null;
  // the picked campaign's own picture, once it has come (not the last one's)
  const campaignPicture = pictureCampaign && campaignState.r?.campaign === pictureCampaign.id ? campaignState.r : null;

  const scope = useMemo(() => {
    if (view === 'global') {
      return { board: globalBoard, youRank: globalBoard.youRank, counter: globalBoard.total.toLocaleString(), counterLabel: 'participants', title: 'Global Leaderboard', sub: 'Everyone ranked across every campaign · all time', live: false };
    }
    if (!campaign || !camp?.board) {
      return { board: EMPTY_BOARD, youRank: null, counter: '0', counterLabel: 'recipients', title: camp ? 'No campaigns yet' : 'Loading campaigns…', sub: '', live: false };
    }
    const b = camp.board;
    return {
      board: b, youRank: b.youRank,
      // the people the campaign was sent to, as the list on the left shows
      counter: (campaign.total ?? b.total).toLocaleString(), counterLabel: 'recipients', title: campaign.name,
      sub: `${campaign.type} · started ${campaign.startedText}`, live: open.some((c) => c.id === campaign.id),
    };
  }, [view, campaign, globalBoard, camp, open]);

  const youRow = useMemo(() => {
    const { podium: top, rows } = scope.board; // the viewer may be on the podium
    // (a board ranked on the server sends the viewer's row, on whatever page)
    const base = scope.board.you || [top.first, top.second, top.third, ...rows].find((r) => r && r.rank === scope.youRank) || { rank: scope.youRank, pts: '—' };
    // The week's movement is sample-only; a live board doesn't track it yet.
    return { ...base, name: youName, dept: youDept || base.dept, initials: youInitials, move: scope.board.sample === false ? base.move || 0 : 3, levelId: mine.level?.id || base.levelId };
  }, [scope, youName, youInitials, youDept, mine.level]);

  const insights = useMemo(() => boardInsights(scope.board, youDept, scope.youRank), [scope, youDept]);
  // Which podium the stage shows; falls back to people if departments can't be ranked.
  const podium = stage === 'depts' && insights.deptPodium
    ? { id: 'depts', board: insights.deptPodium }
    : { id: 'people', board: scope.board.podium };

  // The badge this viewer may see on a row (none on department rows), and
  // whether a total below zero is hidden from them ("Below 0", private badge).
  const levelOf = (row, isYou) => (podium.id === 'people' && row ? visibleLevel(row.levelId, { isSelf: isYou, viewerRole }) : null);
  const belowZeroHidden = (row, isYou) => Boolean(row) && !visibleLevel(row.levelId, { isSelf: isYou, viewerRole }) && (row.hidden || toNum(row.pts) < 0);
  const hiddenOf = (row, isYou) => podium.id === 'people' && belowZeroHidden(row, isYou);

  // Standing vs the person one place above — a small goal + progress bar.
  const standing = useMemo(() => {
    const { podium, rows } = scope.board;
    const above = scope.board.depts // ranked on the server: the place above comes with it
      ? scope.board.above
      : scope.youRank - 1 <= 3
        ? [podium.first, podium.second, podium.third][scope.youRank - 2]
        : rows[scope.youRank - 1 - FIRST_LIST_RANK];
    // No goal when the person above is below zero and theirs isn't ours to see
    // (the gap would give their points away).
    const hiddenAbove = above && !visibleLevel(above.levelId, { viewerRole }) && (above.hidden || toNum(above.pts) < 0);
    const known = hiddenAbove ? null : above;
    const youPts = toNum(youRow.pts);
    const abovePts = known ? toNum(known.pts) : youPts;
    return {
      toNext: known ? Math.max(0, abovePts - youPts) : 0,
      fillPct: abovePts > 0 ? Math.min(100, Math.round((youPts / abovePts) * 100)) : 100,
      nextRank: scope.youRank - 1,
    };
  }, [scope, youRow, viewerRole]);

  // Your standing's goals: the next badge (front of the card, from your own
  // points, always known to you) and the next place (back of the card, when
  // the person above can be shown).
  const badgeGoal = useMemo(() => {
    const pr = mine.level ? progressFor(mine.points) : null;
    if (!pr) return null;
    if (pr.isTop) return { label: 'Top badge reached', pct: 100, isTop: true };
    return { label: `${pr.toNext.toLocaleString()} pts to your next badge`, pct: pr.pct, toNext: pr.toNext };
  }, [mine.level, mine.points]);
  // the points to overtake the place above, when that can be shown
  const rankGoal = standing.toNext > 0 ? { pts: standing.toNext, place: standing.nextRank } : null;

  // The ranked list follows the switch: people, or departments. Either way the
  // viewer is pinned in the footer (their own row, or their department's).
  const list = podium.id === 'depts'
    ? { rows: insights.deptRows, total: insights.deptTotal, noun: 'departments', you: insights.youDept, youRank: insights.youDept ? insights.youDept.rank : 0, units: 'avg pts' }
    : { rows: scope.board.rows, total: scope.board.total, noun: scope.counterLabel, you: scope.youRank ? youRow : null, youRank: scope.youRank || 0, units: 'pts' };

  // Pagination over ranks 4..N (1–3 are on the podium). A campaign's people
  // come a page at a time from the server; every other list is here whole.
  const serverPaged = podium.id === 'people' && Boolean(scope.board.depts);
  const listRows = list.rows;
  const pageCount = serverPaged ? scope.board.pages : Math.max(1, Math.ceil(listRows.length / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);
  const pageStart = safePage * rowsPerPage;
  const pageRows = serverPaged ? listRows : listRows.slice(pageStart, pageStart + rowsPerPage);
  const firstShown = pageRows.length ? pageRows[0].rank : 0;
  const lastShown = pageRows.length ? pageRows[pageRows.length - 1].rank : 0;

  const youOnPodium = list.youRank < FIRST_LIST_RANK;
  const youPage = youOnPodium ? -1 : Math.floor((list.youRank - FIRST_LIST_RANK) / rowsPerPage);
  const youVisible = youOnPodium || youPage === safePage;

  const vars = isDark
    ? { '--bg': 'transparent', '--base': '#1C1E24', '--rail': '#1C1E24', '--text': '#F1F5F9', '--muted': '#9AA6B2', '--hair': 'rgba(255,255,255,0.10)', '--track': 'rgba(255,255,255,0.12)', '--ink': '#F8FAFC', '--ink-on': '#0F172A', '--you': '#F8FAFC', '--you-ink': '#0F172A', '--you-avatar': '#0F172A', '--you-glow': '0 0 0 3px rgba(248,250,252,0.10)', '--chip': 'rgba(255,255,255,0.08)', '--t-green': '#4ADE80', '--t-red': '#F87171', '--t-gold': '#FBBF24', '--c-mint': '#0D271E', '--c-lav': '#22193E', '--c-peach': '#2E200C', '--cap-global': '#D8F3DC', '--cap-camp': '#E0E7FF', '--cap-reports': '#CCF3EE', '--t-reports': '#0F766E', '--cap-standing': '#2E200C', '--standing-edge': 'rgba(255,255,255,0.10)', '--standing-shadow': 'none', '--standing-ink': '#F2C66B', '--standing-num': '#FBD46B', '--standing-track': 'rgba(242,198,107,0.18)', '--standing-plate': 'rgba(255,255,255,0.06)', '--standing-plate-edge': 'rgba(255,255,255,0.10)', '--standing-medal-in': '#241A08', '--row': 'rgba(255,255,255,0.03)', '--row-hair': 'rgba(255,255,255,0.07)', '--plate': 'rgba(255,255,255,0.08)', '--pts-bg': 'rgba(232,179,11,0.12)', '--pts-line': 'rgba(232,179,11,0.35)', '--pts-ink': '#FBD46B' }
    : { '--bg': '#F1F4F8', '--base': '#FFFFFF', '--rail': '#FFFFFF', '--text': '#0F172A', '--muted': '#64748B', '--hair': 'rgba(15,23,42,0.06)', '--track': '#EEF2F6', '--ink': '#0F172A', '--ink-on': '#FFFFFF', '--you': '#E60000', '--you-ink': '#FFFFFF', '--you-avatar': '#E60000', '--you-glow': '0 4px 12px rgba(230,0,0,0.12)', '--chip': 'rgba(255,255,255,0.72)', '--t-green': '#15803D', '--t-red': '#DC2626', '--t-gold': '#B07A12', '--c-mint': '#CEFBEA', '--c-lav': '#ECE8FF', '--c-peach': '#FFEFCE', '--cap-global': '#D8F3DC', '--cap-camp': '#E0E7FF', '--cap-reports': '#D5F5F0', '--t-reports': '#0F766E', '--cap-standing': 'linear-gradient(135deg,#FFF3D6,#FFE6C7)', '--standing-edge': 'transparent', '--standing-shadow': '0 8px 20px rgba(232,179,11,0.16)', '--standing-ink': '#8A5A0A', '--standing-num': '#7A5B12', '--standing-track': 'rgba(176,122,18,0.18)', '--standing-plate': 'rgba(255,255,255,0.75)', '--standing-plate-edge': 'rgba(176,122,18,0.22)', '--standing-medal-in': '#FFFFFF', '--row': '#FFFFFF', '--row-hair': 'rgba(15,23,42,0.08)', '--plate': '#F1F2F5', '--pts-bg': 'linear-gradient(180deg,#FFF8E2,#FFEFC2)', '--pts-line': '#EBCB78', '--pts-ink': '#3F3000' };

  // A scope capsule: a switch between Global and My Campaigns, or, with Global
  // the only view (Regular Users), a plain title card.
  const railCapsule = (id, label, sub, art) => {
    const selected = view === id;
    const Cap = canCampaigns ? 'button' : 'div';
    const compact = canCampaigns;
    const capProps = canCampaigns
      ? { type: 'button', className: 'lb-cap', 'aria-pressed': selected, onClick: () => chooseView(id) }
      : { className: 'lb-cap lb-cap-only' };
    return (
      <Cap
        {...capProps}
        style={{
          position: 'relative', overflow: 'hidden', textAlign: 'left', cursor: canCampaigns ? 'pointer' : 'default', width: '100%', flexShrink: 0,
          borderRadius: L_R, padding: compact ? '13px 16px 14px' : '16px 16px 18px', marginBottom: compact ? 8 : 10, minHeight: compact ? 70 : 96,
          border: selected ? '1px solid transparent' : '1px solid var(--hair)',
          background: selected ? (isDark ? '#FFFFFF' : '#000000') : 'var(--rail)',
          boxShadow: selected ? '0 8px 18px rgba(15,23,42,0.10)' : 'none', color: 'var(--text)',
        }}
      >
        <div style={{ position: 'relative', fontSize: 14, fontWeight: 800, letterSpacing: '-0.01em', color: selected ? (isDark ? '#0f172a' : '#ffffff') : 'var(--text)' }}>{label}</div>
        <div style={{ position: 'relative', fontSize: 9.5, fontWeight: 500, color: selected && isDark ? '#0f172a' : 'var(--muted)', marginTop: 4, lineHeight: 1.35, maxWidth: 170 }}>{sub}</div>
        <img className="lb-art" src={art} alt="" aria-hidden style={{ position: 'absolute', bottom: -8, right: -8, width: compact ? 50 : 56, height: compact ? 50 : 56, objectFit: 'contain', pointerEvents: 'none', userSelect: 'none' }} />
      </Cap>
    );
  };

  return (
    <>
      <style>{FONT_IMPORT}</style>

      {/* Wide: fills <main> exactly; nothing inside lets the page itself scroll. Narrower: the page scrolls. */}
      <div className="lb-page" style={{ ...vars, '--accent': '#E60000', position: 'relative', color: 'var(--text)', width: '100%', height: isWide ? '100%' : 'auto', overflow: isWide ? 'hidden' : 'visible', padding: isWide ? 14 : 10, display: 'flex', flexDirection: 'column', gap: 12, marginTop:'-16px' }}>

        <AnimatePresence>
          {badges && (
            <AllBadges
              key="all-badges"
              current={mine.level}
              points={mine.level ? mine.points : null}
              rank={mine.rank}
              total={mine.total}
              selected={badges.selected}
              subject={badges.subject}
              isDark={isDark}
              onClose={closeBadges}
            />
          )}
        </AnimatePresence>

        {/* top black bar */}
        <div style={{ background: isDark ? '#FFFFFF' : '#000000', color: isDark ? '#000000' : '#FFFFFF', borderRadius: 10, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingLeft: '1.5rem', paddingRight: '1.5rem', flexShrink: 0 }}>
          <span style={{ fontSize: '13.5px', fontWeight: 700, letterSpacing: '-0.025em', textTransform: 'uppercase' }}><span>Leaderboard</span></span>
          <button
            type="button"
            data-lb-back
            onClick={() => (back ? navigate(back.path, { state: { restore: back.restore } }) : navigate('/my-space'))}
            aria-label={back ? `Back to ${back.label}` : 'Back to My Space'}
            className={`h-6 px-3.5 rounded-lg text-[9px] font-voda font-black uppercase tracking-wider ${
                    isDark ? 'bg-black/80 text-white border border-white/10' : 'bg-white/90 text-black'
                  } cursor-pointer transition-all scale-100 active:scale-98`}
          >
            {back ? back.label : 'My Space'}
          </button>
        </div>

        {/* two-column workspace */}
        <div style={{ flex: 1, display: 'flex', flexDirection: isWide ? 'row' : 'column', gap: 12, minHeight: 0 }}>

          {/* LEFT RAIL */}
          <div style={{ width: isWide ? 300 : '100%', flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>

            <StandingCard
              name={youName}
              initials={youInitials}
              dept={youRow.dept}
              pts={mine.level ? Number(mine.points).toLocaleString('en-US') : youRow.pts}
              level={mine.level}
              rank={scope.youRank}
              total={scope.board.total}
              move={youRow.move}
              badgeGoal={badgeGoal}
              rankGoal={rankGoal}
              isDark={isDark}
            />

            {railCapsule('global', 'Global Leaderboard', 'Everyone, every campaign, all time', GlobalTrophy, isDark ? '#4ADE80' : '#15803D')}
            {canCampaigns && railCapsule('campaign', 'My Campaigns', 'Live ranking inside each campaign', CampaignMegaphone, isDark ? '#A5B4FC' : '#4F46E5')}
            {canReports && railCapsule('reports', 'The Big Picture', 'What the board is telling us', ReportsChart, isDark ? '#5EEAD4' : '#0F766E')}

            {/* staff, Global view: the last 30 days in four lines, opening The Big Picture */}
            {view === 'global' && orgPicture && <BigPictureTeaser r={orgPicture} isDark={isDark} onOpen={() => { chooseView('reports'); setPictureOf('org'); }} />}

            {/* colleagues, Global view: how points are earned, read live from the Gamification Engine */}
            {view === 'global' && !canReports && (
              <div className="lb-rules" style={{ flex: isWide ? 1 : 'none', minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--rail)', border: '1px solid var(--hair)', borderRadius: L_R, padding: '14px 16px', overflow: 'hidden' }}>
                <span style={{ flexShrink: 0, fontSize: 13, fontWeight: 800, color: 'var(--text)' }}>How to earn points</span>
                <div style={{ flexShrink: 0, fontSize: 9.5, fontWeight: 600, color: 'var(--muted)', marginTop: 2, marginBottom: 6 }}>
                  {rules.error ? 'Live rules unavailable right now' : 'Live from the Gamification Engine'}
                </div>
                <div style={{ flex: isWide ? 1 : 'none', minHeight: 0, maxHeight: isWide ? 420 : 'none', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  {RULES.map((rule) => {
                    const v = rules.points[rule.event];
                    const tone = v > 0 ? 'var(--t-green)' : v < 0 ? 'var(--t-red)' : 'var(--muted)';
                    const tint = v > 0 ? 'var(--c-mint)' : v < 0 ? 'var(--c-peach)' : 'var(--track)';
                    return (
                      <div key={rule.event} className="lb-rule" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px solid var(--hair)' }}>
                        <span className="lb-rule-ico" style={{ flexShrink: 0, width: 32, height: 32, borderRadius: 10, background: tint, color: tone, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <rule.Icon size={16} strokeWidth={2.3} />
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{rule.label}</div>
                          <div className="lb-rule-desc" style={{ fontSize: 9, fontWeight: 600, color: 'var(--muted)', marginTop: 1 }}>{rule.desc}</div>
                        </div>
                        <span className="lb-mono" style={{ flexShrink: 0, minWidth: 48, textAlign: 'center', fontSize: 11.5, fontWeight: 800, color: tone, background: tint, borderRadius: 999, padding: '4px 8px' }}>
                          {rules.loading ? '…' : formatPoints(v)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* the only scrolling regions on the page: the campaign lists */}
            {view === 'campaign' && (
              <CampaignList
                label={open.length ? `Ongoing campaigns · ${open.length}` : `Latest campaigns · ${railCampaigns.length}`}
                campaigns={railCampaigns}
                selected={campaign?.id}
                onSelect={chooseCampaign}
                meta={(c) => `${c.type} · ${c.total.toLocaleString()} recipients`}
                isDark={isDark}
                tint={{ fill: 'var(--cap-camp)', edge: '#818CF8', glow: 'rgba(129,140,248,0.18)' }}
              />
            )}
            {view === 'reports' && (
              <CampaignList
                label="The big picture of"
                org={{ title: 'The organisation', sub: `Last ${pictureDays} days, everyone on the board`, listLabel: 'Or one campaign' }}
                campaigns={allCampaigns}
                selected={pictureOf}
                onSelect={setPictureOf}
                meta={(c) => `${c.type} · started ${c.startedText}`}
                isDark={isDark}
                tint={{ fill: 'var(--cap-reports)', edge: isDark ? '#5EEAD4' : '#14B8A6', glow: 'rgba(20,184,166,0.18)' }}
              />
            )}
          </div>

          {view === 'reports' && orgPicture && (
            <BigPictureSheet
              r={(pictureCampaign && campaignPicture) || orgPicture}
              source={pictureCampaign && campaignPicture ? campaignSource : orgSource}
              campaign={pictureCampaign && campaignPicture ? pictureCampaign : null}
              isDark={isDark}
              canSeePeople={canSeePeople}
              shell={{ CAP_W, CAP_H, L_GAP, L_R, FILLET, PASTEL_INK }}
              onDays={setPictureDays}
              opening={opening?.people ? { tab: 'people', people: opening.people } : null}
            />
          )}

          {/* RIGHT SHEET — standalone colour capsule; the white sheet wraps round it in an L */}
          {view !== 'reports' && (
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>

            {/* capsule: its own tile, set apart from the sheet by L_GAP (narrower: a full-width tile above it) */}
            <div style={{ ...(isDark ? PASTEL_INK : null), ...(isWide ? { position: 'absolute', top: 0, left: 0, width: CAP_W, height: CAP_H } : { position: 'relative', width: '100%', minHeight: 96, padding: '12px 16px', marginBottom: L_GAP }), zIndex: 2, padding: '0 16px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, background: view === 'global' ? 'var(--cap-global)' : 'var(--cap-camp)', borderRadius: L_R, overflow: 'hidden' }}>
              {scope.live && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 999, background: '#16A34A' }} />
                  <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--t-green)' }}>Live now</span>
                </div>
              )}
              <div style={{ fontSize: view === 'global' ? 14 : 13, fontWeight: 800, letterSpacing: '-0.01em', lineHeight: 1.16, color: 'var(--text)' }}>{scope.title}</div>
              <div style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--muted)', lineHeight: 1.35, maxWidth: 196 }}>{scope.sub}</div>
              <span style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 2, padding: '4px 10px', borderRadius: 999, background: 'var(--chip)', fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>
                <Users size={13} strokeWidth={2.4} />
                <span className="lb-mono" style={{ fontWeight: 800, color: 'var(--text)' }}>{scope.counter}</span>
                {scope.counterLabel}
              </span>
            </div>

            {/* concave fillet joining the arm to the base, following the capsule's corner */}
            <svg aria-hidden width={FILLET} height={FILLET} viewBox={`0 0 ${FILLET} ${FILLET}`} style={{ position: 'absolute', top: CAP_H - L_R, left: CAP_W - L_R, zIndex: 1, display: isWide ? 'block' : 'none' }}>
              <path d={`M 0 ${FILLET} A ${FILLET} ${FILLET} 0 0 0 ${FILLET} 0 V ${FILLET} H 0 Z`} fill="var(--base)" />
            </svg>

            {/* top-right arm of the L: the podium switch, on the sheet's centre line */}
            <div style={{ marginLeft: isWide ? CAP_W + L_GAP : 0, height: isWide ? CAP_H + L_GAP : 'auto', flexShrink: 0, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: isWide ? '18px 24px 0' : `14px ${SIDE}px ${STAGE_RAISE + 14}px`, background: 'var(--base)', borderTop: '1px solid var(--hair)', borderRight: '1px solid var(--hair)', borderRadius: `${L_R}px ${L_R}px 0 0` }}>
              {/* the arm starts CAP_W + L_GAP in, so pull back by half that to centre on the whole sheet */}
              <div style={{
    transform: isWide ? `translate(
      -${(CAP_W + L_GAP) / 2}px,
      -5px
    )` : 'none'
  }}>
                <StageSwitch
                  value={podium.id}
                  onChange={(id) => { setStage(id); setPage(0); }}
                  canDepts={Boolean(insights.deptPodium)}
                />
              </div>
            </div>

            {/* lower base of the L: podium, ranked list, footer */}
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--base)', borderLeft: '1px solid var(--hair)', borderRight: '1px solid var(--hair)', borderBottom: '1px solid var(--hair)', borderRadius: `${L_R}px 0 ${L_R}px ${L_R}px` }}>

              {/* podium, centred on the sheet and lit from below: top people, or top departments via the switch */}
              <div data-podium style={{ flexShrink: 0, marginTop: -STAGE_RAISE, padding: `0 ${SIDE}px 10px`, zoom: isWide ? 1 : 0.64, background: 'radial-gradient(34% 92% at 50% 100%, rgba(232,179,11,0.12), transparent 72%)' }}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`${podium.id}-${view}-${campaignId}`}
                    initial={reduce ? false : { opacity: 0, x: podium.id === 'depts' ? 24 : -24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, x: podium.id === 'depts' ? -24 : 24 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: isWide ? 22 : 8 }}
                  >
                    {!podium.board.first && (
                      // nobody to rank yet: hold the podium's place so the
                      // column header below stays clear of the capsule
                      <div role="status" style={{ height: 150, paddingTop: STAGE_RAISE, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, textAlign: 'center' }}>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text)' }}>Nobody to rank yet</span>
                        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--muted)', maxWidth: 260, lineHeight: 1.4 }}>
                          {view === 'global' ? 'People appear here once they earn points.' : 'Recipients appear here once the campaign\'s emails are delivered.'}
                        </span>
                      </div>
                    )}
                    {podium.board.second && <Pedestal person={podium.board.second} place="second" reduce={reduce} dept={podium.id === 'depts'} isDark={isDark} onBadge={openBadge} level={levelOf(podium.board.second, podium.board.second.rank === list.youRank)} hidden={hiddenOf(podium.board.second, podium.board.second.rank === list.youRank)} />}
                    {podium.board.first && <Pedestal person={podium.board.first} place="first" reduce={reduce} dept={podium.id === 'depts'} isDark={isDark} onBadge={openBadge} level={levelOf(podium.board.first, podium.board.first.rank === list.youRank)} hidden={hiddenOf(podium.board.first, podium.board.first.rank === list.youRank)} />}
                    {podium.board.third && <Pedestal person={podium.board.third} place="third" reduce={reduce} dept={podium.id === 'depts'} isDark={isDark} onBadge={openBadge} level={levelOf(podium.board.third, podium.board.third.rank === list.youRank)} hidden={hiddenOf(podium.board.third, podium.board.third.rank === list.youRank)} />}
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* ranked list — one page at a time, sized to fit */}
              {/* Narrower windows: a fixed page of 8 rows, as the page itself scrolls */}
              <div ref={listRef} style={{ flex: isWide ? 1 : 'none', height: isWide ? undefined : 8 * ROW_H + 7 * ROW_GAP, minHeight: 0, overflow: 'hidden', margin: `0 ${SIDE}px` }}>
                <motion.div
                  key={`${podium.id}-${view}-${campaignId}-${safePage}`}
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  style={{ display: 'flex', flexDirection: 'column', gap: ROW_GAP }}
                >
                  {pageRows.map((r) => {
                    const isYou = r.rank === list.youRank;
                    const row = isYou ? list.you : r;
                    return (
                      <RankRow
                        key={r.rank}
                        r={row}
                        you={isYou}
                        people={podium.id === 'people'}
                        isDark={isDark}
                        onBadge={openBadge}
                        level={levelOf(row, isYou)}
                        hidden={hiddenOf(row, isYou)}
                      />
                    );
                  })}
                </motion.div>
              </div>

              {/* footer: the viewer's rank + their pill, which jumps to their page (left); pagination (right) */}
              <div data-lb-footer style={{ flexShrink: 0, borderTop: '1px solid var(--hair)', padding: `10px ${SIDE}px`, display: 'flex', flexWrap: isWide ? 'nowrap' : 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: isWide ? 16 : 10, background: 'var(--base)', borderRadius: `0 0 ${L_R - 1}px ${L_R - 1}px` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  {list.you && (
                    <>
                      <span className="lb-exb" style={{ fontSize: 20, lineHeight: 1, color: 'var(--you)', whiteSpace: 'nowrap' }}>
                        {list.youRank}<span style={{ fontSize: 11, marginLeft: 1 }}>{ordinalSuffix(list.youRank)}</span>
                      </span>
                      <button
                        type="button"
                        className="lb-me"
                        aria-disabled={youVisible}
                        aria-label={`${list.you?.name}, ${list.youRank}${ordinalSuffix(list.youRank)}${youVisible ? '' : `. Go to my ${podium.id === 'depts' ? "department's " : ''}rank`}`}
                        title={youVisible ? undefined : `Go to my ${podium.id === 'depts' ? "department's " : ''}rank`}
                        onClick={() => { if (!youVisible) setPage(youPage); }}
                        style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, border: '1.5px solid var(--you)', borderRadius: 999, padding: youVisible ? '4px 16px 4px 4px' : '4px 10px 4px 4px', background: 'var(--base)', color: 'var(--text)', cursor: youVisible ? 'default' : 'pointer' }}
                      >
                        {podium.id === 'people' && list.you?.levelId
                          ? <LevelBadge levelId={list.you.levelId} size={26} tilt={false} decorative />
                          : <DeptCrest code={list.you?.initials} size={26} compact metal={isDark ? 'steelDark' : 'steel'} edge={isDark ? '#F8FAFC' : '#E60000'} />}
                        <span style={{ fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{list.you?.name}</span>
                        <span className="vs-rank" style={{ fontSize: 12.5, fontWeight: 800, whiteSpace: 'nowrap' }}>{list.you?.pts} <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)' }}>{list.units}</span></span>
                        {!youVisible && (
                          <span aria-hidden style={{ display: 'flex', color: 'var(--you)' }}><Chevron /></span>
                        )}
                      </button>
                
                    </>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                    Ranks <span className="lb-mono" style={{ color: 'var(--text)', fontWeight: 800 }}>{firstShown}–{lastShown}</span> of {list.total.toLocaleString()} {list.noun}
                  </span>
                  <Pager page={safePage} pageCount={pageCount} onPage={setPage} />
                </div>
              </div>

            </div>
          </div>
          )}
        </div>
      </div>
    </>
  );
};

export default Leaderboard;
