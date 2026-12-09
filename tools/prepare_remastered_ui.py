#!/usr/bin/env python3
"""Add interface-only Remastered data to a private copy of a classic StarCraft Mobile ZIP."""

import argparse
import os
from pathlib import Path
import shutil
import tempfile
import zipfile

from prepare_pack import TOOLS, prepare_converter, run

FONTS = {
    "starcraft-ui-eurostile.ttf": "font/EUROSTILE-REG.TTF",
    "starcraft-ui-eurostile-extended.ttf": "font/EUROSTILEEXT-REG.TTF",
}


def prepare(converter, source, classic, output):
    if not (source / ".build.info").is_file() or not (source / "Data").is_dir():
        raise SystemExit(f"Укажите папку StarCraft: Remastered с .build.info и Data: {source}")
    if output.exists() or not output.parent.is_dir():
        raise SystemExit(f"Для результата нужен новый ZIP в существующей папке: {output}")
    with zipfile.ZipFile(classic) as archive:
        entries = archive.infolist()
        names = [Path(item.filename).name.lower() for item in entries]
        if names.count("koprulu-core.mpq") != 1 or any(name.startswith("starcraft-ui") for name in names):
            raise SystemExit("Укажите классический ZIP без добавленного оформления Remastered.")
    with tempfile.TemporaryDirectory(prefix=".starcraft-ui-", dir=output.parent) as directory:
        stage = Path(directory)
        pack = stage / "starcraft-ui.kpd"
        run(str(converter), "ui-overlay", str(source), str(pack))
        for name, original in FONTS.items():
            run(str(converter), "extract", str(source), original, str(stage / name))
        extras = sorted(stage.iterdir())
        if sum(item.file_size for item in entries) + sum(path.stat().st_size for path in extras) > 1024 ** 3:
            raise SystemExit("Распакованные файлы превышают лимит браузера в 1 ГБ.")
        result = stage / "package.zip"
        shutil.copyfile(classic, result)
        with zipfile.ZipFile(result, "a") as archive:
            for path in extras:
                archive.write(path, path.name, compress_type=zipfile.ZIP_STORED)
            broken = archive.testzip()
            if broken:
                raise SystemExit(f"Ошибка проверки ZIP: {broken}")
        # Link atomically without overwriting a file created since the earlier check.
        os.link(result, output)
    print(f"{output} ({output.stat().st_size:,} bytes)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("remastered", type=Path)
    parser.add_argument("classic_zip", type=Path)
    parser.add_argument("output_zip", type=Path)
    parser.add_argument("--converter", type=Path, help="Use a kp_convert built with remastered-ui-export.patch")
    parser.add_argument("--work", type=Path, default=Path.home() / ".cache/starcraft-mobile-web")
    parser.add_argument("--jobs", type=int, default=6)
    args = parser.parse_args()
    if args.converter:
        converter = args.converter.resolve()
    else:
        _, converter = prepare_converter(args.work.resolve(), args.jobs, (TOOLS / "remastered-ui-export.patch",))
    prepare(converter, args.remastered.resolve(), args.classic_zip.resolve(), args.output_zip.resolve())


if __name__ == "__main__":
    main()
