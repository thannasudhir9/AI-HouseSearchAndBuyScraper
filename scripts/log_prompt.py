#!/usr/bin/env python3
from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo


LOG_FILE = Path(__file__).resolve().parent.parent / "logs" / "prompt_logs.md"


def append_log(prompt_text: str, actor: str, timezone_name: str) -> None:
    tz = ZoneInfo(timezone_name)
    now = datetime.now(tz).strftime("%Y-%m-%d %H:%M:%S %Z")
    entry = f"- {now} | {actor} | {prompt_text.strip()}\n"

    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    if not LOG_FILE.exists():
        LOG_FILE.write_text("# Prompt Logs\n\n## Entries\n\n", encoding="utf-8")

    with LOG_FILE.open("a", encoding="utf-8") as handle:
        handle.write(entry)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Append a timestamped prompt/activity entry to logs/prompt_logs.md"
    )
    parser.add_argument("--prompt", required=True, help="Prompt text to log")
    parser.add_argument("--actor", default="user", help="Actor label (default: user)")
    parser.add_argument(
        "--timezone",
        default="Europe/Berlin",
        help="IANA timezone name (default: Europe/Berlin)",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    append_log(args.prompt, args.actor, args.timezone)
    print(f"Logged prompt to {LOG_FILE}")


if __name__ == "__main__":
    main()
