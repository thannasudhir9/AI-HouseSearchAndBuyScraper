# Future Scope Roadmap
Last updated: 2026-06-05 12:45:49 CEST


This document defines the future scope of the Frankfurt-area listings project.

## Scope goals

- Improve decision-making quality for buy/rent choices.
- Increase data freshness and reliability.
- Add analytics and location-aware insights.
- Keep the project simple, transparent, and maintainable.

---

## Phase 1: Near-term enhancements (1-2 weeks)

### Product features

- Add sorting in UI (price, size, rooms, year).
- Add price-per-m2 computed column.
- Add total monthly cost estimate column (where data exists).
- Add tags like `family-friendly`, `investment`, `renovation-needed`.

### UX improvements

- Add quick search by title and address.
- Add “save shortlist” in browser local storage.
- Add compact/mobile-first table card view.

### Data quality

- Validate required fields during scrape before writing JSON.
- Add `lastUpdatedAt` metadata to each listing.
- Flag missing values clearly in UI.

---

## Phase 2: Mid-term expansion (2-6 weeks)

### Data sources

- Add additional listing portals for comparison.
- Normalize fields across source formats.
- Add duplicate listing detection (same property across portals).

### Geo and commute intelligence

- Add map view (markers + area clustering).
- Add commute estimates to key destinations (Frankfurt Hbf, Eschborn, Airport).
- Add distance-based ranking controls.

### Filtering and scoring

- Add budget-fit score.
- Add customizable ranking formula:
  - `price`, `size`, `commute`, `energy class`, `condition`.
- Add mandatory/optional criteria rules in UI.

---

## Phase 3: Advanced architecture (6-12 weeks)

### Backend/API layer

- Introduce lightweight API (`FastAPI` or `Node`) for:
  - data retrieval,
  - filter/sort server-side queries,
  - user preferences and shortlist sync.

### Storage

- Move from flat JSON to database (`PostgreSQL` or `SQLite` initially).
- Add schema versioning and migration scripts.
- Maintain historical snapshots for price-change tracking.

### Automation and operations

- Schedule scraping jobs with cron/GitHub Actions.
- Add structured logs and scrape health reports.
- Add alerting for source breakages/selectors drift.

---

## Phase 4: Decision-support platform (long-term)

### Buy vs rent advisor

- Model buy vs rent financial scenarios over 5/10/15 years.
- Include financing assumptions:
  - down payment,
  - interest rates,
  - maintenance,
  - rent inflation.

### Neighborhood intelligence

- Integrate school, safety, transport, and amenities metrics.
- Add neighborhood scorecards and weighted comparisons.

### Explainable recommendations

- Recommend top properties based on user profile.
- Show transparent “why this listing” explanation.

---

## Technical debt and reliability backlog

- Strengthen scraper selectors with fallback parsing strategy.
- Add integration tests with sample HTML fixtures.
- Add type checks/linting for frontend and scripts.
- Add data contract checks before frontend rendering.
- Add robust error boundaries and user-facing error states.

---

## Suggested implementation order

1. Sorting + price-per-m2 + shortlist.
2. Data validation + metadata + missing-field flags.
3. Map + commute estimates.
4. Duplicate detection + ranking engine.
5. API + database migration.
6. Historical analytics + recommendation layer.

---

## Success metrics

- Reduced time to shortlist top 5 properties.
- Higher completeness of listing records.
- Lower scrape failure rate.
- Faster page load with larger listing volume.
- Improved confidence in buy/rent decision quality.
