/**
 * useGlobalBoard — the global leaderboard, ranked on the server a page at a
 * time (GET /leaderboard with page and size; liveLeaderboard.js
 * boardFromPage): the podium, one page of the ranks after it, the viewer's
 * row and the one above it, and the departments ranked. `ready` is false
 * only until the first page comes; while another page loads, the last one
 * stays. If it fails the board is empty and `failed` is true.
 */
import { useEffect, useState } from 'react';

import { api } from './api';
import { boardFromPage } from './liveLeaderboard';

const EMPTY = { podium: { first: null, second: null, third: null }, rows: [], total: 0, youRank: null };

export function useGlobalBoard(viewer, role, { page = 0, size = 7 } = {}) {
  const [live, setLive] = useState(null); // { key, board }
  const key = JSON.stringify([viewer, role || '', page, size]);

  useEffect(() => {
    let active = true;
    api.points
      .leaderboard(viewer, role, { page, size })
      .then((data) => {
        if (active) setLive({ key, board: boardFromPage(data) });
      })
      .catch((e) => {
        console.error('Could not load the leaderboard', e);
        if (active) setLive({ key, board: null });
      });
    return () => {
      active = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!live) return { ...EMPTY, sample: false, ready: false };
  // another page on its way: the last one stays shown
  return live.board ? { ...live.board, sample: false, ready: true } : { ...EMPTY, sample: false, ready: true, failed: live.key === key };
}
