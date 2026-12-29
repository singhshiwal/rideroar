#!/usr/bin/env python3
"""Lucknow Ride local server: static files with MP3 Range (206) support + 4-digit multiplayer Bike Race rooms."""
import http.server
import json
import mimetypes
import os
import random
import re
import socketserver
import threading
import time
import urllib.parse

PORT = int(os.environ.get("PORT", "8766"))
BIND = os.environ.get("BIND", "127.0.0.1")
ROOT = os.path.dirname(os.path.abspath(__file__))

ROOMS = {}
ROOMS_LOCK = threading.Lock()
ROOM_TTL = 1800  # 30 min


def prune_rooms():
    now = time.time()
    stale = [k for k, v in ROOMS.items() if now - v["updated"] > ROOM_TTL]
    for k in stale:
        ROOMS.pop(k, None)


def gen_code():
    for _ in range(500):
        c = f"{random.randint(1000, 9999)}"
        if c not in ROOMS:
            return c
    return str(int(time.time()) % 9000 + 1000)


class LucknowHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # quiet logs

    def send_json(self, obj, status=200):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def read_json(self):
        n = int(self.headers.get("Content-Length", "0") or "0")
        if n <= 0 or n > 65536:
            return {}
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return {}

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/room/status":
            qs = urllib.parse.parse_qs(parsed.query)
            code = (qs.get("code", [""])[0] or "").strip()
            with ROOMS_LOCK:
                prune_rooms()
                room = ROOMS.get(code)
                if not room:
                    return self.send_json({"ok": False, "error": "Room not found"}, 404)
                now = time.time()
                active = {pid: p for pid, p in room["players"].items() if now - p.get("ts", 0) < 120}
                room["players"] = active
                return self.send_json({
                    "ok": True,
                    "code": code,
                    "status": room["status"],
                    "startAt": room["startAt"],
                    "hostId": room["hostId"],
                    "players": list(active.values())
                })
        return self.serve_static(parsed.path)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        body = self.read_json()

        if parsed.path == "/api/room/create":
            pid = str(body.get("id") or f"p{random.randint(10000,99999)}")
            name = str(body.get("name") or "Rider")[:16]
            color = int(body.get("color") or 0xc62333)
            with ROOMS_LOCK:
                prune_rooms()
                code = gen_code()
                now = time.time()
                ROOMS[code] = {
                    "code": code,
                    "hostId": pid,
                    "status": "waiting",
                    "startAt": 0,
                    "updated": now,
                    "players": {
                        pid: {"id": pid, "name": name, "color": color, "s": 0, "lat": 4.2, "h": 0, "v": 0, "finished": False, "finishTime": 0, "penaltySec": 0, "ts": now}
                    }
                }
            return self.send_json({"ok": True, "code": code, "id": pid, "room": ROOMS[code]})

        if parsed.path == "/api/room/join":
            code = str(body.get("code") or "").strip()
            pid = str(body.get("id") or f"p{random.randint(10000,99999)}")
            name = str(body.get("name") or "Rider")[:16]
            color = int(body.get("color") or 0x1d4ed8)
            with ROOMS_LOCK:
                prune_rooms()
                room = ROOMS.get(code)
                if not room:
                    return self.send_json({"ok": False, "error": "Room code " + code + " not found"}, 404)
                now = time.time()
                room["updated"] = now
                room["players"][pid] = {"id": pid, "name": name, "color": color, "s": 0, "lat": 4.2, "h": 0, "v": 0, "finished": False, "finishTime": 0, "penaltySec": 0, "ts": now}
                return self.send_json({"ok": True, "code": code, "id": pid, "status": room["status"], "startAt": room["startAt"], "players": list(room["players"].values())})

        if parsed.path == "/api/room/start":
            code = str(body.get("code") or "").strip()
            with ROOMS_LOCK:
                room = ROOMS.get(code)
                if not room:
                    return self.send_json({"ok": False, "error": "Room not found"}, 404)
                now = time.time()
                room["status"] = "racing"
                room["startAt"] = now + 3.2
                room["updated"] = now
                return self.send_json({"ok": True, "status": "racing", "startAt": room["startAt"]})

        if parsed.path == "/api/room/state":
            code = str(body.get("code") or "").strip()
            pid = str(body.get("id") or "")
            with ROOMS_LOCK:
                room = ROOMS.get(code)
                if not room:
                    return self.send_json({"ok": False, "error": "Room not found"}, 404)
                now = time.time()
                room["updated"] = now
                if pid:
                    room["players"][pid] = {
                        "id": pid,
                        "name": str(body.get("name") or "Rider")[:16],
                        "color": int(body.get("color") or 0xc62333),
                        "s": float(body.get("s") or 0),
                        "lat": float(body.get("lat") or 0),
                        "h": float(body.get("h") or 0),
                        "v": float(body.get("v") or 0),
                        "lap": int(body.get("lap") or 0),
                        "finished": bool(body.get("finished")),
                        "finishTime": float(body.get("finishTime") or 0),
                        "penaltySec": float(body.get("penaltySec") or 0),
                        "ts": now
                    }
                active = [p for p in room["players"].values() if now - p.get("ts", 0) < 45]
                return self.send_json({"ok": True, "status": room["status"], "startAt": room["startAt"], "players": active, "serverTime": now})

        return self.send_json({"ok": False, "error": "Unknown endpoint"}, 404)

    def serve_static(self, req_path):
        rel = urllib.parse.unquote(req_path).lstrip("/")
        if not rel:
            rel = "index.html"
        full = os.path.normpath(os.path.join(ROOT, rel))
        if not full.startswith(ROOT + os.sep) and full != ROOT:
            self.send_error(403)
            return
        if not os.path.isfile(full):
            self.send_error(404)
            return
        size = os.path.getsize(full)
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        rng = self.headers.get("Range")
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)", rng)
            if m:
                start = int(m.group(1)) if m.group(1) else 0
                end = int(m.group(2)) if m.group(2) else size - 1
                end = min(end, size - 1)
                if start <= end:
                    length = end - start + 1
                    self.send_response(206)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                    self.send_header("Content-Length", str(length))
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    with open(full, "rb") as f:
                        f.seek(start)
                        self.wfile.write(f.read(length))
                    return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        with open(full, "rb") as f:
            while True:
                chunk = f.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    print(f"Serving Lucknow Ride + Multiplayer Rooms on http://{BIND}:{PORT}")
    with ThreadedHTTPServer((BIND, PORT), LucknowHandler) as httpd:
        httpd.serve_forever()
