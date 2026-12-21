# RecoPilot implementation checklist

This checklist reflects the executed local work order. Detailed requirement evidence and limits are tracked in [the traceability matrix](docs/REQUIREMENTS_TRACEABILITY.md).

## Completed and locally verified

- [x] Official UCI Online Retail archive downloaded, checksum verified, and license/provenance recorded.
- [x] Full-data cleaning, EDA, chronological split, baseline selection, one reserved test, and reports completed.
- [x] Removed the arbitrary NDCG score gate; retained data-quality, leakage, and baseline-comparison checks.
- [x] Added full-corpus seed in a dedicated SQLite database; rerun produced stable entity counts.
- [x] Added demo search/details/cart/consent/simulated checkout and bounded SDK delivery behavior.
- [x] Added tenant, catalog, repository, strategy, and local demo checkout regressions.
- [x] Ran Node, Python, local browser, and full-corpus loopback benchmark checks; final evidence is in `reports/`.
- [x] Reconciled architecture, deployment, security, data, test, live, and performance documentation.

## Partial or environment-limited

- [ ] Recommendation warm-cache p95 remains below 500 ms through concurrency 25; it exceeds at 50 and 100. Cold-cache p95 exceeds the target from concurrency 10.
- [ ] PostgreSQL, Redis REST, and Netlify runtime integration require configured services; Docker engine and Netlify CLI were unavailable here.
- [ ] Production security review, RLS, MFA, restore/recovery drill, accessibility, and mobile browser review remain outstanding.
- [ ] Durable job crash leases/recovery, and privacy-aware rebuilding of offline model artifacts remain future implementation work.
- [ ] No Git repository metadata was present, so a Git diff/status could not be provided.

## Model acceptance

The selected repeat baseline tied the existing repeat baseline on the consumed full-data test (NDCG@10 0.257594, delta 0). No candidate artifact was promoted. The reserved interval must not be presented as a fresh test; a later untouched period is needed for new confirmation.
