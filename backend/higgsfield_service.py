"""Runs in its own container: the only place the Higgsfield CLI and its login live.

It gets none of the studio's secrets or files; only the backend can reach it (private network).
Standard library only.
"""
import html
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOME = Path(os.environ.get("HIGGSFIELD_HOME", "/app/outputs/higgs"))
CALLBACK_PORT = 8765
LOGIN_SECONDS = 600
_lock = threading.Lock()
_login: dict = {}  # the sign-in waiting for approval


def _env() -> dict:
    HOME.mkdir(parents=True, exist_ok=True)
    return {"PATH": os.environ.get("PATH", ""), "HOME": str(HOME), "USERPROFILE": str(HOME),
            "SYSTEMROOT": os.environ.get("SYSTEMROOT", "")}


def _cli(*args: str, timeout: int = 40) -> tuple[bool, str]:
    binary = shutil.which("higgsfield")
    if not binary:
        return False, "Higgsfield CLI is not installed."
    try:
        result = subprocess.run([binary, *args, "--no-color"], capture_output=True, text=True, timeout=timeout, env=_env())
    except subprocess.TimeoutExpired:
        return False, "The Higgsfield CLI did not answer in time."
    return result.returncode == 0, (result.stdout or result.stderr).strip()


def status() -> dict:
    if not shutil.which("higgsfield"):
        return {"installed": False, "connected": False, "detail": "Higgsfield CLI is not installed."}
    # without a token the CLI complains about workspaces, which only confuses; its output is never shown
    if not _cli("auth", "token")[0]:
        return {"installed": True, "connected": False, "detail": "Not signed in yet."}
    ok, output = _cli("account", "status")
    spaces = []
    if not ok and "workspace" in output.lower():
        # signed in, but the CLI also wants a workspace; take the first one
        spaces = workspaces()
        if spaces:
            _cli("workspace", "set", spaces[0])
            ok, output = _cli("account", "status")
    return {"installed": True, "connected": ok, "detail": output[:600]}


def _items(output: str, key: str) -> list:
    try:
        data = json.loads(output)
    except ValueError:
        return []
    return data if isinstance(data, list) else data.get(key) or data.get("items") or []


def workspaces() -> list[str]:
    ok, output = _cli("workspace", "list", "--json")
    return [str(w["id"]) for w in _items(output, "workspaces") if isinstance(w, dict) and w.get("id")] if ok else []


def _stop_login() -> None:
    process = _login.pop("process", None)
    if process and process.poll() is None:
        process.kill()


def login_start() -> dict:
    with _lock:
        _stop_login()
        binary = shutil.which("higgsfield")
        if not binary:
            return {"error": "Higgsfield CLI is not installed."}
        log = tempfile.NamedTemporaryFile("w+", delete=False)
        process = subprocess.Popen([binary, "auth", "login", "--port", str(CALLBACK_PORT), "--no-color"],
                                   stdout=log, stderr=subprocess.STDOUT, env=_env())
        _login["process"] = process
        timer = threading.Timer(LOGIN_SECONDS, process.kill)
        timer.daemon = True
        timer.start()
        # The CLI writes a small page holding the sign-in link; take the link out of it.
        for _ in range(50):
            time.sleep(0.2)
            found = re.search(r"file://(\S+\.html)", Path(log.name).read_text(errors="ignore"))
            if found and Path(found.group(1)).is_file():
                page = html.unescape(Path(found.group(1)).read_text(errors="ignore"))
                link = re.search(r"https://[^\"'<> ]*oauth/authorize[^\"'<> ]*", page)
                if link:
                    return {"url": link.group(0)}
        _stop_login()
        return {"error": "Could not start the sign-in."}


def login_finish(callback: str) -> dict:
    """The admin's browser ends on http://localhost:8765/callback?...; replay it to the waiting CLI."""
    parsed = urllib.parse.urlparse(callback.strip())
    if parsed.scheme != "http" or parsed.hostname not in ("localhost", "127.0.0.1") \
            or parsed.port != CALLBACK_PORT or parsed.path != "/callback" or "code=" not in parsed.query:
        return {"error": f"Paste the whole address that starts with http://localhost:{CALLBACK_PORT}/callback"}
    with _lock:
        process = _login.get("process")
        if not process or process.poll() is not None:
            return {"error": "The sign-in expired. Press Log in again."}
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{CALLBACK_PORT}/callback?{parsed.query}", timeout=30).read()
            process.wait(timeout=30)
        except Exception:
            return {"error": "Higgsfield did not accept that address. Press Log in again."}
        _login.pop("process", None)
    return status()


def logout() -> dict:
    with _lock:
        _stop_login()
        _cli("auth", "logout")
    return status()


def models() -> dict:
    ok, output = _cli("model", "list", "--json")
    items = _items(output, "models") if ok else []
    names = [str(m.get("job_type") or m.get("id") or m.get("name")) if isinstance(m, dict) else str(m) for m in items]
    return {"models": [n for n in names if n and n != "None"]}


class Handler(BaseHTTPRequestHandler):
    def _send(self, body: dict) -> None:
        payload = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        routes = {"/status": status, "/models": models, "/health": lambda: {"ok": True}}
        if self.path not in routes:
            return self.send_error(404)
        self._send(routes[self.path]())

    def do_POST(self):
        # a JSON content type cannot be sent cross-site without a preflight, which is never granted here
        if self.headers.get("Content-Type") != "application/json":
            return self.send_error(415)
        body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 8192)) or b"{}")
        if self.path == "/login/start":
            return self._send(login_start())
        if self.path == "/login/finish":
            return self._send(login_finish(str(body.get("url", ""))))
        if self.path == "/logout":
            return self._send(logout())
        self.send_error(404)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8090), Handler).serve_forever()
