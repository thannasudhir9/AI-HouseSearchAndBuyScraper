# Project Documentation
Last updated: 2026-06-05 12:45:49 CEST

---

## 1) Project Summary

Local web app for comparing apartment and house listings in Germany, focused on Frankfurt region and surroundings.

Combines:
- React UI (table + cards + map + filters)
- JSON data layer with timestamped snapshots
- Python + Node.js scrapers for multi-source data refresh
- Python HTTP backend with SSE-based live scrape logging

Primary goal: make listing comparison easy while preserving original source links, with full cost breakdown (broker fee, notary, transfer tax, Hausgeld, monthly mortgage estimate) and distance to Frankfurt.

---

## 2) Project Structure

```text
AI-HouseAndRentScraper/
├─ index.html                        # React mount root, CDN imports
├─ app-react.js                      # Main React UI (all tabs, filters, map, live log)
├─ styles.css                        # Full CSS design system
├─ app.js                            # Legacy vanilla JS (reference only)
├─ package.json                      # Node deps (Playwright)
├─ data/
│  ├─ listings.json                  # Deutsche Bank scraped listings
│  ├─ listings_multi_source.json     # Multi-source merged listings
│  ├─ listings_is24.json             # ImmobilienScout24 listings
│  ├─ listings_ohne_makler.json      # Ohne-Makler listings
│  ├─ scraped_data_store.json        # Unified deduped store (all sources)
│  └─ snapshots/
│     ├─ index.json                  # Snapshot index
│     └─ scrape_YYYYMMDD_HHMMSS.json # Timestamped scrape snapshots
├─ scripts/
│  ├─ scrape_deutsche_bank.py        # Deutsche Bank direct URL scraper
│  ├─ scrape_multi_source.py         # Generic multi-source crawler
│  ├─ scrape_is24_playwright.mjs     # IS24 Playwright-based scraper
│  ├─ scrape_ohne_makler.mjs         # Ohne-Makler Playwright-based scraper
│  ├─ refresh_data_store.py          # Merge + dedup + snapshot writer
│  ├─ run_web_app.py                 # HTTP server + SSE streaming backend
│  └─ log_prompt.py                  # Prompt logging helper
├─ docs/
│  ├─ PROJECT_DOCUMENTATION.md
│  ├─ FUTURE_SCOPE.md
│  └─ IMMOBILIENSCOUT24_API.md
└─ logs/
   └─ prompt_logs.md                 # Session prompt history
```

---

## 3) Technical Stack

| Layer | Technology |
|---|---|
| Frontend | React 18 (UMD CDN) + Bootstrap 5.3 + Bootstrap Icons |
| Styling | Custom CSS design system (dark/light theme, caveman-style terse) |
| Backend | Python 3 `http.server` + SSE streaming |
| DB scraper | Python `requests` + `beautifulsoup4` + `lxml` |
| IS24 scraper | Node.js + Playwright (system Chrome) |
| OM scraper | Node.js + Playwright (system Chrome) |
| Data format | JSON (flat files + timestamped snapshots) |
| Language toggle | EN/DE client-side translation dictionary |

---

## 4) Architecture

### 4.1 Data flow

```
Source URLs (IS24, Deutsche Bank, Ohne-Makler)
        ↓
Playwright / requests scrapers
        ↓
Per-source JSON files (listings_is24.json, listings.json, etc.)
        ↓
refresh_data_store.py  →  dedup by URL + title+city+price fingerprint
        ↓
scraped_data_store.json  +  snapshots/scrape_TIMESTAMP.json
        ↓
Browser fetch() in app-react.js
        ↓
React renders table / cards / map with filters
```

### 4.2 Scrape trigger flow

```
User clicks "Scrape Now" button
        ↓
POST /api/trigger-scrape  →  job_id returned
        ↓
Browser opens SSE stream  GET /api/scrape-stream?job=<id>
        ↓
Backend streams live stdout from all scrapers
        ↓
"Done" event fired  →  frontend reloads data (no page reload)
```

### 4.3 Component boundaries

- **Scraper layer**: external acquisition and parsing (Python + Node)
- **Storage layer**: JSON snapshots with dedup and timestamps
- **API layer**: Python `ThreadingHTTPServer` with SSE support
- **Presentation layer**: React with table/card/map views, EN/DE toggle

---

## 5) Data Model

Each listing record:

```json
{
  "title": "string",
  "city": "string",
  "address": "string",
  "propertyType": "string",
  "source": "deutsche-bank-immobilien | immobilienscout24 | ohne-makler",
  "price": 295000,
  "sizeM2": 101,
  "rooms": 5,
  "yearBuilt": 1979,
  "hausgeld": 390,
  "brokerFee": 10532,
  "notaryFee": 4425,
  "transferTax": 17700,
  "landRegistryFee": 1475,
  "feesEstimated": true,
  "floor": "2",
  "condition": "Saniert",
  "heatingType": "Fernwärme",
  "energyClass": "E",
  "description": "string (first 400 chars)",
  "url": "https://..."
}
```

Fee fields: extracted from page when available, estimated at Hessen standard rates when not (marked `feesEstimated: true`).

---

## 6) UI Features

| Feature | Detail |
|---|---|
| Table view | Sticky header, horizontal scroll, 20+ columns |
| Card view | Cost breakdown cards with acquisition + monthly fees |
| Column search | Live per-column filter row in table header |
| Global filters | City multiselect, type, source, max price, sort |
| EN/DE toggle | Client-side translation of German titles + property types |
| Dark/light theme | Persisted in localStorage |
| km to Frankfurt | Color-coded distance column (green ≤10, yellow ≤20, red >20) |
| Live scrape log | SSE terminal modal with color-coded output |
| Snapshots tab | Timestamped snapshot history, downloadable |
| Debug tab | Scrape stats, test results, failure log |

---

## 7) Scrapers

### Deutsche Bank (`scrape_deutsche_bank.py`)
- Direct URL list, `requests` + BeautifulSoup
- `dt`/`dd` extraction for all fields
- Broker % → absolute EUR conversion
- Hessen standard fee estimates as fallback

### ImmobilienScout24 (`scrape_is24_playwright.mjs`)
- Playwright + system Chrome (bot detection bypass)
- Warm-up homepage visit for cookies
- `dt`/`dd` + body text regex fallbacks
- Search mode (collect expose IDs from results page) + direct ID mode
- yearBuilt/hausgeld extracted from description text as fallback

### Ohne-Makler (`scrape_ohne_makler.mjs`)
- Playwright + system Chrome
- City-based form search (`#find_cities` + `#radius` + submit)
- Broker fee = 0 (no-broker platform)
- Hessen fee estimates applied

### Multi-source (`scrape_multi_source.py`)
- Crawl-based: BFS from seed URLs
- JS-only domains (IS24) automatically skipped with log message
- `dt`/`dd` first, string-sibling fallback

---

## 8) Operational Guide

### Start server

```bash
python3 scripts/run_web_app.py
# Open http://localhost:8080
```

### Add a new IS24 listing

```bash
node scripts/scrape_is24_playwright.mjs --urls <expose_id1>,<expose_id2>
python3 scripts/refresh_data_store.py
```

### Run full scrape

Click "Scrape Now" in the UI — live log streams in the terminal modal.

Or manually:

```bash
node scripts/scrape_is24_playwright.mjs
python3 scripts/scrape_deutsche_bank.py
node scripts/scrape_ohne_makler.mjs
python3 scripts/refresh_data_store.py
```

### Install dependencies

```bash
pip install requests beautifulsoup4 lxml
npm install
npx playwright install chromium
```

---

## 9) Source Links Tracked

### Deutsche Bank Immobilien

| ID | URL | Added |
|---|---|---|
| FID-P12-367-652 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-367-652?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-05-28 |
| FID-P12-383-667 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-383-667?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-05-28 |
| FID-P11-974-105 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P11-974-105?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-05-28 |
| FID-P12-362-408 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-362-408?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-05-28 |
| FID-P12-621-998 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-621-998?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-05-28 |
| FID-P12-244-478 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-244-478?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-05-28 |
| FID-P12-366-685 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-366-685?estateTypeGroupingIds=%5B316,319,317,318,313%5D&latitude=50.10556&longitude=8.76444&maxPrice=400000&maxSpace=150&minSpace=80&radius=50&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-06-02 |
| FID-P13-073-481 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P13-073-481?estateTypeGroupingIds=%5B313,316%5D&latitude=50.00195&longitude=8.27185&maxPrice=500000&maxSpace=150&minPrice=100000&minSpace=65&offerType=2&regionalSearch=mainz&sort=10&town=Mainz) | 2026-06-02 |
| FID-P12-339-307 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-339-307?estateTypeGroupingIds=%5B313,316%5D&latitude=50.10556&longitude=8.76444&maxPrice=500000&maxSpace=150&minPrice=100000&minSpace=65&offerType=2&radius=10&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-06-02 |
| FID-P12-387-285 | [link](https://www.deutsche-bank-immobilien.de/expose/FID-P12-387-285?estateTypeGroupingIds=%5B313,316%5D&latitude=50.10556&longitude=8.76444&maxPrice=500000&maxSpace=150&minPrice=100000&minSpace=65&offerType=2&radius=10&regionalSearch=offenbach%20am%20main&sort=10&town=Offenbach%20am%20Main) | 2026-06-02 |

### ImmobilienScout24 Search Criteria

| Description | URL | Added |
|---|---|---|
| Offenbach Wohnung kaufen ≤500k 80-150m² | [link](https://www.immobilienscout24.de/Suche/de/hessen/offenbach-am-main/wohnung-kaufen?price=-500000.0&livingspace=80.0-150.0&enteredFrom=result_list) | 2026-06-02 |
| Radius 20km Offenbach ≤400k 80-150m² | [link](https://www.immobilienscout24.de/Suche/radius/wohnung-kaufen?centerofsearchaddress=Offenbach%20am%20Main;;;;;;&price=-400000.0&livingspace=80.0-150.0&geocoordinates=50.10492;8.75856;20.0&enteredFrom=result_list) | 2026-06-02 |

### ImmobilienScout24 Individual Exposes

| Expose ID | City | Price | Added |
|---|---|---|---|
| [159916711](https://www.immobilienscout24.de/expose/159916711) | Offenbach | 320k | 2026-06-02 |
| [161803778](https://www.immobilienscout24.de/expose/161803778) | Offenbach | 379k | 2026-06-02 |
| [166980226](https://www.immobilienscout24.de/expose/166980226) | Offenbach | 339k | 2026-06-02 |
| [162430215](https://www.immobilienscout24.de/expose/162430215) | Offenbach | 285k | 2026-06-02 |
| [166628272](https://www.immobilienscout24.de/expose/166628272) | Frankfurt | 330k | 2026-06-02 |
| [159172179](https://www.immobilienscout24.de/expose/159172179) | Frankfurt | 395k | 2026-06-02 |
| [166395120](https://www.immobilienscout24.de/expose/166395120) | Frankfurt | 375k | 2026-06-02 |
| [166985219](https://www.immobilienscout24.de/expose/166985219) | Langen | 249k | 2026-06-02 |
| [167150435](https://www.immobilienscout24.de/expose/167150435) | Frankfurt | — | 2026-06-02 |
| [166716087](https://www.immobilienscout24.de/expose/166716087) | Frankfurt | 354k | 2026-06-02 |
| [167670352](https://www.immobilienscout24.de/expose/167670352) | Offenbach | 394k | 2026-06-02 |
| [163825675](https://www.immobilienscout24.de/expose/163825675) | Frankfurt | 379k | 2026-06-02 |
| [168065004](https://www.immobilienscout24.de/expose/168065004) | Frankfurt | 385k | 2026-06-02 |
| [167509754](https://www.immobilienscout24.de/expose/167509754) | Dreieich | 399k | 2026-06-02 |
| [167639394](https://www.immobilienscout24.de/expose/167639394) | Langen | 310k | 2026-06-02 |
| [167670352](https://www.immobilienscout24.de/expose/167670352) | Offenbach | 394k | 2026-06-02 |
| [163942640](https://www.immobilienscout24.de/expose/163942640) | Darmstadt | 365k | 2026-06-02 |
| [167132034](https://www.immobilienscout24.de/expose/167132034) | Darmstadt | 385k | 2026-06-02 |
| [158926457](https://www.immobilienscout24.de/expose/158926457) | Darmstadt | 369k | 2026-06-02 |
| [167420395](https://www.immobilienscout24.de/expose/167420395) | Darmstadt | 370k | 2026-06-02 |
| [155351766](https://www.immobilienscout24.de/expose/155351766) | Hattersheim | 359k | 2026-06-02 |
| [166431977](https://www.immobilienscout24.de/expose/166431977) | Hattersheim | 379k | 2026-06-02 |
| [167719352](https://www.immobilienscout24.de/expose/167719352) | Hattersheim | 229k | 2026-06-02 |
| [167213713](https://www.immobilienscout24.de/expose/167213713) | Hattersheim | 199k | 2026-06-02 |
| [168161902](https://www.immobilienscout24.de/expose/168161902) | Frankfurt | 399k | 2026-06-02 |
| [167150016](https://www.immobilienscout24.de/expose/167150016) | Frankfurt | 349k | 2026-06-02 |
| [166968625](https://www.immobilienscout24.de/expose/166968625) | Frankfurt | 400k | 2026-06-02 |
| [165266395](https://www.immobilienscout24.de/expose/165266395) | Eschborn | 299k | 2026-06-02 |
| [166421723](https://www.immobilienscout24.de/expose/166421723) | Eschborn | 390k | 2026-06-02 |
| [168053989](https://www.immobilienscout24.de/expose/168053989) | Frankfurt | 390k | 2026-06-02 |
| [166804046](https://www.immobilienscout24.de/expose/166804046) | Frankfurt | — | 2026-06-02 |
| [165561935](https://www.immobilienscout24.de/expose/165561935) | Frankfurt | 363k | 2026-06-02 |
| [167804485](https://www.immobilienscout24.de/expose/167804485) | Frankfurt | 389k | 2026-06-02 |
| [168111004](https://www.immobilienscout24.de/expose/168111004) | Bad Vilbel | 389k | 2026-06-02 |
| [166576008](https://www.immobilienscout24.de/expose/166576008) | Frankfurt | 399k | 2026-06-02 |

---

## 10) Security and Compliance Notes

- Stores only publicly visible listing data and links.
- External links use `target="_blank" rel="noopener noreferrer"`.
- Scraping used responsibly; respects `robots.txt` spirit.
- No personal user data stored.

---

## 11) Troubleshooting

| Problem | Fix |
|---|---|
| Table empty | Check server running, `data/scraped_data_store.json` exists, browser console for fetch errors |
| Scraper fails | Check internet; re-run; inspect source page for selector changes |
| IS24 CAPTCHA | Run with `--headed` flag for manual solve; warm-up visit usually bypasses headless detection |
| Port 8080 in use | `lsof -ti:8080 \| xargs kill -9` then restart |
| ohne-makler 0 results | SPA requires Playwright form interaction; check `#find_cities` selector still exists |
