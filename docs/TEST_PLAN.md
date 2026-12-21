# RecoPilot test plan and latest evidence

## Local checks

These commands were requested and executed against the latest source; the detailed console output is retained under `reports/`.

| Check | Command | Evidence |
|---|---|---|
| Node API, service, repository, strategy, and SDK tests | `npm test` | `reports/independent_acceptance/node_tests_final.txt` |
| Python ML and pipeline tests | `pytest -q` | `reports/independent_acceptance/python_tests_final.txt` |
| Independent desktop browser audit | `python reports/independent_acceptance/live_audit.py` | `reports/independent_acceptance/live_results.json`, `trace.zip`, and screenshots |
| Repository browser smoke | `python tests/browser_test.py` | `reports/live-testing/browser-smoke.json` and screenshots |
| PostgreSQL and Redis REST Docker integration | `docker compose -p recopilot-local-qa -f reports/independent_acceptance/docker-compose.local-infra.yml up -d`; run `npm test` and `python tests/browser_test.py` with `DATABASE_URL`, `REDIS_REST_URL`, and `REDIS_REST_TOKEN` set | `reports/independent_acceptance/postgres_redis_docker_test.txt`, `postgres_redis_node_tests.txt`, `postgres_redis_browser_smoke.json`, `redis_rest_docker_smoke.json`, `postgres_docker_integrity.json` |
| Full-corpus local load | `$env:BENCHMARK_DATASET='full'; node tests/benchmark.mjs` | `reports/http_benchmark.json`, `reports/PERFORMANCE_REPORT.md` |
| Docker PostgreSQL/Redis recommendation concurrency sweep | Start `recopilot-local-qa`, then run `node reports/independent_acceptance/load_capacity_test.mjs` with Node 22; default levels are 100/1,000/5,000/10,000/50,000/100,000 | `reports/independent_acceptance/LOAD_CAPACITY_FINAL_REPORT.md`, `load_capacity_final_results.json`, per-run raw JSON and server logs |
| Full UCI ML run | Reserved chronological test already consumed; do not rerun this interval | `reports/full-data-verification/loop_report.json`, `reports/ML_REPORT.md`, `reports/independent_acceptance/ACCEPTANCE_REPORT.md` |
| Netlify local packaging | `npm exec --yes --package=netlify-cli -- netlify build --offline` | `reports/netlify_build.txt`; packaged all four functions |
| Local Netlify runtime with Docker PostgreSQL/Redis REST | Set `DATABASE_URL`, `REDIS_REST_URL`, `REDIS_REST_TOKEN`, demo secrets and `DEMO_MODE=false`; run `npm exec --yes --package=netlify-cli -- netlify dev --offline --port 8888 --no-open --skip-gitignore`, then `python reports/independent_acceptance/netlify_local_browser.py` | `reports/independent_acceptance/netlify_local_results.json`, trace, server log, database state and screenshots; 9/9 checks passed |

## Browser scenarios

The independent Playwright run records 20 acceptance checks over merchant/store, catalog, API-key, recommendation, experiment, analytics, customer and privacy flows. It records browser console errors, page exceptions, failed requests, HTTP statuses, screenshots and a trace. The second merchant account is created through the live API; merchant store/category/product/widget/experiment/key flows use the UI. This is not a hosted, mobile, or accessibility run.

## Coverage limits

Local PostgreSQL 16.16 and Redis 7 through a Redis REST-compatible Docker proxy passed migrations, API tests, browser smoke, cache commands, rate limiting and FK checks. Local Netlify CLI routing and function execution against those services also passed. Hosted PostgreSQL operations, managed Redis behavior and hosted Netlify preview/runtime remain unverified because no Netlify site ID is linked. Jobs have unit/API coverage but crash lease/reclaim behavior is not implemented. No real payment or production order integration is exercised.
