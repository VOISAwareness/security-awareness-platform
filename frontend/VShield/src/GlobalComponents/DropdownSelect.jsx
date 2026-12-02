import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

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
const DropdownSelect = ({
  value,
  onChange,
  options = [],
  placeholder = "Select",
  emptyText = "Nothing to choose from yet.",
  ariaLabel = "",
  className = "",
}) => {
  const shown =
    value && !options.some((option) => option.value === value)
      ? [...options, { value, label: value }]
      : options;

  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  // A click anywhere else, or Escape, closes it.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (chosen) => {
    onChange({ target: { value: chosen } });
    setOpen(false);
  };

  const selected = shown.find((option) => option.value === value);

  return (
    <div ref={menuRef} className={`relative z-40 ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((isOpen) => !isOpen)}
        className="w-full h-7 px-2.5 rounded-xl flex items-center justify-between shadow-2xs bg-white text-slate-900 dark:bg-[#15161A] dark:text-white cursor-pointer select-none"
      >
        <span className={`text-[10.5px] font-medium truncate pr-2 ${value ? "" : "text-slate-400"}`}>
          {selected?.label || value || placeholder}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel || placeholder}
          style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 9999 }}
          className="mt-1 rounded-2xl p-2 shadow-2xl border flex flex-col gap-1.5 bg-white border-slate-200 text-slate-900 dark:bg-[#181A20] dark:border-white/15 dark:text-white"
        >
          <div className="flex flex-col gap-1 max-h-60 overflow-y-auto pr-1">
            {shown.length === 0 && <span className="p-2 text-[9.5px] text-slate-400">{emptyText}</span>}

            {shown.map((option) => {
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
        </div>
      )}
    </div>
  );
};

export default DropdownSelect;
