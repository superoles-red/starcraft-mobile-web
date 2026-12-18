"""Verify the PWA and reproduce its release-scoped service worker for static hosting."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"
WASM = "engine/koprulu.wasm"
WORKER = "local-files.js"
SHELL = {
    "index.html", "launch.js", "game-files.js", "game-menu.js", "game-groups.js", "game-map.js", "bonus-campaigns.js", "random-maps.js",
    "game-zip.mjs", "share-build.mjs", "share-build.css", "local-library.js", "manifest.webmanifest", "apple-touch-icon.png",
    "engine/koprulu.js", "engine/NOTICES.txt", WASM,
    "ui/starcraft-192.png", "ui/starcraft-512.png", "ui/launcher.css", "ui/Exo2.ttf", "ui/Exo2-OFL.txt",
}
SHELL_ALIASES = {
    # An existing service worker can own the app root but has no cached install page.
    "install.html": "index.html",
    # Older Safari pages and manifests can still point to these icon URLs.
    "ui/starcraft-180.png": "apple-touch-icon.png",
    "ui/app-180.png": "apple-touch-icon.png",
    "ui/app-192.png": "ui/starcraft-192.png",
    "ui/app-512.png": "ui/starcraft-512.png",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", type=Path, help="create a new static site directory")
    args = parser.parse_args()
    shell_sources = {name: SITE / (name + ".gz" if name == WASM else name) for name in SHELL}
    expected = {WORKER} | {p.relative_to(SITE).as_posix() for p in shell_sources.values()}
    actual = {f.relative_to(SITE).as_posix() for f in SITE.rglob("*") if f.is_file()}
    if expected != actual or any(f.is_symlink() for f in SITE.rglob("*")):
        raise ValueError(f"Unexpected or missing files: {sorted(actual ^ expected)}")
    shell = {name: path.read_bytes() for name, path in shell_sources.items()}
    shell[WASM] = gzip.decompress(shell[WASM])
    if shell[WASM][:8] != bytes.fromhex("0061736d01000000"):
        raise ValueError("Invalid WASM header")
    shell.update({alias: shell[source] for alias, source in SHELL_ALIASES.items()})
    shell_hashes = {path: hashlib.sha256(shell[path]).hexdigest() for path in sorted(shell)}
    worker = (SITE / WORKER).read_bytes()
    config = json.dumps(shell_hashes, sort_keys=True, separators=(",", ":"))
    release = hashlib.sha256(config.encode() + worker).hexdigest()[:20]
    header = (f'self.SC_RELEASE = "{release}";\nself.SC_SHELL_HASHES = {config};\n'
              'self.SC_SHELL = Object.keys(self.SC_SHELL_HASHES);\n')
    size = sum(path.stat().st_size for path in shell_sources.values()) + len(worker)
    print(f"Release {release}, {size:,} shell bytes with compressed WASM")
    if args.export:
        args.export.mkdir(parents=True, exist_ok=False)
        for name, data in shell.items():
            target = args.export / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        (args.export / WORKER).write_bytes(header.encode() + worker)


if __name__ == "__main__":
    main()
