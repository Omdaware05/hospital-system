import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { LanguageProvider } from "./context/LanguageContext";
import PublicDashboard from "./pages/PublicDashboard";
import BookAppointment from "./pages/BookAppointment";
import PatientDashboard from "./pages/PatientDashboard";
import DoctorDashboard from "./pages/DoctorDashboard";
import AssistantDashboard from "./pages/AssistantDashboard";
import SeedFirestore from "./pages/SeedFirestore";
import FirebaseBackup from "./pages/FirebaseBackup";

function ProtectedRoute({ children, requiredRole }) {
  const { user, profile, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-blue-50">
        <div className="text-blue-600 font-semibold animate-pulse">Loading...</div>
      </div>
    );
  }
  if (!user) return <Navigate to="/" replace />;
  if (requiredRole && profile?.role !== requiredRole) return <Navigate to="/" replace />;
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<PublicDashboard />} />
      <Route
        path="/book"
        element={
          <ProtectedRoute>
            <BookAppointment />
          </ProtectedRoute>
        }
      />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <PatientDashboard />
          </ProtectedRoute>
        }
      />
        <Route
          path="/doctor"
          element={
            <ProtectedRoute requiredRole="doctor">
              <DoctorDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/assistant"
          element={
            <ProtectedRoute requiredRole="assistant">
              <AssistantDashboard />
            </ProtectedRoute>
            }
          />
          <Route path="/seed" element={<SeedFirestore />} />
          <Route path="/backup" element={<FirebaseBackup />} />
        <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <LanguageProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </LanguageProvider>
    </BrowserRouter>
  );
}
