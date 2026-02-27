import { useEffect, useState } from "react";
import { db } from "../firebase";
import {
  collection, query, where, onSnapshot,
  doc, getDoc, setDoc, serverTimestamp, addDoc, updateDoc,
} from "firebase/firestore";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import { useNavigate } from "react-router-dom";
import { useQueueEngine } from "../hooks/useQueueEngine";
import PrescriptionView from "../components/PrescriptionView";

const FIXED_EMERGENCY_LOCATION = {
  lat: 20.8818647,
  lng: 77.74717299999999,
  accuracy: 10,
  source: "sipna_fixed",
};

/* ─── Live stats hook ─── */
function useLiveStats() {
  const [beds, setBeds] = useState(null);
  const [waiting, setWaiting] = useState(null);
  const [emergency, setEmergency] = useState(null);

  useEffect(() => {
    const unsubBeds = onSnapshot(collection(db, "beds"), (snap) => {
      setBeds(snap.docs.filter((d) => d.data().status === "available").length);
    });
    const unsubAppts = onSnapshot(collection(db, "appointments"), (snap) => {
      const all = snap.docs.map((d) => d.data());
      const w = all.filter((a) => a.status === "waiting");
      setWaiting(w.length);
      setEmergency(w.filter((a) => a.priority === "emergency").length);
    });
    return () => { unsubBeds(); unsubAppts(); };
  }, []);

  return { beds, waiting, emergency };
}

const GLASS = {
  card: { background: "rgba(255,255,255,0.45)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(180,220,190,0.40)", boxShadow: "0 4px 24px rgba(45,122,90,0.08)" },
  cardStrong: { background: "rgba(255,252,248,0.52)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(200,220,200,0.38)", boxShadow: "0 4px 24px rgba(45,122,90,0.09)" },
  header: { background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)", boxShadow: "0 4px 20px rgba(45,122,90,0.30)" },
  statsBar: { background: "rgba(45,122,90,0.82)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", borderBottom: "1px solid rgba(100,180,130,0.30)" },
  nav: { background: "rgba(255,252,248,0.82)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", borderBottom: "1px solid rgba(210,225,200,0.45)", boxShadow: "0 2px 12px rgba(80,120,80,0.07)" },
  input: { background: "rgba(255,255,255,0.55)", backdropFilter: "blur(8px)", border: "1px solid rgba(45,122,90,0.30)" },
  innerCard: { background: "rgba(240,253,244,0.65)", border: "1px solid rgba(134,239,172,0.40)" },
  warmCard: { background: "rgba(255,251,235,0.65)", border: "1px solid rgba(252,211,77,0.35)" },
  btn: { background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)", boxShadow: "0 4px 14px rgba(45,122,90,0.30)" },
};

const STATUS_CONFIG = {
  waiting: { label: "Waiting", color: "bg-blue-50 text-blue-700", dot: "bg-blue-500" },
  in_consultation: { label: "In Consultation", color: "bg-green-50 text-green-700", dot: "bg-green-500" },
  completed: { label: "Completed", color: "bg-gray-100 text-gray-600", dot: "bg-gray-400" },
  admitted: { label: "Admitted", color: "bg-purple-50 text-purple-700", dot: "bg-purple-500" },
  cancelled: { label: "Cancelled", color: "bg-red-50 text-red-600", dot: "bg-red-500" },
  scheduled: { label: "Scheduled", color: "bg-indigo-50 text-indigo-700", dot: "bg-indigo-500" },
  SCHEDULED: { label: "Scheduled", color: "bg-indigo-50 text-indigo-700", dot: "bg-indigo-500" },
  CONFIRMED: { label: "Confirmed", color: "bg-blue-100 text-blue-800", dot: "bg-blue-600" },
};

/* ─── Profile Panel ─── */
function ProfilePanel({ user, onClose }) {
  const { setProfile: setAuthProfile } = useAuth();
  const { t } = useLang();
  const [profile, setProfile] = useState({ name: "", age: "", gender: "", phone: "", address: "" });
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [saved, setSaved]       = useState(false);

  useEffect(() => {
    if (!user) return;
    getDoc(doc(db, "users", user.uid)).then((snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setProfile({
          name:    d.name    || "",
          age:     d.age     || "",
          gender:  d.gender  || "",
          phone:   d.phone   || user.phoneNumber || "",
          address: d.address || "",
        });
      }
      setLoading(false);
    });
  }, [user]);

  async function handleSave() {
    setSaving(true);
    const updated = {
      ...profile,
      role: "patient",
      email: user.email || "",
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, "users", user.uid), updated, { merge: true });
    setAuthProfile((prev) => ({ ...prev, ...profile }));
    setSaving(false);
    setSaved(true);
    setTimeout(() => { setSaved(false); onClose(); }, 1200);
  }

  function field(label, key, type = "text", opts = null) {
    return (
      <div>
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{label}</label>
        {opts ? (
          <select
            value={profile[key]}
            onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
            className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none"
            style={{ ...GLASS.input, accentColor: "#2d7a5a" }}
            onFocus={e => e.target.style.boxShadow = "0 0 0 2px #2d7a5a"}
            onBlur={e => e.target.style.boxShadow = "none"}
          >
            <option value="">{t.selectGender}</option>
            {opts.map((o) => <option key={o.val} value={o.val} style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>{o.label}</option>)}
          </select>
        ) : (
          <input
            type={type}
            value={profile[key]}
            onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
            className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none"
            style={GLASS.input}
            onFocus={e => e.target.style.boxShadow = "0 0 0 2px #2d7a5a"}
            onBlur={e => e.target.style.boxShadow = "none"}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-40" style={{ background: "rgba(20,50,30,0.45)", backdropFilter: "blur(6px)" }} onClick={onClose} />
      <div className="fixed top-0 right-0 h-full w-full max-w-sm z-50 flex flex-col" style={{ background: "rgba(245,252,248,0.88)", backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", borderLeft: "1px solid rgba(180,220,190,0.45)", boxShadow: "-8px 0 40px rgba(45,122,90,0.15)" }}>
        {/* Header */}
        <div className="px-6 py-5 flex items-center gap-4" style={GLASS.header}>
          <div className="w-14 h-14 rounded-full flex items-center justify-center text-white text-2xl font-bold flex-shrink-0" style={{ background: "rgba(255,255,255,0.20)" }}>
            {(profile.name || user?.email || "P")[0].toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white font-bold text-lg truncate">{profile.name || t.myProfile}</p>
            <p className="text-green-100 text-xs truncate">{user?.email || ""}</p>
          </div>
          <button onClick={onClose} className="text-white/70 hover:text-white p-1">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
          {loading ? (
            <p className="text-center text-gray-400 py-12 animate-pulse">{t.loadingProfile}</p>
          ) : (
            <>
              {field(t.fullName, "name")}
              <div className="grid grid-cols-2 gap-3">
                {field(t.age, "age", "number")}
                {field(t.gender, "gender", "text", [
                  { val: "Male",   label: t.male },
                  { val: "Female", label: t.female },
                  { val: "Other",  label: t.other },
                ])}
              </div>
              {field(t.phone, "phone", "tel")}
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{t.address}</label>
                <textarea
                  value={profile.address}
                  onChange={(e) => setProfile((p) => ({ ...p, address: e.target.value }))}
                  rows={3}
                  className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none resize-none"
                  style={GLASS.input}
                  onFocus={e => e.target.style.boxShadow = "0 0 0 2px #2d7a5a"}
                  onBlur={e => e.target.style.boxShadow = "none"}
                  placeholder={t.addressPlaceholder}
                />
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4" style={{ borderTop: "1px solid rgba(180,220,190,0.35)" }}>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="w-full text-white py-3 rounded-xl font-semibold text-sm disabled:opacity-60 transition-all"
            style={GLASS.btn}
          >
            {saving ? t.saving : saved ? t.saved : t.saveChanges}
          </button>
        </div>
      </div>
    </>
  );
}

/* ─── Main Dashboard ─── */
export default function PatientDashboard() {
    const HELPLINE_BRIDGE_URL =
      import.meta.env.VITE_HELPLINE_BRIDGE_URL || "http://127.0.0.1:8001/simulate-call";
    const HELPLINE_CANCEL_URL = HELPLINE_BRIDGE_URL.replace("/simulate-call", "/cancel-call");
    const HELPLINE_REPORT_URL = HELPLINE_BRIDGE_URL.replace("/simulate-call", "/report-emergency");

  const { user, profile, logout } = useAuth();
  const { lang, setLang, t } = useLang();
  const navigate = useNavigate();

  const [appointments, setAppointments]           = useState([]);
  const [prescriptions, setPrescriptions]         = useState([]);
  const [selectedPrescription, setSelectedPrescription] = useState(null);
  const [loading, setLoading]                     = useState(true);
  const [showProfile, setShowProfile]             = useState(false);
  const [helplineLoading, setHelplineLoading]     = useState(false);
  const [helplineMessage, setHelplineMessage]     = useState("");

  const current  = appointments.find((a) => a.status === "waiting" || a.status === "in_consultation");
  const followUp = appointments.find((a) => (a.status === "scheduled" || a.status === "SCHEDULED") && a.followUpFor);
  const latestRx = prescriptions[0] || null;

  // Use Queue Engine for the patient's assigned doctor (or general by default)
  const { 
    metrics, 
    avgMinutes, 
    hasData, 
    sampleSize, 
    estimations,
    remainingMins
  } = useQueueEngine({ 
    todayOnly: true, 
    assignedDoctorType: current?.assignedDoctorType || "general" 
  });

  const beds = useLiveStats().beds; // Still use global bed count
  const waiting = metrics.waitingCount;
  const emergency = metrics.emergencyCount;

  const estWaitMins = current?.id ? estimations.get(current.id)?.waitMins : null;
  const queuePosition = current?.id ? [...estimations.keys()].indexOf(current.id) + 1 : null;

  useEffect(() => {
    if (!user) return;
    const qAppts = query(collection(db, "appointments"), where("patientId", "==", user.uid));
    const unsubAppts = onSnapshot(qAppts, (snap) => {
      setAppointments(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
      setLoading(false);
    });
    const qRx = query(collection(db, "prescriptions"), where("patientId", "==", user.uid));
    const unsubRx = onSnapshot(qRx, (snap) => {
      setPrescriptions(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
    });
    return () => { unsubAppts(); unsubRx(); };
  }, [user]);


  async function simulateHelplineCall() {
    if (!user) return;
    if (current) {
      setHelplineMessage("You already have an active appointment.");
      return;
    }

    setHelplineLoading(true);
    setHelplineMessage("Connecting to local AI helpline...");
    try {
      const resp = await fetch(HELPLINE_BRIDGE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callerType: "patient_login",
          patientId: user.uid,
          fallbackName: profile?.name || "",
          profile: {
            name: profile?.name || "",
            age: profile?.age || "",
            gender: profile?.gender || "",
            phone: profile?.phone || "",
            address: profile?.address || "",
          },
        }),
      });
      if (!resp.ok) throw new Error(`Bridge returned ${resp.status}`);
      const data = await resp.json();
      if (data.cancelled) { setHelplineMessage("Call cancelled."); return; }

      const symptoms = Array.isArray(data.symptoms)
        ? data.symptoms
        : String(data.symptoms || "").split(",").map((s) => s.trim()).filter(Boolean);
      const emergencyDetected = String(data.priority || "").toUpperCase() === "HIGH" || Boolean(data.emergency);
      
      // Use fixed Sipna coordinates for every emergency call
      let userLocation = null;
      if (emergencyDetected) {
        setHelplineMessage("Emergency detected! Using fixed Sipna emergency location...");
        userLocation = {
          ...FIXED_EMERGENCY_LOCATION,
          capturedAt: Date.now(),
        };
      }

      const priority = emergencyDetected ? "emergency" : "normal";

        const patientName = data.full_name || profile?.name || user.email || "Patient";
        const age = Number(data.age || profile?.age || 0) || null;
        const gender = data.gender || profile?.gender || "";
        const phone = data.phone || profile?.phone || "";
        const address = data.address || profile?.address || "";

        const ORTHO_SYMPTOMS = ["Accident", "Bone Fracture", "Injury", "Sprain", "Trauma"];
        const isOrtho = symptoms.some(s => ORTHO_SYMPTOMS.includes(s));
        const specialtyCategory = isOrtho ? "orthopedic" : "medical";
        const assignedDoctorType = isOrtho ? "orthopedic" : "general";

        const appointmentData = {
          patientId: user.uid, patientName, age, gender, phone, address,
          symptoms, type: "online", priority, status: "waiting",
          specialtyCategory, assignedDoctorType,
          opdDate: new Date().toISOString().split("T")[0],
          slotTime: "AI Helpline", source: "ai_helpline",
          createdAt: serverTimestamp(),
        };

        // Add emergency location only if emergency detected
        if (emergencyDetected && userLocation) {
          appointmentData.emergencyLocation = userLocation;

          // Part 2: Send detailed report to Python backend
          try {
            await fetch(HELPLINE_REPORT_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                symptoms: Array.isArray(symptoms) ? symptoms.join(", ") : symptoms,
                emergencyType: symptoms[0] || "Unknown Emergency",
                source: "ai_call",
                location: userLocation
              })
            });
            console.log("Emergency reported to backend bridge");
          } catch (err) {
            console.error("Failed to send emergency report to backend bridge", err);
          }
        }

        await addDoc(collection(db, "helpline_calls"), {
          patientId: user.uid, patientName, age, gender, phone, address,
          symptoms, priority, emergencyDetected,
          specialtyCategory, assignedDoctorType,
          source: data.source || "ai_helpline",
          rawPayload: data.raw || data,
          createdAt: serverTimestamp(),
          ...(emergencyDetected && userLocation ? { emergencyLocation: userLocation } : {})
        });

        await addDoc(collection(db, "appointments"), appointmentData);


      await setDoc(doc(db, "users", user.uid), {
        ...(data.full_name ? { name: data.full_name } : {}),
        ...(data.age ? { age: Number(data.age) } : {}),
        ...(data.gender ? { gender: data.gender } : {}),
        ...(data.phone ? { phone: data.phone } : {}),
        ...(data.address ? { address: data.address } : {}),
        updatedAt: serverTimestamp(),
      }, { merge: true });

      setHelplineMessage(
        emergencyDetected
          ? "Emergency detected. Patient added to OPD priority queue."
          : "Call completed. Patient added to OPD queue."
      );
    } catch (err) {
      console.error(err);
      setHelplineMessage("Local helpline bridge is not running. Start Python bridge on localhost and try again.");
    } finally {
      setHelplineLoading(false);
    }
  }

  async function cutHelplineCall() {
    try {
      await fetch(HELPLINE_CANCEL_URL, { method: "POST" });
      setHelplineMessage("Call cancelled.");
    } catch (err) {
      console.error(err);
      setHelplineMessage("Unable to cancel call. Check local bridge.");
    } finally {
      setHelplineLoading(false);
    }
  }

  const waitSummary = (() => {
    if (!current) return { headline: t.waitUpdatingSoon, detail: t.waitBasedOn };
    if (current.status === "in_consultation") return { headline: t.approxMins.replace("{n}", 0), detail: t.inConsultation };
    if (current.status === "waiting") {
      if (hasData && estWaitMins !== null) return { headline: t.approxMins.replace("{n}", estWaitMins), detail: t.basedOnSamples.replace("{n}", sampleSize) };
      return { headline: t.waitUpdatingSoon, detail: t.waitBasedOn };
    }
    return { headline: t.waitUpdatingSoon, detail: t.waitBasedOn };
  })();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center leaf-bg">
        <div className="font-semibold text-lg animate-pulse" style={{ color: "#2d7a5a" }}>{t.loading}</div>
      </div>
    );
  }

  return (
    <div className="leaf-bg pb-16 min-h-screen">

      {/* ── Top Nav ── */}
      <div className="px-6 py-3 flex justify-between items-center sticky top-0 z-30" style={GLASS.nav}>
        <button onClick={() => navigate("/")} className="flex items-center gap-2 font-bold text-lg tracking-tight" style={{ color: "#2d7a5a" }}>
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" style={{ color: "#2d7a5a" }}>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
          </svg>
          {t.cityHospital}
        </button>
        <div className="flex items-center gap-3">
          {/* Language */}
          <div className="flex items-center gap-1 rounded-xl px-2 py-1" style={{ background: "rgba(220,240,225,0.55)" }}>
            {["en", "hi", "mr"].map((code) => (
              <button
                key={code}
                onClick={() => setLang(code)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                  lang === code ? "bg-white shadow-sm" : "text-gray-500 hover:text-green-700"
                }`}
                style={lang === code ? { color: "#2d7a5a" } : {}}
              >
                {t[`lang${code.charAt(0).toUpperCase() + code.slice(1)}`]}
              </button>
            ))}
          </div>

          {/* Profile */}
          <button
            onClick={() => setShowProfile(true)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl transition-all"
            style={{ background: "rgba(220,240,225,0.40)", border: "1px solid rgba(180,220,190,0.40)" }}
            onMouseEnter={e => e.currentTarget.style.background = "rgba(180,220,190,0.55)"}
            onMouseLeave={e => e.currentTarget.style.background = "rgba(220,240,225,0.40)"}
          >
            <div className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold" style={{ background: "#2d7a5a" }}>
              {(profile?.name || user?.email || "P")[0].toUpperCase()}
            </div>
            <span className="text-sm font-semibold hidden sm:block" style={{ color: "#1a4731" }}>
              {profile?.name || user?.email || "Patient"}
            </span>
            <svg className="w-3.5 h-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          <button
            onClick={() => { logout(); navigate("/"); }}
            className="text-xs border px-3 py-1.5 rounded-xl font-semibold transition-all"
            style={{ color: "#dc2626", borderColor: "rgba(220,80,80,0.35)", background: "rgba(255,220,220,0.35)" }}
          >
            {t.logout}
          </button>
        </div>
      </div>

      {/* ── Live Stats Bar ── same design as public dashboard ── */}
      <div className="px-6 py-2.5" style={GLASS.statsBar}>
        <div className="max-w-5xl mx-auto flex items-center gap-6 flex-wrap">
          {/* LIVE dot */}
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-green-300 animate-pulse" />
            <span className="text-xs text-green-100 font-bold uppercase tracking-widest">{t.live}</span>
          </div>

          <LiveStatPill
            icon={
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M3 10h18M3 6h18M3 14h18M3 18h18" />
              </svg>
            }
            label={t.availableBeds}
            value={beds ?? "—"}
            valueColor="text-green-200"
          />

          <LiveStatPill
            icon={
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            }
            label={t.opdWaiting}
            value={waiting ?? "—"}
            valueColor="text-yellow-200"
          />

          <LiveStatPill
            icon={
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            }
            label={t.avgWaitTime}
            value={hasData ? `${avgMinutes} ${t.min}` : "—"}
            valueColor="text-orange-200"
          />

          <LiveStatPill
            icon={
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
            }
            label={t.emergencyCases}
            value={emergency ?? "—"}
            valueColor="text-red-300"
          />
        </div>
      </div>

      {/* ── Page Body ── */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 mt-8">

        {/* Greeting */}
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold" style={{ color: "#1a3d2b", fontFamily: "Georgia, serif" }}>
            {t.welcomePatient}, {profile?.name || "Patient"}
          </h1>
          <p className="text-gray-500 mt-1 text-sm">{t.realTimeHealthStatus}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

          {/* ── LEFT col ── */}
          <div className="lg:col-span-2 space-y-5">

            {/* Upcoming Appointment Card (Feature 1) */}
            {followUp && (
              <GlassCard className="border-l-4 border-l-blue-500" style={{ background: "rgba(239, 246, 255, 0.7)" }}>
                <div className="px-5 py-4 flex items-center justify-between border-b border-blue-100">
                  <div className="flex items-center gap-2">
                    <svg className="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <h2 className="text-base font-bold text-blue-900">{t.upcomingAppointment}</h2>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${STATUS_CONFIG[followUp.status]?.color}`}>
                    {STATUS_CONFIG[followUp.status]?.label}
                  </span>
                </div>
                <div className="p-5">
                  <p className="text-sm text-blue-800 leading-relaxed mb-4">
                    {t.followUpWith.replace("{doctor}", followUp.doctorName || "Doctor").replace("{date}", followUp.opdDate).replace("{slot}", followUp.slotTime)}
                  </p>
                  
                  <FollowUpActions followUp={followUp} t={t} />
                </div>
              </GlassCard>
            )}

            {/* Current Appointment */}
            <GlassCard>
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(180,220,190,0.30)" }}>
                <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: "#2d7a5a" }} />
                <h2 className="text-base font-bold" style={{ color: "#1a3d2b" }}>{t.currentAppointment}</h2>
              </div>
              <div className="p-5">
                {current ? (
                  <AppointmentCard appt={current} isCurrent statusConfig={STATUS_CONFIG} t={t} />
                ) : (
                  <div className="text-center py-8">
                    <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3"
                      style={{ background: "rgba(45,122,90,0.10)" }}>
                      <svg className="w-7 h-7" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    </div>
                    <p className="text-gray-400 mb-4 text-sm">{t.noActiveAppointment}</p>
                    <button
                      onClick={() => navigate("/book")}
                      className="text-white px-6 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-90"
                      style={GLASS.btn}
                    >
                      {t.bookAppointment}
                    </button>
                  </div>
                )}
              </div>
            </GlassCard>

            {/* Wait Time */}
            <GlassCard>
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(180,220,190,0.30)" }}>
                <svg className="w-4 h-4" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <h2 className="text-base font-bold" style={{ color: "#1a3d2b" }}>{t.estWaitTime}</h2>
              </div>
              <div className="p-5">
                <p className="text-3xl font-extrabold" style={{ color: "#2d7a5a" }}>{waitSummary.headline}</p>
                <p className="text-xs text-gray-500 mt-1">{waitSummary.detail}</p>
                {queuePosition > 0 && (
                  <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold"
                    style={{ background: "rgba(240,253,244,0.70)", color: "#1a4731", border: "1px solid rgba(134,239,172,0.40)" }}>
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    {t.yourPosition.replace("{n}", queuePosition)}
                  </div>
                )}
                <p className="text-[11px] font-medium mt-3" style={{ color: "#b45309" }}>{t.waitDisclaimer}</p>
              </div>
            </GlassCard>

            {/* Appointment History */}
            {appointments.filter((a) => a.status === "completed" || a.status === "admitted").length > 0 && (
              <GlassCard>
                <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(180,220,190,0.30)" }}>
                  <svg className="w-4 h-4" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                  </svg>
                  <h2 className="text-base font-bold" style={{ color: "#1a3d2b" }}>{t.appointmentHistory}</h2>
                </div>
                <div className="p-5 space-y-3">
                  {appointments
                    .filter((a) => a.status === "completed" || a.status === "admitted")
                    .slice(0, 5)
                    .map((appt) => {
                      const rx = prescriptions.find((r) => r.appointmentId === appt.id);
                      return (
                        <div key={appt.id}>
                          <AppointmentCard appt={appt} statusConfig={STATUS_CONFIG} t={t} />
                          {rx && (
                            <button
                              onClick={() => setSelectedPrescription(rx)}
                              className="mt-1 ml-1 text-xs hover:underline font-semibold"
                              style={{ color: "#2d7a5a" }}
                            >
                              {t.viewFullPrescription} →
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              </GlassCard>
            )}
          </div>

          {/* ── RIGHT col ── */}
          <div className="space-y-5">

            {/* Book Appointment CTA */}
            <GlassCard>
              <div className="p-5 text-center">
                <div className="w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3"
                  style={{ background: "rgba(45,122,90,0.12)", border: "1px solid rgba(45,122,90,0.20)" }}>
                  <svg className="w-6 h-6" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <h3 className="font-bold text-sm mb-1" style={{ color: "#1a3d2b" }}>{t.bookAppointment}</h3>
                <p className="text-xs text-gray-500 mb-3">{t.opdTiming}</p>
                <button
                  onClick={() => navigate("/book")}
                  className="w-full text-white py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-90"
                  style={GLASS.btn}
                >
                  {t.bookAppointment}
                </button>
              </div>
            </GlassCard>

            {/* Latest Prescription */}
            <GlassCard>
              <div className="px-5 py-4 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(180,220,190,0.30)" }}>
                <svg className="w-4 h-4" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <h2 className="text-base font-bold" style={{ color: "#1a3d2b" }}>{t.recentPrescription}</h2>
              </div>
              <div className="p-5">
                {latestRx ? (
                  <div>
                    {latestRx.patientType === "online" && (
                      <div className="flex items-center gap-2 rounded-xl px-3 py-2 mb-3" style={GLASS.innerCard}>
                        <svg className="w-4 h-4 flex-shrink-0" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                        <p className="text-xs font-semibold" style={{ color: "#1a4731" }}>{t.deliveredOnline}</p>
                      </div>
                    )}
                    <div className="rounded-xl p-4 mb-3" style={GLASS.innerCard}>
                      <p className="text-xs text-gray-400 font-semibold uppercase tracking-wide mb-0.5">{t.diagnosis}</p>
                      <p className="font-bold text-gray-800">{latestRx.diagnosis}</p>
                      <p className="text-xs text-gray-400 mt-1">
                        {latestRx.createdAt?.toDate?.()?.toLocaleDateString("en-IN", {
                          day: "2-digit", month: "short", year: "numeric",
                        }) || t.recently}
                      </p>
                    </div>
                    <p className="text-xs text-gray-500 mb-3">
                      {latestRx.medicines?.length || 0} {t.medicinesPrescribed}
                    </p>
                    <button
                      onClick={() => setSelectedPrescription(latestRx)}
                      className="w-full text-white py-2.5 rounded-xl text-sm font-bold transition-all hover:opacity-90"
                      style={GLASS.btn}
                    >
                      {t.viewFullPrescription}
                    </button>
                  </div>
                ) : (
                  <div className="text-center py-6">
                    <svg className="w-10 h-10 mx-auto mb-2 opacity-30" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <p className="text-gray-400 text-sm">{t.noPrescriptions}</p>
                  </div>
                )}
              </div>
            </GlassCard>

            {/* All Prescriptions */}
            {prescriptions.length > 1 && (
              <GlassCard>
                <div className="px-5 py-4" style={{ borderBottom: "1px solid rgba(180,220,190,0.30)" }}>
                  <h2 className="text-base font-bold" style={{ color: "#1a3d2b" }}>{t.allPrescriptions}</h2>
                </div>
                <div className="p-4 space-y-2">
                  {prescriptions.map((rx) => (
                    <button
                      key={rx.id}
                      onClick={() => setSelectedPrescription(rx)}
                      className="w-full text-left flex items-center justify-between px-3 py-2.5 rounded-xl transition-all"
                      style={{ background: "rgba(240,253,244,0.50)", border: "1px solid rgba(134,239,172,0.35)" }}
                      onMouseEnter={e => e.currentTarget.style.background = "rgba(220,252,231,0.70)"}
                      onMouseLeave={e => e.currentTarget.style.background = "rgba(240,253,244,0.50)"}
                    >
                      <div>
                        <p className="text-sm font-semibold text-gray-800">{rx.diagnosis}</p>
                        <p className="text-xs text-gray-400">
                          {rx.createdAt?.toDate?.()?.toLocaleDateString("en-IN", {
                            day: "2-digit", month: "short", year: "numeric",
                          }) || "—"}
                          {" · "}{rx.medicines?.length || 0} {t.medicinesPrescribed}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {rx.patientType === "online"
                          ? <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: "rgba(220,252,231,0.80)", color: "#166534" }}>{t.online}</span>
                          : <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: "rgba(255,251,235,0.80)", color: "#92400e" }}>{t.offline}</span>
                        }
                        <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </button>
                  ))}
                </div>
              </GlassCard>
            )}

            {/* AI Helpline */}
            <GlassCard style={{ background: "rgba(240,253,244,0.60)", border: "1px solid rgba(134,239,172,0.40)" }}>
              <div className="p-5 text-center">
                <div className="w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3"
                  style={{ background: "rgba(45,122,90,0.12)", border: "1px solid rgba(45,122,90,0.22)" }}>
                  <svg className="w-6 h-6" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                  </svg>
                </div>
                <h3 className="font-bold text-sm mb-0.5" style={{ color: "#1a3d2b" }}>{t.aiHelpline}</h3>
                <p className="text-xs mb-3" style={{ color: "#3a7a5a" }}>{t.ai247}</p>
                <button
                  onClick={simulateHelplineCall}
                  disabled={helplineLoading}
                  className="w-full text-white py-2.5 rounded-xl text-sm font-semibold disabled:opacity-60 transition-all hover:opacity-90"
                  style={GLASS.btn}
                >
                  {helplineLoading ? "Connecting..." : "Simulate AI Call"}
                </button>
                {helplineLoading && (
                  <button
                    onClick={cutHelplineCall}
                    className="w-full mt-2 text-white py-2 rounded-xl text-sm font-semibold transition-all"
                    style={{ background: "rgba(220,60,60,0.80)", backdropFilter: "blur(8px)" }}
                  >
                    Cut Call
                  </button>
                )}
                <p className="text-xs mt-2" style={{ color: helplineMessage.includes("Emergency") || helplineMessage.includes("error") ? "#c0392b" : "#3a7a5a" }}>
                  {helplineMessage || "Runs local Python simulation on this laptop"}
                </p>
              </div>
            </GlassCard>

          </div>
        </div>
      </div>

      {showProfile && <ProfilePanel user={user} onClose={() => setShowProfile(false)} />}

      {selectedPrescription && (
        <PrescriptionView
          prescription={selectedPrescription}
          onClose={() => setSelectedPrescription(null)}
        />
      )}
    </div>
  );
}

/* ─── FollowUpActions Sub-component ─── */
function FollowUpActions({ followUp, t }) {
  const [loading, setLoading] = useState(null);
  const [rescheduleData, setRescheduleData] = useState(null);

  async function updateStatus(status) {
    setLoading(status);
    try {
      const apptRef = doc(db, "appointments", followUp.id);
      await updateDoc(apptRef, { status });
      
      // Log audit
      await addDoc(collection(db, "audit_logs"), {
        action: status === "CONFIRMED" ? "FOLLOWUP_CONFIRMED" : "FOLLOWUP_CANCELLED",
        appointmentId: followUp.id,
        patientId: followUp.patientId,
        timestamp: serverTimestamp(),
      });

      // If confirmed and date is today, logic will be handled by doctor's queue query
    } catch (e) {
      console.error(e);
    }
    setLoading(null);
  }

  async function handleReschedule() {
    if (!rescheduleData?.date || !rescheduleData?.slot) return;
    setLoading("rescheduling");
    try {
      await updateDoc(doc(db, "appointments", followUp.id), {
        opdDate: rescheduleData.date,
        slotTime: rescheduleData.slot,
      });
      setRescheduleData(null);
    } catch (e) {
      console.error(e);
    }
    setLoading(null);
  }

  if (rescheduleData) {
    const slots = [];
    for (let h = 9; h <= 16; h++) {
      const suffix = h < 12 ? "AM" : "PM";
      const display = h <= 12 ? h : h - 12;
      slots.push(`${display}:00 ${suffix}`);
      if (h < 16) slots.push(`${display}:30 ${suffix}`);
    }

    return (
      <div className="bg-white/60 rounded-xl p-4 border border-blue-200 animate-fadeIn">
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-blue-800 mb-1 block">New Date</label>
            <input
              type="date"
              className="w-full text-xs p-2 rounded-lg bg-white border border-blue-200"
              min={new Date().toISOString().split("T")[0]}
              value={rescheduleData.date}
              onChange={(e) => setRescheduleData({...rescheduleData, date: e.target.value})}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-blue-800 mb-1 block">New Slot</label>
            <select
              className="w-full text-xs p-2 rounded-lg bg-white border border-blue-200"
              value={rescheduleData.slot}
              onChange={(e) => setRescheduleData({...rescheduleData, slot: e.target.value})}
            >
              {slots.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleReschedule}
            disabled={loading}
            className="flex-1 bg-blue-600 text-white text-xs font-bold py-2 rounded-lg"
          >
            {loading === "rescheduling" ? "..." : t.save}
          </button>
          <button
            onClick={() => setRescheduleData(null)}
            className="px-4 text-xs font-bold text-gray-500"
          >
            {t.cancel}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {followUp.status !== "CONFIRMED" && (
        <button
          onClick={() => updateStatus("CONFIRMED")}
          disabled={!!loading}
          className="px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-xl transition-all hover:bg-blue-700 disabled:opacity-50"
        >
          {loading === "CONFIRMED" ? "..." : t.confirm}
        </button>
      )}
      <button
        onClick={() => setRescheduleData({ date: followUp.opdDate, slot: followUp.slotTime })}
        disabled={!!loading}
        className="px-4 py-2 bg-white text-blue-600 border border-blue-200 text-xs font-bold rounded-xl transition-all hover:bg-blue-50"
      >
        {t.reschedule}
      </button>
      {followUp.status !== "CANCELLED" && (
        <button
          onClick={() => updateStatus("CANCELLED")}
          disabled={!!loading}
          className="px-4 py-2 bg-red-50 text-red-600 text-xs font-bold rounded-xl transition-all hover:bg-red-100 disabled:opacity-50"
        >
          {loading === "CANCELLED" ? "..." : t.cancel}
        </button>
      )}
    </div>
  );
}

/* ─── GlassCard wrapper ─── */
function GlassCard({ children, className = "", style = {} }) {
  return (
    <div
      className={`rounded-2xl overflow-hidden ${className}`}
      style={{
        background: "rgba(255,252,248,0.50)",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
        border: "1px solid rgba(200,220,200,0.38)",
        boxShadow: "0 4px 24px rgba(60,80,60,0.07)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/* ─── Live Stats Bar Pill ─── */
function LiveStatPill({ icon, label, value, valueColor }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-white/55">{icon}</span>
      <div>
        <p className="text-[10px] text-green-100/80 uppercase tracking-wide leading-none font-medium">{label}</p>
        <p className={`text-sm font-bold leading-snug ${valueColor}`}>{value}</p>
      </div>
    </div>
  );
}

/* ─── Appointment Card ─── */
function AppointmentCard({ appt, isCurrent = false, statusConfig, t }) {
  const statusConf = statusConfig[appt.status] || statusConfig.waiting;
  return (
    <div className="rounded-xl p-4" style={
      isCurrent
        ? { background: "rgba(220,252,231,0.50)", border: "1px solid rgba(134,239,172,0.40)", backdropFilter: "blur(10px)" }
        : { background: "rgba(255,255,255,0.30)", border: "1px solid rgba(180,220,190,0.30)", backdropFilter: "blur(8px)" }
    }>
      <div className="flex items-start justify-between mb-2">
        <div>
          <p className="font-semibold text-gray-800 text-sm">{appt.slotTime || t.walkin}</p>
          <p className="text-xs text-gray-500">{appt.opdDate || "—"}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {appt.priority === "emergency" && (
            <span className="px-2 py-0.5 bg-red-100 text-red-700 text-xs font-bold rounded-full">{t.emergency}</span>
          )}
          {appt.type && (
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
              appt.type === "online" ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"
            }`}>
              {appt.type === "online" ? t.online : t.offline}
            </span>
          )}
          <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${statusConf.color}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${statusConf.dot} ${isCurrent ? "animate-pulse" : ""}`} />
            {statusConf.label}
          </span>
        </div>
      </div>
      {appt.symptoms?.length > 0 && (
        <p className="text-xs text-gray-500 mt-1">{t.symptoms}: {appt.symptoms.join(", ")}</p>
      )}
    </div>
  );
}
