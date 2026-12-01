# OgaLandLord — System Architecture

> **Status:** current as of 1 Dec 2026. Verified against the working repository.
> **Scope:** every deployable component, the technology in each, how they connect, key data flows, the 5,000-concurrent-user capacity and rate-limiting design, and the Google Cloud Terraform + CI/CD deployment architecture.
> **Diagrams:** all 8 diagrams below are high-resolution 2-D architecture diagrams with icons (`documentation/architecture/diagrams/*.jpg`).

---

## 1. System context

OgaLandLord is a Nigerian property-management and house-hunting platform with three kinds of client:

- **Landlords and estate managers** manage properties, apartments, tenancies, service bills, repairs and analytics.
- **Tenants** use a free tenancy portal (repair costs remain strictly private to the landlord). **House hunters** browse rentals and buy pay-as-you-go AI credits.
- **Platform administrators** manage plans, payment modes, AI settings, connectors and lookups.

Rent, deposits and utility bills are **settled off-platform**. The only payments OgaLandLord handles are landlord SaaS subscriptions and tenant AI credits, through Paystack or Flutterwave hosted checkout.

![OgaLandLord 2-D System Context](diagrams/01-system-context.jpg)

---

## 2. Component inventory

| # | Component | Path | Technology | Responsibility |
|---|---|---|---|---|
| 1 | **API** | `backend/OgaLandLord.Api` | ASP.NET Core (net10.0), JWT Bearer, SignalR + Redis backplane, Output Cache, Rate Limiter, OpenTelemetry | REST `/api/v1/*`, realtime hub `/hubs/communications`, webhooks, health (`/live`, `/ready`), `/metrics`, mobile app-link manifests, `--init-only` release migration mode |
| 2 | **Workers** | `backend/OgaLandLord.Workers` | .NET Generic Host, Hangfire server, RabbitMQ consumers, Redis realtime publisher, OpenTelemetry | Runs scheduled jobs, consumes `ogalandlord.events`, relays realtime notifications via Redis, answers Cloud Run health probes on `$PORT` |
| 3 | **Application** | `backend/OgaLandLord.Application` | C# domain services, EF Core abstractions | Business logic: `GroundedAIOrchestrator`, `TenancyDomainService`, `RentalFinanceService`, `HouseHuntingDiscoveryService`, `DeterministicValuationEngine`; interfaces |
| 4 | **Domain** | `backend/OgaLandLord.Domain` | POCO entities, enums | 18 module entity groups (Identity, Properties, Tenancies, Finance, AI, …) |
| 5 | **Contracts** | `backend/OgaLandLord.Contracts` | DTOs | `ApiEnvelope<T>`, module DTOs, integration-event envelope and routing keys |
| 6 | **Infrastructure** | `backend/OgaLandLord.Infrastructure` | EF Core + Migrations (Npgsql), Hangfire.PostgreSql, RabbitMQ.Client, StackExchange.Redis, GCS, GSM, Expo Push, Termii SMS, BCrypt | Persistence, migrations, secrets, storage, email, push, SMS, payments, FX, connectors, jobs, messaging |
| 7 | **Tests** | `backend/OgaLandLord.Tests` | xUnit, EF InMemory, Mvc.Testing | 65 unit and integration tests (security, payments, tenancy rules, tenant repair-cost privacy, push/SMS) |
| 8 | **Web app** | `frontend/ogalandlord-web` | React 19, Vite 6, React Router 7, Tailwind 4, `@microsoft/signalr` 8 | Public site, landlord portal, tenant portal, payment callback; in-memory access JWT + HttpOnly refresh cookie |
| 9 | **Admin console** | `frontend/ogalandlord-admin` | React 19, Vite 6, Tailwind 4 | Platform administration (plans, AI, payment mode, connectors, lookups) |
| 10 | **Shared UI** | `frontend/shared-ui` | TSX/CSS source shared via `@shared-ui` Vite alias | Design tokens, `ActionButton`, banners, markdown stream renderer |
| 11 | **Mobile app** | `mobile/ogalandlord-mobile` | Expo SDK 52, React Native 0.76, `expo-secure-store`, `expo-notifications`, `expo-web-browser`, `expo-linear-gradient`, SignalR | Landing, auth, landlord shell, tenant shell, hosted-checkout payments, real Expo push token registration |
| 12 | **PostgreSQL** | `infrastructure/postgres` | `postgis/postgis:17-3.5` / Cloud SQL PG 17 | System of record (18 schemas + EF Core migrations), Hangfire storage, row-level security policies |
| 13 | **Redis** | `infrastructure/redis` | `redis:7.4-alpine` / Memorystore Redis 7 | Distributed cache, SignalR backplane, worker realtime relay, cross-instance session revocation pub/sub |
| 14 | **RabbitMQ** | `infrastructure/rabbitmq` | `rabbitmq:3.13-management` / CloudAMQP | Integration-event bus (outbox publish + `ogalandlord.workers.events` consumer queue + DLQ) |
| 15 | **IaC & CI/CD** | `infrastructure/terraform`, `.github/workflows` | Terraform `>= 1.7` (GCP), GitHub Actions (WIF), Docker | Cloud Run, Cloud SQL, Memorystore, Global HTTPS LB + Cloud Armor, quality gate + automated rollout |
| 16 | **Load test** | `infrastructure/loadtest` | k6 | 5,000-concurrent-user profile |

### 2.1 Backend layering

![Backend Clean Architecture 2-D Layering](diagrams/02-backend-layering.jpg)

Dependencies point strictly downward toward Domain. Domain depends on nothing, and Infrastructure implements the interfaces defined by Application.

---

## 3. Technology stack

| Layer | Technology | Version |
|---|---|---|
| Runtime | .NET / ASP.NET Core | net10.0 |
| ORM & Migrations | EF Core + Npgsql + `MigrationRunner` (baseline-aware) | 10.0.x |
| Jobs | Hangfire + Hangfire.PostgreSql | 1.8.25 / 1.21.1 |
| Messaging | RabbitMQ.Client (outbox publisher + async consumers) | 7.3.0 |
| Cache / Backplane / Relay | StackExchange.Redis, SignalR Redis backplane, Redis pub/sub | 10.0.x |
| Observability | OpenTelemetry (ASP.NET Core, HttpClient, Runtime, OTLP, Prometheus) | 1.21.0 |
| Notifications | AWS SES (SMTP), Expo Push Service (FCM/APNs), Termii SMS | — |
| Storage & Secrets | Google Cloud Storage (`Google.Cloud.Storage.V1`), Google Secret Manager | 4.10.0 |
| Auth | JWT (HS256), HttpOnly cookie refresh (web), SecureStore + PKCE (mobile), BCrypt (wf 11) | 8.23.0 / 4.2.0 |
| Database | PostgreSQL + PostGIS | 17 / 3.5 |
| Web / Admin | React, Vite, Tailwind CSS, TypeScript | 19 / 6 / 4 / 5.7 |
| Mobile | Expo, React Native, React | 52 / 0.76.5 / 18.3 |
| Realtime client | `@microsoft/signalr` | 8.0.x |
| Static hosting | `nginx-unprivileged` (SPA fallback + CSP) | alpine |
| Cloud / IaC / CI | Google Cloud (Cloud Run, Cloud SQL, Memorystore, Cloud Armor), Terraform, GitHub Actions (WIF) | Terraform ≥ 1.7 |
| Load testing | k6 | — |

---

## 4. Runtime architecture and request pipeline

### 4.1 Google Cloud deployment topology (5,000 concurrent users)

![Google Cloud 2-D Deployment Topology](diagrams/03-deployment-topology.jpg)

Provisioned by [`infrastructure/terraform/`](../../infrastructure/terraform/README.md) and deployed by [`.github/workflows/deploy-gcp.yml`](../../.github/workflows/deploy-gcp.yml):

- **Stateless API tier (`ogalandlord-api`):** Cloud Run Gen2, 3–6 instances (2 vCPU / 2 GiB, concurrency 250, CPU always allocated, session affinity enabled for SignalR/SSE).
- **Workers host (`ogalandlord-workers`):** internal-only Cloud Run service (1 always-on instance, Hangfire server, RabbitMQ consumers, Redis realtime publisher, TCP/HTTP probe on `$PORT`).
- **Release migration job (`ogalandlord-db-init`):** Cloud Run Job executing the API image with `--init-only` before every API rollout, running EF Core migrations (`MigrationRunner.MigrateWithBaselineAsync` under a PostgreSQL advisory lock), seed, and Hangfire recurring-job registration, then exiting cleanly.
- **Private VPC data tier:** Cloud SQL PostgreSQL 17 (`db-custom-4-16384`, HA, SSD, PITR, `max_connections=400`, private IP only) and Memorystore for Redis 7 (1 GiB, AUTH enabled) reached via Direct VPC egress.
- **Edge security:** Global External HTTPS Load Balancer with Google-managed SSL certificates and Cloud Armor WAF (per-IP burst limit + SQLi/XSS rules).

### 4.2 API middleware order (`Program.cs`)

![ASP.NET Core 2-D Middleware Pipeline](diagrams/04-request-pipeline.jpg)

Authentication runs **before** the rate limiter so signed-in traffic is limited per **user id** rather than per IP (preventing Nigerian mobile subscribers behind shared carrier-grade NAT from throttling each other).

### 4.3 API surface (all under `/api/v1`)

| Controller | Main route groups |
|---|---|
| IdentityAndOrganisation | `auth/*` (register, OTP, login, cookie/body refresh with rotation and reuse detection, logout, me), devices, organisations, staff invitations |
| PropertiesAndTenancy | properties, buildings, units, photos, tenants, tenancies (rent-out, renew, end), tenant invitations, tenant-portal summary (repair costs redacted), agreements |
| TenancyBillsAndReceivables | tenant upcoming bills (upload-receipt, mark-paid), landlord receivables (confirm, dispute), landlord analytics |
| FinanceAndPayments | landlord dashboard, ledgers, receipts, expenses, deposits, reports; `payments/checkout`, `status`, `verify`, `mobile-return`, `webhooks/{provider}` |
| MarketplaceHouseHuntingValuation | listings, AI-credit config and wallet, house-hunting, valuations, `ai/chat` and `ai/chat/stream` (SSE) |
| OperationsAndComms | maintenance (repair costs strictly hidden from tenants), conversations and messages, chatrooms, announcements, notifications, file upload and signed URLs |
| SubscriptionsAndAdmin | plans, entitlements, freemium activation, `admin/*` (analytics, users, connectors, AI settings, audit) |
| LookupsAndLocations | runtime mode, lookups bootstrap, states, LGAs, neighbourhoods, admin lookups and secrets |
| Observability & Well-Known | `/api/v1/health`, `/api/v1/health/live`, `/api/v1/health/ready` (PostgreSQL, Redis, RabbitMQ), `/metrics` (Prometheus, bearer-protected outside Development), `/.well-known/assetlinks.json`, `/.well-known/apple-app-site-association` |
| SignalR hub | `/hubs/communications`: groups `user:{id}` and `conv:{id}`; events `ReceiveConversationMessage`, `UserTyping`, `ReceiveNotification` |

---

## 5. Security & privacy architecture

| Concern | Implementation |
|---|---|
| Identity | BCrypt password hashes (work factor 11), 15-minute lockout, TOTP/OTP MFA |
| Web tokens (XSS-hardened) | 15-minute HS256 access JWT kept **in memory only** (`tokenStore.ts`); 30-day refresh token stored in an **HttpOnly, Secure, SameSite=Strict cookie** (`ogl_rt`, scoped to `/api/v1/auth`) negotiated via `X-Auth-Transport: cookie` (forces CORS pre-flight against CSRF). Legacy `localStorage` tokens are migrated once and purged |
| Mobile tokens | Stored in OS keystore (`expo-secure-store`) with PKCE S256 refresh binding |
| Cross-instance revocation | `AuthSessionSecurityTracker` validates session/suspension state (10 s cache) and broadcasts `InvalidateUser` over Redis pub/sub (`ogalandlord:relay:session-revocations`) so revocations take effect immediately on every API instance |
| Authorisation | Imperative guards (`OrgAccessGuard`, `SubscriptionAccessGuard`, admin role checks) plus PostgreSQL row-level security (`app.current_organisation_id`) |
| Tenant repair-cost privacy | `MaintenanceCostPrivacy` strips `TotalRecordedCost`, hides landlord cost-adjustment timeline entries, and redacts any inline ₦ amounts from notes on all tenant-facing endpoints; web and mobile tenant views also apply a defensive filter (`tenantPrivacy.ts`) |
| Secrets | Google Secret Manager (`ogl-*`, including `ogl-termii-api-key` and `ogl-expo-access-token`); Workload Identity Federation for CI/CD (no JSON keys) |
| Files | GCS paths `public/`, `personal/{userId}/`, `organisations/{orgId}/`; magic-byte + MIME validation; 50 MB cap; optional ClamAV; V4 signed URLs |
| Payments | Hosted checkout only; server-side verification; webhook HMAC (Paystack) / `verif-hash` (Flutterwave); idempotency keys; TEST payments can never grant LIVE entitlements |
| AI | Untrusted-input sanitising, org-scoped server-side tools, per-user AI lease, usage and credit ledger |

---

## 6. Data architecture & migrations

PostgreSQL holds ~115 EF entity sets across 18 schemas. Schema evolution is managed by **EF Core Migrations** (`backend/OgaLandLord.Infrastructure/Persistence/Migrations/`, starting from baseline `20261130212013_InitialBaseline`). `MigrationRunner.MigrateWithBaselineAsync` acquires a PostgreSQL advisory lock, seamlessly adopts any pre-existing `EnsureCreated` database by stamping the baseline into `audit.__EFMigrationsHistory`, and applies all subsequent migrations.

| Schema | Key entities |
|---|---|
| identity | Users, UserSessions, UserDevices, OTPs |
| organisation | Organisations, memberships, staff invitations |
| property | Properties, Buildings, Units, UnitBills, charges, images |
| tenancy | Tenants, Invitations, Tenancies, Terms, Renewals, TenancyDocuments |
| agreement | Templates, versions, acknowledgements |
| finance | RentObligations, Payments, FinancialTransactions (append-only), Receipts, Expenses, TenancyBills, Reconciliations |
| maintenance | Requests, attachments, assignments, updates, costs |
| communication | Conversations, Members, Messages, Attachments, Announcements |
| marketplace / house_hunting / discovery | Listings, purchases, matches, external listings, connector runs |
| valuation | Rules, benchmarks, valuations, comparables |
| subscription | Plans, organisation subscriptions, purchases, entitlements |
| ai | Models, prompt versions, AIRequests, usage, tool executions, tenant credit wallets |
| notification | Notifications, preferences, deliveries (InApp, Email, Push, Sms), PushSubscriptions |
| audit | AuditLogs, SecurityEvents, **OutboxMessages**, `__EFMigrationsHistory` |
| storage | StoredFiles, access records |
| lookup | Nigeria states, LGAs, neighbourhoods, lookup items, platform runtime settings |
| hangfire | Job storage |

---

## 7. Key data flows

### 7.1 Login and HttpOnly cookie refresh

![2-D Login & Cookie Refresh Flow](diagrams/05-login-flow.jpg)

### 7.2 Subscription / AI-credit payment

![2-D Payment Checkout & Webhook Flow](diagrams/06-payment-flow.jpg)

### 7.3 Multi-instance realtime chat, notifications & revocation relay

![2-D Multi-Instance Realtime & Relay Flow](diagrams/07-realtime-flow.jpg)

1. Clients connect to `/hubs/communications?access_token=…` and join `user:{id}` (and `conv:{id}` after membership check).
2. Chat messages broadcast via the **SignalR Redis backplane** to all API instances.
3. Notifications created by background jobs in **Workers** are published to Redis (`ogalandlord:relay:realtime`). API instances elect a single forwarder via a 30-second Redis deduplication lock (`env.MessageId`) and push the notification through SignalR once.
4. Outbound channels also dispatch real **Expo Push notifications** (FCM/APNs, pruning `DeviceNotRegistered` tokens) and **Termii SMS** (normalising Nigerian numbers to `234…`) when enabled by user preferences.

### 7.4 Integration event bus (Outbox → RabbitMQ → Workers)

1. Domain operations enqueue an `IntegrationEventEnvelope` into `audit.OutboxMessages` inside the same database transaction.
2. `OutboxPublisherBackgroundService` claims batches with `FOR UPDATE SKIP LOCKED` and publishes to `ogalandlord.events`.
3. `IntegrationEventConsumerBackgroundService` in Workers consumes from durable queue `ogalandlord.workers.events` (prefetch 20, manual ack, 7-day idempotency cache, 3 retries with exponential back-off, dead-lettering to `ogalandlord.deadletter.queue`).
4. Registered handlers include `HouseHuntingActivatedHandler` (runs immediate discovery on payment activation) and `EventLedgerHandler` (structured audit stream), emitting OpenTelemetry counters (`ogl.events.consumed`, `ogl.events.failed`, `ogl.events.duplicates`).

---

## 8. Capacity and rate-limiting design (5,000 concurrent users)

![2-D Multi-Layer Rate Limiting & Overload Shield](diagrams/08-rate-limiting-layers.jpg)

### 8.1 Load model

| Assumption | Value |
|---|---|
| Concurrent users | 5,000 (60% anonymous visitors, 25% landlords, 15% tenants) |
| Expected sustained throughput | ~700–1,200 req/s; bursts to ~2,000 req/s |
| Realtime connections | up to ~2,000 WebSockets (signed-in portal users) |
| Targets | public endpoints p95 < 300 ms; portal p95 < 800 ms, p99 < 1.5 s; < 1% errors |

### 8.2 Rate-limiting layers

Implemented in [`RateLimitingSetup.cs`](../../backend/OgaLandLord.Api/Infrastructure/RateLimitingSetup.cs) and [`lb.tf`](../../infrastructure/terraform/lb.tf):

| Layer | Partition | Default | Algorithm |
|---|---|---|---|
| Edge (Cloud Armor) | Client IP | 1,200/min + SQLi/XSS WAF | Edge throttle |
| In-flight safeguard | Per API instance | 1,500 active + 500 queue | Concurrency limiter (excludes `/hubs`, health, `/metrics`, webhooks) |
| Signed-in fairness | **User ID** | 600/min, burst 120 | Token bucket, refilled every 6 s |
| Anonymous fairness | Client IP | 300/min, burst 60 | Token bucket |
| `auth-strict` | IP | 15/min | Fixed window (login, register, OTP, reset) |
| `expensive-public` | IP | 30/min | Fixed window (public valuation) |
| `payment-initiation` | User | 12/min | Fixed window (checkout) |
| `ai-strict` | User | 15/min | Fixed window (AI chat & assistants) |
| `uploads` | User | 30/min | Fixed window (all 8 upload endpoints) |

Rejected requests receive `429 Too Many Requests` with `Retry-After` and a JSON envelope (`RATE_LIMITED` or `SERVER_BUSY`). Web `apiFetch` and mobile `mobileApiFetch` retry idempotent `GET` reads up to twice after `Retry-After` (capped at 8 s, jittered) and never auto-retry writes.

### 8.3 Validating capacity

```bash
k6 run -e BASE_URL=https://staging-api.ogalandlord.ng/api/v1 \
       -e LANDLORD_TOKENS=<tokens> -e TENANT_TOKENS=<tokens> \
       infrastructure/loadtest/k6-5000-concurrent-users.js
```

---

## 9. Configuration reference (scaling, observability & notifications)

| Key | Default | Purpose |
|---|---|---|
| `RateLimiting:*` | 600/m auth, 300/m anon, 1500 inflight | Rate-limiting tiers |
| `Database:MaxPoolSize` / `MinPoolSize` | 100 (Cloud Run: 50) / 10 | Npgsql pool per instance |
| `Performance:MinWorkerThreads` / `MinIoThreads` | 200 / 200 | Thread-pool burst warm-up |
| `Performance:PublicCacheSeconds` | 60 | Output-cache TTL for public reference data |
| `SignalR:UseRedisBackplane` | `true` | Backplane on when Redis is configured |
| `Hangfire:RunServerInApi` / `RegisterRecurringJobs` | `true` (prod: `false`) / `true` | Job server and schedule registration |
| `RabbitMq:ConsumersEnabled` | `true` | Integration-event consumer toggle in Workers |
| `Auth:RefreshCookieSameSite` / `RefreshReuseGraceSeconds` | `Strict` / `20` | HttpOnly cookie transport settings |
| `Notifications:Expo:Enabled` / `AccessToken` | `true` / GSM `ogl-expo-access-token` | Expo Push Service (FCM/APNs) |
| `Notifications:Termii:ApiKey` / `SenderId` | GSM `ogl-termii-api-key` / `OgaLandLord` | Termii Nigerian SMS gateway |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | empty | Enables OTLP trace + metric export |
| `Observability:PrometheusEnabled` / `MetricsScrapeToken` | `true` / GSM `ogl-metrics-scrape-token` | `/metrics` endpoint |
