#!/usr/bin/env python3
from __future__ import annotations

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parent.parent
DOC_FILES = [
    ROOT / "README.md",
    ROOT / "docs" / "PROJECT_DOCUMENTATION.md",
    ROOT / "docs" / "FUTURE_SCOPE.md",
    ROOT / "docs" / "IMMOBILIENSCOUT24_API.md",
]


def update_file_timestamp(path: Path, stamp: str) -> bool:
    if not path.exists():
        print(f"Skipped (missing): {path}")
        return False

    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines:
        return False

    timestamp_line = f"Last updated: {stamp}"
    if len(lines) >= 2 and lines[1].startswith("Last updated: "):
        lines[1] = timestamp_line
    else:
        lines.insert(1, timestamp_line)
        lines.insert(2, "")

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Updated: {path}")
    return True


def main() -> None:
    now = datetime.now(ZoneInfo("Europe/Berlin")).strftime("%Y-%m-%d %H:%M:%S %Z")
    updated_count = 0
    for doc_file in DOC_FILES:
        updated_count += int(update_file_timestamp(doc_file, now))

    print(f"\nDone. Updated {updated_count} documentation file(s).")


if __name__ == "__main__":
    main()
