import { useState, useEffect } from 'react';
import {
  ChevronDown,
  Search
} from 'lucide-react';
import { DEFAULT_SORT, SORT_OPTIONS } from './trainingSort';
import { useUserType } from '../../UserTypeContext/UserTypeContext';
import useIsWide from '../../GlobalComponents/useIsWide';

// Assets imported strictly from src/assets/CampaignsAssets
import OnGoingImg from '../../assets/CampaignsAssets/OnGoingCampaignsImage.png';
import HistoricalImg from '../../assets/CampaignsAssets/HistoricalCampaignsImage.png';

// Fallback direct JSON data
import PendingTrainingTableData from './PendingTraining/PendingTrainingTable';
import HistoryTrainingTableData from './TrainingHistory/HistoryTrainingTable';
import { PAGE_SCALE } from '../../shared/SharedStyles';

// =========================================================================
// 🎛️ ADJUSTER CONSTANTS
// =========================================================================
export const VarTrainingScale = 0.94;
export const VarOverallCornerRoundednessAdjuster = 0.5;
export const VarLeftSectionWidth = '22%';
export const VarRightSectionWidth = '77.3%';
export const VarSectionGap = 10; // in px
export const VarRightGalleryBaseHeight = 465; // in px
export const VarThreeButtonsHeightAdjuster = 80; // Height of the top three category capsules in px

// =========================================================================
// 🔤 VODAFONE TYPOGRAPHY & CORNER STYLES
// =========================================================================
const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;600;700&display=swap');
  
  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Montserrat', sans-serif;
    font-weight: 900;
  }
  .font-mono-tech {
    font-family: 'JetBrains Mono', monospace;
  }
  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallCornerRoundednessAdjuster)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallCornerRoundednessAdjuster)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallCornerRoundednessAdjuster)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallCornerRoundednessAdjuster)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallCornerRoundednessAdjuster)}px !important; }
`;

// Pure white in light mode, dark tone in dark mode
const getLCardBg = (isDark) => (isDark ? '#1C1E24' : '#FFFFFF');

const TAB_CONFIG = {
  pending: {
    id: 'pending',
    title: 'Pending Training',
    subtitle: 'Training that has not started yet or on going state',
    counterColor: '#818CF8', // Soft Indigo
    img: OnGoingImg
  },
  historical: {
    id: 'historical',
    title: 'Training History',
    subtitle: 'Training that were successfully completed by the user',
    counterColor: '#E57A44', // Orange
    img: HistoricalImg
  }
};

const MyTraining = ({ isDark: propIsDark }) => {
  const userContext = useUserType?.() || {};
  // Phones and tablets: the tabs sit side by side above the list, which takes the full width.
  const isWide = useIsWide();
  const [trainingCount, setTrainingCount] = useState(0);

  // Theme check: Reactive Pipeline with HTML class and MutationObserver
  const [isDark, setIsDark] = useState(() => {
    if (typeof propIsDark === 'boolean') return propIsDark;
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark') || !!userContext.isDark;
    }
    return !!userContext.isDark;
  });

  useEffect(() => {
    if (typeof propIsDark === 'boolean') {
      setIsDark(propIsDark);
    } else if (typeof userContext.isDark === 'boolean') {
      setIsDark(userContext.isDark);
    }
  }, [propIsDark, userContext.isDark]);

  useEffect(() => {
    const checkDark = () => {
      const hasDarkClass = document.documentElement.classList.contains('dark');
      setIsDark(hasDarkClass || !!userContext.isDark);
    };
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [userContext.isDark]);

  // Active selected view: 'pending' | 'scheduled' | 'historical'
  const [activeTab, setActiveTab] = useState('pending');

  // Search
  const [searchTerm, setSearchTerm] = useState('');
  // Sort By (the Campaigns gallery's dropdown); each table has its own choices.
  const [sortBy, setSortBy] = useState(DEFAULT_SORT);
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const sortOptions = SORT_OPTIONS[activeTab] || SORT_OPTIONS.pending;
  const sortLabel = sortOptions.some((o) => o.label === sortBy) ? sortBy : DEFAULT_SORT;
  const lCardBg = getLCardBg(isDark);

  const activeTabConfig = TAB_CONFIG[activeTab];

  // Helper for Top Three Buttons styling
  const getTabButtonClasses = (tabId) => {
    const isSelected = activeTab === tabId;
    if (isSelected) {
      return isDark
        ? 'bg-white text-black shadow-md border-transparent'
        : 'bg-black text-white shadow-md border-transparent';
    }
    return isDark
      ? 'bg-[#1C1E24] text-white hover:bg-[#252830] border-white/10 shadow-xs'
      : 'bg-white text-slate-900 hover:bg-slate-50 border-black/10 shadow-xs';
  };

  return (
    <>
      <style>{VODAFONE_FONT_STYLE}</style>

      {/* 🌟 ROOT CONTAINER */}
      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3.5 -mt-2 select-none font-sans flex flex-col gap-3 lg:h-full"
      >
        {/* ── TOP HEADER BAR: "My Training" ── */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${isDark ? 'bg-white text-black border-white/10' : 'bg-[#000000] text-white border-black/10'
            }`}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-[13.5px] font-bold tracking-tight uppercase">
              My Training
            </h1>
          </div>
        </div>

        {/* ── 2-COLUMN MAIN WORKSPACE ── */}
        <div
          style={{ gap: `${VarSectionGap}px` }}
          className="w-full lg:flex-1 lg:min-h-0 flex flex-col lg:flex-row items-start lg:items-stretch"
        >
          {/* ========================================================================= */}
          {/* 👈 LEFT COLUMN: 3 SWITCHER CAPSULES + MINI CALENDAR CARD                 */}
          {/* ========================================================================= */}
          <div
            style={isWide ? { width: VarLeftSectionWidth, flex: `0 0 ${VarLeftSectionWidth}` } : { width: '100%' }}
            className={isWide ? "flex flex-col gap-3.5 min-w-[280px]" : "grid grid-cols-2 gap-2.5"}
          >
            {/* 1. ON GOING MY TRAINING CAPSULE */}
            <div
              onClick={() => setActiveTab('pending')}
              style={{
                height: `${VarThreeButtonsHeightAdjuster}px`,
                borderRadius: `${Math.round(20 * VarOverallCornerRoundednessAdjuster)}px`
              }}
              className={`relative p-3.5 flex flex-col justify-between transition-all cursor-pointer overflow-hidden border ${getTabButtonClasses('pending')}`}
            >
              <div className="flex justify-between items-start relative z-10">
                <h3 className="text-[14px] font-voda font-bold tracking-tight leading-tight">
                  Pending Training
                </h3>
              </div>
              <p className={`text-[9px] font-medium leading-tight relative z-10 max-w-[145px] ${activeTab === 'pending'
                ? (isDark ? 'text-slate-700' : 'text-slate-300')
                : (isDark ? 'text-slate-400' : 'text-slate-500')
                }`}>
                {TAB_CONFIG.pending.subtitle}
              </p>
              <div className="absolute -bottom-1 -right-1 w-14 h-14 pointer-events-none select-none z-0">
                <img
                  src={TAB_CONFIG.pending.img}
                  alt="On Going"
                  className="w-full h-full object-contain"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              </div>
            </div>

            {/* 3. HISTORICAL MY TRAINING CAPSULE */}
            <div
              onClick={() => setActiveTab('historical')}
              style={{
                height: `${VarThreeButtonsHeightAdjuster}px`,
                borderRadius: `${Math.round(20 * VarOverallCornerRoundednessAdjuster)}px`
              }}
              className={`relative p-3.5 flex flex-col justify-between transition-all cursor-pointer overflow-hidden border ${getTabButtonClasses('historical')}`}
            >
              <div className="flex justify-between items-start relative z-10">
                <h3 className="text-[14px] font-voda font-bold tracking-tight leading-tight">
                  Training History
                </h3>
              </div>
              <p className={`text-[9px] font-medium leading-tight relative z-10 max-w-[145px] ${activeTab === 'historical'
                ? (isDark ? 'text-slate-700' : 'text-slate-300')
                : (isDark ? 'text-slate-400' : 'text-slate-500')
                }`}>
                {TAB_CONFIG.historical.subtitle}
              </p>
              <div className="absolute -bottom-1 -right-1 w-14 h-14 pointer-events-none select-none z-0">
                <img
                  src={TAB_CONFIG.historical.img}
                  alt="Historical"
                  className="w-full h-full object-contain"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              </div>
            </div>

          </div>

          {/* ========================================================================= */}
          {/* 👉 RIGHT COLUMN: DYNAMIC GALLERY (CARDS AND L-BASE VIEW)                  */}
          {/* ========================================================================= */}
          <div
            style={isWide ? { width: VarRightSectionWidth, flex: `0 0 ${VarRightSectionWidth}` } : { width: '100%' }}
            className="flex flex-col min-w-0"
          >
            {/* 🌟 1. TOP-RIGHT ARM: CONTROLS & DYNAMIC BIG COUNTER (ELEVATED Z-INDEX) */}
            <div
              style={{
                backgroundColor: lCardBg,
                borderTopRightRadius: `${Math.round(20 * VarOverallCornerRoundednessAdjuster)}px`,
                borderTopLeftRadius: `${Math.round(20 * VarOverallCornerRoundednessAdjuster)}px`
              }}
              className="w-full min-h-[100px] py-3 lg:py-0 lg:h-[100px] px-4 lg:px-6 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 border-t border-l border-r border-black/5 dark:border-white/5 transition-colors relative z-30"
            >
              {/* Left Side: Dynamic Big Counter + Category Headline */}
              <div className="flex items-center gap-4">
                <span
                  style={{ color: activeTabConfig.counterColor }}
                  className="text-5xl font-black leading-none tracking-tight font-voda font-bold"
                >
                  {trainingCount}
                </span>
                <span className="text-[15px] font-voda font-bold text-slate-900 dark:text-white leading-tight tracking-tight">
                  Total <br /> {activeTabConfig.title}
                </span>
              </div>

              {/* Right Side: Search Input & Sort Dropdown (the Campaigns gallery's) */}
              <div className="flex flex-col gap-2 max-w-[340px] w-full">
                <div className="relative flex items-center">
                  <input
                    type="text"
                    placeholder="Search by Training Name or Training ID"
                    aria-label="Search trainings"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full h-7 pl-3 pr-8 rounded-lg bg-[#EEF2F6] dark:bg-[#12141A] font-bold text-slate-800 dark:text-slate-200 text-[9px] placeholder-slate-400 outline-none border border-black/5 dark:border-white/5"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
                </div>

                <div className="relative w-40">
                  <button
                    type="button"
                    data-training-sort
                    aria-haspopup="listbox"
                    aria-expanded={showSortDropdown}
                    onClick={() => setShowSortDropdown(!showSortDropdown)}
                    className="w-full h-6 px-2.5 rounded-lg bg-[#EEF2F6] dark:bg-[#12141A] text-slate-700 dark:text-slate-300 text-[8px] font-bold flex items-center justify-between border border-black/5 dark:border-white/5 cursor-pointer shadow-2xs"
                  >
                    <span className="truncate">Sort By: {sortLabel}</span>
                    <ChevronDown className="w-3 h-3 text-slate-500 shrink-0 ml-1" />
                  </button>

                  {showSortDropdown && (
                    <div role="listbox" className="absolute top-7 left-0 w-44 bg-white dark:bg-[#161820] rounded-md shadow-2xl border border-black/10 dark:border-white/10 py-1 z-[100] flex flex-col">
                      {sortOptions.map(({ label }) => (
                        <button
                          key={label}
                          type="button"
                          role="option"
                          aria-selected={sortLabel === label}
                          onClick={() => {
                            setSortBy(label);
                            setShowSortDropdown(false);
                          }}
                          className={`px-3 py-1 text-left text-[9px] font-bold cursor-pointer transition-colors ${
                            sortLabel === label
                              ? "bg-indigo-50 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-300"
                              : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 🌟 2. CONTINUOUS LOWER L-BASE: MY TRAINING FEED */}

            {/* LOWER SECTION: PENDING TABLE OR TRAINING HISTORY HEADER */}
            <div
              style={{
                backgroundColor: lCardBg,
                // Wide: a fixed panel that scrolls inside; narrower: the page scrolls.
                ...(isWide ? { flex: '1 1 0', minHeight: 320 } : { minHeight: 320 }),
                borderBottomLeftRadius: `${Math.round(
                  20 * VarOverallCornerRoundednessAdjuster
                )}px`,
                borderBottomRightRadius: `${Math.round(
                  20 * VarOverallCornerRoundednessAdjuster
                )}px`,
              }}
              className="w-full p-4 flex flex-col gap-3 overflow-y-auto border-b border-l border-r border-black/5 dark:border-white/5 transition-colors [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-md"
            >
              {activeTab === "pending" ? (
                // Pending tab: display the existing table
                <PendingTrainingTableData
                  searchTerm={searchTerm}
                  sortBy={sortLabel}
                  onCountChange={setTrainingCount}
                />
              ) : activeTab === "historical" ? (
                // History tab: display only the title header
                
                  <HistoryTrainingTableData searchTerm={searchTerm}
                  sortBy={sortLabel}
                  onCountChange={setTrainingCount} />
                
              ) : null}
            </div>

          </div>
        </div>
      </div>
    </>
  );
};

export default MyTraining;