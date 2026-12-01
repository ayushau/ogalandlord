using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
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

namespace OgaLandLord.Infrastructure.Persistence;

public class OgaLandLordDbContext : DbContext, IAppDbContext
{
    public OgaLandLordDbContext(DbContextOptions<OgaLandLordDbContext> options) : base(options)
    {
    }

    // 1. identity
    public DbSet<User> Users => Set<User>();
    public DbSet<UserProfile> UserProfiles => Set<UserProfile>();
    public DbSet<UserSession> UserSessions => Set<UserSession>();
    public DbSet<UserDevice> UserDevices => Set<UserDevice>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<Permission> Permissions => Set<Permission>();
    public DbSet<UserRoleAssignment> UserRoleAssignments => Set<UserRoleAssignment>();
    public DbSet<RegistrationOtpChallenge> RegistrationOtpChallenges => Set<RegistrationOtpChallenge>();

    // 2. organisation
    public DbSet<Organisation> Organisations => Set<Organisation>();
    public DbSet<OrganisationSetting> OrganisationSettings => Set<OrganisationSetting>();
    public DbSet<UserOrganisationMembership> UserOrganisationMemberships => Set<UserOrganisationMembership>();
    public DbSet<OrganisationStaffInvitation> OrganisationStaffInvitations => Set<OrganisationStaffInvitation>();

    // 3. property
    public DbSet<Property> Properties => Set<Property>();
    public DbSet<Building> Buildings => Set<Building>();
    public DbSet<Unit> Units => Set<Unit>();
    public DbSet<UnitOtherCharge> UnitOtherCharges => Set<UnitOtherCharge>();
    public DbSet<UnitBill> UnitBills => Set<UnitBill>();
    public DbSet<PropertyAmenity> PropertyAmenities => Set<PropertyAmenity>();
    public DbSet<UnitAmenity> UnitAmenities => Set<UnitAmenity>();
    public DbSet<PropertyImage> PropertyImages => Set<PropertyImage>();
    public DbSet<PropertyDocument> PropertyDocuments => Set<PropertyDocument>();

    // 4. tenancy
    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<TenantInvitation> TenantInvitations => Set<TenantInvitation>();
    public DbSet<Tenancy> Tenancies => Set<Tenancy>();
    public DbSet<TenancyTerm> TenancyTerms => Set<TenancyTerm>();
    public DbSet<TenancyRenewal> TenancyRenewals => Set<TenancyRenewal>();
    public DbSet<TenancyDocument> TenancyDocuments => Set<TenancyDocument>();

    // 5. agreement
    public DbSet<AgreementTemplate> AgreementTemplates => Set<AgreementTemplate>();
    public DbSet<Agreement> Agreements => Set<Agreement>();
    public DbSet<AgreementVersion> AgreementVersions => Set<AgreementVersion>();
    public DbSet<AgreementAcknowledgement> AgreementAcknowledgements => Set<AgreementAcknowledgement>();

    // 6. finance
    public DbSet<RentSchedule> RentSchedules => Set<RentSchedule>();
    public DbSet<RentObligation> RentObligations => Set<RentObligation>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<PaymentAllocation> PaymentAllocations => Set<PaymentAllocation>();
    public DbSet<FinancialTransaction> FinancialTransactions => Set<FinancialTransaction>();
    public DbSet<Receipt> Receipts => Set<Receipt>();
    public DbSet<Deposit> Deposits => Set<Deposit>();
    public DbSet<Refund> Refunds => Set<Refund>();
    public DbSet<Expense> Expenses => Set<Expense>();
    public DbSet<PaymentReconciliation> PaymentReconciliations => Set<PaymentReconciliation>();
    public DbSet<TenancyBill> TenancyBills => Set<TenancyBill>();

    // 7. maintenance
    public DbSet<MaintenanceRequest> MaintenanceRequests => Set<MaintenanceRequest>();
    public DbSet<MaintenanceAttachment> MaintenanceAttachments => Set<MaintenanceAttachment>();
    public DbSet<MaintenanceAssignment> MaintenanceAssignments => Set<MaintenanceAssignment>();
    public DbSet<MaintenanceUpdate> MaintenanceUpdates => Set<MaintenanceUpdate>();
    public DbSet<MaintenanceCost> MaintenanceCosts => Set<MaintenanceCost>();

    // 8. communication
    public DbSet<Conversation> Conversations => Set<Conversation>();
    public DbSet<ConversationMember> ConversationMembers => Set<ConversationMember>();
    public DbSet<Message> Messages => Set<Message>();
    public DbSet<MessageAttachment> MessageAttachments => Set<MessageAttachment>();
    public DbSet<Announcement> Announcements => Set<Announcement>();

    // 9. marketplace
    public DbSet<PropertyListing> PropertyListings => Set<PropertyListing>();
    public DbSet<ListingImage> ListingImages => Set<ListingImage>();
    public DbSet<ListingEnquiry> ListingEnquiries => Set<ListingEnquiry>();
    public DbSet<ListingReport> ListingReports => Set<ListingReport>();
    public DbSet<Agent> Agents => Set<Agent>();
    public DbSet<ListingModerationRecord> ListingModerationRecords => Set<ListingModerationRecord>();

    // 10. house_hunting
    public DbSet<HouseHuntingFeeConfig> HouseHuntingFeeConfigs => Set<HouseHuntingFeeConfig>();
    public DbSet<HouseHuntingPurchase> HouseHuntingPurchases => Set<HouseHuntingPurchase>();
    public DbSet<HouseHuntingEntitlement> HouseHuntingEntitlements => Set<HouseHuntingEntitlement>();
    public DbSet<HouseHuntingRequest> HouseHuntingRequests => Set<HouseHuntingRequest>();
    public DbSet<HouseHuntingCriteria> HouseHuntingCriteria => Set<HouseHuntingCriteria>();
    public DbSet<HouseHuntingLocation> HouseHuntingLocations => Set<HouseHuntingLocation>();
    public DbSet<HouseHuntingAmenity> HouseHuntingAmenities => Set<HouseHuntingAmenity>();
    public DbSet<HouseHuntingMatch> HouseHuntingMatches => Set<HouseHuntingMatch>();
    public DbSet<HouseHuntingAction> HouseHuntingActions => Set<HouseHuntingAction>();
    public DbSet<HouseHuntingShortlist> HouseHuntingShortlists => Set<HouseHuntingShortlist>();

    // 11. discovery
    public DbSet<ListingSource> ListingSources => Set<ListingSource>();
    public DbSet<SourceConnector> SourceConnectors => Set<SourceConnector>();
    public DbSet<ExternalListing> ExternalListings => Set<ExternalListing>();
    public DbSet<ListingSourceSnapshot> ListingSourceSnapshots => Set<ListingSourceSnapshot>();
    public DbSet<ListingDuplicate> ListingDuplicates => Set<ListingDuplicate>();
    public DbSet<DiscoveryRun> DiscoveryRuns => Set<DiscoveryRun>();
    public DbSet<DiscoveryRunItem> DiscoveryRunItems => Set<DiscoveryRunItem>();

    // 12. valuation
    public DbSet<ValuationRule> ValuationRules => Set<ValuationRule>();
    public DbSet<ValuationModel> ValuationModels => Set<ValuationModel>();
    public DbSet<PropertyValuation> PropertyValuations => Set<PropertyValuation>();
    public DbSet<ValuationComparable> ValuationComparables => Set<ValuationComparable>();
    public DbSet<LocationBenchmark> LocationBenchmarks => Set<LocationBenchmark>();
    public DbSet<ValuationHistory> ValuationHistories => Set<ValuationHistory>();
    public DbSet<MarketDataSnapshot> MarketDataSnapshots => Set<MarketDataSnapshot>();

    // 13. subscription
    public DbSet<SubscriptionPlan> SubscriptionPlans => Set<SubscriptionPlan>();
    public DbSet<OrganisationSubscription> OrganisationSubscriptions => Set<OrganisationSubscription>();
    public DbSet<SubscriptionPurchase> SubscriptionPurchases => Set<SubscriptionPurchase>();
    public DbSet<SubscriptionEntitlement> SubscriptionEntitlements => Set<SubscriptionEntitlement>();
    public DbSet<BillingRecord> BillingRecords => Set<BillingRecord>();

    // 14. ai
    public DbSet<AIModel> AIModels => Set<AIModel>();
    public DbSet<AIPromptVersion> AIPromptVersions => Set<AIPromptVersion>();
    public DbSet<AIRequest> AIRequests => Set<AIRequest>();
    public DbSet<AIUsageRecord> AIUsageRecords => Set<AIUsageRecord>();
    public DbSet<AIToolExecution> AIToolExecutions => Set<AIToolExecution>();
    public DbSet<TenantAiCreditWallet> TenantAiCreditWallets => Set<TenantAiCreditWallet>();
    public DbSet<TenantAiCreditPurchase> TenantAiCreditPurchases => Set<TenantAiCreditPurchase>();
    public DbSet<TenantAiCreditTransaction> TenantAiCreditTransactions => Set<TenantAiCreditTransaction>();

    // 15. notification
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<NotificationPreference> NotificationPreferences => Set<NotificationPreference>();
    public DbSet<NotificationDelivery> NotificationDeliveries => Set<NotificationDelivery>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();

    // 16. audit
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<SecurityEvent> SecurityEvents => Set<SecurityEvent>();
    public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();

    // 17. storage
    public DbSet<StoredFile> StoredFiles => Set<StoredFile>();
    public DbSet<FileAccessRecord> FileAccessRecords => Set<FileAccessRecord>();
    public DbSet<FileProcessingJob> FileProcessingJobs => Set<FileProcessingJob>();

    // 18. lookup
    public DbSet<NigeriaState> NigeriaStates => Set<NigeriaState>();
    public DbSet<NigeriaLga> NigeriaLgas => Set<NigeriaLga>();
    public DbSet<NigeriaNeighbourhood> NigeriaNeighbourhoods => Set<NigeriaNeighbourhood>();
    public DbSet<LookupItem> LookupItems => Set<LookupItem>();
    public DbSet<PlatformRuntimeSettings> PlatformRuntimeSettings => Set<PlatformRuntimeSettings>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // Enforce SRS §4.8 & §7.3: NUMERIC(18,2) across all decimal properties
        foreach (var entityType in modelBuilder.Model.GetEntityTypes())
        {
            foreach (var property in entityType.GetProperties())
            {
                if (property.ClrType == typeof(decimal) || property.ClrType == typeof(decimal?))
                {
                    property.SetPrecision(18);
                    property.SetScale(2);
                }
            }
        }

        // Map all 17 SRS logical schemas
        // 1. identity
        modelBuilder.Entity<User>(b => { b.ToTable("Users", "identity"); b.HasIndex(x => x.Email).IsUnique(); b.HasIndex(x => x.PhoneNumber).IsUnique(); });
        modelBuilder.Entity<UserProfile>(b => { b.ToTable("UserProfiles", "identity"); b.HasIndex(x => x.UserId).IsUnique(); });
        modelBuilder.Entity<UserSession>(b =>
        {
            b.ToTable("UserSessions", "identity");
            b.HasIndex(x => x.RefreshTokenHash);
            b.HasIndex(x => new { x.UserId, x.IsRevoked, x.ExpiresAtUtc });
        });
        modelBuilder.Entity<UserDevice>(b => { b.ToTable("UserDevices", "identity"); b.HasIndex(x => new { x.UserId, x.DeviceIdentifier }); });
        modelBuilder.Entity<Role>(b => b.ToTable("UserRoles", "identity"));
        modelBuilder.Entity<Permission>(b => { b.ToTable("Permissions", "identity"); b.HasIndex(x => x.Code).IsUnique(); });
        modelBuilder.Entity<UserRoleAssignment>(b => { b.ToTable("UserRoleAssignments", "identity"); b.HasIndex(x => x.UserId); });
        modelBuilder.Entity<RegistrationOtpChallenge>(b => { b.ToTable("RegistrationOtpChallenges", "identity"); b.HasIndex(x => x.Email); });

        // 2. organisation
        modelBuilder.Entity<Organisation>(b => { b.ToTable("Organisations", "organisation"); b.HasIndex(x => x.Slug).IsUnique(); });
        modelBuilder.Entity<OrganisationSetting>(b => { b.ToTable("OrganisationSettings", "organisation"); b.HasIndex(x => x.OrganisationId).IsUnique(); });
        modelBuilder.Entity<UserOrganisationMembership>(b =>
        {
            b.ToTable("UserOrganisationMemberships", "identity");
            b.HasIndex(x => new { x.OrganisationId, x.UserId }).IsUnique();
            b.HasIndex(x => new { x.UserId, x.IsActive, x.OrganisationId });
        });
        modelBuilder.Entity<OrganisationStaffInvitation>(b =>
        {
            b.ToTable("OrganisationStaff", "organisation");
            b.HasIndex(x => x.TokenHash);
            b.HasIndex(x => new { x.OrganisationId, x.IsAccepted });
        });

        // 3. property
        modelBuilder.Entity<Property>(b => { b.ToTable("Properties", "property"); b.HasIndex(x => new { x.OrganisationId, x.State, x.Neighbourhood }); });
        modelBuilder.Entity<Building>(b => b.ToTable("Buildings", "property"));
        modelBuilder.Entity<Unit>(b =>
        {
            b.ToTable("Units", "property");
            b.HasIndex(x => new { x.PropertyId, x.UnitNumber });
            b.HasIndex(x => new { x.OrganisationId, x.IsDeleted });
        });
        modelBuilder.Entity<UnitOtherCharge>(b => { b.ToTable("UnitOtherCharges", "property"); b.HasIndex(x => x.UnitId); });
        modelBuilder.Entity<UnitBill>(b => { b.ToTable("UnitBills", "property"); b.HasIndex(x => x.UnitId); });
        modelBuilder.Entity<PropertyAmenity>(b => b.ToTable("PropertyAmenities", "property"));
        modelBuilder.Entity<UnitAmenity>(b => b.ToTable("UnitAmenities", "property"));
        modelBuilder.Entity<PropertyImage>(b =>
        {
            b.ToTable("PropertyImages", "property");
            b.HasIndex(x => new { x.OrganisationId, x.UnitId, x.SortOrder });
        });
        modelBuilder.Entity<PropertyDocument>(b => b.ToTable("PropertyDocuments", "property"));

        // 4. tenancy
        modelBuilder.Entity<Tenant>(b => { b.ToTable("Tenants", "tenancy"); b.HasIndex(x => new { x.OrganisationId, x.Email }); b.HasIndex(x => x.UserId); });
        modelBuilder.Entity<TenantInvitation>(b =>
        {
            b.ToTable("TenantInvitations", "tenancy");
            b.HasIndex(x => x.TokenHash).IsUnique();
            b.HasIndex(x => new { x.OrganisationId, x.DraftTenancyId });
            b.HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.NoAction);
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.DraftTenancyId).IsRequired(false).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<Tenancy>(b =>
        {
            b.ToTable("Tenancies", "tenancy");
            b.HasIndex(x => new { x.UnitId, x.Status });
            b.HasIndex(x => new { x.OrganisationId, x.Status, x.EndDateUtc });
            b.HasOne(x => x.Tenant).WithMany(t => t.Tenancies).HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.NoAction);
            b.HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.NoAction);
            b.HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.NoAction);
            b.HasOne<Organisation>().WithMany().HasForeignKey(x => x.OrganisationId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<TenancyTerm>(b =>
        {
            b.ToTable("TenancyTerms", "tenancy");
            b.HasOne<Tenancy>().WithMany(t => t.Terms).HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<TenancyRenewal>(b =>
        {
            b.ToTable("TenancyRenewals", "tenancy");
            b.HasOne<Tenancy>().WithMany(t => t.Renewals).HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<TenancyDocument>(b =>
        {
            b.ToTable("TenancyDocuments", "tenancy");
            b.HasIndex(x => new { x.OrganisationId, x.TenancyId });
            b.HasOne<Tenancy>().WithMany(t => t.Documents).HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.Cascade);
        });

        // 5. agreement
        modelBuilder.Entity<AgreementTemplate>(b => b.ToTable("AgreementTemplates", "agreement"));
        modelBuilder.Entity<Agreement>(b =>
        {
            b.ToTable("Agreements", "agreement");
            b.HasIndex(x => new { x.OrganisationId, x.TenancyId });
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<AgreementVersion>(b =>
        {
            b.ToTable("AgreementVersions", "agreement");
            b.HasOne<Agreement>().WithMany(a => a.Versions).HasForeignKey(x => x.AgreementId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<AgreementAcknowledgement>(b =>
        {
            b.ToTable("AgreementAcknowledgements", "agreement");
            b.HasOne<Agreement>().WithMany(a => a.Acknowledgements).HasForeignKey(x => x.AgreementId).OnDelete(DeleteBehavior.Cascade);
        });

        // 6. finance
        modelBuilder.Entity<RentSchedule>(b =>
        {
            b.ToTable("RentSchedules", "finance");
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<RentObligation>(b =>
        {
            b.ToTable("RentObligations", "finance");
            b.HasIndex(x => new { x.OrganisationId, x.Status, x.DueDateUtc });
            b.HasIndex(x => x.TenancyId);
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<TenancyBill>(b =>
        {
            b.ToTable("TenancyBills", "finance");
            b.HasIndex(x => new { x.OrganisationId, x.Status, x.DueDateUtc });
            b.HasIndex(x => new { x.TenancyId, x.DueDateUtc });
            b.HasIndex(x => new { x.TenancyId, x.UnitBillId, x.DueDateUtc }).IsUnique().HasFilter("\"UnitBillId\" IS NOT NULL");
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<Payment>(b =>
        {
            b.ToTable("Payments", "finance");
            b.HasIndex(x => x.PaymentReference).IsUnique();
            b.HasIndex(x => new { x.OrganisationId, x.Status, x.PaidAtUtc });
            b.HasIndex(x => x.PayerUserId);
        });
        modelBuilder.Entity<PaymentAllocation>(b => b.ToTable("PaymentAllocations", "finance"));
        modelBuilder.Entity<FinancialTransaction>(b => { b.ToTable("FinancialTransactions", "finance"); b.HasIndex(x => new { x.OrganisationId, x.CreatedAtUtc }); });
        modelBuilder.Entity<Receipt>(b => { b.ToTable("Receipts", "finance"); b.HasIndex(x => x.ReceiptNumber).IsUnique(); b.HasIndex(x => x.OrganisationId); });
        modelBuilder.Entity<Deposit>(b =>
        {
            b.ToTable("Deposits", "finance");
            b.HasIndex(x => x.OrganisationId);
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<Refund>(b => b.ToTable("Refunds", "finance"));
        modelBuilder.Entity<Expense>(b => { b.ToTable("Expenses", "finance"); b.HasIndex(x => new { x.OrganisationId, x.IncurredDateUtc }); });
        modelBuilder.Entity<PaymentReconciliation>(b => { b.ToTable("PaymentReconciliations", "finance"); b.HasIndex(x => x.EventId).IsUnique(); });

        // 7. maintenance
        modelBuilder.Entity<MaintenanceRequest>(b =>
        {
            b.ToTable("MaintenanceRequests", "maintenance");
            b.HasIndex(x => x.TicketNumber).IsUnique();
            b.HasIndex(x => new { x.OrganisationId, x.Status, x.CreatedAtUtc });
            b.HasIndex(x => x.TenancyId);
            b.HasOne<Tenancy>().WithMany().HasForeignKey(x => x.TenancyId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<MaintenanceAttachment>(b => b.ToTable("MaintenanceAttachments", "maintenance"));
        modelBuilder.Entity<MaintenanceAssignment>(b => b.ToTable("MaintenanceAssignments", "maintenance"));
        modelBuilder.Entity<MaintenanceUpdate>(b => b.ToTable("MaintenanceUpdates", "maintenance"));
        modelBuilder.Entity<MaintenanceCost>(b => b.ToTable("MaintenanceCosts", "maintenance"));

        // 8. communication
        modelBuilder.Entity<Conversation>(b => { b.ToTable("Conversations", "communication"); b.HasIndex(x => new { x.OrganisationId, x.LastMessageAtUtc }); });
        modelBuilder.Entity<ConversationMember>(b =>
        {
            b.ToTable("ConversationMembers", "communication");
            b.HasIndex(x => new { x.ConversationId, x.UserId }).IsUnique();
            b.HasIndex(x => new { x.UserId, x.IsBlocked, x.ConversationId });
        });
        modelBuilder.Entity<Message>(b => { b.ToTable("Messages", "communication"); b.HasIndex(x => new { x.ConversationId, x.CreatedAtUtc }); });
        modelBuilder.Entity<MessageAttachment>(b => b.ToTable("MessageAttachments", "communication"));
        modelBuilder.Entity<Announcement>(b => { b.ToTable("Announcements", "communication"); b.HasIndex(x => new { x.OrganisationId, x.CreatedAtUtc }); });

        // 9. marketplace
        modelBuilder.Entity<PropertyListing>(b =>
        {
            b.ToTable("PropertyListings", "marketplace");
            b.HasIndex(x => x.Slug).IsUnique();
            b.HasIndex(x => new { x.Status, x.State, x.Neighbourhood, x.Bedrooms, x.AskingRent });
        });
        modelBuilder.Entity<ListingImage>(b => b.ToTable("ListingImages", "marketplace"));
        modelBuilder.Entity<ListingEnquiry>(b => b.ToTable("ListingEnquiries", "marketplace"));
        modelBuilder.Entity<ListingReport>(b => b.ToTable("ListingReports", "marketplace"));
        modelBuilder.Entity<Agent>(b => b.ToTable("Agents", "marketplace"));
        modelBuilder.Entity<ListingModerationRecord>(b => b.ToTable("ListingModerationRecords", "marketplace"));

        // 10. house_hunting
        modelBuilder.Entity<HouseHuntingFeeConfig>(b => b.ToTable("HouseHuntingFeeConfigs", "house_hunting"));
        modelBuilder.Entity<HouseHuntingPurchase>(b => { b.ToTable("HouseHuntingPurchases", "house_hunting"); b.HasIndex(x => x.PaymentReference).IsUnique(); });
        modelBuilder.Entity<HouseHuntingEntitlement>(b => b.ToTable("HouseHuntingEntitlements", "house_hunting"));
        modelBuilder.Entity<HouseHuntingRequest>(b =>
        {
            b.ToTable("HouseHuntingRequests", "house_hunting");
            b.HasOne(x => x.Criteria).WithOne().HasForeignKey<HouseHuntingCriteria>(c => c.HouseHuntingRequestId);
        });
        modelBuilder.Entity<HouseHuntingCriteria>(b => b.ToTable("HouseHuntingCriteria", "house_hunting"));
        modelBuilder.Entity<HouseHuntingLocation>(b => b.ToTable("HouseHuntingLocations", "house_hunting"));
        modelBuilder.Entity<HouseHuntingAmenity>(b => b.ToTable("HouseHuntingAmenities", "house_hunting"));
        modelBuilder.Entity<HouseHuntingMatch>(b => b.ToTable("HouseHuntingMatches", "house_hunting"));
        modelBuilder.Entity<HouseHuntingAction>(b => b.ToTable("HouseHuntingActions", "house_hunting"));
        modelBuilder.Entity<HouseHuntingShortlist>(b => { b.ToTable("HouseHuntingShortlists", "house_hunting"); b.HasIndex(x => new { x.UserId, x.PropertyListingId }).IsUnique(); });

        // 11. discovery
        modelBuilder.Entity<ListingSource>(b => { b.ToTable("ListingSources", "discovery"); b.HasIndex(x => x.Code).IsUnique(); });
        modelBuilder.Entity<SourceConnector>(b => b.ToTable("SourceConnectors", "discovery"));
        modelBuilder.Entity<ExternalListing>(b => { b.ToTable("ExternalListings", "discovery"); b.HasIndex(x => new { x.ListingSourceId, x.ExternalRecordId }).IsUnique(); });
        modelBuilder.Entity<ListingSourceSnapshot>(b => b.ToTable("ListingSourceSnapshots", "discovery"));
        modelBuilder.Entity<ListingDuplicate>(b => b.ToTable("ListingDuplicates", "discovery"));
        modelBuilder.Entity<DiscoveryRun>(b => b.ToTable("DiscoveryRuns", "discovery"));
        modelBuilder.Entity<DiscoveryRunItem>(b => b.ToTable("DiscoveryRunItems", "discovery"));

        // 12. valuation
        modelBuilder.Entity<ValuationRule>(b => b.ToTable("ValuationRules", "valuation"));
        modelBuilder.Entity<ValuationModel>(b => b.ToTable("ValuationModels", "valuation"));
        modelBuilder.Entity<PropertyValuation>(b => b.ToTable("PropertyValuations", "valuation"));
        modelBuilder.Entity<ValuationComparable>(b => b.ToTable("ValuationComparables", "valuation"));
        modelBuilder.Entity<LocationBenchmark>(b => b.ToTable("LocationBenchmarks", "valuation"));
        modelBuilder.Entity<ValuationHistory>(b => b.ToTable("ValuationHistory", "valuation"));
        modelBuilder.Entity<MarketDataSnapshot>(b => b.ToTable("MarketDataSnapshots", "valuation"));

        // 13. subscription
        modelBuilder.Entity<SubscriptionPlan>(b => { b.ToTable("SubscriptionPlans", "subscription"); b.HasIndex(x => x.Code).IsUnique(); b.HasIndex(x => new { x.IsActive, x.Audience, x.SortOrder }); });
        modelBuilder.Entity<OrganisationSubscription>(b =>
        {
            b.ToTable("OrganisationSubscriptions", "organisation");
            b.HasIndex(x => new { x.OrganisationId, x.Status, x.ExpiresAtUtc });
            b.HasOne<Organisation>().WithMany().HasForeignKey(x => x.OrganisationId).OnDelete(DeleteBehavior.NoAction);
            b.HasOne(x => x.Plan).WithMany().HasForeignKey(x => x.SubscriptionPlanId).OnDelete(DeleteBehavior.NoAction);
        });
        modelBuilder.Entity<SubscriptionPurchase>(b => { b.ToTable("SubscriptionPurchases", "subscription"); b.HasIndex(x => x.PaymentReference).IsUnique(); });
        modelBuilder.Entity<SubscriptionEntitlement>(b => b.ToTable("SubscriptionEntitlements", "subscription"));
        modelBuilder.Entity<BillingRecord>(b => b.ToTable("BillingRecords", "subscription"));

        // 14. ai (preserve 6-decimal micro-USD and 4-decimal Naira precision for token pricing!)
        modelBuilder.Entity<AIModel>(b =>
        {
            b.ToTable("AIModels", "ai");
            b.Property(x => x.InputCostPer1kTokensUsd).HasPrecision(18, 6);
            b.Property(x => x.OutputCostPer1kTokensUsd).HasPrecision(18, 6);
        });
        modelBuilder.Entity<AIPromptVersion>(b => b.ToTable("AIPromptVersions", "ai"));
        modelBuilder.Entity<AIRequest>(b =>
        {
            b.ToTable("AIRequests", "ai");
            b.HasIndex(x => x.CreatedAtUtc);
            b.HasIndex(x => new { x.UserId, x.CreatedAtUtc });
        });
        modelBuilder.Entity<AIUsageRecord>(b =>
        {
            b.ToTable("AIUsageRecords", "ai");
            b.HasIndex(x => x.AIRequestId);
            b.HasIndex(x => new { x.UserId, x.CreatedAtUtc });
            b.HasOne<AIRequest>().WithMany().HasForeignKey(x => x.AIRequestId).OnDelete(DeleteBehavior.NoAction);
            b.Property(x => x.CreditsUsed).HasPrecision(18, 4);
            b.Property(x => x.CreditsBalanceAfter).HasPrecision(18, 4);
            b.Property(x => x.PricePerCreditNgn).HasPrecision(18, 2);
            b.Property(x => x.ProfitMarginPercent).HasPrecision(18, 2);
            b.Property(x => x.ChargedAmountNgn).HasPrecision(18, 4);
            b.Property(x => x.ChargedAmountUsd).HasPrecision(18, 6);
            b.Property(x => x.InputCostPer1kTokensUsd).HasPrecision(18, 6);
            b.Property(x => x.OutputCostPer1kTokensUsd).HasPrecision(18, 6);
            b.Property(x => x.EstimatedCostUsd).HasPrecision(18, 6);
            b.Property(x => x.UsdToNgnRate).HasPrecision(18, 2);
            b.Property(x => x.EstimatedCostNgn).HasPrecision(18, 4);
            b.Property(x => x.ProfitNgn).HasPrecision(18, 4);
            b.Property(x => x.ProfitUsd).HasPrecision(18, 6);
        });
        modelBuilder.Entity<AIToolExecution>(b => b.ToTable("AIToolExecutions", "ai"));
        modelBuilder.Entity<TenantAiCreditWallet>(b =>
        {
            b.ToTable("TenantAiCreditWallets", "ai");
            b.HasIndex(x => x.UserId).IsUnique();
            b.Property(x => x.BalanceCredits).HasPrecision(18, 4);
            b.Property(x => x.LiveBalanceCredits).HasPrecision(18, 4);
            b.Property(x => x.TestBalanceCredits).HasPrecision(18, 4);
            b.Property(x => x.TotalCreditsPurchased).HasPrecision(18, 4);
            b.Property(x => x.TotalCreditsUsed).HasPrecision(18, 4);
            b.Property(x => x.TotalAmountSpentNgn).HasPrecision(18, 2);
            b.Property(x => x.TotalLiveAmountSpentNgn).HasPrecision(18, 2);
        });
        modelBuilder.Entity<TenantAiCreditPurchase>(b =>
        {
            b.ToTable("TenantAiCreditPurchases", "ai");
            b.HasIndex(x => x.PaymentReference).IsUnique();
            b.HasIndex(x => new { x.UserId, x.CreatedAtUtc });
            b.Property(x => x.CreditsPurchased).HasPrecision(18, 4);
            b.Property(x => x.PricePerCreditNgn).HasPrecision(18, 2);
            b.Property(x => x.AmountPaidNgn).HasPrecision(18, 2);
        });
        modelBuilder.Entity<TenantAiCreditTransaction>(b =>
        {
            b.ToTable("TenantAiCreditTransactions", "ai");
            b.HasIndex(x => new { x.UserId, x.CreatedAtUtc });
            b.Property(x => x.CreditsDelta).HasPrecision(18, 4);
            b.Property(x => x.BalanceBefore).HasPrecision(18, 4);
            b.Property(x => x.BalanceAfter).HasPrecision(18, 4);
            b.Property(x => x.PricePerCreditNgn).HasPrecision(18, 2);
            b.Property(x => x.ProfitMarginPercent).HasPrecision(18, 2);
            b.Property(x => x.ChargedAmountNgn).HasPrecision(18, 4);
            b.Property(x => x.ProviderCostNgn).HasPrecision(18, 4);
            b.Property(x => x.ProfitNgn).HasPrecision(18, 4);
        });

        // 15. notification
        modelBuilder.Entity<Notification>(b =>
        {
            b.ToTable("Notifications", "notification");
            b.HasIndex(x => new { x.UserId, x.IsRead, x.CreatedAtUtc });
            b.HasIndex(x => new { x.UserId, x.DeduplicationKey });
        });
        modelBuilder.Entity<NotificationPreference>(b => { b.ToTable("NotificationPreferences", "notification"); b.HasIndex(x => x.UserId).IsUnique(); });
        modelBuilder.Entity<NotificationDelivery>(b => b.ToTable("NotificationDeliveries", "notification"));
        modelBuilder.Entity<PushSubscription>(b => b.ToTable("PushSubscriptions", "notification"));

        // 16. audit
        modelBuilder.Entity<AuditLog>(b =>
        {
            b.ToTable("AuditLogs", "audit");
            b.HasIndex(x => x.CreatedAtUtc);
            b.HasIndex(x => new { x.OrganisationId, x.CreatedAtUtc });
            b.HasIndex(x => new { x.Action, x.EntityId });
        });
        modelBuilder.Entity<SecurityEvent>(b => { b.ToTable("SecurityEvents", "audit"); b.HasIndex(x => x.CreatedAtUtc); });
        modelBuilder.Entity<OutboxMessage>(b => { b.ToTable("OutboxMessages", "audit"); b.HasIndex(x => x.ProcessedAtUtc); });

        // 17. storage
        modelBuilder.Entity<StoredFile>(b =>
        {
            b.ToTable("Files", "storage");
            b.HasIndex(x => x.ObjectKey);
            b.HasIndex(x => new { x.OrganisationId, x.UploadedByUserId, x.Status });
            b.HasIndex(x => new { x.Status, x.CreatedAtUtc });
        });
        modelBuilder.Entity<FileAccessRecord>(b => b.ToTable("FileAccessRecords", "storage"));
        modelBuilder.Entity<FileProcessingJob>(b => b.ToTable("FileProcessingJobs", "storage"));

        // 18. lookup
        modelBuilder.Entity<NigeriaState>(b =>
        {
            b.ToTable("NigeriaStates", "lookup");
            b.HasIndex(x => x.Code).IsUnique();
            b.HasIndex(x => x.Name).IsUnique();
        });
        modelBuilder.Entity<NigeriaLga>(b =>
        {
            b.ToTable("NigeriaLgas", "lookup");
            b.HasIndex(x => new { x.StateId, x.Name }).IsUnique();
            b.HasOne(x => x.State).WithMany(s => s.Lgas).HasForeignKey(x => x.StateId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<NigeriaNeighbourhood>(b =>
        {
            b.ToTable("NigeriaNeighbourhoods", "lookup");
            b.HasIndex(x => new { x.StateId, x.Name }).IsUnique();
            b.HasOne(x => x.State).WithMany(s => s.Neighbourhoods).HasForeignKey(x => x.StateId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<LookupItem>(b =>
        {
            b.ToTable("LookupItems", "lookup");
            b.HasIndex(x => new { x.Category, x.Code }).IsUnique();
        });
        modelBuilder.Entity<PlatformRuntimeSettings>(b =>
        {
            b.ToTable("PlatformRuntimeSettings", "lookup");
            b.Property(x => x.UsdToNgnExchangeRate).HasPrecision(18, 2);
            b.Property(x => x.OandaDailyBid).HasPrecision(18, 4);
            b.Property(x => x.OandaDailyAsk).HasPrecision(18, 4);
            b.Property(x => x.TenantPricePerCreditNgn).HasPrecision(18, 2);
            b.Property(x => x.TenantMinCreditPurchase).HasPrecision(18, 2);
            b.Property(x => x.TenantAiProfitMarginPercent).HasPrecision(18, 2);
        });
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        var now = DateTime.UtcNow;
        foreach (var entry in ChangeTracker.Entries<BaseEntity>())
        {
            if (entry.State == EntityState.Added)
            {
                if (entry.Entity.CreatedAtUtc == default)
                    entry.Entity.CreatedAtUtc = now;
                entry.Entity.UpdatedAtUtc = now;
            }
            else if (entry.State == EntityState.Modified)
            {
                // Enforce append-only immutability on FinancialTransaction rows (SRS §4.8 & §7.3)
                if (entry.Entity is FinancialTransaction)
                {
                    throw new InvalidOperationException("FinancialTransactions are strictly append-only. Use ReversalAdjustment records for corrections.");
                }
                entry.Entity.UpdatedAtUtc = now;
            }
            else if (entry.State == EntityState.Deleted && entry.Entity is FinancialTransaction)
            {
                throw new InvalidOperationException("FinancialTransactions cannot be deleted.");
            }
        }
        return base.SaveChangesAsync(cancellationToken);
    }
}
