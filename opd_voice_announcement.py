import asyncio
import json
import os
import random
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import edge_tts
    from playsound import playsound
except Exception:
    edge_tts = None
    playsound = None


HOST = "127.0.0.1"
PORT = 8002

ANNOUNCE_LOCK = threading.Lock()
CANCEL_EVENT = threading.Event()

DOCTOR_ROOM_MAP = {
    "general": "Room 1",
    "orthopedic": "Room 2",
}

DOCTOR_LABEL_MAP = {
    "general": "General OPD",
    "orthopedic": "Orthopedic OPD",
}


# ================= TTS =================
async def edge_speak(text):
    filename = "opd_announcement.mp3"
    await edge_tts.Communicate(
        text,
        voice="hi-IN-SwaraNeural",
    ).save(filename)
    playsound(filename)
    if os.path.exists(filename):
        os.remove(filename)


def speak(text):
    if CANCEL_EVENT.is_set():
        return

    print("ANNOUNCEMENT:", text)
    time.sleep(random.uniform(0.2, 0.5))

    if edge_tts and playsound:
        try:
            asyncio.run(edge_speak(text))
        except RuntimeError:
            pass
        except Exception:
            pass


# ================= ANNOUNCEMENT BUILDER =================
def _is_emergency(data):
    if not isinstance(data, dict):
        return False

    if data.get("emergency") is True:
        return True

    priority = str(data.get("priority", "")).strip().lower()
    if priority == "emergency":
        return True

    return False


def _normalize_doctor_type(data):
    raw = str(
        data.get("doctor_type")
        or data.get("assignedDoctorType")
        or data.get("doctorType")
        or ""
    ).strip().lower()
    if raw in ("orthopedic", "ortho"):
        return "orthopedic"
    return "general"


def build_announcement(data):
    """
    Expected payload:
    {
      "full_name": "Rahul Patil",
      "token": 23,
      "opd_room": "Room 2",                 # optional, overrides mapping
      "language": "hindi",
      "doctor_type": "general|orthopedic",  # optional, default general
      "priority": "normal" | "emergency",
      "emergency": true | false
    }
    """
    name = str(data.get("full_name") or "Patient").strip()
    token = data.get("token")
    doctor_type = _normalize_doctor_type(data)
    default_room = DOCTOR_ROOM_MAP.get(doctor_type, "OPD Room")
    room = str(data.get("opd_room") or default_room).strip()
    opd_label = DOCTOR_LABEL_MAP.get(doctor_type, "OPD")
    language = str(data.get("language") or "hindi").strip().lower()

    # Emergency announcement should not speak patient name.
    subject = "Emergency" if _is_emergency(data) else name
    token_text = f"Token number {token}. " if token not in (None, "") else ""

    if language == "marathi":
        return f"{token_text}{subject} krupaya {room} ({opd_label}) madhe ya."

    if language == "english":
        return f"{token_text}{subject}, please proceed to {room} ({opd_label})."

    # Default Hindi
    return f"{token_text}{subject}, kripya {room} ({opd_label}) mein aayein."


# ================= HTTP HANDLER =================
class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        body = json.dumps(payload, default=str).encode("utf-8")

        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS, GET")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(200, {"ok": True})

    def do_GET(self):
        if self.path == "/health":
            self._send(
                200,
                {
                    "status": "OPD Voice System Running",
                    "time": datetime.now().isoformat(),
                },
            )
            return
        self._send(404, {"error": "Not Found"})

    def do_POST(self):
        if self.path == "/cancel-announcement":
            CANCEL_EVENT.set()
            self._send(200, {"ok": True, "cancelled": True})
            return

        if self.path != "/announce-next":
            self._send(404, {"error": "Not Found"})
            return

        if not ANNOUNCE_LOCK.acquire(blocking=False):
            self._send(409, {"ok": False, "error": "Announcement in progress"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", "0") or "0")
            raw_body = self.rfile.read(content_len).decode("utf-8") if content_len > 0 else "{}"
            payload = json.loads(raw_body)
            if not isinstance(payload, dict):
                self._send(400, {"ok": False, "error": "Invalid request payload"})
                return

            CANCEL_EVENT.clear()
            message = build_announcement(payload)
            speak(message)

            self._send(
                200,
                {
                    "ok": True,
                    "message": message,
                    "announced_at": datetime.now().isoformat(),
                },
            )
        except json.JSONDecodeError:
            self._send(400, {"ok": False, "error": "Invalid JSON body"})
        except Exception as e:
            self._send(500, {"ok": False, "error": str(e)})
        finally:
            CANCEL_EVENT.clear()
            ANNOUNCE_LOCK.release()


# ================= SERVER START =================
if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"OPD Voice Announcement running at http://{HOST}:{PORT}")
    print("POST /announce-next | POST /cancel-announcement | GET /health")
    server.serve_forever()
