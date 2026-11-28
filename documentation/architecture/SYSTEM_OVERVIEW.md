# OgaLandLord v2.0 — Architecture, Database & Governance Reference

## 1. Separation of Deterministic Logic vs AI (SRS §22)
- **Deterministic Engine**: All financial calculations (`NUMERIC(18,2)`), partial payment allocations, arrears, auditable `ReversalAdjustment` entries, non-overlapping tenancy enforcement, comparable property selection, IQR statistical outlier trimming, weighted median benchmark calculation, and $D = \frac{A - B}{B} \times 100$ classification (`Low`, `Moderate`, `High`, `VeryHigh`, `InsufficientData`) execute purely in deterministic C# domain services.
- **Grounded AI Orchestration**: `GroundedAIOrchestrator` sanitises untrusted external listing descriptions against prompt injection, invokes only server-authorised tools (`get_property_summary`, `get_rental_benchmark`, `compare_property_listings`, `explain_agreement_clause`, etc.), logs token/cost telemetry in `ai.AIUsageRecords`, and never invents benchmarks or overrides deterministic results.

## 2. Multi-Schema PostgreSQL (14–18 Compatible) & Defence-in-Depth Multi-Tenancy
- 18 logical domain schemas (`identity`, `organisation`, `property`, `tenancy`, `agreement`, `finance`, `maintenance`, `communication`, `marketplace`, `house_hunting`, `discovery`, `valuation`, `subscription`, `ai`, `notification`, `audit`, `storage`, `lookup`) plus `hangfire`.
- Primary multi-tenant authorisation is enforced deterministically in C# via `OrgAccessGuard.RequireOrgMembershipAsync`, complemented by parameterised transaction-local session context (`app.current_organisation_id` & `app.is_platform_admin`) set by `RlsSessionCommandInterceptor`.
- `finance.FinancialTransactions` is strictly append-only; EF Core throws if any code attempts to mutate or delete historical ledger rows.
