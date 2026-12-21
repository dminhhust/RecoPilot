# RecoPilot architecture (implemented prototype)

## 4+1 views

- **Logical:** tenant and identity, catalog, event/privacy, recommendation, analytics/experiment, and background-job modules.
- **Development:** native JavaScript ESM modular monolith (`src/domain`, `middleware`, `api.mjs`, `services`, `repositories`, `adapters`, `recommendation`, `infrastructure`); static JS dashboard and storefront; independent Python data/training pipeline.
- **Process:** public key requests resolve to one store. Recommendation requests select a widget strategy, optionally use a persisted experiment assignment, apply eligibility filters, use cache, rank and persist a recommendation. Events require consent; purchase attribution requires a trusted server key and a valid recommendation click.
- **Physical:** local development uses SQLite and in-memory cache. PostgreSQL 16.16 and a Redis 7 + Serverless Redis HTTP proxy were exercised in Docker. Netlify wrappers and scheduled functions are present; hosted services and deployment have not been exercised.
- **Scenarios:** onboarding, catalog maintenance, SDK recommendations, consent, simulated local checkout, analytics, experiments, customer deletion, imports and scheduled retention/aggregation.

## System architecture

```mermaid
flowchart LR
  subgraph Presentation
    Dashboard[Merchant dashboard]
    Shop[Demo storefront]
    SDK[JavaScript SDK and widget]
  end
  subgraph API[API boundary]
    Dispatch[Shared API dispatcher]
    Auth[Authentication and store scope]
  end
  subgraph Business[Business services]
    Accounts[Accounts and stores]
    Catalog[Catalog and import]
    Events[Consent and events]
    Recommend[Recommendation and ranking]
    Analytics[Analytics and experiments]
    Jobs[Background jobs and retention]
  end
  subgraph Data[Data access]
    Repositories[Scoped repositories]
    Adapters[Catalog and database adapters]
  end
  subgraph Infrastructure
    DB[(SQLite local / PostgreSQL adapter)]
    Cache[(Memory local / Redis REST adapter)]
  end
  Training[Offline Python pipeline and artifacts]
  Netlify[Netlify functions and scheduled handlers]
  Dashboard --> Dispatch
  Shop --> SDK --> Dispatch
  Dispatch --> Auth --> Accounts
  Auth --> Catalog
  Auth --> Events
  Auth --> Recommend
  Auth --> Analytics
  Auth --> Jobs
  Accounts --> Repositories
  Catalog --> Repositories
  Events --> Repositories
  Recommend --> Repositories
  Analytics --> Repositories
  Jobs --> Repositories
  Repositories --> Adapters --> DB
  Recommend --> Cache
  Jobs --> Cache
  Training -. offline artifacts .-> Recommend
  Netlify --> Dispatch
  Netlify --> Jobs
```

## Layered dependency direction

```mermaid
flowchart TB
  Presentation[Presentation: dashboard, storefront, SDK/widget]
  API[API: src/api.mjs and Netlify wrapper]
  Business[Business logic: account, catalog, event, ranking, analytics, jobs]
  Data[Data access: scoped repositories and adapters]
  Infrastructure[Infrastructure: SQLite/PostgreSQL, memory/Redis REST, clock/crypto]
  Presentation --> API --> Business --> Data --> Infrastructure
```

The implementation follows this direction by responsibility, but the boundary is incomplete: the API and some services issue SQL directly. `CustomerRepository` and `ExperimentRepository` are separate scoped repository classes. Business logic itself is shared by local HTTP and Netlify wrappers.

## Database relationships (15 design entities)

```mermaid
erDiagram
  MERCHANT ||--o{ USER : employs
  MERCHANT ||--o{ STORE : owns
  STORE ||--o{ STORE_API_KEY : issues
  STORE ||--o{ CATEGORY : groups
  CATEGORY ||--o{ PRODUCT : contains
  STORE ||--o{ PRODUCT : lists
  STORE ||--o{ CUSTOMER_PROFILE : pseudonymizes
  CUSTOMER_PROFILE ||--o{ INTERACTION_EVENT : produces
  STORE ||--o{ WIDGET : configures
  WIDGET ||--o{ RECOMMENDATION : serves
  CUSTOMER_PROFILE ||--o{ RECOMMENDATION : receives
  EXPERIMENT ||--o{ RECOMMENDATION : evaluates
  WIDGET ||--o{ EXPERIMENT : tests
  EXPERIMENT ||--o{ EXPERIMENT_ASSIGNMENT : assigns
  CUSTOMER_PROFILE ||--o{ EXPERIMENT_ASSIGNMENT : receives
  RECOMMENDATION ||--o{ IMPRESSION : renders
  PRODUCT ||--o{ IMPRESSION : appears_in
  IMPRESSION ||--o| CLICK : receives
  CLICK ||--o| ORDER_ATTRIBUTION : may_attribute
```

The migration also includes session, job and daily analytics support tables. SQLite and PostgreSQL 16.16 migrations, FK behavior, and representative cross-tenant API tests passed. PostgreSQL row-level security was not implemented; RLS is absent.

## Recommendation sequence

```mermaid
sequenceDiagram
  participant W as Widget/SDK
  participant A as API
  participant R as Recommendation service
  participant C as Cache
  participant D as Database
  W->>A: POST recommendation(widget, context, visitor?)
  A->>A: Authenticate key and resolve store
  A->>D: Load active widget and consented customer
  opt active experiment and consent
    A->>D: Read or persist deterministic variant assignment
  end
  R->>C: Lookup versioned store/widget/context key
  alt cache miss
    R->>D: Eligible catalog and allowed event history
    R->>R: Strategy factory, ranking and business filters
    R->>C: Cache product IDs with TTL
  end
  R->>D: Persist recommendation record
  A-->>W: Products, strategy, variant and recommendation ID
```

## Event tracking sequence

```mermaid
sequenceDiagram
  participant S as SDK
  participant A as API
  participant E as Event service
  participant D as Database
  S->>A: Consent request after user choice
  A->>D: Upsert pseudonymous profile
  S->>A: Single or batched event
  A->>E: Validate event, product and consent
  E->>D: Insert idempotently in transaction
  opt impression or click
    E->>D: Link event to persisted recommendation/impression
  end
  opt purchase with click ID and server key
    E->>D: Validate click, order/value and seven-day window
    E->>D: Insert one attribution per click/order
  end
  A-->>S: Accepted, duplicate or validation error
```

## Authentication sequence

```mermaid
sequenceDiagram
  participant U as User/client
  participant A as API
  participant I as Identity/auth middleware
  participant D as Database
  U->>A: Register or login
  A->>I: Validate input and rate limit
  I->>D: Verify scrypt password, persist session
  I-->>U: Signed one-hour JWT
  U->>A: Bearer JWT or x-api-key
  A->>I: Validate session/key, role and store
  I->>D: Resolve authorized tenant scope
  A-->>U: Scoped response or forbidden
```

## Training and evaluation pipeline

```mermaid
flowchart LR
  Source[UCI archive and provenance hash] --> Clean[Cleaning and data gates]
  Clean --> EDA[Full-data EDA]
  EDA --> Split[Chronological train / validation / reserved test]
  Split --> Dev[Rolling development folds and fixed baselines]
  Dev --> Select[Validation-only model selection]
  Select --> Reserve[Test ledger and one reserved evaluation]
  Reserve --> Report[Metrics, segments, coverage and uncertainty]
  Report --> Candidate{Distinct candidate beats baseline?}
  Candidate -->|No| Retain[Retain active artifact]
  Candidate -->|Yes| Review[Offline candidate; separate parity and online review]
```

The single final interval is now consumed. The fixed baseline report is explicitly a descriptive extension of that already-consumed period, not fresh confirmation.

## Deployment topology

```mermaid
flowchart TB
  Browser[Merchant/customer browser] --> Static[Netlify static frontend]
  Static --> Function[Netlify API function]
  Function --> PG[(PostgreSQL)]
  Function --> Redis[(REST Redis, optional adapter)]
  Schedule[Netlify scheduled maintenance and queue handlers] --> PG
  Local[Local developer server] --> SQLite[(SQLite)]
  Local --> Memory[(In-process cache)]
  Trainer[Offline Python training] --> Artifacts[Versioned JSON artifact directory]
  Artifacts -. packaged files .-> Function
```

The offline Netlify build bundled the functions. Local Docker PostgreSQL/Redis REST integration and local Netlify CLI routing/function tests passed, but no Netlify site was linked for a hosted preview/deploy, and no managed-service or hosted-load test was run. The diagram's hosted nodes describe target configuration, not verified hosted availability.
