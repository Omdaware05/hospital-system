/**
 * useQueueEngine — Production-Grade Real-Time OPD Queue Management Engine
 *
 * Implements all 20 rules from the specification:
 *  - Today-only, active-status filtering
 *  - Priority sort: emergency → FIFO by createdAt
 *  - Rolling average (N=10, adaptive)
 *  - Remaining consultation time with elapsed tracking
 *  - Estimated wait engine: remaining + (patients_ahead - 1) * avg
 *  - Delay propagation: elapsed > avg → delay added to every patient behind
 *  - Walk-in vs appointment distinction
 *  - Emergency FIFO insertion
 *  - Live metrics API
 *  - Event-driven via Firestore onSnapshot (no polling)
 */

import { useEffect, useState, useRef } from "react";
import {
  collection, query, where, onSnapshot,
} from "firebase/firestore";
import { db } from "../firebase";

// ── Constants ──────────────────────────────────────────────────────────────
const TODAY = () => new Date().toISOString().split("T")[0];
const DEFAULT_AVG_MINS = 15;
const ROLLING_N = 10;
const TICK_MS = 10_000; // re-derive time estimates every 10 s

// ── Pure sort function ─────────────────────────────────────────────────────
// Rule 3: emergency first, then FIFO by createdAt
export function sortQueue(patients) {
  return [...patients].sort((a, b) => {
    const aEmg = a.priority === "emergency" ? 0 : 1;
    const bEmg = b.priority === "emergency" ? 0 : 1;
    if (aEmg !== bEmg) return aEmg - bEmg;
    return (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0);
  });
}

// ── Rolling average (pure, rules 7) ───────────────────────────────────────
export function computeRollingAvg(completedRecords, N = ROLLING_N) {
  const valid = completedRecords
    .filter((r) => typeof r.consultationDuration === "number" && r.consultationDuration > 0)
    .sort((a, b) => (b.consultationEndTime?.seconds ?? 0) - (a.consultationEndTime?.seconds ?? 0))
    .slice(0, N);

  if (valid.length === 0) return { avgMinutes: DEFAULT_AVG_MINS, sampleSize: 0, hasData: false };

  const sum = valid.reduce((acc, r) => acc + r.consultationDuration, 0);
  return {
    avgMinutes: Math.round(sum / valid.length),
    sampleSize: valid.length,
    hasData: true,
  };
}

// ── Remaining time for current consultation (rule 8) ──────────────────────
export function computeRemaining(consultingPatient, avgMinutes, nowMs = Date.now()) {
  if (!consultingPatient) return 0;
  const start = consultingPatient.consultationStartTime?.toDate?.();
  if (!(start instanceof Date)) return avgMinutes; // just started, no timestamp yet
  const elapsedMs = Math.max(0, nowMs - start.getTime());
  const elapsedMins = elapsedMs / 60_000;
  return Math.max(0, avgMinutes - elapsedMins);
}

// ── Elapsed time for current consultation ─────────────────────────────────
export function computeElapsed(consultingPatient, nowMs = Date.now()) {
  if (!consultingPatient) return 0;
  const start = consultingPatient.consultationStartTime?.toDate?.();
  if (!(start instanceof Date)) return 0;
  return Math.max(0, (nowMs - start.getTime()) / 60_000);
}

// ── Delay detection (rule 10) ─────────────────────────────────────────────
export function computeDelay(elapsedMins, avgMinutes) {
  return Math.max(0, elapsedMins - avgMinutes);
}

// ── Estimation engine (rules 9, 11, 12, 13, 14) ───────────────────────────
// Returns Map<patientId, { estDate: Date, waitMins: number, delayMins: number }>
export function computeEstimations(sortedQueue, avgMinutes, nowMs = Date.now()) {
  const result = new Map();
  if (!sortedQueue || sortedQueue.length === 0) return result;

  const now = new Date(nowMs);
  const consulting = sortedQueue.find((p) => p.status === "in_consultation");

  const elapsedMins = computeElapsed(consulting, nowMs);
  const remainingMins = computeRemaining(consulting, avgMinutes, nowMs);
  const delayMins = computeDelay(elapsedMins, avgMinutes);

  // Consulting patient → "Now" sentinel
  if (consulting) {
    result.set(consulting.id, {
      estDate: new Date(0), // sentinel
      waitMins: 0,
      delayMins,
      isNow: true,
    });
  }

  // Cursor starts after current consultation ends
  let cursor = consulting
    ? new Date(now.getTime() + remainingMins * 60_000)
    : new Date(now);

  let patientsAhead = 0; // count of waiting patients before this one

  for (const patient of sortedQueue) {
    if (patient.status === "in_consultation") continue;

    // Rule 9: estimate = remaining + patientsAhead * avg (doctor is consulting)
    // Rule 9 else: patientsAhead * avg (doctor idle)
    const waitMins = consulting
      ? remainingMins + patientsAhead * avgMinutes
      : patientsAhead * avgMinutes;

    // Rule 11: add current delay to every waiting patient
    const effectiveWait = waitMins + delayMins;

    const estDate = new Date(now.getTime() + effectiveWait * 60_000);

    // Rule 12: appointment patients → also show shifted slot
    const slotShifted =
      patient.slotTime && patient.slotTime !== "Walk-in" && patient.slotTime !== "AI Helpline"
        ? shiftSlot(patient.slotTime, delayMins)
        : null;

    result.set(patient.id, {
      estDate,
      slotShifted, // shifted appointment time (rule 12)
      waitMins: Math.max(0, effectiveWait),
      delayMins,
      isNow: false,
    });

    patientsAhead++;
    cursor = new Date(cursor.getTime() + avgMinutes * 60_000);
  }

  return result;
}

// ── Shift a slot time string by N minutes ─────────────────────────────────
function shiftSlot(slotTime, minutesToAdd) {
  if (!minutesToAdd || minutesToAdd <= 0) return null;
  try {
    const today = new Date();
    const [time, meridiem] = slotTime.split(" ");
    let [h, m] = time.split(":").map(Number);
    if (meridiem === "PM" && h !== 12) h += 12;
    if (meridiem === "AM" && h === 12) h = 0;
    const slot = new Date(today.getFullYear(), today.getMonth(), today.getDate(), h, m);
    slot.setMinutes(slot.getMinutes() + minutesToAdd);
    return slot;
  } catch {
    return null;
  }
}

// ── Format estimated time for display ─────────────────────────────────────
export function formatEstTime(estData) {
  if (!estData) return "—";
  if (estData.isNow) return "Now";
  const { estDate } = estData;
  if (!estDate || estDate.getFullYear() < 2000) return "Now";
  return estDate.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

// ── Format wait minutes as human string ───────────────────────────────────
export function formatWaitMins(mins) {
  if (mins === null || mins === undefined) return "—";
  if (mins <= 0) return "< 1 min";
  if (mins < 60) return `~${Math.round(mins)} min`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `~${h}h ${m}m` : `~${h}h`;
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HOOK
// ═══════════════════════════════════════════════════════════════════════════

/**
 * useQueueEngine
 *
 * Subscribes to Firestore (event-driven, no polling).
 * Returns the fully computed queue state on every update.
 *
 * @param {object} options
 * @param {boolean} options.todayOnly  - filter to today's date (default true)
 * @param {boolean} options.requireCheckin - only include checked-in patients (default false)
 * @param {string} options.assignedDoctorType - filter by doctor type ('general' or 'orthopedic')
 *
 * @returns {object} {
 *   queue,          // sorted active patients (waiting + in_consultation)
 *   consulting,     // current in_consultation patient or null
 *   estimations,    // Map<id, { estDate, waitMins, delayMins, isNow }>
 *   metrics,        // live metrics object
 *   avgMinutes,     // rolling average consultation time
 *   hasData,        // whether real consultation data exists
 *   sampleSize,     // how many records in the rolling avg
 *   elapsedMins,    // how long current consultation has been running
 *   remainingMins,  // estimated minutes left in current consultation
 *   delayMins,      // current delay (elapsed - avg, >= 0)
 *   clockNow,       // current timestamp (ticks every TICK_MS)
 * }
 */
export function useQueueEngine({ todayOnly = true, requireCheckin = false, assignedDoctorType = null } = {}) {

  const today = TODAY();


  // ── Raw Firestore data ──────────────────────────────────────────────────
  const [rawQueue, setRawQueue] = useState([]); // waiting + in_consultation today
  const [completedRecords, setCompletedRecords] = useState([]); // for rolling avg
  const [clockNow, setClockNow] = useState(() => Date.now());

  // ── Derived state (recomputed on every clock tick or data change) ────────
  const [queue, setQueue] = useState([]);
  const [consulting, setConsulting] = useState(null);
  const [estimations, setEstimations] = useState(new Map());
  const [avgData, setAvgData] = useState({ avgMinutes: DEFAULT_AVG_MINS, sampleSize: 0, hasData: false });
  const [elapsedMins, setElapsedMins] = useState(0);
  const [remainingMins, setRemainingMins] = useState(DEFAULT_AVG_MINS);
  const [delayMins, setDelayMins] = useState(0);

  // ── Firestore: active queue (waiting + in_consultation, today) ──────────
    useEffect(() => {
        // Rule 1: today only, Rule 2: active statuses only
        // No doctor type filter here to support backward compatibility in JS filter
        const q = query(
          collection(db, "appointments"),
          where("status", "in", ["waiting", "in_consultation", "CONFIRMED"])
        );

      const unsub = onSnapshot(q, (snap) => {


      const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const filtered = all.filter((a) => {
        if (todayOnly && a.opdDate !== today) return false;
        
        // Rule: filter by doctor type (backward compatibility: default to 'general')
        const docType = a.assignedDoctorType || "general";
        if (assignedDoctorType && docType !== assignedDoctorType) return false;

        if (requireCheckin && !a.checkInTime) return false;
        // Map CONFIRMED to waiting for queue processing if today
        if (a.status === "CONFIRMED") a.status = "waiting";
        return true;
      });
      setRawQueue(filtered);
    });

    return () => unsub();
  }, [today, todayOnly, requireCheckin, assignedDoctorType]);

  // ── Firestore: completed records for rolling average (rule 7) ───────────
  useEffect(() => {
    const q = query(
      collection(db, "appointments"),
      where("status", "in", ["completed", "admitted"])
    );

    const unsub = onSnapshot(q, (snap) => {
      const all = snap.docs.map((d) => d.data());
      // Filter by doctor type in JS for backward compatibility
      const filtered = all.filter(a => {
        const docType = a.assignedDoctorType || "general";
        return !assignedDoctorType || docType === assignedDoctorType;
      });
      setCompletedRecords(filtered);
    });

    return () => unsub();
  }, [assignedDoctorType]);

  // ── Clock tick (rules 8, 10 — time-based re-derivation) ─────────────────
  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  // ── Derive everything on data or clock change ────────────────────────────
  useEffect(() => {
    // Rule 7: rolling average
    const avg = computeRollingAvg(completedRecords, ROLLING_N);
    setAvgData(avg);

    // Rule 3: sort queue
    const sorted = sortQueue(rawQueue);
    setQueue(sorted);

    // Find consulting patient
    const consultingPt = sorted.find((p) => p.status === "in_consultation") || null;
    setConsulting(consultingPt);

    // Rules 8, 10: elapsed / remaining / delay
    const elapsed = computeElapsed(consultingPt, clockNow);
    const remaining = computeRemaining(consultingPt, avg.avgMinutes, clockNow);
    const delay = computeDelay(elapsed, avg.avgMinutes);

    setElapsedMins(elapsed);
    setRemainingMins(remaining);
    setDelayMins(delay);

    // Rules 9, 11, 12, 13, 14: full estimation map
    const ests = computeEstimations(sorted, avg.avgMinutes, clockNow);
    setEstimations(ests);
  }, [rawQueue, completedRecords, clockNow]);

  // ── Live metrics (rule 16) ───────────────────────────────────────────────
  const waitingCount = rawQueue.filter((p) => p.status === "waiting").length;
  const inConsultationCount = rawQueue.filter((p) => p.status === "in_consultation").length;
  const emergencyCount = rawQueue.filter((p) => p.priority === "emergency").length;

  const longestWaitMs = rawQueue.reduce((max, p) => {
    const created = p.createdAt?.seconds ? p.createdAt.seconds * 1000 : 0;
    const waited = created ? clockNow - created : 0;
    return Math.max(max, waited);
  }, 0);

  const metrics = {
    waitingCount,
    emergencyCount,
    inConsultationCount,
    avgConsultTime: avgData.avgMinutes,
    currentDelay: Math.round(delayMins),
    longestWaitTime: Math.round(longestWaitMs / 60_000), // minutes
    doctorStatus: consulting ? "consulting" : "idle",
  };

  return {
    queue,
    consulting,
    estimations,
    metrics,
    avgMinutes: avgData.avgMinutes,
    hasData: avgData.hasData,
    sampleSize: avgData.sampleSize,
    elapsedMins: Math.round(elapsedMins * 10) / 10,
    remainingMins: Math.round(remainingMins * 10) / 10,
    delayMins: Math.round(delayMins * 10) / 10,
    clockNow,
  };
}
