# Report index and evidence status

Use these files for current results:

- `FINAL_REPORT.md` — scope, outcome, open limits, and evidence index.
- `TEST_REPORT.md` and `LIVE_TEST_REPORT.md` — Node/Python results and browser evidence.
- `independent_acceptance/ACCEPTANCE_REPORT.md` — independent acceptance verdict, findings, fixes, live evidence, limitations and per-criterion status.
- `PERFORMANCE_REPORT.md` and `http_benchmark.json` — latest full-corpus local HTTP benchmark.
- `independent_acceptance/docker-compose.local-infra.yml` and `postgres_redis_docker_test.txt` — local Docker PostgreSQL/Redis REST-compatible integration setup and results.
- `independent_acceptance/netlify_local_results.json`, `netlify_local_trace.zip`, `netlify_local_server.log`, and `netlify_local_database_state.json` — local Node 22 Netlify CLI browser run and Docker-backed function, cache, consent, and database evidence; no hosted deployment.
- `EDA_REPORT.md`, `ML_REPORT.md`, and `ml_metrics.json` — current official UCI full-corpus results.
- `full-data-verification/` — pipeline run, reserved-test ledger, and explicitly post-consumption diagnostic.
- `node_tests.txt`, `python_tests.txt`, `browser_tests.txt`, `http_benchmark_stdout.txt` — prior command output; see `independent_acceptance/` for the latest independent tests and browser artifacts.
- `netlify_build.txt` — latest offline local function packaging build.

Historical material is preserved for provenance, not as current acceptance evidence. `QUALITY_REPORT.md` and `quality_experiments.json` describe the small web extract; `legacy_ml_metrics_sample.json` is its original metrics JSON. `VERIFICATION_REPORT.md`, `pipeline_v2_run.txt`, the `pipeline_v2/` output folder, `pipeline_v2_tests.txt`, `pipeline_v2_node_tests.txt`, and `quality_tests.txt` record earlier runs. Their sample-only counts, pre-fix score-gate outcomes, and browser-blocked results are superseded by the current files above.
