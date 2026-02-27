import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import AuthModal from "./AuthModal";

export default function Header() {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const [showAuth, setShowAuth] = useState(false);
  const { lang, setLang } = useLang();

  async function handleLogout() {
    await logout();
    navigate("/");
  }

  return (
    <>
      <div
        className="px-6 py-3 flex justify-between items-center"
        style={{
            background: "rgba(255,252,248,0.78)",
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
          borderBottom: "1px solid rgba(180,200,180,0.35)",
          boxShadow: "0 2px 12px rgba(60,80,60,0.06)",
        }}
      >
        {/* Logo */}
        <button
          onClick={() => navigate("/")}
          className="flex items-center gap-2 hover:opacity-80 transition-opacity"
        >
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center"
            style={{ background: "rgba(40,120,70,0.85)" }}
          >
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
          </div>
          <span className="text-lg font-bold" style={{ color: "#2d4a2d", fontFamily: "Georgia, serif" }}>
            City Hospital
          </span>
        </button>

        <div className="flex items-center gap-3">
          {/* Language selector */}
          <div
            className="flex items-center gap-0.5 rounded-xl px-1.5 py-1"
            style={{
              background: "rgba(200,220,200,0.3)",
              border: "1px solid rgba(160,190,160,0.4)",
            }}
          >
            {["en", "hi", "mr"].map((code, i) => (
              <span key={code} className="flex items-center">
                {i > 0 && (
                  <span style={{ color: "rgba(120,150,120,0.5)", fontSize: "12px", margin: "0 1px" }}>|</span>
                )}
                <button
                  onClick={() => setLang(code)}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all"
                  style={
                    lang === code
                      ? { background: "rgba(40,100,60,0.75)", color: "#fff", backdropFilter: "blur(4px)" }
                      : { color: "#4a7a4a" }
                  }
                >
                  {code === "en" ? "English" : code === "hi" ? "हिन्दी" : "मराठी"}
                </button>
              </span>
            ))}
          </div>

          {/* Globe icon */}
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center"
            style={{ background: "rgba(200,220,200,0.35)", border: "1px solid rgba(160,190,160,0.4)" }}
          >
            <svg className="w-4 h-4" style={{ color: "#4a7a4a" }} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
            </svg>
          </div>

          {user ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => navigate(profile?.role === "doctor" ? "/doctor" : "/dashboard")}
                className="text-xs font-semibold hover:underline"
                style={{ color: "#2a6a4a" }}
              >
                {profile?.role === "doctor" ? "Doctor Portal" : "My Dashboard"}
              </button>
              <span style={{ color: "rgba(120,150,120,0.5)" }}>|</span>
              <span className="text-xs max-w-[100px] truncate" style={{ color: "#6a8a6a" }}>
                {profile?.name || user.email || "Patient"}
              </span>
              <button
                onClick={handleLogout}
                className="text-xs px-3 py-1.5 rounded-lg font-medium transition-all"
                style={{
                  background: "rgba(200,80,80,0.15)",
                  color: "#c04040",
                  border: "1px solid rgba(200,80,80,0.25)",
                }}
              >
                Logout
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowAuth(true)}
              className="px-5 py-2 rounded-xl text-sm font-semibold text-white transition-all hover:opacity-90"
              style={{
                background: "rgba(200,120,40,0.82)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                boxShadow: "0 2px 8px rgba(200,120,40,0.25)",
              }}
            >
              Login / Sign Up
            </button>
          )}
        </div>
      </div>

      {showAuth && (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={(role) => {
            setShowAuth(false);
            if (role === "doctor") navigate("/doctor");
            else if (role === "assistant") navigate("/assistant");
            else navigate("/dashboard");
          }}
        />
      )}
    </>
  );
}
