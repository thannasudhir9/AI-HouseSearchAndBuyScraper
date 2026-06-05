# Frankfurt Area Apartment Listings
Last updated: 2026-06-02 15:13:05 CEST


This project provides a lightweight local website to compare property listings near Frankfurt (Offenbach and surrounding areas), with original source links preserved for navigation.

## Documentation

For full documentation (structure, architecture, technical details, design decisions), see:

- `docs/PROJECT_DOCUMENTATION.md`
- `docs/FUTURE_SCOPE.md`

## UI stack

The UI is now built with:

- React 18 (CDN/UMD runtime)
- Bootstrap 5 + Bootstrap Icons
- Custom CSS (`styles.css`)

Main frontend entry:

- `app-react.js`

Tabs available in app:

- Home
- Dashboard
- Docs
- Screenshots

## Quick start

Recommended app server (includes scrape trigger API):

```bash
python3 scripts/run_web_app.py
```

Then open `http://localhost:8080`.

Static-only mode (no scrape trigger endpoint):

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Automated UI screenshot test

1. Install dependencies:

```bash
npm install
npx playwright install chromium
```

2. Run screenshot test:

```bash
npm run test:screenshots
```

3. Output:

- Images in `screenshots/`
- Manifest in `screenshots/manifest.json`
- Auto-visible in the website `Screenshots` tab

## Update all documentation timestamps

Run this command to refresh the `Last updated` field in all docs:

```bash
python3 scripts/update_docs_timestamp.py
```

## Scraped data local store and website trigger

- Local store file: `data/scraped_data_store.json`
- It contains:
  - `last_scraped_at`
  - merged `records`
  - file and source stats

Manual refresh:

```bash
python3 scripts/scrape_multi_source.py --max-pages 120 --max-depth 2
python3 scripts/refresh_data_store.py
```

From website:

- Open `Docs` tab
- Use `Trigger Scrape` in `Scraped Data Status`
- App updates local JSON store and refreshes listing data

## Refresh data by scraping

1. Install dependencies:

```bash
python3 -m pip install requests beautifulsoup4 lxml
```

2. Run scraper:

```bash
python3 scripts/scrape_deutsche_bank.py
```

Output is written to `data/listings.json`.

## Multi-source scraping (ImmoScout24 + other portals)

Use the multi-source crawler:

```bash
python3 scripts/scrape_multi_source.py --max-pages 100 --max-depth 2
```

Output is written to `data/listings_multi_source.json`.
The frontend now tries this file first, then falls back to `data/listings.json`.

Notes:

- The crawler follows subpages from seed URLs per configured source.
- Some websites can limit automated requests (anti-bot/captcha/login); for those, parser tuning or compliant API access may be needed.
- Always respect each website's terms and legal requirements.

## Prompt logs (date/time)

Prompt logs are stored in:

- `logs/prompt_logs.md`

Append a new timestamped log entry:

```bash
python3 scripts/log_prompt.py --prompt "your prompt text here"
```

Optional fields:

```bash
python3 scripts/log_prompt.py --prompt "updated filters request" --actor user --timezone Europe/Berlin
```

## Safety and data notes

- Original listing URLs are preserved exactly.
- External links are rendered with `rel="noopener noreferrer"` for safer navigation.
- Source website content can change over time, so re-run the scraper periodically.
