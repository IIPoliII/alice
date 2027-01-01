"""Fetch the pinned VorpalFix release and unpack its game packs for the web build.

VorpalFix (Wemino, GPL-3.0) ships retouched game assets, so its packs are never
committed: the build places them next to the player, which loads them for every
2011 installation.
"""

import argparse
import hashlib
import io
import urllib.request
from pathlib import Path
from zipfile import ZipFile

VERSION = "4.2.1"
URL = f"https://github.com/Wemino/VorpalFix/releases/download/{VERSION}/VorpalFix.zip"
SHA256 = "e3c1c4e7b032410319db1a4c2f519eac473005f24570438be63da88bf3e9495a"
PACKS = (
    "base/pak6_VorpalFix.pk3",
    "base/pak7_VorpalFix_menu.pk3",
    "base/loc/INT/base_e_VorpalFix.pk3",
    "base/loc/DEU/base_g_VorpalFix.pk3",
    "base/loc/FRA/base_f_VorpalFix.pk3",
    "base/loc/ESN/base_s_VorpalFix.pk3",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("output", type=Path, help="web site directory")
    parser.add_argument("--archive", type=Path, help="use a VorpalFix.zip already on disk")
    args = parser.parse_args()

    if args.archive:
        data = args.archive.read_bytes()
    else:
        with urllib.request.urlopen(URL) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit(f"VorpalFix.zip does not match release {VERSION}")

    target = args.output / "vorpalfix"
    with ZipFile(io.BytesIO(data)) as archive:
        for name in PACKS:
            path = target / name.removeprefix("base/")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(archive.read(name))
    (target / "NOTICE.txt").write_text(
        f"VorpalFix {VERSION} by Wemino, GPL-3.0\nhttps://github.com/Wemino/VorpalFix\n",
        encoding="utf-8",
    )
    print(f"VorpalFix {VERSION} -> {target}")


if __name__ == "__main__":
    main()
