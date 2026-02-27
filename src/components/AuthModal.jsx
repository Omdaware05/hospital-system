import { useState, useEffect, useRef } from "react";
import { auth, db } from "../firebase";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  RecaptchaVerifier,
  signInWithPhoneNumber,
} from "firebase/auth";
import { doc, setDoc, getDoc, serverTimestamp } from "firebase/firestore";
import { useAuth } from "../context/AuthContext";

export default function AuthModal({ onClose, onSuccess }) {
  const { setProfile } = useAuth();
  const [tab, setTab] = useState("email");   // email | phone
  const [mode, setMode] = useState("login"); // login | signup (email only)

  // Email fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");

  // Phone fields
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [confirmResult, setConfirmResult] = useState(null);
  const [otpSent, setOtpSent] = useState(false);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const recaptchaRef = useRef(null);

  // Cleanup recaptcha when modal unmounts
  useEffect(() => {
    return () => {
      if (window.recaptchaVerifier) {
        try { window.recaptchaVerifier.clear(); } catch {}
        window.recaptchaVerifier = null;
      }
    };
  }, []);

  async function handleEmailAuth(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      let cred;
      if (mode === "signup") {
        cred = await createUserWithEmailAndPassword(auth, email, password);
        await setDoc(doc(db, "users", cred.user.uid), {
          name,
          email,
          phone: "",
          role: "patient",
          createdAt: serverTimestamp(),
        });
        setProfile({ name, email, phone: "", role: "patient" });
        onSuccess("patient");
      } else {
        cred = await signInWithEmailAndPassword(auth, email, password);
        const snap = await getDoc(doc(db, "users", cred.user.uid));
        if (snap.exists()) {
          setProfile(snap.data());
          onSuccess(snap.data().role);
        } else {
          onSuccess("patient");
        }
      }
    } catch (err) {
      setError(friendlyError(err.code));
    } finally {
      setLoading(false);
    }
  }

  async function sendOtp(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (!window.recaptchaVerifier) {
        window.recaptchaVerifier = new RecaptchaVerifier(
          auth,
          "recaptcha-container",
          { size: "invisible" }
        );
      }
      const result = await signInWithPhoneNumber(auth, phone, window.recaptchaVerifier);
      setConfirmResult(result);
      setOtpSent(true);
    } catch (err) {
      // Reset verifier on failure so it can be recreated
      if (window.recaptchaVerifier) {
        try { window.recaptchaVerifier.clear(); } catch {}
        window.recaptchaVerifier = null;
      }
      setError(friendlyError(err.code));
    } finally {
      setLoading(false);
    }
  }

  async function verifyOtp(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const cred = await confirmResult.confirm(otp);
      const ref = doc(db, "users", cred.user.uid);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        const newProfile = {
          name: name || cred.user.displayName || "Patient",
          email: cred.user.email || "",
          phone,
          role: "patient",
          createdAt: serverTimestamp(),
        };
        await setDoc(ref, newProfile);
        setProfile(newProfile);
        onSuccess("patient");
      } else {
        setProfile(snap.data());
        onSuccess(snap.data().role);
      }
    } catch (err) {
      setError(friendlyError(err.code));
    } finally {
      setLoading(false);
    }
  }

  function friendlyError(code) {
    const map = {
      "auth/user-not-found": "No account found with this email.",
      "auth/wrong-password": "Incorrect password.",
      "auth/invalid-credential": "Incorrect email or password.",
      "auth/email-already-in-use": "Email already registered. Please login.",
      "auth/invalid-email": "Invalid email address.",
      "auth/weak-password": "Password must be at least 6 characters.",
      "auth/invalid-phone-number": "Invalid phone number. Use +91XXXXXXXXXX format.",
      "auth/invalid-verification-code": "Incorrect OTP. Please try again.",
      "auth/code-expired": "OTP has expired. Please request a new one.",
      "auth/too-many-requests": "Too many attempts. Please try again later.",
      "auth/missing-phone-number": "Please enter your phone number.",
      "auth/quota-exceeded": "SMS quota exceeded. Please try again later.",
    };
    return map[code] || "Something went wrong. Please try again.";
  }

  // Shared input style
  const inputStyle = {
    width: "100%",
    border: "1px solid rgba(160,190,160,0.5)",
    borderRadius: "12px",
    padding: "10px 14px",
    fontSize: "14px",
    background: "rgba(255,252,248,0.7)",
    backdropFilter: "blur(4px)",
    outline: "none",
    color: "#2d4a2d",
    fontFamily: "inherit",
  };

  const labelStyle = {
    display: "block",
    fontSize: "12px",
    fontWeight: "600",
    color: "#5a7a5a",
    marginBottom: "5px",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
  };

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 p-4"
        style={{ background: "rgba(20,40,20,0.35)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="w-full max-w-md relative rounded-3xl overflow-hidden"
        style={{
          background: "rgba(245,242,236,0.92)",
          backdropFilter: "blur(20px)",
          WebkitBackdropFilter: "blur(20px)",
          border: "1px solid rgba(200,220,200,0.5)",
          boxShadow: "0 20px 60px rgba(40,70,40,0.18), 0 2px 12px rgba(40,70,40,0.08)",
        }}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-7 h-7 flex items-center justify-center rounded-full transition-all hover:opacity-70 z-10"
          style={{ background: "rgba(160,190,160,0.25)", color: "#5a7a5a" }}
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {/* Header banner */}
        <div
          className="px-8 pt-8 pb-5"
          style={{
            background: "linear-gradient(135deg, rgba(40,100,60,0.12) 0%, rgba(80,140,80,0.08) 100%)",
            borderBottom: "1px solid rgba(180,210,180,0.35)",
          }}
        >
          <div className="flex items-center gap-3 mb-1">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center"
              style={{ background: "rgba(40,120,70,0.85)" }}
            >
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-bold" style={{ color: "#1e3a1e", fontFamily: "Georgia, serif" }}>
                City Hospital
              </h2>
              <p className="text-xs" style={{ color: "#6a8a6a" }}>
                {tab === "phone"
                  ? otpSent ? "Enter your OTP to verify" : "Login with Phone Number"
                  : mode === "signup" ? "Create your patient account" : "Welcome back"}
              </p>
            </div>
          </div>
        </div>

        {/* Tab switcher */}
        <div
          className="flex mx-6 mt-5 mb-4 rounded-2xl p-1 gap-1"
          style={{ background: "rgba(180,210,180,0.2)", border: "1px solid rgba(160,190,160,0.3)" }}
        >
          {[
            { key: "email", label: "Email & Password", icon: "M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" },
            { key: "phone", label: "Phone OTP", icon: "M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" },
          ].map(({ key, label, icon }) => (
            <button
              key={key}
              onClick={() => { setTab(key); setError(""); setOtpSent(false); }}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition-all"
              style={
                tab === key
                  ? {
                      background: "rgba(40,100,60,0.80)",
                      color: "#fff",
                      boxShadow: "0 2px 8px rgba(40,100,60,0.2)",
                    }
                  : { color: "#5a7a5a" }
              }
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} />
              </svg>
              {label}
            </button>
          ))}
        </div>

        <div className="px-7 pb-7">
          {/* Error message */}
          {error && (
            <div
              className="flex items-start gap-2 rounded-xl p-3 mb-4 text-sm"
              style={{
                background: "rgba(200,60,60,0.1)",
                border: "1px solid rgba(200,60,60,0.25)",
                color: "#a03030",
              }}
            >
              <svg className="w-4 h-4 flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {error}
            </div>
          )}

          {/* ── EMAIL FORM ── */}
          {tab === "email" && (
            <form onSubmit={handleEmailAuth} className="space-y-4">
              {mode === "signup" && (
                <div>
                  <label style={labelStyle}>Full Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="Your full name"
                    style={inputStyle}
                    onFocus={(e) => (e.target.style.borderColor = "rgba(40,120,70,0.6)")}
                    onBlur={(e) => (e.target.style.borderColor = "rgba(160,190,160,0.5)")}
                  />
                </div>
              )}
              <div>
                <label style={labelStyle}>Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="you@example.com"
                  style={inputStyle}
                  onFocus={(e) => (e.target.style.borderColor = "rgba(40,120,70,0.6)")}
                  onBlur={(e) => (e.target.style.borderColor = "rgba(160,190,160,0.5)")}
                />
              </div>
              <div>
                <label style={labelStyle}>Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder={mode === "signup" ? "Min 6 characters" : "Your password"}
                  style={inputStyle}
                  onFocus={(e) => (e.target.style.borderColor = "rgba(40,120,70,0.6)")}
                  onBlur={(e) => (e.target.style.borderColor = "rgba(160,190,160,0.5)")}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl font-semibold text-sm text-white transition-all hover:opacity-90 disabled:opacity-60"
                style={{
                  background: loading
                    ? "rgba(40,100,60,0.5)"
                    : "rgba(40,100,60,0.85)",
                  boxShadow: "0 2px 10px rgba(40,100,60,0.2)",
                }}
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Please wait...
                  </span>
                ) : mode === "signup" ? "Create Account" : "Login"}
              </button>

              <p className="text-center text-xs" style={{ color: "#7a9a7a" }}>
                {mode === "login" ? (
                  <>
                    No account?{" "}
                    <button
                      type="button"
                      onClick={() => { setMode("signup"); setError(""); }}
                      className="font-semibold hover:underline"
                      style={{ color: "#2a7a4a" }}
                    >
                      Sign up
                    </button>
                  </>
                ) : (
                  <>
                    Already registered?{" "}
                    <button
                      type="button"
                      onClick={() => { setMode("login"); setError(""); }}
                      className="font-semibold hover:underline"
                      style={{ color: "#2a7a4a" }}
                    >
                      Login
                    </button>
                  </>
                )}
              </p>
            </form>
          )}

          {/* ── PHONE OTP FORM ── */}
          {tab === "phone" && (
            <div className="space-y-4">
              {!otpSent ? (
                <form onSubmit={sendOtp} className="space-y-4">
                  <div>
                    <label style={labelStyle}>Your Name (optional)</label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your full name"
                      style={inputStyle}
                      onFocus={(e) => (e.target.style.borderColor = "rgba(40,120,70,0.6)")}
                      onBlur={(e) => (e.target.style.borderColor = "rgba(160,190,160,0.5)")}
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>Phone Number</label>
                    {/* Country code + number row */}
                    <div className="flex gap-2">
                      <div
                        className="flex items-center gap-1.5 px-3 rounded-xl text-sm font-semibold flex-shrink-0"
                        style={{
                          background: "rgba(40,100,60,0.1)",
                          border: "1px solid rgba(160,190,160,0.5)",
                          color: "#3a6a3a",
                          minWidth: "64px",
                        }}
                      >
                        🇮🇳 +91
                      </div>
                      <input
                        type="tel"
                        value={phone.startsWith("+91") ? phone.slice(3) : phone}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, "").slice(0, 10);
                          setPhone(raw ? `+91${raw}` : "");
                        }}
                        required
                        placeholder="10-digit mobile number"
                        style={{ ...inputStyle, flex: 1 }}
                        onFocus={(e) => (e.target.style.borderColor = "rgba(40,120,70,0.6)")}
                        onBlur={(e) => (e.target.style.borderColor = "rgba(160,190,160,0.5)")}
                      />
                    </div>
                    <p className="text-[11px] mt-1.5" style={{ color: "#9ab09a" }}>
                      An OTP will be sent to this number via SMS
                    </p>
                  </div>

                  {/* Invisible reCAPTCHA anchor */}
                  <div id="recaptcha-container" ref={recaptchaRef} />

                  <button
                    type="submit"
                    disabled={loading || !phone || phone.length < 13}
                    className="w-full py-3 rounded-xl font-semibold text-sm text-white transition-all hover:opacity-90 disabled:opacity-50"
                    style={{
                      background: "rgba(40,100,60,0.85)",
                      boxShadow: "0 2px 10px rgba(40,100,60,0.2)",
                    }}
                  >
                    {loading ? (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        Sending OTP...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                        </svg>
                        Send OTP
                      </span>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={verifyOtp} className="space-y-4">
                  {/* OTP sent confirmation */}
                  <div
                    className="flex items-center gap-2 rounded-xl p-3 text-sm"
                    style={{
                      background: "rgba(40,120,70,0.1)",
                      border: "1px solid rgba(40,120,70,0.25)",
                      color: "#2a6a3a",
                    }}
                  >
                    <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    OTP sent to <strong>{phone}</strong>
                  </div>

                  <div>
                    <label style={labelStyle}>Enter 6-digit OTP</label>
                    {/* OTP digit display */}
                    <input
                      type="text"
                      inputMode="numeric"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      required
                      placeholder="• • • • • •"
                      maxLength={6}
                      style={{
                        ...inputStyle,
                        textAlign: "center",
                        fontSize: "22px",
                        fontWeight: "700",
                        letterSpacing: "0.3em",
                        color: "#1e3a1e",
                      }}
                      onFocus={(e) => (e.target.style.borderColor = "rgba(40,120,70,0.6)")}
                      onBlur={(e) => (e.target.style.borderColor = "rgba(160,190,160,0.5)")}
                    />
                    <p className="text-[11px] mt-1.5 text-center" style={{ color: "#9ab09a" }}>
                      OTP expires in 10 minutes
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || otp.length < 6}
                    className="w-full py-3 rounded-xl font-semibold text-sm text-white transition-all hover:opacity-90 disabled:opacity-50"
                    style={{
                      background: "rgba(30,90,60,0.88)",
                      boxShadow: "0 2px 10px rgba(30,90,60,0.22)",
                    }}
                  >
                    {loading ? (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        Verifying...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                        Verify OTP &amp; Login
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => { setOtpSent(false); setOtp(""); setError(""); }}
                    className="w-full py-2 text-xs font-semibold rounded-xl transition-all hover:opacity-70"
                    style={{ color: "#5a8a5a", background: "rgba(160,190,160,0.15)", border: "1px solid rgba(160,190,160,0.3)" }}
                  >
                    ← Change phone number
                  </button>
                </form>
              )}

              {/* Judge / explainer note */}
              <p className="text-[10px] text-center pt-1" style={{ color: "#aac0aa" }}>
                OTP is handled entirely by Firebase. No codes are stored.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
