import { useState, useEffect } from "react";
import { useUserType } from "../../UserTypeContext/UserTypeContext";
import { motion, AnimatePresence } from "framer-motion";
import Toast from "../../GlobalComponents/Toast";
import {
  Search,
  Trash2,
  Edit3,
  X,
  ChevronDown,
  RefreshCw,
  Send,
} from "lucide-react";

// Default initial dataset
import defaultEmailData from "./EmailIDsAndDomains.json";
import { api } from "../../services/api";
import {
  canSendVerification,
  isVerifiableEmail,
  verificationMessage,
  verificationOf,
} from "../../services/senderVerification";

//Import Assets
import EmailIDsDarkIcon from "../../assets/EmailIDsAndDomainsAssets/EmailIDsAndDomainsDarkModeIcon.png";
import EmailIDsLightIcon from "../../assets/EmailIDsAndDomainsAssets/EmailIDsAndDomainsLightModeIcon.png";
import { PAGE_SCALE } from '../../shared/SharedStyles';
import { nowInAppZone } from '../../shared/dateTime';

import Overlay from '../../GlobalComponents/Overlay';
// =========================================================================
// 🎛️ SCALE CONTROL & BRAND CONSTANTS
// =========================================================================
const VarOverallRoundednessScale = 0.5;

const VODAFONE_FONT_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Montserrat:wght@700;800;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&family=JetBrains+Mono:wght@500;600;700&display=swap');
  
  .font-voda-exb {
    font-family: 'Vodafone ExB', 'Montserrat', sans-serif;
    font-weight: 900;
  }
  .font-mono-tech {
    font-family: 'JetBrains Mono', monospace;
  }
  .rounded-3xl { border-radius: ${Math.round(28 * VarOverallRoundednessScale)}px !important; }
  .rounded-2xl { border-radius: ${Math.round(20 * VarOverallRoundednessScale)}px !important; }
  .rounded-xl  { border-radius: ${Math.round(14 * VarOverallRoundednessScale)}px !important; }
  .rounded-lg  { border-radius: ${Math.round(10 * VarOverallRoundednessScale)}px !important; }
  .rounded-md  { border-radius: ${Math.round(6 * VarOverallRoundednessScale)}px !important; }
`;

const PRESET_DOMAINS = ["@vodafone.com", "@internal.secure", "@notify.hub"];

// Badge colours for each SES verification state
const TONE_CLASS = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  bad: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  muted: "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300",
};

const EmailIDsAndDomains = () => {
  const { isDark } = useUserType?.() || { isDark: false };

  // Backed by the API (falls back to bundled JSON only if the API is unreachable).
  const [emailsList, setEmailsList] = useState([]);

  // Form Inputs
  const [localPart, setLocalPart] = useState("");
  const [domainPart, setDomainPart] = useState("");
  const [description, setDescription] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Search & Edit States
  const [searchQuery, setSearchQuery] = useState("");
  const [editingItem, setEditingItem] = useState(null);
  const [toastMessage, setToastMessage] = useState("");
  const [toastTone, setToastTone] = useState("good");
  const [isSaving, setIsSaving] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sendingId, setSendingId] = useState(null);

  // Load sender identities (with their live SES verification state).
  const loadEmails = () =>
    api.senderIdentities
      .list()
      .then((items) => (Array.isArray(items) ? items : []));

  useEffect(() => {
    let active = true;
    loadEmails()
      .then((items) => {
        if (active) setEmailsList(items);
      })
      .catch((err) => {
        console.error("Failed to load sender identities", err);
        if (active) setEmailsList(defaultEmailData || []);
      });
    return () => {
      active = false;
    };
  }, []);

  const [toastDuration, setToastDuration] = useState(2500);
  const showToast = (msg, tone = "good", ms = 2500) => {
    setToastMessage(msg);
    setToastTone(tone);
    setToastDuration(ms);
  };

  // Re-read every address's state from SES (after someone clicks a link).
  const handleRefresh = () => {
    setIsRefreshing(true);
    loadEmails()
      .then((items) => {
        setEmailsList(items);
        showToast("Verification status updated from SES");
      })
      .catch(() =>
        showToast("Could not reach the server. Please try again.", "bad"),
      )
      .finally(() => setIsRefreshing(false));
  };

  // Ask SES to email the verification link again.
  const handleSendVerification = (item) => {
    setSendingId(item.id);
    api.senderIdentities
      .sendVerification(item.id)
      .then((saved) => {
        setEmailsList((prev) =>
          prev.map((x) => (x.id === item.id ? { ...x, ...saved } : x)),
        );
        const m = verificationMessage(saved);
        showToast(m.text, m.tone, 6000);
      })
      .catch((err) =>
        showToast(
          err?.message || "Could not send the verification email.",
          "bad",
          6000,
        ),
      )
      .finally(() => setSendingId(null));
  };

  // Formatted Current Date (e.g., July 17th, 2026)
  const getFormattedDate = () => {
    // today in the UK (shared/dateTime.js)
    const today = nowInAppZone();
    const day = today.getDate();
    const month = today.toLocaleString("en-GB", { month: "long" });
    const year = today.getFullYear();
    const nth = (d) => {
      if (d > 3 && d < 21) return "th";
      switch (d % 10) {
        case 1:
          return "st";
        case 2:
          return "nd";
        case 3:
          return "rd";
        default:
          return "th";
      }
    };
    return `${month} ${day}${nth(day)}, ${year}`;
  };

  // Real-time Preview Calculator
  const calculatedPreview = () => {
    const cleanLocal = localPart.trim();
    const cleanDomain = domainPart.trim();

    if (!cleanLocal && !cleanDomain) {
      return "";
    }

    const formattedDomain = cleanDomain
      ? cleanDomain.startsWith("@")
        ? cleanDomain
        : `@${cleanDomain}`
      : "@domain";

    return `${cleanLocal || "username"}${formattedDomain}`;
  };

  // Unique Domains Count
  const uniqueDomainsCount = new Set(
    emailsList.map((item) => {
      const parts = item.email.split("@");
      return parts.length > 1 ? parts[1].toLowerCase() : "domain";
    }),
  ).size;

  // Handle Submit Form
  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanLocal = localPart.trim();
    if (!cleanLocal) {
      showToast("Please enter the local part of the Email ID");
      return;
    }

    const cleanDomain = domainPart.trim();
    if (!cleanDomain) {
      showToast("Please enter the domain part of the Email ID", "bad");
      return;
    }
    const finalDomain = cleanDomain.startsWith("@")
      ? cleanDomain
      : `@${cleanDomain}`;

    const fullEmail = `${cleanLocal}${finalDomain}`;
    if (!isVerifiableEmail(fullEmail)) {
      showToast(
        `${fullEmail} is not a full email address SES can verify, like name@vodafone.com`,
        "bad",
        5000,
      );
      return;
    }

    // Duplicate Check
    if (
      emailsList.some(
        (item) => item.email.toLowerCase() === fullEmail.toLowerCase(),
      )
    ) {
      showToast("This Email ID already exists in repository!");
      return;
    }

    const newItem = {
      email: fullEmail,
      description: description.trim() || "No description",
      createdDate: getFormattedDate(),
      status: "Active",
      usageCount: 0,
    };

    setIsSaving(true);
    api.senderIdentities
      .create(newItem)
      .then((saved) => {
        setEmailsList((prev) => [saved, ...prev]);
        setLocalPart("");
        setDomainPart("");
        setDescription("");
        const m = verificationMessage(saved);
        showToast(`Saved. ${m.text}`, m.tone, 7000);
      })
      .catch((err) => {
        console.error(err);
        showToast(
          err?.message || "Could not save Email ID. Please try again.",
          "bad",
          5000,
        );
      })
      .finally(() => setIsSaving(false));
  };

  // Handle Delete
  const handleDelete = (id) => {
    const target = emailsList.find((item) => item.id === id);
    api.senderIdentities
      .remove(id)
      .then(() => {
        setEmailsList((prev) => prev.filter((item) => item.id !== id));
        showToast(`Deleted ${target?.email || "Email ID"}`);
      })
      .catch((err) => {
        console.error(err);
        showToast("Could not delete Email ID. Please try again.");
      });
  };

  // Handle Save Edit Modal
  const handleSaveEdit = () => {
    if (!editingItem) return;
    const { id, ...patch } = editingItem;
    api.senderIdentities
      .update(id, patch)
      .then((updated) => {
        setEmailsList((prev) =>
          prev.map((item) => (item.id === id ? updated : item)),
        );
        setEditingItem(null);
        if (updated?.verificationEmailSent || updated?.verificationError) {
          const m = verificationMessage(updated);
          showToast(`Updated. ${m.text}`, m.tone, 7000);
        } else {
          showToast("Updated Email record");
        }
      })
      .catch((err) => {
        console.error(err);
        showToast(
          err?.message || "Could not update Email record. Please try again.",
          "bad",
          5000,
        );
      });
  };

  // Search Filter
  const filteredEmails = emailsList.filter(
    (item) =>
      item.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.description.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  // Background Theme Tokens
  const cardBg = isDark ? "#202127" : "#F1F4F9";
  const inputBg = isDark ? "#15161A" : "#FFFFFF";
  const textColor = isDark ? "text-white" : "text-slate-900";

  return (
    <>
      <style>{VODAFONE_FONT_STYLE}</style>

      <div
        style={{ zoom: PAGE_SCALE }}
        className="w-full max-w-[2560px] mx-auto p-3 sm:p-3.5 -mt-2 select-none font-sans flex flex-col gap-2.5 h-full overflow-hidden"
      >
        {/* ========================================================================= */}
        {/* ── 1. TOP FULL-WIDTH SECTION BAR: "ADD NEW EMAIL ID & DOMAIN" ─────────── */}
        {/* ========================================================================= */}
        <div
          className={`w-full h-[40px] py-2.5 px-6 -mt-2 rounded-2xl border flex items-center justify-between flex-shrink-0 transition-colors duration-300 shadow-sm ${
            isDark
              ? "bg-white text-black border-white/10"
              : "bg-[#000000] text-white border-black/10"
          }`}
        >
          <div className="flex items-center gap-3">
            <h1 className="text-[13.5px] font-bold tracking-tight">
              EMAIL IDs & DOMAINS
            </h1>
          </div>
        </div>

        <div
          className={`w-full h-auto min-h-[36px] px-4 py-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors duration-300 select-none ${
            isDark
              ? "bg-black/40 text-slate-200 border-white/15"
              : "bg-white/40 text-slate-700 border-black/10"
          }`}
        >
          {/* Left Section: Action Title */}
          <span
            className={`text-[11px] uppercase tracking-wider font-voda font-bold shrink-0 ${
              isDark ? "text-white" : "text-black"
            }`}
          >
            Add New Email IDs & Domains
          </span>

          {/* Right Section: Informational Text with Circle-I Icon at the start */}
          <div className="flex items-start gap-1.5 max-w-2xl sm:justify-end">
            <span
              className={`text-[9.5px] font-bold leading-normal ${
                isDark ? "text-slate-400" : "text-slate-500"
              }`}
            >
              Add an Email ID here and SES emails it a verification link. Once
              the link is clicked the ID is verified, and campaigns can send
              from it.
            </span>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── 2. MAIN 2-COLUMN DASHBOARD (STANDALONE & UNCUT) ────────────────────── */}
        {/* ========================================================================= */}
        <div className="flex flex-col lg:flex-row gap-3 w-full items-start lg:items-stretch flex-1 min-h-0">
          {/* ========================================================================= */}
          {/* ── COLUMN 1 (LEFT 65%): FORM CONTAINER WRAPPER ────────────────────────── */}
          {/* ========================================================================= */}
          <div
            className={`w-full lg:w-[70%] p-3.5 sm:p-4 rounded-2xl border flex flex-col justify-between gap-2.5 shadow-sm transition-all duration-300 ${
              isDark
                ? "bg-[#15161A] border-white/10"
                : "bg-white border-slate-200"
            }`}
          >
            {/* ROW 1: [Local Part] + [Domain Part] */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              {/* Local Part Card */}
              <div
                className="p-3.5 rounded-2xl flex flex-col justify-between min-h-[105px] transition-colors h-full"
                style={{ backgroundColor: cardBg }}
              >
                <div>
                  <h3
                    className={`text-[15px] -mt-1 font-voda font-bold tracking-tight ${textColor}`}
                  >
                    Local Part
                  </h3>
                  <p
                    className={`text-[9.5px] font-medium mt-0.5 mb-2 ${isDark ? "text-slate-400" : "text-slate-500"}`}
                  >
                    Enter the local part of the Email ID
                  </p>
                </div>

                <div
                  className="w-full px-3.5 py-2 rounded-md flex shadow-2xs mt-2"
                  style={{ backgroundColor: inputBg }}
                >
                  <textarea
                    value={localPart}
                    onChange={(e) => setLocalPart(e.target.value)}
                    placeholder="Type here.."
                    rows={3}
                    className={`w-full bg-transparent text-[11px] font-medium outline-none resize-none text-left align-top ${textColor}`}
                  />
                </div>
              </div>

              {/* Domain Part Card */}
              <div
                className="p-3.5 rounded-2xl flex flex-col justify-between min-h-[115px] transition-colors relative h-full"
                style={{ backgroundColor: cardBg }}
              >
                <div>
                  <h3
                    className={`text-[15px] -mt-1 font-voda font-bold tracking-tight ${textColor}`}
                  >
                    Domain Part
                  </h3>
                  <p
                    className={`text-[9.5px] font-medium mt-0.5 mb-2 ${isDark ? "text-slate-400" : "text-slate-500"}`}
                  >
                    Enter or selected the Domain part of the Email ID
                  </p>
                </div>

                <div
                  className="w-full px-3.5 py-2 rounded-md flex shadow-2xs mt-2 relative"
                  style={{ backgroundColor: inputBg }}
                >
                  <textarea
                    value={domainPart}
                    onChange={(e) => setDomainPart(e.target.value)}
                    placeholder="Type here.."
                    rows={3}
                    className={`w-full bg-transparent text-[11px] font-medium outline-none resize-none text-left align-top ${textColor}`}
                  />

                  {/* Dropdown Selector Button */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                      className={`w-[135px] px-2.5 py-1.5 rounded-lg text-[8.5px] font-voda font-bold flex justify-between items-center gap-1 transition-colors cursor-pointer ${
                        isDark
                          ? "bg-[#2E313D] hover:bg-[#393C49] text-slate-200"
                          : "bg-[#EAEFF5] hover:bg-[#DCE3EC] text-slate-800"
                      }`}
                    >
                      <span>Select from existing</span>
                      <ChevronDown className="w-3 h-3 opacity-70" />
                    </button>

                    {/* Dropdown Menu */}
                    <AnimatePresence>
                      {isDropdownOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 5 }}
                          className={`absolute right-0 bottom-full mb-1 w-48 rounded-xl border shadow-xl z-30 py-1 overflow-hidden ${
                            isDark
                              ? "bg-[#202127] border-white/10 text-slate-200"
                              : "bg-white border-slate-200 text-slate-800"
                          }`}
                        >
                          {PRESET_DOMAINS.map((domain) => (
                            <button
                              key={domain}
                              type="button"
                              onClick={() => {
                                setDomainPart(domain);
                                setIsDropdownOpen(false);
                              }}
                              className={`w-full px-3 py-1.5 text-left text-[10px] font-mono-tech hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer block truncate ${
                                domainPart === domain
                                  ? "text-[#E60000] font-bold"
                                  : ""
                              }`}
                            >
                              {domain}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>

            {/* ── ROW 2 & 3 COMBINED: CONTINUOUS L-SHAPED CONTAINER (DESCRIPTION + REVIEW/SUBMIT) ── */}
            <div className="w-full flex items-end flex-1 min-h-0 relative">
              {/* Continuous L-Shaped Container Background & Content */}
              <div className="w-full flex flex-col h-full justify-between">
                {/* 1. Upper Part of L-Container: Description (Full Width) */}
                <div
                  className="w-full p-3.5 rounded-t-2xl rounded-br-2xl transition-colors flex-1 min-h-0 flex flex-col"
                  style={{ backgroundColor: cardBg }}
                >
                  <h3
                    className={`text-[14px] -mt-1 font-voda font-bold tracking-tight ${textColor}`}
                  >
                    Description
                  </h3>

                  <div
                    className="w-full px-3.5 py-2 rounded-lg mt-2.5 flex shadow-2xs flex-1 min-h-[72px]"
                    style={{ backgroundColor: inputBg }}
                  >
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Type here.."
                      rows={3}
                      className={`w-full h-full bg-transparent text-[11px] font-medium outline-none resize-none text-left align-top ${textColor}`}
                    />
                  </div>
                </div>

                {/* 2. Lower Part of L-Container: Review & Submit (Recessed on Right for Button) */}
                <div className="flex items-stretch w-full relative">
                  {/* Left Side: Review and Submit Box */}
                  <div
                    className="flex-1 p-3.5 rounded-b-2xl rounded-tr-none transition-colors relative"
                    style={{ backgroundColor: cardBg }}
                  >
                    <h3
                      className={`text-[14px] font-voda font-bold tracking ${textColor}`}
                    >
                      Review and Submit
                    </h3>

                    <div
                      className="w-full h-[64px] px-4 rounded-xl flex items-center justify-center text-center shadow-2xs mt-2.5 transition-colors"
                      style={{ backgroundColor: inputBg }}
                    >
                      <span
                        className={`text-[10.5px] sm:text-[11px] truncate ${
                          calculatedPreview()
                            ? "font-bold text-inherit"
                            : "font-bold text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {calculatedPreview() ||
                          "Above entered Email ID will be displayed here"}
                      </span>
                    </div>
                  </div>

                  {/* Right Cutout Slot with Concave Corner Fillet & Square Green Save & Submit Button */}
                  <div className="w-[140px] flex-shrink-0 flex items-center justify-center pl-3 relative">
                    {/* 🌟 Concave Arc Fillet in the Re-entrant Inner Corner */}
                    <svg
                      className="absolute top-0 left-0 w-3.5 h-3.5 pointer-events-none z-10"
                      viewBox="0 0 14 14"
                      fill="none"
                    >
                      <path d="M 0,0 H 14 A 14,14 0 0 0 0,14 Z" fill={cardBg} />
                    </svg>

                    {/* Isolated Square-like Save & Submit Button */}
                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={isSaving}
                      data-sender-submit
                      className="w-full h-[120px] disabled:opacity-60 disabled:cursor-wait -ml-2 mt-2 rounded-2xl bg-[#15171C] dark:bg-[#f1f4f9] hover:bg-[#595959] text-white dark:text-black flex flex-col items-start justify-top text-center shadow-xs cursor-pointer transition-transform active:scale-98"
                    >
                      <span className="text-[14px] mt-2 ml-2 font-voda font-bold leading-tight drop-shadow-xs">
                        {isSaving ? (
                          <>
                            Sending
                            <br />
                            to SES…
                          </>
                        ) : (
                          <>
                            Save &<br />
                            Submit
                          </>
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* ── COLUMN 2 (RIGHT 35%): DIRECTORY WRAPPER WITH L-SHAPED CONTAINER ─────── */}
          {/* ========================================================================= */}
          <div
            className={`w-full lg:w-[30%] min-w-0 min-h-0 p-3.5 sm:p-4 rounded-2xl border flex flex-col gap-2.5 shadow-sm transition-all duration-300 ${
              isDark
                ? "bg-[#15161A] border-white/10"
                : "bg-white border-slate-200"
            }`}
          >
            {/* Top Row: Standalone Black Card + Upper Part of L-Container ("Total Email IDs") */}
            <div className="flex items-stretch gap-2.5 w-full">
              {/* Standalone Black Card: Email IDs & Domains */}
              <div className="w-[50%] bg-[#0D0D11] text-white dark:bg-[#f1f4f9] rounded-xl p-3.5 mb-2 -mr-0.5 flex flex-col justify-between min-h-[120px] flex-shrink-0 z-10 relative overflow-hidden">
                <div className="relative z-10">
                  <h4 className="text-[14.5px] text-white dark:text-black font-voda font-bold leading-snug">
                    Email IDs &<br /> Domains
                  </h4>
                  <p className="text-[8.5px] w-[55%] font-medium leading-relaxed text-white dark:text-black mt-2">
                    Access all the Email IDs along with Domains which are been
                    added to VOISShield
                  </p>
                </div>

                {/* Cropped Illustration Asset Attached to Corner */}
                <div className="absolute -bottom-1 -right-1 w-20 h-20 pointer-events-none select-none z-0">
                  <img
                    src={isDark ? EmailIDsDarkIcon : EmailIDsLightIcon}
                    alt="Email IDs & Domains"
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                </div>
              </div>

              {/* 🌟 1. Upper Arm of L-Container: Total Email IDs Counter */}
              <div className="flex-1 p-3.5 rounded-t-xl rounded-tr-xl rounded-bl-none flex flex-col justify-between min-h-[120px] relative transition-colors bg-white/0">
                <div>
                  <span
                    className={`text-[15.5px] w-[70%] -mt-1.5 font-voda font-bold leading-tight block ${textColor}`}
                  >
                    Total Existing Email IDs
                  </span>
                  <div
                    className={`text-4xl font-voda font-bold leading-none my-2.5 ${textColor}`}
                  >
                    {emailsList.length.toString().padStart(2, "0")}
                  </div>
                </div>

                <span
                  className={`text-[11.5px] font-medium leading-tight block ${isDark ? "text-slate-400" : "text-slate-600"}`}
                >
                  Total Unique Domains:{" "}
                  {uniqueDomainsCount.toString().padStart(2, "0")}
                </span>
              </div>
            </div>

            {/* 🌟 2. Lower Body of L-Container: Search & Email Records Gallery (Full Width).
                flex-1 min-h-0: it takes the column's remaining height, so the list
                scrolls inside it instead of running past the column's bottom. */}
            <div
              className="w-full flex-1 min-h-0 p-3.5 rounded-2xl flex flex-col gap-3 -mt-2.5 transition-colors"
              style={{ backgroundColor: cardBg }}
            >
              {/* Search Input Bar with Right-Aligned Search Icon */}
              <div
                className="w-full px-3.5 py-2 rounded-xl flex items-center justify-between shadow-2xs"
                style={{ backgroundColor: inputBg }}
              >
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by Email ID"
                  className={`w-full bg-transparent text-[11px] font-medium outline-none pr-2 ${textColor}`}
                />
                <Search className="w-4 h-4 text-slate-500 flex-shrink-0" />
              </div>

              {/* Verification summary + refresh from SES */}
              <div className="flex items-center justify-between gap-2 -mt-1">
                <span
                  className={`text-[10px] font-semibold ${isDark ? "text-slate-400" : "text-slate-600"}`}
                >
                  Verified in SES:{" "}
                  {
                    emailsList.filter(
                      (x) => x.verificationStatus === "Verified",
                    ).length
                  }{" "}
                  of {emailsList.length}
                </span>
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  data-sender-refresh
                  title="Check every Email ID's verification status in SES again"
                  className={`px-2.5 py-1 rounded-lg text-[9.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-60 ${
                    isDark
                      ? "bg-[#202127] text-slate-200 hover:bg-[#2E313D]"
                      : "bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`}
                  />
                  Refresh status
                </button>
              </div>

              {/* 🌟 SCROLLABLE RECORDS LIST CONTAINER */}
              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col gap-2.5 pr-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-black/10 dark:[&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-full">
                {filteredEmails.length === 0 ? (
                  <div
                    className={`p-4 text-center rounded-xl border text-xs font-semibold ${
                      isDark
                        ? "border-white/5 text-slate-400"
                        : "border-slate-200 text-slate-500"
                    }`}
                  >
                    No Email IDs found.
                  </div>
                ) : (
                  filteredEmails.map((item) => (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -3 }}
                      className="p-3.5 rounded-2xl flex flex-col justify-between shadow-2xs transition-all flex-shrink-0 gap-1.5 min-w-0"
                      style={{ backgroundColor: inputBg }}
                    >
                      {/* Top Row: Email + Action Icons */}
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-[12px] font-voda font-bold truncate flex-1 min-w-0 ${textColor}`}
                          title={item.email}
                        >
                          {item.email}
                        </span>

                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {/* Edit Action Button */}
                          <button
                            type="button"
                            onClick={() => setEditingItem(item)}
                            className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                              isDark
                                ? "bg-[#202127] text-slate-300 hover:text-white"
                                : "bg-[#F1F4F9] text-slate-700 hover:text-black"
                            }`}
                            title="Edit"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete Action Button */}
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                              isDark
                                ? "bg-[#202127] text-slate-300 hover:text-red-500"
                                : "bg-[#F1F4F9] text-slate-700 hover:text-red-500"
                            }`}
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Middle: Description */}
                      <p className="text-[9.5px] font-normal leading-relaxed text-slate-700 dark:text-slate-300">
                        <strong className="font-bold text-slate-900 dark:text-white">
                          Description:
                        </strong>{" "}
                        {item.description}
                      </p>

                      {/* Bottom: SES verification state + Created Date. Wraps onto a
                          second line in a narrow column rather than run past the card. */}
                      <div className="w-full flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span
                            data-sender-status={
                              item.verificationStatus || "Not verified"
                            }
                            title={verificationOf(item).hint}
                            className={`px-2 py-0.5 rounded-full text-[9px] font-bold whitespace-nowrap ${TONE_CLASS[verificationOf(item).tone]}`}
                          >
                            {verificationOf(item).label}
                          </span>
                          {canSendVerification(item) && (
                            <button
                              type="button"
                              onClick={() => handleSendVerification(item)}
                              disabled={sendingId === item.id}
                              data-sender-verify={item.id}
                              className="text-[9px] font-bold text-[#E60000] hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                            >
                              <Send className="w-2.5 h-2.5" />
                              {sendingId === item.id
                                ? "Sending…"
                                : item.verificationStatus === "Pending"
                                  ? "Resend"
                                  : "Send verification"}
                            </button>
                          )}
                          {!isVerifiableEmail(item.email) && (
                            <span
                              className="text-[9px] font-medium text-slate-500 dark:text-slate-400 truncate"
                              title="SES can only verify a full address with a real domain"
                            >
                              Placeholder address
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[9px] font-medium whitespace-nowrap ${isDark ? "text-slate-400" : "text-slate-500"}`}
                        >
                          Created On: {item.createdDate}
                        </span>
                      </div>
                    </motion.div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ── MODAL: EDIT EMAIL RECORD DIALOG ────────────────────────────────────── */}
        {/* ========================================================================= */}
        <AnimatePresence>
          {editingItem && (
            <Overlay className="flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs select-none">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={`w-full max-w-md p-5 rounded-2xl border shadow-2xl ${
                  isDark
                    ? "bg-[#15161A] border-white/15 text-white"
                    : "bg-white border-slate-300 text-slate-900"
                }`}
              >
                <div className="flex items-center justify-between pb-2.5 border-b border-black/5 dark:border-white/5">
                  <h3 className="text-xs font-voda font-bold uppercase tracking-tight flex items-center gap-2">
                    <span className="w-1.5 h-3.5 rounded-full bg-[#E60000]" />
                    Edit Email Record
                  </h3>
                  <button
                    onClick={() => setEditingItem(null)}
                    className="opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="py-4 flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                      Email Address:
                    </label>
                    <input
                      type="text"
                      value={editingItem.email}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          email: e.target.value,
                        })
                      }
                      className={`w-full px-3 py-2 rounded-xl border text-[12px] font-medium outline-none ${
                        isDark
                          ? "bg-[#202127] border-white/15 text-white"
                          : "bg-[#F1F3F7] border-slate-300 text-slate-900"
                      }`}
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                      Campaign Purpose / Description:
                    </label>
                    <textarea
                      rows={3}
                      value={editingItem.description}
                      onChange={(e) =>
                        setEditingItem({
                          ...editingItem,
                          description: e.target.value,
                        })
                      }
                      className={`w-full px-3 py-2 rounded-xl border text-[11px] font-medium outline-none resize-none ${
                        isDark
                          ? "bg-[#202127] border-white/15 text-white"
                          : "bg-[#F1F3F7] border-slate-300 text-slate-900"
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-black/5 dark:border-white/5">
                  <button
                    type="button"
                    onClick={() => setEditingItem(null)}
                    className="px-3.5 py-1.5 rounded-xl border text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEdit}
                    className="px-4 py-1.5 rounded-xl bg-[#E60000] text-white text-xs font-voda font-bold uppercase tracking-wider hover:bg-[#cc0000] shadow-sm cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </motion.div>
            </Overlay>
          )}
        </AnimatePresence>

        {/* Toast Feedback Notification */}
        {toastMessage && (
          <Toast
            message={toastMessage}
            type={toastTone === "bad" ? "error" : "success"}
            duration={toastDuration}
            data-sender-toast={toastTone}
            onClose={() => setToastMessage("")}
          />
        )}
      </div>
    </>
  );
};

export default EmailIDsAndDomains;
