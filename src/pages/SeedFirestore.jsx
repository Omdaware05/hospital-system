import { useState } from "react";
import {
  collection,
  addDoc,
  setDoc,
  doc,
  serverTimestamp,
  getDocs,
  deleteDoc,
    Timestamp,
  } from "firebase/firestore";
  import {
    ref,
    set as setRTDB,
  } from "firebase/database";
  import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
  } from "firebase/auth";
  import { auth, db, rtdb } from "../firebase";

// ─── helpers ─────────────────────────────────────────────────────────────────

function pushLog(set, msg, type = "info") {
  set((prev) => [...prev, { msg, type, ts: Date.now() }]);
}

async function clearCollection(name) {
  const snap = await getDocs(collection(db, name));
  await Promise.all(snap.docs.map((d) => deleteDoc(doc(db, name, d.id))));
  return snap.size;
}

function today() {
  return new Date().toISOString().split("T")[0];
}

function todayAt(h, m, pm = false) {
  const d = new Date();
  let hour = h;
  if (pm && h !== 12) hour += 12;
  if (!pm && h === 12) hour = 0;
  d.setHours(hour, m, 0, 0);
  return Timestamp.fromDate(d);
}

// ─── main component ───────────────────────────────────────────────────────────

export default function SeedFirestore() {
  const [logs, setLogs] = useState([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);

  async function seed() {
    setRunning(true);
    setDone(false);
    setLogs([]);
    const push = (msg, type) => pushLog(setLogs, msg, type);
    const TODAY = today();

    try {
      // ══════════════════════════════════════════════════════════════════════
      // STEP 1 — WIPE ALL EXISTING DATA
      // ══════════════════════════════════════════════════════════════════════
      push("Clearing existing Firestore data…");
      for (const col of ["beds", "appointments", "prescriptions", "users", "helpline_calls"]) {
        try {
          const n = await clearCollection(col);
          if (n > 0) push(`  ✓ Cleared ${col} (${n} docs removed)`, "warn");
          else push(`  — ${col} was already empty`);
        } catch {
          // collection may not exist — skip
        }
      }
      push("✓ All collections cleared", "success");

      // ══════════════════════════════════════════════════════════════════════
      // STEP 2 — BEDS  (4 beds: 2 General · 1 Emergency · 1 ICU)
      //
      // Schema: bedNumber, ward, reservedFor, status,
      //         patientId, patientName, admittedAt, assignedAt
      // ══════════════════════════════════════════════════════════════════════
      push("Creating 4 beds…");

      const bedDefs = [
        { bedNumber: 1, ward: "General",   reservedFor: "general"   },
        { bedNumber: 2, ward: "General",   reservedFor: "general"   },
        { bedNumber: 3, ward: "Emergency", reservedFor: "emergency" },
        { bedNumber: 4, ward: "ICU",       reservedFor: "general"   },
      ];

      for (const b of bedDefs) {
        await addDoc(collection(db, "beds"), {
          bedNumber:   b.bedNumber,
          ward:        b.ward,
          reservedFor: b.reservedFor,
          status:      "available",
          patientId:   null,
          patientName: null,
          admittedAt:  null,
          assignedAt:  null,
        });
      }

      push("✓ 4 beds created — all available  (2 General · 1 Emergency · 1 ICU)", "success");

      // ══════════════════════════════════════════════════════════════════════
      // STEP 3 — USERS (4 users: 1 doctor · 1 assistant · 2 patients)
      //
      // Schema: uid, name, email, phone, role, specialization?,
      //         age?, gender?, createdAt
      // ══════════════════════════════════════════════════════════════════════

      // ── Doctor 1 (General Physician) ───────────────────────────────────
      push("Creating Doctor 1 (General Physician)…");
      let doctor1Uid;
      try {
        const c = await createUserWithEmailAndPassword(auth, "doctor@hospital.com", "Doctor@123");
        doctor1Uid = c.user.uid;
      } catch (e) {
        if (e.code === "auth/email-already-in-use") {
          push("  Doctor 1 auth exists — re-using UID…", "warn");
          const s = await signInWithEmailAndPassword(auth, "doctor@hospital.com", "Doctor@123");
          doctor1Uid = s.user.uid;
        } else throw e;
      }
      await setDoc(doc(db, "users", doctor1Uid), {
        uid:            doctor1Uid,
        name:           "Dr. Naresh Trehan",
        email:          "doctor@hospital.com",
        phone:          null,
        role:           "doctor",
        doctorType:     "general",
        specialization: "General Physician",
        createdAt:      serverTimestamp(),
      });
      push("✓ Doctor 1 ready  →  doctor@hospital.com  /  Doctor@123", "success");

      // ── Doctor 2 (Orthopedic Specialist) ─────────────────────────────
      push("Creating Doctor 2 (Orthopedic Specialist)…");
      let doctor2Uid;
      try {
        const c = await createUserWithEmailAndPassword(auth, "ortho@hospital.com", "Ortho@123");
        doctor2Uid = c.user.uid;
      } catch (e) {
        if (e.code === "auth/email-already-in-use") {
          push("  Doctor 2 auth exists — re-using UID…", "warn");
          const s = await signInWithEmailAndPassword(auth, "ortho@hospital.com", "Ortho@123");
          doctor2Uid = s.user.uid;
        } else throw e;
      }
      await setDoc(doc(db, "users", doctor2Uid), {
        uid:            doctor2Uid,
        name:           "Dr. Ashok Seth",
        email:          "ortho@hospital.com",
        phone:          null,
        role:           "doctor",
        doctorType:     "orthopedic",
        specialization: "Orthopedic Specialist",
        createdAt:      serverTimestamp(),
      });
      push("✓ Doctor 2 ready  →  ortho@hospital.com  /  Ortho@123", "success");

      // ── Assistant (Reception) ────────────────────────────────────────────
      push("Creating Reception account…");
      let receptionUid;
      try {
        const c = await createUserWithEmailAndPassword(auth, "reception@hospital.com", "123456");
        receptionUid = c.user.uid;
      } catch (e) {
        if (e.code === "auth/email-already-in-use") {
          push("  Reception auth exists — re-using UID…", "warn");
          const s = await signInWithEmailAndPassword(auth, "reception@hospital.com", "123456");
          receptionUid = s.user.uid;
        } else throw e;
      }
      await setDoc(doc(db, "users", receptionUid), {
        uid:       receptionUid,
        name:      "Reception Desk",
        email:     "reception@hospital.com",
        phone:     null,
        role:      "assistant",
        createdAt: serverTimestamp(),
      });
      push("✓ Reception ready  →  reception@hospital.com  /  123456", "success");

      // ── Patient 1 ────────────────────────────────────────────────────────
      push("Creating Patient 1 account — Ali Khan…");
      let patient1Uid;
      try {
        const c = await createUserWithEmailAndPassword(auth, "patient@hospital.com", "Patient@123");
        patient1Uid = c.user.uid;
      } catch (e) {
        if (e.code === "auth/email-already-in-use") {
          push("  Patient 1 auth exists — re-using UID…", "warn");
          const s = await signInWithEmailAndPassword(auth, "patient@hospital.com", "Patient@123");
          patient1Uid = s.user.uid;
        } else throw e;
      }
      await setDoc(doc(db, "users", patient1Uid), {
        uid:       patient1Uid,
        name:      "Ali Khan",
        email:     "patient@hospital.com",
        phone:     "03001234567",
        age:       32,
        gender:    "Male",
        role:      "patient",
        createdAt: serverTimestamp(),
      });
      push("✓ Patient 1 ready  →  patient@hospital.com  /  Patient@123", "success");

      // ── Patient 2 ────────────────────────────────────────────────────────
      push("Creating Patient 2 account — Fatima Malik…");
      let patient2Uid;
      try {
        const c = await createUserWithEmailAndPassword(auth, "patient2@hospital.com", "Patient@123");
        patient2Uid = c.user.uid;
      } catch (e) {
        if (e.code === "auth/email-already-in-use") {
          push("  Patient 2 auth exists — re-using UID…", "warn");
          const s = await signInWithEmailAndPassword(auth, "patient2@hospital.com", "Patient@123");
          patient2Uid = s.user.uid;
        } else throw e;
      }
      await setDoc(doc(db, "users", patient2Uid), {
        uid:       patient2Uid,
        name:      "Fatima Malik",
        email:     "patient2@hospital.com",
        phone:     "03012345678",
        age:       28,
        gender:    "Female",
        role:      "patient",
        createdAt: serverTimestamp(),
      });
      push("✓ Patient 2 ready  →  patient2@hospital.com  /  Patient@123", "success");

      // ══════════════════════════════════════════════════════════════════════
      // STEP 4 — APPOINTMENTS (4 appointments for today)
      //
      // Schema: patientId, patientName, age, gender, phone, address,
      //         symptoms[], type, priority, status, opdDate, slotTime,
      //         doctorId, consultationStartTime, consultationEndTime,
      //         consultationDuration, checkInTime, prescriptionId,
      //         bedId, bedNumber, admittedAt,
      //         followUpFor, followUpDate, followUpSlot, createdAt
      // ══════════════════════════════════════════════════════════════════════
      push(`Creating 4 appointments for today (${TODAY})…`);

        // 1. Ali Khan — online · normal · waiting
        const appt1 = await addDoc(collection(db, "appointments"), {
          patientId:             patient1Uid,
          patientName:           "Ali Khan",
          age:                   32,
          gender:                "Male",
          phone:                 "03001234567",
          address:               "12 Garden Town, Lahore",
          symptoms:              ["Fever", "Headache"],
          specialtyCategory:     "medical",
          assignedDoctorType:    "general",
          type:                  "online",
          priority:              "normal",
          status:                "waiting",
          opdDate:               TODAY,
          slotTime:              "09:00 AM",
          doctorId:              doctor1Uid,
          consultationStartTime: null,
          consultationEndTime:   null,
          consultationDuration:  null,
          checkInTime:           todayAt(8, 55),
          prescriptionId:        null,
          bedId:                 null,
          bedNumber:             null,
          admittedAt:            null,
          followUpFor:           null,
          followUpDate:          null,
          followUpSlot:          null,
          createdAt:             serverTimestamp(),
        });
        push(`✓ Appt 1: Ali Khan — online · waiting · 09:00 AM  (${appt1.id.slice(0, 8)})`, "success");

        // 2. Fatima Malik — online · normal · waiting
        const appt2 = await addDoc(collection(db, "appointments"), {
          patientId:             patient2Uid,
          patientName:           "Fatima Malik",
          age:                   28,
          gender:                "Female",
          phone:                 "03012345678",
          address:               "44 Model Town, Lahore",
          symptoms:              ["Cough", "Cold"],
          specialtyCategory:     "medical",
          assignedDoctorType:    "general",
          type:                  "online",
          priority:              "normal",
          status:                "waiting",
          opdDate:               TODAY,
          slotTime:              "09:30 AM",
          doctorId:              doctor1Uid,
          consultationStartTime: null,
          consultationEndTime:   null,
          consultationDuration:  null,
          checkInTime:           todayAt(9, 25),
          prescriptionId:        null,
          bedId:                 null,
          bedNumber:             null,
          admittedAt:            null,
          followUpFor:           null,
          followUpDate:          null,
          followUpSlot:          null,
          createdAt:             serverTimestamp(),
        });
        push(`✓ Appt 2: Fatima Malik — online · waiting · 09:30 AM  (${appt2.id.slice(0, 8)})`, "success");

        // 3. Ramesh Kumar — offline · normal · waiting
        const appt3 = await addDoc(collection(db, "appointments"), {
          patientId:             null,
          patientName:           "Ramesh Kumar",
          age:                   55,
          gender:                "Male",
          phone:                 "03023456789",
          address:               "7 DHA Phase 5, Lahore",
          symptoms:              ["Back Pain"],
          specialtyCategory:     "orthopedic",
          assignedDoctorType:    "orthopedic",
          type:                  "offline",
          priority:              "normal",
          status:                "waiting",
          opdDate:               TODAY,
          slotTime:              "10:00 AM",
          doctorId:              doctor2Uid,
          consultationStartTime: null,
          consultationEndTime:   null,
          consultationDuration:  null,
          checkInTime:           null,
          prescriptionId:        null,
          bedId:                 null,
          bedNumber:             null,
          admittedAt:            null,
          followUpFor:           null,
          followUpDate:          null,
          followUpSlot:          null,
          createdAt:             serverTimestamp(),
        });
        push(`✓ Appt 3: Ramesh Kumar — offline · waiting · 10:00 AM  (${appt3.id.slice(0, 8)})`, "success");

        // 4. Emergency walk-in — offline · emergency · waiting
        const appt4 = await addDoc(collection(db, "appointments"), {
          patientId:             null,
          patientName:           "Emergency Case",
          age:                   45,
          gender:                "Male",
          phone:                 "03009999999",
          address:               "",
          symptoms:              ["Accident", "Bleeding"],
          specialtyCategory:     "orthopedic",
          assignedDoctorType:    "orthopedic",
          type:                  "offline",
          priority:              "emergency",
          status:                "waiting",
          opdDate:               TODAY,
          slotTime:              "Walk-in",
          doctorId:              doctor2Uid,
          consultationStartTime: null,
          consultationEndTime:   null,
          consultationDuration:  null,
          checkInTime:           todayAt(9, 2),
          prescriptionId:        null,
            bedId:                 null,
            bedNumber:             null,
            admittedAt:            null,
            followUpFor:           null,
            followUpDate:          null,
            followUpSlot:          null,
            emergencyLocation: {
              lat: 20.8818647,
              lng: 77.74717299999999,
              accuracy: 10,
              source: "seed_simulation",
              capturedAt: Date.now()
            },
            createdAt:             serverTimestamp(),
          });
          push(`✓ Appt 4: Emergency Case — offline · emergency · Walk-in  (${appt4.id.slice(0, 8)})`, "success");
  
          // ── Helpline calls logs ───────────────────────────────────────────
          push("Creating 2 sample helpline calls logs…");
          await addDoc(collection(db, "helpline_calls"), {
            patientId: patient1Uid,
            patientName: "Ali Khan",
            symptoms: ["Fever", "Headache"],
            priority: "normal",
            emergencyDetected: false,
            source: "ai_helpline",
            createdAt: serverTimestamp()
          });
          await addDoc(collection(db, "helpline_calls"), {
            patientName: "Accident Victim (Simulation)",
            symptoms: ["Accident", "Bleeding"],
            priority: "emergency",
            emergencyDetected: true,
            emergencyLocation: {
              lat: 20.8818647,
              lng: 77.74717299999999,
              accuracy: 10,
              source: "seed_simulation",
              capturedAt: Date.now()
            },
            source: "ai_helpline_public",
            createdAt: serverTimestamp()
          });
          push("✓ 2 helpline call logs created", "success");

      // ══════════════════════════════════════════════════════════════════════
      // STEP 5 — PRESCRIPTIONS (4 prescriptions)
      //
      // Schema: patientId, appointmentId, doctorId, doctorName,
      //         patientName, patientAge, patientGender, patientType,
      //         diagnosis, medicines[{name, dosage, timing[], intake}],
      //         notes, followUp, followUpDate, followUpSlot, createdAt
      // ══════════════════════════════════════════════════════════════════════
      push("Creating 4 prescriptions…");

      const followUpDate = (() => {
        const d = new Date();
        d.setDate(d.getDate() + 7);
        return d.toISOString().split("T")[0];
      })();

        // Prescription 1 — Ali Khan
        await addDoc(collection(db, "prescriptions"), {
          patientId:     patient1Uid,
          appointmentId: appt1.id,
          doctorId:      doctor1Uid,
          doctorName:    "Naresh Trehan",
          patientName:   "Ali Khan",
          patientAge:    32,
          patientGender: "Male",
          patientType:   "online",
          diagnosis:     "Acute Viral Fever",
          medicines: [
            { name: "Paracetamol 500mg", dosage: "1 tablet", timing: ["Morning", "Afternoon", "Night"], intake: "after_food" },
            { name: "Cetirizine 10mg",   dosage: "1 tablet", timing: ["Night"],                         intake: "before_food" },
          ],
          notes:        "Drink plenty of fluids. Take rest for 2 days.",
          followUp:     true,
          followUpDate: followUpDate,
          followUpSlot: "10:00 AM",
          createdAt:    serverTimestamp(),
        });
        push("✓ Prescription 1: Ali Khan — Acute Viral Fever", "success");

        // Prescription 2 — Fatima Malik
        await addDoc(collection(db, "prescriptions"), {
          patientId:     patient2Uid,
          appointmentId: appt2.id,
          doctorId:      doctor1Uid,
          doctorName:    "Naresh Trehan",
          patientName:   "Fatima Malik",
          patientAge:    28,
          patientGender: "Female",
          patientType:   "online",
          diagnosis:     "Upper Respiratory Tract Infection",
          medicines: [
            { name: "Amoxicillin 500mg",   dosage: "1 capsule", timing: ["Morning", "Night"],            intake: "after_food" },
            { name: "Bromhexine 8mg",      dosage: "1 tablet",  timing: ["Morning", "Afternoon", "Night"], intake: "after_food" },
          ],
          notes:        "Avoid cold drinks. Use warm water gargles twice a day.",
          followUp:     false,
          followUpDate: null,
          followUpSlot: null,
          createdAt:    serverTimestamp(),
        });
        push("✓ Prescription 2: Fatima Malik — URTI", "success");

        // Prescription 3 — Ramesh Kumar
        await addDoc(collection(db, "prescriptions"), {
          patientId:     null,
          appointmentId: appt3.id,
          doctorId:      doctor2Uid,
          doctorName:    "Ashok Seth",
          patientName:   "Ramesh Kumar",
          patientAge:    55,
          patientGender: "Male",
          patientType:   "offline",
          diagnosis:     "Severe Back Pain",
          medicines: [
            { name: "Naproxen 500mg",  dosage: "1 tablet", timing: ["Morning", "Night"],          intake: "after_food" },
            { name: "Pantoprazole 40mg",    dosage: "1 tablet", timing: ["Morning"],           intake: "before_food" },
          ],
          notes:        "Bed rest recommended. Avoid heavy lifting. Follow up in 1 week.",
          followUp:     true,
          followUpDate: followUpDate,
          followUpSlot: "09:00 AM",
          createdAt:    serverTimestamp(),
        });
        push("✓ Prescription 3: Ramesh Kumar — Severe Back Pain", "success");

        // Prescription 4 — Emergency Case
        await addDoc(collection(db, "prescriptions"), {
          patientId:     null,
          appointmentId: appt4.id,
          doctorId:      doctor2Uid,
          doctorName:    "Ashok Seth",
          patientName:   "Emergency Case",
          patientAge:    45,
          patientGender: "Male",
          patientType:   "offline",
          diagnosis:     "Traumatic Laceration",
          medicines: [
            { name: "Amoxicillin-Clavulanate 625mg", dosage: "1 tablet", timing: ["Morning", "Night"], intake: "after_food" },
            { name: "Ibuprofen 400mg",               dosage: "1 tablet", timing: ["Morning", "Afternoon", "Night"], intake: "after_food" },
          ],
          notes:        "Wound dressing every 2 days. Tetanus prophylaxis administered.",
          followUp:     true,
          followUpDate: followUpDate,
          followUpSlot: "11:00 AM",
          createdAt:    serverTimestamp(),
        });
        push("✓ Prescription 4: Emergency Case — Traumatic Laceration", "success");
  
        // ══════════════════════════════════════════════════════════════════════
        // STEP 6 — REALTIME DATABASE: AMBULANCE TRACKING
        // ══════════════════════════════════════════════════════════════════════
        push("Initializing Realtime Database Ambulance tracking…");
        await setRTDB(ref(rtdb, "ambulances/AMB_01/location"), {
          lat: 20.8818647,
          lng: 77.74717299999999,
          patientName: "John Doe (Demo)",
          emergencyType: "Cardiac Arrest",
          status: "on_the_way"
        });
        push("✓ Ambulance AMB_01 initialized in RTDB", "success");
  
        // ══════════════════════════════════════════════════════════════════════
        // DONE
        // ══════════════════════════════════════════════════════════════════════
        push("", "divider");
        push("🎉  Firestore initialized — 4 records per collection!", "success");
        push("────────────────────────────────────────────────────────────", "divider");
        push("🩺  DOCTOR 1 (Gen) →  doctor@hospital.com    /  Doctor@123");
        push("🩺  DOCTOR 2 (Ortho) →  ortho@hospital.com   /  Ortho@123");
        push("🏥  RECEPTION      →  reception@hospital.com /  123456");
        push("🧑  PATIENT 1      →  patient@hospital.com   /  Patient@123");
        push("🧑  PATIENT 2      →  patient2@hospital.com  /  Patient@123");
        push("────────────────────────────────────────────────────────────", "divider");
        push(`📅  Date used: ${TODAY}`);
        push("🛏   beds          →  4 records  (available)");
        push("👤  users          →  4 records  (doctor · reception · 2 patients)");
        push("📋  appointments   →  4 records  (3 normal · 1 emergency)");
        push("💊  prescriptions  →  4 records");
        push("📞  helpline_calls →  2 records  (logs with location data)");
        push("────────────────────────────────────────────────────────────", "divider");

      setDone(true);
    } catch (err) {
      push(`❌ Error: ${err.message}`, "error");
      console.error(err);
    }

    setRunning(false);
  }

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col items-center justify-start py-12 px-4">
      <div className="w-full max-w-2xl">

        {/* Header */}
        <div className="mb-8 text-center">
          <div className="text-4xl mb-2">🏥</div>
          <h1 className="text-2xl font-bold text-white">Hospital System — Firestore Setup</h1>
          <p className="text-gray-400 text-sm mt-1">
            Clean reset · 4 records per collection · beds · users · appointments · prescriptions
          </p>
        </div>

        {/* Schema reference */}
        <div className="bg-gray-900 border border-gray-700 rounded-xl p-5 mb-6 text-xs font-mono text-gray-400 space-y-3">
          <p className="text-gray-300 font-semibold text-sm font-sans">📦 Collections seeded (4 records each)</p>

          <div>
            <span className="text-blue-400 font-bold">beds</span>
            <span className="ml-2 text-gray-500">
              {"{ bedNumber, ward, reservedFor, status, patientId, patientName, admittedAt, assignedAt }"}
            </span>
          </div>

          <div>
            <span className="text-green-400 font-bold">users</span>
            <span className="ml-2 text-gray-500">
              {"{ uid, name, email, phone, role, specialization?, age?, gender?, createdAt }"}
            </span>
          </div>

            <div>
              <span className="text-yellow-400 font-bold">appointments</span>
              <span className="ml-2 text-gray-500">
                {"{ patientId, patientName, age, gender, phone, address, symptoms[], type,"}
              </span>
              <br />
              <span className="ml-2 text-gray-500">
                {"  priority, status, opdDate, slotTime, doctorId, emergencyLocation?,"}
              </span>
              <br />
              <span className="ml-2 text-gray-500">
                {"  consultationStartTime, consultationEndTime, consultationDuration,"}
              </span>
              <br />
              <span className="ml-2 text-gray-500">
                {"  checkInTime, prescriptionId, bedId, bedNumber, admittedAt, followUpFor, ... }"}
              </span>
            </div>

          <div>
            <span className="text-pink-400 font-bold">prescriptions</span>
            <span className="ml-2 text-gray-500">
              {"{ patientId, appointmentId, doctorId, doctorName, patientName, patientAge,"}
            </span>
            <br />
            <span className="ml-2 text-gray-500">
              {"  patientGender, patientType, diagnosis, medicines[{name,dosage,timing[],intake}],"}
            </span>
            <br />
            <span className="ml-2 text-gray-500">
              {"  notes, followUp, followUpDate, followUpSlot, createdAt }"}
            </span>
          </div>

          <div className="border-t border-gray-800 pt-3 text-gray-500">
            <span className="text-emerald-400 font-bold">status: </span>
            waiting · in_consultation · completed · admitted · cancelled · no_show · scheduled · discharged
          </div>
          <div className="text-gray-500">
            <span className="text-emerald-400 font-bold">roles: </span>
            doctor → /doctor &nbsp;·&nbsp; assistant → /assistant &nbsp;·&nbsp; patient → /dashboard
          </div>
        </div>

        {/* Warning banner */}
        <div className="bg-red-950 border border-red-700 rounded-xl px-5 py-3 mb-6 text-sm text-red-300">
          <span className="font-bold text-red-400">⚠ Destructive: </span>
          Deletes ALL existing data in beds, users, appointments, prescriptions before re-seeding.
        </div>

        {/* Action button */}
        <button
          onClick={seed}
          disabled={running}
          className="w-full py-4 rounded-xl font-bold text-white shadow-xl transform transition-all hover:scale-[1.01] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed mb-8"
          style={{ background: "linear-gradient(135deg, #dc2626, #991b1b)" }}
        >
          {running ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              Uploading Updated Data...
            </span>
          ) : done ? "✅ SUCCESS — UPLOAD AGAIN?" : "🔥 UPLOAD UPDATED STRUCTURE"}
        </button>

        {/* Log output */}
        {logs.length > 0 && (
          <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-1 font-mono text-sm max-h-96 overflow-y-auto">
            {logs.map((l, i) =>
              l.type === "divider" ? (
                <div key={i} className="border-t border-gray-700 my-1" />
              ) : (
                <div
                  key={i}
                  className={
                    l.type === "success" ? "text-green-400"
                    : l.type === "error"  ? "text-red-400"
                    : l.type === "warn"   ? "text-yellow-400"
                    : "text-gray-300"
                  }
                >
                  {l.msg}
                </div>
              )
            )}
          </div>
        )}

        {/* Credentials card */}
        {done && (
          <div className="mt-6 bg-gray-900 border border-green-700 rounded-xl p-5">
            <p className="text-green-400 font-semibold mb-3">✅ Seeded — Login Credentials</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-500 text-xs uppercase">
                  <th className="text-left pb-2">Role</th>
                  <th className="text-left pb-2">Email</th>
                  <th className="text-left pb-2">Password</th>
                  <th className="text-left pb-2">Route</th>
                </tr>
              </thead>
                <tbody className="text-gray-300">
                  <tr className="border-t border-gray-800">
                    <td className="py-2 pr-3 text-blue-400 font-bold">🩺 Doctor 1 (Gen)</td>
                    <td className="py-2 pr-3 font-mono text-white text-xs">doctor@hospital.com</td>
                    <td className="py-2 pr-3 font-mono text-yellow-300">Doctor@123</td>
                    <td className="py-2 text-blue-300">/doctor</td>
                  </tr>
                  <tr className="border-t border-gray-800">
                    <td className="py-2 pr-3 text-indigo-400 font-bold">🩺 Doctor 2 (Ortho)</td>
                    <td className="py-2 pr-3 font-mono text-white text-xs">ortho@hospital.com</td>
                    <td className="py-2 pr-3 font-mono text-yellow-300">Ortho@123</td>
                    <td className="py-2 text-indigo-300">/doctor</td>
                  </tr>
                  <tr className="border-t border-gray-800">
                    <td className="py-2 pr-3 text-teal-400 font-bold">🏥 Reception</td>
                    <td className="py-2 pr-3 font-mono text-white text-xs">reception@hospital.com</td>
                    <td className="py-2 pr-3 font-mono text-yellow-300">123456</td>
                    <td className="py-2 text-teal-300">/assistant</td>
                  </tr>
                <tr className="border-t border-gray-800">
                  <td className="py-2 pr-3 text-green-400 font-bold">🧑 Patient 1</td>
                  <td className="py-2 pr-3 font-mono text-white text-xs">patient@hospital.com</td>
                  <td className="py-2 pr-3 font-mono text-yellow-300">Patient@123</td>
                  <td className="py-2 text-green-300">/dashboard</td>
                </tr>
                <tr className="border-t border-gray-800">
                  <td className="py-2 pr-3 text-green-400 font-bold">🧑 Patient 2</td>
                  <td className="py-2 pr-3 font-mono text-white text-xs">patient2@hospital.com</td>
                  <td className="py-2 pr-3 font-mono text-yellow-300">Patient@123</td>
                  <td className="py-2 text-green-300">/dashboard</td>
                </tr>
              </tbody>
            </table>
            <div className="mt-4 bg-gray-800 rounded-lg px-4 py-3 text-xs text-gray-400 space-y-1">
              <p>• <span className="text-white font-semibold">beds</span>: 4 records — 2 General · 1 Emergency · 1 ICU (all available)</p>
              <p>• <span className="text-white font-semibold">users</span>: 4 records — doctor · reception · Ali Khan · Fatima Malik</p>
              <p>• <span className="text-white font-semibold">appointments</span>: 4 records — 3 waiting normal · 1 emergency walk-in</p>
              <p>• <span className="text-white font-semibold">prescriptions</span>: 4 records — one per appointment</p>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
