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

const FONT_IMPORT = `
  @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@600;700;800;900&display=swap');
  /* Typography follows the rest of the app (Campaigns, Requests & Approvals, Home):
     Outfit for titles and figures, Tailwind's system sans for everything else. */
  .lb-page { font-family: ui-sans-serif, system-ui, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'; --lb-cols: 82px 50px minmax(0, 1fr) 112px; }
  .lb-exb, .lb-title, .lb-page .vs-rank { font-family: 'Outfit', sans-serif; }
  .lb-exb  { font-weight: 800; }
  .lb-title { font-weight: 800; letter-spacing: -0.025em; }
  .lb-mono { font-family: 'Outfit', sans-serif; font-variant-numeric: tabular-nums; }
  /* Phones and tablets: narrower rank and points columns, so the name keeps room */
  @media (max-width: 1023px) { .lb-page { --lb-cols: 52px 40px minmax(0, 1fr) 80px; } }

  /* Theme tokens: light (default) and dark (.lb-dark) */
  .lb-page {
    --accent: #E60000;
    --bg: #F1F4F8; --base: #FFFFFF; --rail: #FFFFFF; --text: #0F172A; --muted: #64748B;
    --hair: rgba(15,23,42,0.06); --track: #EEF2F6; --ink: #0F172A; --ink-on: #FFFFFF;
    --you: #E60000; --you-ink: #FFFFFF; --you-avatar: #E60000; --you-glow: 0 4px 12px rgba(230,0,0,0.12);
    --chip: rgba(255,255,255,0.72); --t-green: #15803D; --t-red: #DC2626; --t-gold: #B07A12;
    --c-mint: #CEFBEA; --c-lav: #ECE8FF; --c-peach: #FFEFCE;
    --cap-global: #D8F3DC; --cap-camp: #E0E7FF; --cap-reports: #D5F5F0; --t-reports: #0F766E;
    --cap-standing: linear-gradient(135deg,#FFF3D6,#FFE6C7); --standing-edge: transparent;
    --standing-shadow: 0 8px 20px rgba(232,179,11,0.16); --standing-ink: #8A5A0A; --standing-num: #7A5B12;
    --standing-track: rgba(176,122,18,0.18); --standing-plate: rgba(255,255,255,0.75);
    --standing-plate-edge: rgba(176,122,18,0.22); --standing-medal-in: #FFFFFF;
    --row: #FFFFFF; --row-hair: rgba(15,23,42,0.08); --plate: #F1F2F5;
    --pts-bg: linear-gradient(180deg,#FFF8E2,#FFEFC2); --pts-line: #EBCB78; --pts-ink: #3F3000;
  }
  .lb-page.lb-dark {
    --bg: transparent; --base: #1C1E24; --rail: #1C1E24; --text: #F1F5F9; --muted: #9AA6B2;
    --hair: rgba(255,255,255,0.10); --track: rgba(255,255,255,0.12); --ink: #F8FAFC; --ink-on: #0F172A;
    --you: #F8FAFC; --you-ink: #0F172A; --you-avatar: #0F172A; --you-glow: 0 0 0 3px rgba(248,250,252,0.10);
    --chip: rgba(255,255,255,0.08); --t-green: #4ADE80; --t-red: #F87171; --t-gold: #FBBF24;
    --c-mint: #0D271E; --c-lav: #22193E; --c-peach: #2E200C;
    --cap-global: #D8F3DC; --cap-camp: #E0E7FF; --cap-reports: #CCF3EE; --t-reports: #0F766E;
    --cap-standing: #2E200C; --standing-edge: rgba(255,255,255,0.10); --standing-shadow: none;
    --standing-ink: #F2C66B; --standing-num: #FBD46B; --standing-track: rgba(242,198,107,0.18);
    --standing-plate: rgba(255,255,255,0.06); --standing-plate-edge: rgba(255,255,255,0.10);
    --standing-medal-in: #241A08;
    --row: rgba(255,255,255,0.03); --row-hair: rgba(255,255,255,0.07); --plate: rgba(255,255,255,0.08);
    --pts-bg: rgba(232,179,11,0.12); --pts-line: rgba(232,179,11,0.35); --pts-ink: #FBD46B;
  }
  /* The sheet's title tile keeps its pastel in dark mode, so its words take the light theme's ink */
  .lb-pastel { --text: #0F172A; --muted: #475569; --chip: rgba(255,255,255,0.72); --t-green: #15803D; }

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

const toNum = (s) => Number(String(s).replace(/,/g, '')) || 0;

// The ring round an avatar on the podium, by place (gold, silver, bronze).
const RING = {
  first: 'shadow-[inset_0_0_0_3px_#E8B30B]',
  second: 'shadow-[inset_0_0_0_3px_#8A94A6]',
  third: 'shadow-[inset_0_0_0_3px_#C2772E]',
};
// Avatar sizes in use: [box, font, font when the initials are 3+ letters]
const AVATAR = {
  60: ['h-[60px] w-[60px]', 'text-[19px]', 'text-[15.2px]'],
  52: ['h-[52px] w-[52px]', 'text-[16px]', 'text-[12.8px]'],
  50: ['h-[50px] w-[50px]', 'text-[16px]', 'text-[12.8px]'],
  32: ['h-[32px] w-[32px]', 'text-[11.5px]', 'text-[9.2px]'],
};
// PrivateLevel sizes in use: the dashed circle is the badge size + 8px
const PRIVATE_BOX = {
  44: 'h-[52px] w-[52px]',
  34: 'h-[42px] w-[42px]',
  30: 'h-[38px] w-[38px]',
  28: 'h-[36px] w-[36px]',
};
// The podium badge's picture is a quarter taller (BADGE_HEADROOM), the clear
// space above the stars reaching up out of the box: Math.round(size * 0.25).
const BADGE_HEADROOM = 1.25;
const BADGE_LIFT = { 88: '-mt-[22px]', 68: '-mt-[17px]' };

// The podium: each place's badge stands in a ring of light on a gold, silver
// or bronze pedestal. Every size below is a full class name, per place.
//   w: column · box: the badge's box · halo / glow: ring of light, centred
//   ped: pedestal height · num: pedestal numeral size
const PLACE = {
  first: {
    w: 'w-[196px]', box: 'h-[88px] w-[196px]',
    halo: 'h-[142px] w-[142px] -ml-[71px] -mt-[71px]', glow: 'h-[99.4px] w-[99.4px] -ml-[49.7px] -mt-[49.7px]',
    ped: 'h-[52px]', num: 'text-[20px]', badge: 88, av: 60, metal: 'gold', delay: 0.26,
  },
  second: {
    w: 'w-[176px]', box: 'h-[68px] w-[176px]',
    halo: 'h-[124px] w-[124px] -ml-[62px] -mt-[62px]', glow: 'h-[86.8px] w-[86.8px] -ml-[43.4px] -mt-[43.4px]',
    ped: 'h-[38px]', num: 'text-[17px]', badge: 68, av: 50, metal: 'silver', delay: 0.08,
  },
  third: {
    w: 'w-[176px]', box: 'h-[68px] w-[176px]',
    halo: 'h-[124px] w-[124px] -ml-[62px] -mt-[62px]', glow: 'h-[86.8px] w-[86.8px] -ml-[43.4px] -mt-[43.4px]',
    ped: 'h-[28px]', num: 'text-[15px]', badge: 68, av: 50, metal: 'bronze', delay: 0.16,
  },
};
// Per metal: [pedestal fill, numeral colour] for light and dark, the sunburst
// rays, and the glow behind the badge.
const MASK = '[-webkit-mask-image:radial-gradient(circle,#000_28%,transparent_68%)] [mask-image:radial-gradient(circle,#000_28%,transparent_68%)]';
const METAL = {
  gold: {
    light: ['bg-[linear-gradient(180deg,#FBE08A_0%,#E9B949_45%,#C9922A_100%)]', 'text-[#6B4A00]'],
    dark: ['bg-[linear-gradient(180deg,#7C5F18_0%,#4A370D_100%)]', 'text-[#F6D06B]'],
    ray: 'bg-[repeating-conic-gradient(rgba(214,160,30,0.30)_0deg_5deg,transparent_5deg_15deg)]',
    glow: 'bg-[radial-gradient(circle,rgba(255,204,84,0.55)_0%,transparent_70%)]',
  },
  silver: {
    light: ['bg-[linear-gradient(180deg,#F3F5F8_0%,#D3D8E0_45%,#AEB6C2_100%)]', 'text-[#46505E]'],
    dark: ['bg-[linear-gradient(180deg,#4A515C_0%,#2B3038_100%)]', 'text-[#D5DAE3]'],
    ray: 'bg-[repeating-conic-gradient(rgba(140,150,165,0.26)_0deg_5deg,transparent_5deg_15deg)]',
    glow: 'bg-[radial-gradient(circle,rgba(205,212,224,0.62)_0%,transparent_70%)]',
  },
  bronze: {
    light: ['bg-[linear-gradient(180deg,#F6CFA9_0%,#DE9A63_45%,#B9733E_100%)]', 'text-[#6A3A16]'],
    dark: ['bg-[linear-gradient(180deg,#7A4A24_0%,#4A2C14_100%)]', 'text-[#F0B88A]'],
    ray: 'bg-[repeating-conic-gradient(rgba(190,110,50,0.26)_0deg_5deg,transparent_5deg_15deg)]',
    glow: 'bg-[radial-gradient(circle,rgba(240,172,120,0.50)_0%,transparent_70%)]',
  },
};
const NUMERAL = { first: '1', second: '2', third: '3' };
// Kept for BigPictureSheet (`shell`): the same pastel ink as the `.lb-pastel` class.
const PASTEL_INK = { '--text': '#0F172A', '--muted': '#475569', '--chip': 'rgba(255,255,255,0.72)', '--t-green': '#15803D' };
// DEPT_CODE lives in GlobalComponents/deptCodes.js, shared with Insights.

// L-shape sheet, built like Requests & Approvals: the colour capsule is its own
// rounded tile and the white sheet wraps round it with a small even gap.
// These numbers are handed to BigPictureSheet (`shell`) and drive the fillet
// SVG, so they stay as constants. The classes that match them are noted where
// they appear: CAP_W 224, CAP_H 136, L_GAP 7, L_R 10.
const HERO_H = 136;
const CAP_W = 224;
const CAP_H = HERO_H;
const L_GAP = 7;
const L_R = 10;
const FILLET = L_R + L_GAP; // concave corner, concentric with the capsule's
// STAGE_RAISE (34px): the podium rises this far into the arm, under the switch.
// Used below as `-mt-[34px]`, `pt-[34px]` and (34 + 14 = 48) `pb-[48px]`.

// Rows are a fixed height so the page size can be worked out from the space
// the list actually has. ROW_H 48 = `h-[48px]`; ROW_GAP 6 = `gap-1.5`.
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

// `ring` is a full shadow class from RING; without it, a soft drop shadow.
const Avatar = ({ initials, size = 32, ring, you }) => {
  const [box, font, fontLong] = AVATAR[size] || AVATAR[32];
  const shadow = you ? 'shadow-[inset_0_0_0_2px_var(--you)]' : ring || 'shadow-[0_1px_2px_rgba(15,23,42,0.1)]';
  return (
    <span
      className={`lb-mono flex shrink-0 items-center justify-center rounded-full bg-white font-extrabold ${box} ${String(initials).length > 2 ? fontLong : font} ${you ? 'text-[color:var(--you-avatar)]' : 'text-[#0F172A]'} ${shadow}`}
    >
      {initials}
    </span>
  );
};

const SPARKLES = [
  { pos: 'top-[-4px] left-[42px]', s: 12, d: 0 },
  { pos: 'top-[-8px] right-[48px]', s: 9, d: 0.6 },
  { pos: 'bottom-[-2px] right-[40px]', s: 10, d: 1.2 },
];

// A level the viewer may not see (below zero, someone else's): a dashed,
// locked shield in the badge's place.
const PrivateLevel = ({ size = 30 }) => (
  <span
    role="img"
    aria-label="Level private"
    data-below-zero-hidden
    className={`grid shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-[color:var(--muted)] opacity-75 ${PRIVATE_BOX[size] || PRIVATE_BOX[30]}`}
  >
    <svg width={size * 0.56} height={size * 0.62} viewBox="0 0 18 20" fill="none" aria-hidden>
      <path d="M9 1 L16.5 4 V9.5 C16.5 14 13.4 17.3 9 19 C4.6 17.3 1.5 14 1.5 9.5 V4 Z" stroke="var(--muted)" strokeWidth="1.5" />
      <rect x="6" y="8.6" width="6" height="5" rx="1" fill="var(--muted)" />
      <path d="M7.3 8.6 V7.4 A1.7 1.7 0 0 1 10.7 7.4 V8.6" stroke="var(--muted)" strokeWidth="1.3" />
    </svg>
  </span>
);

// A badge you can click to open it in All badges.
// `headroom` lets the picture's clear top run up out of the button. The
// floating podium badge's drop shadow sits on its wrapper (same look as before).
const BadgeButton = ({ level, size, who, onOpen, float = false, glow = false, headroom = 1 }) => (
  <button
    type="button"
    className="lb-badge-btn relative grid cursor-pointer place-items-center border-0 bg-transparent p-0 leading-[0]"
    onClick={() => onOpen(level, who)}
    aria-label={`${who ? `${who}: ` : ''}${levelAltText(level)}. See all badges`}
    title={`${gradeName(level)} · ${rangeText(level)}. Click to see all badges`}
  >
    <span className={`block ${float ? 'vs-float drop-shadow-[0_10px_12px_rgba(40,20,0,0.30)]' : ''} ${headroom > 1 ? BADGE_LIFT[size] || '' : ''}`}>
      <LevelBadge level={level} size={Math.round(size * headroom)} glow={glow} tilt={false} decorative />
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
      className={`flex shrink-0 flex-col items-center ${c.w}`}
    >
      <span className={`relative grid place-items-center ${c.box}`}>
        {(level || crest) && (
          <>
            <span
              aria-hidden
              className={`vs-rays pointer-events-none absolute left-1/2 top-1/2 rounded-full ${c.halo} ${m.ray} ${MASK}`}
            />
            <span
              aria-hidden
              className={`pointer-events-none absolute left-1/2 top-1/2 rounded-full ${c.glow} ${m.glow}`}
            />
          </>
        )}
        {flair && SPARKLES.map((sp, i) => (
          <motion.span
            key={i}
            aria-hidden
            animate={{ opacity: [0, 1, 0], scale: [0.5, 1, 0.5] }}
            transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut', delay: sp.d }}
            className={`absolute leading-[0] ${sp.pos}`}
          >
            <svg width={sp.s} height={sp.s} viewBox="0 0 24 24" fill="#E8B30B"><path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z" /></svg>
          </motion.span>
        ))}
        {level ? (
          <BadgeButton level={level} size={c.badge} who={p.name} onOpen={onBadge} float={!reduce} headroom={BADGE_HEADROOM} />
        ) : hidden ? (
          <PrivateLevel size={Math.round(c.badge * 0.5)} />
        ) : crest ? (
          <span role="img" aria-label={`${p.name} crest`} className={`relative block ${reduce ? '' : 'vs-float'}`}>
            <DeptCrest code={p.initials} size={c.badge} metal={c.metal} shine={!reduce} />
          </span>
        ) : (
          <Avatar initials={p.initials} size={c.av} ring={RING[place]} />
        )}
      </span>
      <div className={`mt-1 text-center font-extrabold leading-[1.15] text-[color:var(--text)] ${first ? 'text-[13.5px]' : 'text-[12.5px]'}`}>{p.name}</div>
      <div className="mt-px text-[10.5px] font-semibold text-[color:var(--muted)]">{p.dept}</div>
      <div className="mt-[5px] flex items-center">
        <PointsPlate pts={p.pts} hidden={hidden} big={first} />
      </div>
      <div
        className={`mt-2 flex w-full items-center justify-center rounded-t-[14px] ${c.ped} ${fill} ${isDark ? 'shadow-[inset_0_2px_0_rgba(255,255,255,0.12)]' : 'shadow-[inset_0_2px_0_rgba(255,255,255,0.7),inset_0_-10px_16px_rgba(0,0,0,0.08)]'}`}
      >
        <span className={`vs-rank font-extrabold leading-none ${c.num} ${ink} ${isDark ? '[text-shadow:none]' : '[text-shadow:0_1px_0_rgba(255,255,255,0.6)]'}`}>
          {NUMERAL[place]}
        </span>
      </div>
    </motion.div>
  );
};

// This week's move, under the rank: up / down with the places, or a dash.
const Move = ({ n }) => {
  if (!n) return <span className="lb-mono text-[10px] font-bold text-[color:var(--muted)]" aria-label="No change this week">—</span>;
  const up = n > 0;
  return (
    <span
      aria-label={`${up ? 'Up' : 'Down'} ${Math.abs(n)} this week`}
      className={`inline-flex flex-col items-center gap-px text-[9.5px] font-extrabold leading-none ${up ? 'text-[color:var(--t-green)]' : 'text-[color:var(--t-red)]'}`}
    >
      <svg width="10" height="8" viewBox="0 0 14 12" aria-hidden><path d={up ? 'M7 1 L13 11 H1 Z' : 'M7 11 L13 1 H1 Z'} fill="currentColor" /></svg>
      <span className="lb-mono">{Math.abs(n)}</span>
    </span>
  );
};

// A ranked row: rank and move, the badge (an avatar for departments), the
// person with their level, the points. Columns come from --lb-cols (set on
// .lb-page in the <style> block, narrower on phones). The shadow classes are
// `!important` so they keep winning over the .lb-row:hover rule, exactly as
// the old inline box-shadow did.
const RankRow = ({ r, you, level, hidden, people, isDark, onBadge }) => (
  <div
    data-lb-row={r.rank}
    className={`lb-row grid h-[48px] shrink-0 grid-cols-[var(--lb-cols)] items-center gap-3 rounded-xl px-[14px] ${you ? 'border-[1.5px] border-[color:var(--you)] bg-[color:var(--base)] ![box-shadow:var(--you-glow)]' : 'border border-[color:var(--row-hair)] bg-[color:var(--row)] !shadow-none'}`}
  >
    <div className="flex items-center gap-[9px]">
      <span
        className={`vs-rank box-border grid h-[30px] min-w-[34px] place-items-center rounded-[9px] px-1.5 text-[12.5px] font-extrabold leading-none ${you ? 'bg-[color:var(--you)] text-[color:var(--you-ink)]' : 'bg-[color:var(--plate)] text-[color:var(--text)]'}`}
      >
        {r.rank}
      </span>
      <Move n={r.move} />
    </div>
    <div data-row-level={people ? (level ? level.id : 'hidden') : undefined} className="grid place-items-center">
      {!people ? (
        <DeptCrest code={r.initials} size={36} compact metal={isDark ? 'steelDark' : 'steel'} edge={you ? (isDark ? '#F8FAFC' : '#E60000') : undefined} />
      ) : level ? (
        <BadgeButton level={level} size={38} who={you ? null : r.name} onOpen={onBadge} glow={isDark ? 'dark' : true} />
      ) : (
        <PrivateLevel size={28} />
      )}
    </div>
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[12px] font-extrabold text-[color:var(--text)]">{r.name}</span>
      <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[10px] font-semibold text-[color:var(--muted)]">{r.dept}</span>
    </span>
    <div className="justify-self-end">
      <PointsPlate pts={r.pts} hidden={hidden} />
    </div>
  </div>
);

// People / Departments switch for the podium, at the top of the sheet's arm.
const STAGES = [{ id: 'people', label: 'Top people' }, { id: 'depts', label: 'Top departments' }];

const StageSwitch = ({ value, onChange, canDepts }) => (
  <div className="flex flex-col items-center">
    <div role="tablist" aria-label="Podium" className="inline-flex gap-0.5 rounded-full bg-[color:var(--track)] p-[3px]">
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
            className={`lb-pg h-[26px] whitespace-nowrap rounded-full border-0 px-[13px] text-[10px] font-bold ${disabled || on ? 'cursor-default' : 'cursor-pointer'} ${on ? 'bg-[color:var(--base)] text-[color:var(--text)] shadow-[0_2px_6px_rgba(15,23,42,0.14)]' : 'bg-transparent text-[color:var(--muted)] shadow-none'}`}
            animate={{ scale: on ? 1.06 : 1 }}
            whileHover={!disabled && !on ? { scale: 1.03 } : undefined}
            whileTap={!disabled ? { scale: 0.97 } : undefined}
            transition={{ type: 'spring', stiffness: 350, damping: 24 }}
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

const pagerBtn = (active) => `inline-flex h-[28px] min-w-[28px] cursor-pointer items-center justify-center rounded-lg border px-1.5 text-[10.5px] font-extrabold ${
  active
    ? 'border-[color:var(--ink)] bg-[color:var(--ink)] text-[color:var(--ink-on)]'
    : 'border-[color:var(--hair)] bg-[color:var(--base)] text-[color:var(--text)]'
}`;

const Pager = ({ page, pageCount, onPage }) => (
  <nav aria-label="Leaderboard pages" className="flex items-center gap-1">
    <button type="button" className={`lb-pg ${pagerBtn(false)}`} aria-label="Previous page" disabled={page === 0} onClick={() => onPage(page - 1)}>
      <Chevron left />
    </button>
    {pageList(page, pageCount).map((p) => (typeof p === 'string' ? (
      <span key={p} className="min-w-[18px] text-center text-[10.5px] font-extrabold text-[color:var(--muted)]">…</span>
    ) : (
      <button
        key={p}
        type="button"
        className={`lb-mono ${pagerBtn(p === page)}`}
        aria-current={p === page ? 'page' : undefined}
        onClick={() => onPage(p)}
      >
        {p + 1}
      </button>
    )))}
    <button type="button" className={`lb-pg ${pagerBtn(false)}`} aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)}>
      <Chevron />
    </button>
  </nav>
);

// Your standing, as a card with two sides, each laid out the same way: a line
// on top, then a figure, your badge or medal in the middle, and a figure, then
// a line below. The front is you; click the badge and the card turns over to
// your rank. The medal turns it round again. No level or badge names on either
// side. The front's points are your own total; the back's rank is on whichever
// board is showing, global or a campaign's.
const FACE = 'absolute inset-0 box-border flex flex-col items-stretch justify-between overflow-hidden rounded-[10px] border border-[color:var(--standing-edge)] px-4 pb-[11px] pt-[9px] [background:var(--cap-standing)] [box-shadow:var(--standing-shadow)] [backface-visibility:hidden] [-webkit-backface-visibility:hidden]';
const LINE = 'overflow-hidden text-ellipsis whitespace-nowrap text-center leading-[1.2]';
const MIDDLE = 'grid grid-cols-[1fr_auto_1fr] items-center gap-x-2.5';

// A figure with its small note. `tone` is a full text-colour class.
const fig = (value, unit, note, tone = 'text-[color:var(--text)]', align = 'left') => (
  <div className={`min-w-0 ${align === 'right' ? 'text-right' : 'text-left'}`}>
    <div className={`vs-rank whitespace-nowrap text-[17px] font-black leading-none ${tone}`}>
      {value}{unit && <span className="ml-0.5 text-[9px] font-extrabold">{unit}</span>}
    </div>
    {note && <div className="mt-1 text-[8.5px] font-bold leading-[1.2] tracking-[0.04em] text-[color:var(--muted)]">{note}</div>}
  </div>
);

const TONE_NUM = 'text-[color:var(--standing-num)]';
const TONE_GREEN = 'text-[color:var(--t-green)]';
const TONE_RED = 'text-[color:var(--t-red)]';
const TONE_MUTED = 'text-[color:var(--muted)]';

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
  const suffix = rank ? ordinalSuffix(rank) : '';
  return (
    <div data-lb-standing={flipped ? 'rank' : 'badge'} className="mb-2.5 h-[136px] shrink-0 [perspective:1100px]">
      <div className={`lb-flip relative h-full w-full [transform-style:preserve-3d] ${flipped ? '[transform:rotateY(180deg)]' : ''}`}>

        {/* front: you and your badge */}
        <div data-lb-face="badge" inert={flipped} className={FACE}>
          <div className={`${LINE} text-[10px] font-bold text-[color:var(--standing-ink)]`}>
            <span className="font-extrabold text-[color:var(--text)]">{name}</span>
            {dept && <span className="font-semibold"> · {dept}</span>}
          </div>
          <div className={MIDDLE}>
            {fig(pts, 'pts', 'Your points')}
            {/* DATA-DRIVEN: the glow behind your badge uses the level's own colour (level.color),
                which comes from the API, so it can't be a build-time class. */}
            <button
              type="button"
              className={`lb-hero-badge relative m-0 grid h-[80px] w-[84px] cursor-pointer place-items-center rounded-full border-0 p-0 ${level ? '' : 'bg-transparent'}`}
              onClick={turn}
              aria-label={`Your badge${level ? `: ${levelAltText(level)}` : ''}. Show your rank`}
              style={level ? { background: `radial-gradient(closest-side, ${level.color}${isDark ? '59' : '38'}, transparent 80%)` } : undefined}
            >
              {level
                ? <LevelBadge level={level} size={78} tilt={false} glow={isDark ? 'dark' : true} decorative />
                : <Avatar initials={initials} size={52} you />}
            </button>
            {badgeGoal && (badgeGoal.isTop
              ? fig('Top', '', 'Badge reached', TONE_NUM, 'right')
              : fig(badgeGoal.toNext.toLocaleString(), 'pts', 'To next badge', TONE_NUM, 'right'))}
          </div>
          {badgeGoal ? (
            <div role="progressbar" aria-label={badgeGoal.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={badgeGoal.pct} className="h-1 overflow-hidden rounded-full bg-[color:var(--standing-track)]">
              {/* DATA-DRIVEN: the bar's width is the live progress percentage. */}
              <div className="h-full rounded-full bg-[linear-gradient(90deg,#E8B30B,#F6D06B)]" style={{ width: `${badgeGoal.pct}%` }} />
            </div>
          ) : <span />}
        </div>

        {/* back: your rank */}
        <div data-lb-face="rank" inert={!flipped} className={`${FACE} [transform:rotateY(180deg)]`}>
          <div className={`${LINE} text-[9px] font-extrabold uppercase tracking-[0.12em] text-[color:var(--standing-ink)]`}>Your rank</div>
          <div className={MIDDLE}>
            {move
              ? fig(
                <span className="inline-flex items-center gap-[3px]">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points={up ? '6 15 12 9 18 15' : '6 9 12 15 18 9'} /></svg>
                  {Math.abs(move)}
                </span>,
                '', up ? 'Up this week' : 'Down this week', up ? TONE_GREEN : TONE_RED)
              : fig('—', '', 'Same as last week', TONE_MUTED)}
            <button
              type="button"
              className="lb-hero-badge m-0 grid h-[80px] w-[84px] cursor-pointer place-items-center border-0 bg-transparent p-0"
              onClick={turn}
              aria-label={rank ? `Rank ${rank}. Show your badge` : 'Show your badge'}
            >
              <span className="grid h-[76px] w-[76px] place-items-center rounded-full bg-[conic-gradient(from_210deg,#F6D06B,#E8B30B,#B8860B,#E8B30B,#F6D06B)] shadow-[0_5px_12px_rgba(184,134,11,0.28)]">
                <span className="grid h-[63px] w-[63px] place-items-center rounded-full bg-[color:var(--standing-medal-in)] leading-none">
                  <span className={`lb-exb whitespace-nowrap text-[color:var(--standing-num)] ${rank && rank > 99 ? 'text-[19px]' : 'text-[23px]'}`}>
                    {rank || '—'}<span className="ml-px text-[10px]">{suffix}</span>
                  </span>
                </span>
              </span>
            </button>
            {fig(topPct ? `Top ${topPct}%` : '—', '', '', TONE_NUM, 'right')}
          </div>
          <div className={`${LINE} text-[10px] font-bold text-[color:var(--text)]`}>{next}</div>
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
  const sideX = isWide ? 'px-6' : 'px-[10px]'; // the sheet's side padding (24 / 10)
  const sideMx = isWide ? 'mx-6' : 'mx-[10px]'; // and the list's side margin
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

  // A scope capsule: a switch between Global and My Campaigns, or, with Global
  // the only view (Regular Users), a plain title card.
  const railCapsule = (id, label, sub, art) => {
    const selected = view === id;
    const Cap = canCampaigns ? 'button' : 'div';
    const compact = canCampaigns;
    const capProps = canCampaigns
      ? { type: 'button', 'aria-pressed': selected, onClick: () => chooseView(id) }
      : {};
    const capClass = [
      'relative w-full shrink-0 overflow-hidden rounded-[10px] text-left text-[color:var(--text)]',
      canCampaigns ? 'lb-cap cursor-pointer' : 'lb-cap lb-cap-only cursor-default',
      compact ? 'mb-2 min-h-[70px] px-4 pb-[14px] pt-[13px]' : 'mb-2.5 min-h-[96px] px-4 pb-[18px] pt-4',
      selected
        ? `border border-transparent shadow-[0_8px_18px_rgba(15,23,42,0.10)] ${isDark ? 'bg-white' : 'bg-black'}`
        : 'border border-[color:var(--hair)] bg-[color:var(--rail)] shadow-none',
    ].join(' ');
    return (
      <Cap {...capProps} className={capClass}>
        <div className={`lb-title relative text-[14px] leading-tight ${selected ? (isDark ? 'text-[#0f172a]' : 'text-white') : 'text-[color:var(--text)]'}`}>{label}</div>
        <div className={`relative mt-1 max-w-[170px] text-[9.5px] font-medium leading-[1.35] ${selected && isDark ? 'text-[#0f172a]' : 'text-[color:var(--muted)]'}`}>{sub}</div>
        <img className={`lb-art pointer-events-none absolute -bottom-2 -right-2 select-none object-contain ${compact ? 'h-[50px] w-[50px]' : 'h-[56px] w-[56px]'}`} src={art} alt="" aria-hidden />
      </Cap>
    );
  };

  return (
    <>
      <style>{FONT_IMPORT}</style>

      {/* Wide: fills <main> exactly; nothing inside lets the page itself scroll. Narrower: the page scrolls. */}
      <div
        className={`lb-page ${isDark ? 'lb-dark' : ''} relative -mt-4 flex w-full flex-col gap-3 text-[color:var(--text)] ${isWide ? 'h-full overflow-hidden p-[14px]' : 'h-auto overflow-visible p-[10px]'}`}
      >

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
        <div className={`flex h-[38px] shrink-0 items-center justify-between rounded-[10px] px-6 ${isDark ? 'bg-white text-black' : 'bg-black text-white'}`}>
          <span className="text-[14px] font-bold uppercase tracking-tight"><span>Leaderboard</span></span>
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
        <div className={`flex min-h-0 flex-1 gap-3 ${isWide ? 'flex-row' : 'flex-col'}`}>

          {/* LEFT RAIL */}
          <div className={`flex min-h-0 shrink-0 flex-col ${isWide ? 'w-[300px]' : 'w-full'}`}>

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

            {railCapsule('global', 'Global Leaderboard', 'Everyone, every campaign, all time', GlobalTrophy)}
            {canCampaigns && railCapsule('campaign', 'Campaign Wise Leaderboard', 'Live ranking inside each campaign', CampaignMegaphone)}
            {canReports && railCapsule('reports', 'The Big Picture', 'What the board is telling us', ReportsChart)}

            {/* staff, Global view: the last 30 days in four lines, opening The Big Picture */}
            {view === 'global' && orgPicture && <BigPictureTeaser r={orgPicture} isDark={isDark} onOpen={() => { chooseView('reports'); setPictureOf('org'); }} />}

            {/* colleagues, Global view: how points are earned, read live from the Gamification Engine */}
            {view === 'global' && !canReports && (
              <div className={`lb-rules flex min-h-0 flex-col overflow-hidden rounded-[10px] border border-[color:var(--hair)] bg-[color:var(--rail)] px-4 py-[14px] ${isWide ? 'flex-1' : 'flex-none'}`}>
                <span className="lb-title shrink-0 text-[14px] text-[color:var(--text)]">How to earn points</span>
                <div className="mb-1.5 mt-0.5 shrink-0 text-[9.5px] font-semibold text-[color:var(--muted)]">
                  {rules.error ? 'Live rules unavailable right now' : 'Live from the Gamification Engine'}
                </div>
                <div className={`flex min-h-0 flex-col justify-between ${isWide ? 'max-h-[420px] flex-1' : 'max-h-none flex-none'}`}>
                  {RULES.map((rule) => {
                    const v = rules.points[rule.event];
                    const toneCls = v > 0 ? 'text-[color:var(--t-green)]' : v < 0 ? 'text-[color:var(--t-red)]' : 'text-[color:var(--muted)]';
                    const tintCls = v > 0 ? 'bg-[color:var(--c-mint)]' : v < 0 ? 'bg-[color:var(--c-peach)]' : 'bg-[color:var(--track)]';
                    return (
                      <div key={rule.event} className="lb-rule flex items-center gap-2.5 border-t border-[color:var(--hair)] py-1.5">
                        <span className={`lb-rule-ico flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${tintCls} ${toneCls}`}>
                          <rule.Icon size={16} strokeWidth={2.3} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-extrabold text-[color:var(--text)]">{rule.label}</div>
                          <div className="lb-rule-desc mt-px text-[9px] font-semibold text-[color:var(--muted)]">{rule.desc}</div>
                        </div>
                        <span className={`lb-mono min-w-[48px] shrink-0 rounded-full px-2 py-1 text-center text-[11.5px] font-extrabold ${toneCls} ${tintCls}`}>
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
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">

            {/* capsule: its own tile, set apart from the sheet by L_GAP (narrower: a full-width tile above it).
                Wide size is CAP_W 224 × CAP_H 136. In dark mode it keeps its pastel (`lb-pastel`). */}
            <div
              className={`z-[2] flex flex-col justify-center gap-1.5 overflow-hidden rounded-[10px] px-4 ${isDark ? 'lb-pastel' : ''} ${isWide ? 'absolute left-0 top-0 h-[136px] w-[224px]' : 'relative mb-[7px] min-h-[96px] w-full'} ${view === 'global' ? 'bg-[color:var(--cap-global)]' : 'bg-[color:var(--cap-camp)]'}`}
            >
              {scope.live && (
                <div className="flex items-center gap-1.5">
                  <span className="h-[7px] w-[7px] rounded-full bg-[#16A34A]" />
                  <span className="text-[9px] font-extrabold uppercase tracking-[0.12em] text-[color:var(--t-green)]">Live now</span>
                </div>
              )}
              <div className={`lb-title leading-[1.16] text-[color:var(--text)] ${view === 'global' ? 'text-[15px]' : 'text-[14px]'}`}>{scope.title}</div>
              <div className="max-w-[196px] text-[9.5px] font-semibold leading-[1.35] text-[color:var(--muted)]">{scope.sub}</div>
              <span className="mt-0.5 inline-flex items-center gap-1.5 self-start rounded-full bg-[color:var(--chip)] px-2.5 py-1 text-[10px] font-bold text-[color:var(--muted)]">
                <Users size={13} strokeWidth={2.4} />
                <span className="lb-mono font-extrabold text-[color:var(--text)]">{scope.counter}</span>
                {scope.counterLabel}
              </span>
            </div>

            {/* concave fillet joining the arm to the base, following the capsule's corner.
                top = CAP_H − L_R = 126px, left = CAP_W − L_R = 214px */}
            <svg aria-hidden width={FILLET} height={FILLET} viewBox={`0 0 ${FILLET} ${FILLET}`} className={`absolute left-[214px] top-[126px] z-[1] ${isWide ? 'block' : 'hidden'}`}>
              <path d={`M 0 ${FILLET} A ${FILLET} ${FILLET} 0 0 0 ${FILLET} 0 V ${FILLET} H 0 Z`} fill="var(--base)" />
            </svg>

            {/* top-right arm of the L: the podium switch, on the sheet's centre line.
                Wide: starts CAP_W + L_GAP = 231px in, and is CAP_H + L_GAP = 143px tall. */}
            <div
              className={`flex shrink-0 items-start justify-center rounded-t-[10px] border-r border-t border-[color:var(--hair)] bg-[color:var(--base)] ${isWide ? 'ml-[231px] h-[143px] px-6 pb-0 pt-[18px]' : 'px-[10px] pb-[48px] pt-[14px]'}`}
            >
              {/* the arm starts 231px in, so pull back by half that (115.5px) to centre on the whole sheet */}
              <div className={isWide ? 'translate-x-[-115.5px] translate-y-[-5px]' : ''}>
                <StageSwitch
                  value={podium.id}
                  onChange={(id) => { setStage(id); setPage(0); }}
                  canDepts={Boolean(insights.deptPodium)}
                />
              </div>
            </div>

            {/* lower base of the L: podium, ranked list, footer */}
            <div className="flex min-h-0 flex-1 flex-col rounded-[10px_0_10px_10px] border-x border-b border-[color:var(--hair)] bg-[color:var(--base)]">

              {/* podium, centred on the sheet and lit from below: top people, or top departments via the switch */}
              <div
                data-podium
                className={`-mt-[34px] shrink-0 pb-[10px] bg-[radial-gradient(34%_92%_at_50%_100%,rgba(232,179,11,0.12),transparent_72%)] ${sideX} ${isWide ? '[zoom:1]' : '[zoom:0.64]'}`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`${podium.id}-${view}-${campaignId}`}
                    initial={reduce ? false : { opacity: 0, x: podium.id === 'depts' ? 24 : -24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, x: podium.id === 'depts' ? -24 : 24 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    className={`flex items-end justify-center ${isWide ? 'gap-[22px]' : 'gap-2'}`}
                  >
                    {!podium.board.first && (
                      // nobody to rank yet: hold the podium's place so the
                      // column header below stays clear of the capsule
                      <div role="status" className="flex h-[150px] flex-col items-center justify-center gap-1 pt-[34px] text-center">
                        <span className="text-[12.5px] font-extrabold text-[color:var(--text)]">Nobody to rank yet</span>
                        <span className="max-w-[260px] text-[10px] font-semibold leading-[1.4] text-[color:var(--muted)]">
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

              {/* ranked list — one page at a time, sized to fit.
                  Narrower windows: a fixed page of 8 rows (8 × 48 + 7 × 6 = 426px), as the page itself scrolls */}
              <div
                ref={listRef}
                className={`min-h-0 overflow-hidden ${sideMx} ${isWide ? 'flex-1' : 'h-[426px] flex-none'}`}
              >
                <motion.div
                  key={`${podium.id}-${view}-${campaignId}-${safePage}`}
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="flex flex-col gap-1.5"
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
              <div
                data-lb-footer
                className={`flex shrink-0 items-center justify-between rounded-b-[9px] border-t border-[color:var(--hair)] bg-[color:var(--base)] py-[10px] ${sideX} ${isWide ? 'flex-nowrap gap-4' : 'flex-wrap gap-[10px]'}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {list.you && (
                    <>
                      <span className="lb-exb whitespace-nowrap text-[20px] leading-none text-[color:var(--you)]">
                        {list.youRank}<span className="ml-px text-[11px]">{ordinalSuffix(list.youRank)}</span>
                      </span>
                      <button
                        type="button"
                        className={`lb-me flex min-w-0 items-center gap-[9px] rounded-full border-[1.5px] border-[color:var(--you)] bg-[color:var(--base)] py-1 pl-1 text-[color:var(--text)] ${youVisible ? 'cursor-default pr-4' : 'cursor-pointer pr-[10px]'}`}
                        aria-disabled={youVisible}
                        aria-label={`${list.you?.name}, ${list.youRank}${ordinalSuffix(list.youRank)}${youVisible ? '' : `. Go to my ${podium.id === 'depts' ? "department's " : ''}rank`}`}
                        title={youVisible ? undefined : `Go to my ${podium.id === 'depts' ? "department's " : ''}rank`}
                        onClick={() => { if (!youVisible) setPage(youPage); }}
                      >
                        {podium.id === 'people' && list.you?.levelId
                          ? <LevelBadge levelId={list.you.levelId} size={26} tilt={false} decorative />
                          : <DeptCrest code={list.you?.initials} size={26} compact metal={isDark ? 'steelDark' : 'steel'} edge={isDark ? '#F8FAFC' : '#E60000'} />}
                        <span className="overflow-hidden text-ellipsis whitespace-nowrap text-[12px] font-extrabold">{list.you?.name}</span>
                        <span className="vs-rank whitespace-nowrap text-[12.5px] font-extrabold">{list.you?.pts} <span className="text-[10px] font-bold text-[color:var(--muted)]">{list.units}</span></span>
                        {!youVisible && (
                          <span aria-hidden className="flex text-[color:var(--you)]"><Chevron /></span>
                        )}
                      </button>
                    </>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <span className="whitespace-nowrap text-[10px] font-bold text-[color:var(--muted)]">
                    Ranks <span className="lb-mono font-extrabold text-[color:var(--text)]">{firstShown}–{lastShown}</span> of {list.total.toLocaleString()} {list.noun}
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
