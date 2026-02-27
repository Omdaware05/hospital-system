import { useEffect, useState } from "react";
import { db } from "../firebase";
import AmbulanceTracker from "../components/AmbulanceTracker";
import {
  collection, query, where, onSnapshot, doc, updateDoc,
  addDoc, serverTimestamp, orderBy, getDocs, deleteDoc,
} from "firebase/firestore";
import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";
import { useQueueEngine } from "../hooks/useQueueEngine";

const SYMPTOM_OPTIONS = [
  "Fever", "Cough", "Cold", "Headache", "Stomach Pain", "BP / Sugar", "Child cases",
  "Accident", "Bleeding", "Bone Fracture", "Injury", "Sprain", "Trauma", "Other"
];
const EMERGENCY_SYMPTOMS = ["Accident", "Bleeding", "Trauma", "Bone Fracture"];
const ORTHO_SYMPTOMS = ["Accident", "Bone Fracture", "Injury", "Sprain", "Trauma"];

function getSpecialty(symptoms) {
  const isOrtho = symptoms.some(s => ORTHO_SYMPTOMS.includes(s));
  return {
    category: isOrtho ? "orthopedic" : "medical",
    doctorType: isOrtho ? "orthopedic" : "general"
  };
}
const GRACE_MINUTES = 15; // no-show grace period

function stayDays(admittedAt) {
  if (!admittedAt) return 0;
  const ms = Date.now() - (admittedAt.seconds ? admittedAt.seconds * 1000 : new Date(admittedAt).getTime());
  return Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
}

function isNoShow(appt) {
  if (appt.priority === "emergency") return false;
  if (!appt.slotTime || appt.slotTime === "Walk-in") return false;
  if (appt.status !== "waiting") return false;
  try {
    const today = new Date();
    const [time, meridiem] = appt.slotTime.split(" ");
    let [h, m] = time.split(":").map(Number);
    if (meridiem === "PM" && h !== 12) h += 12;
    if (meridiem === "AM" && h === 12) h = 0;
    const slot = new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m);
    slot.setMinutes(slot.getMinutes() + GRACE_MINUTES);
    return Date.now() > slot.getTime();
  } catch {
    return false;
  }
}

export default function AssistantDashboard() {
  const { profile, logout } = useAuth();
  const navigate = useNavigate();

  const [beds, setBeds] = useState([]);
  const [bedStats, setBedStats] = useState({ available: 0, occupied: 0, cleaning: 0 });
  const [activeTab, setActiveTab] = useState("queue");
  const [doctorView, setDoctorView] = useState("general"); // general or orthopedic

  const {
    queue,
    consulting: inConsultation,
    estimations,
    metrics,
    avgMinutes,
    remainingMins,
    delayMins,
  } = useQueueEngine({ todayOnly: true, assignedDoctorType: doctorView });

  const [admittedPatients, setAdmittedPatients] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);

  const [form, setForm] = useState({ name: "", age: "", gender: "Male", phone: "", address: "", symptoms: [] });
  const [formLoading, setFormLoading] = useState(false);
  const [formSuccess, setFormSuccess] = useState(false);
  const [formError, setFormError] = useState("");

  const [allocateTarget, setAllocateTarget] = useState(null);
  const [dischargeTarget, setDischargeTarget] = useState(null);
  const [dischargeLoading, setDischargeLoading] = useState(false);
  const [noShowTarget, setNoShowTarget] = useState(null);
  const [noShowLoading, setNoShowLoading] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [removeLoading, setRemoveLoading] = useState(false);

  const [addBedModal, setAddBedModal] = useState(false);
  const [addBedForm, setAddBedForm] = useState({ bedNumber: "", ward: "General", reservedFor: "general" });
  const [addBedLoading, setAddBedLoading] = useState(false);
  const [removeBedTarget, setRemoveBedTarget] = useState(null);
  const [removeBedLoading, setRemoveBedLoading] = useState(false);

  const [appearTarget, setAppearTarget] = useState(null);
  const [appearLoading, setAppearLoading] = useState(false);
  const [resetWaitLoading, setResetWaitLoading] = useState(false);

  // Patient Lookup State
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [lookupTarget, setLookupTarget] = useState(null);
    const [lookupHistory, setLookupHistory] = useState([]);
    const [lookupFuture, setLookupFuture] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);


  useEffect(() => onSnapshot(collection(db, "beds"), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    setBeds(list);
    const stats = { available: 0, occupied: 0, cleaning: 0 };
    list.forEach((b) => { if (b.status in stats) stats[b.status]++; });
    setBedStats(stats);
  }), []);

  useEffect(() => onSnapshot(
    query(collection(db, "appointments"), where("status", "==", "admitted")),
    (snap) => setAdmittedPatients(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  ), []);

  useEffect(() => onSnapshot(
    query(collection(db, "prescriptions"), orderBy("createdAt", "desc")),
    (snap) => setPrescriptions(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  ), []);

  // Search Logic
  useEffect(() => {
    if (activeTab !== "lookup" || searchQuery.length < 3) {
      setSearchResults([]);
      return;
    }
    const delayDebounce = setTimeout(async () => {
      setIsSearching(true);
      try {
        // Log PATIENT_LOOKUP audit
        await addDoc(collection(db, "audit_logs"), {
          action: "PATIENT_LOOKUP",
          query: searchQuery,
          assistantName: profile?.name || "Assistant",
          timestamp: serverTimestamp(),
        });

        // Search online users
        const usersSnap = await getDocs(query(collection(db, "users"), where("role", "==", "patient")));
        const users = usersSnap.docs.map(d => ({ id: d.id, ...d.data(), source: 'online' }));
        
        // Search offline appointments
        const apptsSnap = await getDocs(query(collection(db, "appointments"), where("type", "==", "offline")));
        const appts = [];
        const uniquePhones = new Set();
        apptsSnap.docs.forEach(d => {
          const data = d.data();
          if (data.phone && !uniquePhones.has(data.phone)) {
            uniquePhones.add(data.phone);
            appts.push({ id: d.id, ...data, source: 'offline' });
          }
        });

        const q = searchQuery.toLowerCase();
        const filtered = [...users, ...appts].filter(p => 
          (p.name?.toLowerCase().includes(q) || p.patientName?.toLowerCase().includes(q)) || 
          p.phone?.includes(q)
        ).slice(0, 10);

        setSearchResults(filtered);
      } catch (e) {
        console.error(e);
      }
      setIsSearching(false);
    }, 500);
    return () => clearTimeout(delayDebounce);
  }, [searchQuery, activeTab]);

    // Fetch History & Future Appointments for Lookup
    useEffect(() => {
      if (!lookupTarget) {
        setLookupHistory([]);
        setLookupFuture([]);
        return;
      }
      setLoadingHistory(true);
      const phone = lookupTarget.phone || lookupTarget.patientPhone;
      const patientId = lookupTarget.patientId || (lookupTarget.source === 'online' ? lookupTarget.id : null);
      
      let qHistory, qFuture;
      if (patientId) {
        qHistory = query(collection(db, "patient_history"), where("patientId", "==", patientId));
        qFuture = query(collection(db, "appointments"), where("patientId", "==", patientId), where("status", "==", "SCHEDULED"));
      } else {
        qHistory = query(collection(db, "patient_history"), where("patientPhone", "==", phone));
        qFuture = query(collection(db, "appointments"), where("phone", "==", phone), where("status", "==", "SCHEDULED"));
      }

      const unsubHistory = onSnapshot(qHistory, (snap) => {
        const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setLookupHistory(docs.sort((a, b) => (b.visitDate?.seconds || 0) - (a.visitDate?.seconds || 0)));
        setLoadingHistory(false);
      });

      const unsubFuture = onSnapshot(qFuture, (snap) => {
        const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setLookupFuture(docs.sort((a, b) => (a.opdDate || '').localeCompare(b.opdDate || '')));
      });

      return () => {
        unsubHistory();
        unsubFuture();
      };
    }, [lookupTarget]);

  const waitingQueue = queue.filter((p) => p.status === "waiting");
  const emergencyInQueue = waitingQueue.filter((a) => a.priority === "emergency");
  const emergencyAppeared = emergencyInQueue.some((a) => a.appeared === true);
  const noShowPatients = waitingQueue.filter(isNoShow);
  const emergencyBeds = beds.filter((b) => b.reservedFor === "emergency");
  const generalBeds = beds.filter((b) => b.reservedFor !== "emergency");
  const cleaningBeds = beds.filter((b) => b.status === "cleaning");
  const emergencyBedsAvailable = emergencyBeds.filter((b) => b.status === "available");
  const totalWaiting = metrics.waitingCount + metrics.inConsultationCount;
  const offlinePrescriptions = prescriptions.filter((p) => p.patientType === "offline");

  async function handleRegister(e) {
    e.preventDefault();
    setFormError("");
    if (!form.name.trim() || !form.age || !form.phone.trim()) {
      setFormError("Name, age and phone are required.");
      return;
    }
    setFormLoading(true);
    try {
      const hasEmergency = form.symptoms.some((s) => EMERGENCY_SYMPTOMS.includes(s));
      const { category, doctorType } = getSpecialty(form.symptoms);
      await addDoc(collection(db, "appointments"), {
        patientId: null,
        patientName: form.name.trim(),
        age: parseInt(form.age),
        gender: form.gender,
        phone: form.phone.trim(),
        address: form.address.trim(),
        symptoms: form.symptoms,
        specialtyCategory: category,
        assignedDoctorType: doctorType,
        type: "offline",
        priority: hasEmergency ? "emergency" : "normal",
        status: "waiting",
        opdDate: new Date().toISOString().split("T")[0],
        slotTime: "Walk-in",
        createdAt: serverTimestamp(),
      });
      setFormSuccess(true);
      setForm({ name: "", age: "", gender: "Male", phone: "", address: "", symptoms: [] });
      setTimeout(() => setFormSuccess(false), 4000);
    } catch {
      setFormError("Failed to register. Please try again.");
    }
    setFormLoading(false);
  }

  async function updateBedStatus(bedId, status) {
    await updateDoc(doc(db, "beds", bedId), {
      status,
      ...(status === "available" ? { patientId: null, patientName: null, admittedAt: null } : {}),
    });
  }

  async function allocateEmergencyBed(appt) {
    if (emergencyBedsAvailable.length === 0) return;
    const bed = emergencyBedsAvailable[0];
    await updateDoc(doc(db, "beds", bed.id), {
      status: "occupied",
      patientId: appt.patientId || null,
      patientName: appt.patientName,
      admittedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, "appointments", appt.id), {
      status: "admitted",
      bedId: bed.id,
      bedNumber: bed.bedNumber,
      admittedAt: serverTimestamp(),
    });
    setAllocateTarget(null);
  }

  async function dischargePatient(appt) {
    setDischargeLoading(true);
    try {
      await updateDoc(doc(db, "appointments", appt.id), {
        status: "discharged",
        dischargedAt: serverTimestamp(),
      });
      if (appt.bedId) {
        await updateDoc(doc(db, "beds", appt.bedId), {
          status: "cleaning",
          patientId: null,
          patientName: null,
        });
      }
    } catch (err) {
      console.error(err);
    }
    setDischargeLoading(false);
    setDischargeTarget(null);
  }

  async function removeNoShow(appt) {
    setNoShowLoading(true);
    try {
      await updateDoc(doc(db, "appointments", appt.id), { status: "no_show" });
    } catch (err) {
      console.error(err);
    }
    setNoShowLoading(false);
    setNoShowTarget(null);
  }

  async function removeFromQueue(appt) {
    setRemoveLoading(true);
    try {
      await updateDoc(doc(db, "appointments", appt.id), { status: "cancelled" });
    } catch (err) {
      console.error(err);
    }
    setRemoveLoading(false);
    setRemoveTarget(null);
  }

  async function addBed(e) {
    e.preventDefault();
    if (!addBedForm.bedNumber.trim()) return;
    setAddBedLoading(true);
    try {
      await addDoc(collection(db, "beds"), {
        bedNumber: addBedForm.bedNumber.trim(),
        ward: addBedForm.ward || "General",
        reservedFor: addBedForm.reservedFor === "emergency" ? "emergency" : "general",
        status: "available",
        patientId: null,
        patientName: null,
        admittedAt: null,
      });
      setAddBedForm({ bedNumber: "", ward: "General", reservedFor: "general" });
      setAddBedModal(false);
    } catch (err) {
      console.error(err);
    }
    setAddBedLoading(false);
  }

  async function removeBed(bed) {
    setRemoveBedLoading(true);
    try {
      await deleteDoc(doc(db, "beds", bed.id));
    } catch (err) {
      console.error(err);
    }
    setRemoveBedLoading(false);
    setRemoveBedTarget(null);
  }

  async function markAppear(appt, appeared) {
    setAppearLoading(true);
    try {
      await updateDoc(doc(db, "appointments", appt.id), {
        appeared,
        ...(appeared ? { appearedAt: serverTimestamp() } : { notAppearedAt: serverTimestamp() }),
      });
    } catch (err) {
      console.error(err);
    }
    setAppearLoading(false);
    setAppearTarget(null);
  }

  async function resetWaitTime() {
    setResetWaitLoading(true);
    try {
      const snap = await getDocs(query(
        collection(db, "appointments"),
        where("status", "in", ["completed", "admitted"])
      ));
      const batch = snap.docs.map((d) =>
        updateDoc(doc(db, "appointments", d.id), { consultationDuration: 0 })
      );
      await Promise.all(batch);
    } catch (err) {
      console.error(err);
    }
    setResetWaitLoading(false);
  }

  function toggleSymptom(s) {
    setForm((prev) => ({
      ...prev,
      symptoms: prev.symptoms.includes(s)
        ? prev.symptoms.filter((x) => x !== s)
        : [...prev.symptoms, s],
    }));
  }

  const isEmergencyForm = form.symptoms.some((s) => EMERGENCY_SYMPTOMS.includes(s));

  return (
    <div className="leaf-bg min-h-screen">

      {/* ── Top Bar ──────────────────────────────────────────────────────────── */}
      <header className="px-8 py-4 flex justify-between items-center" style={{ background: "rgba(255,252,248,0.82)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", borderBottom: "1px solid rgba(210,225,200,0.45)", boxShadow: "0 2px 12px rgba(80,120,80,0.07)" }}>
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-teal-600 flex items-center justify-center">
            <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
            </svg>
          </div>
          <div>
            <span className="text-lg font-bold text-gray-800">City Hospital</span>
            <span className="ml-2 text-xs bg-teal-100 text-teal-700 px-2 py-0.5 rounded-full font-semibold">
              Reception / Assistant
            </span>
          </div>
        </div>

        <div className="hidden lg:flex items-center gap-4 text-sm">
          <StatPill label="OPD Waiting" value={totalWaiting} color="blue" pulse />
          <StatPill label="Emergency" value={emergencyInQueue.length} color="red" pulse={emergencyInQueue.length > 0} />
          <StatPill label="Admitted" value={admittedPatients.length} color="purple" />
          <StatPill label="Available Beds" value={bedStats.available} color="green" />
          <StatPill label="Emg Beds Free" value={emergencyBedsAvailable.length} color="orange" />
        </div>

        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-gray-700">{profile?.name || "Assistant"}</span>
          <button onClick={() => { logout(); navigate("/"); }}
            className="text-sm bg-red-50 text-red-500 border border-red-200 px-3 py-1.5 rounded-lg hover:bg-red-100 font-medium">
            Logout
          </button>
        </div>
      </header>

      {/* ── Nav Tabs ─────────────────────────────────────────────────────────── */}
      <div className="px-8" style={{ background: "rgba(255,252,248,0.75)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", borderBottom: "1px solid rgba(180,210,180,0.35)" }}>
        <div className="flex gap-0">
          {[
            { key: "queue",       label: "OPD Queue",        icon: "👥" },
            { key: "lookup",      label: "Patient Lookup",   icon: "🔍" },
            { key: "discharge",   label: "Admitted / Discharge", icon: "🏥" },
              { key: "register",    label: "Register Walk-in",  icon: "➕" },
              { key: "beds",        label: "Bed Management",    icon: "🛏️" },
              { key: "ambulance",   label: "Ambulance Tracker", icon: "🚑" },
              { key: "prescriptions", label: "Prescriptions",   icon: "📋" },
            ].map((t) => (
            <button key={t.key} onClick={() => setActiveTab(t.key)}
              className={`px-5 py-4 text-sm font-semibold border-b-2 transition-all flex items-center gap-1.5 ${
                activeTab === t.key
                  ? "border-teal-600 text-teal-700 bg-white/30"
                  : "border-transparent text-gray-500 hover:text-teal-600 hover:bg-white/20"
              }`}>
              <span>{t.icon}</span>{t.label}
              {t.key === "queue" && waitingQueue.length > 0 && (
                  <span className="bg-blue-100 text-blue-700 text-xs px-1.5 py-0.5 rounded-full font-bold">{waitingQueue.length}</span>
                )}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-6 py-6">

        {/* ── TAB: PATIENT LOOKUP (Feature 2) ────────────────────────────────── */}
        {activeTab === "lookup" && (
          <div className="space-y-6">
            <div className="max-w-2xl mx-auto">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search by Name or Phone number..."
                  className="w-full pl-12 pr-4 py-4 rounded-2xl text-lg font-medium focus:outline-none focus:ring-4 focus:ring-teal-100 transition-all border border-teal-100"
                  style={{ background: "rgba(255,255,255,0.8)", backdropFilter: "blur(10px)" }}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <svg className="absolute left-4 top-4 w-6 h-6 text-teal-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                {isSearching && (
                  <div className="absolute right-4 top-4">
                    <svg className="animate-spin h-6 w-6 text-teal-500" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  </div>
                )}
              </div>
              <p className="mt-2 text-xs text-gray-400 ml-2">Type at least 3 characters to search across online and offline records.</p>
            </div>

            {searchResults.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {searchResults.map(p => (
                  <div key={p.id} className="rounded-2xl p-5 bg-white border border-teal-50 shadow-sm hover:shadow-md transition-shadow">
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <h3 className="font-bold text-gray-800 text-lg">{p.name || p.patientName}</h3>
                        <p className="text-sm text-gray-500">{p.phone}</p>
                      </div>
                      <Badge color={p.source === 'online' ? 'blue' : 'gray'}>{p.source}</Badge>
                    </div>
                    <button
                      onClick={() => setLookupTarget(p)}
                      className="w-full mt-2 py-2.5 rounded-xl bg-teal-50 text-teal-700 text-sm font-bold transition hover:bg-teal-100"
                    >
                      View Summary
                    </button>
                  </div>
                ))}
              </div>
            ) : searchQuery.length >= 3 && !isSearching && (
              <div className="text-center py-12">
                <p className="text-gray-400 font-medium">No results found for "{searchQuery}"</p>
              </div>
            )}
          </div>
        )}

          {/* ── TAB: OPD QUEUE ────────────────────────────────────────────────── */}
          {activeTab === "queue" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <h2 className="text-xl font-bold text-gray-800">OPD Queue</h2>
                  <div className="flex bg-white/50 backdrop-blur-sm p-1 rounded-xl border border-teal-100/50">
                    {[
                      { key: 'general', label: 'General Physician' },
                      { key: 'orthopedic', label: 'Orthopedic Specialist' }
                    ].map(d => (
                      <button
                        key={d.key}
                        onClick={() => setDoctorView(d.key)}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                          doctorView === d.key 
                            ? 'bg-teal-600 text-white shadow-lg' 
                            : 'text-gray-500 hover:text-teal-600'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>
                <span className="text-xs text-gray-400 bg-white border px-3 py-1 rounded-full">
                  Independent queues managed by doctor type
                </span>
              </div>


              {inConsultation && (
                <div className="rounded-2xl p-4 flex items-center gap-4" style={{ background: "rgba(219,234,254,0.45)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", border: "1px solid rgba(147,197,253,0.35)", boxShadow: "0 2px 12px rgba(59,130,246,0.08)" }}>
                  <div className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-xs text-blue-500 font-bold uppercase tracking-wide mb-0.5">Currently In Consultation</p>
                  <p className="font-bold text-gray-800">{inConsultation.patientName}
                    <span className="ml-2 text-sm font-normal text-gray-500">
                      {inConsultation.age ? `${inConsultation.age} yrs` : ""} · {inConsultation.gender || ""}
                    </span>
                  </p>
                </div>
                <div className="flex gap-2">
                  {inConsultation.priority === "emergency" && <Badge color="red">EMERGENCY</Badge>}
                  <Badge color={inConsultation.type === "online" ? "blue" : "gray"}>
                    {inConsultation.type === "online" ? "Online" : "Offline"}
                  </Badge>
                </div>
              </div>
            )}

            {/* No-show alert bar */}
              {noShowPatients.length > 0 && (
                <div className="rounded-2xl p-4" style={{ background: "rgba(254,252,232,0.50)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", border: "1px solid rgba(253,224,71,0.30)", boxShadow: "0 2px 12px rgba(202,138,4,0.07)" }}>
                  <p className="text-sm font-bold text-yellow-800 mb-3 flex items-center gap-2">
                    ⏰ {noShowPatients.length} No-Show patient(s) detected
                    <span className="text-xs font-normal text-yellow-600">
                      (slot time + {GRACE_MINUTES} min grace period passed)
                    </span>
                  </p>
                  <div className="space-y-2">
                    {noShowPatients.map((appt) => (
                      <div key={appt.id} className="flex items-center gap-3 rounded-xl p-3" style={{ background: "rgba(255,255,255,0.55)", border: "1px solid rgba(253,224,71,0.25)" }}>
                      <div className="flex-1">
                        <p className="font-semibold text-gray-800">{appt.patientName}</p>
                        <p className="text-xs text-gray-500">Slot: {appt.slotTime} · {appt.symptoms?.join(", ")}</p>
                      </div>
                      <Badge color="yellow">NO-SHOW</Badge>
                      <button
                        onClick={() => setNoShowTarget(appt)}
                        className="text-xs bg-yellow-600 hover:bg-yellow-700 text-white font-bold px-3 py-1.5 rounded-lg transition">
                        Remove from Queue
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Emergency allocate */}
              {emergencyInQueue.length > 0 && (
                <div className="rounded-2xl p-4" style={{ background: "rgba(254,226,226,0.45)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", border: "1px solid rgba(252,165,165,0.35)", boxShadow: "0 2px 12px rgba(220,38,38,0.08)" }}>
                  <p className="text-sm font-bold text-red-700 mb-3 flex items-center gap-2">
                    <span className="animate-pulse">🚨</span>
                    {emergencyInQueue.length} Emergency patient(s) in queue
                    {emergencyBedsAvailable.length > 0 && (
                      <span className="text-xs font-normal text-red-500 ml-1">
                        — {emergencyBedsAvailable.length} emergency bed(s) available
                      </span>
                    )}
                  </p>
                  <div className="space-y-2">
                    {emergencyInQueue.map((appt) => (
                      <div key={appt.id} className="flex items-center gap-3 rounded-xl p-3" style={{ background: "rgba(255,255,255,0.55)", border: "1px solid rgba(252,165,165,0.30)" }}>
                      <div className="flex-1">
                        <p className="font-semibold text-gray-800">{appt.patientName}</p>
                        <p className="text-xs text-gray-500">{appt.symptoms?.join(", ")} · {appt.type === "online" ? "Online" : "Walk-in"}</p>
                      </div>
                      <button
                        onClick={() => setAllocateTarget(appt)}
                        disabled={emergencyBedsAvailable.length === 0}
                        className="text-xs bg-red-600 hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-bold px-3 py-1.5 rounded-lg transition">
                        {emergencyBedsAvailable.length === 0 ? "No Emg Beds" : "Allocate Bed"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

              {/* Full queue list */}
              <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(255,255,255,0.50)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 4px 24px rgba(80,120,80,0.08)" }}>
                <div className="px-6 py-4 flex items-center justify-between" style={{ background: "rgba(245,250,245,0.6)", borderBottom: "1px solid rgba(180,220,190,0.30)" }}>
                  <span className="font-bold text-gray-800">Waiting List</span>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-400">{waitingQueue.length} patients</span>
                    <button
                      onClick={resetWaitTime}
                      disabled={resetWaitLoading}
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg transition disabled:opacity-60"
                      style={{ background: "rgba(255,255,255,0.7)", border: "1px solid rgba(180,210,180,0.5)", color: "#4b5563" }}>
                      {resetWaitLoading ? "Resetting…" : "⏱ Reset Wait Time"}
                    </button>
                  </div>
                </div>
                {waitingQueue.length === 0 ? (
                  <div className="py-16 text-center text-gray-400">
                    <div className="text-4xl mb-2">🎉</div>
                    <p className="font-medium">Queue is empty</p>
                  </div>
                ) : (
                    <div className="divide-y divide-gray-50">
                      {waitingQueue.map((appt, idx) => {
                          const noShow = isNoShow(appt);
                          const etaMinutes = estimations.get(appt.id)?.waitMins ?? null;
                          const appeared = appt.appeared;
                        return (
                            <div key={appt.id} className={`px-6 py-4 flex items-center gap-4`}
                              style={{
                                background: appt.priority === "emergency"
                                  ? "rgba(254,226,226,0.40)"
                                  : noShow
                                  ? "rgba(254,252,232,0.40)"
                                  : idx % 2 === 0
                                  ? "rgba(255,255,255,0.22)"
                                  : "rgba(245,250,245,0.18)",
                              }}>
                            <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${
                              appt.priority === "emergency" ? "bg-red-500 text-white" : "bg-blue-100 text-blue-700"
                            }`}>{idx + 1}</span>
                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-gray-800">{appt.patientName}</p>
                              <p className="text-xs text-gray-500 mt-0.5">
                                {appt.age ? `${appt.age} yrs` : ""}{appt.gender ? ` · ${appt.gender}` : ""}
                                {appt.symptoms?.length > 0 && ` · ${appt.symptoms.slice(0, 2).join(", ")}`}
                                {etaMinutes !== null ? ` · ETA ${etaMinutes} min` : " · ETA updating"}
                              </p>
                            </div>
                            <div className="text-xs text-gray-400">{appt.slotTime || "Walk-in"}</div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              {appt.priority === "emergency" && <Badge color="red">EMG</Badge>}
                              {noShow && <Badge color="yellow">NO-SHOW</Badge>}
                              <Badge color={appt.type === "online" ? "blue" : "gray"}>
                                {appt.type === "online" ? "Online" : "Walk-in"}
                              </Badge>
                              {appeared === true && <Badge color="green">APPEARED</Badge>}
                              {appeared === false && <Badge color="yellow">NOT APPEARED</Badge>}
                            </div>
                            {/* Appear / Not Appear */}
                            <button
                              onClick={() => setAppearTarget({ appt, action: true })}
                              className={`flex-shrink-0 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition border ${
                                appeared === true
                                  ? "bg-green-600 text-white border-green-600"
                                  : "border-green-300 text-green-700 hover:bg-green-50"
                              }`}>
                              ✓ Appeared
                            </button>
                            <button
                              onClick={() => setAppearTarget({ appt, action: false })}
                              className={`flex-shrink-0 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition border ${
                                appeared === false
                                  ? "bg-orange-500 text-white border-orange-500"
                                  : "border-orange-300 text-orange-600 hover:bg-orange-50"
                              }`}>
                              ✗ Not Appeared
                            </button>
                            <button
                              onClick={() => setRemoveTarget(appt)}
                              className="flex-shrink-0 text-xs border border-red-200 text-red-500 hover:bg-red-50 hover:border-red-400 font-semibold px-3 py-1.5 rounded-lg transition">
                              Remove
                            </button>
                          </div>
                        );
                      })}
                    </div>
                )}
              </div>
          </div>
        )}

        {/* ── TAB: ADMITTED / DISCHARGE ────────────────────────────────────── */}
        {activeTab === "discharge" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-gray-800">Admitted Patients</h2>
              <span className="text-xs text-gray-400 bg-white border px-3 py-1 rounded-full">
                Discharge requires doctor approval — confirm before proceeding
              </span>
            </div>

            {admittedPatients.length === 0 ? (
              <div className="rounded-2xl py-16 text-center" style={{ background: "rgba(255,255,255,0.50)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 4px 24px rgba(80,120,80,0.08)" }}>
                <div className="text-4xl mb-2">🏥</div>
                <p className="font-medium text-gray-500">No admitted patients</p>
                <p className="text-sm text-gray-400 mt-1">Patients admitted via emergency bed allocation appear here</p>
              </div>
            ) : (
              <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(255,255,255,0.50)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 4px 24px rgba(80,120,80,0.08)" }}>
                <div className="divide-y divide-gray-50">
                  {admittedPatients.map((appt) => {
                    const days = stayDays(appt.admittedAt);
                    const longStay = days >= 5;
                    const bed = beds.find((b) => b.id === appt.bedId);
                    return (
                        <div key={appt.id} className={`px-6 py-5 flex items-center gap-5`}
                          style={{ background: longStay ? "rgba(255,237,213,0.40)" : "rgba(255,255,255,0.15)" }}>
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                          longStay ? "bg-orange-100" : "bg-purple-100"
                        }`}>
                          <svg className={`w-5 h-5 ${longStay ? "text-orange-600" : "text-purple-600"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                              d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                          </svg>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <p className="font-bold text-gray-800">{appt.patientName}</p>
                            {longStay && (
                              <span className="text-xs bg-orange-100 text-orange-700 font-bold px-2 py-0.5 rounded-full">
                                ⚠ Long Stay
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500">
                            {appt.age ? `${appt.age} yrs` : ""}{appt.gender ? ` · ${appt.gender}` : ""}
                            {appt.symptoms?.length > 0 && ` · ${appt.symptoms.slice(0, 2).join(", ")}`}
                          </p>
                        </div>

                        <div className="text-center px-4">
                          <p className="text-2xl font-extrabold text-gray-800">{days}</p>
                          <p className="text-xs text-gray-400 font-semibold">day{days !== 1 ? "s" : ""} admitted</p>
                        </div>

                        <div className="text-center px-4">
                          <p className="text-sm font-bold text-gray-700">
                            {bed ? `Bed ${bed.bedNumber}` : appt.bedId ? "Bed" : "—"}
                          </p>
                          <p className="text-xs text-gray-400">{bed?.ward || "Ward"}</p>
                        </div>

                        <div className="flex flex-col gap-1.5 items-end flex-shrink-0">
                          <Badge color={appt.priority === "emergency" ? "red" : "gray"}>
                            {appt.priority === "emergency" ? "Emergency" : "General"}
                          </Badge>
                          <button
                              onClick={() => setDischargeTarget(appt)}
                              className="text-xs font-bold px-3 py-1.5 rounded-lg transition bg-green-100 text-green-700 hover:bg-green-200">
                              Discharge Patient
                            </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(255,255,255,0.50)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 4px 24px rgba(80,120,80,0.08)" }}>
              <div className="px-6 py-4" style={{ background: "rgba(254,249,195,0.35)", borderBottom: "1px solid rgba(253,224,71,0.30)" }}>
                <h3 className="font-bold text-amber-700">🧹 Beds Being Cleaned <span className="font-medium text-amber-600">— mark as available once ready</span></h3>
              </div>
              <div className="p-4">
                {cleaningBeds.length === 0 ? (
                  <p className="text-sm text-gray-400">No beds are currently in cleaning.</p>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {cleaningBeds.map((bed) => (
                      <div
                        key={bed.id}
                        className="rounded-2xl px-5 py-4 flex items-center gap-4"
                        style={{ background: "rgba(255,251,235,0.70)", border: "1px solid rgba(253,224,71,0.30)" }}
                      >
                        <div>
                          <p className="text-2xl font-extrabold text-gray-800 leading-none">Bed {bed.bedNumber}</p>
                          <p className="text-sm text-gray-500 mt-1">{bed.ward || "General"}</p>
                        </div>
                        <button
                          onClick={() => updateBedStatus(bed.id, "available")}
                          className="bg-green-600 hover:bg-green-700 text-white text-sm font-bold px-4 py-2 rounded-xl transition"
                        >
                          Mark Available
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── TAB: REGISTER WALK-IN ────────────────────────────────────────── */}
        {activeTab === "register" && (
          <div className="max-w-2xl mx-auto">
            <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(255,255,255,0.52)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(255,255,255,0.58)", boxShadow: "0 8px 32px rgba(80,120,80,0.10)" }}>
              <div className="px-6 py-5 text-white" style={{ background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)", borderBottom: "1px solid rgba(255,255,255,0.15)" }}>
                <h2 className="text-xl font-bold">Register Walk-in Patient</h2>
                <p className="text-teal-100 text-sm mt-0.5">Offline / in-person patient registration</p>
              </div>

              {formSuccess && (
                <div className="mx-6 mt-4 bg-green-50 border border-green-200 text-green-800 rounded-xl px-4 py-3 flex items-center gap-2 text-sm font-semibold">
                  <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Patient registered and added to queue!
                </div>
              )}
              {formError && (
                <div className="mx-6 mt-4 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">{formError}</div>
              )}

              <form onSubmit={handleRegister} className="p-6 space-y-5">
                <div className="grid grid-cols-2 gap-4">
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Full Name *</label>
                    <input type="text" value={form.name}
                      onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="Patient full name" required
                        className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                        style={{ background: "rgba(255,255,255,0.55)", backdropFilter: "blur(8px)", border: "1px solid rgba(180,220,190,0.45)" }} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Age *</label>
                    <input type="number" value={form.age} min={1} max={120}
                      onChange={(e) => setForm((p) => ({ ...p, age: e.target.value }))}
                        placeholder="e.g. 35" required
                        className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                        style={{ background: "rgba(255,255,255,0.55)", backdropFilter: "blur(8px)", border: "1px solid rgba(180,220,190,0.45)" }} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Gender</label>
                    <select value={form.gender}
                        onChange={(e) => setForm((p) => ({ ...p, gender: e.target.value }))}
                          className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none"
                          style={{ background: "rgba(255,255,255,0.18)", backdropFilter: "blur(10px)", border: "1px solid rgba(45,122,90,0.35)", outline: "none", boxShadow: "none", accentColor: "#2d7a5a", colorScheme: "light" }}
                          onFocus={e => e.target.style.boxShadow = "0 0 0 2px #2d7a5a"}
                          onBlur={e => e.target.style.boxShadow = "none"}>
                        <option style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Male</option>
                        <option style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Female</option>
                        <option style={{ background: "rgba(240,253,244,0.95)", color: "#1a4731" }}>Other</option>
                      </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Phone *</label>
                    <input type="tel" value={form.phone}
                      onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                        placeholder="03XXXXXXXXX" required
                        className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                        style={{ background: "rgba(255,255,255,0.55)", backdropFilter: "blur(8px)", border: "1px solid rgba(180,220,190,0.45)" }} />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Address</label>
                    <input type="text" value={form.address}
                      onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                        placeholder="Patient address"
                        className="w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-400"
                        style={{ background: "rgba(255,255,255,0.55)", backdropFilter: "blur(8px)", border: "1px solid rgba(180,220,190,0.45)" }} />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
                    Symptoms
                    {isEmergencyForm && (
                      <span className="ml-2 text-red-600 normal-case font-bold animate-pulse">
                        ⚠ Emergency detected — will be marked EMERGENCY
                      </span>
                    )}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {SYMPTOM_OPTIONS.map((s) => {
                      const selected = form.symptoms.includes(s);
                      const isEmg = EMERGENCY_SYMPTOMS.includes(s);
                      return (
                        <button type="button" key={s} onClick={() => toggleSymptom(s)}
                          className={`text-xs px-3 py-1.5 rounded-full font-semibold border transition-all ${
                            selected
                              ? isEmg ? "bg-red-500 text-white border-red-500" : "bg-teal-500 text-white border-teal-500"
                              : isEmg ? "border-red-200 text-red-600 hover:bg-red-50" : "border-gray-200 text-gray-600 hover:bg-gray-100"
                          }`}>
                          {isEmg && "⚠ "}{s}
                        </button>
                      );
                    })}
                  </div>
                </div>

  <button type="submit" disabled={formLoading}
                    className={`w-full py-3 rounded-xl font-bold transition disabled:opacity-60 ${
                      isEmergencyForm
                          ? "bg-red-500 text-white hover:bg-red-600"
                          : "text-white"
                      }`}
                      style={!isEmergencyForm ? { background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)" } : {}}>
                    {formLoading ? "Registering…" : isEmergencyForm ? "🚨 Register as EMERGENCY" : "Register & Add to Queue"}
                  </button>
              </form>
            </div>
          </div>
        )}

          {/* ── TAB: BED MANAGEMENT ──────────────────────────────────────────── */}
          {activeTab === "beds" && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-gray-800">Bed Management</h2>
                <div className="flex gap-3 items-center">
                  <StatBox label="Available" value={bedStats.available} color="green" />
                  <StatBox label="Occupied" value={bedStats.occupied} color="red" />
                  <StatBox label="Cleaning" value={bedStats.cleaning} color="yellow" />
                  <button
                    onClick={() => setAddBedModal(true)}
                    className="ml-2 bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold px-4 py-2 rounded-xl transition flex items-center gap-1.5">
                    + Add Bed
                  </button>
                </div>
              </div>

              <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(255,255,255,0.50)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 4px 24px rgba(80,120,80,0.08)" }}>
                  <div className="px-6 py-4 flex items-center justify-between" style={{ background: "rgba(254,226,226,0.40)", backdropFilter: "blur(8px)", borderBottom: "1px solid rgba(252,165,165,0.25)" }}>
                  <div>
                    <h3 className="font-bold text-red-800">Emergency Reserved Beds</h3>
                    <p className="text-xs text-red-500 mt-0.5">Can ONLY be allocated to emergency patients</p>
                  </div>
                  <span className="text-xs font-bold bg-red-100 text-red-700 px-3 py-1 rounded-full">
                    {emergencyBedsAvailable.length} / {emergencyBeds.length} available
                  </span>
                </div>
                <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {emergencyBeds.length === 0 && (
                    <p className="col-span-4 text-sm text-gray-400 text-center py-6">No emergency reserved beds</p>
                  )}
                  {emergencyBeds.map((bed) => (
                    <BedCard key={bed.id} bed={bed} onStatusChange={updateBedStatus} onRemove={(b) => setRemoveBedTarget(b)} />
                  ))}
                </div>
              </div>

              <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(255,255,255,0.50)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 4px 24px rgba(80,120,80,0.08)" }}>
                <div className="px-6 py-4 border-b border-gray-100/60 flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-gray-800">General Beds</h3>
                    <p className="text-xs text-gray-400 mt-0.5">Ward beds — allocated by doctor on admission</p>
                  </div>
                  <span className="text-xs font-bold bg-green-100 text-green-700 px-3 py-1 rounded-full">
                    {generalBeds.filter((b) => b.status === "available").length} / {generalBeds.length} available
                  </span>
                </div>
                <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {generalBeds.length === 0 && (
                    <p className="col-span-5 text-sm text-gray-400 text-center py-6">No general beds</p>
                  )}
                  {generalBeds.map((bed) => (
                    <BedCard key={bed.id} bed={bed} onStatusChange={updateBedStatus} onRemove={(b) => setRemoveBedTarget(b)} />
                  ))}
                </div>
              </div>
              </div>
            )}
  
          {/* ── TAB: AMBULANCE TRACKER ───────────────────────────────────────── */}
          {activeTab === "ambulance" && (
            <div className="space-y-5 animate-fadeIn">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-bold text-gray-800">Live Ambulance Tracker</h2>
                  <p className="text-xs text-gray-500 mt-0.5">Real-time GPS tracking for active emergency arrivals</p>
                </div>
                <div className="flex gap-2">
                   <div className="px-4 py-2 rounded-xl bg-white border border-teal-100 flex items-center gap-2 shadow-sm">
                      <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                      <span className="text-[10px] font-bold text-teal-800">RTDB CONNECTED</span>
                   </div>
                </div>
              </div>
              
              <AmbulanceTracker simpleMode={emergencyAppeared} />
            </div>
          )}
  
          {/* ── TAB: PRESCRIPTIONS ───────────────────────────────────────────── */}
          {activeTab === "prescriptions" && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold text-gray-800" style={{ fontFamily: "Georgia, 'Times New Roman', serif", letterSpacing: "-0.01em" }}>
                  Prescriptions
                </h2>
                <p className="text-sm text-gray-500 mt-0.5">View and print offline patient prescriptions</p>
              </div>
              <div className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold text-teal-700"
                style={{ background: "rgba(255,255,255,0.55)", backdropFilter: "blur(12px)", border: "1px solid rgba(180,220,190,0.45)" }}>
                <svg className="w-4 h-4 text-teal-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                {offlinePrescriptions.length} prescription{offlinePrescriptions.length !== 1 ? "s" : ""}
              </div>
            </div>

            {offlinePrescriptions.length === 0 ? (
              <div className="rounded-3xl py-20 text-center"
                style={{ background: "rgba(255,255,255,0.45)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 8px 32px rgba(80,120,80,0.08)" }}>
                <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center"
                  style={{ background: "rgba(99,163,120,0.12)", border: "1px solid rgba(99,163,120,0.2)" }}>
                  <svg className="w-8 h-8 text-teal-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <p className="font-semibold text-gray-600 text-lg" style={{ fontFamily: "Georgia, serif" }}>No offline prescriptions yet</p>
                <p className="text-sm text-gray-400 mt-1.5 max-w-xs mx-auto">Offline prescriptions created by doctors will appear here for printing</p>
              </div>
            ) : (
              <div className="rounded-3xl overflow-hidden"
                style={{ background: "rgba(255,255,255,0.42)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(255,255,255,0.55)", boxShadow: "0 8px 40px rgba(80,120,80,0.10)" }}>
                <div className="px-6 py-4 flex items-center gap-3"
                  style={{ background: "rgba(245,250,245,0.6)", borderBottom: "1px solid rgba(180,220,190,0.35)" }}>
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center"
                    style={{ background: "linear-gradient(135deg, rgba(45,135,90,0.15), rgba(45,135,90,0.08))", border: "1px solid rgba(45,135,90,0.2)" }}>
                    <svg className="w-4 h-4 text-teal-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                  </div>
                  <div>
                    <span className="font-bold text-gray-700 text-sm">All Prescriptions</span>
                    <span className="ml-2 text-xs text-gray-400">Offline patients only · sorted by latest</span>
                  </div>
                </div>

                <div className="divide-y" style={{ borderColor: "rgba(180,220,190,0.25)" }}>
                  {offlinePrescriptions.map((rx, idx) => (
                    <div key={rx.id}
                      className="px-6 py-5 flex items-center gap-5 transition-all hover:bg-white/30"
                      style={{ background: idx % 2 === 0 ? "rgba(255,255,255,0.15)" : "rgba(245,250,245,0.2)" }}>

                      <div className="flex-shrink-0 flex flex-col items-center gap-1">
                        <span className="text-xs font-bold text-gray-400 tabular-nums">{String(idx + 1).padStart(2, "0")}</span>
                        <div className="w-11 h-11 rounded-2xl flex items-center justify-center"
                          style={{ background: "linear-gradient(135deg, rgba(99,163,120,0.18), rgba(130,180,140,0.10))", border: "1px solid rgba(99,163,120,0.25)", boxShadow: "0 2px 8px rgba(80,140,100,0.10)" }}>
                          <svg className="w-5 h-5 text-teal-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-gray-800 text-base leading-tight" style={{ fontFamily: "Georgia, serif" }}>
                          {rx.patientName}
                        </p>
                        <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 mt-1">
                          {rx.diagnosis && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full"
                              style={{ background: "rgba(254,243,199,0.8)", color: "#92400e", border: "1px solid rgba(253,230,138,0.6)" }}>
                              {rx.diagnosis}
                            </span>
                          )}
                          <span className="text-xs text-gray-500">
                            Dr. <span className="font-semibold text-gray-600">{rx.doctorName}</span>
                          </span>
                          <span className="text-xs text-gray-400">
                            {rx.createdAt?.toDate
                              ? rx.createdAt.toDate().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
                              : ""}
                          </span>
                        </div>
                      </div>

                      <div className="flex-shrink-0 text-center px-4 py-2.5 rounded-2xl"
                        style={{ background: "rgba(230,245,235,0.7)", border: "1px solid rgba(150,210,170,0.4)" }}>
                        <div className="text-xl font-extrabold text-teal-700 leading-none">{rx.medicines?.length || 0}</div>
                        <div className="text-[10px] font-semibold text-teal-500 mt-0.5 uppercase tracking-wide">medicines</div>
                      </div>

                      <button onClick={() => printPrescription(rx)}
                        className="flex-shrink-0 flex items-center gap-2 text-sm font-bold px-5 py-2.5 rounded-2xl transition-all hover:scale-105 active:scale-100 text-white"
                        style={{ background: "linear-gradient(135deg, #2d7a5a, #3a9a6e)", boxShadow: "0 4px 16px rgba(45,122,90,0.30)", border: "1px solid rgba(255,255,255,0.15)" }}>
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                            d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                        </svg>
                        Print
                      </button>
                    </div>
                  ))}
                </div>

                <div className="px-6 py-3 text-xs text-gray-400 text-center"
                  style={{ background: "rgba(245,250,245,0.4)", borderTop: "1px solid rgba(180,220,190,0.25)" }}>
                  Prescriptions are valid for 30 days · City Hospital OPD
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── MODAL: Patient Summary Lookup (Feature 2) ────────────────────────── */}
      {lookupTarget && (
        <Modal onClose={() => setLookupTarget(null)}>
          <div className="h-full flex flex-col max-h-[80vh]">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100">
              <div>
                <h3 className="font-bold text-gray-800 text-xl">{lookupTarget.name || lookupTarget.patientName}</h3>
                <p className="text-xs text-gray-500 font-medium">History Summary (View Only)</p>
              </div>
              <button onClick={() => setLookupTarget(null)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <svg className="w-5 h-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

              <div className="flex-1 overflow-y-auto space-y-6 pr-1">
                {loadingHistory ? (
                  <div className="flex flex-col items-center justify-center py-12 opacity-50">
                    <svg className="animate-spin h-8 w-8 text-teal-500 mb-2" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <p className="text-sm">Fetching history...</p>
                  </div>
                ) : (
                  <>
                    {/* Future Appointments Section */}
                    {lookupFuture.length > 0 && (
                      <div className="space-y-3">
                        <h4 className="text-[11px] font-bold text-blue-600 uppercase tracking-widest border-b border-blue-100 pb-1">
                          Upcoming Appointments
                        </h4>
                        {lookupFuture.map(appt => (
                          <div key={appt.id} className="p-3 rounded-xl bg-blue-50 border border-blue-100">
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-sm font-bold text-blue-800">{appt.opdDate}</span>
                              <span className="text-[10px] font-bold bg-blue-200 text-blue-700 px-2 py-0.5 rounded-full">{appt.slotTime}</span>
                            </div>
                            <p className="text-xs text-blue-600">Follow-up with Dr. {appt.doctorName || 'Assigned Doctor'}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Past History Section */}
                    <div className="space-y-4">
                      <h4 className="text-[11px] font-bold text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-1">
                        Past Medical Records
                      </h4>
                      {lookupHistory.length === 0 ? (
                        <div className="text-center py-8">
                          <p className="text-gray-400 text-sm">No past medical records found.</p>
                        </div>
                      ) : (
                        lookupHistory.map((record) => (
                          <div key={record.id} className="p-4 rounded-2xl bg-teal-50/30 border border-teal-100/50">
                            <div className="flex justify-between items-start mb-2">
                              <div>
                                <p className="text-xs font-bold text-teal-700 uppercase tracking-wider">
                                  {record.visitDate?.toDate?.().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) || 'Recent Visit'}
                                </p>
                                <p className="text-[10px] text-gray-400 mt-0.5 font-medium">
                                  Appt: {record.appointmentTime || 'Walk-in'}
                                </p>
                              </div>
                              <p className="text-[10px] text-gray-500 font-bold">DR. {record.doctorName?.toUpperCase()}</p>
                            </div>
                            
                            <p className="font-bold text-gray-800 mb-2 text-sm">{record.diagnosis}</p>
                            
                            {/* Prescriptions */}
                            {record.prescription && record.prescription.length > 0 && (
                              <div className="mb-3 space-y-1.5">
                                <p className="text-[10px] font-bold text-teal-600 uppercase tracking-widest">Prescription</p>
                                {record.prescription.map((med, i) => (
                                  <div key={i} className="text-[11px] p-2 rounded-lg bg-white/60 border border-teal-100/30">
                                    <p className="font-bold text-gray-700">{med.name} <span className="font-medium opacity-60">({med.dosage})</span></p>
                                    <p className="text-[9px] opacity-60 mt-0.5">
                                      {med.timing?.join(" + ")} · {med.intake === 'after_food' ? 'After Food' : 'Before Food'}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}

                            {record.notes && (
                              <div className="mt-2">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Notes</p>
                                <p className="text-xs text-gray-600 italic">"{record.notes}"</p>
                              </div>
                            )}

                            {record.followUpDate && (
                              <div className="mt-3 pt-3 border-t border-teal-100/30 flex justify-between items-center">
                                <p className="text-[10px] font-bold text-orange-600 uppercase tracking-widest">Suggested Follow-up</p>
                                <p className="text-[10px] font-bold text-orange-700 bg-orange-50 px-2 py-0.5 rounded-full">
                                  {record.followUpDate} @ {record.followUpSlot}
                                </p>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>

          </div>
        </Modal>
      )}

      {/* ── MODAL: Allocate Emergency Bed ────────────────────────────────────── */}
      {allocateTarget && (
        <Modal onClose={() => setAllocateTarget(null)}>
          <h3 className="font-bold text-gray-800 text-lg mb-1">Allocate Emergency Bed</h3>
          <p className="text-sm text-gray-500 mb-1">
            Assign <strong>Bed {emergencyBedsAvailable[0]?.bedNumber} ({emergencyBedsAvailable[0]?.ward})</strong> to{" "}
            <strong>{allocateTarget.patientName}</strong>?
          </p>
          <p className="text-xs text-red-500 bg-red-50 rounded-lg px-3 py-2 mb-5">
            This will mark the bed as occupied and move the patient to admitted status.
          </p>
          <div className="flex gap-3">
            <button onClick={() => setAllocateTarget(null)}
              className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50">
              Cancel
            </button>
            <button onClick={() => allocateEmergencyBed(allocateTarget)}
              className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold">
              Confirm Allocation
            </button>
          </div>
        </Modal>
      )}

      {/* ── MODAL: Discharge Confirmation ────────────────────────────────────── */}
      {dischargeTarget && (
        <Modal onClose={() => setDischargeTarget(null)}>
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4"
            style={{ background: "linear-gradient(135deg, rgba(45,122,90,0.18), rgba(74,222,128,0.12))", border: "1px solid rgba(74,222,128,0.30)", boxShadow: "0 4px 16px rgba(45,122,90,0.12)" }}>
            <svg className="w-7 h-7 text-teal-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </div>
          <h3 className="font-bold text-gray-800 text-xl mb-1 text-center" style={{ fontFamily: "Georgia, serif" }}>
            Discharge Patient
          </h3>
          <p className="text-sm text-gray-500 mb-4 text-center">
            You are about to discharge{" "}
            <strong className="text-teal-700">{dischargeTarget.patientName}</strong>
          </p>
          <div className="rounded-xl px-4 py-3 mb-4 text-sm font-semibold text-center"
            style={{ background: "rgba(254,243,199,0.70)", backdropFilter: "blur(8px)", border: "1px solid rgba(253,224,71,0.45)", color: "#92400e" }}>
            ⚕️ Has the doctor approved this discharge?
          </div>
          <div className="flex gap-3">
            <button onClick={() => setDischargeTarget(null)}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold transition"
              style={{ background: "rgba(255,255,255,0.65)", backdropFilter: "blur(8px)", border: "1px solid rgba(200,220,200,0.55)", color: "#4b5563" }}>
              Cancel
            </button>
              <button onClick={() => dischargePatient(dischargeTarget)} disabled={dischargeLoading}
                className="flex-1 py-2.5 rounded-xl text-green-700 text-sm font-bold transition disabled:opacity-60 bg-green-100 hover:bg-green-200">
                {dischargeLoading ? "Discharging…" : "Yes, Discharge"}
              </button>
          </div>
        </Modal>
      )}

      {/* ── MODAL: No-Show Confirmation ───────────────────────────────────────── */}
      {noShowTarget && (
        <Modal onClose={() => setNoShowTarget(null)}>
          <div className="w-12 h-12 rounded-xl bg-yellow-100 flex items-center justify-center mx-auto mb-3">
            <span className="text-2xl">⏰</span>
          </div>
          <h3 className="font-bold text-gray-800 text-lg mb-1 text-center">Remove No-Show Patient</h3>
          <p className="text-sm text-gray-500 mb-4 text-center">
            Remove <strong>{noShowTarget.patientName}</strong> from the queue?<br />
            <span className="text-xs">Slot: {noShowTarget.slotTime} · Grace period of {GRACE_MINUTES} min has passed.</span>
          </p>
          <div className="flex gap-3">
            <button onClick={() => setNoShowTarget(null)}
              className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50">
              Cancel
            </button>
            <button onClick={() => removeNoShow(noShowTarget)} disabled={noShowLoading}
              className="flex-1 py-2.5 rounded-xl bg-yellow-600 hover:bg-yellow-700 disabled:opacity-60 text-white text-sm font-bold">
              {noShowLoading ? "Removing…" : "Remove from Queue"}
            </button>
          </div>
        </Modal>
      )}

        {removeTarget && (
          <Modal onClose={() => setRemoveTarget(null)}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3 ${
              removeTarget.priority === "emergency" ? "bg-red-100" : "bg-gray-100"
            }`}>
              <svg className={`w-6 h-6 ${removeTarget.priority === "emergency" ? "text-red-500" : "text-gray-500"}`}
                fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6" />
              </svg>
            </div>
            <h3 className="font-bold text-gray-800 text-lg mb-1 text-center">Remove from Queue</h3>
            <p className="text-sm text-gray-500 mb-3 text-center">
              Remove <strong>{removeTarget.patientName}</strong> from the OPD queue?
            </p>
            <div className="flex gap-3">
              <button onClick={() => setRemoveTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={() => removeFromQueue(removeTarget)} disabled={removeLoading}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold">
                {removeLoading ? "Removing…" : "Yes, Remove"}
              </button>
            </div>
          </Modal>
        )}

        {/* ── MODAL: Add Bed ─────────────────────────────────────────────────── */}
        {addBedModal && (
          <Modal onClose={() => setAddBedModal(false)}>
            <h3 className="font-bold text-gray-800 text-lg mb-4">Add New Bed</h3>
            <form onSubmit={addBed} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Bed Number / Label *</label>
                <input
                  type="text"
                  value={addBedForm.bedNumber}
                  onChange={(e) => setAddBedForm((p) => ({ ...p, bedNumber: e.target.value }))}
                  placeholder="e.g. B-05 or ICU-3"
                  required
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Ward</label>
                <input
                  type="text"
                  value={addBedForm.ward}
                  onChange={(e) => setAddBedForm((p) => ({ ...p, ward: e.target.value }))}
                  placeholder="e.g. General, ICU, Emergency"
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Type</label>
                <select
                  value={addBedForm.reservedFor}
                  onChange={(e) => setAddBedForm((p) => ({ ...p, reservedFor: e.target.value }))}
                  className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500">
                  <option value="general">General</option>
                  <option value="emergency">Emergency Reserved</option>
                </select>
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setAddBedModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50">
                  Cancel
                </button>
                <button type="submit" disabled={addBedLoading}
                  className="flex-1 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-sm font-bold">
                  {addBedLoading ? "Adding…" : "Add Bed"}
                </button>
              </div>
            </form>
          </Modal>
        )}

        {/* ── MODAL: Remove Bed ──────────────────────────────────────────────── */}
        {removeBedTarget && (
          <Modal onClose={() => setRemoveBedTarget(null)}>
            <div className="w-12 h-12 rounded-xl bg-red-100 flex items-center justify-center mx-auto mb-3">
              <span className="text-2xl">🛏️</span>
            </div>
            <h3 className="font-bold text-gray-800 text-lg mb-1 text-center">Remove Bed</h3>
            <p className="text-sm text-gray-500 mb-3 text-center">
              Remove <strong>Bed {removeBedTarget.bedNumber}</strong> ({removeBedTarget.ward}) from the system?
            </p>
            <div className="flex gap-3">
              <button onClick={() => setRemoveBedTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50">
                Cancel
              </button>
              <button onClick={() => removeBed(removeBedTarget)} disabled={removeBedLoading}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold">
                {removeBedLoading ? "Removing…" : "Yes, Remove Bed"}
              </button>
            </div>
          </Modal>
        )}

        {/* ── MODAL: Appear / Not Appear ─────────────────────────────────────── */}
        {appearTarget && (
          <Modal onClose={() => setAppearTarget(null)}>
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3 ${
              appearTarget.action ? "bg-green-100" : "bg-orange-100"
            }`}>
              <span className="text-2xl">{appearTarget.action ? "✅" : "❌"}</span>
            </div>
            <h3 className="font-bold text-gray-800 text-lg mb-1 text-center">
              Mark as {appearTarget.action ? "Appeared" : "Not Appeared"}
            </h3>
            <p className="text-sm text-gray-500 mb-5 text-center">
              Mark <strong>{appearTarget.appt.patientName}</strong> as{" "}
              <strong>{appearTarget.action ? "Appeared" : "Not Appeared"}</strong>?
            </p>
            <div className="flex gap-3">
              <button onClick={() => setAppearTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50">
                Cancel
              </button>
              <button
                onClick={() => markAppear(appearTarget.appt, appearTarget.action)}
                disabled={appearLoading}
                className={`flex-1 py-2.5 rounded-xl text-white text-sm font-bold disabled:opacity-60 ${
                  appearTarget.action ? "bg-green-600 hover:bg-green-700" : "bg-orange-500 hover:bg-orange-600"
                }`}>
                {appearLoading ? "Saving…" : "Confirm"}
              </button>
            </div>
          </Modal>
          )}
      </div>
    );
}

// ── Print prescription ──────────────────────────────────────────────────────
function printPrescription(rx) {
  const timingEmoji = { "Morning": "\uD83C\uDF05", "Afternoon": "\u2600\uFE0F", "Night": "\uD83C\uDF19", "Evening": "\uD83C\uDF06" };
  const intakeLabel = { after_food: "After Food", before_food: "Before Food", with_food: "With Food" };
  const html = `<html><head><title>Prescription</title>
  <style>
    body{font-family:Arial,sans-serif;max-width:600px;margin:40px auto;color:#1a1a2e;}
    h1{color:#1d4ed8;margin:0;}.sub{color:#6b7280;font-size:13px;}
    hr{border:none;border-top:2px solid #1d4ed8;margin:12px 0;}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0;}
    .box{background:#f8fafc;border-radius:8px;padding:12px;}
    .label{font-size:10px;text-transform:uppercase;color:#94a3b8;font-weight:700;letter-spacing:.05em;}
    .val{font-weight:700;font-size:14px;margin-top:2px;}
    .diag{background:#fefce8;border:1px solid #fde68a;border-radius:8px;padding:12px 16px;margin:12px 0;font-weight:700;}
    .med{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin:8px 0;display:flex;gap:12px;align-items:flex-start;}
    .num{width:28px;height:28px;border-radius:50%;background:#1d4ed8;color:white;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
    .tag{display:inline-block;background:#e0f2fe;color:#0369a1;border-radius:20px;padding:2px 10px;font-size:11px;font-weight:600;margin:2px;}
    .notes{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px;margin:12px 0;font-size:13px;}
    .footer{text-align:center;margin-top:24px;font-size:11px;color:#94a3b8;}
    @media print{body{margin:20px;}}
  </style></head><body>
  <h1>City Hospital</h1>
  <p class="sub">OPD Prescription · Ref: ${rx.id?.slice(0,8).toUpperCase()}</p>
  <div style="text-align:right;margin-top:-40px;font-size:12px;color:#64748b;">
    Date: ${rx.createdAt?.toDate ? rx.createdAt.toDate().toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"}) : new Date().toLocaleDateString()}
  </div>
  <hr/>
  <div class="grid">
    <div class="box"><div class="label">Patient</div><div class="val">${rx.patientName}</div><div style="font-size:12px;color:#6b7280;margin-top:2px;">${rx.patientAge||""} ${rx.patientAge?"yrs":""} · ${rx.patientGender||""}</div></div>
    <div class="box"><div class="label">Prescribed By</div><div class="val">Dr. ${rx.doctorName}</div><div style="font-size:12px;color:#6b7280;margin-top:2px;">City Hospital · OPD</div></div>
  </div>
  <div class="label" style="margin-bottom:4px;">Diagnosis</div>
  <div class="diag">${rx.diagnosis||"—"}</div>
  <div class="label" style="margin:12px 0 6px;">Prescribed Medicines (${rx.medicines?.length||0})</div>
  ${(rx.medicines||[]).map((m,i)=>`
    <div class="med">
      <div class="num">${i+1}</div>
      <div>
        <div style="font-weight:700;font-size:14px;">${m.name}</div>
        <div style="font-size:12px;color:#6b7280;margin:2px 0;">${m.dosage||""}</div>
        <div>${(m.timing||[]).map(t=>`<span class="tag">${timingEmoji[t]||""} ${t}</span>`).join("")}
        ${m.intake?`<span class="tag" style="background:#dcfce7;color:#15803d;">${intakeLabel[m.intake]||m.intake}</span>`:""}</div>
      </div>
    </div>`).join("")}
  ${rx.notes?`<div class="label" style="margin:12px 0 4px;">Doctor's Notes</div><div class="notes">${rx.notes}</div>`:""}
  ${rx.followUp&&rx.followUpDate?`<div class="notes" style="background:#fff7ed;border-color:#fed7aa;">📅 <strong>Follow-up Scheduled:</strong> ${rx.followUpDate}${rx.followUpSlot?" at "+rx.followUpSlot:""}</div>`:""}
  <hr/>
  <div class="footer">City Hospital · This prescription is valid for 30 days · Keep this document safe</div>
  </body></html>`;
  const w = window.open("", "_blank");
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 500);
}

function Modal({ children, onClose }) {
  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 p-4"
      style={{ background: "rgba(20,40,20,0.35)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}
      onClick={onClose}>
      <div className="rounded-2xl w-full max-w-sm p-6"
        style={{ background: "rgba(255,252,248,0.92)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(200,230,210,0.45)", boxShadow: "0 16px 48px rgba(40,80,40,0.18)" }}
        onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function BedCard({ bed, onStatusChange, onRemove }) {
  const statusColors = {
    available: { bgStyle: { background: "rgba(220,252,231,0.50)", border: "1px solid rgba(134,239,172,0.40)", backdropFilter: "blur(10px)" }, dot: "bg-green-500", text: "text-green-700", pillBg: "rgba(220,252,231,0.70)", pillBorder: "1px solid rgba(134,239,172,0.40)", label: "Available" },
    occupied:  { bgStyle: { background: "rgba(254,226,226,0.50)", border: "1px solid rgba(252,165,165,0.40)", backdropFilter: "blur(10px)" }, dot: "bg-red-500",   text: "text-red-700",   pillBg: "rgba(254,226,226,0.70)", pillBorder: "1px solid rgba(252,165,165,0.40)", label: "Occupied"  },
    cleaning:  { bgStyle: { background: "rgba(254,249,195,0.50)", border: "1px solid rgba(253,224,71,0.40)",  backdropFilter: "blur(10px)" }, dot: "bg-yellow-500", text: "text-yellow-700", pillBg: "rgba(254,249,195,0.70)", pillBorder: "1px solid rgba(253,224,71,0.40)",  label: "Cleaning" },
  };
  const c = statusColors[bed.status] || statusColors.available;
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl p-3 relative" style={c.bgStyle}>
      <div className="flex items-center justify-between mb-1">
        <span className="font-bold text-gray-800 text-sm">Bed {bed.bedNumber}</span>
        <div className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${c.dot}`} />
          <button
            onClick={() => onRemove(bed)}
            title="Remove bed"
            className="text-gray-300 hover:text-red-500 transition text-xs leading-none font-bold">
            ✕
          </button>
        </div>
      </div>
      <p className="text-xs text-gray-500 mb-2">{bed.ward || "General"}</p>
      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${c.text}`}
        style={{ background: c.pillBg, border: c.pillBorder }}>
        {c.label}
      </span>
      {bed.patientName && <p className="text-xs text-gray-500 mt-1.5 truncate">👤 {bed.patientName}</p>}
      <button onClick={() => setOpen(!open)}
        className="mt-2 w-full text-xs text-gray-500 hover:text-teal-600 font-semibold">
        Change Status ▾
      </button>
      {open && (
        <div className="absolute z-10 bottom-full left-0 mb-1 rounded-xl shadow-lg p-1 w-36"
          style={{ background: "rgba(255,255,255,0.88)", backdropFilter: "blur(16px)", border: "1px solid rgba(200,230,210,0.40)" }}>
          {["available", "occupied", "cleaning"].map((s) => (
            <button key={s} onClick={() => { onStatusChange(bed.id, s); setOpen(false); }}
              className={`w-full text-left text-xs px-3 py-2 rounded-lg hover:bg-white/60 font-semibold capitalize ${
                bed.status === s ? "text-teal-600" : "text-gray-700"
              }`}>
              {bed.status === s ? "✓ " : ""}{s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StatPill({ label, value, color, pulse = false }) {
  const styles = {
    blue:   { background: "rgba(219,234,254,0.55)", border: "1px solid rgba(147,197,253,0.35)", backdropFilter: "blur(10px)", color: "#1d4ed8" },
    red:    { background: "rgba(254,226,226,0.55)", border: "1px solid rgba(252,165,165,0.35)", backdropFilter: "blur(10px)", color: "#b91c1c" },
    green:  { background: "rgba(220,252,231,0.55)", border: "1px solid rgba(134,239,172,0.35)", backdropFilter: "blur(10px)", color: "#15803d" },
    orange: { background: "rgba(255,237,213,0.55)", border: "1px solid rgba(253,186,116,0.35)", backdropFilter: "blur(10px)", color: "#c2410c" },
    purple: { background: "rgba(243,232,255,0.55)", border: "1px solid rgba(216,180,254,0.35)", backdropFilter: "blur(10px)", color: "#7e22ce" },
  };
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full" style={styles[color]}>
      {pulse && <span className={`w-1.5 h-1.5 rounded-full ${color === "red" ? "bg-red-500" : "bg-blue-500"} animate-pulse`} />}
      <span className="font-extrabold text-lg leading-none">{value}</span>
      <span className="text-xs font-semibold opacity-80">{label}</span>
    </div>
  );
}

function StatBox({ label, value, color }) {
  const styles = {
    green:  { background: "rgba(220,252,231,0.55)", border: "1px solid rgba(134,239,172,0.35)", backdropFilter: "blur(10px)", color: "#15803d" },
    red:    { background: "rgba(254,226,226,0.55)", border: "1px solid rgba(252,165,165,0.35)", backdropFilter: "blur(10px)", color: "#b91c1c" },
    yellow: { background: "rgba(254,249,195,0.55)", border: "1px solid rgba(253,224,71,0.35)",  backdropFilter: "blur(10px)", color: "#a16207" },
  };
  return (
    <div className="px-4 py-2 rounded-xl text-center" style={styles[color]}>
      <div className="text-2xl font-extrabold leading-none">{value}</div>
      <div className="text-xs font-semibold mt-0.5 opacity-80">{label}</div>
    </div>
  );
}

function Badge({ color, children }) {
  const colors = {
    red:    "bg-red-100 text-red-700",
    blue:   "bg-blue-100 text-blue-700",
    gray:   "bg-gray-100 text-gray-600",
    green:  "bg-green-100 text-green-700",
    yellow: "bg-yellow-100 text-yellow-800",
    purple: "bg-purple-100 text-purple-700",
  };
  return (
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${colors[color] || colors.gray}`}>
      {children}
    </span>
  );
}
