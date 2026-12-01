/* ============================================================
   COVER IMAGE DROPZONE
   ============================================================

   The "Choose from catalogue" button that opens CoverImageCatalogueModal.
   Shared by the scenario editor (Attach Outcomes) and the training path
   wizard (Attach Cover Image) so both render exactly the same thing.

   It carries the scenario editor's AttachButton geometry and colours -- the
   same button "Attach Training Path" and "Choose from Landing Page
   Catalogue" draw -- so the three outcomes read as one set rather than this
   one being a dashed tile among two solid buttons.
============================================================ */

import { Image as ImageIcon } from "lucide-react";

// Covers come only from the image catalogue: clicking here opens it. There is
// deliberately no upload from the computer (no file picker, no drag-and-drop).
const CoverImageDropzone = ({ onClick, isDark }) => (
  <button
    type="button"
    onClick={onClick}
    className={`
      w-full
      max-w-[220px]
      mx-auto
      h-[38px]
      px-4
      rounded-lg
      text-[9px]
      font-bold
      uppercase
      tracking-wide
      flex
      items-center
      justify-center
      gap-2
      transition-all
      cursor-pointer
      ${
        isDark
          ? "bg-white text-black hover:bg-slate-200"
          : "bg-[#06080D] text-white hover:bg-slate-800"
      }
    `}
  >
    <ImageIcon className="w-3.5 h-3.5" />

    <span>Choose from catalogue</span>
  </button>
);

export default CoverImageDropzone;
