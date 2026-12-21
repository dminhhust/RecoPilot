# Local live browser report

Playwright Chromium exercised the locally hosted dashboard and storefront on 2026-12-05. The run passed all nine scenarios recorded in [`browser-smoke.json`](live-testing/browser-smoke.json). No browser page errors, failed requests, or unexpected HTTP responses were recorded. The expected cross-store denial returned HTTP 403.

## Scenarios

| Scenario | Result | Evidence |
|---|---|---|
| Merchant onboarding and store setup | Pass | `live-testing/merchant-onboarding.png`; registration was submitted from browser page context, then sign-in and store setup used the UI. |
| Catalog create and search | Pass | `live-testing/catalog.png` |
| Widget setup and recommendations | Pass | Browser JSON records one recommendation. |
| Experiment lifecycle and stable assignment | Pass | Same visitor received the same variant on repeat request. |
| Tenant isolation | Pass | Own store 200; foreign store 403. |
| Storefront customer journey | Pass | `live-testing/product-detail.png`, `live-testing/simulated-checkout.png` |
| Analytics and dashboard | Pass | 6 impressions, 1 click, 1 attributed demo order; `live-testing/analytics.png` |
| Consent withdrawal and deletion | Pass | Deleted profile absent and attributed order count returned to zero; `live-testing/privacy-deletion.png` |
| Failure and recovery | Pass | No-match search state recovered after clearing search. |

Checkout is simulated and collects no payment. Registration API submission in page context is an explicit limitation; other described merchant and customer interactions use the local UI. No mobile, accessibility, hosted, or production test was run.
