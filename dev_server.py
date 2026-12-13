#!/usr/bin/env python3
"""Local trial server: the website AND the API on ONE address, so a phone can open it too.

    python dev_server.py                      # site on http://localhost:8080, API forwarded to http://127.0.0.1:8001
    python dev_server.py --port 9000 --backend http://127.0.0.1:8001

What it does (only the Python standard library is needed):
  * serves frontend/public, with the same "open index.html for any page address" rule a real web server uses
    (so /admin, /company, /rep, /distributor and /product?id=... work),
  * fills in the two build-time placeholders in index.html (%PUBLIC_URL%, %REACT_APP_BACKEND_URL%),
  * forwards every /api/... request to the backend, telling it the real visitor IP (run the backend with TRUSTED_PROXY_COUNT=1),
  * never lets the browser cache files, so every code change shows up on refresh.

This is for TRIALS ONLY. It has no HTTPS and no protection. Anyone on your Wi-Fi who knows the address can open the site.
For a real server use Nginx (see Drop 4).
"""
import argparse
import http.client
import mimetypes
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

HOP_BY_HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers", "transfer-encoding", "upgrade"}
MAX_BODY = 40 * 1024 * 1024  # bigger than any upload the backend accepts (15 MB), so the backend gives the real error message
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("image/svg+xml", ".svg")


def lan_address() -> str:
    """The address other devices on your Wi-Fi can use to reach this computer (no data is sent)."""
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("10.255.255.255", 1))
        return probe.getsockname()[0]
    except OSError:
        return ""
    finally:
        probe.close()


def build_handler(root: Path, backend_host: str, backend_port: int):
    root = root.resolve()

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "MedEdgeDev"

        def log_message(self, fmt, *args):  # one short line per request
            sys.stderr.write("%s  %s\n" % (self.address_string(), fmt % args))

        # ---------- helpers ----------
        def send_json_error(self, status: int, message: str):
            body = ('{"detail": "%s"}' % message.replace('"', "'")).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        # ---------- API: forward to the backend ----------
        def proxy(self):
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                return self.send_json_error(413, "Upload is too large")
            body = self.rfile.read(length) if length else None
            headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP_BY_HOP and k.lower() not in ("host", "x-forwarded-for")}
            headers["X-Forwarded-For"] = self.client_address[0]
            headers["X-Forwarded-Host"] = self.headers.get("Host", "")
            try:
                conn = http.client.HTTPConnection(backend_host, backend_port, timeout=120)
                conn.request(self.command, self.path, body=body, headers=headers)
                resp = conn.getresponse()
            except (OSError, http.client.HTTPException):
                return self.send_json_error(502, f"The backend is not answering on {backend_host}:{backend_port}. Is it running?")
            try:
                self.send_response(resp.status)
                for key, value in resp.getheaders():
                    if key.lower() not in HOP_BY_HOP and key.lower() != "content-length":
                        self.send_header(key, value)
                data = resp.read() if self.command != "HEAD" else b""
                self.send_header("Content-Length", str(len(data) if self.command != "HEAD" else int(resp.getheader("Content-Length") or 0)))
                self.end_headers()
                if data:
                    self.wfile.write(data)
            finally:
                conn.close()

        # ---------- website files ----------
        def serve_site(self):
            path = unquote(urlsplit(self.path).path)
            candidate = (root / path.lstrip("/")).resolve()
            if root not in candidate.parents and candidate != root:   # "../" tricks must never leave the website folder
                return self.send_json_error(403, "Not allowed")
            if candidate.is_dir():
                candidate = candidate / "index.html"
            if not candidate.is_file():
                if "." in Path(path).name:                              # a missing .js / .css / .png is a real 404
                    return self.send_json_error(404, "Not found")
                candidate = root / "index.html"                          # any other address: the single-page app decides
            data = candidate.read_bytes()
            if candidate.name == "index.html":
                data = data.replace(b"%PUBLIC_URL%", b"").replace(b"%REACT_APP_BACKEND_URL%", b"")
            ctype = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
            self.send_response(200)
            self.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text/") or ctype.endswith("javascript") else ""))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)

        def handle_any(self):
            if urlsplit(self.path).path.startswith("/api/") or urlsplit(self.path).path == "/api":
                return self.proxy()
            if self.command not in ("GET", "HEAD"):
                return self.send_json_error(405, "Method not allowed")
            return self.serve_site()

        do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = do_PATCH = do_OPTIONS = handle_any

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8080, help="port for the website (default 8080)")
    parser.add_argument("--host", default="0.0.0.0", help="0.0.0.0 = reachable from your phone (default); 127.0.0.1 = this computer only")
    parser.add_argument("--backend", default="http://127.0.0.1:8001", help="where the backend answers (default http://127.0.0.1:8001)")
    parser.add_argument("--root", default=str(Path(__file__).resolve().parent / "frontend" / "public"), help="website folder")
    args = parser.parse_args()
    target = urlsplit(args.backend)
    root = Path(args.root)
    if not (root / "index.html").is_file():
        sys.exit(f"Cannot find {root / 'index.html'}. Run this from the project folder or pass --root.")
    server = ThreadingHTTPServer((args.host, args.port), build_handler(root, target.hostname or "127.0.0.1", target.port or 80))
    print(f"\nMed-Edge trial server\n  On this computer:  http://localhost:{args.port}")
    ip = lan_address()
    if args.host == "0.0.0.0" and ip:
        print(f"  On your phone (same Wi-Fi):  http://{ip}:{args.port}")
    print(f"  API is forwarded to {args.backend}\n  Press Ctrl+C to stop.\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
