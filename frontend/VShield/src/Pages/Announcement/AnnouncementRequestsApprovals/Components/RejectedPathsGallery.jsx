import { useState, useMemo } from "react";
import {
  Search,
  ChevronDown,
  ExternalLink,
  UserX,
  Settings,
  UploadCloud
} from "lucide-react";
import { parseDate, APPROVER_KEY } from "./announcementHelpers";
import { formatShortDate as shortDateUK } from '../../../../shared/dateTime';

export const VarOverallCornerRoundednessAdjuster = 0.6;
export const VarGallaryCardsScaleAdjuster = 1.0;
export const VarGalleryLowerBaseHeightAdjuster = 420;

const getLCardBg = (isDark) => (isDark ? "#0B1121" : "#FFFFFF");

const CAPSULE_THEME_COLOR = "#FCD5CE";
const CAPSULE_COUNTER_COLOR = "#F43F5E";

// "10/12/2026 09:00 AM" -> "12-Oct-26"
// "2-Jan-26", the UK date (shared/dateTime.js)
const formatShortDate = (dateStr) =>
  dateStr ? (parseDate(dateStr).getTime() ? shortDateUK(parseDate(dateStr)) : "") || String(dateStr).split(" ")[0] || "N/A" : "N/A";

const getCleanUserName = (emailStr) => {
  if (!emailStr) return "Manager";
  const prefix = emailStr.split("@")[0] || "";
  return (
    prefix
      .split(".")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ") || emailStr
  );
};

const RejectedPathsGallery = ({
  announcements = [],
  isDark,
  userEmail = "",
  isManager = false,
  onEdit,
  onSendForApproval,
  onLaunch,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [sortBy, setSortBy] = useState("Latest Date");
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [detailModalItem, setDetailModalItem] = useState(null);

  const lCardBg = getLCardBg(isDark);

  const handleDetailsClick = (e, item) => {
    e.stopPropagation();
    if (onLaunch) {
      onLaunch(item);
    } else {
      setDetailModalItem(item);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const list = announcements.filter((a) => {
      const isRejected = a.AnnouncementStatus === "Rejected";
      // Manager sees all rejected; Creator sees only their own
      const matchesSearch =
        !q ||
        (a.announcementId && a.announcementId.toLowerCase().includes(q)) ||
        (a.AnnouncementTitle && a.AnnouncementTitle.toLowerCase().includes(q));
      return isRejected && matchesSearch;
    });

    list.sort((a, b) => {
      const dateA = parseDate(a.AnnouncementCreationDate).getTime();
      const dateB = parseDate(b.AnnouncementCreationDate).getTime();
      if (sortBy === "Oldest Date") return dateA - dateB;
      return dateB - dateA;
    });

    return list;
  }, [announcements, userEmail, isManager, searchTerm, sortBy]);

  return (
    <>
      <div className="gallery-wrapper relative flex flex-col w-full select-none font-sans overflow-x-hidden pb-2">
        {/*  1.  CAPSULE HEADER (TOP-LEFT) */}
        <div
          style={{
            backgroundColor: CAPSULE_THEME_COLOR,
            borderRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
          }}
          className="absolute top-0 left-0 w-[176px] h-[126px] p-3 flex flex-col justify-between shadow-xs z-20 text-slate-900 select-none overflow-hidden flex-shrink-0 text-left"
        >
          <div className="flex justify-between items-start relative z-10">
            <h3 className="text-[14.5px] font-voda font-bold tracking-tight leading-tight">
              Rejected
              <br />
              Announcements
            </h3>
          </div>

          <p className="text-[9px] font-bold text-slate-700 leading-tight relative z-10 max-w-[115px] mb-1">
            Announcements that were reviewed and rejected by managers
          </p>
        </div>

        {/*  2. Concave Arc Fillet */}
        <div className="absolute top-[118px] left-[166px] w-4 h-4 pointer-events-none z-20 overflow-hidden">
          <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none">
            <path d="M 0 16 A 16 16 0 0 0 16 0 V 16 H 0 Z" fill={lCardBg} />
          </svg>
        </div>

        {/*  3. Top-Right Arm of L-Shape Container */}
        <div
          style={{
            backgroundColor: lCardBg,
            borderTopRightRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
            borderTopLeftRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
          }}
          className="w-[calc(100%-182px)] ml-auto h-[133px] px-4 py-2.5 flex items-center justify-between relative z-30 select-none transition-colors border-t border-r border-black/5 dark:border-white/5 flex-shrink-0"
        >
          <div className="flex flex-col gap-2 -mt-8 max-w-[340px] w-full text-left">
            <div className="relative flex items-center">
              <input
                type="text"
                placeholder="Search by Announcement ID or Title"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-7 pl-3 pr-8 rounded-lg bg-[#EEF2F6] dark:bg-[#12141A] font-bold text-slate-800 dark:text-slate-200 text-[9px] placeholder-slate-400 outline-none border border-black/5 dark:border-white/5"
              />
              <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
            </div>

            <div className="relative w-44">
              <button
                type="button"
                onClick={() => setShowSortDropdown(!showSortDropdown)}
                className="w-full h-6 px-2.5 rounded-lg bg-[#EEF2F6] dark:bg-[#12141A] text-slate-700 dark:text-slate-300 text-[8px] font-bold flex items-center justify-between border border-black/5 dark:border-white/5 cursor-pointer shadow-2xs"
              >
                <span className="truncate">Sort: {sortBy}</span>
                <ChevronDown className="w-3 h-3 text-slate-500 shrink-0 ml-1" />
              </button>

              {showSortDropdown && (
                <div className="absolute top-7 left-0 w-44 bg-white dark:bg-[#161820] rounded-md shadow-2xl border border-black/10 dark:border-white/10 py-1 z-[100] flex flex-col">
                  {["Latest Date", "Oldest Date"].map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => {
                        setSortBy(option);
                        setShowSortDropdown(false);
                      }}
                      className={`px-3 py-1 text-left text-[9.5px] font-bold cursor-pointer transition-colors ${sortBy === option
                        ? "bg-[#FCD5CE] text-[#BE123C] dark:bg-rose-950 dark:text-rose-300"
                        : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end justify-center text-right pr-2">
            <span
              style={{ color: CAPSULE_COUNTER_COLOR }}
              className="text-5xl font-black leading-none tracking-tight font-voda-exb"
            >
              {String(filteredItems.length).padStart(2, "0")}
            </span>
            <span className="text-[13.5px] font-voda font-bold text-slate-900 dark:text-white mt-1 leading-tight tracking-tight text-right">
              Total Rejected
              <br />
              Announcements
            </span>
          </div>
        </div>

        {/*  4. Continuous Lower L-Base */}
        <div
          style={{
            backgroundColor: lCardBg,
            height: `${VarGalleryLowerBaseHeightAdjuster}px`,
            borderTopLeftRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
            borderTopRightRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
            borderBottomLeftRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
            borderBottomRightRadius: `${Math.round(16 * VarOverallCornerRoundednessAdjuster)}px`,
          }}
          className="w-full p-5 pb-6 flex flex-col gap-4 overflow-y-auto z-10 border-b border-l border-r border-black/5 dark:border-white/5 transition-colors [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:bg-slate-300 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-md"
        >
          {filteredItems.length === 0 ? (
            <div className="w-full h-full min-h-[160px] flex items-center justify-center text-center">
              <p className="text-xs font-bold text-slate-400">
                No rejected announcements found.
              </p>
            </div>
          ) : (
            filteredItems.map((item) => {
              const rejectedByEmail = item[APPROVER_KEY] || "Admin";
              const rejectedByName = getCleanUserName(rejectedByEmail);
              const isScenario = item.AnnouncementStartType === "Scenario";

              return (
                <div
                  key={item.announcementId}
                  onClick={(e) => handleDetailsClick(e, item)}
                  style={{
                    borderRadius: `${Math.round(14 * VarOverallCornerRoundednessAdjuster)}px`,
                    transform: `scale(${VarGallaryCardsScaleAdjuster})`,
                  }}
                  className="w-full box-border bg-[#EEF2F6] dark:bg-[#15171E] px-3 pt-1 pb-2 flex items-center justify-between text-slate-900 dark:text-slate-100 shadow-2xs border border-black/5 dark:border-white/5 hover:border-black/10 transition-colors hover:scale-[1.01] cursor-pointer flex-shrink-0"
                >
                  <div className="flex flex-col text-left leading-tight min-w-0 flex-1 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[9.5px] font-bold text-[#F43F5E] tracking-wide font-mono-tech shrink-0">
                        {item.announcementId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[8.5px] font-black tracking-wide shadow-2xs border ${isScenario
                          ? "bg-violet-100 text-violet-800 border-violet-300/40"
                          : "bg-amber-100 text-amber-800 border-amber-300/40"
                          }`}
                      >
                        {isScenario ? "Scenario Email" : "Custom Email"}
                      </span>
                    </div>
                    <h4 title={item.AnnouncementTitle} className="block w-[500px] truncate text-[12px] font-voda font-bold tracking-tight leading-tight text-slate-900 dark:text-white truncate mt-1">
                      {item.AnnouncementTitle}
                    </h4>
                    <p
                      className="text-[9.5px] font-medium text-slate-700 dark:text-slate-300 leading-snug mt-0.5 line-clamp-2"
                      data-reject-reason
                    >
                      <strong className="font-bold text-[#BE123C] dark:text-rose-300">
                        Reason:{" "}
                      </strong>
                      {item.AnnouncementNotificationMessage ||
                        "No reason given"}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-2.5 shrink-0">
                    <div className="flex items-center gap-1.5 flex-nowrap">
                      <span
                        title={`Rejected by ${rejectedByEmail}`}
                        className="h-5 px-2 rounded-md bg-[#FEE2E2] dark:bg-rose-950/60 text-[#BE123C] dark:text-rose-300 text-[8px] font-voda font-bold whitespace-nowrap flex items-center gap-1 border border-[#FCA5A5]/40 shadow-2xs"
                      >
                        <UserX className="w-2.5 h-2.5 stroke-[2.5]" />
                        <span>
                          Rejected by:{" "}
                          <strong className="font-bold font-voda">
                            {rejectedByName}
                          </strong>
                        </span>
                      </span>

                      <span className="text-[8px] font-bold text-slate-600 dark:text-slate-300 hidden sm:inline whitespace-nowrap">
                        Created By:{" "}
                        <span className="font-semibold text-slate-500">
                          {item.AnnouncementCreatedBy?.split("@")?.[0] ||
                            "Editor"}
                        </span>
                      </span>

                      <button
                        type="button"
                        onClick={(e) => handleDetailsClick(e, item)}
                        className="text-slate-500 hover:text-black dark:hover:text-white cursor-pointer ml-1 transition-colors"
                        title="View Full Specifications"
                      >
                        <ExternalLink className="w-3.5 h-3.5 stroke-[2.2]" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2 flex-nowrap">
                      {/* Only creators can edit / resubmit; managers just view */}
                      {!isManager && onEdit && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(item);
                          }}
                          className="h-6 px-2.5 rounded-md bg-slate-600 hover:bg-slate-700 text-white text-[8px] font-voda font-bold uppercase tracking-wider transition-all shadow-2xs hover:scale-102 active:scale-95 cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <Settings className="w-2.5 h-2.5" />
                          Settings
                        </button>
                      )}
                      {!isManager && onSendForApproval && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSendForApproval(item);
                          }}
                          className="h-6 px-2.5 rounded-md bg-violet-600 hover:bg-violet-700 text-white text-[8px] font-voda font-bold uppercase tracking-wider transition-all shadow-2xs hover:scale-102 active:scale-95 cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                        >
                          <UploadCloud className="w-2.5 h-2.5" />
                          Send for Approval
                        </button>
                      )}
                      <span className="text-[8.5px] font-bold text-slate-600 dark:text-slate-400 mr-2 whitespace-nowrap">
                        Created:{" "}
                        {formatShortDate(item.AnnouncementCreationDate)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* ========================================================================= */}
        {/* ── 🌟 SPECIFICATIONS MODAL ──                                            */}
        {/* ========================================================================= */}
        {detailModalItem && (
          <div className="fixed inset-0 z-[150] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div
              style={{
                backgroundColor: CAPSULE_THEME_COLOR,
                borderRadius: `${Math.round(24 * VarOverallCornerRoundednessAdjuster)}px`,
              }}
              className="w-full max-w-3xl border border-black/10 p-6 relative overflow-hidden shadow-2xl flex flex-col gap-3.5 text-slate-900 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-white/80 text-slate-900 shadow-2xs border border-black/5">
                  <span className="w-2 h-2 rounded-full bg-[#F43F5E]" />
                  <span>{detailModalItem.announcementId} (Rejected)</span>
                </div>

                <button
                  type="button"
                  onClick={() => setDetailModalItem(null)}
                  className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white font-voda font-bold text-[9px] uppercase cursor-pointer transition-colors shadow-2xs"
                >
                  Close
                </button>
              </div>

              <div className="flex flex-col gap-1">
                <h3 title={detailModalItem.AnnouncementTitle} className="block w-[400px] truncate text-xl font-voda font-bold tracking-tight text-slate-950">
                  {detailModalItem.AnnouncementTitle}
                </h3>


                <p className="w-full max-w-[700px] line-clamp-2 text-[12px] font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                  <strong className="font-bold">
                    Description:{" "}
                  </strong>
                  <span title={detailModalItem.AnnouncementDescription}>
                    {detailModalItem.AnnouncementDescription || "NA"}
                  </span>
                </p>
                <div className="text-[11px] font-bold text-slate-800 mt-0.5">
                  Created on:{" "}
                  {formatShortDate(detailModalItem.AnnouncementCreationDate)}{" "}
                  &bull; Created By:{" "}
                  {detailModalItem.AnnouncementCreatedBy || "N/A"}
                  {detailModalItem["Approved/RejectedBy"] && (
                    <span className="ml-2 font-bold text-[#BE123C]">
                      &bull; Rejected by:{" "}
                      {detailModalItem["Approved/RejectedBy"]}
                    </span>
                  )}
                </div>
              </div>

              {detailModalItem.AnnouncementNotificationMessage && (
                <div className="p-3.5 rounded-xl bg-red-100/90 border border-red-300 text-red-950 flex flex-col gap-1 shadow-2xs">
                  <span className="text-[11px] font-voda font-bold uppercase tracking-wider text-red-700">
                    Rejection Feedback & Remarks:
                  </span>
                  <p className="text-[12px] font-medium leading-relaxed">
                    {detailModalItem.AnnouncementNotificationMessage}
                  </p>
                </div>
              )}

              <div className="w-full h-px bg-black/10" />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2.5 gap-x-6 text-[12px] font-medium text-slate-800">
                <div>
                  <strong>Start Type: </strong>
                  <span>
                    {detailModalItem.AnnouncementStartType || "Scenario"}
                  </span>
                </div>
                <div>
                  <strong>User List: </strong>
                  <span className="font-mono-tech text-[#E60000] font-bold">
                    {detailModalItem.AnnouncementUserListID} (
                    {detailModalItem.AnnouncementRecipientGroupType ===
                      "UserList"
                      ? "User list"
                      : "Individual entry"}
                    )
                  </span>
                </div>
                <div>
                  <strong>Scheduled Start: </strong>
                  <span className="font-semibold">
                    {formatShortDate(
                      detailModalItem.AnnouncementStartTime,
                      true,
                    )}
                  </span>
                </div>
                <div>
                  <strong>Scheduled End: </strong>
                  <span className="font-semibold">
                    {formatShortDate(detailModalItem.AnnouncementEndTime, true)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
};

export default RejectedPathsGallery;
