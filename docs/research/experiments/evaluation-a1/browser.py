"""Verify an independently installed mac-arm64 Chrome for Testing, never /Applications."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import zipfile

PRODUCT = "Google Chrome for Testing"
VERSION = "159.0.8154.112"
SOURCE = f"https://storage.googleapis.com/chrome-for-testing-public/{VERSION}/mac-arm64/chrome-mac-arm64.zip"
ARCHIVE = "5e17989f49537c43cc79c976d395f59fdae24d3e5c819922fd7ead662d9ad743"
EXECUTABLE = "52ceb7e3755e2e27cfbf1ae0d21c8f78432cca48e3bd89d18f8a527ec7e77b78"
LOCK = "0504e479bc4fff771c7e4eb943ab0db0ed142d16dcad05b7cedcf361418c4874"
RELATIVE = f"bins/cft112/chrome-mac-arm64/{PRODUCT}.app/Contents/MacOS/{PRODUCT}"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def verify(root, binary, provision=False):
    bundle = root / "bins/cft112"
    archive = root / "bins/cft112.zip"
    lock = root / "browser.lock.json"
    require(binary == root / RELATIVE and binary.resolve(strict=True) == binary, "binary path")
    require(digest(archive) == ARCHIVE, "archive")
    if provision:
        # Reconstruct the validation lock from the pinned ZIP, including symbolic links.
        entries = {}
        with zipfile.ZipFile(archive) as z:
            for entry in z.infolist():
                if entry.is_dir():
                    continue
                path = bundle / entry.filename
                require(stat.S_ISLNK(entry.external_attr >> 16) == path.is_symlink(), "type")
                entries[entry.filename] = hashlib.sha256(z.read(entry)).hexdigest()
        data = dict(entries=entries, executable=RELATIVE, platform="mac-arm64", product=PRODUCT,
                    sha256=EXECUTABLE, source=SOURCE, version=VERSION, zipSha256=ARCHIVE)
        encoded = (json.dumps(data, indent=2, sort_keys=True) + "\n").encode()
        require(hashlib.sha256(encoded).hexdigest() == LOCK, "archive inventory")
        if not lock.exists():
            with lock.open("xb") as f:
                f.write(encoded)
    require(digest(lock) == LOCK, "browser lock")
    entries = json.loads(lock.read_bytes())["entries"]
    require({str(p.relative_to(bundle)) for p in bundle.rglob("*")
             if p.is_symlink() or p.is_file()} == entries.keys(), "inventory")
    for name, expected in entries.items():
        path = bundle / name
        require(path.resolve(strict=True).is_relative_to(bundle), "link escape")
        actual = (hashlib.sha256(os.fsencode(os.readlink(path))).hexdigest()
                  if path.is_symlink() else digest(path))
        require(actual == expected, "bundle drift: " + name)
    require(digest(binary) == EXECUTABLE, "executable")
    require(subprocess.check_output(["lipo", "-archs", binary], text=True).strip() == "arm64", "arch")


if __name__ == "__main__":
    base = Path(__file__).resolve().parents[5]
    verify(base, Path(sys.argv[1]), "--provision" in sys.argv[2:])
