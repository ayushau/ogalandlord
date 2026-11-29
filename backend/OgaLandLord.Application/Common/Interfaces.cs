using Microsoft.EntityFrameworkCore;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Agreements;
using OgaLandLord.Domain.Modules.AI;
using OgaLandLord.Domain.Modules.Audit;
using OgaLandLord.Domain.Modules.Communications;
using OgaLandLord.Domain.Modules.Discovery;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.HouseHunting;
using OgaLandLord.Domain.Modules.Identity;
using OgaLandLord.Domain.Modules.Lookups;
using OgaLandLord.Domain.Modules.Maintenance;
using OgaLandLord.Domain.Modules.Marketplace;
using OgaLandLord.Domain.Modules.Notifications;
using OgaLandLord.Domain.Modules.Organisations;
using OgaLandLord.Domain.Modules.Properties;
using OgaLandLord.Domain.Modules.Storage;
using OgaLandLord.Domain.Modules.Subscriptions;
using OgaLandLord.Domain.Modules.Tenancies;
using OgaLandLord.Domain.Modules.Valuation;

namespace OgaLandLord.Application.Common;

public interface IAppDbContext
{
    // Identity
    DbSet<User> Users { get; }
    DbSet<UserProfile> UserProfiles { get; }
    DbSet<UserSession> UserSessions { get; }
    DbSet<UserDevice> UserDevices { get; }
    DbSet<Role> Roles { get; }
    DbSet<Permission> Permissions { get; }
    DbSet<UserRoleAssignment> UserRoleAssignments { get; }
    DbSet<RegistrationOtpChallenge> RegistrationOtpChallenges { get; }

    // Organisations
    DbSet<Organisation> Organisations { get; }
    DbSet<OrganisationSetting> OrganisationSettings { get; }
    DbSet<UserOrganisationMembership> UserOrganisationMemberships { get; }
    DbSet<OrganisationStaffInvitation> OrganisationStaffInvitations { get; }

    // Properties
    DbSet<Property> Properties { get; }
    DbSet<Building> Buildings { get; }
    DbSet<Unit> Units { get; }
    DbSet<UnitOtherCharge> UnitOtherCharges { get; }
    DbSet<UnitBill> UnitBills { get; }
    DbSet<PropertyAmenity> PropertyAmenities { get; }
    DbSet<UnitAmenity> UnitAmenities { get; }
    DbSet<PropertyImage> PropertyImages { get; }
    DbSet<PropertyDocument> PropertyDocuments { get; }

    // Tenancies
    DbSet<Tenant> Tenants { get; }
    DbSet<TenantInvitation> TenantInvitations { get; }
    DbSet<Tenancy> Tenancies { get; }
    DbSet<TenancyTerm> TenancyTerms { get; }
    DbSet<TenancyRenewal> TenancyRenewals { get; }
    DbSet<TenancyDocument> TenancyDocuments { get; }

    // Agreements
    DbSet<AgreementTemplate> AgreementTemplates { get; }
    DbSet<Agreement> Agreements { get; }
    DbSet<AgreementVersion> AgreementVersions { get; }
    DbSet<AgreementAcknowledgement> AgreementAcknowledgements { get; }

    // Finance
    DbSet<RentSchedule> RentSchedules { get; }
    DbSet<RentObligation> RentObligations { get; }
    DbSet<Payment> Payments { get; }
    DbSet<PaymentAllocation> PaymentAllocations { get; }
    DbSet<FinancialTransaction> FinancialTransactions { get; }
    DbSet<Receipt> Receipts { get; }
    DbSet<Deposit> Deposits { get; }
    DbSet<Refund> Refunds { get; }
    DbSet<Expense> Expenses { get; }
    DbSet<PaymentReconciliation> PaymentReconciliations { get; }
    DbSet<TenancyBill> TenancyBills { get; }

    // Maintenance
    DbSet<MaintenanceRequest> MaintenanceRequests { get; }
    DbSet<MaintenanceAttachment> MaintenanceAttachments { get; }
    DbSet<MaintenanceAssignment> MaintenanceAssignments { get; }
    DbSet<MaintenanceUpdate> MaintenanceUpdates { get; }
    DbSet<MaintenanceCost> MaintenanceCosts { get; }

    // Communications
    DbSet<Conversation> Conversations { get; }
    DbSet<ConversationMember> ConversationMembers { get; }
    DbSet<Message> Messages { get; }
    DbSet<MessageAttachment> MessageAttachments { get; }
    DbSet<Announcement> Announcements { get; }

    // Marketplace
    DbSet<PropertyListing> PropertyListings { get; }
    DbSet<ListingImage> ListingImages { get; }
    DbSet<ListingEnquiry> ListingEnquiries { get; }
    DbSet<ListingReport> ListingReports { get; }
    DbSet<Agent> Agents { get; }
    DbSet<ListingModerationRecord> ListingModerationRecords { get; }

    // House Hunting
    DbSet<HouseHuntingFeeConfig> HouseHuntingFeeConfigs { get; }
    DbSet<HouseHuntingPurchase> HouseHuntingPurchases { get; }
    DbSet<HouseHuntingEntitlement> HouseHuntingEntitlements { get; }
    DbSet<HouseHuntingRequest> HouseHuntingRequests { get; }
    DbSet<HouseHuntingCriteria> HouseHuntingCriteria { get; }
    DbSet<HouseHuntingLocation> HouseHuntingLocations { get; }
    DbSet<HouseHuntingAmenity> HouseHuntingAmenities { get; }
    DbSet<HouseHuntingMatch> HouseHuntingMatches { get; }
    DbSet<HouseHuntingAction> HouseHuntingActions { get; }
    DbSet<HouseHuntingShortlist> HouseHuntingShortlists { get; }

    // Discovery
    DbSet<ListingSource> ListingSources { get; }
    DbSet<SourceConnector> SourceConnectors { get; }
    DbSet<ExternalListing> ExternalListings { get; }
    DbSet<ListingSourceSnapshot> ListingSourceSnapshots { get; }
    DbSet<ListingDuplicate> ListingDuplicates { get; }
    DbSet<DiscoveryRun> DiscoveryRuns { get; }
    DbSet<DiscoveryRunItem> DiscoveryRunItems { get; }

    // Valuation
    DbSet<ValuationRule> ValuationRules { get; }
    DbSet<ValuationModel> ValuationModels { get; }
    DbSet<PropertyValuation> PropertyValuations { get; }
    DbSet<ValuationComparable> ValuationComparables { get; }
    DbSet<LocationBenchmark> LocationBenchmarks { get; }
    DbSet<ValuationHistory> ValuationHistories { get; }
    DbSet<MarketDataSnapshot> MarketDataSnapshots { get; }

    // Subscriptions
    DbSet<SubscriptionPlan> SubscriptionPlans { get; }
    DbSet<OrganisationSubscription> OrganisationSubscriptions { get; }
    DbSet<SubscriptionPurchase> SubscriptionPurchases { get; }
    DbSet<SubscriptionEntitlement> SubscriptionEntitlements { get; }
    DbSet<BillingRecord> BillingRecords { get; }

    // AI
    DbSet<AIModel> AIModels { get; }
    DbSet<AIPromptVersion> AIPromptVersions { get; }
    DbSet<AIRequest> AIRequests { get; }
    DbSet<AIUsageRecord> AIUsageRecords { get; }
    DbSet<AIToolExecution> AIToolExecutions { get; }
    DbSet<TenantAiCreditWallet> TenantAiCreditWallets { get; }
    DbSet<TenantAiCreditPurchase> TenantAiCreditPurchases { get; }
    DbSet<TenantAiCreditTransaction> TenantAiCreditTransactions { get; }

    // Notifications
    DbSet<Notification> Notifications { get; }
    DbSet<NotificationPreference> NotificationPreferences { get; }
    DbSet<NotificationDelivery> NotificationDeliveries { get; }
    DbSet<PushSubscription> PushSubscriptions { get; }

    // Audit & Outbox
    DbSet<AuditLog> AuditLogs { get; }
    DbSet<SecurityEvent> SecurityEvents { get; }
    DbSet<OutboxMessage> OutboxMessages { get; }

    // Storage
    DbSet<StoredFile> StoredFiles { get; }
    DbSet<FileAccessRecord> FileAccessRecords { get; }
    DbSet<FileProcessingJob> FileProcessingJobs { get; }

    // Lookups & Geography
    DbSet<NigeriaState> NigeriaStates { get; }
    DbSet<NigeriaLga> NigeriaLgas { get; }
    DbSet<NigeriaNeighbourhood> NigeriaNeighbourhoods { get; }
    DbSet<LookupItem> LookupItems { get; }
    DbSet<PlatformRuntimeSettings> PlatformRuntimeSettings { get; }

    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}

public interface ICurrentUserContext
{
    Guid? UserId { get; }
    string? Email { get; }
    Guid? ActiveOrganisationId { get; }
    string CorrelationId { get; }
    string? IpAddress { get; }
    IReadOnlyList<SystemRole> Roles { get; }
    bool IsAuthenticated { get; }
    bool IsPlatformAdmin { get; }
    bool IsSupportAdmin => Roles.Contains(SystemRole.SupportAdministrator);
    bool IsAdminOrSupport => IsPlatformAdmin || IsSupportAdmin;
}

public interface ITokenService
{
    (string AccessToken, DateTime ExpiresAtUtc) GenerateAccessToken(User user, IEnumerable<SystemRole> roles, IEnumerable<Guid> orgIds);
    string GenerateSecureRandomToken(int byteLength = 32);
    string ComputeSha256(string rawValue);
    bool VerifyPkceS256(string codeVerifier, string expectedChallenge);
}

public interface IPasswordHasher
{
    string HashPassword(string password);
    bool VerifyPassword(string password, string hash);
}

public interface IAuditService
{
    void EnqueueAudit(string action, string entityType, string entityId, Guid? orgId = null, Guid? actorId = null, object? metadata = null);
    void EnqueueOutboxEvent(string routingKey, Guid resourceId, Guid? orgId = null, Guid? actorId = null, object? metadata = null, string exchange = "ogalandlord.events");
    void LogSecurityEvent(string category, string severity, string description, Guid? userId = null, string? ipAddress = null);
}

public record ConnectorSearchFilter(
    string? State,
    string? CityOrLga,
    string? Neighbourhood,
    PropertyType? PropertyType,
    int? MinBedrooms,
    int? MaxBedrooms,
    decimal? MinAnnualBudget,
    decimal? MaxAnnualBudget);

public record NormalisedConnectorListing(
    string ExternalRecordId,
    string SourceCode,
    string AttributionText,
    string SourceUrl,
    string Title,
    string RawDescription,
    PropertyType PropertyType,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    string? EstateName,
    string Neighbourhood,
    string CityOrLga,
    string State,
    double? Latitude,
    double? Longitude,
    int Bedrooms,
    int Bathrooms,
    decimal? FloorAreaSqm,
    decimal AskingRent,
    RentFrequency RentFrequency,
    Guid? InternalListingId = null,
    Guid? ExternalListingId = null);

/// <summary>
/// Authorised External & Internal Property Listing Connector Contract (SRS §14.1).
/// </summary>
public interface IPropertyListingConnector
{
    string ConnectorKey { get; }
    Task<IReadOnlyList<NormalisedConnectorListing>> SearchAsync(ConnectorSearchFilter filter, CancellationToken ct = default);
    Task<NormalisedConnectorListing?> GetDetailsAsync(string externalId, CancellationToken ct = default);
    Task<(ConnectorHealthStatus Status, string Message)> CheckHealthAsync(CancellationToken ct = default);
}

public record GatewayCheckoutSession(
    string Provider,
    string PaymentReference,
    string AuthorizationUrl,
    decimal Amount,
    string Currency,
    bool IsLiveMode = false,
    string? PublicKey = null,
    string? AccessCode = null);

public interface IPaymentGatewayService
{
    Task<GatewayCheckoutSession> InitiateCheckoutAsync(
        string provider,
        string email,
        decimal amountNgn,
        string reference,
        PaymentPurpose purpose,
        CancellationToken ct = default,
        Guid? subscriptionPlanId = null);
    bool VerifyWebhookSignature(string provider, string rawBody, string? signatureHeader);
    Task<(bool Verified, decimal AmountNgn, string Currency, string ProviderTxId)> VerifyTransactionServerSideAsync(string provider, string reference, CancellationToken ct = default);
}

public interface IFileStorageService
{
    Task<IReadOnlyList<string>> EnsureBucketFoldersProvisionedAsync(CancellationToken ct = default);
    Task<IReadOnlyList<string>> EnsureEntityFoldersAsync(Guid? userId, Guid? organisationId, CancellationToken ct = default);
    Task<(StoredFile FileRecord, string SignedUploadUrl)> CreateSignedUploadAsync(
        Guid userId,
        Guid? orgId,
        string fileName,
        string contentType,
        long sizeBytes,
        bool isPublic,
        string? scope = null,
        string? category = null,
        CancellationToken ct = default);
    Task<StoredFile> UploadDirectAsync(
        Guid userId,
        Guid? orgId,
        string fileName,
        string contentType,
        Stream contentStream,
        bool isPublic,
        string? scope = null,
        string? category = null,
        CancellationToken ct = default);
    Task<StoredFile> CompleteAndVerifyUploadAsync(Guid fileId, string? sha256Checksum, CancellationToken ct = default);
    Task<string> GenerateAuthorisedReadUrlAsync(StoredFile file, Guid accessorUserId, CancellationToken ct = default);
    Task<string> SignObjectReadUrlAsync(string objectKey, int expiryMinutes = 60, CancellationToken ct = default);
    Task<int> DeleteObjectsAsync(IEnumerable<string> objectKeys, IEnumerable<Guid>? deletedUserIds = null, CancellationToken ct = default);
    Task<object> GetStorageOverviewAsync(CancellationToken ct = default);
}

public interface IRealtimeMessenger
{
    Task BroadcastConversationMessageAsync(Guid conversationId, object messagePayload, CancellationToken ct = default);
    Task BroadcastTypingStatusAsync(Guid conversationId, Guid senderUserId, string senderName, bool isTyping, CancellationToken ct = default);
    Task SendUserNotificationAsync(Guid userId, object notificationPayload, CancellationToken ct = default);
}

public interface INotificationService
{
    Task NotifyUserAsync(
        Guid userId,
        Guid? orgId,
        string eventType,
        string title,
        string fullBody,
        string safePushPreviewText,
        string? actionRoute = null,
        string? deduplicationKey = null,
        CancellationToken ct = default,
        bool sendEmail = true);
}

public interface IEmailService
{
    Task<(bool Succeeded, string ProviderResponse)> SendTemplatedEmailAsync(
        string toEmail,
        string subject,
        string templateFileName,
        IDictionary<string, string> tokens,
        CancellationToken ct = default);
}

public record OandaDailyRateResult(
    decimal MidpointRate,
    decimal BidRate,
    decimal AskRate,
    string EffectiveDate,
    string SourceEndpoint,
    DateTime FetchedAtUtc);

public interface IOandaExchangeRateService
{
    Task<OandaDailyRateResult?> FetchLatestUsdToNgnRateAsync(CancellationToken ct = default);
    Task<OandaDailyRateResult?> SyncDailyUsdToNgnRateAsync(bool force = false, CancellationToken ct = default);
}

public record SecretItemStatusDto(
    string SecretId,
    string ConfigKey,
    string Category,
    string Description,
    bool RequiredInProduction,
    bool ExistsInGoogleSecretManager,
    bool HasLocalFallbackValue,
    string? LatestVersionName = null,
    string? Error = null);

public record GoogleSecretManagerHealthDto(
    bool Enabled,
    string ProjectId,
    string? ServiceAccountEmail,
    bool Connected,
    bool HasIamAccess,
    string StatusMessage,
    string? RequiredIamRemediation,
    IReadOnlyList<SecretItemStatusDto> Secrets);

public record SecretMigrationResultDto(
    bool Succeeded,
    string ProjectId,
    int UploadedOrVerifiedCount,
    int SkippedEmptyCount,
    bool ScrubbedLocalDevelopmentFiles,
    string Message,
    IReadOnlyList<string> UploadedSecretIds,
    string? ErrorDetails = null);

public interface ISecretVaultService
{
    bool IsEnabled { get; }
    string ProjectId { get; }
    string? GetCachedOrConfiguredSecret(string secretId, string? fallbackConfigKey = null);
    Task<string?> GetSecretAsync(string secretId, CancellationToken ct = default);
    Task<string> SetSecretAsync(string secretId, string secretValue, CancellationToken ct = default);
    Task<GoogleSecretManagerHealthDto> InspectHealthAsync(CancellationToken ct = default);
    Task<SecretMigrationResultDto> SyncLocalSecretsToGoogleSecretManagerAsync(bool scrubLocalDevelopmentFiles = true, CancellationToken ct = default);
}
