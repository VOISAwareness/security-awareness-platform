/* =========================================================================
   TRAINING GALLERY PANEL

   The L-shaped gallery card the rest of the app uses: a top arm holding the
   big counter, the search box and the sort dropdown, sitting directly on a
   lower base that holds the cards, the two reading as one continuous panel.

   Announcement History, Campaigns, My Training and the approval queues all
   draw this shape. The Individual Trainings and Training Path galleries did
   not — they put a bare header above a loose grid — which is why the Training
   module looked unlike the rest of the app.

   The geometry, colours and radii here are the same values those screens use,
   so the Training galleries now match them rather than approximate them.
========================================================================= */

import TrainingGalleryHeader from "./TrainingGalleryHeader";

// The same values the other galleries carry (Announcement History, the
// approval queues): one roundedness scale and one panel colour.
export const VarOverallCornerRoundednessAdjuster = 0.6;
export const getLCardBg = (isDark) => (isDark ? "#0B1121" : "#FFFFFF");

const radius = (px) => `${Math.round(px * VarOverallCornerRoundednessAdjuster)}px`;

/**
 * `children` are the cards. Everything else is passed straight to
 * TrainingGalleryHeader, so a gallery swapping the bare header for this panel
 * keeps the props it already had.
 */
export const TrainingGalleryPanel = ({ isDark, children, ...headerProps }) => {
  const lCardBg = getLCardBg(isDark);

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full min-w-0">
      {/* 1. TOP ARM: counter, search and sort */}
      <div
        style={{
          backgroundColor: lCardBg,
          borderTopLeftRadius: radius(20),
          borderTopRightRadius: radius(20),
        }}
        className="w-full px-6 py-3 flex items-center justify-between border-t border-l border-r border-black/5 dark:border-white/5 transition-colors relative z-30 flex-shrink-0"
      >
        <TrainingGalleryHeader {...headerProps} />
      </div>

      {/* 2. CONTINUOUS LOWER BASE: the cards */}
      <div
        style={{
          backgroundColor: lCardBg,
          flex: "1 1 0",
          minHeight: 320,
          borderBottomLeftRadius: radius(20),
          borderBottomRightRadius: radius(20),
        }}
        className="w-full p-5 pb-6 overflow-y-auto border-b border-l border-r border-black/5 dark:border-white/5 transition-colors [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-md"
      >
        {children}
      </div>
    </div>
  );
};

export default TrainingGalleryPanel;
