/**
 * The left-hand nav buttons in the Training module, styled the way Campaigns
 * styles its tab buttons (Pages/Campaigns/Campaigns.jsx, getTabButtonClasses).
 *
 * The principle: a selected button inverts - solid black with white text in
 * light mode, solid white with black text in dark - and nothing inside it
 * sets its own colour, so the label simply inherits. An unselected button is
 * a plain surface that lifts slightly on hover.
 *
 * It lived in seven places before this: once in Requests & Approvals and six
 * times inline in LmsLeftSidebar, which is how the approvals buttons came to
 * draw a coloured title over the selected state instead of a white one.
 */
export const navButtonClasses = (isSelected, isDark) => {
  if (isSelected) {
    return isDark
      ? "bg-white text-black shadow-md border-transparent"
      : "bg-black text-white shadow-md border-transparent";
  }
  return isDark
    ? "bg-[#1C1E24] text-white hover:bg-[#252830] border-white/10 shadow-xs"
    : "bg-white text-slate-900 hover:bg-slate-50 border-black/10 shadow-xs";
};

/**
 * The subtitle under a nav button's title. It is the one thing that does
 * change colour with selection, because it has to stay readable against the
 * inverted background.
 */
export const navButtonSubtitleClasses = (isSelected, isDark) => {
  if (isSelected) return isDark ? "text-slate-700" : "text-slate-300";
  return isDark ? "text-slate-400" : "text-slate-500";
};

export default navButtonClasses;
