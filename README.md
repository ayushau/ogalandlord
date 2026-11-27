# OgaLandLord® v2.0

**Smarter Property Decisions. Better Rental Experiences.**  
AI-Powered Property Management, Marketplace, and Rental Price Intelligence Platform for Nigeria.

---

## Repository Structure (Aligned with SRS §19)

```text
OgaLandLord/
├── backend/
│   ├── OgaLandLord.Domain/          # Entities, value objects & enums across all 17 domains
│   ├── OgaLandLord.Contracts/       # REST API v1 DTOs & RabbitMQ event envelopes
│   ├── OgaLandLord.Application/     # Deterministic Valuation Engine, Finance, Tenancy & Grounded AI Orchestrator
│   ├── OgaLandLord.Infrastructure/  # PostgreSQL 18 (17 schemas + RLS + GiST), Hangfire, RabbitMQ Outbox, Redis, Gateways
│   ├── OgaLandLord.Api/             # ASP.NET Core .NET 10 Web API (/api/v1) + SignalR (/hubs/communications)
│   ├── OgaLandLord.Workers/         # Independently scalable Background Workers host
│   └── OgaLandLord.Tests/           # xUnit automated test suite (Valuation, Finance, Tenancy, Security)
├── frontend/
│   ├── shared-ui/                   # Official Brand Design Tokens (#123D32, #16845B, #F6F7F3, Inter), SVG Logos & Badges
│   ├── ogalandlord-web/             # Landing Page, Public Marketplace, Landlord Portal, Free Tenant Portal & AI House Hunting
│   └── ogalandlord-admin/           # Privileged Platform Administration Console (MFA-protected)
├── mobile/
│   └── ogalandlord-mobile/          # React Native + Expo role-aware Android & iOS application (PKCE + Offline Drafts)
├── infrastructure/
│   ├── docker/                      # docker-compose.yml & multi-stage Dockerfiles
│   ├── postgres/                    # 17-schema + geospatial + Row-Level Security SQL bootstrap
│   ├── rabbitmq/                    # Durable topic/direct/dead-letter exchange definitions
│   └── redis/                       # Distributed cache configuration
└── documentation/                   # Architecture, Database, API & Governance guides
```

---

## Live Local Services & Seeded Demo Accounts

| Service | Local URL | Notes |
| :--- | :--- | :--- |
| **OgaLandLord Web App** | `http://localhost:5173` | Landing page, Marketplace, Landlord, Tenant & House-Hunting portals |
| **Platform Admin Console** | `http://localhost:5174` | Privileged Platform Governance, Connectors, Valuation & Fee Config |
| **ASP.NET Core .NET 10 API** | `http://localhost:5088` | `/api/v1/...` + `/hubs/communications` (SignalR) + `/openapi/v1.json` |
| **PostgreSQL 18.6** | `localhost:5432` | Database `ogalandlord` (17 domain schemas + `hangfire` + GiST spatial indexes) |

### Seeded Test Accounts

| Persona | Email | Password | Extra |
| :--- | :--- | :--- | :--- |
| **Platform Administrator** | `abiola.sheikh+1@gmail.com` | `password` | MFA Code: `123456` |
| **Landlord / Org Owner** | `abiola.sheikh+2@gmail.com` | `password` | Okafor Crest Properties Ltd |
| **Property Manager** | `abiola.sheikh+3@gmail.com` | `password` | Staff member |
| **Existing Tenant** | `abiola.sheikh+4@gmail.com` | `password` | Active tenancy on Emerald Court Flat 1A |
| **Prospective Tenant** | `abiola.sheikh+5@gmail.com` | `password` | Active Uniform House-Hunting Pass |
