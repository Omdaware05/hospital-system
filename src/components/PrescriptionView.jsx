import { useRef } from "react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

const TIMING_LABEL = { Morning: "🌅 Morning", Afternoon: "🌞 Afternoon", Night: "🌙 Night" };
const INTAKE_LABEL = { before_food: "Before Food", after_food: "After Food" };

export default function PrescriptionView({ prescription, onClose }) {
  const printRef = useRef();

  const date =
    prescription.createdAt?.toDate?.()?.toLocaleDateString("en-PK", {
      day: "2-digit", month: "long", year: "numeric",
    }) || "N/A";

  const isOffline = prescription.patientType === "offline" || !prescription.patientId;

  async function downloadPDF() {
    const el = printRef.current;
    const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF("p", "mm", "a4");
    const pageW = pdf.internal.pageSize.getWidth();
    const imgW = pageW - 20;
    const imgH = (canvas.height * imgW) / canvas.width;
    pdf.addImage(imgData, "PNG", 10, 10, imgW, imgH);
    pdf.save(`prescription-${prescription.patientName?.replace(/\s+/g, "_") || "rx"}.pdf`);
  }

  function handlePrint() {
    const content = printRef.current.innerHTML;
    const win = window.open("", "_blank", "width=700,height=800");
    win.document.write(`
      <html><head>
        <title>Prescription – ${prescription.patientName || ""}</title>
        <style>
          body { font-family: sans-serif; padding: 24px; color: #111; }
          h1   { font-size: 20px; font-weight: 800; color: #1d4ed8; margin: 0; }
          .sub { font-size: 12px; color: #6b7280; }
          .section-label { font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: #9ca3af; font-weight: 700; margin-bottom: 4px; }
          .med-row { border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 12px; margin-bottom: 6px; display: flex; gap: 12px; align-items: flex-start; }
          .med-num { background: #dbeafe; color: #1d4ed8; border-radius: 50%; width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; flex-shrink: 0; }
          .med-name { font-weight: 700; font-size: 13px; }
          .med-dosage { font-size: 11px; color: #6b7280; }
          .timing-tag { display: inline-block; background: #eff6ff; color: #2563eb; border-radius: 4px; padding: 1px 6px; font-size: 10px; font-weight: 600; margin-right: 3px; }
          .intake-tag { display: inline-block; background: #f0fdf4; color: #16a34a; border-radius: 4px; padding: 1px 6px; font-size: 10px; font-weight: 600; }
          .diag-box { background: #fefce8; border: 1px solid #fde68a; border-radius: 6px; padding: 8px 12px; font-size: 14px; font-weight: 700; }
          .notes-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 12px; font-size: 12px; }
          hr.divider { border: none; border-top: 2px solid #2563eb; margin: 12px 0; }
        </style>
      </head><body>${content}</body></html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 400);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", backgroundColor: "rgba(0,0,0,0.45)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-md rounded-2xl overflow-hidden shadow-2xl flex flex-col print:hidden"
        style={{
          background: "rgba(255,255,255,0.15)",
          border: "1px solid rgba(255,255,255,0.3)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          maxHeight: "90vh",
        }}
      >
        {/* ── Header bar ─────────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.2)" }}>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="flex items-center gap-1 text-white/90 hover:text-white hover:bg-white/20 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
              </svg>
              Back
            </button>
            <div className="w-px h-4" style={{ background: "rgba(255,255,255,0.3)" }} />
            <span className="text-white font-bold text-sm">Prescription</span>
            {isOffline && (
              <span className="text-[10px] bg-amber-400/30 text-amber-200 font-semibold px-2 py-0.5 rounded-full border border-amber-300/30">
                Offline
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={downloadPDF}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-all text-white/90 hover:text-white hover:bg-white/20"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              PDF
            </button>
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-all text-white/90 hover:text-white hover:bg-white/20"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              Print
            </button>
          </div>
        </div>

        {/* ── Scrollable prescription body ───────────────────────────── */}
        <div className="overflow-y-auto" style={{ maxHeight: "calc(90vh - 56px)" }}>
          <div ref={printRef} className="p-5 font-sans bg-white">

            {/* Hospital header */}
            <div className="flex items-start justify-between pb-3 mb-4" style={{ borderBottom: "2px solid #2563eb" }}>
              <div>
                <h1 className="text-lg font-extrabold text-blue-700">City Hospital</h1>
                <p className="text-xs text-gray-400">OPD Prescription</p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-gray-600">{date}</p>
                <p className="text-[10px] text-gray-400">Ref: {prescription.appointmentId?.slice(0, 8) || "N/A"}</p>
              </div>
            </div>

            {/* Patient + Doctor */}
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="bg-slate-50 rounded-xl p-3">
                <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold mb-1">Patient</p>
                <p className="font-bold text-gray-800 text-sm">{prescription.patientName || "—"}</p>
                <p className="text-xs text-gray-500">
                  {[prescription.patientAge && `${prescription.patientAge} yrs`, prescription.patientGender]
                    .filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="bg-blue-50 rounded-xl p-3">
                <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold mb-1">Prescribed by</p>
                <p className="font-bold text-gray-800 text-sm">Dr. {prescription.doctorName || "Physician"}</p>
                <p className="text-xs text-gray-500">City Hospital · OPD</p>
              </div>
            </div>

            {/* Diagnosis */}
            <div className="mb-4">
              <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold mb-1">Diagnosis</p>
              <div className="bg-yellow-50 border border-yellow-200 rounded-lg px-3 py-2">
                <p className="text-sm font-bold text-gray-800">{prescription.diagnosis}</p>
              </div>
            </div>

            {/* Medicines */}
            <div className="mb-4">
              <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold mb-2">
                Medicines ({prescription.medicines?.length || 0})
              </p>
              {prescription.medicines?.length > 0 ? (
                <div className="space-y-2">
                  {prescription.medicines.map((med, i) => (
                    <div key={i} className="flex items-start gap-3 border border-gray-200 rounded-xl px-3 py-2.5 bg-white">
                      <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                        <span className="text-blue-600 text-[10px] font-bold">{i + 1}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-gray-800 text-sm">{med.name}</p>
                        {med.dosage && <p className="text-xs text-gray-400 mt-0.5">{med.dosage}</p>}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {(med.timing || []).map((t) => (
                            <span key={t} className="text-[10px] bg-blue-50 text-blue-700 font-semibold px-1.5 py-0.5 rounded">
                              {TIMING_LABEL[t] || t}
                            </span>
                          ))}
                          {med.intake && (
                            <span className="text-[10px] bg-green-50 text-green-700 font-semibold px-1.5 py-0.5 rounded border border-green-200">
                              {INTAKE_LABEL[med.intake] || med.intake}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-gray-400 text-xs">No medicines prescribed.</p>
              )}
            </div>

            {/* Notes */}
            {prescription.notes && (
              <div className="mb-4">
                <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold mb-1">Doctor's Notes</p>
                <div className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-xs text-gray-700">
                  {prescription.notes}
                </div>
              </div>
            )}

            {/* Follow-up */}
            {prescription.followUp && prescription.followUpDate && (
              <div className="mb-4 bg-orange-50 border border-orange-200 rounded-xl px-3 py-2.5">
                <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold mb-1">Follow-up</p>
                <p className="font-bold text-gray-800 text-sm">
                  {prescription.followUpDate}
                  {prescription.followUpSlot && ` · ${prescription.followUpSlot}`}
                </p>
              </div>
            )}

            {/* Footer */}
            <div className="border-t pt-3 mt-1 flex justify-between items-center">
              <p className="text-[10px] text-gray-400">City Hospital · OPD</p>
              <p className="text-[10px] text-gray-400">{new Date().toLocaleDateString("en-PK")}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
