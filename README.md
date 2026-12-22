# RecoPilot development prototype

RecoPilot is a native JavaScript modular monolith for multi-tenant product recommendations, with a Python offline evaluation pipeline. The workspace includes the complete UCI Online Retail archive and a separate full-corpus SQLite demo store. Hosted PostgreSQL, Redis, Netlify deployment and production security are not verified.

## Run locally

Requires Node.js 22.13+ and Python 3.10+ for the ML pipeline. SQLite uses Node's built-in `node:sqlite`.

```powershell
node scripts/migrate.mjs
node scripts/seed.mjs
npm start
```

Open [the shop](http://127.0.0.1:3000/) for browsing, saved products, recommendations and a cart. The old storefront link redirects here. Signed-in carts and favorites follow the account across devices. Tracking is optional. The separate [seller area](http://127.0.0.1:3000/seller.html) opens on Products. Local demo owner: `demo@recopilot.local` / `LocalDemo!2026`. Local-only credentials. Simulated checkout is visible only when the local API enables it. The prepared local demo uses simulated pickup orders. No money changes hands and no delivery is arranged.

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

The shop lists active, visible, in-stock products from published stores. The seed publishes the historical demo store. Other sellers can select a store in **Seller area > Stores** and choose **Publish store**. Unpublishing removes the store from discovery and checkout while preserving order history.

The Recommended tab starts with **Popular** for visitors and shoppers without activity. It alternates each published store's popularity results using its first active rule. **For you** uses consented views, clicks, cart activity, favorites and purchases to find related products, including matches from other stores. Items already saved, in the cart or recently purchased are omitted from personal suggestions. The **Recently viewed** list holds up to 20 distinct available items. **Find similar gifts** opens product matches. **Frequently bought together** appears only when a pair occurs on at least two distinct eligible invoices or orders. Illustrations stand in for missing product photos.

The marketplace ranks eligible products with a starting blend of 45% store score and 55% cross-store text similarity. The store score uses the configured strategy, including the existing hybrid model where enabled. Previously seen candidates receive a lower rank. These weights are heuristics. The tests check behavior and isolation, and do not measure recommendation quality. No model was retrained.

Personalization is off by default. Enabling it for a shopper creates a separate random visitor ID per participating store. Only that store's own events are recorded against its ID. Turning it off disables these profiles and removes the links from the account. It preserves older activity and the shopping lists. Broad marketplace searches are excluded from tracking.

Visitors can browse, search, save products and view recommendations without an account. Adding an item, increasing its quantity or checking out requires a shopper account. A seller login does not grant shopping access. Choose **Sign in** to register with a name, email and password. The shop resumes the requested add after sign-in. Checkout always requires a separate confirmation.

Shopper sessions expire after 24 hours. Order history follows the account across devices. Signed-in carts and favorites sync on sign-in, page load, window focus, cart opening and each edit. Guests keep favorites on this browser. Signing in carries over saved products and any cart from the previous guest checkout version. Older guest receipts remain accessible on the original browser. Email verification and password recovery are outside this demo.

Sellers can manage products, demo orders, categories, recommendations, stores and customer privacy. Developer keys, A/B experiments, staff management, profile updates and detailed analytics remain available through the API.

### Local pickup orders

1. Set `DEMO_MODE=true` and `LISTEN_HOST=127.0.0.1` in the local `.env` and use `npm.cmd run start:local`. Startup applies pending SQL migrations. Netlify and production disable demo orders.
2. Sign in as a shopper, add products to the cart, review quantities and prices, then choose **Place demo order**. This reserves stock. Tracking is optional. The server checks prices, availability and currency together.
3. Open **Cart > My orders** or **Account > My orders** for the latest 50 seller receipts. Older guest receipts require the same browser and site data. Refresh status to see seller updates.
4. In **Seller area > Orders**, an owner can mark an order ready for pickup, then collected. Cancelling an open order restores inventory. Staff can view orders.

Both checkout endpoints require a shopper bearer token. The single-store SDK accepts it as the fifth argument to `demoCheckout` alongside the configured public store key.

A cart may contain up to 50 different products in one currency. Accounts can save up to 500 favorites. Checkout checks the cart revision and asks for review if another device changed the cart. Checkout creates one order per store in one transaction. A price or stock conflict rolls back the entire checkout. The shop collects no delivery addresses or payment credentials. Order history works with tracking turned off.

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

With a configured, ignored `.env` and an initialized demo database, run `npm.cmd run start:local` and open [the shop](http://127.0.0.1:3000/). The separate `npm start` command uses the shell environment and defaults to SQLite. See [deployment instructions](docs/DEPLOYMENT.md) for configuration and seed variables.

For Docker, `docker compose up -d postgres redis` starts the two services on ports 5432 and 6379. Verify the database connection before seeding. An existing Windows PostgreSQL service may already use 5432. The TCP Redis adapter uses `REDIS_URL`. Set `REDIS_REST_URL` and `REDIS_REST_TOKEN` only to select the HTTP adapter.

## Hosted adapters

Configure `DATABASE_URL`, `JWT_SECRET`, `JOB_SECRET`, and the selected Redis adapter through server-side environment variables. Hosted database and cache operations, linked Netlify preview and hosted load remain unverified. No public or production deployment was made.

Evidence: [final report](reports/FINAL_REPORT.md), [test report](reports/TEST_REPORT.md), [live browser report](reports/LIVE_TEST_REPORT.md), [performance report](reports/PERFORMANCE_REPORT.md), [full-data ML report](reports/ML_REPORT.md), and [EDA report](reports/EDA_REPORT.md).

See also [architecture](docs/ARCHITECTURE.md), [deployment](docs/DEPLOYMENT.md), [security](docs/SECURITY.md), [traceability](docs/REQUIREMENTS_TRACEABILITY.md), [test plan](docs/TEST_PLAN.md), and [known issues](docs/KNOWN_ISSUES.md).
