# Architecture audit

## Summary

RecoPilot is a runnable native JavaScript modular monolith with a Python offline evaluation pipeline, local SQLite, PostgreSQL and Redis adapters, Netlify function wrappers, a merchant dashboard, a static storefront, and an SDK/widget. Local end-to-end browser paths and the SQLite implementation were exercised. Hosted infrastructure and production security remain unverified.

## Layer and dependency review

| Layer | Current implementation | Assessment |
|---|---|---|
| Presentation | `frontend/dashboard.js`, `frontend/storefront.js`, `sdk/tracking`, `sdk/widget` | Local merchant and storefront flows passed. Mobile, accessibility, and every page state were not exhaustively reviewed. |
| API | `src/api.mjs`, `netlify/functions/api.mjs` | Shared dispatcher handles request parsing, authentication, authorization, and routes; local API tests passed. |
| Business logic | `src/services/` | Account, catalog, event, recommendation, analytics, and job responsibilities are separated. |
| Data access | `src/repositories/index.mjs` | Scoped repositories include customer and experiment entities; direct SQL remains in parts of API/service code, so the boundary is partial. |
| Infrastructure | `src/infrastructure/`, migrations, Netlify wrappers | SQLite and PostgreSQL pool adapters, plus in-memory and Redis REST cache adapters exist. SQLite, Docker PostgreSQL 16.16, and Redis REST through the Docker SRH proxy were run; hosted services remain unverified. |

The intended dependency flow is frontend/SDK → HTTP API → services → repositories/adapters → database/cache. Netlify wrappers call shared application logic. There is no automated dependency-boundary rule.

## Design pattern audit

| Pattern | Evidence | Result |
|---|---|---|
| Repository | Product, event, recommendation, store, customer, experiment, and scoped repositories | Useful scoped persistence boundary exists; direct SQL remains in some routes/services. |
| Strategy | Popularity, content, collaborative, and hybrid strategies with ranking service | Implemented and Node regression-tested. Sparse event snapshots are cached by store/model version. |
| Factory | `RecommendationStrategyFactory.create` | Implemented; unknown names default to popularity instead of rejecting configuration. |
| Adapter | PostgreSQL pool, Redis REST cache, marketplace import mapping, model artifact loader | PostgreSQL and Redis REST-compatible local tests passed. Marketplace import mapping is not a live connector; managed PostgreSQL/Redis remain unverified. |

## Data, tenancy, and privacy

The schema declares the design's 15 entities plus operational tables. Store-scoped APIs and representative cross-tenant denials were checked in unit/API and browser scenarios. PostgreSQL constraints and FKs passed local Docker checks; row-level security remains absent. Consent withdrawal and customer deletion were exercised locally, including removal from customer and attributed order analytics. Cache invalidation relies on versioning/expiry and the fixed offline research artifact is not rebuilt when a user is deleted.

## Recommendation and event flow

The service resolves a store-scoped widget, optionally assigns an experiment variant, filters eligible catalog entries, ranks candidates from product and consented event signals, caches by store/model version, and persists the recommendation. Eligible product rows and event/co-occurrence summaries are cached per store version in-process; catalog mutations bump that version. The full-corpus benchmark exercises these snapshots and sparse collaborative path. Demo widget impressions/clicks and server-calculated simulated checkout attribution were seen in the browser. Historical UCI orders are not ingested into online analytics and are not claimed as recommendation conversions.

The model comparison is next-basket purchase prediction, not context-aware views, clicks, carts, or live CTR. The one reserved full-data interval is consumed; the selected repeat model tied the repeat baseline and did not replace active `uci-v1`.

## Runtime and deployment

SQLite and loopback checks use Node 24. Docker PostgreSQL 16.16 and Redis REST-compatible local tests passed; the offline Netlify build bundled the four functions. No linked Netlify preview or deployment was completed. Background jobs have bounded retries but no durable crash lease/reclaim behavior. No production or hosted capacity/security claim follows from local results.

## Findings to track

1. Cold recommendation p95 exceeds 500 ms starting at local concurrency 10; warm recommendation p95 exceeds 500 ms at 50 and 100. Profile and scale before claiming that target at those loads.
2. Exercise managed PostgreSQL/Redis and Netlify preview in an environment with hosted credentials and a linked site.
3. Add durable job leases/recovery and a privacy-aware policy for refreshing offline model artifacts.
4. Complete production controls (RLS, MFA, external security review, backup/restore drill) and mobile/accessibility review.
5. Move remaining direct SQL into scoped repositories where that improves isolation and testability.
