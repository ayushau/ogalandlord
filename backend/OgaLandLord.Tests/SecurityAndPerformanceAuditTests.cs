using System.Diagnostics;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using OgaLandLord.Api.Controllers;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.AI;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Application.Modules.Tenancies;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.AI;
using OgaLandLord.Domain.Modules.Communications;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.Identity;
using OgaLandLord.Domain.Modules.Lookups;
using OgaLandLord.Domain.Modules.Organisations;
using OgaLandLord.Domain.Modules.Properties;
using OgaLandLord.Domain.Modules.Storage;
using OgaLandLord.Domain.Modules.Subscriptions;
using OgaLandLord.Domain.Modules.Tenancies;
using OgaLandLord.Infrastructure.Connectors;
using OgaLandLord.Infrastructure.Persistence;
using OgaLandLord.Infrastructure.Services;

namespace OgaLandLord.Tests;

public class SecurityAndPerformanceAuditTests
{
    private sealed class AuditFakeUserContext : ICurrentUserContext
    {
        public Guid? UserId { get; set; } = Guid.NewGuid();
        public Guid? SessionId { get; set; }
        public string? Email { get; set; } = "audit@ogalandlord.ng";
        public Guid? ActiveOrganisationId { get; set; }
        public Guid? VerifiedOrganisationId { get; private set; }
        public void SetVerifiedOrganisationId(Guid orgId) => VerifiedOrganisationId = orgId;
        public string CorrelationId => "audit-corr-001";
        public string? IpAddress => "127.0.0.1";
        public IReadOnlyList<SystemRole> Roles { get; set; } = [SystemRole.OrganisationOwner];
        public bool IsAuthenticated { get; set; } = true;
        public bool IsPlatformAdmin { get; set; }
    }

    private sealed class FakeHostEnvironment(string envName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = envName;
        public string ApplicationName { get; set; } = "OgaLandLord.Api";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class NoOpRealtime : IRealtimeMessenger
    {
        public Task BroadcastConversationMessageAsync(Guid conversationId, object messagePayload, CancellationToken ct = default) => Task.CompletedTask;
        public Task BroadcastTypingStatusAsync(Guid conversationId, Guid senderUserId, string senderName, bool isTyping, CancellationToken ct = default) => Task.CompletedTask;
        public Task SendUserNotificationAsync(Guid userId, object notificationPayload, CancellationToken ct = default) => Task.CompletedTask;
    }

    private sealed class RecordingStorageService : IFileStorageService
    {
        public List<string> DeletedKeys { get; } = new();
        private readonly IAppDbContext _db;
        private readonly IAuditService _audit;

        public RecordingStorageService(IAppDbContext db, IAuditService audit)
        {
            _db = db;
            _audit = audit;
        }

        public Task<(StoredFile FileRecord, string SignedUploadUrl)> CreateSignedUploadAsync(
            Guid userId, Guid? orgId, string fileName, string contentType, long sizeBytes, bool isPublic = false, string? scope = null, string? category = null, CancellationToken ct = default) =>
            CreateFallbackGcs().CreateSignedUploadAsync(userId, orgId, fileName, contentType, sizeBytes, isPublic, scope, category, ct);

        public Task<StoredFile> UploadDirectAsync(
            Guid userId, Guid? orgId, string fileName, string contentType, Stream contentStream, bool isPublic = false, string? scope = null, string? category = null, CancellationToken ct = default) =>
            CreateFallbackGcs().UploadDirectAsync(userId, orgId, fileName, contentType, contentStream, isPublic, scope, category, ct);

        public Task<string> GenerateAuthorisedReadUrlAsync(StoredFile file, Guid accessorUserId, CancellationToken ct = default) =>
            Task.FromResult($"https://storage.ogalandlord.test/{file.ObjectKey}?sig=ok");

        public Task<string> SignObjectReadUrlAsync(string objectKey, int expiryMinutes = 60, CancellationToken ct = default) =>
            Task.FromResult($"https://storage.ogalandlord.test/{objectKey}?exp={expiryMinutes}");

        public Task<StoredFile> CompleteAndVerifyUploadAsync(Guid fileId, string? sha256Checksum, CancellationToken ct = default) =>
            CreateFallbackGcs().CompleteAndVerifyUploadAsync(fileId, sha256Checksum, ct);

        public Task<IReadOnlyList<string>> EnsureBucketFoldersProvisionedAsync(CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<string>>(Array.Empty<string>());

        public Task<IReadOnlyList<string>> EnsureEntityFoldersAsync(Guid? userId, Guid? organisationId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<string>>(Array.Empty<string>());

        public Task<object> GetStorageOverviewAsync(CancellationToken ct = default) =>
            Task.FromResult<object>(new { Enabled = false });

        public async Task<int> DeleteObjectsAsync(IEnumerable<string> objectKeysOrUrls, IEnumerable<Guid>? deletedUserIds = null, CancellationToken ct = default)
        {
            var keys = objectKeysOrUrls.Where(k => !string.IsNullOrWhiteSpace(k)).ToList();
            DeletedKeys.AddRange(keys);
            return await CreateFallbackGcs().DeleteObjectsAsync(keys, deletedUserIds, ct);
        }

        private GoogleCloudFileStorageService CreateFallbackGcs()
        {
            var cfg = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GoogleCloudStorage:Enabled"] = "false",
                ["Security:ShareSigningKey"] = "unit-test-hmac-signing-key-32-bytes-minimum!"
            }).Build();
            return new GoogleCloudFileStorageService(
                _db,
                new JwtAndPkceTokenService(cfg),
                _audit,
                cfg,
                NullLogger<GoogleCloudFileStorageService>.Instance);
        }
    }

    private static GroundedAIOrchestrator CreateAiOrchestrator(IAppDbContext db, IAuditService audit, IConfiguration cfg)
    {
        var val = new DeterministicValuationEngine(db);
        var notifs = new NotificationDispatchService(db, new NoOpRealtime(), null, cfg);
        var hh = new HouseHuntingDiscoveryService(db, val, Enumerable.Empty<IPropertyListingConnector>(), audit, notifs);
        return new GroundedAIOrchestrator(db, val, hh, audit, cfg, new HttpClient());
    }

    private static (
        OgaLandLordDbContext Db,
        AuditFakeUserContext UserCtx,
        IConfiguration Config,
        ITokenService Tokens,
        IPasswordHasher Hasher,
        IAuditService Audit,
        INotificationService Notifs,
        IEmailService Email,
        RecordingStorageService Storage) CreateAuditHarness(string? dbName = null)
    {
        var opts = new DbContextOptionsBuilder<OgaLandLordDbContext>()
            .UseInMemoryDatabase(dbName ?? $"ogl-sec-audit-{Guid.NewGuid():N}")
            .Options;
        var db = new OgaLandLordDbContext(opts);
        var cfg = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Jwt:SecretKey"] = "UnitTest-Strong-NonDefault-Jwt-Secret-Key-2026-Nigeria-998877!",
            ["Jwt:Issuer"] = "https://api.ogalandlord.ng",
            ["Jwt:Audience"] = "ogalandlord-clients",
            ["Jwt:AccessTokenMinutes"] = "15",
            ["Security:ShareSigningKey"] = "UnitTest-Strong-Share-Signing-Key-2026-Nigeria!",
            ["Security:AllowSandboxTestCodesInDev"] = "false",
            ["GoogleCloudStorage:Enabled"] = "false"
        }).Build();

        var userCtx = new AuditFakeUserContext();
        var tokens = new JwtAndPkceTokenService(cfg);
        var hasher = new BcryptPasswordHasher();
        var audit = new AuditAndOutboxService(db, userCtx);
        var email = new SmtpTemplatedEmailService(cfg, NullLogger<SmtpTemplatedEmailService>.Instance, db);
        var notifs = new NotificationDispatchService(db, new NoOpRealtime(), email, cfg);
        var storage = new RecordingStorageService(db, audit);
        return (db, userCtx, cfg, tokens, hasher, audit, notifs, email, storage);
    }

    [Fact]
    public async Task CrossOrganisation_BolaAndIdor_StrictIsolation_ProvesOrgACannotAccessOrMutateOrgB()
    {
        var (db, userCtx, cfg, tokens, hasher, audit, notifs, _, storage) = CreateAuditHarness();

        var ownerA = new User { Email = "ownera@test.ng", PhoneNumber = "+2348011110001", PasswordHash = "h", EmailVerified = true };
        var ownerB = new User { Email = "ownerb@test.ng", PhoneNumber = "+2348011110002", PasswordHash = "h", EmailVerified = true };
        db.Users.AddRange(ownerA, ownerB);

        var orgA = new Organisation { Name = "Org Alpha", Slug = "org-alpha", OwnerUserId = ownerA.Id, IsActive = true };
        var orgB = new Organisation { Name = "Org Bravo", Slug = "org-bravo", OwnerUserId = ownerB.Id, IsActive = true };
        db.Organisations.AddRange(orgA, orgB);

        db.UserOrganisationMemberships.AddRange(
            new UserOrganisationMembership { OrganisationId = orgA.Id, UserId = ownerA.Id, Role = SystemRole.OrganisationOwner, IsActive = true, CanAccessAllProperties = true },
            new UserOrganisationMembership { OrganisationId = orgB.Id, UserId = ownerB.Id, Role = SystemRole.OrganisationOwner, IsActive = true, CanAccessAllProperties = true });

        var propA = new Property { OrganisationId = orgA.Id, Name = "Alpha Court", State = "Lagos", CityOrLga = "Eti-Osa", Neighbourhood = "Lekki" };
        var propB = new Property { OrganisationId = orgB.Id, Name = "Bravo Towers", State = "Lagos", CityOrLga = "Ikeja", Neighbourhood = "GRA" };
        var bldgB = new Building { OrganisationId = orgB.Id, PropertyId = propB.Id, Name = "Bravo Block B" };
        var unitA = new Unit { OrganisationId = orgA.Id, PropertyId = propA.Id, UnitNumber = "A1", Bedrooms = 2, Bathrooms = 2, StandardRentAmount = 2500000m };
        var unitB = new Unit { OrganisationId = orgB.Id, PropertyId = propB.Id, BuildingId = bldgB.Id, UnitNumber = "B1", Bedrooms = 3, Bathrooms = 3, StandardRentAmount = 4500000m };
        db.Properties.AddRange(propA, propB);
        db.Buildings.Add(bldgB);
        db.Units.AddRange(unitA, unitB);

        var privateFileB = new StoredFile
        {
            OrganisationId = orgB.Id,
            UploadedByUserId = ownerB.Id,
            BucketCategory = "private-documents",
            ObjectKey = $"organisations/{orgB.Id}/agreements/secret-lease-b.pdf",
            OriginalFileName = "secret-lease-b.pdf",
            ContentType = "application/pdf",
            SizeBytes = 4096,
            Status = "ScannedClean",
            IsPublic = false
        };
        db.StoredFiles.Add(privateFileB);
        await db.SaveChangesAsync();

        // Authenticate as Owner A, attempting to spoof X-Organisation-Id = Org B
        userCtx.UserId = ownerA.Id;
        userCtx.ActiveOrganisationId = orgB.Id;
        userCtx.Roles = [SystemRole.OrganisationOwner];

        var tenancySvc = new TenancyDomainService(db, tokens, audit, notifs, null, hasher, cfg);
        var propCtrl = new PropertiesAndTenancyController(db, userCtx, tenancySvc, new DeterministicValuationEngine(db), audit, storage);
        var opsCtrl = new OperationsAndCommsController(db, userCtx, CreateAiOrchestrator(db, audit, cfg), new NoOpRealtime(), notifs, storage, audit);

        // 1. Spoofed X-Organisation-Id header MUST fail server-side membership verification!
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => propCtrl.GetProperties(CancellationToken.None));

        // Switch header back to Org A, then attempt direct IDOR/BOLA against Org B's resources!
        userCtx.ActiveOrganisationId = orgA.Id;

        // 2. Cross-org InviteTenant targeting Org B's PropertyId/UnitId MUST throw UnauthorizedAccessException!
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            tenancySvc.InviteTenantAndCreatePendingTenancyAsync(
                orgA.Id,
                ownerA.Id,
                new CreateTenantInvitationRequest(propB.Id, unitB.Id, "Intruder Tenant", "intruder@test.ng", "+2348090001111", DateTime.UtcNow, DateTime.UtcNow.AddDays(365), 3000000m, RentFrequency.Annual, 0m, 0m)));

        // 3. Cross-org UploadedAgreementFileId IDOR (Owner A trying to attach Org B's private PDF to Org A's apartment) MUST throw UnauthorizedAccessException!
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            tenancySvc.RentOutApartmentAsync(
                orgA.Id,
                ownerA.Id,
                new RentOutApartmentRequest(
                    propA.Id, unitA.Id, "Legit Tenant", "legit@test.ng", "+2348090002222",
                    DateTime.UtcNow, DateTime.UtcNow.AddDays(365), 2500000m, RentFrequency.Annual,
                    200000m, 150000m, null, false, true, privateFileB.Id, "Lease")));

        // 4. Cross-org BuildingId BOLA on CreateUnit MUST fail!
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            propCtrl.CreateUnit(
                new CreateUnitRequest(
                    propA.Id, bldgB.Id, "A2", PropertyType.FlatApartment, PropertyCondition.Good, FurnishingType.Unfurnished,
                    2, 2, 2, 90m, 2500000m, 0m, 0m),
                CancellationToken.None));

        // 5. Cross-org private file read URL request MUST throw UnauthorizedAccessException!
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            opsCtrl.GetAuthorisedFileReadUrl(privateFileB.Id, CancellationToken.None));

        // 6. Malicious GCS prefix-wipe / cross-org image key injection on CreateUnit MUST be rejected!
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            propCtrl.CreateUnit(
                new CreateUnitRequest(
                    propA.Id, null, "A3", PropertyType.FlatApartment, PropertyCondition.Good, FurnishingType.Unfurnished,
                    2, 2, 2, 90m, 2500000m, 0m, 0m, CoverImageUrl: "/"),
                CancellationToken.None));

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            propCtrl.CreateUnit(
                new CreateUnitRequest(
                    propA.Id, null, "A4", PropertyType.FlatApartment, PropertyCondition.Good, FurnishingType.Unfurnished,
                    2, 2, 2, 90m, 2500000m, 0m, 0m, CoverImageUrl: $"organisations/{orgB.Id}/properties/bravo-cover.jpg"),
                CancellationToken.None));
    }

    [Fact]
    public async Task CrossTenant_Isolation_TargetedAnnouncements_Messages_And_SingleOrgBillBatching()
    {
        var (db, userCtx, cfg, tokens, hasher, audit, notifs, _, storage) = CreateAuditHarness();

        var owner = new User { Email = "landlord@test.ng", PhoneNumber = "+2348022220001", PasswordHash = "h", EmailVerified = true };
        var tenantUserA = new User { Email = "tenanta@test.ng", PhoneNumber = "+2348022220002", PasswordHash = "h", EmailVerified = true };
        var tenantUserB = new User { Email = "tenantb@test.ng", PhoneNumber = "+2348022220003", PasswordHash = "h", EmailVerified = true };
        db.Users.AddRange(owner, tenantUserA, tenantUserB);

        var org1 = new Organisation { Name = "Org One", Slug = "org-one", OwnerUserId = owner.Id, IsActive = true };
        var org2 = new Organisation { Name = "Org Two", Slug = "org-two", OwnerUserId = owner.Id, IsActive = true };
        db.Organisations.AddRange(org1, org2);
        db.UserOrganisationMemberships.AddRange(
            new UserOrganisationMembership { OrganisationId = org1.Id, UserId = owner.Id, Role = SystemRole.OrganisationOwner, IsActive = true, CanAccessAllProperties = true },
            new UserOrganisationMembership { OrganisationId = org2.Id, UserId = owner.Id, Role = SystemRole.OrganisationOwner, IsActive = true, CanAccessAllProperties = true });

        var prop1 = new Property { OrganisationId = org1.Id, Name = "Prop 1", State = "Lagos", CityOrLga = "Ikeja", Neighbourhood = "Opebi" };
        var prop2 = new Property { OrganisationId = org1.Id, Name = "Prop 2", State = "Lagos", CityOrLga = "Yaba", Neighbourhood = "Sabo" };
        var propOrg2 = new Property { OrganisationId = org2.Id, Name = "Prop Org2", State = "FCT", CityOrLga = "Abuja", Neighbourhood = "Wuse" };
        var unit1 = new Unit { OrganisationId = org1.Id, PropertyId = prop1.Id, UnitNumber = "U1", Bedrooms = 2, Bathrooms = 2, StandardRentAmount = 2000000m };
        var unit2 = new Unit { OrganisationId = org1.Id, PropertyId = prop2.Id, UnitNumber = "U2", Bedrooms = 2, Bathrooms = 2, StandardRentAmount = 2000000m };
        var unitOrg2 = new Unit { OrganisationId = org2.Id, PropertyId = propOrg2.Id, UnitNumber = "U3", Bedrooms = 2, Bathrooms = 2, StandardRentAmount = 2000000m };
        db.Properties.AddRange(prop1, prop2, propOrg2);
        db.Units.AddRange(unit1, unit2, unitOrg2);

        var tRecA1 = new Tenant { OrganisationId = org1.Id, UserId = tenantUserA.Id, FullName = "Tenant A", Email = tenantUserA.Email, PhoneNumber = tenantUserA.PhoneNumber, PortalConsentAccepted = true, IsEnabled = true };
        var tRecA2 = new Tenant { OrganisationId = org2.Id, UserId = tenantUserA.Id, FullName = "Tenant A", Email = tenantUserA.Email, PhoneNumber = tenantUserA.PhoneNumber, PortalConsentAccepted = true, IsEnabled = true };
        var tRecB = new Tenant { OrganisationId = org1.Id, UserId = tenantUserB.Id, FullName = "Tenant B", Email = tenantUserB.Email, PhoneNumber = tenantUserB.PhoneNumber, PortalConsentAccepted = true, IsEnabled = true };
        db.Tenants.AddRange(tRecA1, tRecA2, tRecB);

        var tenA1 = new Tenancy { OrganisationId = org1.Id, PropertyId = prop1.Id, UnitId = unit1.Id, TenantId = tRecA1.Id, StartDateUtc = DateTime.UtcNow.AddDays(-30), EndDateUtc = DateTime.UtcNow.AddDays(300), RentAmount = 2000000m, Status = TenancyStatus.Active };
        var tenA2 = new Tenancy { OrganisationId = org2.Id, PropertyId = propOrg2.Id, UnitId = unitOrg2.Id, TenantId = tRecA2.Id, StartDateUtc = DateTime.UtcNow.AddDays(-30), EndDateUtc = DateTime.UtcNow.AddDays(300), RentAmount = 2000000m, Status = TenancyStatus.Active };
        var tenB = new Tenancy { OrganisationId = org1.Id, PropertyId = prop2.Id, UnitId = unit2.Id, TenantId = tRecB.Id, StartDateUtc = DateTime.UtcNow.AddDays(-30), EndDateUtc = DateTime.UtcNow.AddDays(300), RentAmount = 2000000m, Status = TenancyStatus.Active };
        db.Tenancies.AddRange(tenA1, tenA2, tenB);

        // Announcement strictly targeted to Prop 1 (Tenant A), NOT Prop 2 (Tenant B)
        db.Announcements.Add(new Announcement
        {
            OrganisationId = org1.Id,
            Title = "Private Prop 1 Water Tank Notice",
            Body = "Confidential to Prop 1 residents only.",
            TargetType = AnnouncementTargetType.SelectedProperties,
            TargetIdsJson = JsonSerializer.Serialize(new[] { prop1.Id }),
            CreatedByUserId = owner.Id
        });

        var convB = new Conversation { OrganisationId = org1.Id, PropertyId = prop2.Id, ConversationType = ConversationType.GroupChatroom, Subject = "Prop 2 Chat" };
        db.Conversations.Add(convB);
        db.ConversationMembers.Add(new ConversationMember { ConversationId = convB.Id, UserId = tenantUserB.Id, DisplayRole = "Tenant" });
        db.Messages.Add(new Message { ConversationId = convB.Id, SenderUserId = owner.Id, SenderName = "Landlord", Body = "Welcome to Prop 2!" });

        var billOrg1 = new TenancyBill { OrganisationId = org1.Id, TenancyId = tenA1.Id, PropertyId = prop1.Id, UnitId = unit1.Id, TenantId = tRecA1.Id, Title = "Water", Amount = 15000m, DueDateUtc = DateTime.UtcNow.AddDays(3), Status = "Unpaid" };
        var billOrg2 = new TenancyBill { OrganisationId = org2.Id, TenancyId = tenA2.Id, PropertyId = propOrg2.Id, UnitId = unitOrg2.Id, TenantId = tRecA2.Id, Title = "Security", Amount = 25000m, DueDateUtc = DateTime.UtcNow.AddDays(3), Status = "Unpaid" };
        db.TenancyBills.AddRange(billOrg1, billOrg2);
        await db.SaveChangesAsync();

        var tenancySvc = new TenancyDomainService(db, tokens, audit, notifs, null, hasher, cfg);
        var propCtrl = new PropertiesAndTenancyController(db, userCtx, tenancySvc, new DeterministicValuationEngine(db), audit, storage);
        var opsCtrl = new OperationsAndCommsController(db, userCtx, CreateAiOrchestrator(db, audit, cfg), new NoOpRealtime(), notifs, storage, audit);
        var billsCtrl = new TenancyBillsAndReceivablesController(db, userCtx, storage, notifs, new NoOpRealtime(), audit);

        // 1. Tenant B MUST NOT see Prop 1's targeted announcement!
        userCtx.UserId = tenantUserB.Id;
        userCtx.Roles = [SystemRole.Tenant];
        var sumB = Assert.IsType<OkObjectResult>((await propCtrl.GetTenantPortalSummary(CancellationToken.None)).Result);
        string sumBJson = JsonSerializer.Serialize(sumB.Value);
        Assert.DoesNotContain("Private Prop 1 Water Tank Notice", sumBJson);

        // 2. Deactivate Tenant B's tenancy invitation / access -> Tenant B MUST immediately be blocked from reading Prop 2 chat messages!
        await tenancySvc.DeactivateTenancyInvitationAsync(org1.Id, tenB.Id, owner.Id, "Tenancy ended");
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            opsCtrl.GetMessages(convB.Id, CancellationToken.None));

        // 3. Tenant A attempting to batch-submit bills spanning Org 1 and Org 2 in a single batch MUST be rejected!
        userCtx.UserId = tenantUserA.Id;
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            billsCtrl.MarkUpcomingBillsPaidByTenant(
                new MarkTenancyBillsPaidByTenantRequest([billOrg1.Id, billOrg2.Id], null, null, null, null, "Paid both"),
                CancellationToken.None));
    }

    [Fact]
    public async Task VerticalRbac_And_PropertyLevelScoping_EnforcedAcrossControllers()
    {
        var (db, userCtx, cfg, tokens, hasher, audit, notifs, email, storage) = CreateAuditHarness();

        var owner = new User { Email = "owner@rbac.ng", PhoneNumber = "+2348033330001", PasswordHash = "h", EmailVerified = true };
        var maintStaff = new User { Email = "maint@rbac.ng", PhoneNumber = "+2348033330002", PasswordHash = "h", EmailVerified = true };
        var scopedMgr = new User { Email = "mgr@rbac.ng", PhoneNumber = "+2348033330003", PasswordHash = "h", EmailVerified = true };
        var supportAdmin = new User { Email = "support@rbac.ng", PhoneNumber = "+2348033330004", PasswordHash = "h", EmailVerified = true };
        db.Users.AddRange(owner, maintStaff, scopedMgr, supportAdmin);

        var org = new Organisation { Name = "RBAC Estates", Slug = "rbac-estates", OwnerUserId = owner.Id, IsActive = true };
        db.Organisations.Add(org);

        var propAllowed = new Property { OrganisationId = org.Id, Name = "Allowed Estate", State = "Lagos", CityOrLga = "Ikeja", Neighbourhood = "Alausa" };
        var propRestricted = new Property { OrganisationId = org.Id, Name = "Restricted Estate", State = "Lagos", CityOrLga = "Ikoyi", Neighbourhood = "Old Ikoyi" };
        db.Properties.AddRange(propAllowed, propRestricted);

        db.UserOrganisationMemberships.AddRange(
            new UserOrganisationMembership { OrganisationId = org.Id, UserId = owner.Id, Role = SystemRole.OrganisationOwner, IsActive = true, CanAccessAllProperties = true },
            new UserOrganisationMembership { OrganisationId = org.Id, UserId = maintStaff.Id, Role = SystemRole.MaintenanceOfficer, IsActive = true, CanAccessAllProperties = true },
            new UserOrganisationMembership
            {
                OrganisationId = org.Id,
                UserId = scopedMgr.Id,
                Role = SystemRole.PropertyManager,
                IsActive = true,
                CanAccessAllProperties = false,
                AssignedPropertyIdsJson = JsonSerializer.Serialize(new[] { propAllowed.Id })
            });

        var freePlan = new SubscriptionPlan
        {
            Name = "Freemium",
            Code = "LANDLORD_FREEMIUM",
            Audience = "Landlord",
            IsFreemium = true,
            AnnualPrice = 0m,
            MaxProperties = 5,
            MaxUnits = 20,
            FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(SubscriptionFeatureCatalog.LandlordFreemiumDefaults),
            IsActive = true
        };
        var paidPlan = new SubscriptionPlan
        {
            Name = "Growth",
            Code = "GROWTH",
            Audience = "Landlord",
            IsFreemium = false,
            AnnualPrice = 350000m,
            MaxProperties = 30,
            MaxUnits = 150,
            FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(
                SubscriptionFeatureCatalog.ParseFeatures(null, "Landlord", false, "GROWTH")),
            IsActive = true
        };
        db.SubscriptionPlans.AddRange(freePlan, paidPlan);
        db.OrganisationSubscriptions.Add(new OrganisationSubscription
        {
            OrganisationId = org.Id,
            SubscriptionPlanId = paidPlan.Id,
            Status = "Active",
            BillingCycle = "Annual",
            StartsAtUtc = DateTime.UtcNow.AddDays(-10),
            ExpiresAtUtc = DateTime.UtcNow.AddDays(355)
        });
        db.PlatformRuntimeSettings.Add(new PlatformRuntimeSettings { EnvironmentMode = "Live", ActivePaymentProvider = "Paystack" });
        await db.SaveChangesAsync();

        var tenancySvc = new TenancyDomainService(db, tokens, audit, notifs, email, hasher, cfg);
        var propCtrl = new PropertiesAndTenancyController(db, userCtx, tenancySvc, new DeterministicValuationEngine(db), audit, storage);
        var idCtrl = new IdentityAndOrganisationController(db, hasher, tokens, userCtx, audit, email, storage, cfg, new FakeHostEnvironment("Production"));
        var subAdminCtrl = new SubscriptionsAndAdminController(db, userCtx, audit);

        // 1. MaintenanceOfficer MUST be blocked from ArchiveProperty, InviteStaff, and ActivateFreemium!
        userCtx.UserId = maintStaff.Id;
        userCtx.ActiveOrganisationId = org.Id;
        userCtx.Roles = [SystemRole.MaintenanceOfficer];

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            propCtrl.ArchiveProperty(propAllowed.Id, CancellationToken.None));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            idCtrl.InviteStaff(org.Id, new InviteStaffRequest("newstaff@rbac.ng", "New Staff", SystemRole.PropertyAgent, true, null), CancellationToken.None));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            subAdminCtrl.ActivateLandlordFreemiumPlan(org.Id, CancellationToken.None));

        // 2. Scoped PropertyManager CAN create a unit on propAllowed, but MUST be blocked on propRestricted!
        userCtx.UserId = scopedMgr.Id;
        userCtx.Roles = [SystemRole.PropertyManager];

        var okUnit = await propCtrl.CreateUnit(
            new CreateUnitRequest(
                propAllowed.Id, null, "Flat 1A", PropertyType.FlatApartment, PropertyCondition.Good, FurnishingType.Unfurnished,
                2, 2, 1, 85m, 2200000m, 0m, 0m),
            CancellationToken.None);
        Assert.IsType<OkObjectResult>(okUnit.Result);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            propCtrl.CreateUnit(
                new CreateUnitRequest(
                    propRestricted.Id, null, "Flat 9Z", PropertyType.FlatApartment, PropertyCondition.Good, FurnishingType.Unfurnished,
                    2, 2, 1, 85m, 5000000m, 0m, 0m),
                CancellationToken.None));

        // 3. OrganisationOwner CANNOT accidentally overwrite an unexpired paid GROWTH subscription with Freemium!
        userCtx.UserId = owner.Id;
        userCtx.Roles = [SystemRole.OrganisationOwner];
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            subAdminCtrl.ActivateLandlordFreemiumPlan(org.Id, CancellationToken.None));

        // 4. SupportAdministrator CAN read Admin Users, but CANNOT suspend a user!
        userCtx.UserId = supportAdmin.Id;
        userCtx.IsPlatformAdmin = false;
        userCtx.Roles = [SystemRole.SupportAdministrator];

        var usersRead = await subAdminCtrl.GetUsers(CancellationToken.None);
        Assert.IsType<OkObjectResult>(usersRead.Result);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            subAdminCtrl.ToggleUserSuspension(owner.Id, true, null, CancellationToken.None));

        // 5. Even PlatformAdministrator CANNOT run PurgeAllTenanciesAndTenants when Live mode is active!
        userCtx.IsPlatformAdmin = true;
        userCtx.Roles = [SystemRole.PlatformAdministrator];
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            subAdminCtrl.PurgeAllTenanciesAndTenants(CancellationToken.None));
    }

    [Fact]
    public async Task Authentication_RefreshTokenReuseDetection_SessionRevocation_OtpLockout_And_PasswordPolicy()
    {
        var (db, userCtx, cfg, tokens, hasher, audit, _, email, storage) = CreateAuditHarness();
        var prodEnv = new FakeHostEnvironment("Production");
        var idCtrl = new IdentityAndOrganisationController(db, hasher, tokens, userCtx, audit, email, storage, cfg, prodEnv)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        var admin = new User
        {
            Email = "secadmin@ogalandlord.ng",
            PhoneNumber = "+2348044440001",
            PasswordHash = hasher.HashPassword("StrongPass#2026!"),
            EmailVerified = true,
            MfaEnabled = true,
            MfaSecret = "JBSWY3DPEHPK3PXP"
        };
        var regularUser = new User
        {
            Email = "member@ogalandlord.ng",
            PhoneNumber = "+2348044440002",
            PasswordHash = hasher.HashPassword("MemberStrong#2026!"),
            EmailVerified = false,
            EmailVerificationCode = tokens.ComputeSha256("998877"),
            VerificationCodeExpiresAtUtc = null // Null expiry edge-case!
        };
        db.Users.AddRange(admin, regularUser);
        db.UserRoleAssignments.Add(new UserRoleAssignment { UserId = admin.Id, Role = SystemRole.PlatformAdministrator });
        await db.SaveChangesAsync();

        // 1. Sandbox MFA code "123456" MUST be rejected (HTTP 401 INVALID_MFA) in Production!
        var mfaBlockRes = await idCtrl.Login(
            new LoginRequest(admin.Email, "StrongPass#2026!", "123456", Platform: "admin-web"),
            CancellationToken.None);
        var mfaUnauthorized = Assert.IsType<UnauthorizedObjectResult>(mfaBlockRes.Result);
        var mfaEnv = Assert.IsType<ApiEnvelope<AuthTokensDto>>(mfaUnauthorized.Value);
        Assert.False(mfaEnv.Success);
        Assert.Equal("INVALID_MFA", mfaEnv.ErrorCode);

        // 2. Weak passwords MUST be rejected on ResetPassword!
        regularUser.PasswordResetToken = tokens.ComputeSha256("ABCD2345");
        regularUser.PasswordResetExpiresAtUtc = DateTime.UtcNow.AddMinutes(15);
        await db.SaveChangesAsync();

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            idCtrl.ResetPassword(new ResetPasswordRequest(regularUser.Email, "ABCD2345", "password"), CancellationToken.None));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            idCtrl.ResetPassword(new ResetPasswordRequest(regularUser.Email, "ABCD2345", "alllowercase123"), CancellationToken.None));

        // 3. VerifyContact MUST reject null expiry AND lock out after 5 failed attempts!
        userCtx.UserId = regularUser.Id;
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            idCtrl.VerifyContact(new VerifyContactRequest("email", "998877"), CancellationToken.None));

        regularUser.EmailVerificationCode = tokens.ComputeSha256("654321");
        regularUser.VerificationCodeExpiresAtUtc = DateTime.UtcNow.AddMinutes(10);
        regularUser.VerificationFailedAttempts = 0;
        await db.SaveChangesAsync();

        for (int attempt = 1; attempt <= 5; attempt++)
        {
            await Assert.ThrowsAsync<InvalidOperationException>(() =>
                idCtrl.VerifyContact(new VerifyContactRequest("email", "000000"), CancellationToken.None));
        }

        // 6th attempt with the PREVIOUSLY valid code MUST now fail because the OTP was invalidated after 5 failed guesses!
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            idCtrl.VerifyContact(new VerifyContactRequest("email", "654321"), CancellationToken.None));

        // 4. Refresh Token Rotation + Reuse Detection (replaying rotated R1 revokes active R2!)
        var loginRes = Assert.IsType<OkObjectResult>(
            (await idCtrl.Login(new LoginRequest(regularUser.Email, "MemberStrong#2026!", Platform: "web"), CancellationToken.None)).Result);
        var loginEnv = Assert.IsType<ApiEnvelope<AuthTokensDto>>(loginRes.Value);
        string r1 = loginEnv.Data!.RefreshToken;

        var rotRes = Assert.IsType<OkObjectResult>(
            (await idCtrl.Refresh(new RefreshTokenRequest(r1, null), CancellationToken.None)).Result);
        var rotEnv = Assert.IsType<ApiEnvelope<AuthTokensDto>>(rotRes.Value);
        string r2 = rotEnv.Data!.RefreshToken;
        Assert.NotEqual(r1, r2);

        // Replay already-consumed R1 -> MUST return HTTP 401 SESSION_REVOKED AND revoke active R2!
        var replayR1Res = await idCtrl.Refresh(new RefreshTokenRequest(r1, null), CancellationToken.None);
        var replayR1Unauth = Assert.IsType<UnauthorizedObjectResult>(replayR1Res.Result);
        Assert.Equal("SESSION_REVOKED", Assert.IsType<ApiEnvelope<AuthTokensDto>>(replayR1Unauth.Value).ErrorCode);

        var replayR2Res = await idCtrl.Refresh(new RefreshTokenRequest(r2, null), CancellationToken.None);
        var replayR2Unauth = Assert.IsType<UnauthorizedObjectResult>(replayR2Res.Result);
        Assert.Equal("SESSION_REVOKED", Assert.IsType<ApiEnvelope<AuthTokensDto>>(replayR2Unauth.Value).ErrorCode);

        // 5. ToggleUserSuspension MUST revoke sessions immediately AND never leak PasswordHash/MfaSecret in response JSON!
        userCtx.UserId = admin.Id;
        userCtx.IsPlatformAdmin = true;
        userCtx.Roles = [SystemRole.PlatformAdministrator];
        var subAdminCtrl = new SubscriptionsAndAdminController(db, userCtx, audit);

        var suspRes = Assert.IsType<OkObjectResult>(
            (await subAdminCtrl.ToggleUserSuspension(regularUser.Id, true, "Audit test", CancellationToken.None)).Result);
        string suspJson = JsonSerializer.Serialize(suspRes.Value);
        Assert.DoesNotContain("PasswordHash", suspJson, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("MfaSecret", suspJson, StringComparison.OrdinalIgnoreCase);

        var testClaims = new ClaimsPrincipal(new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, regularUser.Id.ToString())
        ], "Bearer"));
        var (stillValid, _) = await AuthSessionSecurityTracker.ValidateActivePrincipalAsync(db, testClaims);
        Assert.False(stillValid);
    }

    [Fact]
    public async Task StorageAndSsrf_MagicByteValidation_InternalIpBlocking_And_TemplateInjectionNeutralisation()
    {
        var (db, _, cfg, tokens, _, audit, _, _, _) = CreateAuditHarness();
        var gcs = new GoogleCloudFileStorageService(db, tokens, audit, cfg, NullLogger<GoogleCloudFileStorageService>.Instance);

        // 1. Disguised Windows PE executable ("MZ...") claiming to be application/pdf MUST be rejected!
        using var fakePdfStream = new MemoryStream("MZ\x90\x00ThisIsAnExecutableNotAPdf"u8.ToArray());
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            gcs.UploadDirectAsync(Guid.NewGuid(), null, "agreement.pdf", "application/pdf", fakePdfStream, isPublic: false));

        // 2. MIME-extension mismatch (valid PNG header named .pdf claiming image/png) MUST be rejected!
        byte[] pngHeader = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D];
        using var mismatchedExtStream = new MemoryStream(pngHeader);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            gcs.UploadDirectAsync(Guid.NewGuid(), null, "disguised.pdf", "image/png", mismatchedExtStream, isPublic: false));

        // 3. Valid PDF header ("%PDF-1.7") named .pdf with application/pdf MUST succeed & record honest non-ClamAV status!
        using var validPdfStream = new MemoryStream("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n"u8.ToArray());
        var storedPdf = await gcs.UploadDirectAsync(Guid.NewGuid(), null, "valid-lease.pdf", "application/pdf", validPdfStream, isPublic: false);
        Assert.Equal("Active", storedPdf.Status);
        var procJob = await db.FileProcessingJobs.AsNoTracking().SingleAsync(j => j.StoredFileId == storedPdf.Id);
        Assert.Equal("MagicByteAndSizePolicyCheck", procJob.JobType);

        // 4. SSRF protections: Cloud metadata, IPv4-mapped IPv6, IPv6 ULA, RFC1918, CGNAT, and loopback MUST all be blocked!
        Assert.Throws<InvalidOperationException>(() => LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("http://169.254.169.254/latest/meta-data/"));
        Assert.Throws<InvalidOperationException>(() => LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("http://[::ffff:169.254.169.254]/computeMetadata/v1/"));
        Assert.Throws<InvalidOperationException>(() => LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("http://[fd00::1234]/internal"));
        Assert.Throws<InvalidOperationException>(() => LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("http://100.64.0.10/admin"));
        Assert.Throws<InvalidOperationException>(() => LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("http://127.0.0.1:6379/"));
        Assert.Throws<InvalidOperationException>(() => LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("file:///etc/passwd"));

        LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl("https://nigeriapropertycentre.com/for-rent/flats-apartments/lagos");

        // 5. Email HTML attribute breakout attempt in ActionUrl MUST be neutralized!
        var smtp = new SmtpTemplatedEmailService(cfg, NullLogger<SmtpTemplatedEmailService>.Instance, db);
        string renderedHtml = smtp.RenderTemplate("otp-verification.html", new Dictionary<string, string>
        {
            ["RecipientName"] = "<script>alert(1)</script>",
            ["Purpose"] = "Login",
            ["OtpCode"] = "123456",
            ["ExpiryMinutes"] = "10",
            ["ActionUrl"] = "https://app.ogalandlord.ng/login\" onmouseover=\"alert(document.cookie)"
        });
        Assert.DoesNotContain("<script>alert(1)</script>", renderedHtml);
        Assert.DoesNotContain("\" onmouseover=\"", renderedHtml);
    }

    [Fact]
    public async Task ConcurrentAiCreditDeductions_InLiveMode_AccuratelyDeductsLiveBalanceCredits_WithZeroRaceLoss()
    {
        string sharedDbName = $"ogl-live-ai-concurrency-{Guid.NewGuid():N}";
        var (seedDb, _, cfg, _, _, seedAudit, _, _, _) = CreateAuditHarness(sharedDbName);

        var tenant = new User { Email = "liveai@tenant.ng", PhoneNumber = "+2348055550001", PasswordHash = "h", EmailVerified = true };
        seedDb.Users.Add(tenant);
        seedDb.UserRoleAssignments.Add(new UserRoleAssignment { UserId = tenant.Id, Role = SystemRole.Tenant });
        seedDb.PlatformRuntimeSettings.Add(new PlatformRuntimeSettings
        {
            EnvironmentMode = "Live",
            ActivePaymentProvider = "Paystack",
            TenantPricePerCreditNgn = 50m,
            TenantAiProfitMarginPercent = 500m,
            UsdToNgnExchangeRate = 1600m
        });
        seedDb.TenantAiCreditWallets.Add(new TenantAiCreditWallet
        {
            UserId = tenant.Id,
            LiveBalanceCredits = 50.0000m,
            TestBalanceCredits = 0m,
            BalanceCredits = 50.0000m,
            TotalCreditsPurchased = 50.0000m
        });
        await seedDb.SaveChangesAsync();

        // Fire 8 concurrent AI interactions in LIVE mode for the same tenant user across separate DbContext scopes!
        const int concurrentCalls = 8;
        var tasks = Enumerable.Range(0, concurrentCalls).Select(async idx =>
        {
            var opts = new DbContextOptionsBuilder<OgaLandLordDbContext>()
                .UseInMemoryDatabase(sharedDbName)
                .Options;
            await using var scopedDb = new OgaLandLordDbContext(opts);
            var scopedAudit = new AuditAndOutboxService(scopedDb, new AuditFakeUserContext { UserId = tenant.Id });
            var orch = CreateAiOrchestrator(scopedDb, scopedAudit, cfg);
            return await orch.RecordAiInteractionAsync(
                tenant.Id,
                null,
                "HouseHunting",
                "concurrent_live_test",
                $"Find 2 bedroom flat in Lekki #{idx}",
                "Verified response summary for concurrent AI test.",
                false,
                12,
                "gpt-4o-mini",
                actualPromptTokens: 500,
                actualCompletionTokens: 250);
        });

        var results = await Task.WhenAll(tasks);
        decimal totalChargedSum = results.Sum(r => r.CreditsUsed);
        Assert.True(totalChargedSum > 0m, "LIVE mode AI calls must deduct positive credits.");

        var finalWallet = await seedDb.TenantAiCreditWallets.AsNoTracking().SingleAsync(w => w.UserId == tenant.Id);
        decimal expectedRemaining = decimal.Round(50.0000m - totalChargedSum, 4);

        // Proves BOTH fixes:
        // 1) LiveBalanceCredits WAS decremented (fixing the infinite free AI in LIVE mode bug!)
        // 2) Per-user SemaphoreSlim prevented lost updates across all 8 concurrent requests!
        Assert.Equal(expectedRemaining, finalWallet.LiveBalanceCredits);
        Assert.Equal(expectedRemaining, await CreateAiOrchestrator(seedDb, seedAudit, cfg).GetTenantCreditBalanceAsync(tenant.Id));
        Assert.Equal(concurrentCalls, await seedDb.TenantAiCreditTransactions.CountAsync(t => t.UserId == tenant.Id));
    }

    [Fact]
    public async Task Performance_AnalyticsAndFinancialReportAggregations_ScaleCleanlyAndNeutraliseCsvFormulaInjection()
    {
        var (db, userCtx, _, _, _, audit, _, _, _) = CreateAuditHarness();

        var admin = new User { Email = "perfadmin@test.ng", PhoneNumber = "+2348066660001", PasswordHash = "h", EmailVerified = true };
        var owner = new User { Email = "perfowner@test.ng", PhoneNumber = "+2348066660002", PasswordHash = "h", EmailVerified = true };
        db.Users.AddRange(admin, owner);

        var org = new Organisation { Name = "=CMD|' /C calc'!A0 Estates", Slug = "perf-estates", OwnerUserId = owner.Id, IsActive = true };
        db.Organisations.Add(org);
        db.UserOrganisationMemberships.Add(new UserOrganisationMembership
        {
            OrganisationId = org.Id,
            UserId = owner.Id,
            Role = SystemRole.OrganisationOwner,
            IsActive = true,
            CanAccessAllProperties = true
        });

        var prop = new Property { OrganisationId = org.Id, Name = "Perf Towers", State = "Lagos", CityOrLga = "Eti-Osa", Neighbourhood = "Victoria Island" };
        db.Properties.Add(prop);

        for (int i = 1; i <= 40; i++)
        {
            var u = new Unit { OrganisationId = org.Id, PropertyId = prop.Id, UnitNumber = $"Apt-{i}", Bedrooms = 3, Bathrooms = 3, StandardRentAmount = 4000000m };
            db.Units.Add(u);
        }

        for (int i = 1; i <= 120; i++)
        {
            bool isLive = i % 2 == 0;
            db.Payments.Add(new Payment
            {
                OrganisationId = org.Id,
                PayerUserId = owner.Id,
                Purpose = PaymentPurpose.LandlordSubscription,
                SourceType = PaymentSourceType.GatewayVerified,
                Status = PaymentStatus.Verified,
                Provider = i % 3 == 0 ? "Flutterwave" : "Paystack",
                ActualProviderMode = isLive ? "LIVE" : "TEST",
                ApplicationMode = isLive ? "LIVE" : "TEST",
                PaymentReference = $"OGL-PERF-{i:D4}",
                Amount = 120000m,
                Currency = "NGN",
                PaidAtUtc = DateTime.UtcNow.AddDays(-(i % 25)),
                VerifiedAtUtc = DateTime.UtcNow.AddDays(-(i % 25))
            });
        }
        await db.SaveChangesAsync();

        userCtx.UserId = admin.Id;
        userCtx.IsPlatformAdmin = true;
        userCtx.Roles = [SystemRole.PlatformAdministrator];

        var adminCtrl = new SubscriptionsAndAdminController(db, userCtx, audit);

        var sw = Stopwatch.StartNew();
        Assert.IsType<OkObjectResult>((await adminCtrl.GetComprehensiveAnalytics(CancellationToken.None)).Result);
        var finRes = Assert.IsType<OkObjectResult>((await adminCtrl.GetAdminFinancialReport(1, 25, null, null, CancellationToken.None)).Result);
        var csvRes = Assert.IsType<FileContentResult>(await adminCtrl.ExportFinancialReportCsv(CancellationToken.None));
        sw.Stop();

        Assert.True(sw.ElapsedMilliseconds < 2500, $"Analytics + Financial report + CSV export took {sw.ElapsedMilliseconds}ms (expected < 2500ms).");

        string finJson = JsonSerializer.Serialize(finRes.Value);
        // 60 LIVE payments * 120,000 = 7,200,000; 60 TEST payments * 120,000 = 7,200,000 excluded!
        Assert.Contains("\"TotalPlatformRevenue\":7200000", finJson);
        Assert.Contains("\"TestTransactionsVolumeExcluded\":7200000", finJson);

        // Verify CSV formula injection starting with '=' was prefixed with a leading single quote!
        string csvText = Encoding.UTF8.GetString(csvRes.FileContents);
        Assert.Contains("\"'=CMD|' /C calc'!A0 Estates\"", csvText);
    }
}
