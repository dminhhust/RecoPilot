# Historical verification report (superseded)

This file records the earlier sample-only and browser-blocked run. Its test counts, dataset counts, and browser status are stale. See [`TEST_REPORT.md`](TEST_REPORT.md), [`LIVE_TEST_REPORT.md`](LIVE_TEST_REPORT.md), and [`FINAL_REPORT.md`](FINAL_REPORT.md) for latest evidence.

## ML benchmark

Source extract: 199 raw rows, 198 cleaned. Split: train=150 rows / 19 orders, validation=25 rows / 3 orders, test=23 rows / 2 orders.
Validation-selected: hybrid_tuned; NDCG@10=0.312126; held-out NDCG@10=0.000000. Candidate recall 13.64%; both test orders cold-start. This is a smoke benchmark only.

## Verification

- Node unit/API integration: 11 passed, 0 failed.
- Pytest ML verification: 4 passed, 0 failed.
- Seed: two runs, stable counts 162 products, 198 events, 17 profiles.
- HTTP smoke: static assets, login, catalog passed.
- Browser E2E: BLOCKED by Chromium ERR_BLOCKED_BY_ADMINISTRATOR on localhost and 127.0.0.1.
- PostgreSQL/Redis/Netlify: NOT EXECUTED, infrastructure unavailable.

## HTTP benchmark

| Scenario | N | Concurrency | p50 ms | p95 ms | p99 ms | Errors |
|---|---:|---:|---:|---:|---:|---:|
| cold_context | 80 | 1 | 5.34 | 7.74 | 16.79 | 0 |
| warm_cache | 200 | 10 | 15.11 | 25.53 | 28.24 | 0 |

Local Node HTTP, SQLite and memory cache only. The 500 ms target is not proven on managed services or production data.

See reports/ml_metrics.json, node_tests.txt, python_tests.txt, http_benchmark.json, browser_tests.txt and IMPLEMENTATION_CHECKLIST.md.
