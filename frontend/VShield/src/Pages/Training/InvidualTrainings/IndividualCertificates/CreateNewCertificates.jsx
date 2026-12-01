import { useRef, useState } from "react";
import { Trash2, X } from "lucide-react";

import { useIsDarkMode } from "../../components/modals/helpers";
import { nowInAppZone } from "../../../../shared/dateTime";
import CertificateCanvasEditor from "./CertificateCanvasEditor";

export const CreateNewCertificates = ({
  onSave,
  onClose,
  editingCert,
  onDelete,
  isInline = false,
}) => {
  const isDark = useIsDarkMode();
  const [name, setName] = useState(editingCert ? editingCert.TrainingCertificateName : "");
  const [description, setDescription] = useState(editingCert ? editingCert.Description : "");
  const certificateHtmlRef = useRef(editingCert ? editingCert["Certificate(html)"] || "" : "");

  const handleSave = () => {
    if (!name.trim()) return;

    const certId = editingCert
      ? editingCert.TrainingCertificateID
      : `TC-${Math.floor(10000 + Math.random() * 90000)}`;

    onSave(
      {
        TrainingCertificateID: certId,
        TrainingCertificateName: name,
        "Thumbnail(CoverImage)": "",
        CreatedOn: editingCert
          ? editingCert.CreatedOn
          : nowInAppZone()
              .toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })
              .replace(/ /g, "-"),
        Description: description || "Accredited cyber compliance certificate.",
        "Certificate(html)": certificateHtmlRef.current,
      },
      null,
    );

    onClose();
  };

  return (
    <div
      className={`w-full flex flex-col text-left ${
        isInline
          ? "h-full min-h-0 border-none bg-transparent shadow-none"
          : `max-w-5xl border rounded-2xl overflow-hidden shadow-2xl h-[90vh] ${
              isDark
                ? "bg-[#12141A] border-white/10 text-white shadow-[0_20px_50px_rgba(0,0,0,0.6)]"
                : "bg-white border-slate-200 text-slate-800"
            }`
      }`}
    >
      {/* ── DOCKED TOP HEADER BAR ── */}
      <div
        className={`w-full h-12 flex items-stretch justify-between flex-shrink-0 select-none border-b ${
          isDark ? "border-white/10 bg-[#12141A]" : "border-slate-200/90 bg-white"
        }`}
      >
        <div className="px-6 h-full flex items-center gap-2.5 flex-shrink-0">
          <span className="font-voda font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider">
            {editingCert ? "Edit Compliance Certificate" : "Add New Certificate"}
          </span>
        </div>

        <div className="flex items-center h-full">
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

      {/* ── EDITOR BODY ── */}
      <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 flex flex-col gap-5 custom-light-scrollbar">
        <div
          className={`p-5 rounded-2xl border flex flex-col gap-4 ${
            isDark ? "bg-[#15161A] border-white/10" : "bg-[#F8FAFC] border-slate-200"
          }`}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col">
              <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none block">
                Certificate Name <span className="text-[#FF6B6B] dark:text-[#FFA8A8] font-bold">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`w-full h-7 px-2.5 rounded-xl border text-xs font-medium focus:outline-none focus:border-[#16A34A] focus:ring-1 focus:ring-[#16A34A] transition-all shadow-2xs ${
                  isDark
                    ? "border-white/10 bg-[#15161A] text-white placeholder-slate-500"
                    : "border-slate-200 bg-white text-slate-900 placeholder-slate-400"
                }`}
                placeholder="e.g., Cyber Security Honors"
              />
            </div>

            <div className="flex flex-col">
              <label className="text-[12.5px] mb-2 font-bold text-slate-900 dark:text-white leading-none block">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={`w-full h-7 px-2.5 rounded-xl border text-xs font-medium focus:outline-none focus:border-[#16A34A] focus:ring-1 focus:ring-[#16A34A] transition-all shadow-2xs ${
                  isDark
                    ? "border-white/10 bg-[#15161A] text-white placeholder-slate-500"
                    : "border-slate-200 bg-white text-slate-900 placeholder-slate-400"
                }`}
                placeholder="Certificate awarded for..."
              />
            </div>
          </div>
        </div>

        {/* Certificate Canvas Preview & Editor */}
        <div className="flex flex-col gap-2 relative flex-shrink-0">
          <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest block font-voda">
            CERTIFICATE CANVAS
          </span>

          <CertificateCanvasEditor
            key={editingCert?.TrainingCertificateID || "new"}
            initialHtml={editingCert ? editingCert["Certificate(html)"] || "" : ""}
            onChange={(html) => {
              certificateHtmlRef.current = html;
            }}
            onSave={handleSave}
            saveDisabled={!name.trim()}
            saveLabel={editingCert ? "SAVE CHANGES" : "SAVE TEMPLATE"}
            onCloseRequest={onClose}
          />
        </div>
      </div>

      {/* ── DOCKED FOOTER BAR ── */}
      <div
        className={`px-6 py-3 border-t flex items-center justify-between gap-3 flex-shrink-0 ${
          isDark ? "bg-[#12141A] border-white/10" : "bg-slate-50 border-slate-200"
        }`}
      >
        {editingCert && onDelete ? (
          <button
            type="button"
            onClick={() => {
              if (confirm("Are you sure you want to delete this certificate template?")) {
                onDelete(editingCert.TrainingCertificateID);
                onClose();
              }
            }}
            className="h-[24px] px-4 rounded-3xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer shadow-xs transition-all font-voda uppercase text-[10px] tracking-wider"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete Template
          </button>
        ) : (
          <div />
        )}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="w-[90px] h-[24px] rounded-3xl bg-[#000000] dark:bg-[#ffffff] hover:bg-black/80 dark:hover:bg-white/80 text-white dark:text-black font-voda font-bold text-[10px] uppercase transition-all cursor-pointer shadow-xs flex items-center justify-center"
          >
            CLOSE
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!name.trim()}
            className="min-w-[90px] px-5 h-[24px] rounded-3xl bg-[#8ED973] hover:bg-[#7ec963] text-white font-voda font-bold text-[10px] uppercase tracking-wider shadow-sm transition-all cursor-pointer hover:scale-[1.02] active:scale-95 flex items-center justify-center disabled:opacity-40 disabled:hover:scale-100 disabled:cursor-not-allowed"
          >
            {editingCert ? "SAVE CHANGES" : "SAVE TEMPLATE"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CreateNewCertificates;
