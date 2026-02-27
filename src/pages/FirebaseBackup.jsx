import { useState } from "react";
import { collection, getDocs } from "firebase/firestore";
import { db } from "../firebase";

const COLLECTIONS = ["appointments", "beds", "prescriptions", "users"];

function serializeDoc(doc) {
  const data = doc.data ? doc : doc; // already plain object from map
  const result = {};
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === "object" && typeof v.toDate === "function") {
      // Firestore Timestamp → ISO string
      result[k] = v.toDate().toISOString();
    } else if (v && typeof v === "object" && v.seconds !== undefined && v.nanoseconds !== undefined) {
      // Plain timestamp object
      result[k] = new Date(v.seconds * 1000).toISOString();
    } else {
      result[k] = v;
    }
  }
  return result;
}

export default function FirebaseBackup() {
  const [status, setStatus] = useState("idle"); // idle | loading | done | error
  const [summary, setSummary] = useState({});
  const [errorMsg, setErrorMsg] = useState("");
  const [lastBackup, setLastBackup] = useState(null);

  async function runBackup() {
    setStatus("loading");
    setErrorMsg("");
    setSummary({});

    try {
      const backup = {
        exportedAt: new Date().toISOString(),
        projectId: "hospital-system-9ed90",
        collections: {},
      };

      const counts = {};

      for (const col of COLLECTIONS) {
        const snap = await getDocs(collection(db, col));
        const docs = snap.docs.map((d) => ({
          id: d.id,
          ...serializeDoc(d.data()),
        }));
        backup.collections[col] = docs;
        counts[col] = docs.length;
      }

      // Download as JSON file
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const a = document.createElement("a");
      a.href = url;
      a.download = `firebase-backup-${ts}.json`;
      a.click();
      URL.revokeObjectURL(url);

      setSummary(counts);
      setLastBackup(new Date().toLocaleString("en-IN"));
      setStatus("done");
    } catch (err) {
      setErrorMsg(err.message || "Unknown error");
      setStatus("error");
    }
  }

  const totalDocs = Object.values(summary).reduce((a, b) => a + b, 0);

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{
        backgroundImage: `url('https://images.unsplash.com/photo-1588392382834-a891154bca4d?w=1600&q=80')`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {/* dark overlay */}
      <div className="fixed inset-0" style={{ background: "rgba(20,40,28,0.55)", backdropFilter: "blur(2px)" }} />

      <div
        className="relative w-full max-w-lg rounded-3xl p-8"
        style={{
          background: "rgba(245,252,247,0.72)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          border: "1.5px solid rgba(45,122,90,0.25)",
          boxShadow: "0 8px 40px rgba(45,122,90,0.18)",
        }}
      >
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div
            className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0"
            style={{ background: "linear-gradient(135deg,#2d7a5a,#3a9a6e)", boxShadow: "0 4px 14px rgba(45,122,90,0.35)" }}
          >
            <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M4 7v10c0 2 1 3 3 3h10c2 0 3-1 3-3V7M9 11l3 3 3-3M12 3v11" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ fontFamily: "Georgia,serif", color: "#1a3d2b" }}>
              Firebase Backup
            </h1>
            <p className="text-xs" style={{ color: "#5a8a70" }}>hospital-system-9ed90 · Firestore</p>
          </div>
        </div>

        {/* Collections list */}
        <div
          className="rounded-2xl p-4 mb-6 flex flex-col gap-2"
          style={{ background: "rgba(255,255,255,0.45)", border: "1px solid rgba(45,122,90,0.15)" }}
        >
          <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "#5a8a70" }}>
            Collections to backup
          </p>
          {COLLECTIONS.map((col) => (
            <div key={col} className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <svg className="w-3.5 h-3.5" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M4 6h16M4 10h16M4 14h16M4 18h16" />
                </svg>
                <span className="text-sm font-medium" style={{ color: "#1a3d2b" }}>{col}</span>
              </div>
              {status === "done" && summary[col] !== undefined ? (
                <span
                  className="text-xs font-bold px-2 py-0.5 rounded-full"
                  style={{ background: "rgba(45,122,90,0.12)", color: "#2d7a5a" }}
                >
                  {summary[col]} docs
                </span>
              ) : (
                <span
                  className="text-xs px-2 py-0.5 rounded-full"
                  style={{ background: "rgba(45,122,90,0.08)", color: "#5a8a70" }}
                >
                  pending
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Status area */}
        {status === "loading" && (
          <div className="flex items-center gap-3 mb-5 px-4 py-3 rounded-xl"
            style={{ background: "rgba(254,243,199,0.65)", border: "1px solid rgba(217,119,6,0.2)" }}>
            <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin"
              style={{ borderColor: "#d97706", borderTopColor: "transparent" }} />
            <span className="text-sm font-medium" style={{ color: "#92400e" }}>
              Fetching all collections from Firestore…
            </span>
          </div>
        )}

        {status === "done" && (
          <div className="flex items-center gap-3 mb-5 px-4 py-3 rounded-xl"
            style={{ background: "rgba(220,252,231,0.70)", border: "1px solid rgba(45,122,90,0.25)" }}>
            <svg className="w-5 h-5 flex-shrink-0" style={{ color: "#2d7a5a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <div>
              <p className="text-sm font-bold" style={{ color: "#1a3d2b" }}>
                Backup downloaded — {totalDocs} documents total
              </p>
              <p className="text-xs" style={{ color: "#5a8a70" }}>Saved at {lastBackup}</p>
            </div>
          </div>
        )}

        {status === "error" && (
          <div className="flex items-center gap-3 mb-5 px-4 py-3 rounded-xl"
            style={{ background: "rgba(254,226,226,0.70)", border: "1px solid rgba(220,38,38,0.2)" }}>
            <svg className="w-5 h-5 flex-shrink-0 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
            </svg>
            <div>
              <p className="text-sm font-bold text-red-700">Backup failed</p>
              <p className="text-xs text-red-500">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex gap-3">
          <button
            onClick={() => window.history.back()}
            className="flex-1 py-3 rounded-xl text-sm font-semibold transition-all"
            style={{
              background: "rgba(255,255,255,0.55)",
              border: "1.5px solid rgba(45,122,90,0.25)",
              color: "#2d7a5a",
            }}
          >
            ← Back
          </button>

          <button
            onClick={runBackup}
            disabled={status === "loading"}
            className="flex-[2] py-3 rounded-xl text-sm font-bold text-white transition-all"
            style={{
              background: status === "loading"
                ? "rgba(45,122,90,0.45)"
                : "linear-gradient(135deg,#2d7a5a,#3a9a6e)",
              boxShadow: status === "loading" ? "none" : "0 4px 16px rgba(45,122,90,0.35)",
              cursor: status === "loading" ? "not-allowed" : "pointer",
            }}
          >
            {status === "loading" ? "Backing up…" : status === "done" ? "↓ Download Again" : "↓ Download Backup"}
          </button>
        </div>

        {/* Info note */}
        <p className="text-xs text-center mt-4" style={{ color: "#7aaa8a" }}>
          Downloads a <code className="font-mono">.json</code> file with all Firestore data · Keep it safe
        </p>
      </div>
    </div>
  );
}
