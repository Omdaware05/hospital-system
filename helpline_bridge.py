import asyncio
import json
import os
import random
import re
import tempfile
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import nest_asyncio
import pandas as pd
import sounddevice as sd
import speech_recognition as sr
from rapidfuzz import process
from scipy.io.wavfile import write

try:
    from sentence_transformers import SentenceTransformer, util
except Exception:
    SentenceTransformer = None
    util = None

try:
    import edge_tts
    from playsound import playsound
except Exception:
    edge_tts = None
    playsound = None


nest_asyncio.apply()

HOST = "127.0.0.1"
PORT = 8001
CALL_LOCK = threading.Lock()
CANCEL_EVENT = threading.Event()

# ================= AI MODEL =================
MODEL = None
CATEGORY_EMB = {}

if SentenceTransformer is not None:
    try:
        MODEL = SentenceTransformer("paraphrase-MiniLM-L3-v2")
        print("AI model ready")
    except Exception:
        print("Semantic model unavailable; fallback mode")

# ================= MULTI-LANGUAGE MEDICAL TERMS =================
MEDICAL_TERMS = [
    # HIGH (English)
    "heart attack",
    "cardiac arrest",
    "stroke",
    "severe bleeding",
    "heavy bleeding",
    "unconscious",
    "not breathing",
    "breathing difficulty",
    "chest pain",
    "accident",
    "trauma",
    # HIGH (Hindi)
    "seene mein dard",
    "khoon beh raha hai",
    "saans nahi aa rahi",
    "behosh",
    # HIGH (Marathi)
    "hrudayvikar",
    "hrudayvikaracha jhatka",
    "raktasrav",
    "behosh padla",
    "shwas gheta yet nahi",
    "chati madhe dukhte",
    "apghat jhala",
    # MEDIUM (English)
    "fracture",
    "injury",
    "high fever",
    "vomiting",
    "severe headache",
    "stomach pain",
    "back pain",
    # MEDIUM (Hindi)
    "tez bukhar",
    "pet dard",
    # MEDIUM (Marathi)
    "hada tutla",
    "jasta tap",
    "ulti hot aahe",
    "pot dukhte",
    "doka dukhte",
    # LOW
    "fever",
    "cough",
    "cold",
    "headache",
    "weakness",
    "bukhar",
    "khansi",
    "jukham",
    "chakkar",
]

COMMON_MISTAKES = {
    "picture": "fracture",
    "fixture": "fracture",
    "book her": "bukhar",
    "science": "saans",
    "chess pain": "chest pain",
    "hard attack": "heart attack",
    "struck": "stroke",
    "leading": "bleeding",
    "hriday vikar": "hrudayvikar",
    "raktasraav": "raktasrav",
}

EMERGENCY_CATEGORIES = {
    "HIGH": """
    heart attack cardiac arrest stroke severe bleeding
    unconscious not breathing breathing difficulty
    chest pain accident trauma
    seene mein dard khoon beh raha hai
    hrudayvikar raktasrav shwas gheta yet nahi
    chati madhe dukhte apghat jhala
    """,
    "MEDIUM": """
    fracture injury high fever vomiting
    severe headache stomach pain back pain
    tez bukhar pet dard
    hada tutla jasta tap ulti hot aahe
    pot dukhte doka dukhte
    """,
    "LOW": """
    fever cough cold headache weakness
    bukhar khansi jukham chakkar
    """,
}

# Pre-encode categories once
if MODEL is not None:
    for level, text in EMERGENCY_CATEGORIES.items():
        CATEGORY_EMB[level] = MODEL.encode(text, convert_to_tensor=True)

# ================= LOCATION =================
SIPNA_COLLEGE_LOCATION = {
    "area": "Sipna College",
    "city": "Amravati",
    "latitude": 20.9370,
    "longitude": 77.7796,
}


def profile_gps(profile):
    return dict(SIPNA_COLLEGE_LOCATION)


# ================= NLP =================
def autocorrect(text):
    words = text.split()
    corrected = []
    for word in words:
        if word in COMMON_MISTAKES:
            corrected.append(COMMON_MISTAKES[word])
            continue
        match = process.extractOne(word, MEDICAL_TERMS)
        if match and match[1] > 85:
            corrected.append(match[0])
        else:
            corrected.append(word)
    return " ".join(corrected)


def extract_symptoms(text):
    text = autocorrect(text)
    return list({term for term in MEDICAL_TERMS if term in text})


# ================= FAST PRIORITY DETECTION =================
def detect_priority(text):
    text = autocorrect((text or "").lower())

    high_keywords = [
        "heart attack",
        "stroke",
        "bleeding",
        "chest pain",
        "unconscious",
        "hrudayvikar",
        "raktasrav",
        "shwas gheta yet nahi",
        "chati madhe dukhte",
    ]

    medium_keywords = [
        "fracture",
        "high fever",
        "vomiting",
        "hada tutla",
        "jasta tap",
        "pot dukhte",
        "pet dard",
    ]

    if any(k in text for k in high_keywords):
        return "HIGH"

    if any(k in text for k in medium_keywords):
        return "MEDIUM"

    if MODEL is not None and util is not None and CATEGORY_EMB:
        emb = MODEL.encode(text, convert_to_tensor=True)
        scores = {}
        for level, cat_emb in CATEGORY_EMB.items():
            scores[level] = util.pytorch_cos_sim(emb, cat_emb).item()
        return max(scores, key=scores.get)

    return "LOW"


# ================= TTS =================
async def edge_speak(text):
    filename = "temp_audio.mp3"
    await edge_tts.Communicate(text, voice="hi-IN-SwaraNeural").save(filename)
    playsound(filename)
    if os.path.exists(filename):
        os.remove(filename)


def speak(text):
    if CANCEL_EVENT.is_set():
        return
    print("AI:", text)
    time.sleep(random.uniform(0.3, 0.7))

    if edge_tts and playsound:
        try:
            asyncio.run(edge_speak(text))
        except RuntimeError:
            pass
        except Exception:
            pass


# ================= AUDIO =================
def record(sec=6, fs=16000):
    rec = sd.rec(int(sec * fs), samplerate=fs, channels=1, dtype="int16")
    sd.wait()
    f = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
    write(f.name, fs, rec)
    return f.name


def listen(max_attempts=2):
    if CANCEL_EVENT.is_set():
        return None

    for _ in range(max_attempts):
        if CANCEL_EVENT.is_set():
            return None
        try:
            path = record()
            r = sr.Recognizer()
            with sr.AudioFile(path) as source:
                audio = r.record(source)
            if os.path.exists(path):
                os.remove(path)
            text = r.recognize_google(audio, language="en-IN").lower()
            print("USER:", text)
            return text
        except Exception:
            speak("Mujhe clear nahi sunai diya. Dobara boliye.")

    if CANCEL_EVENT.is_set():
        return None
    return input("YOU (type): ").strip().lower()


# ================= EXTRACTION HELPERS =================
def extract_name(text):
    if not text:
        return None
    ignore = {"mera", "naam", "hai", "main", "hoon", "ham", "i", "am"}
    words = [w for w in re.findall(r"[A-Za-z]+", text) if w.lower() not in ignore]
    return words[0].capitalize() if words else None


def extract_age(text):
    if not text:
        return None
    match = re.search(r"\d+", text)
    return int(match.group()) if match else None


def extract_gender(text):
    words = set(re.findall(r"[a-z]+", (text or "").lower()))

    # Handle common ASR variants such as "mail"/"gmail" for "male".
    male_words = {"male", "mail", "gmail", "ladka"}
    female_words = {"female", "ladki"}

    if words & female_words:
        return "Female"
    if words & male_words:
        return "Male"
    return "Other"


def extract_phone(text):
    if not text:
        return None
    digits = re.sub(r"\D", "", text)
    match = re.search(r"\d{10}", digits)
    return match.group() if match else None


# ================= STORAGE =================
def save_to_excel(data):
    df = pd.DataFrame([data])
    if os.path.exists("patients.xlsx"):
        df = pd.concat([pd.read_excel("patients.xlsx"), df], ignore_index=True)
    df.to_excel("patients.xlsx", index=False)


def _normalize_request(payload):
    payload = payload or {}
    if not isinstance(payload, dict):
        return {}
    caller_type = str(payload.get("callerType") or "").strip().lower()
    profile = payload.get("profile") if isinstance(payload.get("profile"), dict) else {}
    return {
        "callerType": caller_type,
        "patientId": payload.get("patientId"),
        "fallbackName": payload.get("fallbackName"),
        "profile": {
            "name": profile.get("name"),
            "age": profile.get("age"),
            "gender": profile.get("gender"),
            "phone": profile.get("phone"),
            "address": profile.get("address"),
        },
    }


def _is_logged_in_patient_call(call_meta):
    return call_meta.get("callerType") == "patient_login" and bool(call_meta.get("patientId"))


# ================= MAIN CALL =================
def run_patient_call(call_meta=None):
    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}

    call_meta = _normalize_request(call_meta)
    is_logged_in_call = _is_logged_in_patient_call(call_meta)
    profile = call_meta.get("profile", {})
    location = call_meta.get("location")
    patient = {"Date": datetime.now().isoformat()}

    speak("Namaste, please apni problem short mein batayein.")
    text = listen()

    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}
    if not text:
        return {"ok": False, "error": "No input captured"}

    symptoms = extract_symptoms(text)
    priority = detect_priority(text)
    gps_info = location if location else profile_gps(profile)

    patient["Symptoms"] = symptoms
    patient["Priority"] = priority
    patient["Emergency"] = priority == "HIGH"
    patient["GPS"] = gps_info
    patient["Location"] = location
    patient["CallerType"] = call_meta.get("callerType") or "unknown"
    patient["PatientId"] = call_meta.get("patientId")

    print("Detected Priority:", priority)
    print("Assigned Location:", gps_info)

    if priority == "HIGH":
        speak("Emergency case detect hua hai. Aapko priority queue mein daala jaa raha hai.")
        return {
            "ok": True,
            "full_name": profile.get("name") or call_meta.get("fallbackName"),
            "age": profile.get("age"),
            "gender": profile.get("gender"),
            "phone": profile.get("phone"),
            "address": profile.get("address"),
            "symptoms": symptoms,
            "priority": "HIGH",
            "emergency": True,
            "gps": gps_info,
            "location": location,
            "status": "PRIORITY_QUEUE",
            "source": "voice_ai_emergency",
            "raw": patient,
        }

    speak("Theek hai, aapki request register kar rahi hoon.")

    if is_logged_in_call:
        # Logged-in patient already has profile in app; ask only symptoms for non-emergency.
        return {
            "ok": True,
            "full_name": profile.get("name") or call_meta.get("fallbackName"),
            "age": profile.get("age"),
            "gender": profile.get("gender"),
            "phone": profile.get("phone"),
            "address": profile.get("address"),
            "symptoms": symptoms,
            "priority": priority,
            "emergency": priority == "HIGH",
            "gps": gps_info,
            "location": location,
            "status": "PRIORITY_QUEUE" if priority == "HIGH" else "QUEUED",
            "source": "voice_ai_patient_login",
            "raw": patient,
        }

    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}
    speak("Aap apna pura naam batayenge?")
    patient["Full Name"] = extract_name(listen())

    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}
    speak("Aapki umar kitni hai?")
    patient["Age"] = extract_age(listen())

    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}
    speak("Aap male hain ya female?")
    patient["Gender"] = extract_gender(listen())

    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}
    speak("Apna 10 digit phone number batayenge?")
    patient["Phone"] = extract_phone(listen())

    patient["Address"] = profile.get("address")

    if CANCEL_EVENT.is_set():
        return {"ok": False, "cancelled": True, "error": "Call cancelled"}

    save_to_excel(patient)
    speak("Registration complete.")

    return {
        "ok": True,
        "full_name": patient.get("Full Name"),
        "age": patient.get("Age"),
        "gender": patient.get("Gender"),
        "phone": patient.get("Phone"),
        "address": patient.get("Address"),
        "symptoms": patient.get("Symptoms", []),
        "priority": patient.get("Priority", "LOW"),
        "emergency": patient.get("Emergency", False),
        "gps": patient.get("GPS"),
        "location": location,
        "source": "voice_ai_call",
        "raw": patient,
    }


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        body = json.dumps(payload, default=str).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(200, {"ok": True})

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"status": "ok", "time": datetime.now().isoformat()})
            return
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path == "/report-emergency":
            try:
                content_len = int(self.headers.get("Content-Length", "0") or "0")
                raw_body = self.rfile.read(content_len).decode("utf-8") if content_len > 0 else ""
                payload = json.loads(raw_body)
                
                # Receive: { symptoms, emergencyType, source, location: { lat, lng, ... } }
                # AI Triage confirmed in payload from frontend
                print(f"REPORTED EMERGENCY: {payload.get('emergencyType')}")
                print(f"LOCATION: {payload.get('location')}")
                
                # TODO: In production, use firebase-admin to create appointment here
                # Example:
                # db = firestore.client()
                # db.collection('appointments').add(payload)
                
                self._send(200, {"ok": True, "message": "Emergency appointment logged in backend"})
            except Exception as e:
                self._send(500, {"ok": False, "error": str(e)})
            return

        if self.path != "/simulate-call":
            if self.path == "/cancel-call":
                CANCEL_EVENT.set()
                self._send(200, {"ok": True, "cancelled": True})
                return
            self._send(404, {"error": "not found"})
            return

        if not CALL_LOCK.acquire(blocking=False):
            self._send(409, {"ok": False, "error": "Call already in progress"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", "0") or "0")
            raw_body = self.rfile.read(content_len).decode("utf-8") if content_len > 0 else ""
            call_meta = json.loads(raw_body) if raw_body else {}
            if call_meta is not None and not isinstance(call_meta, dict):
                self._send(400, {"ok": False, "error": "Invalid request payload"})
                return

            CANCEL_EVENT.clear()
            result = run_patient_call(call_meta)
            if result.get("cancelled"):
                self._send(200, result)
                return
            if not result.get("ok"):
                self._send(400, result)
                return
            self._send(200, result)
        except json.JSONDecodeError:
            self._send(400, {"ok": False, "error": "Invalid JSON body"})
        except Exception as err:
            self._send(500, {"ok": False, "error": str(err)})
        finally:
            CANCEL_EVENT.clear()
            CALL_LOCK.release()


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Voice helpline bridge running at http://{HOST}:{PORT}")
    print("POST /simulate-call  |  POST /cancel-call  |  GET /health")
    server.serve_forever()
