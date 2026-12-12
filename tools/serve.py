#!/usr/bin/env python3
"""Serve the public shell and a private campaign library to this computer."""
import argparse
import gzip
import json
import re
import threading
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

SITE = Path(__file__).resolve().parents[1] / "site"
DEFAULT_PACK = Path.home() / "Documents" / "StarCraft Local Data" / "repack"
ARCHIVE = re.compile(r"(?:koprulu-[a-z0-9-]+\.mpq|starcraft-ui(?:\.kpd|-eurostile(?:-extended)?\.ttf))")
PREFIX = "/generated/repack/"
MAP_PREFIX = "/generated/local-maps/"
MAX_MAP_BYTES = 16 * 1024 * 1024
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".mjs": "text/javascript; charset=utf-8",
         ".png": "image/png", ".ttf": "font/ttf", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json",
         ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8"}
CHUNK = 256 * 1024


def byte_range(header, size):
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header)
    if not match or not any(match.groups()):
        raise ValueError
    first, last = match.groups()
    start = int(first) if first else max(0, size - int(last))
    end = min(size - 1, int(last)) if first and last else size - 1
    if not 0 <= start <= end:
        raise ValueError
    return start, end


def read_maps(archive_path):
    maps, bodies = [], {}
    if not archive_path:
        return maps, bodies
    with zipfile.ZipFile(archive_path) as archive:
        for entry in archive.infolist():
            path = Path(entry.filename)
            suffix = path.suffix.lower()
            if suffix not in (".scm", ".scx") or "maps" not in [p.lower() for p in path.parts[:-1]]:
                continue
            if not 32 <= entry.file_size <= MAX_MAP_BYTES:
                continue
            # Use a simple local URL even when a map has spaces or punctuation in its name.
            url = MAP_PREFIX + str(len(maps)) + suffix
            bodies[url] = archive.read(entry)
            record = {"name": path.name, "path": url.lstrip("/")}
            if path.parts[-4:-2] == ("maps", "bonus") and path.parent.name in ("Enslavers", "DarkVengeance", "Scenarios"):
                record["bonus"] = path.parent.name
            maps.append(record)
    return maps, bodies


class Handler(BaseHTTPRequestHandler):
    def do_HEAD(self):
        self.serve(False)

    def do_GET(self):
        self.serve(True)

    def serve_bytes(self, data, content_type, send_body):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if send_body:
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass


    def serve(self, send_body):
        path = urlsplit(self.path).path
        if path == "/private-library.json":
            archives = [{"name": f.name, "size": f.stat().st_size}
                        for f in sorted(self.server.pack.iterdir())
                        if ARCHIVE.fullmatch(f.name) and f.is_file() and not f.is_symlink()]
            self.serve_bytes(json.dumps({"archives": archives, "maps": self.server.maps}).encode(),
                             "application/json", send_body)
            return
        if path.startswith(MAP_PREFIX):
            data = self.server.map_bodies.get(path)
            if data is None:
                return self.send_error(404)
            self.serve_bytes(data, "application/octet-stream", send_body)
            return
        engine = path == "/engine/koprulu.wasm"
        encoded = False
        if engine:
            f = SITE / "engine/koprulu.wasm.gz"
            # Serve the stored representation directly to browsers, or the identical raw module to other clients.
            encodings = [item.strip() for item in self.headers.get("Accept-Encoding", "").lower().split(",")]
            encoded = "gzip" in encodings
        elif path.startswith(PREFIX) and ARCHIVE.fullmatch(path[len(PREFIX):]):
            f = self.server.pack / path[len(PREFIX):]
        else:
            f = SITE / ("index.html" if path == "/" else path.lstrip("/"))
            if SITE not in f.resolve().parents or f.suffix not in TYPES:
                return self.send_error(404)
        if not f.is_file() or f.is_symlink():
            return self.send_error(404)
        size = f.stat().st_size
        if engine and not encoded:
            with f.open("rb") as stored:
                stored.seek(-4, 2)
                size = int.from_bytes(stored.read(4), "little")  # gzip ISIZE, 32-bit module
        start, end = 0, size - 1
        header = self.headers.get("Range")
        if header:
            try:
                start, end = byte_range(header, size)
            except ValueError:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
        self.send_response(206 if header else 200)
        self.send_header("Content-Type", "application/wasm" if engine else TYPES.get(f.suffix, "application/octet-stream"))
        if engine:
            self.send_header("Vary", "Accept-Encoding")
            if encoded:
                self.send_header("Content-Encoding", "gzip")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        if header:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        if send_body:
            with (gzip.open(f, "rb") if engine and not encoded else f.open("rb")) as stream:
                stream.seek(start)
                left = end - start + 1
                try:
                    while left:
                        block = stream.read(min(CHUNK, left))
                        if not block:
                            break
                        self.wfile.write(block)
                        left -= len(block)
                except (BrokenPipeError, ConnectionResetError):
                    pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, default=DEFAULT_PACK)
    parser.add_argument("--port", type=int, default=8847)
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--maps-zip", type=Path, help="Local game ZIP to use for Random Map")
    args = parser.parse_args()
    url = f"http://127.0.0.1:{args.port}/"
    pack = args.pack.expanduser().resolve()
    sibling = pack.parent / "StarCraft Mobile.zip"
    archive = args.maps_zip or (sibling if sibling.is_file() else None)
    maps, bodies = read_maps(archive)
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.pack = pack
        server.maps, server.map_bodies = maps, bodies
        print(url, flush=True)
        if args.open:
            threading.Timer(.25, lambda: webbrowser.open(url)).start()
        server.serve_forever()


if __name__ == "__main__":
    main()
