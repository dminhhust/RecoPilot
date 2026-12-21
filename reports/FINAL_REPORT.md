# RecoPilot implementation and verification report

**Date:** 2026-12-05  
**Scope:** Local implementation, full-corpus offline evaluation, browser flows, and HTTP load checks from the supplied work order.

## Executive summary

RecoPilot's local demo and verification path is implemented and exercised. The work removed the arbitrary model score gate, acquired and processed the official UCI Online Retail archive, isolated the full-corpus demo seed, fixed local API/storefront/SDK issues, improved collaborative recommendation preparation, expanded regression coverage, and reconciled setup, architecture, security, deployment, and evidence reports.

The implementation is **not production-ready**. Local browser and unit checks passed. PostgreSQL 16.16 and Redis REST-compatible Docker integration passed locally, as did a local Netlify CLI run routing browser traffic through functions to those services. The full-data selected recommender tied the repeat baseline, the one reserved period is consumed, recommendation p95 exceeds 500 ms at stated loads, and hosted PostgreSQL/managed Redis/Netlify behavior remains unverified. An offline Netlify build bundled all four function entrypoints.

## Data and ML result

The source is Chen (2015), [UCI Online Retail](https://archive.ics.uci.edu/dataset/352/online-retail), DOI [10.24432/C5BW33](https://doi.org/10.24432/C5BW33), licensed CC BY 4.0. The local archive SHA-256 is `f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b`.

The pipeline processed 541,909 raw rows and retained 389,567 cleaned purchase lines after 145,572 invalid, 5,187 duplicate, and 1,583 ambiguous-order rows were excluded. The cleaned source contains 4,332 pseudonymous customers, 3,658 items, and 18,372 orders. A separate SQLite demo store was seeded twice with stable counts; profiles have consent disabled and the dataset's missing behavioral event types were not invented.

Development selected the repeat baseline (NDCG@10 0.245084). On the single reserved period, it scored NDCG@10 0.257594 and exactly tied the repeat baseline. No candidate was registered or promoted; active `uci-v1` stayed unchanged. The test period (2011-11-11 12:20 through 2011-12-09 12:50) is consumed. The six-model holdout comparison in the ML report is descriptive post-consumption analysis, not a fresh independent confirmation.

## Automated and live checks

- Node: 17 passed, 0 failed (`npm test`), including independent-audit authorization, Redis failover and SDK consent-retry regressions.
- Python: 23 passed, 0 failed (`pytest -q`).
- Browser: all nine recorded scenarios passed. The run had no page errors, failed requests, or unexpected HTTP errors. A cross-tenant product request was correctly rejected with 403.
- Full-corpus benchmark: cold recommendation contexts and warm/catalog/event/analytics requests were exercised at concurrency 1, 10, 25, 50, and 100; all requests succeeded and test event data was cleaned up.
- Netlify offline build: passed; bundled `api.mjs`, `maintenance.mjs`, `queue.mjs`, and `worker-background.mjs`.
- Local Netlify CLI browser run: 9/9 checks passed against Docker PostgreSQL/Redis REST; see `independent_acceptance/netlify_local_results.json` and `netlify_local_trace.zip`.

Latest cold recommendation p95 was 79.92 / 665.26 / 1,535.74 / 3,229.90 / 6,169.17 ms; warm recommendation p95 was 23.41 / 142.68 / 333.44 / 668.62 / 1,332.61 ms at concurrency 1 / 10 / 25 / 50 / 100. Warm results meet the target through 25; cold misses exceed it from 10. Event ingestion, catalog, and analytics measurements are in `PERFORMANCE_REPORT.md` and `http_benchmark.json`.

## Implementation highlights

- Removed the NDCG threshold as a training/readiness/final-test gate while retaining data-quality and methodology checks.
- Added the full UCI source, provenance, attribution, license, cleaning report, reproducible seed, and isolated full-data demo database.
- Added local catalog search/details, consent handling, cart, recommendation click tracking, and a server-priced simulated checkout.
- Bounded the SDK event queue and retry behavior; corrected constructor/consent sequencing and synchronized served SDK assets.
- Added sparse collaborative scoring with per-store/version catalog and event snapshot caches.
- Precomputed catalog tokens and an inverted token index to reduce cold content-ranking work.
- Added customer and experiment repositories, API regressions for search/checkout/URL schemes/assignment, and nine browser scenarios.
- Updated README, architecture, security, deployment, test plan, known issues, traceability, checklist, and data/ML reports. Old extract-only reports are labeled historical or preserved as a legacy artifact.

## Remaining work and environment limits

- Recommendation p95 needs optimization for cold misses from concurrency 10 and warm-cache traffic at 50 and 100.
- Docker PostgreSQL 16.16 and Redis REST-compatible local integration passed, including local Netlify CLI function routing. No managed Redis credentials or linked Netlify site are configured, so hosted services and preview remain untested.
- Hosted Netlify preview/deployment, staging, and production deployment were not run; a normal online build requires a linked site ID that is absent here.
- RLS, MFA, independent security review, backup/restore drill, durable job crash leases, privacy-aware artifact refresh, mobile/accessibility coverage, and full-page UI review remain open.
- The workspace contains no Git metadata, so a Git diff/status could not be produced.
- The UCI purchase-only source cannot measure online views, carts, search, CTR, recommendation attribution, or time-varying inventory.

## Evidence index

- Requirements and status counts: `docs/REQUIREMENTS_TRACEABILITY.md`
- Full UCI evaluation: `ML_REPORT.md`, `ml_metrics.json`, `full-data-verification/`
- Browser run and screenshots: `LIVE_TEST_REPORT.md`, `live-testing/`
- Automated test totals: `TEST_REPORT.md`, `node_tests.txt`, `python_tests.txt`
- Local benchmark: `PERFORMANCE_REPORT.md`, `http_benchmark.json`
- Deployment/security boundaries: `docs/DEPLOYMENT.md`, `docs/SECURITY.md`, `docs/KNOWN_ISSUES.md`
