import { useEffect, useRef, useState } from "react";
import {
  ArrowDownUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  SlidersHorizontal,
  X,
} from "lucide-react";

// The toolbar the big galleries share (Scenarios first; Announcements and
// Start Campaign step 1 to follow): a search with a "search by" choice, a
// sort-by-creation-date button and a Filters button whose panel floats over
// the cards, so the gallery has the whole width until filters are wanted.

const FILTER_BG = { light: "#E9E4FF", dark: "#FFFFFF" };

// A click outside `ref`, or Escape, while `open`.
const useDismiss = (ref, open, onDismiss) => {
  const latest = useRef(onDismiss);
  useEffect(() => {
    latest.current = onDismiss;
  });
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!ref.current?.contains(event.target)) latest.current();
    };
    const onKey = (event) => {
      if (event.key === "Escape") latest.current();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref, open]);
};

const Triangle = ({ open }) => (
  <svg
    viewBox="0 0 8 5"
    aria-hidden="true"
    className={`w-[7px] h-[5px] flex-shrink-0 transition-transform duration-200 ${
      open ? "rotate-180" : ""
    }`}
  >
    <path d="M0 0h8L4 5z" fill="currentColor" />
  </svg>
);

// =====================================================
// SEARCH — text field + "Search by …" choice
//   modes  [{ id, label, placeholder? }]; the first is the default
// =====================================================
export const GallerySearch = ({
  value,
  onChange,
  modes,
  mode,
  onModeChange,
  isDark,
  className = "",
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const boxRef = useRef(null);
  useDismiss(boxRef, menuOpen, () => setMenuOpen(false));
  const current = modes.find((m) => m.id === mode) || modes[0];

  return (
    <div
      ref={boxRef}
      className={`relative flex items-stretch h-[30px] w-[300px] max-w-full rounded-lg border shadow-sm transition-colors ${
        isDark ? "bg-[#15161a] border-white/10" : "bg-white border-slate-200"
      } ${className}`}
    >
      <input
        type="text"
        aria-label={current.label}
        placeholder={current.placeholder || current.label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`flex-1 min-w-0 px-2.5 text-[10px] font-medium bg-transparent outline-none ${
          isDark
            ? "text-white placeholder:text-white/30"
            : "text-slate-800 placeholder:text-slate-400"
        }`}
      />

      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-label={`Search by: ${current.label}`}
        onClick={() => setMenuOpen((o) => !o)}
        className={`flex-shrink-0 flex items-center gap-1.5 px-2.5 rounded-r-lg text-[8.5px] font-bold uppercase tracking-wide border-l transition-colors cursor-pointer ${
          isDark
            ? "border-white/10 bg-white text-slate-800 hover:bg-slate-100 hover:text-[#e60000]"
            : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-[#e60000]"
        }`}
      >
        <span className="whitespace-nowrap">{current.label}</span>
        <Triangle open={menuOpen} />
      </button>

      {menuOpen && (
        <ul
          role="listbox"
          aria-label="Search by"
          className={`vs-view-fade absolute right-0 top-full mt-1 z-40 min-w-[140px] p-1 rounded-lg border shadow-lg ${
            isDark ? "bg-white border-white/10" : "bg-white border-slate-200"
          }`}
        >
          {modes.map((m) => {
            const selected = m.id === current.id;
            return (
              <li key={m.id} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => {
                    onModeChange(m.id);
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-md text-[10px] font-semibold text-left cursor-pointer transition-colors hover:bg-slate-50 ${
                    selected ? "text-slate-900" : "text-slate-600"
                  }`}
                >
                  {m.label}
                  {selected && <Check className="w-3 h-3 text-[#e60000]" strokeWidth={3} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

// =====================================================
// SORT — "Sort By Creation Date"; a click flips newest / oldest first
// =====================================================
export const GallerySortButton = ({
  label = "Sort By Creation Date",
  direction,
  onToggle,
  isDark,
}) => {
  const newestFirst = direction !== "asc";
  const Icon = newestFirst ? ArrowDownUp : ArrowUpDown;
  const order = newestFirst ? "Newest first" : "Oldest first";
  return (
    <button
      type="button"
      onClick={onToggle}
      title={order}
      aria-label={`${label}: ${order}`}
      className={`h-[30px] pl-3.5 pr-3 rounded-full flex items-center gap-2 text-[10px] font-bold whitespace-nowrap shadow-sm transition-colors cursor-pointer ${
        isDark
          ? "bg-[#202127] text-slate-200 hover:bg-[#2a2b33] border border-white/10"
          : "bg-[#f1f3f7] text-slate-700 hover:bg-[#e4e7ee] border border-slate-200"
      }`}
    >
      {label}
      <Icon className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2.5} />
    </button>
  );
};

// =====================================================
// FILTERS — button + floating panel over the cards
//   toggles   [{ id, label, checked, onChange(next) }]: plain checkboxes on top
//   sections  [{ id, title, options, selected, onChange(option), accent? }]
//   onClearAll()
// The panel is light in both themes: lavender on a light page, white on a
// dark one, so everything inside it keeps its light styling.
// =====================================================

// Thin grey scrollbar, for the panel and a long option list.
const THIN_SCROLL =
  "[scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent] [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-thumb]:rounded-full";

const Box = ({ checked, accent }) => (
  <span
    className={`w-[14px] h-[14px] rounded-[3px] border flex items-center justify-center flex-shrink-0 transition-all ${
      checked ? "border-transparent" : "border-slate-300 bg-white"
    }`}
    style={checked ? { backgroundColor: accent, borderColor: accent } : undefined}
  >
    {checked && <Check className="w-[10px] h-[10px] text-white" strokeWidth={3} />}
  </span>
);

const CheckRow = ({ label, checked, onChange, accent }) => (
  <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-md cursor-pointer transition-colors hover:bg-slate-50">
    <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
    <Box checked={checked} accent={accent} />
    <span
      className={`text-[10px] font-semibold leading-tight ${
        checked ? "text-slate-900" : "text-slate-600"
      }`}
    >
      {label}
    </span>
  </label>
);

const FilterSection = ({ section, isOpen, onToggle, cardClass }) => {
  const { title, options, selected, onChange, accent = "#e60000" } = section;
  const active = selected.length > 0;
  return (
    <div className={`flex-shrink-0 rounded-xl overflow-hidden border ${cardClass}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left cursor-pointer text-[#0B1121]"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="w-[7px] h-[7px] rounded-full flex-shrink-0"
            style={{ backgroundColor: active ? accent : "#94a3b8" }}
          />
          <span className="text-[10.5px] font-bold truncate">{title}</span>
        </span>
        <span className="flex items-center gap-2 flex-shrink-0">
          <span
            className={`min-w-[20px] h-[18px] px-1.5 rounded-full flex items-center justify-center text-[9px] font-bold font-voda ${
              active ? "text-white" : "bg-slate-100 text-slate-500"
            }`}
            style={active ? { backgroundColor: accent } : undefined}
          >
            {selected.length}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {/* grid-rows 0fr → 1fr animates the section open and shut */}
      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden" inert={isOpen ? undefined : true}>
          {/* about seven options show; a longer list scrolls inside */}
          <div className={`mx-1.5 mb-2 pr-0.5 border-t border-slate-100 pt-1 max-h-[196px] overflow-y-auto overscroll-contain ${THIN_SCROLL}`}>
            {options.length === 0 && (
              <p className="px-2 py-1 text-[10px] text-slate-400">Nothing to filter by yet.</p>
            )}
            {options.map((option) => (
              <CheckRow
                key={option}
                label={option}
                checked={selected.includes(option)}
                onChange={() => onChange(option)}
                accent={accent}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const GalleryFilters = ({ toggles = [], sections, onClearAll, isDark }) => {
  const [open, setOpen] = useState(false);
  // One section open at a time; the first to start with.
  const [openSection, setOpenSection] = useState(sections[0]?.id ?? null);
  const boxRef = useRef(null);
  useDismiss(boxRef, open, () => setOpen(false));

  const activeCount =
    toggles.filter((t) => t.checked).length +
    sections.reduce((n, s) => n + s.selected.length, 0);
  const panelBg = isDark ? FILTER_BG.dark : FILTER_BG.light;
  // The cards inside: white on lavender, faint lavender on white.
  const cardClass = isDark
    ? "bg-[#F6F4FF] border-[#E9E4FF]"
    : "bg-white/80 border-black/5 shadow-2xs";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="gallery-filters-panel"
        style={{ backgroundColor: panelBg }}
        className={`h-[30px] pl-3 pr-3.5 rounded-full flex items-center gap-2 text-[10px] font-bold text-[#2E1A6B] border shadow-sm transition-[filter] hover:brightness-95 cursor-pointer ${
          isDark ? "border-white/10" : "border-[#d9d0ff]"
        }`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2.5} />
        Filters
        {activeCount > 0 && (
          <span
            className="min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center text-[8px] font-bold font-voda text-white"
            style={{ backgroundColor: "#e60000" }}
          >
            {activeCount}
          </span>
        )}
      </button>

      <div
        id="gallery-filters-panel"
        role="dialog"
        aria-label="Filters"
        aria-hidden={!open}
        inert={open ? undefined : true}
        style={{ backgroundColor: panelBg }}
        className={`absolute right-0 top-full mt-2 z-40 w-[290px] max-h-[min(70vh,560px)] flex flex-col rounded-2xl border shadow-2xl origin-top-right transition-all duration-200 ease-out ${
          isDark ? "border-white/10" : "border-[#d9d0ff]"
        } ${open ? "opacity-100 scale-100 translate-y-0 visible" : "opacity-0 scale-95 -translate-y-1 invisible pointer-events-none"}`}
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5 flex-shrink-0">
          <div>
            <h3 className="text-[13px] font-voda font-bold leading-tight text-[#0B1121]">Filters</h3>
            <p className="text-[9.5px] font-medium text-slate-600">
              {activeCount > 0 ? `${activeCount} selected` : "Nothing selected: showing all"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onClearAll}
              disabled={activeCount === 0}
              className={`h-[22px] px-2.5 rounded-full flex items-center gap-1 text-[9px] font-bold font-voda uppercase tracking-wide transition-colors ${
                activeCount > 0
                  ? "bg-[#e60000] text-white hover:bg-[#c40000] cursor-pointer shadow-sm"
                  : "bg-slate-100 text-slate-300 cursor-not-allowed"
              }`}
            >
              Clear all
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close filters"
              className="w-[22px] h-[22px] rounded-full flex items-center justify-center cursor-pointer transition-colors text-slate-500 hover:bg-black/5 hover:text-slate-900"
            >
              <X className="w-3.5 h-3.5" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        <div className={`flex-1 min-h-0 overflow-y-auto px-3 pb-3 flex flex-col gap-1.5 ${THIN_SCROLL}`}>
          {toggles.length > 0 && (
            <div className={`flex-shrink-0 rounded-xl border px-1 py-1 ${cardClass}`}>
              {toggles.map((t) => (
                <CheckRow
                  key={t.id}
                  label={t.label}
                  checked={t.checked}
                  onChange={() => t.onChange(!t.checked)}
                  accent="#e60000"
                />
              ))}
            </div>
          )}
          {sections.map((section) => (
            <FilterSection
              key={section.id}
              section={section}
              isOpen={openSection === section.id}
              onToggle={() => setOpenSection((id) => (id === section.id ? null : section.id))}
              cardClass={cardClass}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
