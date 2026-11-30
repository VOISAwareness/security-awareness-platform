/* =========================================================================
   TRAINING GALLERY PANEL

   A gallery's two parts: a top arm holding the counter, search and sort,
   and the scrolling base holding the cards.

   It draws no border, background, corners or padding of its own. In the
   Training module LmsMainContent already provides the card the gallery sits
   in (rounded-[8px] with a border, and p-3 inside it), so chrome here shows
   as a second boundary inside the first and the padding doubles up.
   Campaigns and Announcement History draw that card at the gallery itself
   and have nothing around it, which is why they show only one.
========================================================================= */

import TrainingGalleryHeader from "./TrainingGalleryHeader";

/**
 * `children` are the cards. Everything else is passed straight to
 * TrainingGalleryHeader, so a gallery using this panel keeps the props it
 * already had.
 */
export const TrainingGalleryPanel = ({ children, ...headerProps }) => (
  <div className="flex-1 flex flex-col min-h-0 h-full min-w-0">
    {/* 1. The counter, search and sort */}
    <TrainingGalleryHeader {...headerProps} />

    {/* 2. THE CARDS */}
    <div className="flex-1 overflow-y-auto pr-1 pb-12 custom-light-scrollbar">
      {children}
    </div>
  </div>
);

export default TrainingGalleryPanel;
