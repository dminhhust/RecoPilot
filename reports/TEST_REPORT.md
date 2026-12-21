# Test and verification report

Executed 2026-12-05 against the latest workspace source with local SQLite.

| Check | Result | Evidence |
|---|---|---|
| Node API/service/repository/strategy/SDK suite (`npm test`) | 17 passed, 0 failed | `independent_acceptance/node_tests_final.txt` |
| Python ML/pipeline suite (`pytest -q`) | 23 passed, 0 failed | `independent_acceptance/python_tests_final.txt` |
| Independent Playwright audit (`python reports/independent_acceptance/live_audit.py`) | 20 of 20 acceptance checks passed; no unexpected console/page/network errors; one injected 503 recovered on retry | `independent_acceptance/live_results.json`, `trace.zip`, screenshots |
| Repository browser smoke (`python tests/browser_test.py`) | 9 scenario groups passed; no page errors, failed requests, or unexpected HTTP errors | `live-testing/browser-smoke.json`, screenshots |
| Docker PostgreSQL + Redis REST integration | PostgreSQL migrations and repeatable seed passed; Node suite 17/17 and browser smoke 9/9 passed; Redis REST SET/GET/INCR/EXPIRE and cross-instance rate limit passed | `independent_acceptance/postgres_redis_docker_test.txt`, `postgres_redis_node_tests.txt`, `postgres_redis_browser_smoke.json`, `redis_rest_docker_smoke.json`, `postgres_docker_integrity.json` |
| Local Netlify CLI runtime with Docker PostgreSQL/Redis REST | 9/9 Playwright checks passed: dashboard/auth, analytics and experiment routes, recommendations/cache hit, consent, disabled checkout guard and cart retention; no unexpected browser/network errors | `independent_acceptance/netlify_local_results.json`, `netlify_local_trace.zip`, `netlify_local_server.log`, `netlify_local_database_state.json`, screenshots |
| Full-corpus HTTP benchmark | Cold and warm recommendations, catalog, event-ingestion, and analytics succeeded at concurrency 1/10/25/50/100; event count returned to baseline | `http_benchmark.json`, `PERFORMANCE_REPORT.md` |
| UCI full-data pipeline | One reserved chronological test completed; repeat tied repeat baseline, so active artifact remained unchanged | `full-data-verification/loop_report.json`, `ML_REPORT.md` |
| Full-corpus seed repeatability | Second run returned stable counts: 3,658 products, 389,567 events, 4,332 profiles | `seed_repeat_stdout.txt`, `data/full_uci_demo.sqlite` |
| Netlify offline build | Completed; bundled four function entrypoints | `netlify_build.txt` |

## Browser scenario breakdown

1. Merchant sign-in; UI store creation/switching; category, product, widget, experiment and public-key creation.
2. Public/server key scope and two-merchant cross-tenant denial in both directions.
3. Recommendation category, stock, hidden/current-product filters, deterministic experiment assignment, cache hit and version invalidation.
4. Customer browsing without consent with zero event writes; explicit consent; product view, recommendation impression/click, cart and checkout.
5. Attributed and unattributed checkout wording, analytics totals and CSV export.
6. Consent owner-forgery denial, simulated withdrawal 503, SDK retry and retention message.
7. Customer deletion with profile/event cascades; SQLite foreign-key and integrity checks.
8. Experiment results control and browser/network/console inspection.

## Limits

SQLite browser tests, Docker PostgreSQL/Redis REST-compatible browser/API tests, and local Netlify CLI routing/functions passed. A Redis outage was injected: it returned 500 before the fix and the post-fix recommendation path returned 200 using local cache/rate fallback. Managed Redis, hosted PostgreSQL operations, hosted Netlify, production capacity and SLA remain unverified. The workspace has no linked site for hosted preview/deploy. The reserved ML test period is consumed and was not rerun as fresh confirmation. See `independent_acceptance/ACCEPTANCE_REPORT.md` and `PERFORMANCE_REPORT.md` for the verdict and high-concurrency latency misses.
