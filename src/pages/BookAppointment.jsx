import { useState, useEffect } from "react";
import { db } from "../firebase";
import {
  collection, addDoc, serverTimestamp,
  query, where, getDocs, doc, getDoc, setDoc,
} from "firebase/firestore";
import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";

const SYMPTOMS = [
  "Fever", "Cough", "Cold", "Headache", "Stomach Pain", "BP / Sugar", "Child cases",
  "Accident", "Bone Fracture", "Injury", "Sprain", "Trauma", "Other"
];
const EMERGENCY_TRIGGERS = ["Accident", "Bleeding", "Trauma", "Bone Fracture"];
const ORTHO_SYMPTOMS = ["Accident", "Bone Fracture", "Injury", "Sprain", "Trauma"];

function getSpecialty(symptoms) {
  const isOrtho = symptoms.some(s => ORTHO_SYMPTOMS.includes(s));
  return {
    category: isOrtho ? "orthopedic" : "medical",
    doctorType: isOrtho ? "orthopedic" : "general"
  };
}

function generateSlots() {
  const slots = [];
  let h = 10, m = 0;
  while (h < 15 || (h === 15 && m <= 0)) {
    slots.push(formatTime(h, m));
    m += 30;
    if (m >= 60) { h++; m = 0; }
  }
  return slots;
}
function formatTime(h, m) {
  const period = h >= 12 ? "PM" : "AM";
  const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h;
  return `${displayH}:${m === 0 ? "00" : m} ${period}`;
}
const ALL_SLOTS = generateSlots();

const EMPTY_DETAILS = { name: "", age: "", gender: "", phone: "", address: "" };

const glassCard = {
  background: "rgba(255,255,255,0.52)",
  backdropFilter: "blur(18px)",
  WebkitBackdropFilter: "blur(18px)",
  border: "1px solid rgba(45,122,90,0.18)",
  boxShadow: "0 8px 32px rgba(45,122,90,0.10)",
};

const glassInput = {
  background: "rgba(255,255,255,0.45)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  border: "1px solid rgba(45,122,90,0.30)",
};

const greenBtn = {
  background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)",
  color: "#fff",
  boxShadow: "0 4px 14px rgba(45,122,90,0.30)",
};

export default function BookAppointment() {
  const { user, profile: authProfile, setProfile: setAuthProfile } = useAuth();
  const navigate = useNavigate();

  const [savedDetails, setSavedDetails]     = useState(null);
  const [isReturning, setIsReturning]       = useState(false);
  const [loadingInit, setLoadingInit]       = useState(true);
  const [step, setStep]                     = useState(1);
  const [details, setDetails]               = useState(EMPTY_DETAILS);
  const [symptoms, setSymptoms]             = useState([]);
  const [selectedSlot, setSelectedSlot]     = useState("");
  const [bookedSlots, setBookedSlots]       = useState([]);
  const [slotsLoaded, setSlotsLoaded]       = useState(false);
  const today = new Date().toISOString().split("T")[0];
  const [opdDate, setOpdDate]               = useState(today);
  const [loading, setLoading]               = useState(false);
  const [error, setError]                   = useState("");
  const [booked, setBooked]                 = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const userSnap = await getDoc(doc(db, "users", user.uid));
      let saved = EMPTY_DETAILS;
      if (userSnap.exists()) {
        const d = userSnap.data();
        saved = {
          name:    d.name    || authProfile?.name || "",
          age:     d.age     || "",
          gender:  d.gender  || "",
          phone:   d.phone   || user.phoneNumber || "",
          address: d.address || "",
        };
      }
      setSavedDetails(saved);
      setDetails(saved);
      const apptSnap = await getDocs(
        query(collection(db, "appointments"), where("patientId", "==", user.uid))
      );
      const hasProfile = saved.name && saved.age && saved.gender;
      if (!apptSnap.empty && hasProfile) setIsReturning(true);
      setLoadingInit(false);
    })();
  }, [user, authProfile]);

  const isEmergency = symptoms.some((s) => EMERGENCY_TRIGGERS.includes(s));
  const priority    = isEmergency ? "emergency" : "normal";

  const STEPS = isReturning
    ? ["Symptoms", "Select Slot", "Confirm"]
    : ["Patient Details", "Symptoms", "Select Slot", "Confirm"];

  async function loadSlots(date) {
    const q = query(
      collection(db, "appointments"),
      where("opdDate", "==", date),
      where("type", "==", "online")
    );
    const snap = await getDocs(q);
    setBookedSlots(snap.docs.map((d) => d.data().slotTime));
    setSlotsLoaded(true);
  }

  function toggleSymptom(s) {
    setSymptoms((prev) => prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]);
  }

  async function handleDateChange(date) {
    setOpdDate(date);
    setSelectedSlot("");
    setSlotsLoaded(false);
    await loadSlots(date);
  }

  function validateDetails() {
    if (!details.name.trim())   { setError("Full name is required."); return false; }
    if (!details.age)           { setError("Age is required."); return false; }
    if (!details.gender)        { setError("Gender is required."); return false; }
    if (!details.phone.trim())  { setError("Phone number is required."); return false; }
    return true;
  }

  async function saveDetailsToFirestore(d) {
    await setDoc(doc(db, "users", user.uid), {
      name:      d.name,
      age:       d.age,
      gender:    d.gender,
      phone:     d.phone,
      address:   d.address,
      role:      "patient",
      email:     user.email || "",
      updatedAt: serverTimestamp(),
    }, { merge: true });
    setAuthProfile((prev) => ({ ...prev, ...d }));
  }

  async function confirmAppointment() {
    setError("");
    setLoading(true);
    try {
      if (!isReturning) await saveDetailsToFirestore(details);
      const { category, doctorType } = getSpecialty(symptoms);
      await addDoc(collection(db, "appointments"), {
        patientId:   user.uid,
        patientName: details.name || savedDetails?.name || "",
        age:         Number(details.age || savedDetails?.age) || 0,
        gender:      details.gender || savedDetails?.gender || "",
        address:     details.address || savedDetails?.address || "",
        phone:       details.phone || savedDetails?.phone || "",
        symptoms,
        specialtyCategory: category,
        assignedDoctorType: doctorType,
        type:        "online",
        priority,
        status:      "waiting",
        slotTime:    selectedSlot,
        opdDate,
        createdAt:   serverTimestamp(),
      });
      setBooked(true);
    } catch {
      setError("Failed to book appointment. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const effectiveDetails = isReturning ? savedDetails : details;

  const bgStyle = {
    minHeight: "100vh",
    backgroundImage: `url('https://slelguoygbfzlpylpxfs.supabase.co/storage/v1/render/image/public/project-uploads/e2fe8ab1-a0f8-4a72-a3fe-314d93a446a5/image-1772038665067.png?width=8000&height=8000&resize=contain')`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundAttachment: "fixed",
  };

  if (loadingInit) {
    return (
      <div style={bgStyle} className="flex items-center justify-center">
        <div style={glassCard} className="rounded-2xl px-10 py-8 text-center">
          <div className="w-8 h-8 border-3 border-t-transparent rounded-full animate-spin mx-auto mb-3"
            style={{ borderColor: "#2d7a5a", borderTopColor: "transparent", borderWidth: 3 }} />
          <p style={{ color: "#2d7a5a" }} className="font-semibold">Loading…</p>
        </div>
      </div>
    );
  }

  if (booked) {
    return (
      <div style={bgStyle} className="flex items-center justify-center p-6">
        <div style={glassCard} className="rounded-3xl p-10 text-center max-w-md w-full">
          <div className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5"
            style={{ background: "rgba(45,122,90,0.15)", border: "2px solid rgba(45,122,90,0.35)" }}>
            <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: "#2d7a5a" }}>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-2xl font-bold mb-2" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>
            Appointment Booked!
          </h2>
          <p className="text-sm mb-1" style={{ color: "#4a7a5a" }}>
            {effectiveDetails?.name} &bull; {selectedSlot} &bull; {opdDate}
          </p>
          {isEmergency && (
            <span className="inline-block px-3 py-1 rounded-full text-sm font-bold mt-2"
              style={{ background: "rgba(254,226,226,0.70)", color: "#b91c1c" }}>
              Emergency Priority
            </span>
          )}
          <button
            onClick={() => navigate("/dashboard")}
            className="mt-6 w-full py-3 rounded-xl font-semibold transition-all hover:opacity-90"
            style={greenBtn}
          >
            Go to My Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={bgStyle} className="pb-16">
      {/* Header */}
      <div style={{
        background: "rgba(255,255,255,0.60)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        borderBottom: "1px solid rgba(45,122,90,0.18)",
      }} className="px-8 py-4 flex items-center gap-4">
        <button
          onClick={() => navigate("/dashboard")}
          className="flex items-center gap-1 text-sm font-semibold transition-colors hover:opacity-80"
          style={{ color: "#2d7a5a" }}
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Back
        </button>
        <h1 className="text-xl font-bold" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>
          Book OPD Appointment
        </h1>
      </div>

      <div className="max-w-2xl mx-auto mt-8 px-4">

        {/* Returning patient banner */}
        {isReturning && savedDetails?.name && (
          <div style={glassCard} className="rounded-2xl px-5 py-3 mb-6 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold flex-shrink-0"
              style={{ background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)" }}>
              {savedDetails.name[0].toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm truncate" style={{ color: "#1a3d2b" }}>{savedDetails.name}</p>
              <p className="text-xs" style={{ color: "#6a9a7a" }}>
                {[savedDetails.age && `${savedDetails.age} yrs`, savedDetails.gender, savedDetails.phone]
                  .filter(Boolean).join(" · ")}
              </p>
            </div>
            <button
              onClick={() => navigate("/dashboard")}
              className="text-xs font-semibold shrink-0 hover:opacity-80"
              style={{ color: "#2d7a5a" }}
            >
              Edit Profile
            </button>
          </div>
        )}

        {/* Progress Steps */}
        <div className="flex items-center justify-between mb-8">
          {STEPS.map((label, i) => {
            const n = i + 1;
            const isActive = step === n;
            const isDone   = step > n;
            return (
              <div key={n} className="flex items-center flex-1">
                <div className="flex flex-col items-center">
                  <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold border-2 transition-all"
                    style={
                      isDone
                        ? { background: "#2d7a5a", borderColor: "#2d7a5a", color: "#fff" }
                        : isActive
                        ? { background: "rgba(45,122,90,0.18)", borderColor: "#2d7a5a", color: "#2d7a5a" }
                        : { background: "rgba(255,255,255,0.40)", borderColor: "rgba(45,122,90,0.20)", color: "#9ab0a0" }
                    }
                  >
                    {isDone ? (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : n}
                  </div>
                  <span className="text-xs mt-1 font-medium text-center"
                    style={{ color: isActive ? "#2d7a5a" : isDone ? "#3a9a6e" : "#9ab0a0" }}>
                    {label}
                  </span>
                </div>
                {i < STEPS.length - 1 && (
                  <div className="h-0.5 flex-1 mx-2 mb-5 rounded-full"
                    style={{ background: isDone ? "rgba(45,122,90,0.45)" : "rgba(45,122,90,0.12)" }} />
                )}
              </div>
            );
          })}
        </div>

        {/* ── STEP: Patient Details ── */}
        {!isReturning && step === 1 && (
          <div style={glassCard} className="rounded-3xl p-8">
            <h2 className="text-xl font-bold mb-1" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>
              Patient Details
            </h2>
            <p className="text-sm mb-6" style={{ color: "#6a9a7a" }}>Tell us about yourself — saved for future appointments</p>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "#4a7a5a" }}>Full Name *</label>
                <input
                  type="text"
                  value={details.name}
                  onChange={(e) => setDetails((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Ali Khan"
                  style={glassInput}
                  className="w-full rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2"
                  onFocus={e => e.target.style.borderColor = "#2d7a5a"}
                  onBlur={e => e.target.style.borderColor = "rgba(45,122,90,0.30)"}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "#4a7a5a" }}>Age *</label>
                  <input
                    type="number" min="1" max="120"
                    value={details.age}
                    onChange={(e) => setDetails((p) => ({ ...p, age: e.target.value }))}
                    placeholder="e.g. 30"
                    style={glassInput}
                    className="w-full rounded-xl px-4 py-2.5 text-sm outline-none"
                    onFocus={e => e.target.style.borderColor = "#2d7a5a"}
                    onBlur={e => e.target.style.borderColor = "rgba(45,122,90,0.30)"}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "#4a7a5a" }}>Gender *</label>
                  <select
                    value={details.gender}
                    onChange={(e) => setDetails((p) => ({ ...p, gender: e.target.value }))}
                    style={{ ...glassInput, accentColor: "#2d7a5a" }}
                    className="w-full rounded-xl px-4 py-2.5 text-sm outline-none"
                    onFocus={e => e.target.style.borderColor = "#2d7a5a"}
                    onBlur={e => e.target.style.borderColor = "rgba(45,122,90,0.30)"}
                  >
                    <option value="" style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Select</option>
                    <option style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Male</option>
                    <option style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Female</option>
                    <option style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Other</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "#4a7a5a" }}>Phone *</label>
                <input
                  type="tel"
                  value={details.phone}
                  onChange={(e) => setDetails((p) => ({ ...p, phone: e.target.value }))}
                  placeholder="e.g. 0300-1234567"
                  style={glassInput}
                  className="w-full rounded-xl px-4 py-2.5 text-sm outline-none"
                  onFocus={e => e.target.style.borderColor = "#2d7a5a"}
                  onBlur={e => e.target.style.borderColor = "rgba(45,122,90,0.30)"}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "#4a7a5a" }}>Address</label>
                <textarea
                  value={details.address}
                  onChange={(e) => setDetails((p) => ({ ...p, address: e.target.value }))}
                  rows={2}
                  placeholder="Home address (optional)"
                  style={glassInput}
                  className="w-full rounded-xl px-4 py-2.5 text-sm outline-none resize-none"
                  onFocus={e => e.target.style.borderColor = "#2d7a5a"}
                  onBlur={e => e.target.style.borderColor = "rgba(45,122,90,0.30)"}
                />
              </div>
            </div>

            {error && <p className="text-red-500 text-sm mt-3">{error}</p>}

            <button
              onClick={() => { if (!validateDetails()) return; setError(""); setStep(2); }}
              className="mt-6 w-full py-3 rounded-xl font-semibold transition-all hover:opacity-90"
              style={greenBtn}
            >
              Next: Symptoms
            </button>
          </div>
        )}

        {/* ── STEP: Symptoms ── */}
        {((isReturning && step === 1) || (!isReturning && step === 2)) && (
          <div style={glassCard} className="rounded-3xl p-8">
            <h2 className="text-xl font-bold mb-1" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>Symptoms</h2>
            <p className="text-sm mb-6" style={{ color: "#6a9a7a" }}>Select all that apply</p>

            <div className="grid grid-cols-2 gap-3">
              {SYMPTOMS.map((symptom) => {
                const selected = symptoms.includes(symptom);
                const isEmrg   = EMERGENCY_TRIGGERS.includes(symptom);
                return (
                  <button
                    key={symptom}
                    type="button"
                    onClick={() => toggleSymptom(symptom)}
                    className="flex items-center gap-3 p-4 rounded-xl text-left transition-all"
                    style={
                      selected
                        ? isEmrg
                          ? { background: "rgba(254,226,226,0.55)", border: "2px solid rgba(185,28,28,0.45)", backdropFilter: "blur(8px)" }
                          : { background: "rgba(45,122,90,0.14)", border: "2px solid rgba(45,122,90,0.55)", backdropFilter: "blur(8px)" }
                        : { background: "rgba(255,255,255,0.35)", border: "2px solid rgba(45,122,90,0.15)", backdropFilter: "blur(6px)" }
                    }
                  >
                    <div className="w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all"
                      style={
                        selected
                          ? isEmrg
                            ? { background: "#b91c1c", borderColor: "#b91c1c" }
                            : { background: "#2d7a5a", borderColor: "#2d7a5a" }
                          : { borderColor: "rgba(45,122,90,0.35)" }
                      }
                    >
                      {selected && (
                        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                    <span className="font-medium text-sm" style={{ color: selected ? (isEmrg ? "#b91c1c" : "#1a3d2b") : "#3a5a4a" }}>
                      {symptom}
                    </span>
                    {isEmrg && (
                      <span className="ml-auto text-xs px-1.5 py-0.5 rounded font-bold"
                        style={{ background: "rgba(254,226,226,0.70)", color: "#b91c1c" }}>
                        EMRG
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {isEmergency && (
              <div className="mt-4 rounded-xl p-4 flex items-start gap-3"
                style={{ background: "rgba(254,226,226,0.55)", border: "1px solid rgba(185,28,28,0.30)", backdropFilter: "blur(8px)" }}>
                <svg className="w-5 h-5 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: "#b91c1c" }}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <div>
                  <p className="font-semibold text-sm" style={{ color: "#b91c1c" }}>Emergency Detected</p>
                  <p className="text-xs mt-0.5" style={{ color: "#c53030" }}>Your appointment will be marked Emergency Priority.</p>
                </div>
              </div>
            )}

            {error && <p className="text-red-500 text-sm mt-3">{error}</p>}

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setError(""); if (isReturning) navigate("/dashboard"); else setStep(1); }}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-80"
                style={{ background: "rgba(255,255,255,0.45)", border: "1px solid rgba(45,122,90,0.25)", color: "#2d7a5a", backdropFilter: "blur(8px)" }}
              >
                {isReturning ? "Cancel" : "Back"}
              </button>
              <button
                onClick={() => {
                  if (symptoms.length === 0) { setError("Please select at least one symptom."); return; }
                  setError("");
                  setStep(isReturning ? 2 : 3);
                  loadSlots(opdDate);
                }}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-90"
                style={greenBtn}
              >
                Next: Select Slot
              </button>
            </div>
          </div>
        )}

        {/* ── STEP: Slot ── */}
        {((isReturning && step === 2) || (!isReturning && step === 3)) && (
          <div style={glassCard} className="rounded-3xl p-8">
            <h2 className="text-xl font-bold mb-1" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>
              Select Appointment Slot
            </h2>
            <p className="text-sm mb-4" style={{ color: "#6a9a7a" }}>OPD Timing: 10:00 AM – 3:30 PM</p>

            <div className="mb-6">
              <label className="block text-sm font-medium mb-1" style={{ color: "#4a7a5a" }}>Appointment Date</label>
              <input
                type="date"
                value={opdDate}
                min={today}
                onChange={(e) => handleDateChange(e.target.value)}
                style={glassInput}
                className="rounded-xl px-4 py-2.5 text-sm outline-none"
                onFocus={e => e.target.style.borderColor = "#2d7a5a"}
                onBlur={e => e.target.style.borderColor = "rgba(45,122,90,0.30)"}
              />
            </div>

            {!slotsLoaded ? (
              <p className="text-sm" style={{ color: "#6a9a7a" }}>Loading slots…</p>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                {ALL_SLOTS.map((slot) => {
                  const taken    = bookedSlots.includes(slot);
                  const selected = selectedSlot === slot;
                  return (
                    <button
                      key={slot}
                      disabled={taken}
                      onClick={() => setSelectedSlot(slot)}
                      className="py-3 rounded-xl text-sm font-semibold transition-all"
                      style={
                        taken
                          ? { background: "rgba(200,200,200,0.25)", border: "2px solid rgba(150,150,150,0.20)", color: "#aaa", cursor: "not-allowed" }
                          : selected
                          ? { background: "linear-gradient(135deg,#2d7a5a,#3a9a6e)", border: "2px solid #2d7a5a", color: "#fff", boxShadow: "0 4px 12px rgba(45,122,90,0.30)" }
                          : { background: "rgba(255,255,255,0.38)", border: "2px solid rgba(45,122,90,0.18)", color: "#2d5a3d", backdropFilter: "blur(6px)" }
                      }
                    >
                      {slot}
                      {taken && <span className="block text-xs font-normal" style={{ color: "#aaa" }}>Booked</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {error && <p className="text-red-500 text-sm mt-3">{error}</p>}

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setError(""); setStep(isReturning ? 1 : 2); }}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-80"
                style={{ background: "rgba(255,255,255,0.45)", border: "1px solid rgba(45,122,90,0.25)", color: "#2d7a5a", backdropFilter: "blur(8px)" }}
              >
                Back
              </button>
              <button
                onClick={() => {
                  if (!selectedSlot) { setError("Please select a time slot."); return; }
                  setError("");
                  setStep(isReturning ? 3 : 4);
                }}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-90"
                style={greenBtn}
              >
                Next: Confirm
              </button>
            </div>
          </div>
        )}

        {/* ── STEP: Confirm ── */}
        {((isReturning && step === 3) || (!isReturning && step === 4)) && (
          <div style={glassCard} className="rounded-3xl p-8">
            <h2 className="text-xl font-bold mb-6" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>
              Appointment Summary
            </h2>

            <div className="space-y-0">
              <SummaryRow label="Patient"      value={effectiveDetails?.name || "—"} />
              <SummaryRow label="Age / Gender" value={
                [effectiveDetails?.age && `${effectiveDetails.age} yrs`, effectiveDetails?.gender]
                  .filter(Boolean).join(" / ") || "—"
              } />
              <SummaryRow label="Phone"        value={effectiveDetails?.phone || "—"} />
              <SummaryRow label="Symptoms"     value={symptoms.join(", ")} />
              <SummaryRow label="Date"         value={opdDate} />
              <SummaryRow label="Time Slot"    value={selectedSlot} />
              <div className="flex justify-between items-center py-3" style={{ borderBottom: "1px solid rgba(45,122,90,0.15)" }}>
                <span className="text-sm font-medium" style={{ color: "#6a9a7a" }}>Priority</span>
                <span className="px-3 py-1 rounded-full text-xs font-bold"
                  style={isEmergency
                    ? { background: "rgba(254,226,226,0.70)", color: "#b91c1c" }
                    : { background: "rgba(45,122,90,0.15)", color: "#2d7a5a" }
                  }>
                  {isEmergency ? "EMERGENCY" : "NORMAL"}
                </span>
              </div>
            </div>

            {isEmergency && (
              <div className="mt-4 rounded-xl p-3 text-sm"
                style={{ background: "rgba(254,226,226,0.55)", border: "1px solid rgba(185,28,28,0.25)", color: "#b91c1c" }}>
                This appointment is automatically marked Emergency due to selected symptoms.
              </div>
            )}

            {!isReturning && (
              <div className="mt-4 rounded-xl p-3 text-sm flex items-start gap-2"
                style={{ background: "rgba(45,122,90,0.10)", border: "1px solid rgba(45,122,90,0.22)", color: "#2d7a5a" }}>
                <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Your details will be saved to your profile for future appointments.
              </div>
            )}

            {error && <p className="text-red-500 text-sm mt-3">{error}</p>}

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => { setError(""); setStep(isReturning ? 2 : 3); }}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-80"
                style={{ background: "rgba(255,255,255,0.45)", border: "1px solid rgba(45,122,90,0.25)", color: "#2d7a5a", backdropFilter: "blur(8px)" }}
              >
                Back
              </button>
              <button
                onClick={confirmAppointment}
                disabled={loading}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-90 disabled:opacity-60"
                style={greenBtn}
              >
                {loading ? "Booking…" : "Confirm Appointment"}
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

function SummaryRow({ label, value }) {
  return (
    <div className="flex justify-between items-start py-3" style={{ borderBottom: "1px solid rgba(45,122,90,0.15)" }}>
      <span className="text-sm font-medium" style={{ color: "#6a9a7a" }}>{label}</span>
      <span className="text-sm font-semibold text-right max-w-xs" style={{ color: "#1a3d2b" }}>{value}</span>
    </div>
  );
}
