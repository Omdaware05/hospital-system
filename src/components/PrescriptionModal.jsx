import { useState } from "react";
import { db } from "../firebase";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";

const TIMING_OPTIONS = ["Morning", "Afternoon", "Night"];
const INTAKE_OPTIONS = [
  { value: "before_food", label: "Before Food" },
  { value: "after_food", label: "After Food" },
];

const G = "#2d7a5a";
const inputStyle = {
  background: "rgba(255,255,255,0.50)",
  border: "1px solid rgba(45,122,90,0.25)",
  borderRadius: "10px",
  padding: "10px 14px",
  fontSize: "13px",
  color: "#1a3d2b",
  outline: "none",
  backdropFilter: "blur(6px)",
  WebkitBackdropFilter: "blur(6px)",
  width: "100%",
};

function GlassInput({ ...props }) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      {...props}
      style={{
        ...inputStyle,
        boxShadow: focused ? `0 0 0 2px rgba(45,122,90,0.30)` : "none",
        transition: "box-shadow 0.2s",
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />
  );
}

function GlassTextarea({ ...props }) {
  const [focused, setFocused] = useState(false);
  return (
    <textarea
      {...props}
      style={{
        ...inputStyle,
        resize: "none",
        boxShadow: focused ? `0 0 0 2px rgba(45,122,90,0.30)` : "none",
        transition: "box-shadow 0.2s",
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />
  );
}

function GlassSelect({ ...props }) {
  const [focused, setFocused] = useState(false);
  return (
    <select
      {...props}
      style={{
        ...inputStyle,
        accentColor: G,
        boxShadow: focused ? `0 0 0 2px rgba(45,122,90,0.30)` : "none",
        transition: "box-shadow 0.2s",
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />
  );
}

function emptyMedicine() {
  return { name: "", dosage: "", timing: [], intake: "after_food" };
}

export default function PrescriptionModal({ patient, doctorId, doctorName, onClose, onSaved }) {
  const [diagnosis, setDiagnosis] = useState("");
  const [medicines, setMedicines] = useState([emptyMedicine()]);
  const [notes, setNotes] = useState("");
  const [followUpRequired, setFollowUpRequired] = useState(false);
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpSlot, setFollowUpSlot] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function updateMedicine(idx, field, value) {
    setMedicines((prev) =>
      prev.map((m, i) => (i === idx ? { ...m, [field]: value } : m))
    );
  }

  function toggleTiming(idx, t) {
    setMedicines((prev) =>
      prev.map((m, i) => {
        if (i !== idx) return m;
        const has = m.timing.includes(t);
        return { ...m, timing: has ? m.timing.filter((x) => x !== t) : [...m.timing, t] };
      })
    );
  }

  function addMedicine() {
    setMedicines((prev) => [...prev, emptyMedicine()]);
  }

  function removeMedicine(idx) {
    if (medicines.length === 1) return;
    setMedicines((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSave() {
    setError("");
    if (!diagnosis.trim()) { setError("Diagnosis is required."); return; }
    const validMeds = medicines.filter((m) => m.name.trim());
    setSaving(true);
    try {
        const rxData = {
          patientId: patient.patientId || null,
          appointmentId: patient.id,
          doctorId,
          doctorName,
          patientName: patient.patientName,
          patientAge: patient.age || null,
          patientGender: patient.gender || null,
          patientType: patient.type || "offline",
          diagnosis: diagnosis.trim(),
          medicines: validMeds.map((m) => ({
            name: m.name.trim(),
            dosage: m.dosage.trim(),
            timing: m.timing,
            intake: m.intake,
          })),
          notes: notes.trim(),
          followUp: followUpRequired,
          followUpDate: followUpRequired ? followUpDate : null,
          followUpSlot: followUpRequired ? followUpSlot : null,
          createdAt: serverTimestamp(),
        };
        const ref = await addDoc(collection(db, "prescriptions"), rxData);
        
        // Also save to patient_history for easy lookup
        await addDoc(collection(db, "patient_history"), {
          patientId: rxData.patientId,
          patientName: rxData.patientName,
          patientPhone: patient.phone || null,
          diagnosis: rxData.diagnosis,
          prescription: rxData.medicines,
          visitDate: serverTimestamp(),
          appointmentTime: patient.slotTime || "Walk-in",
          followUpDate: followUpRequired ? followUpDate : null,
          followUpSlot: followUpRequired ? followUpSlot : null,
          doctorName: rxData.doctorName,
          notes: rxData.notes,
        });

        onSaved(ref.id, { required: followUpRequired, date: followUpDate, slot: followUpSlot, patientType: patient.type }, rxData);
    } catch (e) {
      console.error(e);
      setError("Failed to save. Please try again.");
      setSaving(false);
    }
  }

  const slots = [];
  for (let h = 9; h <= 16; h++) {
    const suffix = h < 12 ? "AM" : "PM";
    const display = h <= 12 ? h : h - 12;
    slots.push(`${display}:00 ${suffix}`);
    if (h < 16) slots.push(`${display}:30 ${suffix}`);
  }

  return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{
        background: "rgba(20,40,28,0.45)",
        backdropFilter: "blur(4px)",
        WebkitBackdropFilter: "blur(4px)",
      }}>

      {/* Modal card */}
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col rounded-3xl overflow-hidden" style={{
        background: "rgba(245,252,247,0.72)",
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        border: "1px solid rgba(45,122,90,0.22)",
        boxShadow: "0 24px 64px rgba(30,60,40,0.30), 0 2px 0 rgba(255,255,255,0.60) inset",
      }}>

        {/* ── Header ── */}
        <div className="flex items-start justify-between px-7 py-5 flex-shrink-0" style={{
          borderBottom: "1px solid rgba(45,122,90,0.14)",
          background: "rgba(255,255,255,0.35)",
        }}>
          <div className="flex items-center gap-4">
            {/* Icon badge */}
            <div className="w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0" style={{
              background: "linear-gradient(135deg,rgba(45,122,90,0.20),rgba(58,154,110,0.28))",
              border: "1px solid rgba(45,122,90,0.25)",
              backdropFilter: "blur(8px)",
            }}>
              <svg className="w-5 h-5" style={{ color: G }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-bold" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>Write Prescription</h2>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <p className="text-sm font-medium" style={{ color: "#4b7a62" }}>
                  <strong style={{ color: "#1a3d2b" }}>{patient.patientName}</strong>
                  {patient.age && <span> · {patient.age} yrs</span>}
                  {patient.gender && <span> · {patient.gender}</span>}
                </p>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={
                  patient.type === "online"
                    ? { background: "rgba(59,130,246,0.12)", color: "#1d4ed8" }
                    : { background: "rgba(107,114,128,0.12)", color: "#4b5563" }
                }>
                  {patient.type === "online" ? "Online — auto-deliver" : "Offline — print/PDF"}
                </span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="mt-1 rounded-xl p-1.5 transition-all" style={{ color: "#5a8a70" }}
            onMouseEnter={e => { e.currentTarget.style.background = "rgba(45,122,90,0.12)"; }}
            onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}>
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* ── Scrollable body ── */}
        <div className="overflow-y-auto flex-1 px-7 py-5 space-y-5">

          {/* Diagnosis */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-widest mb-2" style={{ color: "#5a8a70" }}>
              Diagnosis <span style={{ color: "#e53e3e" }}>*</span>
            </label>
            <GlassInput
              type="text"
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
              placeholder="e.g. Acute Viral Fever"
            />
          </div>

          {/* Medicines */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="text-xs font-bold uppercase tracking-widest" style={{ color: "#5a8a70" }}>Medicines</label>
              <button onClick={addMedicine} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl transition-all"
                style={{ background: "rgba(45,122,90,0.12)", color: G, border: "1px solid rgba(45,122,90,0.22)" }}
                onMouseEnter={e => e.currentTarget.style.background = "rgba(45,122,90,0.22)"}
                onMouseLeave={e => e.currentTarget.style.background = "rgba(45,122,90,0.12)"}>
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                </svg>
                Add Medicine
              </button>
            </div>

            <div className="space-y-3">
              {medicines.map((med, idx) => (
                <div key={idx} className="relative rounded-2xl p-4" style={{
                  background: "rgba(255,255,255,0.45)",
                  border: "1px solid rgba(45,122,90,0.18)",
                  backdropFilter: "blur(10px)",
                  WebkitBackdropFilter: "blur(10px)",
                }}>
                  {medicines.length > 1 && (
                    <button onClick={() => removeMedicine(idx)} className="absolute top-3 right-3 rounded-lg p-1 transition-all"
                      style={{ color: "#9ca3af" }}
                      onMouseEnter={e => { e.currentTarget.style.color = "#ef4444"; e.currentTarget.style.background = "rgba(239,68,68,0.08)"; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "#9ca3af"; e.currentTarget.style.background = "transparent"; }}>
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                  <p className="text-[10px] font-bold uppercase tracking-widest mb-3" style={{ color: G }}>
                    Medicine {idx + 1}
                  </p>

                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest block mb-1.5" style={{ color: "#5a8a70" }}>Medicine Name</label>
                      <GlassInput
                        type="text"
                        value={med.name}
                        onChange={(e) => updateMedicine(idx, "name", e.target.value)}
                        placeholder="e.g. Paracetamol 500mg"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest block mb-1.5" style={{ color: "#5a8a70" }}>Dosage</label>
                      <GlassInput
                        type="text"
                        value={med.dosage}
                        onChange={(e) => updateMedicine(idx, "dosage", e.target.value)}
                        placeholder="e.g. 1 tablet"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-start gap-6">
                    {/* Timing */}
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "#5a8a70" }}>Timing</p>
                      <div className="flex gap-2">
                        {TIMING_OPTIONS.map((t) => (
                          <button key={t} type="button" onClick={() => toggleTiming(idx, t)}
                            className="text-xs px-3 py-1.5 rounded-xl font-semibold transition-all"
                            style={med.timing.includes(t)
                              ? { background: "linear-gradient(135deg,#2d7a5a,#3a9a6e)", color: "#fff", border: "1px solid rgba(45,122,90,0.40)", boxShadow: "0 2px 8px rgba(45,122,90,0.25)" }
                              : { background: "rgba(255,255,255,0.55)", color: "#4b7a62", border: "1px solid rgba(45,122,90,0.20)" }
                            }>
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Intake */}
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "#5a8a70" }}>Intake</p>
                      <div className="flex gap-2">
                        {INTAKE_OPTIONS.map((opt) => (
                          <button key={opt.value} type="button" onClick={() => updateMedicine(idx, "intake", opt.value)}
                            className="text-xs px-3 py-1.5 rounded-xl font-semibold transition-all"
                            style={med.intake === opt.value
                              ? { background: "linear-gradient(135deg,#2d7a5a,#3a9a6e)", color: "#fff", border: "1px solid rgba(45,122,90,0.40)", boxShadow: "0 2px 8px rgba(45,122,90,0.25)" }
                              : { background: "rgba(255,255,255,0.55)", color: "#4b7a62", border: "1px solid rgba(45,122,90,0.20)" }
                            }>
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-widest mb-2" style={{ color: "#5a8a70" }}>
              Notes / Instructions <span className="normal-case font-normal" style={{ color: "#9ca3af" }}>(optional)</span>
            </label>
            <GlassTextarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Take rest. Drink plenty of fluids."
            />
          </div>

          {/* Follow-up */}
          <div className="rounded-2xl p-4" style={{
            background: "rgba(254,243,199,0.55)",
            border: "1px solid rgba(245,158,11,0.25)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
          }}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4" style={{ color: "#d97706" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <p className="text-sm font-bold" style={{ color: "#92400e" }}>Follow-up Required?</p>
              </div>
              <div className="flex items-center gap-2">
                {[{ v: false, l: "No" }, { v: true, l: "Yes" }].map(({ v, l }) => (
                  <button key={l} type="button" onClick={() => setFollowUpRequired(v)}
                    className="text-xs px-4 py-1.5 rounded-xl font-bold transition-all"
                    style={followUpRequired === v
                      ? { background: "linear-gradient(135deg,#d97706,#f59e0b)", color: "#fff", border: "1px solid rgba(217,119,6,0.40)", boxShadow: "0 2px 8px rgba(217,119,6,0.25)" }
                      : { background: "rgba(255,255,255,0.60)", color: "#92400e", border: "1px solid rgba(245,158,11,0.25)" }
                    }>
                    {l}
                  </button>
                ))}
              </div>
            </div>

            {followUpRequired && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-widest block mb-1.5" style={{ color: "#92400e" }}>Next OPD Date</label>
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    min={new Date().toISOString().split("T")[0]}
                    style={{ ...inputStyle, border: "1px solid rgba(245,158,11,0.30)" }}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-widest block mb-1.5" style={{ color: "#92400e" }}>Suggested Slot</label>
                  <GlassSelect value={followUpSlot} onChange={(e) => setFollowUpSlot(e.target.value)}>
                    <option value="">Select slot</option>
                    {slots.map((s) => <option key={s} value={s}>{s}</option>)}
                  </GlassSelect>
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="text-sm font-semibold px-4 py-2 rounded-xl" style={{ background: "rgba(239,68,68,0.10)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.20)" }}>
              {error}
            </p>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="px-7 py-4 flex items-center justify-between flex-shrink-0" style={{
          borderTop: "1px solid rgba(45,122,90,0.14)",
          background: "rgba(255,255,255,0.30)",
        }}>
          <button onClick={onClose}
            className="text-sm font-semibold px-5 py-2.5 rounded-xl transition-all"
            style={{ background: "rgba(255,255,255,0.60)", color: "#4b7a62", border: "1px solid rgba(45,122,90,0.22)" }}
            onMouseEnter={e => e.currentTarget.style.background = "rgba(45,122,90,0.10)"}
            onMouseLeave={e => e.currentTarget.style.background = "rgba(255,255,255,0.60)"}>
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving || !diagnosis.trim()}
            className="flex items-center gap-2 text-sm font-bold px-6 py-2.5 rounded-xl text-white transition-all"
            style={{
              background: saving || !diagnosis.trim() ? "rgba(45,122,90,0.35)" : "linear-gradient(135deg,#2d7a5a,#3a9a6e)",
              border: "1px solid rgba(45,122,90,0.30)",
              boxShadow: saving || !diagnosis.trim() ? "none" : "0 4px 16px rgba(45,122,90,0.30)",
              cursor: saving || !diagnosis.trim() ? "not-allowed" : "pointer",
            }}>
            {saving ? (
              <>
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                Saving…
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                Save Prescription
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
}
