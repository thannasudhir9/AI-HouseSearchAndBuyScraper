# ImmobilienScout24 API Notes
Last updated: 2026-06-02 15:13:05 CEST


Official docs:

- https://api.immobilienscout24.de/
- https://api.immobilienscout24.de/api-docs/search/introduction/

## Key integration points

- Base REST domain: `https://rest.immobilienscout24.de`
- API context: `/restapi/api`
- Auth: OAuth 1.0a (2-legged and 3-legged flows)
- Data formats: JSON and XML

## Practical implications for this project

- Direct scraping of public pages can be blocked (`401`, anti-bot/captcha).
- Prefer API integration for reliable search/filter data.
- Requires consumer credentials and signed requests.
- Some endpoints require partner/user authorization scopes.

## Next implementation steps

1. Add credentials via `.env`:
   - `IS24_CONSUMER_KEY`
   - `IS24_CONSUMER_SECRET`
2. Build a Python adapter for authenticated search requests.
3. Normalize API responses to the same listing schema:
   - `title`, `city`, `state`, `propertyType`, `price`, `sizeM2`, `rooms`, `url`, `source`
4. Merge into `data/listings_multi_source.json`.
