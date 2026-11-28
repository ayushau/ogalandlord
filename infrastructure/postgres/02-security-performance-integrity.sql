-- OgaLandLord Controlled Idempotent Migration: 02-security-performance-integrity.sql
-- Purpose:
--   1. Add brute-force lockout & reset-attempt columns on identity.Users.
--   2. Create missing composite B-tree, functional LOWER(Email), and pg_trgm GIN search indexes.
--   3. Add orphan-verified foreign key constraints on core relational tables without dropping or mutating historical records.

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Account Lockout & Password Reset Attempt Columns
ALTER TABLE identity."Users" ADD COLUMN IF NOT EXISTS "FailedLoginAttempts" integer NOT NULL DEFAULT 0;
ALTER TABLE identity."Users" ADD COLUMN IF NOT EXISTS "LockedOutUntilUtc" timestamp with time zone NULL;
ALTER TABLE identity."Users" ADD COLUMN IF NOT EXISTS "PasswordResetFailedAttempts" integer NOT NULL DEFAULT 0;

-- 2. Missing Performance & Composite Indexes (Verified from pg_stat_user_tables seq_scan telemetry)
CREATE INDEX IF NOT EXISTS "IX_Users_Email_Lower"
    ON identity."Users" (LOWER("Email"));

CREATE INDEX IF NOT EXISTS "IX_OrganisationSubscriptions_Org_Status_Expires"
    ON organisation."OrganisationSubscriptions" ("OrganisationId", "Status", "ExpiresAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_SubscriptionPurchases_PaymentReference"
    ON subscription."SubscriptionPurchases" ("PaymentReference");

CREATE INDEX IF NOT EXISTS "IX_SubscriptionPlans_Active_Audience_Sort"
    ON subscription."SubscriptionPlans" ("IsActive", "Audience", "SortOrder");

CREATE INDEX IF NOT EXISTS "IX_Tenancies_Org_Status_EndDate"
    ON tenancy."Tenancies" ("OrganisationId", "Status", "EndDateUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_Tenants_UserId"
    ON tenancy."Tenants" ("UserId")
    WHERE "UserId" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "IX_TenantInvitations_Org_DraftTenancy"
    ON tenancy."TenantInvitations" ("OrganisationId", "DraftTenancyId");

CREATE INDEX IF NOT EXISTS "IX_Agreements_Org_Tenancy"
    ON agreement."Agreements" ("OrganisationId", "TenancyId");

CREATE INDEX IF NOT EXISTS "IX_Payments_Org_Status_PaidAt"
    ON finance."Payments" ("OrganisationId", "Status", "PaidAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_Payments_PayerUserId"
    ON finance."Payments" ("PayerUserId");

CREATE INDEX IF NOT EXISTS "IX_RentObligations_TenancyId"
    ON finance."RentObligations" ("TenancyId");

CREATE INDEX IF NOT EXISTS "IX_Expenses_Org_IncurredDate"
    ON finance."Expenses" ("OrganisationId", "IncurredDateUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_MaintenanceRequests_Org_Status_Created"
    ON maintenance."MaintenanceRequests" ("OrganisationId", "Status", "CreatedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_MaintenanceRequests_TenancyId"
    ON maintenance."MaintenanceRequests" ("TenancyId");

CREATE INDEX IF NOT EXISTS "IX_PropertyListings_Status_PublishedAt"
    ON marketplace."PropertyListings" ("Status", "PublishedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_PropertyListings_Org_Status"
    ON marketplace."PropertyListings" ("OrganisationId", "Status");

CREATE INDEX IF NOT EXISTS "IX_PropertyListings_Search_Trgm"
    ON marketplace."PropertyListings"
    USING gin ((COALESCE("Title", '') || ' ' || COALESCE("Neighbourhood", '') || ' ' || COALESCE("CityOrLga", '') || ' ' || COALESCE("EstateName", '')) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "IX_ExternalListings_Active_State_Retrieved"
    ON discovery."ExternalListings" ("IsActive", "State", "RetrievedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_HouseHuntingEntitlements_User_Active_Expires"
    ON house_hunting."HouseHuntingEntitlements" ("UserId", "IsActive", "ExpiresAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_AIRequests_Org_CreatedAt"
    ON ai."AIRequests" ("OrganisationId", "CreatedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_AIRequests_User_CreatedAt"
    ON ai."AIRequests" ("UserId", "CreatedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_AIUsageRecords_AIRequestId"
    ON ai."AIUsageRecords" ("AIRequestId");

CREATE INDEX IF NOT EXISTS "IX_AuditLogs_Org_CreatedAt"
    ON audit."AuditLogs" ("OrganisationId", "CreatedAtUtc" DESC);

-- 3. Controlled, Orphan-Checked Foreign Key Constraints
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_Tenancies_Properties_PropertyId')
       AND NOT EXISTS (SELECT 1 FROM tenancy."Tenancies" t LEFT JOIN property."Properties" p ON p."Id" = t."PropertyId" WHERE p."Id" IS NULL) THEN
        ALTER TABLE tenancy."Tenancies"
            ADD CONSTRAINT "FK_Tenancies_Properties_PropertyId"
            FOREIGN KEY ("PropertyId") REFERENCES property."Properties" ("Id") ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_Tenancies_Units_UnitId')
       AND NOT EXISTS (SELECT 1 FROM tenancy."Tenancies" t LEFT JOIN property."Units" u ON u."Id" = t."UnitId" WHERE u."Id" IS NULL) THEN
        ALTER TABLE tenancy."Tenancies"
            ADD CONSTRAINT "FK_Tenancies_Units_UnitId"
            FOREIGN KEY ("UnitId") REFERENCES property."Units" ("Id") ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_Tenancies_Organisations_OrganisationId')
       AND NOT EXISTS (SELECT 1 FROM tenancy."Tenancies" t LEFT JOIN organisation."Organisations" o ON o."Id" = t."OrganisationId" WHERE o."Id" IS NULL) THEN
        ALTER TABLE tenancy."Tenancies"
            ADD CONSTRAINT "FK_Tenancies_Organisations_OrganisationId"
            FOREIGN KEY ("OrganisationId") REFERENCES organisation."Organisations" ("Id") ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_Agreements_Tenancies_TenancyId')
       AND NOT EXISTS (SELECT 1 FROM agreement."Agreements" a LEFT JOIN tenancy."Tenancies" t ON t."Id" = a."TenancyId" WHERE t."Id" IS NULL) THEN
        ALTER TABLE agreement."Agreements"
            ADD CONSTRAINT "FK_Agreements_Tenancies_TenancyId"
            FOREIGN KEY ("TenancyId") REFERENCES tenancy."Tenancies" ("Id") ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_RentObligations_Tenancies_TenancyId')
       AND NOT EXISTS (SELECT 1 FROM finance."RentObligations" ro LEFT JOIN tenancy."Tenancies" t ON t."Id" = ro."TenancyId" WHERE t."Id" IS NULL) THEN
        ALTER TABLE finance."RentObligations"
            ADD CONSTRAINT "FK_RentObligations_Tenancies_TenancyId"
            FOREIGN KEY ("TenancyId") REFERENCES tenancy."Tenancies" ("Id") ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_MaintenanceRequests_Tenancies_TenancyId')
       AND NOT EXISTS (SELECT 1 FROM maintenance."MaintenanceRequests" m LEFT JOIN tenancy."Tenancies" t ON t."Id" = m."TenancyId" WHERE t."Id" IS NULL) THEN
        ALTER TABLE maintenance."MaintenanceRequests"
            ADD CONSTRAINT "FK_MaintenanceRequests_Tenancies_TenancyId"
            FOREIGN KEY ("TenancyId") REFERENCES tenancy."Tenancies" ("Id") ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_OrganisationSubscriptions_Organisations_OrganisationId')
       AND NOT EXISTS (SELECT 1 FROM organisation."OrganisationSubscriptions" os LEFT JOIN organisation."Organisations" o ON o."Id" = os."OrganisationId" WHERE o."Id" IS NULL) THEN
        ALTER TABLE organisation."OrganisationSubscriptions"
            ADD CONSTRAINT "FK_OrganisationSubscriptions_Organisations_OrganisationId"
            FOREIGN KEY ("OrganisationId") REFERENCES organisation."Organisations" ("Id") ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_AIUsageRecords_AIRequests_AIRequestId')
       AND NOT EXISTS (SELECT 1 FROM ai."AIUsageRecords" u LEFT JOIN ai."AIRequests" r ON r."Id" = u."AIRequestId" WHERE r."Id" IS NULL) THEN
        ALTER TABLE ai."AIUsageRecords"
            ADD CONSTRAINT "FK_AIUsageRecords_AIRequests_AIRequestId"
            FOREIGN KEY ("AIRequestId") REFERENCES ai."AIRequests" ("Id") ON DELETE CASCADE;
    END IF;
END
$$;

COMMIT;
