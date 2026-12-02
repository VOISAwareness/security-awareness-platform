import { useState, useMemo } from "react";
import { GlassmorphicBackdrop } from "../shared/GlassmorphicBackdrop";
import { ScaledCertificateFrame } from "../shared/ScaledCertificateFrame";
import {
  X,
  Award,
  Download,
} from "lucide-react";

import { useIsDarkMode } from "./helpers";
import { useUserType } from "@/UserTypeContext/UserTypeContext";
import {
  exportCertificateAsPdf,
  formatCertificateDate,
  resolveCertificateHtml,
  resolveCertificateUserName,
} from "../../../../services/certificateExport";

export const CertificateViewerModal = ({
  certificate,
  trainingPathName,
  onClose,
  isInline = false
}) => {
  const isDark = useIsDarkMode();
  const userContext = useUserType?.() || {};

  const loggedInName = useMemo(
    () => resolveCertificateUserName(userContext.user),
    [userContext.user],
  );

  const userName = loggedInName;

  const [completionDate] = useState(() => formatCertificateDate());

  // Replace placeholders inside certificate HTML
  const renderedHtml = useMemo(
    () =>
      resolveCertificateHtml(certificate, {
        userName,
        trainingPathName,
        completionDate,
      }),
    [certificate, userName, trainingPathName, completionDate],
  );

  const content = (
    <div className={`w-full overflow-hidden flex flex-col select-none font-sans text-left ${
      isInline
        ? `flex-1 h-full justify-between ${isDark ? "bg-[#0F1015] text-white" : "bg-white text-slate-800"}`
        : `${isDark ? "bg-[#181A20] border-white/10 text-white" : "bg-white border-slate-200 text-slate-800"} border rounded-2xl shadow-2xl max-w-4xl h-[90vh]`
    }`}>
      {/* ── DOCKED TOP HEADER BAR ── */}
      <div className={`w-full h-12 flex items-stretch justify-between flex-shrink-0 select-none border-b ${
        isDark ? "border-white/10 bg-[#12141A]" : "border-slate-200/90 bg-white"
      }`}>
        <div className="px-6 h-full flex items-center gap-2 flex-shrink-0 min-w-0">
          <Award className="w-4 h-4 text-[#16A34A] flex-shrink-0" />
          <span className={`font-voda font-bold text-xs uppercase tracking-wider truncate ${
            isDark ? "text-white" : "text-slate-900"
          }`}>
            {certificate.TrainingCertificateName}
          </span>
        </div>
        <div className="flex items-center h-full flex-shrink-0">
          <div className="px-3 flex items-center">
            <button
              type="button"
              onClick={() =>
                exportCertificateAsPdf(certificate, {
                  userName,
                  trainingPathName,
                  completionDate,
                })
              }
              className="h-7 px-3.5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-[9px] font-bold font-voda uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
              title="Download Certificate as PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download as PDF</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`px-4 h-full flex items-center justify-center border-l hover:bg-red-500/10 hover:text-red-500 transition-colors cursor-pointer ${
              isDark ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"
            }`}
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ── RESPONSIVE NON-SCROLLING PREVIEW CANVAS ── */}
      <ScaledCertificateFrame
        html={renderedHtml}
        title="Certificate Frame"
        maxScale={1.05}
        className={isDark ? "bg-slate-950" : "bg-slate-100"}
      />

      {/* ── DOCKED FOOTER BAR ── */}
      <div className={`w-full px-6 py-3 border-t flex items-center justify-end gap-2.5 flex-shrink-0 select-none ${
        isDark ? "border-white/10 bg-[#12141A]" : "border-slate-200 bg-white"
      }`}>
        <button
          type="button"
          onClick={onClose}
          className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center"
        >
          CLOSE
        </button>
      </div>
    </div>
  );

  if (isInline) {
    return content;
  }

  return (
    <GlassmorphicBackdrop isDark={isDark} onClose={onClose}>
      {content}
    </GlassmorphicBackdrop>
  );
};

export default CertificateViewerModal;
