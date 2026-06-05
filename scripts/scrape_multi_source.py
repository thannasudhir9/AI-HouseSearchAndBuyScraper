#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import re
import time
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

DEFAULT_OUTPUT_PATH = Path(__file__).resolve().parent.parent / "data" / "listings_multi_source.json"


@dataclass
class SourceConfig:
    name: str
    seed_urls: list[str]
    listing_url_match: Callable[[str], bool]
    allowed_domains: set[str]


SOURCE_CONFIGS = [
    SourceConfig(
        name="deutsche-bank-immobilien",
        seed_urls=[
            "https://www.deutsche-bank-immobilien.de/immobilie-suchen/liste/2?sort=10&radius=50&latitude=50.10556&longitude=8.76444&estateTypeGroupingIds=%5B316,319,317,318,313%5D&maxPrice=400000&minSpace=80&maxSpace=150&regionalSearch=offenbach%20am%20main&town=Offenbach%20am%20Main"
        ],
        listing_url_match=lambda url: "/expose/" in url,
        allowed_domains={"www.deutsche-bank-immobilien.de"},
    ),
    SourceConfig(
        name="immobilienscout24",
        seed_urls=[
            "https://www.immobilienscout24.de/Suche/de/hessen/offenbach-kreis/wohnung-mieten?enteredFrom=one_step_search"
        ],
        listing_url_match=lambda url: "/expose/" in url or "/de/immobilie/" in url,
        allowed_domains={"www.immobilienscout24.de", "immobilienscout24.de"},
    ),
    # You can enable more portals by adding seed URLs and patterns here.
]


HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    )
}


def parse_number(value: str | None) -> float | int | None:
    if not value:
        return None
    cleaned = value.replace(".", "").replace("€", "").replace("m²", "").strip()
    cleaned = cleaned.replace(",", ".")
    match = re.search(r"-?\d+(\.\d+)?", cleaned)
    if not match:
        return None
    num = float(match.group(0))
    return int(num) if num.is_integer() else num


def is_allowed_url(url: str, allowed_domains: set[str]) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        return False
    return parsed.netloc in allowed_domains


def normalize_url(base_url: str, href: str) -> str:
    return urljoin(base_url, href.split("#")[0]).strip()


def extract_links(html: str, base_url: str, allowed_domains: set[str]) -> set[str]:
    soup = BeautifulSoup(html, "lxml")
    links: set[str] = set()
    for a_tag in soup.find_all("a", href=True):
        href = a_tag["href"]
        normalized = normalize_url(base_url, href)
        if is_allowed_url(normalized, allowed_domains):
            links.add(normalized)
    return links


def get_label_value(soup: BeautifulSoup, labels: list[str]) -> str | None:
    """Try dt/dd first (Deutsche Bank style), then string-sibling fallback."""
    label_set = {l.lower().rstrip(":").strip() for l in labels}
    for dt in soup.find_all("dt"):
        key = dt.get_text(strip=True).lower().rstrip(":").strip()
        if key in label_set:
            dd = dt.find_next_sibling("dd")
            if dd:
                return dd.get_text(strip=True)
    # fallback: find matching text node, grab next sibling text
    for label in labels:
        pattern = re.compile(rf"^{re.escape(label)}$", re.IGNORECASE)
        for candidate in soup.find_all(string=pattern):
            parent = candidate.parent
            if not parent:
                continue
            sibling = parent.find_next(string=True)
            if sibling and sibling.strip() and sibling.strip().lower() != label.lower():
                return sibling.strip()
    return None


def infer_city_from_text(text: str) -> str | None:
    if not text:
        return None
    city_match = re.search(r"\b\d{5}\s+([A-Za-zÄÖÜäöüß\-\s]+)", text)
    if city_match:
        return city_match.group(1).strip()
    return None


def extract_fees(soup: BeautifulSoup, page_text: str, price: float | None = None) -> dict:
    """Extract broker, notary, transfer tax, Hausgeld from dt/dd then regex fallback."""
    broker_raw = get_label_value(soup, ["Käuferprovision", "Provision", "Maklerprovision", "Courtage"])
    notary_raw = get_label_value(soup, ["Notarkosten", "Notargebühren"])
    transfer_raw = get_label_value(soup, ["Grunderwerbsteuer", "Grunderwerbssteuer"])
    land_raw = get_label_value(soup, ["Grundbuchkosten", "Grundbucheintrag"])
    hausgeld_raw = get_label_value(soup, ["Hausgeld", "Wohngeld"])

    broker_fee = parse_number(broker_raw)
    notary_fee = parse_number(notary_raw)
    transfer_tax = parse_number(transfer_raw)
    land_registry_fee = parse_number(land_raw)
    hausgeld = parse_number(hausgeld_raw)

    # Broker fee often comes as percentage (e.g. "3,57 %") → convert to absolute
    if broker_fee is not None and broker_fee < 100 and price:
        broker_fee = round(price * broker_fee / 100)

    # Regex fallbacks
    if broker_fee is None:
        m = re.search(r"(?:Provision|Maklerprovision|Courtage|Käuferprovision)[^\d]*([0-9][0-9\.,]*)\s*%", page_text, re.IGNORECASE)
        if m and price:
            broker_fee = round(price * parse_number(m.group(1)) / 100)
        elif not m:
            m2 = re.search(r"(?:Provision|Courtage)[^\d]*([0-9][0-9\.,]+\s*€)", page_text, re.IGNORECASE)
            if m2: broker_fee = parse_number(m2.group(1))

    if hausgeld is None:
        m = re.search(r"Hausgeld[^\d]*([0-9][0-9\.,]+\s*€)", page_text, re.IGNORECASE)
        if m: hausgeld = parse_number(m.group(1))

    return {
        "brokerFee": broker_fee,
        "notaryFee": notary_fee,
        "transferTax": transfer_tax,
        "landRegistryFee": land_registry_fee,
        "hausgeld": hausgeld,
    }


def parse_listing_generic(html: str, url: str, source: str) -> dict:
    soup = BeautifulSoup(html, "lxml")
    title = soup.find("h1").get_text(strip=True) if soup.find("h1") else None

    body_text = soup.get_text(" ", strip=True)
    city = infer_city_from_text(body_text)

    # Try generic label-based extraction first.
    price = parse_number(get_label_value(soup, ["Kaufpreis", "Miete", "Kaltmiete"]))
    size = parse_number(get_label_value(soup, ["Wohnfläche", "Fläche", "Wohnflaeche"]))
    rooms = parse_number(get_label_value(soup, ["Zimmer"]))
    year = parse_number(get_label_value(soup, ["Baujahr", "Baujahr / Fertigstellung"]))

    # Try JSON-LD fallback for modern portals.
    json_ld_nodes = soup.find_all("script", attrs={"type": "application/ld+json"})
    for node in json_ld_nodes:
        content = node.string or ""
        if not content.strip():
            continue
        try:
            parsed = json.loads(content)
            if isinstance(parsed, dict):
                title = title or parsed.get("name")
                address = parsed.get("address") or {}
                if isinstance(address, dict):
                    city = city or address.get("addressLocality")
        except Exception:
            continue

    property_type = None
    type_candidate = get_label_value(soup, ["Objektart", "Immobilienart", "Typ"])
    if type_candidate:
        property_type = type_candidate

    fees = extract_fees(soup, body_text, price)

    return {
        "title": title,
        "city": city,
        "propertyType": property_type,
        "source": source,
        "price": price,
        "sizeM2": size,
        "rooms": rooms,
        "yearBuilt": year,
        "url": url,
        **fees,
    }


def parse_listing_deutsche_bank(html: str, url: str, source: str) -> dict:
    soup = BeautifulSoup(html, "lxml")
    page_text = " ".join(soup.get_text(" ", strip=True).split())

    title_tag = soup.find("h1")
    title = title_tag.get_text(" ", strip=True) if title_tag else None

    address_heading = soup.find(string=re.compile(r"Objektadresse", re.IGNORECASE))
    city = None
    if address_heading:
        address_container = address_heading.find_parent()
        if address_container:
            next_block = address_container.find_next()
            if next_block:
                text = " ".join(next_block.get_text(" ", strip=True).split())
                city = infer_city_from_text(text)

    if not city:
        city = infer_city_from_text(page_text)

    price = parse_number(get_label_value(soup, ["Kaufpreis"]))
    size  = parse_number(get_label_value(soup, ["Wohnfläche"]))
    rooms = parse_number(get_label_value(soup, ["Zimmer"]))
    year  = parse_number(get_label_value(soup, ["Baujahr / Fertigstellung", "Baujahr"]))

    # Regex fallbacks when dt/dd missing
    if price is None:
        m = re.search(r"Kaufpreis\s+([0-9\.\,]+\s*€)", page_text, re.IGNORECASE)
        if m: price = parse_number(m.group(1))
    if size is None:
        m = re.search(r"Wohnfläche\s+([0-9\.\,]+\s*m²)", page_text, re.IGNORECASE)
        if m: size = parse_number(m.group(1))
    if rooms is None:
        m = re.search(r"Zimmer\s+([0-9\.\,]+)", page_text, re.IGNORECASE)
        if m: rooms = parse_number(m.group(1))
    if year is None:
        m = re.search(r"Baujahr(?:\s*/\s*Fertigstellung)?\s+([0-9]{4})", page_text, re.IGNORECASE)
        if m: year = parse_number(m.group(1))

    subtitle = soup.find(string=re.compile(r","))
    property_type = None
    if subtitle:
        subtitle_text = subtitle.strip()
        if "," in subtitle_text:
            property_type = subtitle_text.split(",")[-1].strip()

    if property_type and any(ch in property_type for ch in "{}[]:;"):
        property_type = None

    if not property_type and title:
        lower_title = title.lower()
        if "wohnung" in lower_title:
            property_type = "Wohnung"
        elif "haus" in lower_title:
            property_type = "Haus"
        elif "bungalow" in lower_title:
            property_type = "Bungalow"

    fees = extract_fees(soup, page_text, price)

    return {
        "title": title,
        "city": city,
        "propertyType": property_type,
        "source": source,
        "price": price,
        "sizeM2": size,
        "rooms": rooms,
        "yearBuilt": year,
        "url": url,
        **fees,
    }


def parse_listing(html: str, url: str, source: str) -> dict:
    if source == "deutsche-bank-immobilien":
        return parse_listing_deutsche_bank(html, url, source)
    return parse_listing_generic(html, url, source)


JS_ONLY_DOMAINS = {"www.immobilienscout24.de", "immobilienscout24.de"}


def crawl_source(
    source: SourceConfig, max_pages: int = 80, max_depth: int = 2, sleep_ms: int = 400
) -> list[dict]:
    if source.allowed_domains & JS_ONLY_DOMAINS:
        print(
            f"[{source.name}] Skipped — site requires JavaScript rendering. "
            "Use Playwright or the official API instead."
        )
        return []

    session = requests.Session()
    session.headers.update(HEADERS)

    queue: deque[tuple[str, int]] = deque((url, 0) for url in source.seed_urls)
    seen: set[str] = set()
    queued: set[str] = set(source.seed_urls)  # track queued URLs separately to avoid O(n) deque scan
    listing_urls: set[str] = set()
    listings: list[dict] = []

    while queue and len(seen) < max_pages:
        current_url, depth = queue.popleft()
        if current_url in seen:
            continue
        seen.add(current_url)

        try:
            response = session.get(current_url, timeout=20)
            response.raise_for_status()
        except Exception as exc:
            print(f"[{source.name}] Failed to fetch {current_url}: {exc}")
            continue

        html = response.text

        if source.listing_url_match(current_url):
            listing_urls.add(current_url)
            item = parse_listing(html, current_url, source.name)
            listings.append(item)
            print(f"[{source.name}] Parsed listing: {current_url}")

        if depth >= max_depth:
            continue

        for next_url in extract_links(html, current_url, source.allowed_domains):
            if next_url not in seen and next_url not in queued:
                queued.add(next_url)
                queue.append((next_url, depth + 1))

        time.sleep(max(0, sleep_ms) / 1000)

    print(
        f"[{source.name}] crawled={len(seen)} pages, listing_urls={len(listing_urls)}, parsed={len(listings)}"
    )
    return listings


def dedupe_by_url(items: list[dict]) -> list[dict]:
    unique: dict[str, dict] = {}
    for item in items:
        url = item.get("url")
        if not url:
            continue
        unique[url] = item
    return list(unique.values())


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Crawl and scrape listings from multiple real-estate sources."
    )
    parser.add_argument("--max-pages", type=int, default=80, help="Max pages per source to crawl")
    parser.add_argument("--max-depth", type=int, default=2, help="Max crawl depth from seed URLs")
    parser.add_argument("--sleep-ms", type=int, default=400, help="Delay between requests in ms")
    parser.add_argument(
        "--output",
        default=str(DEFAULT_OUTPUT_PATH),
        help="Output JSON path (default: data/listings_multi_source.json)",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    all_items: list[dict] = []

    for source in SOURCE_CONFIGS:
        print(f"Starting crawl for source: {source.name}")
        items = crawl_source(
            source=source,
            max_pages=args.max_pages,
            max_depth=args.max_depth,
            sleep_ms=args.sleep_ms,
        )
        all_items.extend(items)

    deduped = dedupe_by_url(all_items)
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(deduped, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(deduped)} total listing(s) to {output_path}")


if __name__ == "__main__":
    main()
