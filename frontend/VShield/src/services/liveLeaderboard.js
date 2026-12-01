/**
 * The global leaderboard from the server (GET /leaderboard), in the shape of
 * the board the Leaderboard draws.
 *
 * The server never sends emails; it marks the viewer's row `you`, and for a
 * level below zero the viewer may not see it sends neither the level nor the
 * points (`points: null`): such a row comes back `hidden`, with no points to
 * show. Report and click rates
 * and the week's movement aren't on the server yet: they come back empty
 * (the screen shows a dash). Pure functions, so `node --test` can cover them.
 */
const initialsOf = (name) =>
  String(name || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

const usable = (r) => r?.points === null || Number.isFinite(Number(r?.points));

/** GET /leaderboard's data -> { podium, rows, total, youRank }; null if unusable. */
export function boardFromApi(data) {
  if (!data || !Array.isArray(data.rows)) return null;
  const all = data.rows
    .filter(usable)
    .map(rowFromApi);
  const you = all.find((r) => r.you);
  return {
    podium: { first: all[0] || null, second: all[1] || null, third: all[2] || null },
    rows: all.slice(3),
    total: Number(data.total) || all.length,
    youRank: data.you?.rank ?? you?.rank ?? null,
  };
}

// one row as the board draws it; a total hidden from this viewer comes `hidden`
function rowFromApi(r, i) {
  const hidden = r.points === null;
  const points = hidden ? null : Number(r.points);
  return {
    rank: Number(r.rank) || i + 1,
    name: r.name || 'Unknown',
    email: '',
    dept: r.department || '',
    initials: initialsOf(r.name),
    points,
    pts: hidden ? '' : points.toLocaleString('en-US'),
    hidden,
    rep: null,
    clk: null,
    move: 0,
    levelId: r.levelId || null,
    you: Boolean(r.you),
  };
}

/**
 * One page of GET /leaderboard (with `size`) -> the board ranked on the
 * server: { podium, rows (this page), total, youRank, you, above, depts,
 * page, pages }; null if unusable. `depts` are { rank, name, avg, n }.
 */
export function boardFromPage(data) {
  if (!data || !Array.isArray(data.rows) || !Array.isArray(data.podium)) return null;
  const row = (r) => (r && usable(r) ? rowFromApi(r, 0) : null);
  const podium = data.podium.map(row);
  return {
    podium: { first: podium[0] || null, second: podium[1] || null, third: podium[2] || null },
    rows: data.rows.map(row).filter(Boolean),
    total: Number(data.total) || 0,
    youRank: Number.isFinite(data.youRank) ? data.youRank : null,
    you: row(data.you),
    above: row(data.above),
    depts: (Array.isArray(data.depts) ? data.depts : []).map((d) => ({ rank: Number(d.rank) || 0, name: String(d.name ?? ''), avg: Number(d.avg) || 0, n: Number(d.n) || 0 })),
    page: Number(data.page) || 0,
    pages: Math.max(1, Number(data.pages) || 1),
  };
}
