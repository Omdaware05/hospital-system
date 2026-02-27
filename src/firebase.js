import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDaA9ZcrUlGApWKBzdiN3Wa5lM1amLLFg0",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "hospital-system-9ed90.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "hospital-system-9ed90",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "hospital-system-9ed90.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "598581404931",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:598581404931:web:8de413850359d9eedff536",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-Z8729GRPVK",
  databaseURL:
    import.meta.env.VITE_FIREBASE_DATABASE_URL ||
    "https://hospital-system-9ed90-default-rtdb.firebaseio.com",
};

const app = initializeApp(firebaseConfig);

const auth = getAuth(app);
const db = getFirestore(app);
const rtdb = firebaseConfig.databaseURL
  ? getDatabase(app, firebaseConfig.databaseURL)
  : getDatabase(app);

export { auth, db, rtdb };
