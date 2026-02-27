import { useEffect, useState } from "react";
import {
  collection, onSnapshot, addDoc, serverTimestamp,
} from "firebase/firestore";
import { db } from "../firebase";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import { useQueueEngine, formatEstTime } from "../hooks/useQueueEngine";
import Header from "../components/Header";
import AuthModal from "../components/AuthModal";

const FIXED_EMERGENCY_LOCATION = {
  lat: 20.8818647,
  lng: 77.74717299999999,
  accuracy: 10,
  source: "sipna_fixed",
};

export default function PublicDashboard() {
    const HELPLINE_BRIDGE_URL =
      import.meta.env.VITE_HELPLINE_BRIDGE_URL || "http://127.0.0.1:8001/simulate-call";
    const HELPLINE_CANCEL_URL = HELPLINE_BRIDGE_URL.replace("/simulate-call", "/cancel-call");
    const HELPLINE_REPORT_URL = HELPLINE_BRIDGE_URL.replace("/simulate-call", "/report-emergency");

  const TODAY = new Date().toISOString().split("T")[0];

  const [bedCount, setBedCount] = useState(0);
  const [showAuth, setShowAuth] = useState(false);
  const [helplineLoading, setHelplineLoading] = useState(false);
  const [helplineMessage, setHelplineMessage] = useState("");

  const { user, profile, loading } = useAuth();
  const { t, lang } = useLang();
  const navigate = useNavigate();

  // Redirect logged-in users
  useEffect(() => {
    if (!loading && user && profile) {
      if (profile.role === "doctor") navigate("/doctor", { replace: true });
      else if (profile.role === "assistant") navigate("/assistant", { replace: true });
      else navigate("/dashboard", { replace: true });
    }
  }, [user, profile, loading, navigate]);

  // Beds subscription
  useEffect(() => {
    const unsubBeds = onSnapshot(collection(db, "beds"), (snapshot) => {
      setBedCount(snapshot.docs.filter((d) => d.data().status === "available").length);
    });
    return () => unsubBeds();
  }, []);

  function handleBookAppointment() {
    if (user) navigate("/book");
    else setShowAuth(true);
  }

    async function simulateHelplineCall() {
      setHelplineLoading(true);
      setHelplineMessage("Connecting to local AI helpline...");
      try {
        const resp = await fetch(HELPLINE_BRIDGE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            callerType: "public_dashboard",
            fallbackName: "Walk-in Caller",
          }),
        });
        if (!resp.ok) throw new Error(`Bridge returned ${resp.status}`);
        const data = await resp.json();
        if (data.cancelled) { setHelplineMessage("Call cancelled."); return; }
  
        const symptoms = Array.isArray(data.symptoms)
          ? data.symptoms
          : String(data.symptoms || "").split(",").map((s) => s.trim()).filter(Boolean);
        const emergencyDetected =
          String(data.priority || "").toUpperCase() === "HIGH" || Boolean(data.emergency);
        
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
        const patientName = data.full_name || "Walk-in Caller";
  
        const ORTHO_SYMPTOMS = ["Accident", "Bone Fracture", "Injury", "Sprain", "Trauma"];
        const isOrtho = symptoms.some(s => ORTHO_SYMPTOMS.includes(s));
        const specialtyCategory = isOrtho ? "orthopedic" : "medical";
        const assignedDoctorType = isOrtho ? "orthopedic" : "general";
  
        const appointmentData = {
          patientId: null, patientName,
          age: Number(data.age || 0) || null,
          gender: data.gender || "", phone: data.phone || "",
          address: data.address || "", symptoms,
          specialtyCategory, assignedDoctorType,
          type: "offline", priority, status: "waiting",
          opdDate: TODAY, slotTime: "AI Helpline",
          source: "ai_helpline_public", createdAt: serverTimestamp(),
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
          patientId: null, patientName,
          age: Number(data.age || 0) || null,
          gender: data.gender || "", phone: data.phone || "",
          address: data.address || "", symptoms, priority, emergencyDetected,
          specialtyCategory, assignedDoctorType,
          source: data.source || "ai_helpline", rawPayload: data.raw || data,
          createdAt: serverTimestamp(),
          ...(emergencyDetected && userLocation ? { emergencyLocation: userLocation } : {})
        });
  
        await addDoc(collection(db, "appointments"), appointmentData);

      setHelplineMessage(
        emergencyDetected
          ? "Emergency patient added to OPD queue with priority!"
          : "Call completed. Patient added to OPD queue."
      );
    } catch (err) {
      console.error(err);
      setHelplineMessage("Local helpline bridge is not running. Start Python bridge and try again.");
    } finally {
      setHelplineLoading(false);
    }
  }

  async function cutHelplineCall() {
    try {
      await fetch(HELPLINE_CANCEL_URL, { method: "POST" });
      setHelplineMessage("Call cancelled.");
    } catch {
      setHelplineMessage("Unable to cancel call.");
    } finally {
      setHelplineLoading(false);
    }
  }

  // language-aware labels
  const langLabels = {
    hero: t.hospitalLiveDashboard,
    heroSub: t.realTimeStatus,
    colName: lang === "hi" ? "नाम" : lang === "mr" ? "नाव" : "Name",
    colStatus: lang === "hi" ? "स्थिति" : lang === "mr" ? "स्थिती" : "Status",
    colExpected: lang === "hi" ? "अपेक्षित समय" : lang === "mr" ? "अपेक्षित वेळ" : "Expected Time",
    noPatients: lang === "hi" ? "आज कोई मरीज कतार में नहीं है" : lang === "mr" ? "आज कोणताही रुग्ण रांगेत नाही" : "No patients in queue today",
    autoRefresh: lang === "hi" ? "कतार हर 10 सेकंड में अपडेट होती है" : lang === "mr" ? "रांग दर 10 सेकंदांनी अपडेट होते" : "Queue auto-refreshes every 10 seconds",
    availableBeds: t.availableBeds,
    currentlyConsulting: lang === "hi" ? "वर्तमान परामर्श" : lang === "mr" ? "सध्या सल्लामसलत" : "Currently Consulting",
    avgWaitTime: t.avgWaitTime,
    opdWaiting: lang === "hi" ? "OPD प्रतीक्षा रोगी" : lang === "mr" ? "OPD प्रतीक्षा रुग्ण" : "OPD Waiting Patients",
    emergencyCases: t.emergencyCases,
    liveDataUpdates: t.liveUpdates,
    patients: lang === "hi" ? "मरीज" : lang === "mr" ? "रुग्ण" : "patients",
    patient: lang === "hi" ? "मरीज" : lang === "mr" ? "रुग्ण" : "patient",
    noActiveSession: lang === "hi" ? "कोई सक्रिय सत्र नहीं" : lang === "mr" ? "कोणताही सक्रिय सत्र नाही" : "No active session",
    basedOn: (n) => t.basedOnSamples?.replace("{n}", n) || `Based on last ${n} consultation(s)`,
    usingDefault: lang === "hi" ? "डिफ़ॉल्ट अनुमान का उपयोग" : lang === "mr" ? "डीफॉल्ट अंदाज वापरत आहे" : "Using default estimate",
  };

  return (
    <div className="leaf-bg pb-16">
      <Header />

      {/* HERO */}
      <div className="text-center pt-10 pb-6 px-4">
        <h1 className="text-4xl font-bold mb-2" style={{ color: "#2d4a2d", fontFamily: "Georgia, serif" }}>
          {langLabels.hero}
        </h1>
        <p className="text-base" style={{ color: "#5a7a5a" }}>
          {langLabels.heroSub}
        </p>
      </div>

      {/* OVERALL STATS */}
      <div className="max-w-6xl mx-auto px-4 mb-8 flex justify-center">
        <div className="bg-white/40 backdrop-blur-xl rounded-2xl px-8 py-4 border border-teal-100/50 flex items-center gap-8 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-teal-50 flex items-center justify-center">
              <BedIcon />
            </div>
            <div>
              <p className="text-[10px] font-bold text-teal-600 uppercase tracking-widest">{langLabels.availableBeds}</p>
              <p className="text-xl font-black text-teal-800">{bedCount}</p>
            </div>
          </div>
          <div className="h-8 w-px bg-teal-100" />
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
            <span className="text-xs font-bold text-teal-700 uppercase tracking-widest">{langLabels.liveDataUpdates}</span>
          </div>
        </div>
      </div>

        <div className="max-w-7xl mx-auto px-4 space-y-10">
          {/* DOCTOR 1: GENERAL PHYSICIAN */}
          <DoctorQueueSection 
            type="general" 
            title={t.generalPhysician} 
            langLabels={langLabels} 
            lang={lang} 
            t={t} 
          />
  
          {/* DOCTOR 2: ORTHOPEDIC SPECIALIST */}
          <DoctorQueueSection 
            type="orthopedic" 
            title={t.orthopedicSpecialist} 
            langLabels={langLabels} 
            lang={lang} 
            t={t} 
          />
        </div>

      {/* ACTION SECTION */}
      <div className="max-w-5xl mx-auto px-4 mt-16 grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* BOOK APPOINTMENT */}
        <GlassCard className="p-10 text-center">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: "rgba(200,120,40,0.15)" }}>
            <svg className="w-8 h-8" style={{ color: "#c87828" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold mb-2" style={{ color: "#2d4a2d" }}>{t.bookAppointment}</h3>
          <p className="text-sm mb-5" style={{ color: "#6a8a6a" }}>{t.bookAppointmentDesc}</p>
          <button onClick={handleBookAppointment} className="px-8 py-3 rounded-xl font-semibold text-white text-sm transition-all hover:opacity-90" style={{ background: "rgba(200,120,40,0.85)", backdropFilter: "blur(4px)" }}>
            {t.bookAppointment}
          </button>
          <p className="text-xs mt-3" style={{ color: "#9ab09a" }}>{t.opdTiming}</p>
        </GlassCard>

        {/* AI HELPLINE */}
        <GlassCard className="p-10 text-center">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: "rgba(30,90,60,0.15)" }}>
            <svg className="w-8 h-8" style={{ color: "#1e5a3c" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold mb-2" style={{ color: "#2d4a2d" }}>{t.needUrgentHelp}</h3>
          <p className="text-sm mb-5" style={{ color: "#6a8a6a" }}>{t.urgentHelpDesc}</p>
          <button onClick={simulateHelplineCall} disabled={helplineLoading} className="px-8 py-3 rounded-xl font-semibold text-white text-sm transition-all hover:opacity-90 disabled:opacity-50" style={{ background: "rgba(30,90,60,0.80)", backdropFilter: "blur(4px)" }}>
            {helplineLoading ? "Connecting..." : "Simulate AI Call"}
          </button>
          {helplineLoading && (
            <button onClick={cutHelplineCall} className="mt-2 px-6 py-2 rounded-xl font-semibold text-white text-sm" style={{ background: "rgba(180,40,40,0.75)" }}>
              Cut Call
            </button>
          )}
          <p className="text-xs mt-3 font-medium" style={{ color: helplineMessage.includes("Emergency") ? "#c0392b" : "#5a8a5a" }}>
            {helplineMessage || "Runs local Python simulation on this laptop"}
          </p>
        </GlassCard>
      </div>

      <div className="max-w-5xl mx-auto px-4 mt-12 grid grid-cols-1 md:grid-cols-3 gap-4">
        <ServiceCard iconBg="rgba(220,80,80,0.18)" iconColor="#c84040" icon={<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />} title={t.opdConsultation} desc={t.opdConsultationDesc} />
        <ServiceCard iconBg="rgba(220,140,40,0.18)" iconColor="#c87820" icon={<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />} title={t.emergencyCare} desc={t.emergencyCareDesc} />
        <ServiceCard iconBg="rgba(40,120,80,0.18)" iconColor="#287840" icon={<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />} title={t.healthCheckup} desc={t.healthCheckupDesc} />
      </div>

      <div className="text-center text-xs mt-12" style={{ color: "#8aa88a" }}>{t.footer}</div>

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(role) => {
            setShowAuth(false);
            if (role === "doctor") navigate("/doctor");
            else if (role === "assistant") navigate("/assistant");
            else navigate("/book");
          }}
        />
      )}
    </div>
  );
}

function DoctorQueueSection({ type, title, langLabels, lang, t }) {
  const {
    queue: queuePatients,
    consulting: consultingPatient,
    estimations,
    metrics,
    avgMinutes,
    hasData,
    sampleSize,
    delayMins,
  } = useQueueEngine({ todayOnly: true, assignedDoctorType: type });

  const waitingCount = metrics.waitingCount;
  const emergencyCount = metrics.emergencyCount;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* ── LEFT: LIVE QUEUE ── */}
      <div className="lg:col-span-2">
        <GlassCard className="p-5 overflow-hidden">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${type === 'orthopedic' ? 'bg-indigo-50' : 'bg-blue-50'}`}>
                <PeopleIcon color={type === 'orthopedic' ? '#4f46e5' : '#2563eb'} />
              </div>
              <h3 className="text-lg font-black tracking-tight" style={{ color: "#2d4a2d" }}>{title}</h3>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-white/50 border border-teal-100" style={{ color: "#2d4a2d" }}>
              {queuePatients.length} {queuePatients.length !== 1 ? langLabels.patients : langLabels.patient}
            </span>
          </div>
          
            <p className="text-xs mb-4 pl-1" style={{ color: "#7a9a7a" }}>
              {t.realTimeQueueStatus?.replace("{type}", type)}
            </p>

            {/* Delay warning banner */}
            {delayMins > 5 && (
              <div className="flex items-center gap-2 text-xs font-semibold px-3 py-2 rounded-xl mb-4" style={{ background: "rgba(200,60,40,0.10)", color: "#c04040", border: "1px solid rgba(200,80,60,0.2)" }}>
                <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                {t.doctorRunningLate?.replace("{n}", Math.round(delayMins))}
              </div>
            )}

          <div className="grid grid-cols-12 text-[11px] font-bold uppercase tracking-widest px-2 mb-2" style={{ color: "#9ab09a" }}>
            <span className="col-span-1">#</span>
            <span className="col-span-4">{langLabels.colName}</span>
            <span className="col-span-2">{langLabels.colStatus}</span>
            <span className="col-span-5">{langLabels.colExpected}</span>
          </div>

          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {queuePatients.length === 0 ? (
              <div className="text-center py-14" style={{ color: "#9ab09a" }}>
                <svg className="w-10 h-10 mx-auto mb-3 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <p className="text-sm font-medium">{langLabels.noPatients}</p>
              </div>
            ) : (
              queuePatients.map((patient, idx) => (
                <QueueRow key={patient.id} patient={patient} position={idx + 1} estData={estimations.get(patient.id)} delayMins={delayMins} lang={lang} t={t} />
              ))
            )}
          </div>
        </GlassCard>
      </div>

      {/* ── RIGHT: VERTICAL STATS ── */}
      <div className="flex flex-col gap-3">
        <StatCard icon={<DoctorIcon color={type === 'orthopedic' ? '#4f46e5' : '#2563eb'} />} label={langLabels.currentlyConsulting} value={consultingPatient ? (consultingPatient.patientName?.split(" ")[0] || "Patient") : "—"} valueColor={type === 'orthopedic' ? '#4f46e5' : '#2563eb'} sub={consultingPatient ? `1 ${langLabels.patient}` : langLabels.noActiveSession} />
        <StatCard icon={<PeopleIcon color="#7b4fa6" />} label={langLabels.opdWaiting} value={waitingCount} valueColor="#7b4fa6" sub={waitingCount === 1 ? `1 ${langLabels.patient}` : `${waitingCount} ${langLabels.patients}`} />
        <StatCard icon={<ClockIcon color="#b85c00" />} label={langLabels.avgWaitTime} value={`~${avgMinutes} ${t.min}`} valueColor="#b85c00" sub={hasData ? langLabels.basedOn(sampleSize) : langLabels.usingDefault} />
        <StatCard icon={<BellIcon color="#c0392b" />} label={langLabels.emergencyCases} value={emergencyCount} valueColor="#c0392b" />
      </div>
    </div>
  );
}

function QueueRow({ patient, position, estData, delayMins, lang, t }) {
  const isConsulting = patient.status === "in_consultation";
  const isEmergency = patient.priority === "emergency";
  const isOnline = patient.type === "online";
  const estLabel = formatEstTime(estData);
  const waitMins = estData?.waitMins ?? null;
  const nowLabel = lang === "hi" ? "अभी" : lang === "mr" ? "आता" : "Now";
  const onlineLabel = t?.online || "Online";
  const offlineLabel = t?.offline || "Offline";
  const emergencyLabel = t?.emergency || "EMERGENCY";
  const consultNowLabel = lang === "hi" ? "परामर्श अभी" : lang === "mr" ? "सल्लामसलत आता" : "Consultation Now";
  const consultAtLabel = lang === "hi" ? `${estLabel} पर` : lang === "mr" ? `${estLabel} ला` : `At ${estLabel}`;
  const waitLabel = waitMins !== null && !isConsulting ? (waitMins <= 0 ? t.lessThanOneMinWait : t.minWait?.replace("{n}", Math.round(waitMins))) : null;

  return (
    <div className="grid grid-cols-12 items-center rounded-xl px-3 py-2.5 text-sm transition-all" style={{ background: isConsulting ? "rgba(220,240,255,0.28)" : isEmergency ? "rgba(255,220,220,0.28)" : "rgba(255,255,255,0.22)", border: isConsulting ? "1px solid rgba(100,160,220,0.3)" : isEmergency ? "1px solid rgba(200,80,80,0.25)" : "1px solid rgba(180,200,180,0.25)", backdropFilter: "blur(6px)" }}>
      <div className="col-span-1 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white" style={{ background: isConsulting ? "#4a90c4" : isEmergency ? "#c04040" : "#7aaa7a" }}>
          {isConsulting ? <span className="w-2 h-2 rounded-full bg-white animate-pulse" /> : <span>{position}</span>}
        </div>
      </div>
      <div className="col-span-4 pl-2">
        <p className="font-semibold truncate" style={{ color: "#2d4a2d", fontSize: "13px" }}>{patient.patientName || "Patient"}</p>
        <p className="text-[11px]" style={{ color: "#8aaa8a" }}>{isEmergency ? `⚠ ${emergencyLabel}` : isOnline ? t.onlineBooking : t.walkinOffline}</p>
      </div>
      <div className="col-span-3">
        {isConsulting ? <span className="text-[11px] font-bold px-2 py-1 rounded-full" style={{ background: "rgba(180,60,60,0.15)", color: "#c04040" }}>{nowLabel}</span> : isOnline ? <span className="text-[11px] font-semibold px-2 py-1 rounded-full" style={{ background: "rgba(180,200,180,0.3)", color: "#4a7a4a" }}>{onlineLabel}</span> : <span className="text-[11px] font-semibold px-2 py-1 rounded-full" style={{ background: "rgba(180,180,180,0.25)", color: "#6a6a6a" }}>{offlineLabel}</span>}
      </div>
      <div className="col-span-4 flex flex-col gap-0.5">
        <span className="text-[12px] font-semibold px-3 py-1 rounded-full" style={{ background: isConsulting ? "rgba(200,100,40,0.12)" : "rgba(80,160,80,0.15)", color: isConsulting ? "#c87820" : "#2a6a2a" }}>{isConsulting ? consultNowLabel : consultAtLabel}</span>
        {waitLabel && <span className="text-[10px] pl-3" style={{ color: "#9aaa8a" }}>{waitLabel}</span>}
        {!isConsulting && delayMins > 2 && <span className="text-[10px] pl-3" style={{ color: "#c04040" }}>{t.delayMins?.replace("{n}", Math.round(delayMins))}</span>}
      </div>
    </div>
  );
}

function GlassCard({ children, className = "" }) {
  return (
    <div className={`rounded-2xl ${className}`} style={{ background: "rgba(255,252,248,0.42)", backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)", border: "1px solid rgba(200,220,200,0.35)", boxShadow: "0 4px 24px rgba(60,80,60,0.07)" }}>{children}</div>
  );
}

function StatCard({ icon, label, value, valueColor, sub }) {
  return (
    <GlassCard className="px-4 py-3 flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "rgba(200,220,200,0.3)" }}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xs font-medium" style={{ color: "#7a9a7a" }}>{label}</p>
        <p className="text-xl font-extrabold leading-tight truncate" style={{ color: valueColor }}>{value}</p>
        {sub && <p className="text-[10px] leading-snug" style={{ color: "#a0b8a0" }}>{sub}</p>}
      </div>
    </GlassCard>
  );
}

function ServiceCard({ iconBg, iconColor, icon, title, desc }) {
  return (
    <GlassCard className="p-6 text-center hover:shadow-md transition-shadow">
      <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3" style={{ background: iconBg }}>
        <svg className="w-7 h-7" style={{ color: iconColor }} fill="none" viewBox="0 0 24 24" stroke="currentColor">{icon}</svg>
      </div>
      <h4 className="text-sm font-bold mb-1" style={{ color: "#2d4a2d" }}>{title}</h4>
      <p className="text-xs" style={{ color: "#7a9a7a" }}>{desc}</p>
    </GlassCard>
  );
}

function BedIcon() { return <svg className="w-5 h-5" style={{ color: "#3a7a3a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 6h18M3 14h18M3 18h18" /></svg>; }
function DoctorIcon({ color = "#2a5a8a" }) { return <svg className="w-5 h-5" style={{ color }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>; }
function ClockIcon({ color = "#b85c00" }) { return <svg className="w-5 h-5" style={{ color }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>; }
function BellIcon({ color = "#c0392b" }) { return <svg className="w-5 h-5" style={{ color }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>; }
function PeopleIcon({ color = "#7b4fa6" }) { return <svg className="w-5 h-5" style={{ color }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg>; }
