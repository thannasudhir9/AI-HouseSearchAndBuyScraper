# Frankfurt Area Housing Finder
Last updated: 2026-06-05 12:45:49 CEST

Multi-source property scraper + React dashboard for buying apartments/houses in Frankfurt region (Offenbach, Darmstadt, Hattersheim, Eschborn, Bad Vilbel, etc.).

**98 listings · 3 sources · 21 cities · live scrape log · full cost breakdown**

---

## Screenshots

### Home — City Browser + Stats
![Home](screenshots/01-home.png)

### Dashboard — Table View with Filters
![Dashboard Table](screenshots/02-dashboard-table.png)

### Dashboard — Card View (Dark Theme)
![Cards Dark](screenshots/03-dashboard-cards-dark.png)

### Docs Tab
![Docs](screenshots/04-docs.png)

### Screenshots Tab
![Screenshots](screenshots/05-screenshots.png)

---

## Features

| Feature | Detail |
|---|---|
| **3 data sources** | Deutsche Bank Immobilien, ImmobilienScout24, Ohne-Makler |
| **Live scrape log** | SSE terminal modal — streams stdout from all scrapers in real time |
| **Full cost breakdown** | Broker fee, notary, transfer tax, Hausgeld, monthly mortgage estimate |
| **Table + Card views** | Sticky-header table with horizontal scroll; rich cost breakdown cards |
| **Column search** | Per-column live filter row inside table header |
| **km to Frankfurt** | Color-coded distance column (🟢 ≤10km, 🟡 ≤20km, 🔴 >20km) |
| **EN/DE toggle** | Client-side translation of German titles and property types |
| **Dark/light theme** | Persisted in localStorage |
| **Timestamped snapshots** | Every scrape saves `data/snapshots/scrape_TIMESTAMP.json` |
| **Deduplication** | By URL + title+city+price fingerprint |
| **Debug tab** | Scrape stats, 5 auto-tests, failure log |

---

## Quick Start

```bash
# Install Python deps
pip install requests beautifulsoup4 lxml

# Install Node deps + Playwright browser
npm install
npx playwright install chromium

# Start app server
python3 scripts/run_web_app.py
# Open http://localhost:8080
```

---

## Scraping

### Add specific IS24 listings
```bash
node scripts/scrape_is24_playwright.mjs --urls 166980226,162430215
python3 scripts/refresh_data_store.py
```

### Run full scrape (all sources)
Click **"Scrape Now"** button in the UI — live log streams in a terminal modal.

Or manually:
```bash
python3 scripts/scrape_deutsche_bank.py
node scripts/scrape_is24_playwright.mjs
node scripts/scrape_ohne_makler.mjs
python3 scripts/scrape_multi_source.py --max-pages 80 --max-depth 2
python3 scripts/refresh_data_store.py
```

---

## Project Structure

```text
├─ index.html                    # React mount root
├─ app-react.js                  # Full React UI
├─ styles.css                    # Design system (light/dark)
├─ data/
│  ├─ scraped_data_store.json    # Unified deduped store
│  ├─ listings.json              # Deutsche Bank listings
│  ├─ listings_is24.json         # IS24 listings
│  ├─ listings_ohne_makler.json  # Ohne-Makler listings
│  └─ snapshots/                 # Timestamped scrape history
├─ scripts/
│  ├─ run_web_app.py             # HTTP server + SSE backend
│  ├─ scrape_deutsche_bank.py    # DB scraper (requests + BS4)
│  ├─ scrape_is24_playwright.mjs # IS24 Playwright scraper
│  ├─ scrape_ohne_makler.mjs     # Ohne-Makler Playwright scraper
│  ├─ scrape_multi_source.py     # Generic BFS crawler
│  └─ refresh_data_store.py      # Merge + dedup + snapshot
├─ docs/
│  ├─ PROJECT_DOCUMENTATION.md
│  └─ FUTURE_SCOPE.md
└─ logs/
   └─ prompt_logs.md
```

---

## Docs

- [Project Documentation](docs/PROJECT_DOCUMENTATION.md) — architecture, data model, all tracked source URLs
- [Future Scope](docs/FUTURE_SCOPE.md) — roadmap
- [Prompt Logs](logs/prompt_logs.md) — full session history

---

## Notes

- IS24 requires Playwright + system Chrome (headless) to bypass bot detection
- Ohne-Makler listings have no broker fee (that's the point of the platform)
- Fees not found on page are estimated at Hessen standard rates (marked `~`)
- Revoke any tokens shared in chat immediately after use
