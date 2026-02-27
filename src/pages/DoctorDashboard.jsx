import { useEffect, useState } from "react";
import { db } from "../firebase";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  updateDoc,
  addDoc,
  serverTimestamp,
  getDocs,
  limit,
} from "firebase/firestore";
import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";
import PrescriptionModal from "../components/PrescriptionModal";
import { useQueueEngine, formatEstTime } from "../hooks/useQueueEngine";

export default function DoctorDashboard() {
  const ANNOUNCE_URL =
    import.meta.env.VITE_OPD_ANNOUNCE_URL || "http://127.0.0.1:8002/announce-next";
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();

  const [beds, setBeds] = useState({ available: 0, occupied: 0, cleaning: 0 });
  const [showPrescription, setShowPrescription] = useState(false);
  const [actionLoading, setActionLoading] = useState(null);
  const [savedBanner, setSavedBanner] = useState(null);
  const [announceBanner, setAnnounceBanner] = useState(null);
  const [showHistorySidebar, setShowHistorySidebar] = useState(false);

  const {
    queue,
    consulting: current,
    estimations,
    metrics,
    avgMinutes,
    elapsedMins,
    remainingMins,
    delayMins,
  } = useQueueEngine({ todayOnly: true, assignedDoctorType: profile?.doctorType || "general" });

  useEffect(() => {
    return onSnapshot(collection(db, "beds"), (snap) => {
      const counts = { available: 0, occupied: 0, cleaning: 0 };
      snap.forEach((d) => {
        const s = d.data().status;
        if (s in counts) counts[s]++;
      });
      setBeds(counts);
    });
  }, []);

  const emergencyCount = metrics.emergencyCount;
  const opdWaiting = metrics.waitingCount + metrics.inConsultationCount;

  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (!current) {
      setHistory([]);
      setShowHistorySidebar(false);
      return;
    }
    setLoadingHistory(true);
    const q = current.patientId
      ? query(collection(db, "patient_history"), where("patientId", "==", current.patientId))
      : query(collection(db, "patient_history"), where("patientPhone", "==", current.phone));

    const unsub = onSnapshot(q, (snap) => {
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setHistory(docs.sort((a, b) => (b.visitDate?.seconds || 0) - (a.visitDate?.seconds || 0)));
      setLoadingHistory(false);
    });
    return () => unsub();
  }, [current]);

  async function announceNextPatient(appt) {
    if (!appt) return;
    const payload = {
      full_name: appt.patientName || "Patient",
      token: appt.tokenNumber || null,
      language: "hindi",
      doctor_type: profile?.doctorType || appt.assignedDoctorType || "general",
      priority: appt.priority === "emergency" ? "emergency" : "normal",
      emergency: appt.priority === "emergency",
      opd_room: (profile?.doctorType || appt.assignedDoctorType || "general") === "orthopedic" ? "Room 2" : "Room 1",
    };

    const res = await fetch(ANNOUNCE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Announcement failed (${res.status}): ${text}`);
    }

    const data = await res.json();
    setAnnounceBanner({
      ok: true,
      message: data?.message || "Announcement sent.",
    });
    setTimeout(() => setAnnounceBanner(null), 3000);
  }

  async function handleIN() {
    if (current || queue.length === 0) return;
    setActionLoading("in");
    try {
      const nextPatient = queue[0];
      try {
        await announceNextPatient(nextPatient);
      } catch (e) {
        console.error(e);
        setAnnounceBanner({
          ok: false,
          message: "Announcement service not reachable. Started consultation anyway.",
        });
        setTimeout(() => setAnnounceBanner(null), 3500);
      }

      await updateDoc(doc(db, "appointments", nextPatient.id), {
        status: "in_consultation",
        consultationStartTime: serverTimestamp(),
      });
    } finally {
      setActionLoading(null);
    }
  }

  async function handleOutOPD() {
    if (!current) return;
    setActionLoading("out_opd");
    const endTime = new Date();
    const startTime = current.consultationStartTime?.toDate?.();
    const durationMinutes = startTime
      ? Math.max(0, Math.round((endTime - startTime) / 60000))
      : null;
    await updateDoc(doc(db, "appointments", current.id), {
      status: "completed",
      consultationEndTime: serverTimestamp(),
      ...(durationMinutes !== null ? { consultationDuration: durationMinutes } : {}),
    });
    setActionLoading(null);
  }

  async function handleOutAdmit() {
    if (!current) return;
    setActionLoading("out_admit");
    const endTime = new Date();
    const startTime = current.consultationStartTime?.toDate?.();
    const durationMinutes = startTime
      ? Math.max(0, Math.round((endTime - startTime) / 60000))
      : null;
    const bedSnap = await getDocs(
      query(collection(db, "beds"), where("status", "==", "available"), limit(1))
    );
    if (!bedSnap.empty) {
      await updateDoc(doc(db, "beds", bedSnap.docs[0].id), {
        status: "occupied",
        patientId: current.patientId || null,
        patientName: current.patientName,
        assignedAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, "appointments", current.id), {
      status: "admitted",
      bedId: bedSnap.empty ? null : bedSnap.docs[0].id,
      consultationEndTime: serverTimestamp(),
      ...(durationMinutes !== null ? { consultationDuration: durationMinutes } : {}),
    });
    setActionLoading(null);
  }

  async function handlePrescriptionSaved(prescriptionId, followUp, rxData) {
    if (!current) return;
    const apptUpdate = { prescriptionId };
    if (followUp.required && followUp.date && followUp.slot) {
      apptUpdate.followUpDate = followUp.date;
      apptUpdate.followUpSlot = followUp.slot;
    }
    await updateDoc(doc(db, "appointments", current.id), apptUpdate);
    if (followUp.required && followUp.date && followUp.slot) {
      await addDoc(collection(db, "appointments"), {
        patientId: current.patientId || null,
        patientName: current.patientName,
        age: current.age || null,
        gender: current.gender || null,
        phone: current.phone || null,
        address: current.address || "",
        symptoms: current.symptoms || [],
        specialtyCategory: current.specialtyCategory || "medical",
        assignedDoctorType: current.assignedDoctorType || "general",
        type: current.patientId ? "online" : "offline",
        priority: "normal",
        status: "SCHEDULED",
        opdDate: followUp.date,
        slotTime: followUp.slot,
        followUpFor: current.id,
        doctorId: user.uid,
        createdAt: serverTimestamp(),
      });
    }
    setSavedBanner({ patientType: followUp.patientType || current.type, name: current.patientName });
    setTimeout(() => setSavedBanner(null), 5000);
    setShowPrescription(false);
  }

  async function handleReassign() {
    if (!current) return;
    const targetType = current.assignedDoctorType === "orthopedic" ? "general" : "orthopedic";
    const targetCategory = targetType === "orthopedic" ? "orthopedic" : "medical";
    
    setActionLoading("reassign");
    try {
      await updateDoc(doc(db, "appointments", current.id), {
        assignedDoctorType: targetType,
        specialtyCategory: targetCategory,
        status: "waiting", // Move back to queue of other doctor
        consultationStartTime: null,
        reassignedAt: serverTimestamp(),
        reassignedBy: user.uid,
      });
      // Log event
      await addDoc(collection(db, "audit_logs"), {
        action: "PATIENT_REASSIGNED",
        appointmentId: current.id,
        from: current.assignedDoctorType,
        to: targetType,
        timestamp: serverTimestamp(),
      });
    } catch (e) {
      console.error(e);
    }
    setActionLoading(null);
  }


  return (
    <div className="leaf-bg min-h-screen relative overflow-x-hidden">

      {/* ── Top Bar ── */}
      <header style={{
        background: "rgba(255,252,248,0.78)",
        backdropFilter: "blur(18px)",
        WebkitBackdropFilter: "blur(18px)",
        borderBottom: "1px solid rgba(45,122,90,0.18)",
        boxShadow: "0 2px 16px rgba(45,122,90,0.08)",
      }} className="px-8 py-3.5 flex justify-between items-center sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: "linear-gradient(135deg,#2d7a5a,#3a9a6e)" }}>
            {/* Hospital cross icon */}
            <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2}
                d="M12 2v4m0 12v4M2 12h4m12 0h4M4.929 4.929l2.828 2.828m8.485 8.485l2.828 2.828M4.929 19.071l2.828-2.828m8.485-8.485l2.828-2.828" />
            </svg>
          </div>
          <div>
            <span className="text-base font-bold" style={{ color: "#1a3d2b" }}>City Hospital</span>
            <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: "rgba(45,122,90,0.12)", color: "#2d7a5a" }}>
              Doctor Portal
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Doctor avatar + name */}
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl" style={{ background: "rgba(45,122,90,0.08)", border: "1px solid rgba(45,122,90,0.15)" }}>
            <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-bold" style={{ background: "linear-gradient(135deg,#2d7a5a,#3a9a6e)" }}>
              {(profile?.name || "D")[0].toUpperCase()}
            </div>
              <div className="text-right">
                <p className="text-sm font-semibold leading-tight" style={{ color: "#1a3d2b" }}>Dr. {profile?.name || "Doctor"}</p>
                <p className="text-[10px] leading-tight" style={{ color: "#5a8a70" }}>
                  {profile?.doctorType === "orthopedic" ? "Orthopedic Specialist" : "General Physician"} · OPD
                </p>
              </div>

          </div>
          <button
            onClick={() => { logout(); navigate("/"); }}
            className="text-sm font-semibold px-3 py-1.5 rounded-xl transition-all"
            style={{ background: "rgba(239,68,68,0.08)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.20)" }}
            onMouseEnter={e => e.currentTarget.style.background = "rgba(239,68,68,0.15)"}
            onMouseLeave={e => e.currentTarget.style.background = "rgba(239,68,68,0.08)"}
          >
            Logout
          </button>
        </div>
      </header>

      {/* ── Live Stats Bar ── */}
      <div style={{
        background: "rgba(45,122,90,0.82)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
      }} className="px-8 py-2.5 flex items-center gap-8">
        {/* LIVE dot */}
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-green-300 animate-pulse" />
          <span className="text-[11px] font-bold tracking-widest text-green-200 uppercase">Live</span>
        </div>
        <StatPill
          icon={<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg>}
          label="OPD Waiting" value={opdWaiting} valueColor="text-white"
        />
        <StatPill
          icon={<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>}
          label="Emergency" value={emergencyCount} valueColor={emergencyCount > 0 ? "text-red-300" : "text-white"}
        />
        <StatPill
          icon={<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>}
          label="Available Beds" value={beds.available} valueColor="text-green-300"
        />
        <StatPill
          icon={<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>}
          label="Avg. Consult" value={`${avgMinutes} min`} valueColor="text-amber-300"
        />
      </div>

      {/* ── Prescription saved banner ── */}
      {savedBanner && (
        <div className="mx-6 mt-4 rounded-2xl px-5 py-3 flex items-center gap-3 text-sm font-semibold"
          style={{
            background: savedBanner.patientType === "online" ? "rgba(220,252,231,0.70)" : "rgba(254,243,199,0.70)",
            border: `1px solid ${savedBanner.patientType === "online" ? "rgba(34,197,94,0.35)" : "rgba(245,158,11,0.35)"}`,
            backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
            color: savedBanner.patientType === "online" ? "#166534" : "#92400e",
            boxShadow: "0 4px 16px rgba(0,0,0,0.06)",
          }}>
          <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
          {savedBanner.patientType === "online" ? (
            <span>Prescription saved &amp; <strong>automatically delivered</strong> to {savedBanner.name}'s patient dashboard.</span>
          ) : (
            <span>Prescription saved. Patient is <strong>offline</strong> — use Print / Download PDF from prescription view.</span>
          )}
          <button onClick={() => setSavedBanner(null)} className="ml-auto opacity-60 hover:opacity-100">✕</button>
        </div>
      )}

      {announceBanner && (
        <div className="mx-6 mt-4 rounded-2xl px-5 py-3 flex items-center gap-3 text-sm font-semibold"
          style={{
            background: announceBanner.ok ? "rgba(220,252,231,0.70)" : "rgba(254,226,226,0.70)",
            border: `1px solid ${announceBanner.ok ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)"}`,
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            color: announceBanner.ok ? "#166534" : "#991b1b",
          }}>
          <span>{announceBanner.message}</span>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-6 py-5 space-y-5">

        {/* ── Main Grid ── */}
        <div className="grid grid-cols-12 gap-5">

          {/* ── Queue Panel ── */}
          <div className="col-span-4 rounded-2xl overflow-hidden flex flex-col" style={{
              background: "rgba(255,255,255,0.22)",
              backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)",
              border: "1px solid rgba(45,122,90,0.18)",
              boxShadow: "0 4px 24px rgba(45,122,90,0.08)",
            }}>
            {/* Panel header */}
            <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(45,122,90,0.12)" }}>
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <h2 className="font-bold text-sm" style={{ color: "#1a3d2b" }}>OPD Queue</h2>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: "rgba(45,122,90,0.10)", color: "#2d7a5a" }}>
                {queue.length} waiting
              </span>
            </div>

            {/* In-consultation strip */}
            {current && (
              <div className="mx-4 mt-4 rounded-xl p-3 flex items-center gap-3" style={{
                background: "rgba(45,122,90,0.10)",
                border: "1px solid rgba(45,122,90,0.22)",
              }}>
                <span className="w-2 h-2 rounded-full animate-pulse flex-shrink-0" style={{ background: "#2d7a5a" }} />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "#2d7a5a" }}>In Consultation</p>
                  <p className="text-sm font-bold truncate" style={{ color: "#1a3d2b" }}>{current.patientName}</p>
                </div>
                {current.priority === "emergency" && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-600 uppercase">EMG</span>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {queue.length === 0 ? (
                <div className="text-center py-10 text-sm" style={{ color: "#5a8a70" }}>No patients in queue</div>
              ) : (
                queue.map((appt, idx) => (
                  <QueueItem
                    key={appt.id}
                    appt={appt}
                    position={idx + 1}
                    etaMinutes={estimations.get(appt.id)?.waitMins ?? null}
                  />
                ))
              )}
            </div>
          </div>

          {/* ── Right Column ── */}
          <div className="col-span-8 space-y-5">

            {/* Current Patient Card */}
              <div className="rounded-2xl p-6" style={{
                background: "rgba(255,255,255,0.22)",
                backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)",
                border: "1px solid rgba(45,122,90,0.18)",
                boxShadow: "0 4px 24px rgba(45,122,90,0.08)",
              }}>
              <div className="flex items-center justify-between mb-5">
                <h2 className="font-bold text-sm flex items-center gap-2" style={{ color: "#1a3d2b" }}>
                  <span className="w-2 h-2 rounded-full inline-block" style={{ background: current ? "#2d7a5a" : "#d1d5db", boxShadow: current ? "0 0 6px rgba(45,122,90,0.5)" : "none" }} />
                  Current Patient
                </h2>
                {current && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleReassign}
                      disabled={actionLoading === "reassign"}
                      className="text-[11px] font-bold px-3 py-1 rounded-full flex items-center gap-1.5 transition-all hover:scale-105"
                      style={{ background: "rgba(239,68,68,0.10)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.3)" }}
                    >
                      {actionLoading === "reassign" ? "..." : "Reassign Specialty"}
                    </button>
                    <button
                      onClick={() => setShowHistorySidebar(true)}
                      className="text-[11px] font-bold px-3 py-1 rounded-full flex items-center gap-1.5 transition-all hover:scale-105"
                      style={{ background: "rgba(45,122,90,0.15)", color: "#1a3d2b", border: "1px solid rgba(45,122,90,0.3)" }}
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      Medical History
                    </button>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full" style={
                      current.priority === "emergency"
                        ? { background: "rgba(239,68,68,0.10)", color: "#dc2626" }
                        : { background: "rgba(45,122,90,0.10)", color: "#2d7a5a" }
                    }>
                      {current.priority === "emergency" ? "EMERGENCY" : "NORMAL"}
                    </span>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full" style={
                      current.type === "online"
                        ? { background: "rgba(59,130,246,0.10)", color: "#2563eb" }
                        : { background: "rgba(107,114,128,0.10)", color: "#6b7280" }
                    }>
                      {current.type === "online" ? "Online" : "Offline"}
                    </span>
                  </div>
                )}
              </div>

              {current ? (
                <div className="grid grid-cols-2 gap-x-10 gap-y-4">
                  <Detail label="Patient Name" value={current.patientName} large />
                  <Detail label="Token / Slot" value={current.slotTime || "—"} />
                  <Detail label="Age" value={current.age ? `${current.age} yrs` : "—"} />
                  <Detail label="Gender" value={current.gender || "—"} />
                  <Detail label="Phone" value={current.phone || "—"} />
                  <Detail label="Date" value={current.opdDate || "—"} />
                  <div className="col-span-2">
                    <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "#5a8a70" }}>Symptoms</p>
                    <div className="flex flex-wrap gap-2">
                      {(current.symptoms || []).length === 0 ? (
                        <span className="text-sm" style={{ color: "#9ca3af" }}>None reported</span>
                      ) : (
                        (current.symptoms || []).map((s) => (
                          <span key={s} className="text-xs font-semibold px-2.5 py-1 rounded-full" style={
                            s === "Accident" || s === "Bleeding"
                              ? { background: "rgba(239,68,68,0.10)", color: "#dc2626" }
                              : { background: "rgba(45,122,90,0.10)", color: "#2d7a5a" }
                          }>{s}</span>
                        ))
                      )}
                    </div>
                  </div>
                  {current.address && (
                    <div className="col-span-2"><Detail label="Address" value={current.address} /></div>
                  )}
                  {/* Timer bar */}
                  <div className="col-span-2 flex items-center gap-4 mt-1 p-3 rounded-xl" style={{ background: "rgba(45,122,90,0.06)", border: "1px solid rgba(45,122,90,0.12)" }}>
                    <div className="text-center">
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-0.5" style={{ color: "#5a8a70" }}>Elapsed</p>
                      <p className="text-lg font-extrabold" style={{ color: elapsedMins > avgMinutes ? "#dc2626" : "#2d7a5a" }}>
                        {Math.round(elapsedMins)} min
                      </p>
                    </div>
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(45,122,90,0.12)" }}>
                      <div className="h-full rounded-full transition-all" style={{
                        width: `${Math.min(100, (elapsedMins / Math.max(avgMinutes, 1)) * 100)}%`,
                        background: elapsedMins > avgMinutes ? "#ef4444" : "linear-gradient(90deg,#2d7a5a,#4ade80)",
                      }} />
                    </div>
                    <div className="text-center">
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-0.5" style={{ color: "#5a8a70" }}>
                        {elapsedMins > avgMinutes ? "Delay" : "Remaining"}
                      </p>
                      <p className="text-lg font-extrabold" style={{ color: elapsedMins > avgMinutes ? "#dc2626" : "#2d7a5a" }}>
                        {elapsedMins > avgMinutes ? `+${Math.round(delayMins)} min` : `${Math.round(remainingMins)} min`}
                      </p>
                    </div>
                    <div className="text-center">
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-0.5" style={{ color: "#5a8a70" }}>Avg</p>
                      <p className="text-lg font-extrabold" style={{ color: "#4b7a62" }}>{avgMinutes} min</p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-3" style={{ background: "rgba(45,122,90,0.08)" }}>
                    <svg className="w-8 h-8" style={{ color: "#5a8a70" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                        d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                  </div>
                  <p className="font-semibold" style={{ color: "#4b7a62" }}>No patient in consultation</p>
                  <p className="text-sm mt-1" style={{ color: "#5a8a70" }}>
                    {queue.length > 0 ? "Click IN to start with next patient" : "Queue is empty"}
                  </p>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-4 gap-4">
              <ActionButton label="IN" sublabel="Start Consultation"
                gradient="linear-gradient(135deg,#2d7a5a,#3a9a6e)"
                glowColor="rgba(45,122,90,0.35)"
                disabled={!!current || queue.length === 0} loading={actionLoading === "in"}
                onClick={handleIN}
                icon={<svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>}
              />

              <ActionButton label="Prescription" sublabel="Write & Save"
                gradient="linear-gradient(135deg,#4f46e5,#7c3aed)"
                glowColor="rgba(99,102,241,0.30)"
                disabled={!current} onClick={() => setShowPrescription(true)}
                icon={<svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>}
              />

              <ActionButton label="OUT – OPD" sublabel="Consultation Done"
                gradient="linear-gradient(135deg,#0d9488,#14b8a6)"
                glowColor="rgba(13,148,136,0.30)"
                disabled={!current} loading={actionLoading === "out_opd"} onClick={handleOutOPD}
                icon={<svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>}
              />

              <ActionButton label="OUT – ADMIT" sublabel="Admit Patient"
                gradient="linear-gradient(135deg,#b45309,#d97706)"
                glowColor="rgba(180,83,9,0.25)"
                disabled={!current} loading={actionLoading === "out_admit"} onClick={handleOutAdmit}
                icon={<svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                </svg>}
              />
            </div>

            {/* Bed status row */}
              <div className="rounded-2xl px-6 py-4 flex items-center gap-8" style={{
                background: "rgba(255,255,255,0.22)",
                backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)",
                border: "1px solid rgba(45,122,90,0.15)",
                boxShadow: "0 4px 16px rgba(45,122,90,0.06)",
              }}>
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                </svg>
                <p className="text-xs font-bold uppercase tracking-widest" style={{ color: "#5a8a70" }}>Bed Status</p>
              </div>
              <BedBadge label="Available" count={beds.available} bg="rgba(45,122,90,0.10)" color="#2d7a5a" />
              <BedBadge label="Occupied" count={beds.occupied} bg="rgba(239,68,68,0.10)" color="#dc2626" />
              <BedBadge label="Cleaning" count={beds.cleaning} bg="rgba(245,158,11,0.10)" color="#d97706" />
            </div>

          </div>
        </div>
      </div>

      {/* ── Medical History Sidebar ── */}
      <div className={`fixed inset-y-0 right-0 w-[420px] z-50 transition-all duration-300 transform ${showHistorySidebar ? 'translate-x-0' : 'translate-x-full'}`}
        style={{
          background: "rgba(245,252,247,0.95)",
          backdropFilter: "blur(32px)",
          WebkitBackdropFilter: "blur(32px)",
          borderLeft: "1px solid rgba(45,122,90,0.18)",
          boxShadow: "-16px 0 48px rgba(30,60,40,0.15)",
        }}>
        <div className="h-full flex flex-col">
          <div className="px-6 py-5 flex items-center justify-between border-bottom" style={{ borderBottom: "1px solid rgba(45,122,90,0.14)" }}>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: "rgba(45,122,90,0.12)", border: "1px solid rgba(45,122,90,0.22)" }}>
                <svg className="w-5 h-5" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h2 className="font-bold text-lg" style={{ color: "#1a3d2b" }}>Medical History</h2>
            </div>
            <button onClick={() => setShowHistorySidebar(false)} className="p-2 rounded-xl transition-all hover:bg-black/5">
              <svg className="w-5 h-5" style={{ color: "#5a8a70" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {loadingHistory ? (
                <div className="flex flex-col items-center justify-center py-12 opacity-50">
                  <svg className="w-8 h-8 animate-spin mb-3" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                  <p className="text-sm font-medium">Fetching records...</p>
                </div>
              ) : history.length === 0 ? (
                <div className="text-center py-12 opacity-60">
                  <p className="text-sm">No past medical history found.</p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Last Visit Summary Highlight */}
                  <div className="p-4 rounded-2xl bg-teal-600 text-white shadow-lg shadow-teal-900/10">
                    <p className="text-[10px] font-bold uppercase tracking-widest opacity-80 mb-2">Last Visit Summary</p>
                    <div className="space-y-1">
                      <p className="text-sm font-bold truncate">Disease: {history[0].diagnosis}</p>
                      <p className="text-[11px] opacity-90">
                        Date: {history[0].visitDate?.toDate?.().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) || 'Recent'}
                      </p>
                      <p className="text-[11px] opacity-90">
                        Slot: {history[0].appointmentTime || 'Walk-in'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 border-b border-black/5 pb-1">Historical Timeline</p>
                    {history.map((record, idx) => (
                      <HistoryCard key={record.id} record={record} isLast={idx === history.length - 1} />
                    ))}
                  </div>
                </div>
              )}
            </div>

        </div>
      </div>

      {showPrescription && current && (
        <PrescriptionModal
          patient={current}
          doctorId={user?.uid}
          doctorName={profile?.name || "Doctor"}
          onClose={() => setShowPrescription(false)}
          onSaved={handlePrescriptionSaved}
        />
      )}
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function HistoryCard({ record }) {
  const [expanded, setExpanded] = useState(false);
  const dateStr = record.visitDate?.toDate?.() 
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(record.visitDate.toDate())
    : "Recent";

  return (
    <div className="relative pl-6 border-l-2" style={{ borderColor: expanded ? "rgba(45,122,90,0.4)" : "rgba(45,122,90,0.15)" }}>
      {/* Timeline Dot */}
      <div className="absolute -left-[7px] top-1 w-3 h-3 rounded-full border-2 bg-white transition-all" 
        style={{ borderColor: expanded ? "#2d7a5a" : "rgba(45,122,90,0.3)" }} />
      
      <div className="rounded-2xl overflow-hidden transition-all duration-300" 
        style={{ 
          background: expanded ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.4)",
          border: expanded ? "1px solid rgba(45,122,90,0.25)" : "1px solid rgba(45,122,90,0.1)",
          boxShadow: expanded ? "0 8px 24px rgba(45,122,90,0.08)" : "none"
        }}>
        <button onClick={() => setExpanded(!expanded)} className="w-full text-left px-4 py-3.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold tracking-wider opacity-60 uppercase">{dateStr}</span>
            <svg className={`w-4 h-4 transition-transform duration-300 ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
          <p className="font-bold text-[15px]" style={{ color: "#1a3d2b" }}>{record.diagnosis}</p>
          <p className="text-[11px] font-medium opacity-60">Dr. {record.doctorName}</p>
        </button>

        {expanded && (
          <div className="px-4 pb-4 space-y-3 animate-fadeIn">
            <div className="pt-3 border-t border-dashed border-black/5">
              <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "#5a8a70" }}>Medicines</p>
              <div className="space-y-1.5">
                {record.prescription?.map((med, i) => (
                  <div key={i} className="text-xs p-2 rounded-lg bg-white/50 border border-black/5">
                    <p className="font-bold" style={{ color: "#1a3d2b" }}>{med.name} <span className="font-medium opacity-60">({med.dosage})</span></p>
                    <p className="text-[10px] mt-0.5 opacity-70">
                      {med.timing?.join(" + ")} · {med.intake === 'after_food' ? 'After Food' : 'Before Food'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
            {record.notes && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: "#5a8a70" }}>Clinical Notes</p>
                <p className="text-xs leading-relaxed italic opacity-80 bg-amber-50/50 p-2 rounded-lg">{record.notes}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatPill({ icon, label, value, valueColor }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-green-200 opacity-70">{icon}</span>
      <div>
        <span className="text-[10px] font-semibold uppercase tracking-widest text-green-200 opacity-70">{label} </span>
        <span className={`text-sm font-bold ${valueColor}`}>{value}</span>
      </div>
    </div>
  );
}

function QueueItem({ appt, position, etaMinutes }) {
  const isEmergency = appt.priority === "emergency";
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl" style={{
      background: isEmergency ? "rgba(239,68,68,0.08)" : "rgba(45,122,90,0.06)",
      border: `1px solid ${isEmergency ? "rgba(239,68,68,0.20)" : "rgba(45,122,90,0.14)"}`,
    }}>
      <span className="w-7 h-7 flex-shrink-0 rounded-full flex items-center justify-center text-xs font-bold text-white" style={{
        background: isEmergency ? "#ef4444" : "linear-gradient(135deg,#2d7a5a,#3a9a6e)",
      }}>{position}</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate" style={{ color: "#1a3d2b" }}>{appt.patientName}</p>
        <p className="text-xs" style={{ color: "#5a8a70" }}>
          {appt.slotTime || "Walk-in"}
          {etaMinutes !== null ? ` · ETA ${etaMinutes} min` : " · ETA 0 min"}
        </p>
      </div>
      <div className="flex items-center gap-1 flex-shrink-0">
        {isEmergency && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-600 uppercase">EMG</span>
        )}
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase" style={
          appt.type === "online"
            ? { background: "rgba(59,130,246,0.10)", color: "#2563eb" }
            : { background: "rgba(107,114,128,0.10)", color: "#6b7280" }
        }>{appt.type === "online" ? "Online" : "Offline"}</span>
      </div>
    </div>
  );
}

function Detail({ label, value, large = false }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-widest mb-0.5" style={{ color: "#5a8a70" }}>{label}</p>
      <p className={`font-semibold ${large ? "text-xl" : "text-sm"}`} style={{ color: "#1a3d2b" }}>{value}</p>
    </div>
  );
}

function ActionButton({ label, sublabel, gradient, glowColor, disabled, loading, onClick, icon }) {
  return (
    <button onClick={onClick} disabled={disabled || loading}
      className="flex flex-col items-center justify-center gap-2 py-5 px-3 rounded-2xl text-white font-bold transition-all"
      style={{
        background: disabled ? "rgba(200,210,205,0.45)" : gradient,
        backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
        border: disabled ? "1px solid rgba(180,195,185,0.30)" : "1px solid rgba(255,255,255,0.25)",
        boxShadow: disabled ? "none" : `0 4px 18px ${glowColor}`,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      {loading ? (
        <svg className="w-6 h-6 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      ) : icon}
      <div className="text-center">
        <p className="text-sm font-bold leading-tight">{label}</p>
        <p className="text-[10px] font-normal opacity-80 leading-tight mt-0.5">{sublabel}</p>
      </div>
    </button>
  );
}

function BedBadge({ label, count, bg, color }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xl font-extrabold" style={{ color }}>{count}</span>
      <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: bg, color }}>{label}</span>
    </div>
  );
}
