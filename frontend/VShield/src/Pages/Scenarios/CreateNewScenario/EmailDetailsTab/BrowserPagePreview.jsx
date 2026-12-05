import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import FittedPageFrame from "./FittedPageFrame";

// =========================================================================
// The browser page (page 2) full screen, as the employee's browser shows it
// after the email's link: the canvas editor's preview, Create Scenario's
// review and Start New Campaign's review. A sandboxed frame, so nothing on
// it runs and nothing can be submitted. A canvas page is scaled to the
// screen's width, as on the canvas: it never scrolls sideways. Esc or Close shuts it. Mount it only
// while open.
// =========================================================================

const BrowserPagePreview = ({ html, onClose }) => {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-label="Browser page preview" className="fixed inset-0 z-[2147483647] bg-white">
      {/* The page at the screen's width (scaled like the canvas, never
          scrolling sideways); only a small close control floats over it. */}
      <FittedPageFrame html={html} title="Browser page preview" />
      <button
        type="button"
        onClick={onClose}
        className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-black/70 px-3 py-1.5 text-[11px] font-bold text-white shadow-lg backdrop-blur-sm hover:bg-black/85 cursor-pointer"
        title="Close preview (Esc)"
      >
        <X className="h-3.5 w-3.5" />
        Close
      </button>
    </div>,
    document.body,
  );
};

export default BrowserPagePreview;
