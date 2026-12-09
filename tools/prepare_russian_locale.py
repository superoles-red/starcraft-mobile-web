#!/usr/bin/env python3
"""Add the official Russian localization to a private StarCraft Mobile ZIP."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("remastered", type=Path)
    parser.add_argument("game_zip", type=Path)
    parser.add_argument("output_zip", type=Path)
    parser.add_argument("--converter", required=True, type=Path)
    parser.add_argument("--cache", type=Path, default=Path.home() / ".cache/starcraft-mobile-web/media-cache")
    args = parser.parse_args()
    if not (args.remastered / ".build.info").is_file() or not (args.remastered / "Data").is_dir():
        parser.error("Укажите папку StarCraft: Remastered с .build.info и Data.")
    if args.output_zip.exists() or not args.output_zip.parent.is_dir():
        parser.error("Укажите новый ZIP в существующей папке.")

    extras = {"koprulu-locales.mpq": "koprulu-core.mpq", "koprulu-locale-ruru.mpq": "koprulu-locale-ruru.mpq"}
    with zipfile.ZipFile(args.game_zip) as archive:
        entries = archive.infolist()
        names = {Path(entry.filename).name.lower() for entry in entries}
        if "koprulu-core.mpq" not in names or names.intersection(extras):
            parser.error("Нужен игровой ZIP с копией koprulu-core.mpq без русской локализации.")

    with tempfile.TemporaryDirectory(prefix=".starcraft-ru-", dir=args.output_zip.parent) as folder:
        stage = Path(folder)
        repack = stage / "repack"
        subprocess.run([args.converter.resolve(), "repack", args.remastered.resolve(), "--locales-only",
                        "--locales", "ruRU", "--hd", "none", "--out", repack, "--cache", args.cache.resolve()],
                       check=True)
        size = sum(entry.file_size for entry in entries) + sum((repack / source).stat().st_size for source in extras.values())
        if size > 1024 ** 3:
            raise SystemExit("Распакованные файлы превышают лимит браузера в 1 ГБ.")
        result = stage / "package.zip"
        shutil.copyfile(args.game_zip, result)
        with zipfile.ZipFile(result, "a") as archive:
            for name, source in extras.items():
                archive.write(repack / source, name, compress_type=zipfile.ZIP_STORED)
            if error := archive.testzip():
                raise SystemExit(f"Ошибка проверки ZIP: {error}")
        os.link(result, args.output_zip)
    print(f"{args.output_zip} ({args.output_zip.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
