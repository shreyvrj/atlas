"""Fetch the exact editions used for indexing. A different scan can shift every page."""

import argparse
import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
ARCHIVE = DATA / "archive"
SOURCES = json.loads((ROOT / "sources.json").read_text())


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(item):
    dest = ROOT / item["path"]
    if dest.exists() and digest(dest) == item["sha256"]:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        with NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
            part = Path(tmp.name)
        try:
            with urlopen(item["url"], timeout=100) as src, part.open("wb") as file:
                copyfileobj(src, file)
            if digest(part) != item["sha256"]:
                raise ValueError(f"Checksum mismatch for {dest.name}")
            part.chmod(0o644)
            part.replace(dest)
            print("Fetched", item["path"], flush=True)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)
        finally:
            part.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--web", action="store_true", help="Also download the ONNX model"
    )
    groups = ["documents", "model"] + (["web"] if parser.parse_args().web else [])
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(fetch, [item for group in groups for item in SOURCES[group]]))
