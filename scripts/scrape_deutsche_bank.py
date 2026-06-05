#!/usr/bin/env python3
import json
import re
from pathlib import Path

import requests
from bs4 import BeautifulSoup

HESSEN_TRANSFER_TAX_PCT = 6.0
NOTARY_FEE_PCT = 1.5
LAND_REGISTRY_FEE_PCT = 0.5
BROKER_FEE_PCT = 3.57  # typical buyer broker fee in Hessen incl. VAT


SOURCE_URLS = [
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-367-652?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-383-667?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P11-974-105?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-362-408?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-621-998?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-244-478?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-366-685?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P13-073-481?estateTypeGroupingIds=%5B313,316%5D&latitude=50.00195&longitude=8.27185&maxPrice=500000&maxSpace=150&minPrice=100000&minSpace=65&offerType=2&regionalSearch=mainz&sort=10&town=Mainz",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-339-307?estateTypeGroupingIds=%5B313,316%5D&latitude=50.10556&longitude=8.76444&maxPrice=500000&maxSpace=150&minPrice=100000&minSpace=65&offerType=2&radius=10&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
    "https://www.deutsche-bank-immobilien.de/expose/FID-P12-387-285?estateTypeGroupingIds=%5B313,316%5D&latitude=50.10556&longitude=8.76444&maxPrice=500000&maxSpace=150&minPrice=100000&minSpace=65&offerType=2&radius=10&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main",
]

OUTPUT_PATH = Path(__file__).resolve().parent.parent / "data" / "listings.json"


def parse_number(value):
    if not value:
        return None
    cleaned = value.replace(".", "").replace("€", "").replace("m²", "").strip()
    cleaned = cleaned.replace(",", ".")
    match = re.search(r"-?\d+(\.\d+)?", cleaned)
    if not match:
        return None
    num = float(match.group(0))
    return int(num) if num.is_integer() else num


def estimate_fees(price: int | float | None) -> dict:
    if not price:
        return {"brokerFee": None, "notaryFee": None, "transferTax": None, "landRegistryFee": None}
    return {
        "brokerFee": round(price * BROKER_FEE_PCT / 100),
        "notaryFee": round(price * NOTARY_FEE_PCT / 100),
        "transferTax": round(price * HESSEN_TRANSFER_TAX_PCT / 100),
        "landRegistryFee": round(price * LAND_REGISTRY_FEE_PCT / 100),
    }


HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    )
}


def get_dt_dd(soup, *labels):
    """Find first matching dt (case-insensitive, colon-stripped) → return its dd text."""
    label_set = {l.lower().rstrip(":").strip() for l in labels}
    for dt in soup.find_all("dt"):
        key = dt.get_text(strip=True).lower().rstrip(":").strip()
        if key in label_set:
            dd = dt.find_next_sibling("dd")
            if dd:
                return dd.get_text(strip=True)
    return None


def scrape_listing(url):
    response = requests.get(url, headers=HEADERS, timeout=30)
    response.raise_for_status()

    soup = BeautifulSoup(response.text, "lxml")

    title_tag = soup.find("h1")
    title = title_tag.get_text(strip=True) if title_tag else None

    # Address from "Objektadresse" section
    page_text = " ".join(soup.get_text(" ", strip=True).split())
    city = None
    address = None
    address_heading = soup.find(string=re.compile(r"Objektadresse", re.IGNORECASE))
    if address_heading:
        # Get the text block right after the heading
        parent = address_heading.find_parent()
        if parent:
            block_text = " ".join(parent.get_text(" ", strip=True).split())
            # Pattern: optional street, then 5-digit postal, city
            m = re.search(r"(\d{5})\s+([A-Za-zÄÖÜäöüß\-]+(?:\s+[A-Za-zÄÖÜäöüß\-]+)?)", block_text)
            if m:
                postal, city_raw = m.group(1), m.group(2).strip()
                city = city_raw
                # Look for street before postal code
                street_m = re.search(r"([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß\-\s\.]+\s+\d+[A-Za-z]?)\s+" + re.escape(postal), block_text)
                if street_m:
                    address = f"{street_m.group(1).strip()}, {postal} {city_raw}"
                else:
                    address = f"{postal} {city_raw}"
    if not city:
        m = re.search(r"\b(\d{5})\s+([A-Za-zÄÖÜäöüß\-]+)", page_text)
        if m:
            city = m.group(2).strip()
            address = f"{m.group(1)} {city}"

    # All key fields via dt/dd
    price = parse_number(get_dt_dd(soup, "Kaufpreis"))
    size  = parse_number(get_dt_dd(soup, "Wohnfläche"))
    rooms = parse_number(get_dt_dd(soup, "Zimmer"))
    year  = parse_number(get_dt_dd(soup, "Baujahr / Fertigstellung", "Baujahr"))
    hausgeld = parse_number(get_dt_dd(soup, "Hausgeld", "Wohngeld"))

    # Fees from page
    broker_raw   = get_dt_dd(soup, "Käuferprovision", "Provision", "Maklerprovision", "Courtage")
    notary_raw   = get_dt_dd(soup, "Notarkosten", "Notargebühren")
    transfer_raw = get_dt_dd(soup, "Grunderwerbsteuer", "Grunderwerbssteuer")
    land_raw     = get_dt_dd(soup, "Grundbuchkosten", "Grundbucheintrag")

    broker_fee   = parse_number(broker_raw)
    notary_fee   = parse_number(notary_raw)
    transfer_tax = parse_number(transfer_raw)
    land_fee     = parse_number(land_raw)

    # Broker fee on DB is often a percentage string like "3,57 % inkl. ges. MwSt."
    # Convert % → absolute amount when price is known
    if broker_fee is not None and broker_fee < 100 and price:
        broker_fee = round(price * broker_fee / 100)

    # Use Hessen estimates when not found on page
    estimates = estimate_fees(price)
    fees = {
        "brokerFee": broker_fee if broker_fee is not None else estimates["brokerFee"],
        "notaryFee": notary_fee if notary_fee is not None else estimates["notaryFee"],
        "transferTax": transfer_tax if transfer_tax is not None else estimates["transferTax"],
        "landRegistryFee": land_fee if land_fee is not None else estimates["landRegistryFee"],
        "feesEstimated": broker_fee is None and notary_fee is None and transfer_tax is None,
    }

    subtitle = soup.find(string=re.compile(r","))
    property_type = None
    if subtitle:
        subtitle_text = subtitle.strip()
        if "," in subtitle_text:
            property_type = subtitle_text.split(",")[-1].strip()

    return {
        "title": title,
        "city": city,
        "address": address,
        "propertyType": property_type,
        "source": "deutsche-bank-immobilien",
        "price": price,
        "sizeM2": size,
        "rooms": rooms,
        "yearBuilt": year,
        "url": url,
        "hausgeld": hausgeld,
        **fees,
    }


def main():
    listings = []
    for url in SOURCE_URLS:
        try:
            item = scrape_listing(url)
            listings.append(item)
            print(f"Scraped: {url}")
        except Exception as exc:
            print(f"Failed: {url} -> {exc}")

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(listings, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(listings)} listing(s) to {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
