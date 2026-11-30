/* ============================================================
   COVER IMAGE DROPZONE
   ============================================================

   The "Choose from catalogue" tile that opens CoverImageCatalogueModal.
   Shared by the scenario editor (Attach Outcomes) and the training path
   wizard (Attach Cover Image) so both render exactly the same thing.
============================================================ */

import { Image as ImageIcon } from "lucide-react";

// Covers come only from the image catalogue: clicking here opens it. There is
// deliberately no upload from the computer (no file picker, no drag-and-drop).
const CoverImageDropzone = ({ onClick, isDark }) => (
  <div
    onClick={onClick}
    role="button"
    tabIndex={0}
    onKeyDown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        onClick();
      }
    }}
    className={`
      w-full mx-auto h-[110px]
      rounded-lg border-2 border-dashed
      flex flex-col items-center justify-center gap-2
      cursor-pointer transition-all
      ${
        isDark
          ? "border-white/25 bg-white/5 hover:bg-white/10 hover:border-white/50"
          : "border-slate-300 bg-white hover:bg-slate-50 hover:border-slate-400"
      }
    `}
  >
    <ImageIcon
      className={`w-6 h-6 ${isDark ? "text-white/70" : "text-slate-500"}`}
    />

    <span
      className={`
        text-[10px] font-bold uppercase tracking-wide
        ${isDark ? "text-white" : "text-slate-800"}
      `}
    >
      Choose from catalogue
    </span>

    <span
      className={`
        text-[8px] font-semibold
        ${isDark ? "text-white/50" : "text-slate-500"}
      `}
    >
      Pick a cover from the image catalogue
    </span>
  </div>
);

export default CoverImageDropzone;
