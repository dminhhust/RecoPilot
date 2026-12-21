# RecoPilot independent acceptance report

**Audit date:** 2026-12-05  
**Repository:** `D:\sysdes\RecoPilot_quality_pipeline_v2\recopilot`  
**Auditor:** Independent senior QA / architecture review  
**Final verdict:** **FAIL for full system-design acceptance and production readiness.** Local functional acceptance is **PASS** for the exercised workflows after the fixes below. The local recommendation p95 target is missed beyond low concurrency, the strict repository boundary is incomplete, and the intended hosted stack was not available to verify.

## Scope and reference documents

The requested `SYSTEM_DESIGN_REPORT.md` is not present in the workspace. The supplied `Pasted text.txt` contains the execution brief, not the design specification. I therefore audited against the available Vietnamese design source [docs/SYSTEM_DESIGN_ORIGINAL.txt](../../docs/SYSTEM_DESIGN_ORIGINAL.txt), repository implementation, and the 89-row [requirements traceability matrix](../../docs/REQUIREMENTS_TRACEABILITY.md). Exact acceptance against the missing file is **BLOCKED**.

The repository traceability matrix currently records 70 VERIFIED, 7 IMPLEMENTED, 11 IN_PROGRESS and 2 BLOCKED requirements (90 rows total). This report uses the requested PASS / FAIL / BLOCKED / NOT_APPLICABLE labels for the acceptance criteria below; individual findings retain severity and details.

## Acceptance criteria

| Acceptance criterion | Status | Evidence / limits |
|---|---|---|
| Exact comparison against `SYSTEM_DESIGN_REPORT.md` | **BLOCKED** | File absent. Available source is `docs/SYSTEM_DESIGN_ORIGINAL.txt`. |
| Local modular-monolith layers and dependency direction | **PASS** | Frontend → shared HTTP API → services → repositories/adapters structure is present; Netlify wrapper calls shared API. No automated dependency-boundary rule exists. |
| Complete repository-only persistence boundary | **FAIL** | Several API and service modules still issue SQL directly, contrary to the strict data-access separation requirement. See architecture findings. |
| Authentication, role checks and API-key scopes | **PASS** | Node tests exercised registration/login, JWT/session revocation, owner/staff/admin roles, public/server keys and revocation. Live public product-list request returned 403; server-key request returned 200. |
| Tenant isolation across owners and keys | **PASS** | Live owner A → tenant B, public key A → tenant B, and owner B → tenant A each returned 403. Own-tenant request returned 200. SQLite FK check was empty; PostgreSQL FK behavior was also checked in Docker. RLS remains absent. |
| API-key store lookup reuse with tenant/status checks | **PASS** | The authenticated store row is reused for API-key scope. Regression evidence confirms two reads for a public catalog request (auth join + catalog), no follow-up store query, cross-tenant 403 and inactive-store 401. |
| Recommendation admission and overload response | **PASS for the bounded local process gate** | Default active limit follows `min(PG_POOL_MAX, 50)` and returns documented 503 + `Retry-After: 1` before local body parsing and API authentication/database work when its queue is full or expires. Regression tests cover FIFO order, capacity, abort, timeout and release. The limits are per process; 100,000-client capacity remains unverified. |
| Merchant catalog, stores, widgets and experiment workflows | **PASS** | Browser and API tests created/switched stores, managed products/categories, configured widget and experiment, observed stable variant, and opened experiment results. |
| Recommendation filtering, cache invalidation and assignment | **PASS** | Live checks excluded hidden, out-of-stock, wrong-category and current products; repeat requests hit cache; stock mutation invalidated it; variant assignment stayed stable. Widget/experiment snapshot cache is keyed by store version and has regression coverage for configuration/status changes. |
| Consent enforcement, withdrawal and customer erasure | **PASS** | Owner-forged consent rejected; public consent required before tracking; unconsented browsing added no events. Withdrawal disabled future tracking while retaining prior events as disclosed. Merchant deletion cascaded profile/events and removed attribution aggregates. |
| Analytics, CSV export and experiment results | **PASS** | Attributed checkout reflected 6 impressions, 1 click, 1 order and GBP 21.75 revenue in the dashboard/export; experiment result panel rendered. Unattributed checkout wording matched stored state. |
| SDK and Redis failure recovery | **PASS** | Injected withdrawal 503 retained visitor identity; retry succeeded. Unavailable Redis changed catalog from pre-fix 500 to post-fix 200 through local rate-limit fallback. |
| SQLite integrity and cascade behavior | **PASS** | `PRAGMA integrity_check` returned `ok`; `foreign_key_check` returned no rows. Final audit DB contained 2 merchants, 2 users, 3 stores, 166 products, 21 profiles and 208 events; erased customer's profile/events and order attribution were absent. |
| PostgreSQL 16 migration, seed, query, constraints and API adapter | **PASS** | Docker PostgreSQL 16.16 accepted repeat migrations/seeds; Node API suite passed 17/17 and the browser smoke passed 9/9 against PostgreSQL. Three databases had 25 FK constraints and zero checked orphans. |
| Redis REST adapter against Docker Redis | **PASS** | Redis 7 plus Serverless Redis HTTP proxy returned PONG; cache SET/GET and shared INCR/EXPIRE limits passed across two Cache instances. Hosted Upstash remains unverified. |
| Local Netlify CLI functions and redirects against Docker PostgreSQL/Redis | **PASS** | `netlify dev --offline` served the dashboard and function redirects; 9/9 Playwright checks passed, including repeat recommendation cache hit, consent persistence, safe checkout guard and cart preservation. This is local CLI runtime coverage only. |
| Recommendation HTTP p95 < 500 ms in measured local conditions | **FAIL** | The verified no-override Docker Node sweep (pool50, derived active cap50) measured p95 378 ms at 100, 1,621 ms at 1,000, 5,483 ms at 5,000, 10,581 ms at 10,000 and 87,293 ms at 50,000. Only the 100-client stage met the p95 target. See the [high-load experiment](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md). These are local measurements, not hosted capacity. |
| Docker-backed offered concurrency at 100/1,000/5,000/10,000/50,000/100,000 | **PASS through 50,000 offers; BLOCKED at 100,000** | The Docker Node generator received 100% HTTP 200 with no transport failures at 100, 1,000, 5,000, 10,000 and 50,000 offers. The server's measured peak open accepted sockets at the largest run was 29,987, so 50,000 simultaneous accepted app sockets are not established. A 100,000-client run was not attempted after the k6 generator reached about 9.3 GiB at 50,000 VUs; it remains blocked by local load-host capacity. |
| Hosted Upstash Redis, hosted PostgreSQL operations and hosted Netlify preview/runtime | **BLOCKED** | Local Docker PostgreSQL/Redis and local Netlify CLI runtime passed. No hosted credentials or linked Netlify site are configured; no hosted build, preview, or deployment was run. |
| Offline model evaluation is deterministic and has no obvious temporal leakage | **PASS** | Source and Python regression tests verify chronological order boundaries, same-timestamp-safe evaluation and deterministic repeated evaluation. The already-consumed UCI reserved interval was not rerun. No arbitrary NDCG pass threshold is used. |
| Mobile, accessibility, and every dashboard control/state | **BLOCKED** | Desktop workflows covered the principal merchant/customer paths; mobile, keyboard/screen-reader review, and staff/settings/admin UI workflows were not fully exercised. API role tests passed. |
| Real payment/order-provider integration | **NOT_APPLICABLE** | The available project flow is explicitly simulated checkout; no external payment provider is configured. |

## Automated test results

The JavaScript suite was rerun after the pool-aligned active-limit change. Python and browser results below are from the earlier independent audit; this follow-up changed only JavaScript runtime configuration and load tooling, so those suites were not rerun in this pass.

| Command | Result | Coverage notes |
|---|---|---|
| `node --test tests/*.test.mjs` | **PASS — 27 passed, 0 failed** | Rerun after the pool-aligned active-limit default. Includes cross-tenant/store-status checks, no-extra-store-query assertion, bounded FIFO queue, abort/timeout, cache L1, overload release, local-server admission reservation reuse and existing API/model tests. |
| `pytest -q` | **PASS — 23 passed, 0 failed** | Includes pipeline split/order boundary, same-time evaluation and deterministic evaluation checks. Full reserved UCI test period was not rerun because it is consumed. Captured output: [Python tests](python_tests_final.txt). |
| `python tests/browser_test.py` | **PASS — 9 scenario groups** | Onboarding API in browser context, catalog, widget, experiment, tenant isolation, storefront checkout, analytics, consent/deletion, and empty-result recovery. No page errors, failed requests or unexpected HTTP errors; one expected cross-scope 403. |
| Docker PostgreSQL + Redis REST integration | **PASS — migrations/seeds, API adapter and 50,000 offered-request status objective** | PostgreSQL 16; Redis 7; REST proxy. Latest instrumented high-load run used pool/admission 50, 50,000 waiters and 120-second queue timeout; all 50,000 offers returned HTTP 200, with p95 87.3 s and an app-side open-socket peak of 29,987. Test DB cleanup and API recovery passed. See [high-load experiment](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md). Earlier integration evidence: [Docker notes](postgres_redis_docker_test.txt), [browser smoke](postgres_redis_browser_smoke.json), [Redis REST](redis_rest_docker_smoke.json), [PostgreSQL integrity](postgres_docker_integrity.json). |
| Local Netlify CLI + Docker-backed Playwright | **PASS — 9/9 checks** | Login/dashboard, analytics/experiment routes, recommendation 200 + repeat cache hit, consent 200, guarded checkout 404 and cart-preservation check. Evidence: [results](netlify_local_results.json), [trace](netlify_local_trace.zip), [CLI server log](netlify_local_server.log), [database state](netlify_local_database_state.json). |
| Full-corpus `node tests/benchmark.mjs` with `BENCHMARK_DATASET=full` | **PASS as an execution; FAIL against p95 target at stated loads** | 100 requests per concurrency level for cold/warm recommendations, catalog, events and analytics; no HTTP request errors; benchmark-created customer/events were removed and event count returned to baseline. |
| Docker-backed recommendation load sweep | **PASS HTTP 200 objective through 50,000 offered requests; FAIL latency target at high concurrency; BLOCKED at 100,000** | The independent Docker Node generator received 100% HTTP 200 at 100, 1,000, 5,000, 10,000 and 50,000 offers. At 50,000, p95 was 87.3 s; the app-side accepted-socket peak was 29,987, so this does not prove 50,000 simultaneous accepted app sockets. 100,000 was not run because the k6 generator exceeded 9 GiB and the local host was memory-constrained. See [high-load experiment and evidence](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md). |

## Live browser test results

The independent Playwright run exercised 20 acceptance checks against a fresh local SQLite database and real application server. **20/20 checks passed.** The nine repository browser smoke groups also passed in a separate run. A further nine-group browser smoke passed against Docker PostgreSQL and Redis REST. The local Netlify CLI run passed **9/9 checks** under Node 22.23.5 against a dedicated Docker PostgreSQL database and Docker Redis REST proxy; it produced exactly one expected 404 for disabled simulated checkout, preserved the cart, and had no unexpected console errors, page errors, failed requests, or HTTP errors. An initial run exposed a navigation race in the test harness: leaving the experiment view aborted its pending request. The harness now waits for the experiments API 200 before continuing and remains strict about unexpected request failures.

| Workflow | Result | Observed outcome |
|---|---|---|
| Merchant sign-in/dashboard, store creation/switching, categories/products | **PASS** | UI operations persisted to the audit DB. |
| Widget and experiment setup/results | **PASS** | Experiment assignment was stable on repeat. |
| Public/server API-key scope | **PASS** | Public key could not read merchant product endpoint (403); server key could (200, 100 rows). |
| Recommendations | **PASS** | Current item, hidden, out-of-stock and wrong-category products were filtered; cache hit and version invalidation observed. |
| Customer consent and storefront | **PASS** | Browse without consent persisted no events; after consent, search/detail/cart/recommendation click and simulated checkout completed. |
| Analytics and export | **PASS** | Attributed checkout updated counts/revenue; CSV exported. |
| Withdrawal and erasure | **PASS** | One injected 503 preserved visitor ID; retry completed. Withdrawal retained historical events and set consent false; separate customer deletion removed profile/event/attribution rows. |
| Cross-tenant access | **PASS** | Three owner/key cross-tenant probes returned 403. |
| Console/network | **PASS** | No unexpected console errors, page exceptions, network failures or failed requests. One intentional injected 503 produced one expected console message. |
| Netlify CLI routes, app logs and Docker database state | **PASS** | Local redirects reached function handlers; recommendation responses returned 200 with the second response cached; consent returned 200 and persisted. The safe checkout guard returned one expected 404. Database snapshot had 162 products, 295 events, 41 profiles, 51 recommendation rows and 25/25 validated FKs (cumulative after repeated smoke runs). Node 22 CLI logs captured 26 function responses at 548–828 ms, median 594 ms; this mixed sequential smoke is not a controlled p95 benchmark. Netlify CLI emitted a Node `DEP0060` dependency deprecation warning. |
| Database integrity | **PASS** | SQLite integrity `ok`; no foreign-key violations. |

Merchant registration was called through the browser page's request context; the registration form itself was not submitted. Staff, settings and admin UI were not comprehensively tested. The Playwright run is local, not hosted.

### Screenshots and trace

The independent run saved screenshots and the Playwright trace alongside this report. Two examples:

![Merchant overview](merchant_overview.png)

![Customer attributed checkout](customer_checkout.png)

Full evidence: [Playwright trace](trace.zip), [all live checks and request/console evidence](live_results.json), [database integrity and row counts](final_database_state.json), [audited SQLite database](audit_current.sqlite), [Docker Compose stack](docker-compose.local-infra.yml), [Docker database/cache test notes](postgres_redis_docker_test.txt), and Docker-backed browser screenshots for [catalog](postgres_redis_catalog.png), [checkout](postgres_redis_checkout.png), [analytics](postgres_redis_analytics.png) and [privacy deletion](postgres_redis_privacy_deletion.png). The local Netlify CLI run also saved [its trace](netlify_local_trace.zip), [results](netlify_local_results.json), [database state](netlify_local_database_state.json), [CLI logs](netlify_local_server.log), and screenshots for [dashboard](netlify_local_dashboard.png), [analytics](netlify_local_analytics.png), [storefront](netlify_local_storefront.png) and [guarded checkout](netlify_local_checkout_guard.png). SQLite browser screenshots include [privacy](merchant_privacy.png), [analytics after checkout](merchant_analytics_after_checkout.png), [experiment results](merchant_experiment_results.png), and [unattributed checkout](customer_checkout_unattributed.png). The repository browser smoke output is [browser-smoke.json](../live-testing/browser-smoke.json).

## Security and defect findings

The following defects were independently reproduced before their fixes, changed in source, regression-tested, and rerun through the affected API or browser path.

| Severity | Reproduced defect and root cause | Fix and regression evidence | Status |
|---|---|---|---|
| **HIGH** | Merchant owner could call `/customers/consent` and create consent for a visitor. Endpoint accepted owner/admin actors as well as public client actors. Pre-fix owner request returned 200. | Consent creation is restricted to public client scope. Node regression and live request now return 403; no consent row is created. | **FIXED — PASS** |
| **HIGH** | Public API key could inject a `purchase` event when it omitted a recommendation click ID. Authorization was nested inside the click-attribution branch. Pre-fix request returned 201 and persisted the purchase. | Purchase trust check now runs before click/attribution handling. Public purchase returns 403; trusted server-key purchase returns 201. Node and live tests passed. | **FIXED — PASS** |
| **MEDIUM** | Redis REST outage caused catalog/rate-limited API 500 (`fetch failed`). Rate limiting depended on Redis and had no local outage path. | Added bounded per-process rate bucket fallback. Regression checks the limit and live outage recommendation/catalog request returned 200. The fallback is not distributed. | **FIXED LOCALLY — PASS** |
| **MEDIUM** | SDK cleared visitor identity after withdrawal failure, preventing a retry; a rejected readiness promise also blocked later calls. | SDK now preserves identity until server success and recovers the rejected readiness chain. A deterministic 503-then-success regression passed; served SDK copies are byte-identical. | **FIXED — PASS** |
| **MEDIUM** | Storefront implied past events were removed by consent withdrawal, although event rows remained. | Copy now states prior activity remains until separately deleted. Browser verified copy, unchanged event count and consent=false. | **FIXED — PASS** |
| **LOW** | Checkout always reported recommendation attribution when only tracking succeeded. | UI message now branches on `attributed`; attributed and unattributed checkouts were both observed. | **FIXED — PASS** |
| **LOW** | Old recommendation cards stayed clickable while a new product context was loading. | Recommendation area is cleared and marked busy before fetch. Browser verified current-product exclusion after context change. | **FIXED — PASS** |

No cross-tenant access bypass was reproduced in the tested owner/key paths. The audit did not constitute an external penetration test.

Pre-fix captures are retained in [pre_fix_reproductions.json](pre_fix_reproductions.json), [Redis outage before fix](redis_outage_pre_fix.json), and [SDK withdrawal failure reproduction](sdk_withdrawal_pre_fix.json).

## Architecture findings

- The codebase is a runnable modular monolith with separate presentation, API, service, repository, infrastructure, Netlify wrapper and Python evaluation areas. The shared dispatcher is used by the local server and Netlify functions.
- **P2 FAIL — persistence boundary is partial.** `src/api.mjs` and several service modules still execute `db.all`, `db.run`, or raw SQL directly. Root cause is incomplete migration to the repository layer. This weakens separation/testability and makes controller/service changes tightly coupled to schema. Full extraction was not completed in this audit.
- PostgreSQL pool adapter and schema were exercised against Docker PostgreSQL 16.16. The Redis REST adapter was exercised through Redis 7 and the Upstash-compatible Serverless Redis HTTP proxy. Hosted PostgreSQL operations and managed Upstash behavior remain unverified.
- Database-level row-level security is absent. Store scoping and composite foreign keys protect the exercised application paths, but a database credential bypass would not be isolated by RLS. Treat this as a production-hardening gap.
- Background jobs have bounded retries but no durable crash lease/reclaim. Offline model artifact deletion/refresh policy is not privacy-aware. Marketplace adapters are fixture mappings, not live connectors.
- Architecture documentation's stale statement that customer/experiment repositories were missing has been corrected; the remaining direct-SQL limitation is documented.

## Performance measurements

The latest full-data run used Node 24.14.0 on Windows, one local server process, SQLite file storage, in-memory cache, 3,658 products and 389,567 historical events. It sampled 100 requests at each concurrency level. Values below are p95 milliseconds:

| Request type | C=1 | C=10 | C=25 | C=50 | C=100 |
|---|---:|---:|---:|---:|---:|
| Cold recommendation contexts | 79.92 | 665.26 | 1,535.74 | 3,229.90 | 6,169.17 |
| Warm recommendation cache | 23.41 | 142.68 | 333.44 | 668.62 | 1,332.61 |
| Catalog page | 3.88 | 25.24 | 55.17 | 107.06 | 221.65 |
| Event ingestion | 24.31 | 167.82 | 308.50 | 738.03 | 1,485.61 |
| Analytics query | 6.02 | 34.95 | 83.93 | 181.49 | 340.36 |

Every benchmark request succeeded. Recommendation p95 **fails** the design's <500 ms target for cold contexts at concurrency 10 and above, and warm results at 50 and 100. Event ingestion also exceeds 500 ms at 50 and 100. The implementation uses synchronous `node:sqlite` calls in one local process, so queuing/serialization plus ranking work are plausible contributors; this is an inference from the adapter and measurements, not a production profile. A later version-keyed widget/experiment snapshot change reduced repeated reads and has invalidation coverage, but the benchmark did not resolve the p95 failures. See [PERFORMANCE_REPORT.md](../PERFORMANCE_REPORT.md) and [http_benchmark.json](../http_benchmark.json).

The separate interactive Playwright sample measured 30 warm recommendation calls at p50 18.22 ms, p95 21.52 ms, max 22.88 ms. That low-concurrency sample is not comparable to the full concurrency sweep and must not be used as a capacity claim.

### Docker PostgreSQL and Redis REST concurrency sweep

The earlier Windows-host generator run was limited by loopback/Docker forwarding and reported transport failures. A new Docker Node driver on the same bridge as the API removed that path from the measurement. Against Docker PostgreSQL 16 and Redis 7 REST, the instrumented pool-50 sweep returned HTTP 200 for all offers at 100, 1,000, 5,000, 10,000 and 50,000. The 50,000-request p95 was 87,293 ms and throughput was 529 req/s; the <500 ms p95 design target still fails above the 100-request stage. The 100,000 stage remains unverified.

The successful high-load run used a 50-active/50,000-waiter queue, 120-second timeout, listener backlog 65,535 and a Docker Node client with 50,000 sockets. The client completed all offers, while the instrumented server reported at most 29,987 simultaneously open accepted sockets. At 50,000 offers, the client peaked at 768 MiB RSS and the API container at about 1.06 GiB. A separate k6 50,000-VU attempt consumed about 9.3 GiB and was stopped before completion; no 100,000 run was attempted. The 100,000-client point is **BLOCKED by local generator/host capacity** and cannot be inferred from the 50,000 result. Run-specific counts, dependency timings, cleanup and health checks are in [the high-load experiment](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md), [sweep JSON](load_capacity_node_pool50_highsweep2_results.json) and [Docker services report](load_capacity_node_pool50_highsweep2.md).

The first mitigation increased the local Node HTTP listener backlog from the platform default to a validated default of 8192. It reduced refusal errors at 1,000 but did not resolve p95 or high-load connection failures. Backlog 16384 was worse at 10,000 and raised 5,000-stage p95, so it was not selected. A `PG_POOL_MAX=20` experiment did not resolve the load failures; the default stays 5. A targeted 1,000-request diagnostic replay measured PostgreSQL pool checkout p95 at 884 ms with 992 waiters for pool 5, versus Redis REST `INCR`/`GET` p95 at 10.5/9.0 ms. Pool 20 reduced checkout p95 to 776 ms but still had 979 waiters and 2.47 s client p95. This points to PostgreSQL pool acquisition/queueing as the dominant measured backend bottleneck; SQL execution and pool wait were not separated server-side. See [the detailed bottleneck analysis](LOAD_BOTTLENECK_ANALYSIS.md). PostgreSQL accepted connections, Redis TCP/REST returned PONG, and isolated load databases were dropped after the tests.

After the baseline, the API-key store lookup was folded into the authentication join, a bounded FIFO admission queue was added before local body parsing, and the default active cap was aligned to the PostgreSQL pool (up to 50). A pool-50/cap-50 run reduced pool checkout p95 from 91 ms at cap 200 to 0.015 ms and peak waiters from 149 to 2; SELECT/INSERT client p95 fell from 41.7/44.0 ms to 25.3/28.1 ms in the instrumented sweep. Across 66,100 requests, Redis REST `INCR` p95 was 54.8 ms and recommendation L1 reduced Redis `GET` to two warmup reads. The remaining high-load tail is largely bounded-queue residence plus Redis REST/SQL service time; the measurements do not isolate database server execution or event-loop delay. See [the high-load bottleneck analysis](LOAD_BOTTLENECK_ANALYSIS.md).

## Model evaluation and leakage review

Source inspection and the passing Python suite support chronological splitting, complete order/timestamp boundaries, evaluation before same-time interactions enter history, fixed random seeds, and deterministic repeated evaluation. No obvious temporal leakage was found. The full UCI evaluation selected the repeat baseline; it exactly tied that baseline on the single reserved interval (NDCG@10 0.257594, delta 0), so no candidate was promoted. The threshold-based score gate was removed. The reserved interval is consumed; rerunning it would not be an independent confirmation and was intentionally avoided. This review makes no claim about live CTR, online view/cart quality or time-varying inventory from purchase-only UCI data.

## Remaining blockers and open risks

| Severity | Item | Status |
|---|---|---|
| P1 | Recommendation p95 exceeds 500 ms beyond low load; 100k accepted-request target and 50k simultaneous accepted app sockets are unverified | **FAIL / BLOCKED** |
| P1 | Hosted PostgreSQL operations, managed Upstash behavior, Netlify preview/runtime and production capacity | **BLOCKED** by missing hosted credentials/site configuration |
| P1 | Database row-level security (RLS) | **FAIL** — absent from current schema; tested application paths enforce tenant scope, but the database itself does not isolate tenants |
| P1 | MFA, external security review and backup/restore drill | **BLOCKED** — no production identity/security or recovery environment was available |
| P1 | Durable job claim lease and crash recovery | **FAIL / open** |
| P1 | Privacy policy for refreshing/purging fixed offline model artifacts after customer erasure | **FAIL / open** |
| P2 | Full repository boundary and automated dependency-boundary enforcement | **FAIL / open** |
| P2 | Mobile, accessibility and complete staff/settings/admin UI review | **BLOCKED / not exercised** |
| P2 | Fresh independent model confirmation on a later untouched interval | **BLOCKED** until new evaluation data/period is defined |
| Environment | Git metadata is absent, so repository diff/status cannot be independently produced | **BLOCKED** |

No critical local authorization, tenant-isolation or privacy-flow defect remains in the tested paths. Full acceptance remains **FAIL** because high-load p95 is far above 500 ms, 100,000-client acceptance was not tested, the app-side open-socket peak did not reach the full 50,000 offer, the repository boundary is incomplete, and hosted services remain unverified. The new run establishes 100% HTTP 200 across 50,000 offered recommendation requests in this local Docker profile; it is not a hosted or production capacity claim.
