/**
 * useAvgWaitTime — backwards-compatible wrapper around useQueueEngine primitives.
 * All estimation logic is now in useQueueEngine.js.
 * This file is kept for pages that haven't migrated yet.
 */
import { useEffect, useState } from "react";
import { collection, query, where, onSnapshot, limit } from "firebase/firestore";
import { db } from "../firebase";
import {
  computeRollingAvg,
  computeEstimations,
  computeElapsed,
} from "./useQueueEngine";

const DEFAULT_AVG_MINS = 15;
const ROLLING_N = 10; // rule 7: N=10

// ── Rolling average hook (N=10) ────────────────────────────────────────────
export function useAvgWaitTime(N = ROLLING_N) {
  const [avgMinutes, setAvgMinutes] = useState(DEFAULT_AVG_MINS);
  const [sampleSize, setSampleSize] = useState(0);
  const [hasRealData, setHasRealData] = useState(false);

  useEffect(() => {
    const q = query(
      collection(db, "appointments"),
      where("status", "in", ["completed", "admitted"])
    );

    const unsub = onSnapshot(q, (snap) => {
      const records = snap.docs.map((d) => d.data());
      const { avgMinutes: avg, sampleSize: n, hasData } = computeRollingAvg(records, N);
      setAvgMinutes(avg);
      setSampleSize(n);
      setHasRealData(hasData);
    }, () => {
      setAvgMinutes(DEFAULT_AVG_MINS);
      setSampleSize(0);
      setHasRealData(false);
    });

    return () => unsub();
  }, [N]);

  return { avgMinutes, hasData: hasRealData, sampleSize };
}

/**
 * computeEstimatedTimes — backwards-compat wrapper.
 * Returns Map<patientId, Date> matching the old API.
 */
export function computeEstimatedTimes(queuePatients, avgMinutes) {
  const ests = computeEstimations(queuePatients, avgMinutes, Date.now());
  const result = new Map();
  for (const [id, data] of ests) {
    result.set(id, data.isNow ? new Date(0) : data.estDate);
  }
  return result;
}

/**
 * formatEstTime — backwards-compat wrapper.
 * Accepts a Date (as returned by computeEstimatedTimes).
 */
export function formatEstTime(date) {
  if (!date) return "—";
  if (date.getFullYear() < 2000) return "Now";
  return date.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

// ── estimateWait / estimateQueueWait (kept for DoctorDashboard / AssistantDashboard) ──
export function estimateWait(position, avgMinutes) {
  if (avgMinutes === null || position <= 0) return null;
  return Math.max(0, position - 1) * avgMinutes;
}

export function estimateQueueWait(position, avgMinutes, remainingMinutes = 0) {
  if (avgMinutes === null || position <= 0) return null;
  const remaining = Math.max(0, remainingMinutes || 0);
  return remaining + Math.max(0, position - 1) * avgMinutes;
}

// ── useConsultationLoad (kept for backwards compat) ───────────────────────
export function useConsultationLoad(avgMinutes, tickMs = 10_000) {
  const [currentConsultation, setCurrentConsultation] = useState(null);
  const [clockNow, setClockNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setClockNow(Date.now()), tickMs);
    return () => clearInterval(timer);
  }, [tickMs]);

  useEffect(() => {
    const q = query(
      collection(db, "appointments"),
      where("status", "==", "in_consultation"),
      limit(1)
    );
    const unsub = onSnapshot(q, (snap) => {
      setCurrentConsultation(snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() });
    }, () => setCurrentConsultation(null));
    return () => unsub();
  }, []);

  const elapsedMinutes = computeElapsed(currentConsultation, clockNow);
  const remainingMinutes = Math.max(0, avgMinutes - elapsedMinutes);

  return {
    currentConsultation,
    elapsedMinutes: Math.round(elapsedMinutes),
    remainingMinutes: Math.round(remainingMinutes),
  };
}
