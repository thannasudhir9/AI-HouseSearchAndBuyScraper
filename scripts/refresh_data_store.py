#!/usr/bin/env python3
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SNAPSHOTS_DIR = DATA_DIR / "snapshots"
BASE_FILE = DATA_DIR / "listings.json"
MULTI_FILE = DATA_DIR / "listings_multi_source.json"
IS24_FILE = DATA_DIR / "listings_is24.json"
OM_FILE = DATA_DIR / "listings_ohne_makler.json"
STORE_FILE = DATA_DIR / "scraped_data_store.json"

HESSEN_TRANSFER_TAX_PCT = 6.0
NOTARY_FEE_PCT = 1.5
LAND_REGISTRY_FEE_PCT = 0.5
BROKER_FEE_PCT = 3.57


def backfill_fees(item: dict) -> dict:
    price = item.get("price")
    if not price:
        return item
    if item.get("brokerFee") is not None:
        return item
    item = dict(item)
    item["brokerFee"] = round(price * BROKER_FEE_PCT / 100)
    item["notaryFee"] = round(price * NOTARY_FEE_PCT / 100)
    item["transferTax"] = round(price * HESSEN_TRANSFER_TAX_PCT / 100)
    item["landRegistryFee"] = round(price * LAND_REGISTRY_FEE_PCT / 100)
    item["feesEstimated"] = True
    return item


def read_json(path: Path) -> list[dict]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def dedup(items: list[dict]) -> list[dict]:
    """Deduplicate by URL (primary) then by title+city+price combo."""
    seen_urls: set[str] = set()
    seen_fingerprints: set[str] = set()
    result: list[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        url = item.get("url") or ""
        if url and url in seen_urls:
            continue
        fp = f"{(item.get('title') or '').lower().strip()}|{(item.get('city') or '').lower().strip()}|{item.get('price')}"
        if fp in seen_fingerprints and not url:
            continue
        if url:
            seen_urls.add(url)
        seen_fingerprints.add(fp)
        result.append(item)
    return result


def build_store() -> dict:
    base_listings = read_json(BASE_FILE)
    multi_listings = read_json(MULTI_FILE)
    is24_listings = read_json(IS24_FILE)
    om_listings = read_json(OM_FILE)

    raw_merged: list[dict] = [*base_listings, *multi_listings, *is24_listings, *om_listings]
    merged = [backfill_fees(item) for item in dedup(raw_merged)]

    now = datetime.now(ZoneInfo("Europe/Berlin"))
    last_scraped_at = now.strftime("%Y-%m-%d %H:%M:%S %Z")
    sources = sorted({(x.get("source") or "unknown") for x in merged})
    cities = sorted({(x.get("city") or "unknown") for x in merged})

    return {
        "last_scraped_at": last_scraped_at,
        "files": {
            "base_file": "data/listings.json",
            "multi_source_file": "data/listings_multi_source.json",
            "is24_file": "data/listings_is24.json",
            "store_file": "data/scraped_data_store.json",
        },
        "stats": {
            "base_count": len(base_listings),
            "multi_source_count": len(multi_listings),
            "is24_count": len(is24_listings),
            "om_count": len(om_listings),
            "merged_count": len(merged),
            "sources": sources,
            "cities": cities,
        },
        "records": merged,
    }


def save_snapshot(store: dict, now: datetime) -> Path:
    SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = now.strftime("%Y%m%d_%H%M%S")
    snap_path = SNAPSHOTS_DIR / f"scrape_{ts}.json"
    snap_payload = {
        "scraped_at": store["last_scraped_at"],
        "stats": store["stats"],
        "records": store["records"],
    }
    snap_path.write_text(json.dumps(snap_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return snap_path


def list_snapshots() -> list[dict]:
    if not SNAPSHOTS_DIR.exists():
        return []
    snaps = sorted(SNAPSHOTS_DIR.glob("scrape_*.json"), reverse=True)
    result = []
    for p in snaps:
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            result.append({
                "file": p.name,
                "scraped_at": data.get("scraped_at"),
                "count": data.get("stats", {}).get("merged_count", 0),
                "sources": data.get("stats", {}).get("sources", []),
            })
        except Exception:
            pass
    return result


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    now = datetime.now(ZoneInfo("Europe/Berlin"))
    store = build_store()

    STORE_FILE.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Updated store: {STORE_FILE}")
    print(f"Last scraped at: {store['last_scraped_at']}")
    print(f"Merged records (deduped): {store['stats']['merged_count']}")
    print(f"  - Deutsche Bank base: {store['stats']['base_count']}")
    print(f"  - Multi-source: {store['stats']['multi_source_count']}")
    print(f"  - ImmobilienScout24: {store['stats']['is24_count']}")
    print(f"  - Sources: {', '.join(store['stats']['sources'])}")
    print(f"  - Cities: {', '.join(store['stats']['cities'])}")

    snap_path = save_snapshot(store, now)
    print(f"Snapshot saved: {snap_path}")

    # Write snapshot index for the UI
    snapshots = list_snapshots()
    snap_index = SNAPSHOTS_DIR / "index.json"
    snap_index.write_text(json.dumps(snapshots, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Snapshot index: {len(snapshots)} total snapshots")


if __name__ == "__main__":
    main()
