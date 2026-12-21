# Security and privacy review

## Verified controls in the local prototype

- Passwords use salted `scrypt`; JWTs use HMAC-SHA256 and one-hour expiry. Logout deletes the stored session. API tests covered login, invalid tokens and revocation.
- API keys are stored as SHA-256 hashes, scoped to a store and `public` or `server`; creation and revocation are covered by tests. Rotation is implemented in the API and UI.
- Owners/admins are separated from read-only staff. API authorization resolves the store from the authenticated principal/key and rejects representative cross-tenant access.
- Event metadata and event type are constrained; events require explicit profile consent and are deduplicated. Only a public client key can record a consent choice; merchant owners cannot grant consent for visitors. All purchase events require a server key or owner/admin session. Attributed purchases additionally require a recorded recommendation click, matching product, nonnegative chronological time and a seven-day window.
- Catalog image and product URLs accept only absolute HTTP(S) URLs. The API bounds JSON requests to 2 MB and applies request rate limits.
- The local storefront uses only a public demo key. Its simulated checkout calculates totals server-side, checks active/visible/in-stock products, writes no payment, and is gated by `DEMO_MODE=true`, non-production mode and non-Netlify execution.

## Deployment requirements

- Set a unique random `JWT_SECRET` of at least 32 characters, `JOB_SECRET`, database credentials and Redis REST token in the hosting secret store. Do not commit `.env` or expose server/database/job keys in browser code.
- Do not enable `DEMO_MODE` in production. Remove or reconfigure the local demo owner login, default key and `LocalDemo!2026` password before any public exposure.
- Configure HTTPS and exact merchant origins/domains. Public SDK keys are identifiers, not secrets; enforce public-key scopes and origin checks, and treat event payloads as untrusted.
- Take backups and rehearse restore before loading production data. Run migrations and retention with the documented service identity.

## Known gaps

- No PostgreSQL row-level security, MFA, password reset, production CSP/CSRF policy, WAF, independent penetration test, encrypted-column policy or audit-log retention was verified.
- CORS response headers include `*`; public API keys also check request origin against the store domain, but this configuration needs a production-specific review.
- Rate limiting is distributed only while REST Redis is healthy. A Redis outage falls back to an in-process bucket so API requests can continue; this fallback is not shared across serverless instances. Cache reads/writes fail open on Redis errors.
- API/services still contain direct SQL. Fine-grained permissions are not implemented; staff are read-only.
- The demo checkout is not production checkout or payment validation. It must not be used to record a real paid order. Real order amount and click must be verified by the merchant server.
- Customer deletion cascades live events/assignments and invalidates aggregate/cache version; physical cache entries expire by TTL. Fixed offline historical research artifacts are not rebuilt on deletion.
- Historical UCI profiles are pseudonymous with consent false. They are research data, not consented live customer histories.

See [Known issues](KNOWN_ISSUES.md) and [Deployment](DEPLOYMENT.md) for environment-specific limits.
