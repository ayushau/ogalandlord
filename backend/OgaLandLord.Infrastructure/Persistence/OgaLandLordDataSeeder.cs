using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Agreements;
using OgaLandLord.Domain.Modules.AI;
using OgaLandLord.Domain.Modules.Communications;
using OgaLandLord.Domain.Modules.Discovery;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.HouseHunting;
using OgaLandLord.Domain.Modules.Identity;
using OgaLandLord.Domain.Modules.Maintenance;
using OgaLandLord.Domain.Modules.Marketplace;
using OgaLandLord.Domain.Modules.Organisations;
using OgaLandLord.Domain.Modules.Properties;
using OgaLandLord.Domain.Modules.Subscriptions;
using OgaLandLord.Domain.Modules.Tenancies;
using OgaLandLord.Domain.Modules.Valuation;

namespace OgaLandLord.Infrastructure.Persistence;

public static class OgaLandLordDataSeeder
{
    public static async Task InitialiseAndSeedAsync(
        OgaLandLordDbContext db,
        IPasswordHasher hasher,
        DeterministicValuationEngine valuationEngine,
        CancellationToken ct = default,
        bool seedDemoPersonas = true,
        string? bootstrapAdminEmail = null,
        string? bootstrapAdminPassword = null)
    {
        bool isPostgres = db.Database.ProviderName?.Contains("Npgsql", StringComparison.OrdinalIgnoreCase) == true;

        if (isPostgres)
        {
            await db.Database.ExecuteSqlRawAsync(@"
                CREATE EXTENSION IF NOT EXISTS ""uuid-ossp"";
                CREATE EXTENSION IF NOT EXISTS ""pg_trgm"";
                CREATE EXTENSION IF NOT EXISTS ""btree_gist"";
                CREATE EXTENSION IF NOT EXISTS ""cube"";
                CREATE EXTENSION IF NOT EXISTS ""earthdistance"";
                CREATE SCHEMA IF NOT EXISTS identity;
                CREATE SCHEMA IF NOT EXISTS organisation;
                CREATE SCHEMA IF NOT EXISTS property;
                CREATE SCHEMA IF NOT EXISTS tenancy;
                CREATE SCHEMA IF NOT EXISTS agreement;
                CREATE SCHEMA IF NOT EXISTS finance;
                CREATE SCHEMA IF NOT EXISTS maintenance;
                CREATE SCHEMA IF NOT EXISTS communication;
                CREATE SCHEMA IF NOT EXISTS marketplace;
                CREATE SCHEMA IF NOT EXISTS house_hunting;
                CREATE SCHEMA IF NOT EXISTS discovery;
                CREATE SCHEMA IF NOT EXISTS valuation;
                CREATE SCHEMA IF NOT EXISTS subscription;
                CREATE SCHEMA IF NOT EXISTS ai;
                CREATE SCHEMA IF NOT EXISTS notification;
                CREATE SCHEMA IF NOT EXISTS audit;
                CREATE SCHEMA IF NOT EXISTS storage;
                CREATE SCHEMA IF NOT EXISTS lookup;
                CREATE SCHEMA IF NOT EXISTS hangfire;
            ", ct);
        }

        await MigrationRunner.MigrateWithBaselineAsync(db, ct);

        if (isPostgres)
        {
            // Geospatial GiST indexes using PostgreSQL cube/earthdistance (and PostGIS automatically if installed)
            await db.Database.ExecuteSqlRawAsync(@"
                CREATE INDEX IF NOT EXISTS ix_properties_geospatial_gist
                    ON property.""Properties"" USING gist (ll_to_earth(""Latitude"", ""Longitude""))
                    WHERE ""Latitude"" IS NOT NULL AND ""Longitude"" IS NOT NULL;

                CREATE INDEX IF NOT EXISTS ix_listings_geospatial_gist
                    ON marketplace.""PropertyListings"" USING gist (ll_to_earth(""Latitude"", ""Longitude""))
                    WHERE ""Latitude"" IS NOT NULL AND ""Longitude"" IS NOT NULL;

                CREATE INDEX IF NOT EXISTS ix_external_listings_geospatial_gist
                    ON discovery.""ExternalListings"" USING gist (ll_to_earth(""Latitude"", ""Longitude""))
                    WHERE ""Latitude"" IS NOT NULL AND ""Longitude"" IS NOT NULL;

                CREATE TABLE IF NOT EXISTS identity.""RegistrationOtpChallenges"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""Email"" text NOT NULL,
                    ""PhoneNumber"" text NOT NULL,
                    ""FirstName"" text NOT NULL,
                    ""LastName"" text NOT NULL,
                    ""InitialRole"" integer NOT NULL DEFAULT 3,
                    ""OrganisationName"" text NULL,
                    ""OtpCodeHash"" text NOT NULL,
                    ""ExpiresAtUtc"" timestamp with time zone NOT NULL,
                    ""FailedAttempts"" integer NOT NULL DEFAULT 0,
                    ""IsVerified"" boolean NOT NULL DEFAULT false,
                    ""VerifiedAtUtc"" timestamp with time zone NULL,
                    ""VerificationTokenHash"" text NULL,
                    ""IsConsumed"" boolean NOT NULL DEFAULT false,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_RegistrationOtpChallenges_Email"" ON identity.""RegistrationOtpChallenges""(""Email"");

                ALTER TABLE property.""Properties"" ADD COLUMN IF NOT EXISTS ""PropertyTypeLabel"" text NULL;
                ALTER TABLE property.""Properties"" ADD COLUMN IF NOT EXISTS ""ConditionLabel"" text NULL;

                ALTER TABLE identity.""Users"" ADD COLUMN IF NOT EXISTS ""FailedLoginAttempts"" integer NOT NULL DEFAULT 0;
                ALTER TABLE identity.""Users"" ADD COLUMN IF NOT EXISTS ""LockedOutUntilUtc"" timestamp with time zone NULL;
                ALTER TABLE identity.""Users"" ADD COLUMN IF NOT EXISTS ""PasswordResetFailedAttempts"" integer NOT NULL DEFAULT 0;
                CREATE INDEX IF NOT EXISTS ""IX_Users_Email_Lower"" ON identity.""Users"" (LOWER(""Email""));
                CREATE INDEX IF NOT EXISTS ""IX_OrganisationSubscriptions_Org_Status_Expires"" ON organisation.""OrganisationSubscriptions"" (""OrganisationId"", ""Status"", ""ExpiresAtUtc"" DESC);
                CREATE INDEX IF NOT EXISTS ""IX_PropertyListings_Status_PublishedAt"" ON marketplace.""PropertyListings"" (""Status"", ""PublishedAtUtc"" DESC);
                CREATE INDEX IF NOT EXISTS ""IX_HouseHuntingEntitlements_User_Active_Expires"" ON house_hunting.""HouseHuntingEntitlements"" (""UserId"", ""IsActive"", ""ExpiresAtUtc"" DESC);

                ALTER TABLE subscription.""SubscriptionPlans"" ADD COLUMN IF NOT EXISTS ""Audience"" text NOT NULL DEFAULT 'Landlord';
                ALTER TABLE subscription.""SubscriptionPlans"" ADD COLUMN IF NOT EXISTS ""IsFreemium"" boolean NOT NULL DEFAULT false;
                ALTER TABLE subscription.""SubscriptionPlans"" ADD COLUMN IF NOT EXISTS ""FeaturesJson"" text NOT NULL DEFAULT '[]';
                ALTER TABLE subscription.""SubscriptionPlans"" ADD COLUMN IF NOT EXISTS ""SortOrder"" integer NOT NULL DEFAULT 10;
                ALTER TABLE subscription.""SubscriptionPlans"" ADD COLUMN IF NOT EXISTS ""ValidityDays"" integer NOT NULL DEFAULT 365;
                ALTER TABLE subscription.""SubscriptionPlans"" ADD COLUMN IF NOT EXISTS ""IncludedActiveRequests"" integer NOT NULL DEFAULT 2;

                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""UnitTypeLabel"" text NULL;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""ConditionLabel"" text NULL;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""FurnishingLabel"" text NULL;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""LegalFeeAmount"" numeric(18,2) NOT NULL DEFAULT 0;

                ALTER TABLE tenancy.""Tenants"" ADD COLUMN IF NOT EXISTS ""IsEnabled"" boolean NOT NULL DEFAULT true;

                ALTER TABLE communication.""Conversations"" ADD COLUMN IF NOT EXISTS ""UnansweredEmailSent"" boolean NOT NULL DEFAULT false;
                ALTER TABLE communication.""Conversations"" ADD COLUMN IF NOT EXISTS ""UnansweredEmailSentAtUtc"" timestamp with time zone NULL;

                CREATE TABLE IF NOT EXISTS finance.""TenancyBills"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""OrganisationId"" uuid NOT NULL,
                    ""TenancyId"" uuid NOT NULL REFERENCES tenancy.""Tenancies""(""Id"") ON DELETE CASCADE,
                    ""PropertyId"" uuid NOT NULL,
                    ""UnitId"" uuid NOT NULL,
                    ""TenantId"" uuid NOT NULL,
                    ""UnitBillId"" uuid NULL,
                    ""Title"" text NOT NULL DEFAULT '',
                    ""Category"" text NOT NULL DEFAULT 'ServiceCharge',
                    ""BillingCycle"" text NOT NULL DEFAULT 'Monthly',
                    ""PeriodLabel"" text NOT NULL DEFAULT '',
                    ""Amount"" numeric(18,2) NOT NULL DEFAULT 0,
                    ""Currency"" text NOT NULL DEFAULT 'NGN',
                    ""DueDateUtc"" timestamp with time zone NOT NULL,
                    ""Status"" text NOT NULL DEFAULT 'Unpaid',
                    ""SubmissionBatchId"" uuid NULL,
                    ""ReceiptStoredFileId"" uuid NULL,
                    ""ReceiptObjectKey"" text NULL,
                    ""ReceiptFileName"" text NULL,
                    ""ReceiptContentType"" text NULL,
                    ""TenantPaymentNote"" text NULL,
                    ""MarkedPaidByTenantAtUtc"" timestamp with time zone NULL,
                    ""MarkedPaidByUserId"" uuid NULL,
                    ""ConfirmedAtUtc"" timestamp with time zone NULL,
                    ""ConfirmedByUserId"" uuid NULL,
                    ""ConfirmationNote"" text NULL,
                    ""PaidInitiatedByLandlord"" boolean NOT NULL DEFAULT false,
                    ""DisputeComment"" text NULL,
                    ""DisputedAtUtc"" timestamp with time zone NULL,
                    ""DisputedByUserId"" uuid NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_TenancyBills_OrganisationId_Status_DueDateUtc""
                    ON finance.""TenancyBills""(""OrganisationId"", ""Status"", ""DueDateUtc"");
                CREATE INDEX IF NOT EXISTS ""IX_TenancyBills_TenancyId_DueDateUtc""
                    ON finance.""TenancyBills""(""TenancyId"", ""DueDateUtc"");

                CREATE TABLE IF NOT EXISTS tenancy.""TenancyDocuments"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""OrganisationId"" uuid NOT NULL,
                    ""TenancyId"" uuid NOT NULL REFERENCES tenancy.""Tenancies""(""Id"") ON DELETE CASCADE,
                    ""PropertyId"" uuid NOT NULL,
                    ""UnitId"" uuid NOT NULL,
                    ""TenantId"" uuid NOT NULL,
                    ""StoredFileId"" uuid NOT NULL,
                    ""Title"" text NOT NULL DEFAULT '',
                    ""DocumentCategory"" text NOT NULL DEFAULT 'OtherTenancyDocument',
                    ""OriginalFileName"" text NOT NULL DEFAULT '',
                    ""ContentType"" text NOT NULL DEFAULT 'application/octet-stream',
                    ""SizeBytes"" bigint NOT NULL DEFAULT 0,
                    ""ObjectKey"" text NOT NULL DEFAULT '',
                    ""Notes"" text NULL,
                    ""IsSharedWithTenant"" boolean NOT NULL DEFAULT true,
                    ""UploadedByUserId"" uuid NOT NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_TenancyDocuments_OrganisationId_TenancyId""
                    ON tenancy.""TenancyDocuments""(""OrganisationId"", ""TenancyId"");

                ALTER TABLE ai.""AIModels"" ALTER COLUMN ""InputCostPer1kTokensUsd"" TYPE numeric(18,6);
                ALTER TABLE ai.""AIModels"" ALTER COLUMN ""OutputCostPer1kTokensUsd"" TYPE numeric(18,6);
                UPDATE ai.""AIModels""
                   SET ""InputCostPer1kTokensUsd"" = 0.000150, ""OutputCostPer1kTokensUsd"" = 0.000600
                 WHERE LOWER(""ModelName"") LIKE 'gpt-4o-mini%' AND ""InputCostPer1kTokensUsd"" = 0;
                UPDATE ai.""AIModels""
                   SET ""InputCostPer1kTokensUsd"" = 0.000050, ""OutputCostPer1kTokensUsd"" = 0.000400
                 WHERE LOWER(""ModelName"") LIKE 'gpt-5-nano%' AND ""InputCostPer1kTokensUsd"" = 0;

                ALTER TABLE ai.""AIRequests"" ADD COLUMN IF NOT EXISTS ""RequestorType"" text NOT NULL DEFAULT 'Tenant';
                ALTER TABLE ai.""AIRequests"" ADD COLUMN IF NOT EXISTS ""RequestorName"" text NOT NULL DEFAULT '';
                ALTER TABLE ai.""AIRequests"" ADD COLUMN IF NOT EXISTS ""RequestorEmail"" text NOT NULL DEFAULT '';
                ALTER TABLE ai.""AIRequests"" ADD COLUMN IF NOT EXISTS ""OrganisationName"" text NULL;

                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""RequestorType"" text NOT NULL DEFAULT 'Tenant';
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""ModelUsed"" text NOT NULL DEFAULT '';
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""WeightedTokens"" integer NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""CreditsUsed"" numeric(18,4) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""CreditsBalanceAfter"" numeric(18,4) NULL;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""PricePerCreditNgn"" numeric(18,2) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""ProfitMarginPercent"" numeric(18,2) NOT NULL DEFAULT 500.00;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""ChargedAmountNgn"" numeric(18,4) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""ChargedAmountUsd"" numeric(18,6) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""InputCostPer1kTokensUsd"" numeric(18,6) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""OutputCostPer1kTokensUsd"" numeric(18,6) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""EstimatedCostUsd"" numeric(18,6) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""UsdToNgnRate"" numeric(18,2) NOT NULL DEFAULT 1600;
                ALTER TABLE ai.""AIUsageRecords"" ALTER COLUMN ""EstimatedCostNgn"" TYPE numeric(18,4);
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""ProfitNgn"" numeric(18,4) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""AIUsageRecords"" ADD COLUMN IF NOT EXISTS ""ProfitUsd"" numeric(18,6) NOT NULL DEFAULT 0;

                CREATE TABLE IF NOT EXISTS ai.""TenantAiCreditWallets"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""UserId"" uuid NOT NULL UNIQUE,
                    ""BalanceCredits"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""TotalCreditsPurchased"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""TotalCreditsUsed"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""TotalAmountSpentNgn"" numeric(18,2) NOT NULL DEFAULT 0,
                    ""LastTopUpAtUtc"" timestamp with time zone NULL,
                    ""LastUsedAtUtc"" timestamp with time zone NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ai.""TenantAiCreditPurchases"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""UserId"" uuid NOT NULL,
                    ""PaymentId"" uuid NULL,
                    ""PaymentReference"" text NOT NULL UNIQUE,
                    ""CreditsPurchased"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""PricePerCreditNgn"" numeric(18,2) NOT NULL DEFAULT 50.00,
                    ""AmountPaidNgn"" numeric(18,2) NOT NULL DEFAULT 0,
                    ""Currency"" text NOT NULL DEFAULT 'NGN',
                    ""PaymentStatus"" integer NOT NULL DEFAULT 1,
                    ""VerifiedAtUtc"" timestamp with time zone NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ai.""TenantAiCreditTransactions"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""UserId"" uuid NOT NULL,
                    ""TransactionType"" text NOT NULL DEFAULT 'UsageDebit',
                    ""AIRequestId"" uuid NULL,
                    ""CreditPurchaseId"" uuid NULL,
                    ""PromptTokens"" integer NOT NULL DEFAULT 0,
                    ""CompletionTokens"" integer NOT NULL DEFAULT 0,
                    ""WeightedTokens"" integer NOT NULL DEFAULT 0,
                    ""CreditsDelta"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""BalanceBefore"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""BalanceAfter"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""PricePerCreditNgn"" numeric(18,2) NOT NULL DEFAULT 50.00,
                    ""ChargedAmountNgn"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""ProviderCostNgn"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""ProfitNgn"" numeric(18,4) NOT NULL DEFAULT 0,
                    ""Description"" text NOT NULL DEFAULT '',
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );

                CREATE TABLE IF NOT EXISTS lookup.""NigeriaStates"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""Code"" text NOT NULL,
                    ""Name"" text NOT NULL,
                    ""CapitalCity"" text NOT NULL DEFAULT '',
                    ""GeopoliticalZone"" text NOT NULL DEFAULT '',
                    ""SortOrder"" integer NOT NULL DEFAULT 1,
                    ""IsActive"" boolean NOT NULL DEFAULT true,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_NigeriaStates_Code"" ON lookup.""NigeriaStates""(""Code"");
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_NigeriaStates_Name"" ON lookup.""NigeriaStates""(""Name"");

                CREATE TABLE IF NOT EXISTS lookup.""NigeriaLgas"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""StateId"" uuid NOT NULL REFERENCES lookup.""NigeriaStates""(""Id"") ON DELETE CASCADE,
                    ""StateCode"" text NOT NULL DEFAULT '',
                    ""StateName"" text NOT NULL DEFAULT '',
                    ""Name"" text NOT NULL,
                    ""SortOrder"" integer NOT NULL DEFAULT 1,
                    ""IsActive"" boolean NOT NULL DEFAULT true,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_NigeriaLgas_StateId_Name"" ON lookup.""NigeriaLgas""(""StateId"", ""Name"");

                CREATE TABLE IF NOT EXISTS lookup.""NigeriaNeighbourhoods"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""StateId"" uuid NOT NULL REFERENCES lookup.""NigeriaStates""(""Id"") ON DELETE CASCADE,
                    ""StateCode"" text NOT NULL DEFAULT '',
                    ""StateName"" text NOT NULL DEFAULT '',
                    ""Name"" text NOT NULL,
                    ""CityOrAxis"" text NULL,
                    ""SearchAliases"" text NULL,
                    ""SortOrder"" integer NOT NULL DEFAULT 10,
                    ""IsSystemSeeded"" boolean NOT NULL DEFAULT false,
                    ""IsActive"" boolean NOT NULL DEFAULT true,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_NigeriaNeighbourhoods_StateId_Name"" ON lookup.""NigeriaNeighbourhoods""(""StateId"", ""Name"");

                CREATE TABLE IF NOT EXISTS lookup.""LookupItems"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""Category"" text NOT NULL,
                    ""Code"" text NOT NULL,
                    ""Label"" text NOT NULL,
                    ""Description"" text NULL,
                    ""SystemEnumValue"" text NULL,
                    ""SortOrder"" integer NOT NULL DEFAULT 1,
                    ""IsSystemSeeded"" boolean NOT NULL DEFAULT false,
                    ""IsActive"" boolean NOT NULL DEFAULT true,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ""IX_LookupItems_Category_Code"" ON lookup.""LookupItems""(""Category"", ""Code"");

                CREATE TABLE IF NOT EXISTS lookup.""PlatformRuntimeSettings"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""EnvironmentMode"" text NOT NULL DEFAULT 'Development',
                    ""ActivePaymentProvider"" text NOT NULL DEFAULT 'Paystack',
                    ""PaystackLivePublicKey"" text NULL,
                    ""PaystackLiveSecretKey"" text NULL,
                    ""FlutterwaveLivePublicKey"" text NULL,
                    ""FlutterwaveLiveSecretKey"" text NULL,
                    ""FlutterwaveLiveWebhookHash"" text NULL,
                    ""PaymentCallbackUrl"" text NULL,
                    ""ActiveAiProvider"" text NOT NULL DEFAULT 'OpenAI',
                    ""ActiveAiModel"" text NOT NULL DEFAULT 'gpt-4o-mini',
                    ""LandlordAiProvider"" text NOT NULL DEFAULT 'OpenAI',
                    ""LandlordAiModel"" text NOT NULL DEFAULT 'gpt-5-nano',
                    ""UsdToNgnExchangeRate"" numeric(18,2) NOT NULL DEFAULT 1600.00,
                    ""ExchangeRateSource"" text NOT NULL DEFAULT 'OANDA',
                    ""OandaDailyBid"" numeric(18,4) NULL,
                    ""OandaDailyAsk"" numeric(18,4) NULL,
                    ""OandaRateDate"" text NULL,
                    ""ExchangeRateLastSyncedAtUtc"" timestamp with time zone NULL,
                    ""UpdatedByUserId"" uuid NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""ActiveAiProvider"" text NOT NULL DEFAULT 'OpenAI';
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""ActiveAiModel"" text NOT NULL DEFAULT 'gpt-4o-mini';
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""LandlordAiProvider"" text NOT NULL DEFAULT 'OpenAI';
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""LandlordAiModel"" text NOT NULL DEFAULT 'gpt-5-nano';
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""BrandSettingsJson"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""UsdToNgnExchangeRate"" numeric(18,2) NOT NULL DEFAULT 1600.00;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""ExchangeRateSource"" text NOT NULL DEFAULT 'OANDA';
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""OandaDailyBid"" numeric(18,4) NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""OandaDailyAsk"" numeric(18,4) NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""OandaRateDate"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""ExchangeRateLastSyncedAtUtc"" timestamp with time zone NULL;
                ALTER TABLE ai.""TenantAiCreditTransactions"" ADD COLUMN IF NOT EXISTS ""ProfitMarginPercent"" numeric(18,2) NOT NULL DEFAULT 500.00;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""TenantPricePerCreditNgn"" numeric(18,2) NOT NULL DEFAULT 50.00;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""TenantMinCreditPurchase"" numeric(18,2) NOT NULL DEFAULT 10.00;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""TenantAiProfitMarginPercent"" numeric(18,2) NOT NULL DEFAULT 500.00;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""PaystackTestPublicKey"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""PaystackTestSecretKey"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""FlutterwaveTestPublicKey"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""FlutterwaveTestSecretKey"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""FlutterwaveTestWebhookHash"" text NULL;
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""AllowTestPaymentEntitlements"" boolean NOT NULL DEFAULT true;

                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""IdempotencyKey"" text NULL;
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""ApplicationMode"" text NOT NULL DEFAULT 'TEST';
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""ActualProviderMode"" text NOT NULL DEFAULT 'TEST';
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""IsFallbackToTest"" boolean NOT NULL DEFAULT false;
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""FallbackReason"" text NULL;
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""FulfilmentStatus"" text NOT NULL DEFAULT 'Pending';
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""FulfilledAtUtc"" timestamp with time zone NULL;
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""ClientPlatform"" text NOT NULL DEFAULT 'Web';
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""CheckoutUrl"" text NULL;
                ALTER TABLE finance.""Payments"" ADD COLUMN IF NOT EXISTS ""FailureReason"" text NULL;
                CREATE INDEX IF NOT EXISTS ""IX_Payments_PayerUserId_IdempotencyKey"" ON finance.""Payments""(""PayerUserId"", ""IdempotencyKey"") WHERE ""IdempotencyKey"" IS NOT NULL;

                ALTER TABLE finance.""PaymentReconciliations"" ADD COLUMN IF NOT EXISTS ""ActualProviderMode"" text NOT NULL DEFAULT 'TEST';

                ALTER TABLE organisation.""OrganisationSubscriptions"" ADD COLUMN IF NOT EXISTS ""IsTestEntitlement"" boolean NOT NULL DEFAULT false;
                ALTER TABLE organisation.""OrganisationSubscriptions"" ADD COLUMN IF NOT EXISTS ""SourcePaymentId"" uuid NULL;

                ALTER TABLE subscription.""SubscriptionPurchases"" ADD COLUMN IF NOT EXISTS ""ApplicationMode"" text NOT NULL DEFAULT 'TEST';
                ALTER TABLE subscription.""SubscriptionPurchases"" ADD COLUMN IF NOT EXISTS ""ActualProviderMode"" text NOT NULL DEFAULT 'TEST';
                ALTER TABLE subscription.""SubscriptionPurchases"" ADD COLUMN IF NOT EXISTS ""FallbackReason"" text NULL;

                ALTER TABLE ai.""TenantAiCreditWallets"" ADD COLUMN IF NOT EXISTS ""LiveBalanceCredits"" numeric(18,4) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""TenantAiCreditWallets"" ADD COLUMN IF NOT EXISTS ""TestBalanceCredits"" numeric(18,4) NOT NULL DEFAULT 0;
                ALTER TABLE ai.""TenantAiCreditWallets"" ADD COLUMN IF NOT EXISTS ""TotalLiveAmountSpentNgn"" numeric(18,2) NOT NULL DEFAULT 0;

                ALTER TABLE ai.""TenantAiCreditPurchases"" ADD COLUMN IF NOT EXISTS ""ApplicationMode"" text NOT NULL DEFAULT 'TEST';
                ALTER TABLE ai.""TenantAiCreditPurchases"" ADD COLUMN IF NOT EXISTS ""ActualProviderMode"" text NOT NULL DEFAULT 'TEST';
                ALTER TABLE ai.""TenantAiCreditPurchases"" ADD COLUMN IF NOT EXISTS ""IsTestEntitlement"" boolean NOT NULL DEFAULT false;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""AgencyFeeAmount"" numeric(18,2) NOT NULL DEFAULT 0;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""IsEnabled"" boolean NOT NULL DEFAULT true;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""IsMarkedVacant"" boolean NOT NULL DEFAULT false;
                ALTER TABLE property.""Units"" ADD COLUMN IF NOT EXISTS ""VacantDateUtc"" timestamp with time zone NULL;

                CREATE TABLE IF NOT EXISTS property.""UnitOtherCharges"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""OrganisationId"" uuid NOT NULL,
                    ""PropertyId"" uuid NOT NULL,
                    ""UnitId"" uuid NOT NULL REFERENCES property.""Units""(""Id"") ON DELETE CASCADE,
                    ""ChargeName"" text NOT NULL,
                    ""Amount"" numeric(18,2) NOT NULL DEFAULT 0,
                    ""IsRefundable"" boolean NOT NULL DEFAULT false,
                    ""Notes"" text NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_UnitOtherCharges_UnitId"" ON property.""UnitOtherCharges""(""UnitId"");

                CREATE TABLE IF NOT EXISTS property.""UnitBills"" (
                    ""Id"" uuid PRIMARY KEY,
                    ""OrganisationId"" uuid NOT NULL,
                    ""PropertyId"" uuid NOT NULL,
                    ""UnitId"" uuid NOT NULL REFERENCES property.""Units""(""Id"") ON DELETE CASCADE,
                    ""BillName"" text NOT NULL,
                    ""Category"" text NOT NULL,
                    ""Amount"" numeric(18,2) NOT NULL DEFAULT 0,
                    ""Cycle"" integer NOT NULL DEFAULT 1,
                    ""IsMandatory"" boolean NOT NULL DEFAULT true,
                    ""IsActive"" boolean NOT NULL DEFAULT true,
                    ""Notes"" text NULL,
                    ""CreatedAtUtc"" timestamp with time zone NOT NULL,
                    ""UpdatedAtUtc"" timestamp with time zone NOT NULL
                );
                CREATE INDEX IF NOT EXISTS ""IX_UnitBills_UnitId"" ON property.""UnitBills""(""UnitId"");

                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""PropertyRef"" text NOT NULL DEFAULT '';
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""LettingCategory"" text NOT NULL DEFAULT 'ResidentialRent';
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""PropertySubtype"" text NOT NULL DEFAULT 'Standard Flat / Apartment';
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""PlotSizeSqm"" numeric(18,2) NULL;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""FloorLevel"" text NULL;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""TotalFloorsInBuilding"" integer NULL;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""BoysQuartersRooms"" integer NOT NULL DEFAULT 0;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""ServiceChargeBreakdown"" text NULL;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""LegalFeeAmount"" numeric(18,2) NOT NULL DEFAULT 0;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""AgencyFeeAmount"" numeric(18,2) NOT NULL DEFAULT 0;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""TotalInitialPackage"" numeric(18,2) NOT NULL DEFAULT 0;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""MinimumTenancyMonths"" integer NOT NULL DEFAULT 12;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""IsServiced"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""IsNewlyBuilt"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasBoysQuarters"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""AllRoomsEnSuite"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""IsGatedEstate"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasPrepaidMeter"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasWaterTreatment"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasSolarInverter"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasFittedKitchen"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasPopCeiling"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasSwimmingPool"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasGym"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasElevator"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasCctv"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasBalcony"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""HasFibreInternet"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""IsTarredRoadAccess"" boolean NOT NULL DEFAULT true;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""IsPetFriendly"" boolean NOT NULL DEFAULT false;
                ALTER TABLE marketplace.""PropertyListings"" ADD COLUMN IF NOT EXISTS ""VideoTourUrl"" text NULL;

                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""LettingCategory"" text NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""PropertySubtype"" text NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""Keywords"" text NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""MinToilets"" integer NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""MinParkingSpaces"" integer NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""MinFloorAreaSqm"" numeric(18,2) NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""MaxTotalPackage"" numeric(18,2) NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""MaxServiceCharge"" numeric(18,2) NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""FloorLevelPreference"" text NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""AddedWithinDays"" integer NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""MarketedByPreference"" text NULL;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireServiced"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireFurnished"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireNewlyBuilt"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireBoysQuarters"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireAllRoomsEnSuite"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireGatedEstate"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequirePrepaidMeter"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireWaterTreatment"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireSolarInverter"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireFittedKitchen"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireSwimmingPool"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireGym"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireElevator"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireCctv"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireVideoTour"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequirePetFriendly"" boolean NOT NULL DEFAULT false;
                ALTER TABLE house_hunting.""HouseHuntingCriteria"" ADD COLUMN IF NOT EXISTS ""RequireVerifiedDirectLandlord"" boolean NOT NULL DEFAULT false;

                ALTER TABLE discovery.""SourceConnectors"" ADD COLUMN IF NOT EXISTS ""ExtractionEnabled"" boolean NOT NULL DEFAULT true;
                ALTER TABLE discovery.""SourceConnectors"" ADD COLUMN IF NOT EXISTS ""ExtractionMode"" text NOT NULL DEFAULT 'ApprovedPortalFeed';
                ALTER TABLE discovery.""SourceConnectors"" ADD COLUMN IF NOT EXISTS ""SyncIntervalMinutes"" integer NOT NULL DEFAULT 360;
                ALTER TABLE discovery.""SourceConnectors"" ADD COLUMN IF NOT EXISTS ""MaxRecordsPerSync"" integer NOT NULL DEFAULT 50;
                ALTER TABLE discovery.""SourceConnectors"" ADD COLUMN IF NOT EXISTS ""TargetStatesCsv"" text NOT NULL DEFAULT 'All 36 States + FCT';
                ALTER TABLE discovery.""SourceConnectors"" ADD COLUMN IF NOT EXISTS ""TotalRecordsExtracted"" integer NOT NULL DEFAULT 0;

                ALTER TABLE discovery.""ExternalListings"" ADD COLUMN IF NOT EXISTS ""CoverImageUrl"" text NULL;
                ALTER TABLE discovery.""ExternalListings"" ADD COLUMN IF NOT EXISTS ""MediaUrlsJson"" text NULL;

                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""GooglePlayStoreUrl"" text NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=ng.ogalandlord.app';
                ALTER TABLE lookup.""PlatformRuntimeSettings"" ADD COLUMN IF NOT EXISTS ""AppleAppStoreUrl"" text NOT NULL DEFAULT 'https://apps.apple.com/app/ogalandlord/id6730000000';

                ALTER TABLE tenancy.""TenantInvitations"" ADD COLUMN IF NOT EXISTS ""IsDeactivated"" boolean NOT NULL DEFAULT false;
                ALTER TABLE tenancy.""TenantInvitations"" ADD COLUMN IF NOT EXISTS ""DeactivatedAtUtc"" timestamp with time zone NULL;
                ALTER TABLE tenancy.""TenantInvitations"" ADD COLUMN IF NOT EXISTS ""DeactivatedByUserId"" uuid NULL;

                ALTER TABLE identity.""Users"" ADD COLUMN IF NOT EXISTS ""VerificationFailedAttempts"" integer NOT NULL DEFAULT 0;

                DELETE FROM finance.""TenancyBills"" a
                USING finance.""TenancyBills"" b
                WHERE a.""Id"" > b.""Id""
                  AND a.""UnitBillId"" IS NOT NULL
                  AND a.""TenancyId"" = b.""TenancyId""
                  AND a.""UnitBillId"" = b.""UnitBillId""
                  AND a.""DueDateUtc"" = b.""DueDateUtc""
                  AND a.""Status"" = 'Unpaid'
                  AND b.""Status"" = 'Unpaid';

                CREATE INDEX IF NOT EXISTS ""IX_UserSessions_UserId_IsRevoked_ExpiresAtUtc""
                    ON identity.""UserSessions"" (""UserId"", ""IsRevoked"", ""ExpiresAtUtc"");
                CREATE INDEX IF NOT EXISTS ""IX_UserRoleAssignments_UserId""
                    ON identity.""UserRoleAssignments"" (""UserId"");
                CREATE INDEX IF NOT EXISTS ""IX_UserOrgMemberships_UserId_IsActive_OrgId""
                    ON identity.""UserOrganisationMemberships"" (""UserId"", ""IsActive"", ""OrganisationId"");
                CREATE INDEX IF NOT EXISTS ""IX_OrganisationStaff_TokenHash""
                    ON organisation.""OrganisationStaff"" (""TokenHash"");
                CREATE INDEX IF NOT EXISTS ""IX_Units_OrganisationId_IsDeleted""
                    ON property.""Units"" (""OrganisationId"", ""IsDeleted"");
                CREATE INDEX IF NOT EXISTS ""IX_PropertyImages_OrgId_UnitId_SortOrder""
                    ON property.""PropertyImages"" (""OrganisationId"", ""UnitId"", ""SortOrder"");
                CREATE UNIQUE INDEX IF NOT EXISTS ""UX_TenancyBills_Tenancy_UnitBill_DueDate""
                    ON finance.""TenancyBills"" (""TenancyId"", ""UnitBillId"", ""DueDateUtc"")
                    WHERE ""UnitBillId"" IS NOT NULL;
                CREATE INDEX IF NOT EXISTS ""IX_Conversations_OrgId_LastMessageAtUtc""
                    ON communication.""Conversations"" (""OrganisationId"", ""LastMessageAtUtc"" DESC);
                CREATE INDEX IF NOT EXISTS ""IX_ConversationMembers_UserId_IsBlocked_ConvId""
                    ON communication.""ConversationMembers"" (""UserId"", ""IsBlocked"", ""ConversationId"");
                CREATE INDEX IF NOT EXISTS ""IX_Messages_ConversationId_CreatedAtUtc""
                    ON communication.""Messages"" (""ConversationId"", ""CreatedAtUtc"" DESC);
                CREATE INDEX IF NOT EXISTS ""IX_Announcements_OrganisationId_CreatedAtUtc""
                    ON communication.""Announcements"" (""OrganisationId"", ""CreatedAtUtc"" DESC);
                CREATE INDEX IF NOT EXISTS ""IX_Notifications_UserId_DeduplicationKey""
                    ON notification.""Notifications"" (""UserId"", ""DeduplicationKey"")
                    WHERE ""DeduplicationKey"" IS NOT NULL;
                CREATE INDEX IF NOT EXISTS ""IX_AuditLogs_OrganisationId_CreatedAtUtc""
                    ON audit.""AuditLogs"" (""OrganisationId"", ""CreatedAtUtc"" DESC);
                CREATE INDEX IF NOT EXISTS ""IX_AuditLogs_Action_EntityId""
                    ON audit.""AuditLogs"" (""Action"", ""EntityId"");
                CREATE INDEX IF NOT EXISTS ""IX_StoredFiles_ObjectKey""
                    ON storage.""Files"" (""ObjectKey"");
                CREATE INDEX IF NOT EXISTS ""IX_StoredFiles_Org_Uploader_Status""
                    ON storage.""Files"" (""OrganisationId"", ""UploadedByUserId"", ""Status"");
                CREATE INDEX IF NOT EXISTS ""IX_StoredFiles_Status_CreatedAtUtc""
                    ON storage.""Files"" (""Status"", ""CreatedAtUtc"")
                    WHERE ""Status"" = 'PendingUpload';
                CREATE INDEX IF NOT EXISTS ""IX_OutboxMessages_Pending_CreatedAtUtc""
                    ON audit.""OutboxMessages"" (""CreatedAtUtc"")
                    WHERE ""ProcessedAtUtc"" IS NULL AND ""Attempts"" < 5;

                CREATE OR REPLACE FUNCTION organisation.rls_enforces_verified_org(record_org_id uuid)
                RETURNS boolean
                LANGUAGE sql
                STABLE
                AS $rls$
                    SELECT
                        COALESCE(current_setting('app.is_platform_admin', true), 'false') = 'true'
                        OR COALESCE(current_setting('app.current_organisation_id', true), '') = ''
                        OR record_org_id IS NULL
                        OR record_org_id::text = current_setting('app.current_organisation_id', true);
                $rls$;
            ", ct);
        }

        await NigeriaGeoAndLookupSeeder.EnsureSeededAsync(db, ct);

        if (await db.Users.AnyAsync(ct))
        {
            await EnsureAnnualSubscriptionPlansAsync(db, ct);
            await EnsureSeededUnitChargesAndBillsAsync(db, ct);
            await EnsureListingNpcMetadataAndDiverseCatalogAsync(db, valuationEngine, ct);
            await PublicRentalConnectorsSeeder.EnsureSeededAsync(db, ct);
            return;
        }

        // 1. Seed Roles & Permissions
        foreach (var roleVal in Enum.GetValues<SystemRole>())
        {
            db.Roles.Add(new Role
            {
                Name = roleVal.ToString(),
                SystemRole = roleVal,
                Description = $"Oga-Landlord {roleVal} role",
                IsPlatformScoped = roleVal is SystemRole.PlatformAdministrator or SystemRole.SupportAdministrator
            });
        }

        if (!seedDemoPersonas)
        {
            // Production clean-slate bootstrap: NEVER seed demo personas or default "password" credentials!
            if (!string.IsNullOrWhiteSpace(bootstrapAdminEmail) &&
                !string.IsNullOrWhiteSpace(bootstrapAdminPassword) &&
                bootstrapAdminPassword.Trim().Length >= 12)
            {
                var bootstrapAdmin = new User
                {
                    Email = bootstrapAdminEmail.Trim().ToLowerInvariant(),
                    PhoneNumber = "+2348000000001",
                    PasswordHash = hasher.HashPassword(bootstrapAdminPassword.Trim()),
                    EmailVerified = true,
                    PhoneVerified = true,
                    MfaEnabled = false
                };
                db.Users.Add(bootstrapAdmin);
                db.UserProfiles.Add(new UserProfile
                {
                    UserId = bootstrapAdmin.Id,
                    FirstName = "Platform",
                    LastName = "Administrator",
                    ResidentialState = "Lagos",
                    ResidentialCity = "Lagos",
                    PrivacyAcceptedAtUtc = DateTime.UtcNow
                });
                db.UserRoleAssignments.Add(new UserRoleAssignment
                {
                    UserId = bootstrapAdmin.Id,
                    Role = SystemRole.PlatformAdministrator
                });
            }

            db.ValuationRules.Add(new ValuationRule
            {
                RuleSetName = "Nigeria Default v2.0",
                AlgorithmVersion = "OGL-VAL-2.0.0",
                LowDeviationThresholdPercent = -15.00m,
                ModerateUpperThresholdPercent = 15.00m,
                HighUpperThresholdPercent = 30.00m,
                MinimumComparableSampleCount = 3,
                HighConfidenceMinSampleCount = 5,
                MaxListingFreshnessDays = 120,
                IsActive = true
            });
            db.ValuationModels.Add(new ValuationModel());
            db.AIModels.Add(new AIModel());
            await db.SaveChangesAsync(ct);

            await EnsureAnnualSubscriptionPlansAsync(db, ct);
            await PublicRentalConnectorsSeeder.EnsureSeededAsync(db, ct);
            return;
        }

        // 2. Seed Users (Platform Admin, Landlord, Property Manager, Existing Tenant, Prospective Tenant)
        // All test emails use abiola.sheikh+1..5@gmail.com and default password "password"
        string defaultPasswordHash = hasher.HashPassword("password");

        var adminUser = new User
        {
            Email = "abiola.sheikh+1@gmail.com",
            PhoneNumber = "+2348010000001",
            PasswordHash = defaultPasswordHash,
            EmailVerified = true,
            PhoneVerified = true,
            MfaEnabled = true,
            MfaSecret = "OGL-MFA-ADMIN"
        };
        var landlordUser = new User
        {
            Email = "abiola.sheikh+2@gmail.com",
            PhoneNumber = "+2348020000002",
            PasswordHash = defaultPasswordHash,
            EmailVerified = true,
            PhoneVerified = true
        };
        var managerUser = new User
        {
            Email = "abiola.sheikh+3@gmail.com",
            PhoneNumber = "+2348030000003",
            PasswordHash = defaultPasswordHash,
            EmailVerified = true,
            PhoneVerified = true
        };
        var tenantUser = new User
        {
            Email = "abiola.sheikh+4@gmail.com",
            PhoneNumber = "+2348040000004",
            PasswordHash = defaultPasswordHash,
            EmailVerified = true,
            PhoneVerified = true
        };
        var hunterUser = new User
        {
            Email = "abiola.sheikh+5@gmail.com",
            PhoneNumber = "+2348050000005",
            PasswordHash = defaultPasswordHash,
            EmailVerified = true,
            PhoneVerified = true
        };

        db.Users.AddRange(adminUser, landlordUser, managerUser, tenantUser, hunterUser);

        db.UserProfiles.AddRange(
            new UserProfile { UserId = adminUser.Id, FirstName = "Tunde", LastName = "Adeyemi", ResidentialState = "Lagos", ResidentialCity = "Victoria Island", PrivacyAcceptedAtUtc = DateTime.UtcNow },
            new UserProfile { UserId = landlordUser.Id, FirstName = "Chukwuma", LastName = "Okafor", ResidentialState = "Lagos", ResidentialCity = "Ikoyi", PrivacyAcceptedAtUtc = DateTime.UtcNow },
            new UserProfile { UserId = managerUser.Id, FirstName = "Amina", LastName = "Bello", ResidentialState = "FCT", ResidentialCity = "Wuse 2", PrivacyAcceptedAtUtc = DateTime.UtcNow },
            new UserProfile { UserId = tenantUser.Id, FirstName = "Funke", LastName = "Oladipo", ResidentialState = "Lagos", ResidentialCity = "Lekki Phase 1", PrivacyAcceptedAtUtc = DateTime.UtcNow },
            new UserProfile { UserId = hunterUser.Id, FirstName = "Ibrahim", LastName = "Musa", ResidentialState = "Lagos", ResidentialCity = "Yaba", PrivacyAcceptedAtUtc = DateTime.UtcNow }
        );

        db.UserRoleAssignments.AddRange(
            new UserRoleAssignment { UserId = adminUser.Id, Role = SystemRole.PlatformAdministrator },
            new UserRoleAssignment { UserId = landlordUser.Id, Role = SystemRole.OrganisationOwner },
            new UserRoleAssignment { UserId = managerUser.Id, Role = SystemRole.PropertyManager },
            new UserRoleAssignment { UserId = tenantUser.Id, Role = SystemRole.Tenant },
            new UserRoleAssignment { UserId = tenantUser.Id, Role = SystemRole.ProspectiveTenant },
            new UserRoleAssignment { UserId = hunterUser.Id, Role = SystemRole.ProspectiveTenant }
        );

        // 3. Seed Annual Landlord SaaS Subscription Tiers (3) & Uniform House-Hunting Fee Config & Valuation Rules
        var starterPlan = new SubscriptionPlan
        {
            Name = "Starter Landlord",
            Code = "STARTER",
            Description = "Ideal for individual Nigerian landlords managing up to 5 properties (Annual Subscription).",
            MonthlyPrice = 0m,
            AnnualPrice = 120000.00m,
            MaxProperties = 5,
            MaxUnits = 20,
            MaxStaffAccounts = 2,
            MonthlyAiRequestsAllowance = 100,
            ActiveMarketplaceListingsAllowance = 10,
            StorageQuotaMb = 2048,
            IncludesAdvancedReports = false
        };
        var growthPlan = new SubscriptionPlan
        {
            Name = "Growth Portfolio",
            Code = "GROWTH",
            Description = "For growing landlords and property managers handling multi-building estates (Annual Subscription).",
            MonthlyPrice = 0m,
            AnnualPrice = 350000.00m,
            MaxProperties = 30,
            MaxUnits = 150,
            MaxStaffAccounts = 10,
            MonthlyAiRequestsAllowance = 500,
            ActiveMarketplaceListingsAllowance = 60,
            StorageQuotaMb = 10240,
            IncludesAdvancedReports = true
        };
        var enterprisePlan = new SubscriptionPlan
        {
            Name = "Enterprise Estate",
            Code = "ENTERPRISE",
            Description = "Full-scale institutional property operators across Nigeria (Annual Subscription).",
            MonthlyPrice = 0m,
            AnnualPrice = 960000.00m,
            MaxProperties = 250,
            MaxUnits = 2000,
            MaxStaffAccounts = 50,
            MonthlyAiRequestsAllowance = 3000,
            ActiveMarketplaceListingsAllowance = 500,
            StorageQuotaMb = 51200,
            IncludesAdvancedReports = true
        };
        db.SubscriptionPlans.AddRange(starterPlan, growthPlan, enterprisePlan);

        var uniformFee = new HouseHuntingFeeConfig
        {
            PackageName = "Nigeria-Wide Smart House-Hunting Pass",
            UniformFeeAmount = 15000.00m,
            Currency = "NGN",
            ValidityDays = 30,
            IncludedActiveRequests = 2,
            DailyDiscoveryRunsPerDay = 1,
            MaxMatchesPerDiscovery = 25,
            MaxAiComparisons = 30,
            IsActive = true
        };
        db.HouseHuntingFeeConfigs.Add(uniformFee);

        var valRule = new ValuationRule
        {
            RuleSetName = "Nigeria Default v2.0",
            AlgorithmVersion = "OGL-VAL-2.0.0",
            LowDeviationThresholdPercent = -15.00m,
            ModerateUpperThresholdPercent = 15.00m,
            HighUpperThresholdPercent = 30.00m,
            MinimumComparableSampleCount = 3,
            HighConfidenceMinSampleCount = 5,
            MaxListingFreshnessDays = 120,
            IsActive = true
        };
        db.ValuationRules.Add(valRule);
        db.ValuationModels.Add(new ValuationModel());
        db.AIModels.Add(new AIModel());

        // 4. Seed Organisation & Staff
        var org = new Organisation
        {
            Name = "Okafor Crest Properties Ltd",
            Slug = "okafor-crest-properties",
            OrganisationType = "Landlord",
            RegistrationNumber = "RC-1948201",
            ContactEmail = "abiola.sheikh+2@gmail.com",
            ContactPhone = "+2348020000002",
            Address = "14 Admiralty Way, Lekki Phase 1",
            State = "Lagos",
            City = "Lagos",
            OwnerUserId = landlordUser.Id,
            IsVerified = true
        };
        db.Organisations.Add(org);
        db.OrganisationSettings.Add(new OrganisationSetting { OrganisationId = org.Id, ReceiptPrefix = "OCP-RCP" });
        db.UserOrganisationMemberships.AddRange(
            new UserOrganisationMembership { OrganisationId = org.Id, UserId = landlordUser.Id, Role = SystemRole.OrganisationOwner, CanAccessAllProperties = true },
            new UserOrganisationMembership { OrganisationId = org.Id, UserId = managerUser.Id, Role = SystemRole.PropertyManager, CanAccessAllProperties = true }
        );

        var orgSub = new OrganisationSubscription
        {
            OrganisationId = org.Id,
            SubscriptionPlanId = growthPlan.Id,
            BillingCycle = "Annual",
            Status = "Active",
            StartsAtUtc = DateTime.UtcNow.AddMonths(-2),
            ExpiresAtUtc = DateTime.UtcNow.AddMonths(10)
        };
        db.OrganisationSubscriptions.Add(orgSub);
        db.SubscriptionEntitlements.Add(new SubscriptionEntitlement
        {
            OrganisationId = org.Id,
            OrganisationSubscriptionId = orgSub.Id,
            MaxProperties = growthPlan.MaxProperties,
            MaxUnits = growthPlan.MaxUnits,
            MaxStaffAccounts = growthPlan.MaxStaffAccounts,
            MonthlyAiAllowance = growthPlan.MonthlyAiRequestsAllowance,
            UsedAiAllowanceCurrentMonth = 8
        });

        // 5. Reviewed Agreement Templates
        db.AgreementTemplates.AddRange(
            new AgreementTemplate
            {
                Title = "Lagos State Standard Residential Tenancy Agreement",
                ApplicableState = "Lagos",
                ApplicablePropertyType = PropertyType.FlatApartment,
                ContentMarkdown = "Reviewed residential tenancy clauses aligned with Lagos State Tenancy Law statutory notice periods and receipt obligations."
            },
            new AgreementTemplate
            {
                Title = "FCT Abuja Residential Lease Agreement",
                ApplicableState = "FCT",
                ApplicablePropertyType = PropertyType.FlatApartment,
                ContentMarkdown = "Reviewed residential lease template aligned with FCT Abuja Recovery of Premises stipulations."
            }
        );

        // 6. Seed Properties, Buildings, Units & Active Tenancy + Finance
        var lekkiProp = new Property
        {
            OrganisationId = org.Id,
            Name = "Emerald Court Residences",
            Code = "PROP-LEK-01",
            PropertyType = PropertyType.FlatApartment,
            Condition = PropertyCondition.NewlyBuilt,
            Status = PropertyStatus.Active,
            Description = "Contemporary gated residential court in Lekki Phase 1 with treated borehole water, dedicated transformer, and 24-hour estate security.",
            StreetAddress = "18B Fola Osibo Road",
            EstateOrLandmark = "Lekki Phase 1",
            Neighbourhood = "Lekki Phase 1",
            CityOrLga = "Eti-Osa",
            State = "Lagos",
            Latitude = 6.4478,
            Longitude = 3.4723,
            YearBuilt = 2024,
            HasBoreholeWater = true,
            Has24HrSecurity = true,
            HasStandbyGenerator = true,
            ParkingSpaces = 2
        };

        var ikejaProp = new Property
        {
            OrganisationId = org.Id,
            Name = "palm View Terrace",
            Code = "PROP-IKJ-02",
            PropertyType = PropertyType.Duplex,
            Condition = PropertyCondition.Good,
            Status = PropertyStatus.Active,
            Description = "Serene family terrace duplexes in Ikeja GRA with ample parking and lush compound.",
            StreetAddress = "7 Oduduwa Crescent",
            EstateOrLandmark = "Ikeja GRA",
            Neighbourhood = "Ikeja GRA",
            CityOrLga = "Ikeja",
            State = "Lagos",
            Latitude = 6.5818,
            Longitude = 3.3568,
            YearBuilt = 2021,
            HasBoreholeWater = true,
            Has24HrSecurity = true,
            HasStandbyGenerator = true,
            ParkingSpaces = 3
        };

        var abujaProp = new Property
        {
            OrganisationId = org.Id,
            Name = "Cedar Heights Apartments",
            Code = "PROP-ABJ-03",
            PropertyType = PropertyType.FlatApartment,
            Condition = PropertyCondition.NewlyBuilt,
            Status = PropertyStatus.Active,
            Description = "Modern 2 and 3 bedroom apartments in Wuse 2 with solar-inverter common lighting and tarred road access.",
            StreetAddress = "22 Adetokunbo Ademola Crescent",
            EstateOrLandmark = "Wuse 2",
            Neighbourhood = "Wuse 2",
            CityOrLga = "Abuja Municipal",
            State = "FCT",
            Latitude = 9.0765,
            Longitude = 7.4792,
            YearBuilt = 2023,
            HasBoreholeWater = true,
            Has24HrSecurity = true,
            HasStandbyGenerator = false,
            ParkingSpaces = 2
        };

        db.Properties.AddRange(lekkiProp, ikejaProp, abujaProp);

        var blockA = new Building { OrganisationId = org.Id, PropertyId = lekkiProp.Id, Name = "Block A", Floors = 3 };
        db.Buildings.Add(blockA);

        var unit1A = new Unit
        {
            OrganisationId = org.Id,
            PropertyId = lekkiProp.Id,
            BuildingId = blockA.Id,
            UnitNumber = "Flat 1A",
            UnitType = PropertyType.FlatApartment,
            Condition = PropertyCondition.NewlyBuilt,
            Furnishing = FurnishingType.Unfurnished,
            Bedrooms = 2,
            Bathrooms = 2,
            Toilets = 3,
            FloorAreaSqm = 115m,
            StandardRentAmount = 3100000.00m,
            AnnualServiceCharge = 450000.00m,
            CautionDepositAmount = 300000.00m,
            RentFrequency = RentFrequency.Annual,
            IsAvailableForListing = false,
            CoverImageUrl = "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80"
        };

        var unit2B = new Unit
        {
            OrganisationId = org.Id,
            PropertyId = lekkiProp.Id,
            BuildingId = blockA.Id,
            UnitNumber = "Flat 2B",
            UnitType = PropertyType.FlatApartment,
            Condition = PropertyCondition.NewlyBuilt,
            Furnishing = FurnishingType.Unfurnished,
            Bedrooms = 2,
            Bathrooms = 2,
            Toilets = 3,
            FloorAreaSqm = 118m,
            StandardRentAmount = 3200000.00m,
            AnnualServiceCharge = 450000.00m,
            CautionDepositAmount = 300000.00m,
            RentFrequency = RentFrequency.Annual,
            IsAvailableForListing = true,
            CoverImageUrl = "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80"
        };

        var unitIkeja = new Unit
        {
            OrganisationId = org.Id,
            PropertyId = ikejaProp.Id,
            UnitNumber = "Terrace Duplex 2",
            UnitType = PropertyType.Duplex,
            Condition = PropertyCondition.Good,
            Furnishing = FurnishingType.SemiFurnished,
            Bedrooms = 4,
            Bathrooms = 4,
            Toilets = 5,
            FloorAreaSqm = 240m,
            StandardRentAmount = 7500000.00m,
            AnnualServiceCharge = 800000.00m,
            CautionDepositAmount = 500000.00m,
            RentFrequency = RentFrequency.Annual,
            IsAvailableForListing = true,
            CoverImageUrl = "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=900&q=80"
        };

        db.Units.AddRange(unit1A, unit2B, unitIkeja);

        // Seed Active Tenant & Tenancy on Flat 1A
        var demoTenant = new Tenant
        {
            OrganisationId = org.Id,
            UserId = tenantUser.Id,
            FullName = "Funke Oladipo",
            Email = tenantUser.Email,
            PhoneNumber = tenantUser.PhoneNumber,
            EmployerOrOccupation = "Product Designer",
            PortalConsentAccepted = true,
            PortalConsentAcceptedAtUtc = DateTime.UtcNow.AddMonths(-4),
            ContactVerified = true
        };
        db.Tenants.Add(demoTenant);

        var activeTenancy = new Tenancy
        {
            OrganisationId = org.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenantId = demoTenant.Id,
            StartDateUtc = DateTime.UtcNow.AddMonths(-4),
            EndDateUtc = DateTime.UtcNow.AddMonths(8),
            RentAmount = 3100000.00m,
            RentFrequency = RentFrequency.Annual,
            SecurityDepositAmount = 300000.00m,
            ServiceChargeAmount = 450000.00m,
            PaymentTerms = "Annual rent payable upfront via verified gateway or bank transfer.",
            Status = TenancyStatus.Active,
            CurrentTermVersion = 1
        };
        db.Tenancies.Add(activeTenancy);
        db.TenancyTerms.Add(new TenancyTerm
        {
            OrganisationId = org.Id,
            TenancyId = activeTenancy.Id,
            VersionNumber = 1,
            StartDateUtc = activeTenancy.StartDateUtc,
            EndDateUtc = activeTenancy.EndDateUtc,
            RentAmount = activeTenancy.RentAmount,
            RentFrequency = activeTenancy.RentFrequency,
            SecurityDepositAmount = activeTenancy.SecurityDepositAmount,
            ServiceChargeAmount = activeTenancy.ServiceChargeAmount,
            RecordedByUserId = landlordUser.Id
        });

        var agr = new Agreement
        {
            OrganisationId = org.Id,
            TenancyId = activeTenancy.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenantId = demoTenant.Id,
            Title = "Residential Tenancy Agreement — Emerald Court Residences (Flat 1A)",
            GoverningState = "Lagos",
            Status = AgreementStatus.Acknowledged,
            CurrentVersion = 1,
            EffectiveFromUtc = activeTenancy.StartDateUtc,
            ExpiresAtUtc = activeTenancy.EndDateUtc
        };
        db.Agreements.Add(agr);
        db.AgreementVersions.Add(new AgreementVersion
        {
            OrganisationId = org.Id,
            AgreementId = agr.Id,
            VersionNumber = 1,
            ContentBody = "# TENANCY AGREEMENT (LAGOS STATE)\n\nDemised Unit: Flat 1A, Emerald Court Residences, Lekki Phase 1.\nAnnual Rent: ₦3,100,000.00 | Service Charge: ₦450,000.00 | Refundable Caution Deposit: ₦300,000.00.",
            ChangeSummary = "Initial executed residential agreement",
            CreatedByUserId = landlordUser.Id
        });
        db.AgreementAcknowledgements.Add(new AgreementAcknowledgement
        {
            OrganisationId = org.Id,
            AgreementId = agr.Id,
            VersionNumber = 1,
            UserId = tenantUser.Id,
            SignerRole = "Tenant",
            SignerFullName = "Funke Oladipo"
        });

        // Rent Schedule, Paid Rent Obligation, Partial Service Charge Obligation, Verified Payment & Receipt
        var schedule = new RentSchedule
        {
            OrganisationId = org.Id,
            TenancyId = activeTenancy.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenantId = demoTenant.Id,
            Frequency = RentFrequency.Annual,
            BaseAmount = 3100000.00m,
            StartDateUtc = activeTenancy.StartDateUtc,
            NextDueDateUtc = activeTenancy.EndDateUtc
        };
        db.RentSchedules.Add(schedule);

        var paidRentOb = new RentObligation
        {
            OrganisationId = org.Id,
            TenancyId = activeTenancy.Id,
            RentScheduleId = schedule.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenantId = demoTenant.Id,
            ObligationType = ObligationType.Rent,
            Title = "2026/2027 Annual Residential Rent",
            PeriodStartUtc = activeTenancy.StartDateUtc,
            PeriodEndUtc = activeTenancy.EndDateUtc,
            DueDateUtc = activeTenancy.StartDateUtc,
            TotalAmount = 3100000.00m,
            AmountPaid = 3100000.00m,
            BalanceAmount = 0.00m,
            Status = ObligationStatus.Paid
        };

        var partialScOb = new RentObligation
        {
            OrganisationId = org.Id,
            TenancyId = activeTenancy.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenantId = demoTenant.Id,
            ObligationType = ObligationType.ServiceCharge,
            Title = "2026/2027 Estate Service Charge",
            PeriodStartUtc = activeTenancy.StartDateUtc,
            PeriodEndUtc = activeTenancy.EndDateUtc,
            DueDateUtc = DateTime.UtcNow.AddDays(-10),
            TotalAmount = 450000.00m,
            AmountPaid = 250000.00m,
            BalanceAmount = 200000.00m,
            Status = ObligationStatus.Overdue
        };
        db.RentObligations.AddRange(paidRentOb, partialScOb);

        var verifiedPay = new Payment
        {
            OrganisationId = org.Id,
            PayerUserId = tenantUser.Id,
            TenancyId = activeTenancy.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenantId = demoTenant.Id,
            Purpose = PaymentPurpose.RentalPayment,
            SourceType = PaymentSourceType.GatewayVerified,
            Status = PaymentStatus.Verified,
            Provider = "Paystack",
            PaymentMethod = "Paystack Bank Transfer",
            PaymentReference = "PSK-OGL-2026-883920",
            ProviderTransactionId = "PSK-TX-9940112",
            Amount = 3350000.00m,
            AllocatedAmount = 3350000.00m,
            PaidAtUtc = activeTenancy.StartDateUtc.AddDays(1),
            VerifiedAtUtc = activeTenancy.StartDateUtc.AddDays(1)
        };
        db.Payments.Add(verifiedPay);

        db.PaymentAllocations.AddRange(
            new PaymentAllocation { OrganisationId = org.Id, PaymentId = verifiedPay.Id, RentObligationId = paidRentOb.Id, AllocatedAmount = 3100000.00m },
            new PaymentAllocation { OrganisationId = org.Id, PaymentId = verifiedPay.Id, RentObligationId = partialScOb.Id, AllocatedAmount = 250000.00m }
        );

        db.Receipts.Add(new Receipt
        {
            OrganisationId = org.Id,
            ReceiptNumber = "OCP-RCP-20260725-A1B2C3",
            PaymentId = verifiedPay.Id,
            RentObligationId = paidRentOb.Id,
            TenantId = demoTenant.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            Amount = 3350000.00m,
            PaymentDateUtc = verifiedPay.PaidAtUtc,
            PaymentMethod = verifiedPay.PaymentMethod,
            PaymentReference = verifiedPay.PaymentReference,
            VerificationSource = PaymentSourceType.GatewayVerified
        });

        db.Deposits.Add(new Deposit
        {
            OrganisationId = org.Id,
            TenancyId = activeTenancy.Id,
            TenantId = demoTenant.Id,
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            AmountHeld = 300000.00m,
            Status = "Held"
        });

        db.Expenses.Add(new Expense
        {
            OrganisationId = org.Id,
            PropertyId = lekkiProp.Id,
            Category = "Water & Borehole",
            VendorName = "AquaPure Lagos Tech",
            Description = "Quarterly borehole filtration media replacement",
            Amount = 145000.00m,
            IncurredDateUtc = DateTime.UtcNow.AddDays(-18),
            RecordedByUserId = landlordUser.Id
        });

        db.MaintenanceRequests.Add(new MaintenanceRequest
        {
            OrganisationId = org.Id,
            TicketNumber = "MNT-2026-0018",
            PropertyId = lekkiProp.Id,
            UnitId = unit1A.Id,
            TenancyId = activeTenancy.Id,
            TenantId = demoTenant.Id,
            SubmittedByUserId = tenantUser.Id,
            Category = MaintenanceCategory.Plumbing,
            Priority = MaintenancePriority.High,
            Status = MaintenanceStatus.InProgress,
            Title = "Master bathroom mixer tap slow pressure & under-sink drip",
            Description = "Water pressure in the master bathroom dropped and there is a minor drip under the vanity basin.",
            AiSuggestedCategory = "Plumbing",
            AiSuggestedTrade = "Certified Plumber",
            AiUrgencyRationale = "Active under-sink moisture can damage cabinetry if unaddressed.",
            AssignedContractorOrStaffName = "Kunle Plumbing Services",
            AssignedContractorPhone = "+2348091112233"
        });

        var conv = new Conversation
        {
            OrganisationId = org.Id,
            PropertyId = lekkiProp.Id,
            ConversationType = ConversationType.PrivateLandlordTenant,
            Subject = "Flat 1A Tenancy & Maintenance Channel"
        };
        db.Conversations.Add(conv);
        db.ConversationMembers.AddRange(
            new ConversationMember { ConversationId = conv.Id, UserId = landlordUser.Id, DisplayRole = "Landlord" },
            new ConversationMember { ConversationId = conv.Id, UserId = tenantUser.Id, DisplayRole = "Tenant" }
        );
        db.Messages.AddRange(
            new Message { ConversationId = conv.Id, SenderUserId = tenantUser.Id, SenderName = "Funke Oladipo", Body = "Good afternoon! I logged ticket MNT-2026-0018 for the master bathroom basin." },
            new Message { ConversationId = conv.Id, SenderUserId = landlordUser.Id, SenderName = "Chukwuma Okafor", Body = "Thanks Funke — Kunle Plumbing Services has been assigned for tomorrow morning at 10am." }
        );

        db.Announcements.Add(new Announcement
        {
            OrganisationId = org.Id,
            Title = "Scheduled Borehole Tank Flushing — Saturday 9:00 AM",
            Body = "Please note our facility team will flush the overhead water treatment tanks at Emerald Court this Saturday between 9:00 AM and 11:30 AM.",
            TargetType = AnnouncementTargetType.AllTenants,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(14),
            CreatedByUserId = landlordUser.Id
        });

        // 7. Seed Authorised Listing Sources & Connectors
        var internalSource = new ListingSource
        {
            Name = "Oga-Landlord Direct Verified Marketplace",
            Code = "OGL-INTERNAL",
            ConnectorType = ConnectorType.InternalDatabase,
            PermissionStatus = "ApprovedAuthorised",
            LicenseReference = "OGL-FIRST-PARTY-2026",
            AttributionRequirement = "Direct Landlord / Verified Agent on Oga-Landlord",
            RetentionDaysLimit = 365,
            IsRealtimeVerified = true
        };
        var partnerSource = new ListingSource
        {
            Name = "Nigeria Authorised Partner Agency Feed",
            Code = "NG-PARTNER-FEED",
            ConnectorType = ConnectorType.AgencyJsonFeed,
            PermissionStatus = "ApprovedAuthorised",
            LicenseReference = "PARTNER-MOU-2026-LAG-ABJ",
            AttributionRequirement = "Licensed Partner Agency Network (Authorised Feed)",
            RetentionDaysLimit = 90,
            IsRealtimeVerified = false
        };
        db.ListingSources.AddRange(internalSource, partnerSource);

        db.SourceConnectors.AddRange(
            new SourceConnector { ListingSourceId = internalSource.Id, ConnectorImplementationKey = "InternalMarketplace", HealthStatus = ConnectorHealthStatus.Healthy, LastSuccessfulSyncAtUtc = DateTime.UtcNow },
            new SourceConnector { ListingSourceId = partnerSource.Id, ConnectorImplementationKey = "PartnerJsonFeed", EndpointOrFeedPath = "authorised://partner-agency-feed/v1/nigeria", HealthStatus = ConnectorHealthStatus.Healthy, LastSuccessfulSyncAtUtc = DateTime.UtcNow.AddHours(-3) }
        );

        // 8. Seed Curated Marketplace Listings + Authorised Partner Comparables Across Nigeria
        var listingsSeed = new List<(PropertyListing Listing, string CoverImage)>
        {
            // Hero Reference Listing matching `landing design.png`: 2-Bed Lekki Phase 1 @ ₦3,200,000/yr -> Moderate (Range ~₦2.8m-₦3.4m, Median ~₦3.1m)
            (new PropertyListing
            {
                OrganisationId = org.Id, PropertyId = lekkiProp.Id, UnitId = unit2B.Id, PublishedByUserId = landlordUser.Id,
                Title = "Modern 2-Bedroom Apartment at Emerald Court", Slug = "modern-2-bed-emerald-court-lekki-phase-1",
                Description = "Bright, newly built 2-bedroom en-suite apartment off Fola Osibo, Lekki Phase 1. Features fitted kitchen, treated water, gated security, and dedicated parking.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "18B Fola Osibo Road", EstateName = "Emerald Court", Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos",
                Latitude = 6.4478, Longitude = 3.4723, Bedrooms = 2, Bathrooms = 2, Toilets = 3, FloorAreaSqm = 118m,
                AskingRent = 3200000.00m, ServiceCharge = 450000.00m, CautionDeposit = 300000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "24/7 Estate Security", "Treated Borehole", "Fitted Kitchen", "2 Parking Spaces", "Prepaid Meter" }),
                HasBoreholeWater = true, Has24HrSecurity = true, HasStandbyGenerator = true, ParkingSpaces = 2,
                AttributionType = "DirectLandlord", AttributionName = "Okafor Crest Properties Ltd", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80"),

            (new PropertyListing
            {
                OrganisationId = org.Id, PublishedByUserId = landlordUser.Id,
                Title = "Well-Maintained 2-Bedroom Flat on Admiralty Axis", Slug = "2-bed-flat-admiralty-lekki-phase-1",
                Description = "Clean 2-bedroom apartment in a quiet gated close in Lekki Phase 1 with constant water and paved access road.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "9 Babatunde Kuboye Street", Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos",
                Latitude = 6.4435, Longitude = 3.4690, Bedrooms = 2, Bathrooms = 2, Toilets = 3, FloorAreaSqm = 110m,
                AskingRent = 2800000.00m, ServiceCharge = 350000.00m, CautionDeposit = 250000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Gated Close", "Borehole Water", "Prepaid Meter", "Parking" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "DirectLandlord", AttributionName = "Okafor Crest Properties Ltd", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=900&q=80"),

            (new PropertyListing
            {
                OrganisationId = org.Id, PublishedByUserId = landlordUser.Id,
                Title = "Contemporary 2-Bedroom Apartment off Freedom Way", Slug = "contemporary-2-bed-freedom-way-lekki",
                Description = "Spacious 2-bedroom apartment in Lekki Phase 1 with POP ceilings, water heaters, and security post.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Renovated, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "31 Freedom Way", Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos",
                Latitude = 6.4412, Longitude = 3.4810, Bedrooms = 2, Bathrooms = 2, Toilets = 3, FloorAreaSqm = 122m,
                AskingRent = 3400000.00m, ServiceCharge = 400000.00m, CautionDeposit = 300000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "24/7 Security", "Water Heaters", "Balcony", "Parking" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "VerifiedAgent", AttributionName = "Lagoon Realty Partners", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80"),

            // Underpriced ("Low") example in Lekki Phase 1 (₦2.4m vs ~₦3.1m median => -22.6% Low!)
            (new PropertyListing
            {
                OrganisationId = org.Id, PublishedByUserId = landlordUser.Id,
                Title = "Value 2-Bedroom Upstairs Flat — Lekki Phase 1 RHS", Slug = "value-2-bed-upstairs-lekki-phase-1",
                Description = "Direct-mandate 2-bedroom upstairs apartment priced for a quick responsible corporate tenant.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "4 Akin Leigh Crescent", Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos",
                Latitude = 6.4398, Longitude = 3.4655, Bedrooms = 2, Bathrooms = 2, Toilets = 2, FloorAreaSqm = 104m,
                AskingRent = 2400000.00m, ServiceCharge = 300000.00m, CautionDeposit = 200000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Direct Mandate", "Prepaid Meter", "Borehole Water" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "DirectLandlord", AttributionName = "Okafor Crest Properties Ltd", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1493809842364-78817add7ffb?auto=format&fit=crop&w=900&q=80"),

            // Overpriced ("Very High") example in Lekki Phase 1 (₦4.5m standard unfurnished => +45% Very High!)
            (new PropertyListing
            {
                OrganisationId = org.Id, PublishedByUserId = landlordUser.Id,
                Title = "Executive 2-Bedroom Block Flat — Lekki Phase 1", Slug = "executive-2-bed-block-flat-lekki-1",
                Description = "Unfurnished 2-bedroom apartment advertised above prevailing neighbourhood median.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "40 Kusenla Extension", Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos",
                Latitude = 6.4491, Longitude = 3.4780, Bedrooms = 2, Bathrooms = 2, Toilets = 3, FloorAreaSqm = 116m,
                AskingRent = 4500000.00m, ServiceCharge = 600000.00m, CautionDeposit = 450000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Gated Street", "Borehole Water", "Parking" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "VerifiedAgent", AttributionName = "Island Prime Lettings", IsVerifiedSource = true,
                VerificationWarningsJson = JsonSerializer.Serialize(new[] { "Asking price exceeds comparable neighbourhood median by >30%" })
            }, "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=900&q=80"),

            // Yaba Mainland Cluster (3 listings + 2 external => solid comparable pool around ₦1.8m)
            (new PropertyListing
            {
                OrganisationId = org.Id, PublishedByUserId = landlordUser.Id,
                Title = "Smart 2-Bedroom Tech-Corridor Flat in Alagomeji, Yaba", Slug = "smart-2-bed-alagomeji-yaba",
                Description = "Ideal for professionals commuting to Yaba or Victoria Island via Third Mainland Bridge. Dedicated prepaid meter and clean compound.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "15 Hughes Avenue, Alagomeji", Neighbourhood = "Yaba", CityOrLga = "Lagos Mainland", State = "Lagos",
                Latitude = 6.5005, Longitude = 3.3772, Bedrooms = 2, Bathrooms = 2, Toilets = 3, FloorAreaSqm = 98m,
                AskingRent = 1850000.00m, ServiceCharge = 180000.00m, CautionDeposit = 150000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Prepaid Meter", "Gated Compound", "Borehole Water", "Car Park" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "DirectLandlord", AttributionName = "Mainland Heritage Homes", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=900&q=80"),

            // Wuse 2 Abuja Cluster
            (new PropertyListing
            {
                OrganisationId = org.Id, PropertyId = abujaProp.Id, PublishedByUserId = landlordUser.Id,
                Title = "Serene 3-Bedroom Apartment — Cedar Heights, Wuse 2", Slug = "serene-3-bed-cedar-heights-wuse-2",
                Description = "Spacious 3-bedroom apartment in central Wuse 2, Abuja with solar common-area backup, uniformed security, and tarred access.",
                PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "22 Adetokunbo Ademola Crescent", EstateName = "Cedar Heights", Neighbourhood = "Wuse 2", CityOrLga = "Abuja Municipal", State = "FCT",
                Latitude = 9.0765, Longitude = 7.4792, Bedrooms = 3, Bathrooms = 3, Toilets = 4, FloorAreaSqm = 155m,
                AskingRent = 4800000.00m, ServiceCharge = 500000.00m, CautionDeposit = 400000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Solar Common Lighting", "24/7 Security", "Dedicated Parking", "Treated Water" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "DirectLandlord", AttributionName = "Okafor Crest Properties Ltd", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=80"),

            // Ikeja GRA Duplex
            (new PropertyListing
            {
                OrganisationId = org.Id, PropertyId = ikejaProp.Id, UnitId = unitIkeja.Id, PublishedByUserId = landlordUser.Id,
                Title = "4-Bedroom Terrace Duplex in Ikeja GRA", Slug = "4-bed-terrace-duplex-ikeja-gra",
                Description = "Elegant 4-bedroom terrace duplex with BQ in a leafy gated crescent in Ikeja GRA.",
                PropertyType = PropertyType.Duplex, Condition = PropertyCondition.Good, Furnishing = FurnishingType.SemiFurnished,
                StreetAddress = "7 Oduduwa Crescent", EstateName = "Palm View", Neighbourhood = "Ikeja GRA", CityOrLga = "Ikeja", State = "Lagos",
                Latitude = 6.5818, Longitude = 3.3568, Bedrooms = 4, Bathrooms = 4, Toilets = 5, FloorAreaSqm = 240m,
                AskingRent = 7500000.00m, ServiceCharge = 800000.00m, CautionDeposit = 500000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Boys Quarters (BQ)", "24/7 Armed Estate Security", "Standby Generator", "3 Car Spaces" }),
                HasBoreholeWater = true, Has24HrSecurity = true, HasStandbyGenerator = true, ParkingSpaces = 3,
                AttributionType = "DirectLandlord", AttributionName = "Okafor Crest Properties Ltd", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=900&q=80"),

            // Port Harcourt New GRA (Sparse comparables -> demonstrates honest InsufficientData or local PH pool)
            (new PropertyListing
            {
                OrganisationId = org.Id, PublishedByUserId = landlordUser.Id,
                Title = "Detached 5-Bedroom Ambassadorial Residence — New GRA Phase 2", Slug = "5-bed-detached-new-gra-port-harcourt",
                Description = "Rare standalone 5-bedroom detached house on 900sqm in New GRA, Port Harcourt.",
                PropertyType = PropertyType.DetachedHouse, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished,
                StreetAddress = "12 Tombia Extension", Neighbourhood = "New GRA", CityOrLga = "Port Harcourt", State = "Rivers",
                Latitude = 4.8242, Longitude = 7.0015, Bedrooms = 5, Bathrooms = 5, Toilets = 6, FloorAreaSqm = 380m,
                AskingRent = 9500000.00m, ServiceCharge = 600000.00m, CautionDeposit = 750000.00m, RentFrequency = RentFrequency.Annual,
                FacilitiesJson = JsonSerializer.Serialize(new[] { "Private Compound", "Security House", "Borehole" }),
                HasBoreholeWater = true, Has24HrSecurity = true, AttributionType = "DirectLandlord", AttributionName = "Garden City Estates", IsVerifiedSource = true
            }, "https://images.unsplash.com/photo-1580587771525-78b9dba3b914?auto=format&fit=crop&w=900&q=80")
        };

        foreach (var (listing, img) in listingsSeed)
        {
            db.PropertyListings.Add(listing);
            db.ListingImages.Add(new ListingImage
            {
                PropertyListingId = listing.Id,
                Url = img,
                Caption = listing.Title,
                IsCover = true,
                SortOrder = 1
            });
        }

        // Seed Authorised Partner ExternalListings to give rich comparable evidence in Lekki, Yaba, Ikeja, and Abuja
        var extSeed = new[]
        {
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-LEK-101", SourceUrl = "https://partner.example.ng/lek-101", AttributionText = "Partner Agency Feed (Lekki)", Title = "2-Bed Flat off Admiralty Way", RawDescriptionUntrusted = "Standard 2 bed flat in Lekki Phase 1", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos", Latitude = 6.4450, Longitude = 3.4740, Bedrooms = 2, Bathrooms = 2, FloorAreaSqm = 112m, AskingRent = 3100000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-LEK-102", SourceUrl = "https://partner.example.ng/lek-102", AttributionText = "Partner Agency Feed (Lekki)", Title = "2-Bed Apartment — Lekki Phase 1", RawDescriptionUntrusted = "Neat 2 bedroom flat", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos", Latitude = 6.4462, Longitude = 3.4712, Bedrooms = 2, Bathrooms = 2, FloorAreaSqm = 115m, AskingRent = 3300000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-YAB-201", SourceUrl = "https://partner.example.ng/yab-201", AttributionText = "Partner Agency Feed (Mainland)", Title = "2-Bed Flat Sabo Yaba", RawDescriptionUntrusted = "Clean 2 bed in Yaba", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Yaba", CityOrLga = "Lagos Mainland", State = "Lagos", Latitude = 6.5040, Longitude = 3.3790, Bedrooms = 2, Bathrooms = 2, AskingRent = 1700000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-YAB-202", SourceUrl = "https://partner.example.ng/yab-202", AttributionText = "Partner Agency Feed (Mainland)", Title = "2-Bed Flat Akoka/Yaba", RawDescriptionUntrusted = "Modern 2 bedroom apartment", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Renovated, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Yaba", CityOrLga = "Lagos Mainland", State = "Lagos", Latitude = 6.5120, Longitude = 3.3820, Bedrooms = 2, Bathrooms = 2, AskingRent = 1800000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-YAB-203", SourceUrl = "https://partner.example.ng/yab-203", AttributionText = "Partner Agency Feed (Mainland)", Title = "2-Bed Apartment Onike Yaba", RawDescriptionUntrusted = "Newly renovated 2 bedroom flat", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Yaba", CityOrLga = "Lagos Mainland", State = "Lagos", Latitude = 6.5080, Longitude = 3.3850, Bedrooms = 2, Bathrooms = 2, AskingRent = 2000000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-ABJ-301", SourceUrl = "https://partner.example.ng/abj-301", AttributionText = "Abuja Licensed Feed", Title = "3-Bed Flat Aminu Kano Wuse 2", RawDescriptionUntrusted = "3 bed apartment Wuse 2", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Wuse 2", CityOrLga = "Abuja Municipal", State = "FCT", Latitude = 9.0790, Longitude = 7.4750, Bedrooms = 3, Bathrooms = 3, AskingRent = 4500000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-ABJ-302", SourceUrl = "https://partner.example.ng/abj-302", AttributionText = "Abuja Licensed Feed", Title = "3-Bed Apartment Ademola Wuse 2", RawDescriptionUntrusted = "3 bed apartment Wuse 2", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Wuse 2", CityOrLga = "Abuja Municipal", State = "FCT", Latitude = 9.0745, Longitude = 7.4820, Bedrooms = 3, Bathrooms = 3, AskingRent = 5000000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-ABJ-303", SourceUrl = "https://partner.example.ng/abj-303", AttributionText = "Abuja Licensed Feed", Title = "3-Bed Flat Bangui St Wuse 2", RawDescriptionUntrusted = "3 bed flat Wuse 2", PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Wuse 2", CityOrLga = "Abuja Municipal", State = "FCT", Latitude = 9.0720, Longitude = 7.4805, Bedrooms = 3, Bathrooms = 3, AskingRent = 4700000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-IKJ-401", SourceUrl = "https://partner.example.ng/ikj-401", AttributionText = "Partner Agency Feed (Ikeja)", Title = "4-Bed Duplex Joel Ogunnaike Ikeja GRA", RawDescriptionUntrusted = "4 bed terrace duplex", PropertyType = PropertyType.Duplex, Condition = PropertyCondition.Good, Furnishing = FurnishingType.SemiFurnished, Neighbourhood = "Ikeja GRA", CityOrLga = "Ikeja", State = "Lagos", Latitude = 6.5840, Longitude = 3.3590, Bedrooms = 4, Bathrooms = 4, AskingRent = 7200000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-IKJ-402", SourceUrl = "https://partner.example.ng/ikj-402", AttributionText = "Partner Agency Feed (Ikeja)", Title = "4-Bed Duplex Sobo Arobiodu Ikeja GRA", RawDescriptionUntrusted = "4 bed duplex", PropertyType = PropertyType.Duplex, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.SemiFurnished, Neighbourhood = "Ikeja GRA", CityOrLga = "Ikeja", State = "Lagos", Latitude = 6.5802, Longitude = 3.3540, Bedrooms = 4, Bathrooms = 4, AskingRent = 8000000m, RentFrequency = RentFrequency.Annual },
            new ExternalListing { ListingSourceId = partnerSource.Id, ExternalRecordId = "PRT-IKJ-403", SourceUrl = "https://partner.example.ng/ikj-403", AttributionText = "Partner Agency Feed (Ikeja)", Title = "4-Bed Terrace Isaac John Ikeja GRA", RawDescriptionUntrusted = "4 bed terrace", PropertyType = PropertyType.Duplex, Condition = PropertyCondition.Good, Furnishing = FurnishingType.Unfurnished, Neighbourhood = "Ikeja GRA", CityOrLga = "Ikeja", State = "Lagos", Latitude = 6.5790, Longitude = 3.3580, Bedrooms = 4, Bathrooms = 4, AskingRent = 7600000m, RentFrequency = RentFrequency.Annual }
        };
        db.ExternalListings.AddRange(extSeed);

        // Seed Active House-Hunting Entitlement & Request for Demo Prospective Tenant (`hunter@ogalandlord.ng`)
        var hhPay = new Payment
        {
            PayerUserId = hunterUser.Id,
            Purpose = PaymentPurpose.HouseHuntingFee,
            SourceType = PaymentSourceType.GatewayVerified,
            Status = PaymentStatus.Verified,
            Provider = "Paystack",
            PaymentMethod = "Card",
            PaymentReference = "PSK-HH-2026-UNIFORM-001",
            ProviderTransactionId = "PSK-HH-991002",
            Amount = uniformFee.UniformFeeAmount,
            VerifiedAtUtc = DateTime.UtcNow.AddDays(-2)
        };
        db.Payments.Add(hhPay);

        var hhPurchase = new HouseHuntingPurchase
        {
            UserId = hunterUser.Id,
            FeeConfigId = uniformFee.Id,
            PaymentId = hhPay.Id,
            PaymentReference = hhPay.PaymentReference,
            AmountPaid = uniformFee.UniformFeeAmount,
            PaymentStatus = PaymentStatus.Verified,
            VerifiedAtUtc = DateTime.UtcNow.AddDays(-2)
        };
        db.HouseHuntingPurchases.Add(hhPurchase);

        var hhEnt = new HouseHuntingEntitlement
        {
            UserId = hunterUser.Id,
            PurchaseId = hhPurchase.Id,
            StartsAtUtc = DateTime.UtcNow.AddDays(-2),
            ExpiresAtUtc = DateTime.UtcNow.AddDays(28),
            AllowedActiveRequests = 2,
            AllowedAiComparisons = 30,
            MaxResultsPerRun = 25,
            IsActive = true
        };
        db.HouseHuntingEntitlements.Add(hhEnt);

        var hhReq = new HouseHuntingRequest
        {
            UserId = hunterUser.Id,
            EntitlementId = hhEnt.Id,
            Title = "2-Bedroom Apartment in Lekki Phase 1 or Yaba (Max ₦3.5m)",
            NaturalLanguagePrompt = "Looking for a clean 2-bedroom apartment in Lekki Phase 1 or Yaba under ₦3.5 million with 24hr security and water.",
            Status = HouseHuntingRequestStatus.Active,
            LastDiscoveryRunAtUtc = DateTime.UtcNow.AddHours(-6),
            NextScheduledDiscoveryAtUtc = DateTime.UtcNow.AddHours(18)
        };
        db.HouseHuntingRequests.Add(hhReq);
        db.HouseHuntingCriteria.Add(new HouseHuntingCriteria
        {
            HouseHuntingRequestId = hhReq.Id,
            PropertyType = PropertyType.FlatApartment,
            MinBedrooms = 2,
            MaxBedrooms = 2,
            MaxBudget = 3500000.00m,
            PreferredFrequency = RentFrequency.Annual,
            Require24HrSecurity = true,
            RequireConstantWater = true
        });
        db.HouseHuntingLocations.AddRange(
            new HouseHuntingLocation { HouseHuntingRequestId = hhReq.Id, State = "Lagos", CityOrLga = "Eti-Osa", Neighbourhood = "Lekki Phase 1", PriorityRank = 1 },
            new HouseHuntingLocation { HouseHuntingRequestId = hhReq.Id, State = "Lagos", CityOrLga = "Lagos Mainland", Neighbourhood = "Yaba", PriorityRank = 2 }
        );

        await db.SaveChangesAsync(ct);
        await EnsureAnnualSubscriptionPlansAsync(db, ct);
        await PublicRentalConnectorsSeeder.EnsureSeededAsync(db, ct);

        // Compute deterministic valuations for every seeded Marketplace listing!
        var allSeededListings = await db.PropertyListings.ToListAsync(ct);
        foreach (var l in allSeededListings)
        {
            var val = await valuationEngine.EvaluateAsync(new ValuationSubjectInput(
                l.Title, l.State, l.CityOrLga, l.Neighbourhood, l.EstateName,
                l.PropertyType, l.Condition, l.Furnishing, l.Bedrooms, l.Bathrooms, l.FloorAreaSqm,
                l.AskingRent, l.RentFrequency, l.Latitude, l.Longitude,
                l.Has24HrSecurity, l.HasStandbyGenerator, l.Id), ct);

            db.PropertyValuations.Add(val);
            l.LatestValuationId = val.Id;

            db.ValuationHistories.Add(new ValuationHistory
            {
                InternalListingId = l.Id,
                PropertyValuationId = val.Id,
                AskingRent = val.AskingRentAnnualised,
                BenchmarkMedianRent = val.BenchmarkMedianRent,
                Classification = val.Classification,
                Confidence = val.Confidence,
                AlgorithmVersion = val.AlgorithmVersion
            });

            if (l.Bedrooms == 2 && l.AskingRent <= 3500000m && (l.Neighbourhood == "Lekki Phase 1" || l.Neighbourhood == "Yaba"))
            {
                db.HouseHuntingMatches.Add(new HouseHuntingMatch
                {
                    HouseHuntingRequestId = hhReq.Id,
                    InternalListingId = l.Id,
                    ValuationId = val.Id,
                    MatchScore = val.Classification is PriceClassification.Low or PriceClassification.Moderate ? 94m : 78m,
                    PriceClassification = val.Classification,
                    ValuationConfidence = val.Confidence,
                    SourceAttribution = $"Oga-Landlord Marketplace ({l.AttributionName})",
                    AlertSent = true
                });
            }
        }

        await db.SaveChangesAsync(ct);
        await EnsureAnnualSubscriptionPlansAsync(db, ct);
        await PublicRentalConnectorsSeeder.EnsureSeededAsync(db, ct);
        await EnsureSeededUnitChargesAndBillsAsync(db, ct);
        await EnsureTenancyLifecycleSamplesAsync(db, ct);
        await EnsureListingNpcMetadataAndDiverseCatalogAsync(db, valuationEngine, ct);
    }

    private static async Task EnsureListingNpcMetadataAndDiverseCatalogAsync(
        OgaLandLordDbContext db,
        DeterministicValuationEngine valuationEngine,
        CancellationToken ct)
    {
        bool changed = false;
        var org = await db.Organisations.AsNoTracking().FirstOrDefaultAsync(ct);
        var landlord = await db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Email == "abiola.sheikh+2@gmail.com", ct)
                       ?? await db.Users.AsNoTracking().FirstOrDefaultAsync(ct);

        // 1. Seed diverse Nigeria Property Centre case-study rentals if not yet present
        if (org is not null && landlord is not null &&
            !await db.PropertyListings.AnyAsync(l => l.Slug == "luxury-serviced-3-bed-pool-gym-vi", ct))
        {
            var extraListings = new (PropertyListing Listing, string CoverImage)[]
            {
                (new PropertyListing
                {
                    OrganisationId = org.Id, PublishedByUserId = landlord.Id,
                    PropertyRef = "OGL-RNT-1010", LettingCategory = "ResidentialRent", PropertySubtype = "Serviced Apartment",
                    Title = "Luxury Serviced 3-Bedroom Apartment with BQ, Pool & Gym — Victoria Island",
                    Slug = "luxury-serviced-3-bed-pool-gym-vi",
                    Description = "Fully serviced and tastefully furnished 3-bedroom apartment with 1-room Boys Quarters off Adeola Odeku, Victoria Island. Includes 24-hour power, Olympic pool, fitted gym, elevator, CCTV, and fibre internet.",
                    PropertyType = PropertyType.ServicedApartment, Condition = PropertyCondition.LuxuryServiced, Furnishing = FurnishingType.FullyFurnished,
                    StreetAddress = "19 Sinari Daranijo Street", EstateName = "Crestview Towers", Neighbourhood = "Victoria Island", CityOrLga = "Eti-Osa", State = "Lagos",
                    Latitude = 6.4281, Longitude = 3.4219, Bedrooms = 3, Bathrooms = 3, Toilets = 4, FloorAreaSqm = 195m,
                    FloorLevel = "3rd Floor", TotalFloorsInBuilding = 6, BoysQuartersRooms = 1,
                    AskingRent = 12000000m, ServiceCharge = 2500000m, ServiceChargeBreakdown = "24hr diesel/grid power, elevator maintenance, pool & gym, uniformed security, water treatment & waste",
                    CautionDeposit = 1000000m, LegalFeeAmount = 600000m, AgencyFeeAmount = 0m, TotalInitialPackage = 16100000m,
                    RentFrequency = RentFrequency.Annual, IsServiced = true, IsNewlyBuilt = true, HasBoysQuarters = true, AllRoomsEnSuite = true,
                    IsGatedEstate = true, HasPrepaidMeter = true, HasBoreholeWater = true, HasWaterTreatment = true, Has24HrSecurity = true,
                    HasStandbyGenerator = true, HasSolarInverter = true, HasFittedKitchen = true, HasPopCeiling = true, HasSwimmingPool = true,
                    HasGym = true, HasElevator = true, HasCctv = true, HasBalcony = true, HasFibreInternet = true, IsTarredRoadAccess = true,
                    ParkingSpaces = 2, VideoTourUrl = "https://ogalandlord.ng/tours/crestview-vi",
                    FacilitiesJson = JsonSerializer.Serialize(new[] { "24hr Power", "Swimming Pool", "Gym", "Elevator", "1-Room BQ", "CCTV", "Fibre Internet", "Fitted Kitchen" }),
                    AttributionType = "DirectLandlord", AttributionName = org.Name, IsVerifiedSource = true
                }, "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=900&q=80"),

                (new PropertyListing
                {
                    OrganisationId = org.Id, PublishedByUserId = landlord.Id,
                    PropertyRef = "OGL-RNT-1011", LettingCategory = "ResidentialRent", PropertySubtype = "Mini Flat (Room & Parlour)",
                    Title = "Newly Built Mini Flat (1-Bedroom Room & Parlour) — Bode Thomas, Surulere",
                    Slug = "newly-built-mini-flat-bode-thomas-surulere",
                    Description = "Crisp newly built 1-bedroom mini flat with visitor's toilet, POP ceiling, kitchen cabinets, personal prepaid meter, and gated car park off Bode Thomas.",
                    PropertyType = PropertyType.FlatApartment, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Unfurnished,
                    StreetAddress = "14 Adeniran Ogunsanya Axis", Neighbourhood = "Surulere", CityOrLga = "Surulere", State = "Lagos",
                    Latitude = 6.4926, Longitude = 3.3561, Bedrooms = 1, Bathrooms = 1, Toilets = 2, FloorAreaSqm = 62m,
                    FloorLevel = "1st Floor (Upstairs)", TotalFloorsInBuilding = 2,
                    AskingRent = 1350000m, ServiceCharge = 120000m, ServiceChargeBreakdown = "Compound cleaning, LAWMA waste & night security",
                    CautionDeposit = 150000m, LegalFeeAmount = 135000m, AgencyFeeAmount = 0m, TotalInitialPackage = 1755000m,
                    RentFrequency = RentFrequency.Annual, IsServiced = false, IsNewlyBuilt = true, AllRoomsEnSuite = true,
                    IsGatedEstate = true, HasPrepaidMeter = true, HasBoreholeWater = true, HasWaterTreatment = true, Has24HrSecurity = true,
                    HasFittedKitchen = true, HasPopCeiling = true, HasBalcony = true, IsTarredRoadAccess = true, ParkingSpaces = 1,
                    FacilitiesJson = JsonSerializer.Serialize(new[] { "Newly Built", "Prepaid Meter", "Visitor Toilet", "POP Ceiling", "Tarred Road" }),
                    AttributionType = "DirectLandlord", AttributionName = org.Name, IsVerifiedSource = true
                }, "https://images.unsplash.com/photo-1493809842364-78817add7ffb?auto=format&fit=crop&w=900&q=80"),

                (new PropertyListing
                {
                    OrganisationId = org.Id, PublishedByUserId = landlord.Id,
                    PropertyRef = "OGL-RNT-1012", LettingCategory = "ShortLet", PropertySubtype = "Self Contain (Studio)",
                    Title = "Furnished & Serviced Studio Self-Contain with Solar Inverter — Ikate, Lekki",
                    Slug = "furnished-studio-self-contain-ikate-lekki",
                    Description = "Move-in-ready furnished studio apartment in Ikate Elegushi with 5kVA solar inverter, high-speed fibre internet, smart TV, and 24-hour estate access control.",
                    PropertyType = PropertyType.StudioSelfContain, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.FullyFurnished,
                    StreetAddress = "8 Kusenla Road, Ikate", EstateName = "Haven Court", Neighbourhood = "Lekki Phase 1", CityOrLga = "Eti-Osa", State = "Lagos",
                    Latitude = 6.4368, Longitude = 3.4945, Bedrooms = 1, Bathrooms = 1, Toilets = 1, FloorAreaSqm = 45m,
                    FloorLevel = "2nd Floor", TotalFloorsInBuilding = 3,
                    AskingRent = 2100000m, ServiceCharge = 350000m, ServiceChargeBreakdown = "Solar/inverter maintenance, estate security, water treatment & internet",
                    CautionDeposit = 200000m, LegalFeeAmount = 105000m, AgencyFeeAmount = 0m, TotalInitialPackage = 2755000m,
                    RentFrequency = RentFrequency.Annual, IsServiced = true, IsNewlyBuilt = true, AllRoomsEnSuite = true,
                    IsGatedEstate = true, HasPrepaidMeter = true, HasBoreholeWater = true, HasWaterTreatment = true, Has24HrSecurity = true,
                    HasSolarInverter = true, HasFittedKitchen = true, HasPopCeiling = true, HasCctv = true, HasFibreInternet = true, IsTarredRoadAccess = true, ParkingSpaces = 1,
                    FacilitiesJson = JsonSerializer.Serialize(new[] { "Fully Furnished", "Solar Inverter", "Serviced", "Fibre Internet", "CCTV" }),
                    AttributionType = "DirectLandlord", AttributionName = org.Name, IsVerifiedSource = true
                }, "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80"),

                (new PropertyListing
                {
                    OrganisationId = org.Id, PublishedByUserId = landlord.Id,
                    PropertyRef = "OGL-RNT-1013", LettingCategory = "ResidentialRent", PropertySubtype = "Semi-Detached Duplex",
                    Title = "Newly Built 4-Bedroom Semi-Detached Duplex + 1-Room BQ — Guzape, Abuja",
                    Slug = "4-bed-semi-detached-duplex-bq-guzape-abuja",
                    Description = "Contemporary 4-bedroom all en-suite semi-detached duplex with attached Boys Quarters, private carport for 4 cars, solar inverter, and panoramic hills view in Guzape.",
                    PropertyType = PropertyType.SemiDetachedHouse, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.SemiFurnished,
                    StreetAddress = "11 Asokoro-Guzape Hills", EstateName = "Cedar Crest Villas", Neighbourhood = "Wuse 2", CityOrLga = "Abuja Municipal", State = "FCT",
                    Latitude = 9.0124, Longitude = 7.5082, Bedrooms = 4, Bathrooms = 4, Toilets = 5, FloorAreaSqm = 290m, PlotSizeSqm = 450m,
                    FloorLevel = "Entire Building", TotalFloorsInBuilding = 2, BoysQuartersRooms = 1,
                    AskingRent = 8500000m, ServiceCharge = 650000m, ServiceChargeBreakdown = "Uniformed estate guards, borehole treatment & street lighting",
                    CautionDeposit = 500000m, LegalFeeAmount = 425000m, AgencyFeeAmount = 0m, TotalInitialPackage = 10075000m,
                    RentFrequency = RentFrequency.Annual, IsServiced = true, IsNewlyBuilt = true, HasBoysQuarters = true, AllRoomsEnSuite = true,
                    IsGatedEstate = true, HasPrepaidMeter = true, HasBoreholeWater = true, HasWaterTreatment = true, Has24HrSecurity = true,
                    HasSolarInverter = true, HasFittedKitchen = true, HasPopCeiling = true, HasCctv = true, HasBalcony = true, IsTarredRoadAccess = true, IsPetFriendly = true,
                    ParkingSpaces = 4, VideoTourUrl = "https://ogalandlord.ng/tours/guzape-duplex",
                    FacilitiesJson = JsonSerializer.Serialize(new[] { "1-Room BQ", "4 Car Spaces", "Solar Inverter", "Pet Friendly", "Fitted Kitchen", "CCTV" }),
                    AttributionType = "DirectLandlord", AttributionName = org.Name, IsVerifiedSource = true
                }, "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=80"),

                (new PropertyListing
                {
                    OrganisationId = org.Id, PublishedByUserId = landlord.Id,
                    PropertyRef = "OGL-RNT-1014", LettingCategory = "CommercialRent", PropertySubtype = "Office Space",
                    Title = "Serviced 180sqm Open-Plan Commercial Office Suite — Ikeja GRA",
                    Slug = "serviced-open-plan-office-suite-ikeja-gra",
                    Description = "Grade-A serviced open-plan commercial office floor with dedicated male/female restrooms, kitchenette, elevator, 24hr standby generator, fibre-optic internet, and 6 parking bays.",
                    PropertyType = PropertyType.Office, Condition = PropertyCondition.NewlyBuilt, Furnishing = FurnishingType.Serviced,
                    StreetAddress = "29 Isaac John Street", EstateName = "Emerald Business Plaza", Neighbourhood = "Ikeja GRA", CityOrLga = "Ikeja", State = "Lagos",
                    Latitude = 6.5795, Longitude = 3.3578, Bedrooms = 1, Bathrooms = 2, Toilets = 3, FloorAreaSqm = 180m,
                    FloorLevel = "2nd Floor", TotalFloorsInBuilding = 4,
                    AskingRent = 6500000m, ServiceCharge = 1200000m, ServiceChargeBreakdown = "Business-hours diesel generator, elevator, janitorial, security & LAWMA",
                    CautionDeposit = 500000m, LegalFeeAmount = 325000m, AgencyFeeAmount = 0m, TotalInitialPackage = 8525000m,
                    RentFrequency = RentFrequency.Annual, IsServiced = true, IsNewlyBuilt = true, AllRoomsEnSuite = false,
                    IsGatedEstate = true, HasPrepaidMeter = true, HasBoreholeWater = true, HasWaterTreatment = true, Has24HrSecurity = true,
                    HasStandbyGenerator = true, HasFittedKitchen = true, HasPopCeiling = true, HasElevator = true, HasCctv = true, HasFibreInternet = true, IsTarredRoadAccess = true,
                    ParkingSpaces = 6,
                    FacilitiesJson = JsonSerializer.Serialize(new[] { "Commercial Office", "Elevator", "Standby Generator", "6 Parking Spaces", "Fibre Internet", "CCTV" }),
                    AttributionType = "DirectLandlord", AttributionName = org.Name, IsVerifiedSource = true
                }, "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=900&q=80")
            };

            foreach (var (listing, img) in extraListings)
            {
                db.PropertyListings.Add(listing);
                db.ListingImages.Add(new ListingImage
                {
                    PropertyListingId = listing.Id,
                    Url = img,
                    Caption = listing.Title,
                    IsCover = true,
                    SortOrder = 1
                });

                var val = await valuationEngine.EvaluateAsync(new ValuationSubjectInput(
                    listing.Title, listing.State, listing.CityOrLga, listing.Neighbourhood, listing.EstateName,
                    listing.PropertyType, listing.Condition, listing.Furnishing, listing.Bedrooms, listing.Bathrooms,
                    listing.FloorAreaSqm, listing.AskingRent, listing.RentFrequency, listing.Latitude, listing.Longitude,
                    listing.Has24HrSecurity, listing.HasStandbyGenerator, listing.Id), ct);
                db.PropertyValuations.Add(val);
                listing.LatestValuationId = val.Id;
            }
            changed = true;
        }

        // 2. Backfill NPC PropertyRef, Subtype, Package & Feature Metadata on all existing seeded listings
        var allListings = await db.PropertyListings.ToListAsync(ct);
        int seq = 1001;
        foreach (var l in allListings.OrderBy(x => x.CreatedAtUtc))
        {
            if (string.IsNullOrWhiteSpace(l.PropertyRef))
            {
                l.PropertyRef = $"OGL-RNT-{seq++}";
                changed = true;
            }
            else
            {
                seq++;
            }

            if (string.IsNullOrWhiteSpace(l.LettingCategory))
            {
                l.LettingCategory = l.PropertyType is PropertyType.Office or PropertyType.Shop or PropertyType.Warehouse or PropertyType.CommercialPremises
                    ? "CommercialRent"
                    : "ResidentialRent";
                changed = true;
            }

            if (l.PropertySubtype == "Standard Flat / Apartment" || string.IsNullOrWhiteSpace(l.PropertySubtype))
            {
                string inferred = l.PropertyType switch
                {
                    PropertyType.Duplex => l.Title.Contains("Terrace", StringComparison.OrdinalIgnoreCase) ? "Terraced Duplex" : "Semi-Detached Duplex",
                    PropertyType.DetachedHouse => "Detached Duplex",
                    PropertyType.SemiDetachedHouse => "Semi-Detached Duplex",
                    PropertyType.Bungalow => "Detached Bungalow",
                    PropertyType.StudioSelfContain => "Self Contain (Studio)",
                    PropertyType.ServicedApartment => "Serviced Apartment",
                    PropertyType.Office => "Office Space",
                    PropertyType.Shop => "Shop",
                    _ => l.Bedrooms == 1 ? "Mini Flat (Room & Parlour)" : "Block of Flats"
                };
                if (l.PropertySubtype != inferred)
                {
                    l.PropertySubtype = inferred;
                    changed = true;
                }
            }

            if (string.IsNullOrWhiteSpace(l.FloorLevel))
            {
                l.FloorLevel = l.PropertyType is PropertyType.Duplex or PropertyType.DetachedHouse or PropertyType.SemiDetachedHouse
                    ? "Entire Building"
                    : l.Title.Contains("Upstairs", StringComparison.OrdinalIgnoreCase) ? "1st Floor (Upstairs)" : "Ground / 1st Floor";
                changed = true;
            }

            if (l.Condition == PropertyCondition.NewlyBuilt && !l.IsNewlyBuilt)
            {
                l.IsNewlyBuilt = true;
                changed = true;
            }

            if ((l.HasStandbyGenerator || l.ServiceCharge >= 450000m) && !l.IsServiced)
            {
                l.IsServiced = true;
                changed = true;
            }

            if (l.Title.Contains("Terrace Duplex", StringComparison.OrdinalIgnoreCase) ||
                (l.FacilitiesJson != null && l.FacilitiesJson.Contains("BQ", StringComparison.OrdinalIgnoreCase)))
            {
                if (!l.HasBoysQuarters)
                {
                    l.HasBoysQuarters = true;
                    l.BoysQuartersRooms = Math.Max(1, l.BoysQuartersRooms);
                    changed = true;
                }
            }

            if (l.LegalFeeAmount <= 0m)
            {
                l.LegalFeeAmount = decimal.Round(l.AskingRent * 0.05m, 2);
                changed = true;
            }

            if (l.AgencyFeeAmount <= 0m && !string.Equals(l.AttributionType, "DirectLandlord", StringComparison.OrdinalIgnoreCase))
            {
                l.AgencyFeeAmount = decimal.Round(l.AskingRent * 0.10m, 2);
                changed = true;
            }

            decimal expectedTotal = l.AskingRent + l.ServiceCharge + l.CautionDeposit + l.LegalFeeAmount + l.AgencyFeeAmount;
            if (l.TotalInitialPackage != expectedTotal)
            {
                l.TotalInitialPackage = expectedTotal;
                changed = true;
            }

            if (string.IsNullOrWhiteSpace(l.ServiceChargeBreakdown) && l.ServiceCharge > 0)
            {
                l.ServiceChargeBreakdown = "Estate security, treated borehole water, common-area lighting & waste disposal";
                changed = true;
            }
        }

        if (changed)
            await db.SaveChangesAsync(ct);
    }

    private static async Task EnsureTenancyLifecycleSamplesAsync(OgaLandLordDbContext db, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        bool changed = false;

        // Ensure Funke's primary tenancy on Flat 1A is active & ongoing for current calendar year
        var funkeTenancy = await db.Tenancies
            .Include(t => t.Tenant)
            .FirstOrDefaultAsync(t => t.Tenant != null && t.Tenant.Email == "abiola.sheikh+4@gmail.com", ct);

        if (funkeTenancy is not null && funkeTenancy.EndDateUtc < now)
        {
            funkeTenancy.StartDateUtc = now.AddMonths(-5);
            funkeTenancy.EndDateUtc = now.AddMonths(7);
            funkeTenancy.Status = TenancyStatus.Active;
            changed = true;
        }

        // Ensure at least one historical/expired tenancy exists so Ongoing vs Expired views both show realistic records
        bool hasExpiredSample = await db.Tenancies.AnyAsync(
            t => t.Status == TenancyStatus.Expired || t.Status == TenancyStatus.Terminated || t.EndDateUtc < now, ct);

        if (!hasExpiredSample)
        {
            var org = await db.Organisations.AsNoTracking().FirstOrDefaultAsync(ct);
            var vacantUnit = await db.Units.AsNoTracking()
                .FirstOrDefaultAsync(u => org != null && u.OrganisationId == org.Id && u.UnitNumber == "Flat 2B" && !u.IsDeleted, ct);

            if (org is not null && vacantUnit is not null)
            {
                var pastTenant = new Tenant
                {
                    OrganisationId = org.Id,
                    FullName = "Kunle Adebayo",
                    Email = "abiola.sheikh+past@gmail.com",
                    PhoneNumber = "+2348091112233",
                    PortalConsentAccepted = true,
                    PortalConsentAcceptedAtUtc = now.AddMonths(-15),
                    ContactVerified = true
                };
                db.Tenants.Add(pastTenant);

                var expiredTenancy = new Tenancy
                {
                    OrganisationId = org.Id,
                    PropertyId = vacantUnit.PropertyId,
                    UnitId = vacantUnit.Id,
                    TenantId = pastTenant.Id,
                    StartDateUtc = now.AddMonths(-15),
                    EndDateUtc = now.AddMonths(-3),
                    RentAmount = 2900000.00m,
                    RentFrequency = RentFrequency.Annual,
                    SecurityDepositAmount = 250000.00m,
                    ServiceChargeAmount = 400000.00m,
                    Status = TenancyStatus.Expired,
                    CurrentTermVersion = 1
                };
                db.Tenancies.Add(expiredTenancy);
                changed = true;
            }
        }

        if (changed)
            await db.SaveChangesAsync(ct);
    }

    public static async Task EnsureAnnualSubscriptionPlansAsync(IAppDbContext db, CancellationToken ct = default)
    {
        bool changed = false;
        var plans = await db.SubscriptionPlans.ToListAsync(ct);

        // 1. Ensure Landlord Freemium Package exists
        var landlordFree = plans.FirstOrDefault(p => p.Code == "LANDLORD_FREEMIUM");
        if (landlordFree is null)
        {
            landlordFree = new SubscriptionPlan
            {
                Name = "Landlord Freemium",
                Code = "LANDLORD_FREEMIUM",
                Audience = "Landlord",
                IsFreemium = true,
                Description = "Free entry package for individual landlords managing 1 property and up to 2 apartments.",
                MonthlyPrice = 0m,
                AnnualPrice = 0m,
                MaxProperties = 1,
                MaxUnits = 2,
                MaxStaffAccounts = 0,
                MonthlyAiRequestsAllowance = 3,
                ActiveMarketplaceListingsAllowance = 1,
                StorageQuotaMb = 256,
                IncludesAdvancedReports = false,
                FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(SubscriptionFeatureCatalog.LandlordFreemiumDefaults),
                SortOrder = 1,
                IsActive = true
            };
            db.SubscriptionPlans.Add(landlordFree);
            plans.Add(landlordFree);
            changed = true;
        }

        // 2. Ensure Tenant Freemium Package exists
        var tenantFree = plans.FirstOrDefault(p => p.Code == "TENANT_FREEMIUM");
        if (tenantFree is null)
        {
            tenantFree = new SubscriptionPlan
            {
                Name = "Tenant Freemium",
                Code = "TENANT_FREEMIUM",
                Audience = "Tenant",
                IsFreemium = true,
                Description = "Free forever tenant package for managing rented apartment tenancy, rent receipts, agreements, and photo-backed maintenance.",
                MonthlyPrice = 0m,
                AnnualPrice = 0m,
                MaxProperties = 0,
                MaxUnits = 0,
                MaxStaffAccounts = 0,
                MonthlyAiRequestsAllowance = 5,
                ActiveMarketplaceListingsAllowance = 0,
                StorageQuotaMb = 512,
                IncludesAdvancedReports = false,
                FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(SubscriptionFeatureCatalog.TenantFreemiumDefaults),
                SortOrder = 1,
                IsActive = true
            };
            db.SubscriptionPlans.Add(tenantFree);
            plans.Add(tenantFree);
            changed = true;
        }

        // 3. Tenants no longer subscribe to recurring/fixed-pass packages (Tenants purchase AI Credits on demand).
        //    Deactivate any legacy paid Tenant subscription package if present.
        foreach (var legacyTenantPaid in plans.Where(p => p.Audience == "Tenant" && !p.IsFreemium && p.IsActive))
        {
            legacyTenantPaid.IsActive = false;
            changed = true;
        }

        foreach (var p in plans)
        {
            if (p.MonthlyPrice != 0m)
            {
                p.MonthlyPrice = 0m;
                changed = true;
            }
            if (string.IsNullOrWhiteSpace(p.Audience))
            {
                p.Audience = p.Code.StartsWith("TENANT", StringComparison.OrdinalIgnoreCase) ? "Tenant" : "Landlord";
                changed = true;
            }
            if (string.IsNullOrWhiteSpace(p.FeaturesJson) || p.FeaturesJson == "[]")
            {
                var defaults = SubscriptionFeatureCatalog.ParseFeatures(null, p.Audience, p.IsFreemium, p.Code);
                p.FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(defaults);
                changed = true;
            }
            if (p.Code == "TENANT_HOUSE_HUNTING" && p.ValidityDays == 365)
            {
                p.ValidityDays = 30;
                p.IncludedActiveRequests = 2;
                changed = true;
            }
            if (p.Code == "STARTER" && p.SortOrder == 10) { p.SortOrder = 2; changed = true; }
            if (p.Code == "GROWTH" && p.SortOrder == 10) { p.SortOrder = 3; changed = true; }
            if (p.Code == "ENTERPRISE" && p.SortOrder == 10) { p.SortOrder = 4; changed = true; }
        }

        var orgSubs = await db.OrganisationSubscriptions
            .Where(s => s.BillingCycle != "Annual" && s.BillingCycle != "Free Forever")
            .ToListAsync(ct);
        foreach (var s in orgSubs)
        {
            s.BillingCycle = "Annual";
            changed = true;
        }

        if (changed)
            await db.SaveChangesAsync(ct);
    }

    private static async Task EnsureSeededUnitChargesAndBillsAsync(OgaLandLordDbContext db, CancellationToken ct)
    {
        if (await db.UnitBills.AnyAsync(ct))
            return;

        var units = await db.Units.Where(u => !u.IsDeleted).ToListAsync(ct);
        foreach (var u in units)
        {
            if (u.LegalFeeAmount <= 0m)
                u.LegalFeeAmount = decimal.Round(u.StandardRentAmount * 0.10m, 2); // Standard 10% legal & agreement

            if (u.UnitNumber == "Flat 2B" || u.UnitNumber == "Terrace Duplex 2")
            {
                u.IsMarkedVacant = true;
                u.VacantDateUtc ??= DateTime.UtcNow.Date;
            }

            db.UnitOtherCharges.AddRange(
                new UnitOtherCharge
                {
                    OrganisationId = u.OrganisationId,
                    PropertyId = u.PropertyId,
                    UnitId = u.Id,
                    ChargeName = "Legal & Agreement Documentation",
                    Amount = u.LegalFeeAmount,
                    IsRefundable = false,
                    Notes = "Tenancy agreement preparation & filing"
                },
                new UnitOtherCharge
                {
                    OrganisationId = u.OrganisationId,
                    PropertyId = u.PropertyId,
                    UnitId = u.Id,
                    ChargeName = "Security & Damages Deposit",
                    Amount = u.CautionDepositAmount > 0 ? u.CautionDepositAmount : 250000m,
                    IsRefundable = true,
                    Notes = "Refundable at exit subject to physical inspection"
                }
            );

            db.UnitBills.AddRange(
                new UnitBill
                {
                    OrganisationId = u.OrganisationId,
                    PropertyId = u.PropertyId,
                    UnitId = u.Id,
                    BillName = "Treated Water Supply",
                    Category = "Water",
                    Amount = 15000.00m,
                    Cycle = RentFrequency.Monthly,
                    IsMandatory = true
                },
                new UnitBill
                {
                    OrganisationId = u.OrganisationId,
                    PropertyId = u.PropertyId,
                    UnitId = u.Id,
                    BillName = "24/7 Estate Security Levy",
                    Category = "Security",
                    Amount = 25000.00m,
                    Cycle = RentFrequency.Monthly,
                    IsMandatory = true
                },
                new UnitBill
                {
                    OrganisationId = u.OrganisationId,
                    PropertyId = u.PropertyId,
                    UnitId = u.Id,
                    BillName = "Waste Disposal (LAWMA)",
                    Category = "Waste",
                    Amount = 5000.00m,
                    Cycle = RentFrequency.Monthly,
                    IsMandatory = true
                }
            );
        }

        if (units.Count > 0)
            await db.SaveChangesAsync(ct);
    }
}
