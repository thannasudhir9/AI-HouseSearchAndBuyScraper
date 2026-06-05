#!/usr/bin/env python3
from __future__ import annotations

import json
import os
import queue as _queue
import subprocess
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs


ROOT = Path(__file__).resolve().parent.parent
STORE_FILE = ROOT / "data" / "scraped_data_store.json"
DEBUG_LOG_FILE = ROOT / "data" / "debug_log.json"

_scrape_jobs: dict[str, dict] = {}


def _run_scrape_job(job_id: str) -> None:
    job = _scrape_jobs[job_id]
    q: _queue.Queue = job["q"]

    def emit(line: str) -> None:
        line = (line or "").rstrip()
        if not line:
            return
        q.put(line)
        job["lines"].append(line)

    def stream_proc(cmd: list[str], label: str) -> int:
        emit(f"▶ [{label}] Starting...")
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=str(ROOT),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            for raw in proc.stdout:
                emit(raw)
            proc.wait()
            if proc.returncode == 0:
                emit(f"✓ [{label}] Done (exit 0)")
            else:
                emit(f"✗ [{label}] Error — exit code {proc.returncode}")
            return proc.returncode
        except FileNotFoundError as exc:
            emit(f"✗ [{label}] Command not found: {exc}")
            return -1
        except Exception as exc:
            emit(f"✗ [{label}] Exception: {exc}")
            return -1

    emit("════════════════════════════════════")
    emit("  Frankfurt Housing Finder — Scrape")
    emit("════════════════════════════════════")

    emit("📍 Source 1/4 — ImmobilienScout24 (Playwright)")
    stream_proc(["node", "scripts/scrape_is24_playwright.mjs"], "is24")

    emit("📍 Source 2/4 — Deutsche Bank (direct listings)")
    stream_proc(["python3", "scripts/scrape_deutsche_bank.py"], "deutsche-bank")

    emit("📍 Source 3/4 — Ohne-Makler (no-broker listings)")
    stream_proc(["node", "scripts/scrape_ohne_makler.mjs"], "ohne-makler")

    emit("📍 Source 4/4 — Multi-source crawler + refresh store + snapshot")
    stream_proc(
        ["python3", "scripts/scrape_multi_source.py", "--max-pages", "80", "--max-depth", "2"],
        "multi-source",
    )

    emit("📍 Finalising — Refreshing data store + snapshot")
    stream_proc(["python3", "scripts/refresh_data_store.py"], "store")

    emit("════════════════════════════════════")
    emit("✓ All done — website will auto-refresh")
    emit("════════════════════════════════════")

    q.put(None)  # sentinel
    job["done"] = True


class AppHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        parsed = urlparse(self.path)

        if parsed.path == "/api/scrape-status":
            store: dict = {}
            if STORE_FILE.exists():
                try:
                    store = json.loads(STORE_FILE.read_text(encoding="utf-8"))
                except Exception:
                    pass
            self._send_json({
                "last_scraped_at": store.get("last_scraped_at"),
                "stats": store.get("stats", {}),
                "files": store.get("files", {}),
            })
            return

        if parsed.path == "/api/debug-log":
            log: dict = {}
            if DEBUG_LOG_FILE.exists():
                try:
                    log = json.loads(DEBUG_LOG_FILE.read_text(encoding="utf-8"))
                except Exception:
                    pass
            self._send_json(log)
            return

        if parsed.path == "/api/scrape-stream":
            params = parse_qs(parsed.query)
            job_id = (params.get("job") or [None])[0]
            job = _scrape_jobs.get(job_id or "")
            if not job:
                self._send_json({"error": "job not found"}, status=404)
                return

            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()

            def write_event(event_type: str | None, data: str) -> bool:
                try:
                    if event_type:
                        self.wfile.write(f"event: {event_type}\n".encode())
                    self.wfile.write(f"data: {data}\n\n".encode())
                    self.wfile.flush()
                    return True
                except (BrokenPipeError, ConnectionResetError, OSError):
                    return False

            # Replay buffered lines first (in case client reconnects)
            for line in list(job["lines"]):
                if not write_event(None, json.dumps({"line": line})):
                    return

            if job["done"]:
                write_event("done", "{}")
                return

            # Stream live until done
            while True:
                try:
                    item = job["q"].get(timeout=90)
                    if item is None:
                        write_event("done", "{}")
                        break
                    if not write_event(None, json.dumps({"line": item})):
                        break
                except _queue.Empty:
                    # Keep-alive ping
                    if not write_event("ping", "{}"):
                        break
            return

        return super().do_GET()

    def do_POST(self):  # noqa: N802
        parsed = urlparse(self.path)

        if parsed.path == "/api/trigger-scrape":
            import time as _t
            job_id = str(int(_t.time() * 1000))
            _scrape_jobs[job_id] = {"q": _queue.Queue(), "lines": [], "done": False}
            threading.Thread(
                target=_run_scrape_job, args=(job_id,), daemon=True
            ).start()
            self._send_json({"ok": True, "job_id": job_id})
            return

        self._send_json({"ok": False, "message": "Unknown endpoint."}, status=404)

    def log_message(self, fmt, *args):
        # Suppress noisy SSE stream log entries
        if args and "/api/scrape-stream" in str(args[0]):
            return
        super().log_message(fmt, *args)


def main():
    host = "0.0.0.0"
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer((host, port), AppHandler)
    print(f"Serving at http://localhost:{port}")
    print("API: GET /api/scrape-status | POST /api/trigger-scrape | GET /api/scrape-stream?job=<id>")
    server.serve_forever()


if __name__ == "__main__":
    main()
