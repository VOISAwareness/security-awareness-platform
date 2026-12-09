import { useRef, useState } from "react";
import { ArrowDownAZ, ArrowDownUp, ArrowUpDown, ArrowUpZA, Check, ChevronDown, Search } from "lucide-react";
import AnchoredPanel from "./AnchoredPanel";

// The app's dropdown (first drawn for the Email ID picker in Email Details and
// Create New Scenario's Scenario Details): a field-shaped button carrying the
// value and a chevron, over a rounded panel of rows where the chosen one is
// tinted and ticked. It replaces the browser's own <select>, which takes no
// styling worth having and renders differently on every platform.
//
//   value, options [{ value, label, disabled?, hint? }]
//   onChange({ target: { value } })  shaped like a <select>'s event, so call
//                                    sites that read e.target.value keep working
//   placeholder                      shown while nothing is chosen
//   emptyText                        the panel's line when there are no options
//   ariaLabel                        the listbox's name
//
// A value the options don't offer is listed too, so a stored value shows
// instead of the placeholder.
//   searchable                       a search box over the rows (as New
//                                    Campaign's people picker has)
//   searchPlaceholder                its placeholder
//   sortable                         an A to Z / Z to A toggle (as Campaigns'
//                                    Sort By); rows that can be chosen come
//                                    before disabled ones either way
//   sortable="date"                  by when each was added instead, newest
//                                    first until the toggle flips it: options
//                                    carry `addedAt` (ms; NaN or none = undated,
//                                    listed last; same time, A to Z)
// Notice rows (a value starting "__", e.g. "No verified Email IDs yet") are
// never filtered or sorted: they stay on top.
//
// The panel is an AnchoredPanel: portalled to <body> and fixed under the
// field, so no card can clip it or draw over it.
const DropdownSelect = ({
  value,
  onChange,
  options = [],
  placeholder = "Select",
  emptyText = "Nothing to choose from yet.",
  ariaLabel = "",
  className = "",
  searchable = false,
  searchPlaceholder = "Search…",
  sortable = false,
}) => {
  const shown =
    value && !options.some((option) => option.value === value)
      ? [...options, { value, label: value }]
      : options;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const byDate = sortable === "date";
  // A to Z first, or newest first when sorting by date.
  const [sortDir, setSortDir] = useState(byDate ? "desc" : "asc");
  const fieldRef = useRef(null);

  const isNotice = (option) => String(option.value).startsWith("__");
  const needle = query.trim().toLowerCase();
  const matching = shown.filter(
    (option) =>
      isNotice(option) ||
      !needle ||
      String(option.label).toLowerCase().includes(needle) ||
      String(option.value).toLowerCase().includes(needle),
  );
  const listed = sortable
    ? [
        ...matching.filter(isNotice),
        ...matching
          .filter((option) => !isNotice(option))
          .sort((a, b) => {
            const enabledFirst = Number(!!a.disabled) - Number(!!b.disabled);
            if (enabledFirst) return enabledFirst;
            const az = String(a.label).localeCompare(String(b.label), undefined, { sensitivity: "base" });
            if (!byDate) return az * (sortDir === "asc" ? 1 : -1);
            const at = (o) => (Number.isFinite(o.addedAt) ? o.addedAt : null);
            if (at(a) === null || at(b) === null) {
              return at(a) === at(b) ? az : at(a) === null ? 1 : -1;
            }
            return (at(a) - at(b)) * (sortDir === "asc" ? 1 : -1) || az;
          }),
      ]
    : matching;
  const close = () => {
    setOpen(false);
    setQuery("");
  };

  const choose = (chosen) => {
    onChange({ target: { value: chosen } });
    close();
  };

  const selected = shown.find((option) => option.value === value);

  return (
    <div ref={fieldRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="w-full h-7 px-2.5 rounded-xl flex items-center justify-between shadow-2xs bg-white text-slate-900 dark:bg-[#15161A] dark:text-white cursor-pointer select-none"
      >
        <span className={`text-[10.5px] font-medium truncate pr-2 ${value ? "" : "text-slate-400"}`}>
          {selected?.label || value || placeholder}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
      </button>

      <AnchoredPanel
          anchorRef={fieldRef}
          open={open}
          onClose={close}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          className="rounded-2xl p-2 shadow-2xl border flex flex-col gap-1.5 bg-white border-slate-200 text-slate-900 dark:bg-[#181A20] dark:border-white/15 dark:text-white"
        >
          {(searchable || sortable) && (
            <div className="flex items-center gap-1.5">
              {searchable && (
                <div className="flex-1 min-w-0 px-2.5 py-1 rounded-lg border flex items-center gap-1.5 bg-slate-50 border-slate-200 dark:bg-white/5 dark:border-white/10">
                  <Search className="w-3 h-3 text-slate-400 flex-shrink-0" />
                  <input
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={searchPlaceholder}
                    aria-label={`Search ${ariaLabel || placeholder}`}
                    autoFocus
                    className="w-full bg-transparent text-[9.5px] outline-none"
                  />
                </div>
              )}
              {sortable && (
                <button
                  type="button"
                  onClick={() => setSortDir((dir) => (dir === "asc" ? "desc" : "asc"))}
                  aria-label={
                    byDate
                      ? `Sort ${sortDir === "desc" ? "oldest first" : "newest first"}`
                      : `Sort ${sortDir === "asc" ? "Z to A" : "A to Z"}`
                  }
                  title={byDate ? "Sorted by date added. Click to flip the order." : "Change the order"}
                  className="h-6 px-2 rounded-lg flex items-center gap-1 flex-shrink-0 text-[8px] font-bold border cursor-pointer bg-[#EEF2F6] border-black/5 text-slate-700 dark:bg-[#12141A] dark:border-white/5 dark:text-slate-300"
                >
                  {byDate ? (
                    sortDir === "desc" ? <ArrowDownUp className="w-3 h-3" /> : <ArrowUpDown className="w-3 h-3" />
                  ) : sortDir === "asc" ? (
                    <ArrowDownAZ className="w-3 h-3" />
                  ) : (
                    <ArrowUpZA className="w-3 h-3" />
                  )}
                  <span>
                    Sort By:{" "}
                    {byDate ? (sortDir === "desc" ? "Latest to Oldest" : "Oldest to Latest") : sortDir === "asc" ? "A to Z" : "Z to A"}
                  </span>
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1 max-h-60 overflow-y-auto pr-1">
            {shown.length === 0 && <span className="p-2 text-[9.5px] text-slate-400">{emptyText}</span>}
            {shown.length > 0 && listed.length === 0 && (
              <span className="p-2 text-[9.5px] text-slate-400">Nothing matches &ldquo;{query.trim()}&rdquo;.</span>
            )}

            {listed.map((option) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  disabled={option.disabled}
                  onClick={() => choose(option.value)}
                  title={option.hint || option.label}
                  className={`p-2 rounded-xl flex items-center justify-between gap-2 text-left transition-all ${
                    option.disabled
                      ? "opacity-45 cursor-not-allowed"
                      : isSelected
                        ? "bg-[#EBF1F5] dark:bg-white/10 cursor-pointer"
                        : "hover:bg-[#F2F5F8] dark:hover:bg-white/5 cursor-pointer"
                  }`}
                >
                  <span className="text-[10px] font-bold tracking-tight truncate">{option.label}</span>
                  {isSelected && <Check className="w-3 h-3 flex-shrink-0 text-emerald-500" />}
                </button>
              );
            })}
          </div>
      </AnchoredPanel>
    </div>
  );
};

export default DropdownSelect;
