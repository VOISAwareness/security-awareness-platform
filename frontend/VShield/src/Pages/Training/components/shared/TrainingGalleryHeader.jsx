import { Search } from "lucide-react";

import SortDropdown from "./SortDropdown";

const DEFAULT_TRAINING_SORT_OPTIONS = [
  "Latest Updated",
  "Shortest Expiring Date",
  "Latest Created Date",
  "Oldest Created Date",
];

export const TrainingGalleryHeader = ({
  count = 0,
  title,
  counterColor = "#818CF8",
  search = "",
  setSearch,
  searchPlaceholder = "Search by ID or Name",
  sortBy = "Latest Created Date",
  setSortBy,
  sortOptions = DEFAULT_TRAINING_SORT_OPTIONS,
  actionButton = null,
}) => {
  return (
    <div className="flex items-center justify-between pb-3.5 mb-2 flex-shrink-0 relative z-30 select-none">
      {/* Left Side: Dynamic Big Counter + Category Headline */}
      <div className="flex items-center gap-4 text-left">
        <span
          style={{ color: counterColor }}
          className="text-5xl leading-none tracking-tight font-voda font-bold"
        >
          {String(count).padStart(2, "0")}
        </span>
        <span className="text-[15px] font-voda font-bold text-slate-900 dark:text-white leading-tight tracking-tight">
          Total <br /> {title}
        </span>
      </div>

      {/* Right Side: Search Input on top, Sort Dropdown & Action Button below it */}
      <div className="flex flex-col gap-2 max-w-[340px] sm:max-w-[360px] w-full">
        {/* Search by ID or Name */}
        <div className="relative flex items-center w-full">
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => setSearch && setSearch(e.target.value)}
            className="w-full h-7 pl-3 pr-8 rounded-lg bg-[#EEF2F6] dark:bg-[#12141A] font-bold text-slate-800 dark:text-slate-200 text-[9px] placeholder-slate-400 outline-none border border-black/5 dark:border-white/5"
          />
          <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
        </div>

        {/* Row below search: Sort Dropdown on the left, Action Button on the end */}
        <div className="flex items-center justify-between gap-2 w-full">
          <SortDropdown
            value={sortBy}
            onChange={setSortBy}
            options={sortOptions}
          />

          {/* Action Button (e.g. Add Video, Add Course, etc.) */}
          {actionButton}
        </div>
      </div>
    </div>
  );
};

export default TrainingGalleryHeader;
