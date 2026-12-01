/* =========================================================================
   SORT DROPDOWN

   The sort control the galleries carry. Five copies of it had grown across
   the Training module, identical in their button and panel styling and
   differing only in width, in whether they said "Sort:" or "Sort By:", in
   their option text size, and in the colour of the selected row.

   This is that control once. It draws the same button and panel the rest of
   the app draws (Announcement History and the announcement approval queues
   use these exact classes), and takes the selected-row colour as a prop,
   because each gallery keeps its own accent.
========================================================================= */

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

// The app shows the first two words, so a long option cannot push the
// chevron out of the button.
const shortLabel = (value) => String(value || "").split(" ").slice(0, 2).join(" ");

export const SortDropdown = ({
  value,
  onChange,
  options = [],
  // Tailwind classes for the selected row; the gallery's own accent.
  accentClass = "bg-indigo-50 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-300",
  width = "w-40",
  panelWidth = "w-44",
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onClickOutside = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  return (
    <div className={`relative ${width} flex-shrink-0`} ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full h-6 px-2.5 rounded-lg bg-[#EEF2F6] dark:bg-[#12141A] text-slate-700 dark:text-slate-300 text-[8px] font-bold flex items-center justify-between border border-black/5 dark:border-white/5 cursor-pointer shadow-2xs"
      >
        <span className="truncate">Sort By: {shortLabel(value)}</span>
        <ChevronDown className="w-3 h-3 text-slate-500 shrink-0 ml-1" />
      </button>

      {open && (
        <div
          className={`absolute top-7 left-0 ${panelWidth} bg-white dark:bg-[#181A20] rounded-md shadow-2xl border border-black/10 dark:border-white/10 py-1 z-[100] flex flex-col`}
        >
          {options.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                onChange?.(option);
                setOpen(false);
              }}
              className={`px-3 py-1 text-left text-[9px] font-bold cursor-pointer transition-colors ${
                value === option
                  ? accentClass
                  : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              {option}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default SortDropdown;
