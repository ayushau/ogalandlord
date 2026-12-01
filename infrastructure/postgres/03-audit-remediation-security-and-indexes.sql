-- =============================================================================
-- OgaLandLord v2.0 — Comprehensive Security, RLS & Performance Index Migration
-- =============================================================================
-- Safe, idempotent DDL for PostgreSQL 17/18 production & staging deployments.

-- 1. Identity & OTP Security Hardening Columns
ALTER TABLE identity."Users" ADD COLUMN IF NOT EXISTS "VerificationFailedAttempts" integer NOT NULL DEFAULT 0;

-- 2. Deduplicate any concurrent Unpaid recurring TenancyBills before adding partial unique index
DELETE FROM finance."TenancyBills" a
USING finance."TenancyBills" b
WHERE a."Id" > b."Id"
  AND a."UnitBillId" IS NOT NULL
  AND a."TenancyId" = b."TenancyId"
  AND a."UnitBillId" = b."UnitBillId"
  AND a."DueDateUtc" = b."DueDateUtc"
  AND a."Status" = 'Unpaid'
  AND b."Status" = 'Unpaid';

-- 3. High-Traffic Composite & Unique Indexes (Validated Against Query Plans)
CREATE INDEX IF NOT EXISTS "IX_UserSessions_UserId_IsRevoked_ExpiresAtUtc"
    ON identity."UserSessions" ("UserId", "IsRevoked", "ExpiresAtUtc");

CREATE INDEX IF NOT EXISTS "IX_UserRoleAssignments_UserId"
    ON identity."UserRoleAssignments" ("UserId");

CREATE INDEX IF NOT EXISTS "IX_UserOrgMemberships_UserId_IsActive_OrgId"
    ON identity."UserOrganisationMemberships" ("UserId", "IsActive", "OrganisationId");

CREATE INDEX IF NOT EXISTS "IX_OrganisationStaff_TokenHash"
    ON organisation."OrganisationStaff" ("TokenHash");

CREATE INDEX IF NOT EXISTS "IX_Units_OrganisationId_IsDeleted"
    ON property."Units" ("OrganisationId", "IsDeleted");

CREATE INDEX IF NOT EXISTS "IX_PropertyImages_OrgId_UnitId_SortOrder"
    ON property."PropertyImages" ("OrganisationId", "UnitId", "SortOrder");

CREATE UNIQUE INDEX IF NOT EXISTS "UX_TenancyBills_Tenancy_UnitBill_DueDate"
    ON finance."TenancyBills" ("TenancyId", "UnitBillId", "DueDateUtc")
    WHERE "UnitBillId" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "IX_Conversations_OrgId_LastMessageAtUtc"
    ON communication."Conversations" ("OrganisationId", "LastMessageAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_ConversationMembers_UserId_IsBlocked_ConvId"
    ON communication."ConversationMembers" ("UserId", "IsBlocked", "ConversationId");

CREATE INDEX IF NOT EXISTS "IX_Messages_ConversationId_CreatedAtUtc"
    ON communication."Messages" ("ConversationId", "CreatedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_Announcements_OrganisationId_CreatedAtUtc"
    ON communication."Announcements" ("OrganisationId", "CreatedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_Notifications_UserId_DeduplicationKey"
    ON notification."Notifications" ("UserId", "DeduplicationKey")
    WHERE "DeduplicationKey" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "IX_AuditLogs_OrganisationId_CreatedAtUtc"
    ON audit."AuditLogs" ("OrganisationId", "CreatedAtUtc" DESC);

CREATE INDEX IF NOT EXISTS "IX_AuditLogs_Action_EntityId"
    ON audit."AuditLogs" ("Action", "EntityId");

CREATE INDEX IF NOT EXISTS "IX_StoredFiles_ObjectKey"
    ON storage."Files" ("ObjectKey");

CREATE INDEX IF NOT EXISTS "IX_StoredFiles_Org_Uploader_Status"
    ON storage."Files" ("OrganisationId", "UploadedByUserId", "Status");

CREATE INDEX IF NOT EXISTS "IX_StoredFiles_Status_CreatedAtUtc"
    ON storage."Files" ("Status", "CreatedAtUtc")
    WHERE "Status" = 'PendingUpload';

CREATE INDEX IF NOT EXISTS "IX_OutboxMessages_Pending_CreatedAtUtc"
    ON audit."OutboxMessages" ("CreatedAtUtc")
    WHERE "ProcessedAtUtc" IS NULL AND "Attempts" < 5;

-- 4. Defense-in-Depth PostgreSQL Row-Level Security (RLS) Policy Helper & Policies
-- Enforces strict database-layer tenant write/read isolation whenever a verified organisation
-- context (`app.current_organisation_id`) is active in the transaction, while preserving
-- platform admin operations and multi-org tenant/public read queries.
CREATE OR REPLACE FUNCTION organisation.rls_enforces_verified_org(record_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT
        COALESCE(current_setting('app.is_platform_admin', true), 'false') = 'true'
        OR COALESCE(current_setting('app.current_organisation_id', true), '') = ''
        OR record_org_id IS NULL
        OR record_org_id::text = current_setting('app.current_organisation_id', true);
$$;

DO $$
DECLARE
    tbl record;
BEGIN
    FOR tbl IN
        SELECT schemaname, tablename
        FROM pg_tables
        WHERE (schemaname, tablename) IN (
            ('property', 'Properties'),
            ('property', 'Units'),
            ('property', 'PropertyImages'),
            ('tenancy', 'Tenants'),
            ('tenancy', 'Tenancies'),
            ('tenancy', 'TenancyDocuments'),
            ('finance', 'RentObligations'),
            ('finance', 'TenancyBills'),
            ('finance', 'Payments'),
            ('finance', 'FinancialTransactions'),
            ('finance', 'Receipts'),
            ('finance', 'Expenses'),
            ('maintenance', 'MaintenanceRequests'),
            ('communication', 'Conversations'),
            ('communication', 'Announcements')
        )
    LOOP
        EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY;', tbl.schemaname, tbl.tablename);
        EXECUTE format('DROP POLICY IF EXISTS ogl_verified_org_isolation ON %I.%I;', tbl.schemaname, tbl.tablename);
        EXECUTE format(
            'CREATE POLICY ogl_verified_org_isolation ON %I.%I USING (organisation.rls_enforces_verified_org("OrganisationId")) WITH CHECK (organisation.rls_enforces_verified_org("OrganisationId"));',
            tbl.schemaname, tbl.tablename
        );
    END LOOP;
END
$$;
