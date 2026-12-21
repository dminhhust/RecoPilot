# Repository agent guidance

- Treat this repository as a development prototype. Do not describe SQLite/in-memory results as PostgreSQL/Redis or production verification.
- Keep tenant IDs explicit in queries and use scoped repositories where available. Never put a server API key, database secret, or job secret in frontend/SDK code.
- Preserve raw source files and their checksums. Do not fabricate views, carts, current inventory, product images, categories or recommendation attribution from historical purchases.
- The full UCI reserved final test window is already consumed. Do not rerun it or present a retrospective diagnostic as fresh confirmation. Use a later untouched time interval for any new confirmation.
- Recommendation score thresholds are not completion gates. Select only on development/validation; report baselines and segments honestly; retain the current artifact when a candidate does not beat it.
- Run and report checks only when requested or required by the active work order. Keep browser screenshots/logs in `reports/live-testing/` and measurements in `reports/`.
- Local demo checkout is non-payment, local-only and consent-gated for event tracking. Disable it outside local development.
- Update traceability and issue docs with observed evidence, preserving blocked or unverified statuses for external services.
