# RecoPilot development prototype

RecoPilot is a native JavaScript modular monolith for multi-tenant product recommendations, with a Python offline evaluation pipeline. The workspace includes the complete UCI Online Retail archive and a separate full-corpus SQLite demo store. Hosted PostgreSQL, Redis, Netlify deployment and production security are not verified.

## Run locally

Requires Node.js 22.13+ and Python 3.10+ for the ML pipeline. SQLite uses Node's built-in `node:sqlite`.

```powershell
node scripts/migrate.mjs
node scripts/seed.mjs
npm start
```

Open [the shop](http://127.0.0.1:3000/) for browsing, saved products, recommendations and a cart. The old storefront link redirects here. The cart and saved items stay in this browser. Tracking is optional. The separate [seller area](http://127.0.0.1:3000/seller.html) opens on Products. Local demo owner: `demo@recopilot.local` / `LocalDemo!2026`. Local-only credentials. Simulated checkout is visible only when the local API enables it. The prepared PostgreSQL demo has it disabled. There are no payments or fulfillment.

Use the full-corpus seed in its dedicated DB:

```powershell
python python_engine/prepare_seed.py --input data/raw/online_retail.zip --output data/processed/full_uci_seed.json
$env:SQLITE_PATH='data/full_uci_demo.sqlite'
$env:SEED_PATH='data/processed/full_uci_seed.json'
$env:DEMO_STORE_NAME='UK gift retailer (full historical UCI)'
$env:DEMO_MODEL_VERSION='none'
node scripts/migrate.mjs
node scripts/seed.mjs
```

Counts: 3,658 products, 389,567 purchase events, 4,332 pseudonymous profiles. Historical profiles have consent disabled. Stock=100 and category `Uncategorized` are demo defaults. See [data sources](data/DATA_SOURCES.md).

## Shop and seller tools

The shop uses one public store key. It reads active recommendation settings from `GET /api/v1/catalog/settings`. The first active rule by ID is used. If there are no active rules, the shop hides the Recommended tab. If a category has no eligible products, change the selection under Recommendations in the seller area. The seller preview shows this condition. Cart changes require an explicit add action. Illustrations are placeholders for missing catalog photos.

Sellers can manage products, categories, recommendations, stores and customer privacy. Developer keys, A/B experiments, staff management, profile updates and detailed analytics remain available through the API. Creating a store does not automatically add it to this single-store shop.

## UCI data

The official archive is `data/raw/online_retail.zip`. Retrieve it again with:

```powershell
Invoke-WebRequest -Uri 'https://archive.ics.uci.edu/static/public/352/online+retail.zip' -OutFile 'data/raw/online_retail.zip'
Get-FileHash data/raw/online_retail.zip -Algorithm SHA256
```

SHA-256: `f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b`. Chen (2015), [UCI Online Retail](https://archive.ics.uci.edu/dataset/352/online-retail), DOI [10.24432/C5BW33](https://doi.org/10.24432/C5BW33), CC BY 4.0.

## ML result

The complete archive was evaluated once. Development selected the repeat baseline (NDCG@10 0.2451); final reserved test NDCG@10 was 0.2576 with zero difference from that baseline, so the active `uci-v1` artifact was retained. The reserved interval is consumed. Do not rerun the same snapshot and present it as fresh confirmation. Full metrics: [ML report](reports/ML_REPORT.md), `reports/full-data-verification/`.

## Checks

```powershell
npm test
pytest -q
python tests/browser_test.py
node tests/benchmark.mjs
```

The independent acceptance replay, captured screenshots and trace are under [`reports/independent_acceptance/`](reports/independent_acceptance/). See its acceptance report for the local verdict and hosted-service blockers.

Install optional packages: `npm install`; `python -m pip install -r requirements.txt`; `python -m pip install playwright`; `python -m playwright install chromium`. Local HTTP benchmark results do not establish production capacity.

## Local PostgreSQL and Redis

With a configured, ignored `.env` and an initialized demo database, run `npm run start:local` and open [the shop](http://127.0.0.1:3000/). The separate `npm start` command uses the shell environment and defaults to SQLite. See [deployment instructions](docs/DEPLOYMENT.md) for configuration and seed variables.

For Docker, `docker compose up -d postgres redis` starts the two services on ports 5432 and 6379. Verify the database connection before seeding. An existing Windows PostgreSQL service may already use 5432. The TCP Redis adapter uses `REDIS_URL`. Set `REDIS_REST_URL` and `REDIS_REST_TOKEN` only to select the HTTP adapter.

## Hosted adapters

Configure `DATABASE_URL`, `JWT_SECRET`, `JOB_SECRET`, and the selected Redis adapter through server-side environment variables. Hosted database and cache operations, linked Netlify preview and hosted load remain unverified. No public or production deployment was made.

Evidence: [final report](reports/FINAL_REPORT.md), [test report](reports/TEST_REPORT.md), [live browser report](reports/LIVE_TEST_REPORT.md), [performance report](reports/PERFORMANCE_REPORT.md), [full-data ML report](reports/ML_REPORT.md), and [EDA report](reports/EDA_REPORT.md).

See also [architecture](docs/ARCHITECTURE.md), [deployment](docs/DEPLOYMENT.md), [security](docs/SECURITY.md), [traceability](docs/REQUIREMENTS_TRACEABILITY.md), [test plan](docs/TEST_PLAN.md), and [known issues](docs/KNOWN_ISSUES.md).
