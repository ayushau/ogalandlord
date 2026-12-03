using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Marketplace;
using OgaLandLord.Domain.Modules.Subscriptions;

namespace OgaLandLord.Api.Controllers;

[ApiController]
[Route("api/v1")]
public class SubscriptionsAndAdminController : ControllerBase
{
    private static readonly string[] AllowedPreviewPortalHostSuffixes =
    {
        "nigeriapropertycentre.com",
        "propertypro.ng",
        "privateproperty.com.ng",
        "jiji.ng",
        "hutbay.com",
        "property24.com.ng",
        "buyletlive.com",
        "villaafrika.com",
        "cwlagos.com"
    };

    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly IAuditService _audit;
    private readonly OgaLandLord.Infrastructure.Connectors.ILiveConnectorWebScraperService? _liveScraper;
    private readonly IOandaExchangeRateService? _oandaFx;
    private readonly IFileStorageService? _fileStorage;
    private readonly IHostEnvironment? _env;

    public SubscriptionsAndAdminController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        IAuditService audit,
        OgaLandLord.Infrastructure.Connectors.ILiveConnectorWebScraperService? liveScraper = null,
        IOandaExchangeRateService? oandaFx = null,
        IFileStorageService? fileStorage = null,
        IHostEnvironment? env = null)
    {
        _db = db;
        _currentUser = currentUser;
        _audit = audit;
        _liveScraper = liveScraper;
        _oandaFx = oandaFx;
        _fileStorage = fileStorage;
        _env = env;
    }

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("subscriptions/feature-catalog")]
    public ActionResult<ApiEnvelope<object>> GetSubscriptionFeatureCatalog()
    {
        var landlordFeatures = SubscriptionFeatureCatalog.All.Where(f => f.Audience == "Landlord").ToList();
        var tenantFeatures = SubscriptionFeatureCatalog.All.Where(f => f.Audience == "Tenant").ToList();
        return Ok(new ApiEnvelope<object>(true, new
        {
            Landlord = landlordFeatures,
            Tenant = tenantFeatures,
            All = SubscriptionFeatureCatalog.All
        }));
    }

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("subscriptions/plans")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetSubscriptionPlans([FromQuery] string? audience = null, CancellationToken ct = default)
    {
        var query = _db.SubscriptionPlans.AsNoTracking().Where(p => p.IsActive);
        if (!string.IsNullOrWhiteSpace(audience))
        {
            var aud = audience.Trim().ToLowerInvariant();
            query = query.Where(p => p.Audience.ToLower() == aud);
        }
        else
        {
            // Tenants no longer subscribe to packages (Tenants buy Pay-As-You-Go AI Credits); default public plans are Landlord packages only.
            query = query.Where(p => p.Audience.ToLower() != "tenant");
        }

        var plans = await query
            .OrderBy(p => p.Audience)
            .ThenBy(p => p.SortOrder)
            .ThenBy(p => p.AnnualPrice)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, plans.Select(SubscriptionAccessGuard.MapPlanResponse).ToList()));
    }

    /// <summary>
    /// Unified Web &amp; Mobile App Entitlements endpoint returning active Freemium/Paid package,
    /// enabled feature flags, numeric limits, and live quota consumption.
    /// </summary>
    [Authorize]
    [HttpGet("subscriptions/my-entitlements")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyEntitlements([FromQuery] Guid? organisationId = null, CancellationToken ct = default)
    {
        var uid = _currentUser.UserId!.Value;
        Guid? targetOrgId = organisationId ?? _currentUser.ActiveOrganisationId;
        if (!targetOrgId.HasValue)
        {
            targetOrgId = await _db.UserOrganisationMemberships.AsNoTracking()
                .Where(m => m.UserId == uid && m.IsActive)
                .Select(m => (Guid?)m.OrganisationId)
                .FirstOrDefaultAsync(ct);
        }

        ResolvedPackageEntitlementDto? landlordEnt = null;
        if (targetOrgId.HasValue)
        {
            bool isMember = _currentUser.IsPlatformAdmin || await _db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.OrganisationId == targetOrgId.Value && m.UserId == uid && m.IsActive, ct);
            if (isMember)
            {
                landlordEnt = await SubscriptionAccessGuard.ResolveLandlordEntitlementAsync(_db, targetOrgId.Value, ct);
            }
        }

        var tenantEnt = await SubscriptionAccessGuard.ResolveTenantEntitlementAsync(_db, uid, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Landlord = landlordEnt,
            Tenant = tenantEnt,
            FeatureCatalog = new
            {
                Landlord = SubscriptionFeatureCatalog.All.Where(f => f.Audience == "Landlord").ToList(),
                Tenant = SubscriptionFeatureCatalog.All.Where(f => f.Audience == "Tenant").ToList()
            }
        }));
    }

    [Authorize]
    [HttpGet("subscriptions/current")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetCurrentOrganisationSubscription(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var sub = await _db.OrganisationSubscriptions.AsNoTracking()
            .Include(s => s.Plan)
            .Where(s => s.OrganisationId == orgId)
            .OrderByDescending(s => s.ExpiresAtUtc)
            .FirstOrDefaultAsync(ct);

        var ent = sub is not null
            ? await _db.SubscriptionEntitlements.AsNoTracking().FirstOrDefaultAsync(e => e.OrganisationSubscriptionId == sub.Id, ct)
            : null;

        var resolved = await SubscriptionAccessGuard.ResolveLandlordEntitlementAsync(_db, orgId, ct);

        return Ok(new ApiEnvelope<object>(true, new { Subscription = sub, Entitlement = ent, Resolved = resolved }));
    }

    [Authorize]
    [HttpPost("subscriptions/activate-freemium")]
    public async Task<ActionResult<ApiEnvelope<object>>> ActivateLandlordFreemiumPlan([FromQuery] Guid? planId = null, CancellationToken ct = default)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, null, null, ct);
        var orgId = access.OrganisationId;
        var freePlan = planId.HasValue
            ? await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.Id == planId.Value && p.IsActive && p.IsFreemium && p.Audience == "Landlord", ct)
            : await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.IsActive && p.IsFreemium && p.Audience == "Landlord", ct);

        if (freePlan is null)
            throw new InvalidOperationException("Landlord Freemium package is currently unavailable.");

        var sub = await _db.OrganisationSubscriptions
            .Include(s => s.Plan)
            .Where(s => s.OrganisationId == orgId)
            .OrderByDescending(s => s.ExpiresAtUtc)
            .FirstOrDefaultAsync(ct);

        if (sub is not null &&
            sub.Status == "Active" &&
            sub.ExpiresAtUtc > DateTime.UtcNow &&
            sub.Plan is not null &&
            !sub.Plan.IsFreemium &&
            sub.Plan.AnnualPrice > 0m)
        {
            throw new InvalidOperationException(
                $"Your organisation already has an active paid '{sub.Plan.Name}' subscription valid until {sub.ExpiresAtUtc:dd MMM yyyy}. Paid plans cannot be overwritten with Freemium before expiry.");
        }

        if (sub is null)
        {
            sub = new OrganisationSubscription
            {
                OrganisationId = orgId,
                SubscriptionPlanId = freePlan.Id,
                BillingCycle = "Free Forever",
                Status = "Active",
                StartsAtUtc = DateTime.UtcNow,
                ExpiresAtUtc = DateTime.UtcNow.AddYears(25)
            };
            _db.OrganisationSubscriptions.Add(sub);
        }
        else
        {
            sub.SubscriptionPlanId = freePlan.Id;
            sub.BillingCycle = "Free Forever";
            sub.Status = "Active";
            sub.ExpiresAtUtc = DateTime.UtcNow.AddYears(25);
        }

        _audit.EnqueueAudit("OrganisationSubscription.SwitchedToFreemium", nameof(OrganisationSubscription), sub.Id.ToString(), orgId, _currentUser.UserId,
            new { summary = $"Activated {freePlan.Name} (Free) package" });
        await _db.SaveChangesAsync(ct);

        var resolved = await SubscriptionAccessGuard.ResolveLandlordEntitlementAsync(_db, orgId, ct);
        return Ok(new ApiEnvelope<object>(true, resolved, $"Activated '{freePlan.Name}' package."));
    }

    private void RequireAdmin()
    {
        if (!_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Platform Administrator permissions required.");
    }

    private void RequireSupportOrAdmin()
    {
        if (!_currentUser.IsAdminOrSupport)
            throw new UnauthorizedAccessException("Platform Administrator or Support Administrator permissions required.");
    }

    // =========================================================================
    // 1. ROBUST ANALYTICS DASHBOARD ENDPOINT (ALL PLATFORM METRICS — PRD §12/18)
    // =========================================================================
    [Authorize]
    [HttpGet("admin/analytics")]
    [HttpGet("admin/overview")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetComprehensiveAnalytics(CancellationToken ct)
    {
        RequireSupportOrAdmin();
        var now = DateTime.UtcNow;
        var activeTenancyStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        // Identity & Organisations
        int totalUsers = await _db.Users.CountAsync(ct);
        int suspendedUsers = await _db.Users.CountAsync(u => u.IsSuspended, ct);
        int verifiedUsers = await _db.Users.CountAsync(u => u.EmailVerified, ct);
        var usersByRole = await _db.UserRoleAssignments.AsNoTracking()
            .GroupBy(r => r.Role)
            .Select(g => new { Role = g.Key.ToString(), Count = g.Count() })
            .ToListAsync(ct);

        int totalOrgs = await _db.Organisations.CountAsync(ct);
        int activeOrgs = await _db.Organisations.CountAsync(o => o.IsActive, ct);
        int disabledOrgs = totalOrgs - activeOrgs;

        // Properties, Apartments & Tenancies
        int totalProperties = await _db.Properties.CountAsync(p => !p.IsDeleted, ct);
        int activeProperties = await _db.Properties.CountAsync(p => !p.IsDeleted && p.Status == PropertyStatus.Active, ct);
        int disabledProperties = totalProperties - activeProperties;

        int totalApartments = await _db.Units.CountAsync(u => !u.IsDeleted, ct);
        int enabledApartments = await _db.Units.CountAsync(u => !u.IsDeleted && u.IsEnabled, ct);
        int disabledApartments = totalApartments - enabledApartments;

        int occupiedApartments = await _db.Tenancies.AsNoTracking()
            .Where(t => activeTenancyStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .Distinct()
            .CountAsync(ct);
        int vacantApartments = Math.Max(0, totalApartments - occupiedApartments);
        decimal occupancyRatePercent = totalApartments > 0
            ? decimal.Round((decimal)occupiedApartments / totalApartments * 100m, 1)
            : 0m;

        int activeTenancies = await _db.Tenancies.CountAsync(t => t.Status == TenancyStatus.Active, ct);
        int expiringSoonTenancies = await _db.Tenancies.CountAsync(
            t => activeTenancyStatuses.Contains(t.Status) && t.EndDateUtc <= now.AddDays(60) && t.EndDateUtc >= now, ct);
        int pendingInvitations = await _db.TenantInvitations.CountAsync(i => !i.IsUsed && i.ExpiresAtUtc > now, ct);

        // Revenue & Financial KPIs — Push aggregation down to SQL GroupBy (zero full-table Payments materialisation in RAM!)
        var payGroups = await _db.Payments.AsNoTracking()
            .GroupBy(p => new
            {
                p.Purpose,
                p.Status,
                p.IsReversed,
                IsLive = p.ActualProviderMode != null && p.ActualProviderMode.ToUpper() == "LIVE"
            })
            .Select(g => new
            {
                g.Key.Purpose,
                g.Key.Status,
                g.Key.IsReversed,
                g.Key.IsLive,
                TotalAmount = g.Sum(x => x.Amount),
                TxCount = g.Count()
            })
            .ToListAsync(ct);

        decimal saasRevenue = payGroups
            .Where(g => g.Purpose == PaymentPurpose.LandlordSubscription && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount);

        decimal hhRevenue = payGroups
            .Where(g => (g.Purpose == PaymentPurpose.HouseHuntingFee || g.Purpose == PaymentPurpose.TenantAiCredits) && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount);

        decimal aiCreditRevenue = payGroups
            .Where(g => g.Purpose == PaymentPurpose.TenantAiCredits && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount);

        decimal testTransactionsVolume = payGroups
            .Where(g => g.Purpose != PaymentPurpose.RentalPayment && g.Status == PaymentStatus.Verified && !g.IsReversed && !g.IsLive)
            .Sum(g => g.TotalAmount);
        int testTransactionsCount = payGroups
            .Where(g => g.Purpose != PaymentPurpose.RentalPayment && g.Status == PaymentStatus.Verified && !g.IsReversed && !g.IsLive)
            .Sum(g => g.TxCount);

        decimal verifiedRentalVolume = payGroups
            .Where(g => g.Purpose == PaymentPurpose.RentalPayment && g.Status == PaymentStatus.Verified && !g.IsReversed)
            .Sum(g => g.TotalAmount);

        decimal reversedVolume = payGroups.Where(g => g.IsReversed).Sum(g => g.TotalAmount);
        int totalPayCount = payGroups.Sum(g => g.TxCount);
        int verifiedTxCount = payGroups.Where(g => g.Status == PaymentStatus.Verified && !g.IsReversed).Sum(g => g.TxCount);
        decimal paymentSuccessRate = totalPayCount > 0
            ? decimal.Round((decimal)verifiedTxCount / totalPayCount * 100m, 1)
            : 100m;

        decimal totalArrearsAcrossPlatform = await _db.RentObligations.AsNoTracking()
            .Where(o => o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .SumAsync(o => (decimal?)o.BalanceAmount, ct) ?? 0m;

        var trendStartUtc = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-5);
        var recentVerifiedMonthlyGroups = await _db.Payments.AsNoTracking()
            .Where(p => p.Status == PaymentStatus.Verified && !p.IsReversed && p.PaidAtUtc >= trendStartUtc)
            .GroupBy(p => new
            {
                p.PaidAtUtc.Year,
                p.PaidAtUtc.Month,
                IsRental = p.Purpose == PaymentPurpose.RentalPayment,
                IsLive = p.ActualProviderMode != null && p.ActualProviderMode.ToUpper() == "LIVE"
            })
            .Select(g => new
            {
                g.Key.Year,
                g.Key.Month,
                g.Key.IsRental,
                g.Key.IsLive,
                TotalAmount = g.Sum(x => x.Amount)
            })
            .ToListAsync(ct);

        var monthlyFinancialTrend = Enumerable.Range(0, 6).Select(offset =>
        {
            var dt = trendStartUtc.AddMonths(offset);
            var monthPays = recentVerifiedMonthlyGroups.Where(p => p.Year == dt.Year && p.Month == dt.Month).ToList();
            return new
            {
                Month = dt.ToString("MMM yyyy"),
                PlatformDirectRevenue = monthPays.Where(p => !p.IsRental && p.IsLive).Sum(p => p.TotalAmount),
                TestPlatformVolumeExcluded = monthPays.Where(p => !p.IsRental && !p.IsLive).Sum(p => p.TotalAmount),
                RentalVolumeProcessed = monthPays.Where(p => p.IsRental).Sum(p => p.TotalAmount)
            };
        }).ToList();

        // Subscriptions Breakdown
        var activeSubsByPlan = await _db.OrganisationSubscriptions.AsNoTracking()
            .Include(s => s.Plan)
            .GroupBy(s => new { PlanName = s.Plan != null ? s.Plan.Name : "Custom", s.Status })
            .Select(g => new { g.Key.PlanName, g.Key.Status, Count = g.Count() })
            .ToListAsync(ct);

        // Maintenance Funnel
        var maintenanceByStatus = await _db.MaintenanceRequests.AsNoTracking()
            .GroupBy(m => m.Status)
            .Select(g => new { Status = g.Key.ToString(), Count = g.Count() })
            .ToListAsync(ct);
        int safetyCriticalTickets = await _db.MaintenanceRequests.CountAsync(m => m.IsSafetyCriticalEscalated, ct);
        decimal totalMaintenanceCost = await _db.MaintenanceRequests.SumAsync(m => (decimal?)m.TotalRecordedCost, ct) ?? 0m;

        // Marketplace, House-Hunting & Discovery Intelligence
        int publishedListings = await _db.PropertyListings.CountAsync(l => l.Status == ListingStatus.Published, ct);
        int pausedOrModerationListings = await _db.PropertyListings.CountAsync(l => l.Status != ListingStatus.Published, ct);
        int externalPartnerListings = await _db.ExternalListings.CountAsync(e => e.IsActive, ct);
        int openReports = await _db.ListingReports.CountAsync(r => r.Status == "PendingReview", ct);
        int totalEnquiries = await _db.ListingEnquiries.CountAsync(ct);
        int totalShortlists = await _db.HouseHuntingShortlists.CountAsync(ct);
        int activeHhRequests = await _db.HouseHuntingRequests.CountAsync(r => r.Status == HouseHuntingRequestStatus.Active, ct);
        int totalDiscoveryRuns = await _db.DiscoveryRuns.CountAsync(ct);
        int totalMatchesGenerated = await _db.HouseHuntingMatches.CountAsync(ct);

        var locationBenchmarks = await _db.PropertyListings.AsNoTracking()
            .Where(l => l.Status == ListingStatus.Published)
            .GroupBy(l => new { l.State, l.Neighbourhood })
            .Select(g => new
            {
                g.Key.State,
                g.Key.Neighbourhood,
                ListingCount = g.Count(),
                AverageAskingRent = decimal.Round(g.Average(x => x.AskingRent), 2),
                MinAskingRent = g.Min(x => x.AskingRent),
                MaxAskingRent = g.Max(x => x.AskingRent)
            })
            .OrderByDescending(x => x.ListingCount)
            .ToListAsync(ct);

        // Valuation & AI Quality Telemetry
        var valuationsByClass = await _db.PropertyValuations.AsNoTracking()
            .GroupBy(v => v.Classification)
            .Select(g => new { Classification = g.Key.ToString(), Count = g.Count() })
            .ToListAsync(ct);

        var valuationsByConfidence = await _db.PropertyValuations.AsNoTracking()
            .GroupBy(v => v.Confidence)
            .Select(g => new { Confidence = g.Key.ToString(), Count = g.Count() })
            .ToListAsync(ct);

        int totalAiRequests = await _db.AIRequests.CountAsync(ct);
        double avgAiLatencyMs = await _db.AIRequests.AnyAsync(ct)
            ? Math.Round(await _db.AIRequests.AverageAsync(r => (double)r.LatencyMs, ct), 1)
            : 0;
        int promptInjectionBlocks = await _db.AIRequests.CountAsync(r => r.WasPromptInjectionFlagged, ct);
        int totalAiTokens = await _db.AIUsageRecords.SumAsync(u => (int?)u.TotalTokens, ct) ?? 0;
        decimal totalAiCostNgn = await _db.AIUsageRecords.SumAsync(u => (decimal?)u.EstimatedCostNgn, ct) ?? 0m;

        var aiByDomain = await _db.AIRequests.AsNoTracking()
            .GroupBy(r => r.AssistantDomain)
            .Select(g => new { Domain = g.Key, Requests = g.Count(), AvgLatencyMs = Math.Round(g.Average(x => (double)x.LatencyMs), 0) })
            .ToListAsync(ct);

        int securityEventsCount = await _db.SecurityEvents.CountAsync(ct);
        int pendingOutboxCount = await _db.OutboxMessages.CountAsync(o => o.ProcessedAtUtc == null, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            TotalUsers = totalUsers,
            VerifiedUsers = verifiedUsers,
            SuspendedUsers = suspendedUsers,
            UsersByRole = usersByRole,
            TotalOrganisations = totalOrgs,
            ActiveOrganisations = activeOrgs,
            DisabledOrganisations = disabledOrgs,
            TotalProperties = totalProperties,
            ActiveProperties = activeProperties,
            DisabledProperties = disabledProperties,
            TotalApartments = totalApartments,
            EnabledApartments = enabledApartments,
            DisabledApartments = disabledApartments,
            OccupiedApartments = occupiedApartments,
            VacantApartments = vacantApartments,
            OccupancyRatePercent = occupancyRatePercent,
            ActiveTenancies = activeTenancies,
            ExpiringSoonTenancies = expiringSoonTenancies,
            PendingInvitations = pendingInvitations,
            LandlordSubscriptionRevenue = saasRevenue,
            UniformHouseHuntingRevenue = hhRevenue,
            TenantAiCreditRevenue = aiCreditRevenue,
            TotalPlatformSaaSAndFeeRevenue = saasRevenue + hhRevenue,
            TestTransactionsVolumeExcluded = testTransactionsVolume,
            TestTransactionsCountExcluded = testTransactionsCount,
            VerifiedRentalPaymentVolume = verifiedRentalVolume,
            ReversedPaymentVolume = reversedVolume,
            PaymentSuccessRatePercent = paymentSuccessRate,
            TotalArrearsAcrossPlatform = totalArrearsAcrossPlatform,
            MonthlyFinancialTrend = monthlyFinancialTrend,
            SubscriptionsByPlan = activeSubsByPlan,
            MaintenanceByStatus = maintenanceByStatus,
            SafetyCriticalTickets = safetyCriticalTickets,
            TotalMaintenanceCost = totalMaintenanceCost,
            PublishedListings = publishedListings,
            PendingModerationListings = pausedOrModerationListings,
            ExternalPartnerListings = externalPartnerListings,
            OpenListingReports = openReports,
            TotalEnquiries = totalEnquiries,
            TotalShortlists = totalShortlists,
            ActiveHouseHuntingRequests = activeHhRequests,
            TotalDiscoveryRuns = totalDiscoveryRuns,
            TotalMatchesGenerated = totalMatchesGenerated,
            LocationBenchmarks = locationBenchmarks,
            ValuationDistribution = valuationsByClass,
            ConfidenceDistribution = valuationsByConfidence,
            TotalAiRequests = totalAiRequests,
            AvgAiLatencyMs = avgAiLatencyMs,
            PromptInjectionBlocks = promptInjectionBlocks,
            TotalAiTokens = totalAiTokens,
            EstimatedAiCostNgn = totalAiCostNgn,
            AiByDomain = aiByDomain,
            SecurityEventsCount = securityEventsCount,
            PendingOutboxCount = pendingOutboxCount
        }));
    }

    // =========================================================================
    // 2. PAGINATED LANDLORDS, PROPERTIES & APARTMENTS WITH ENABLE/DISABLE
    // =========================================================================
    [Authorize]
    [HttpGet("admin/landlords")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPaginatedLandlords(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 8,
        [FromQuery] string? search = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 1000);

        var query = _db.Organisations.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(o =>
                o.Name.ToLower().Contains(term) ||
                o.ContactEmail.ToLower().Contains(term) ||
                o.State.ToLower().Contains(term));
        }

        int total = await query.CountAsync(ct);
        var orgs = await query
            .OrderByDescending(o => o.CreatedAtUtc)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var orgIds = orgs.Select(o => o.Id).ToList();
        var propCounts = await _db.Properties.AsNoTracking()
            .Where(p => orgIds.Contains(p.OrganisationId) && !p.IsDeleted)
            .GroupBy(p => p.OrganisationId)
            .Select(g => new { OrgId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.OrgId, x => x.Count, ct);

        var unitCounts = await _db.Units.AsNoTracking()
            .Where(u => orgIds.Contains(u.OrganisationId) && !u.IsDeleted)
            .GroupBy(u => u.OrganisationId)
            .Select(g => new { OrgId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.OrgId, x => x.Count, ct);

        var subs = await _db.OrganisationSubscriptions.AsNoTracking()
            .Include(s => s.Plan)
            .Where(s => orgIds.Contains(s.OrganisationId))
            .ToListAsync(ct);

        var items = orgs.Select(o =>
        {
            var latestSub = subs.Where(s => s.OrganisationId == o.Id).OrderByDescending(s => s.ExpiresAtUtc).FirstOrDefault();
            return new
            {
                o.Id,
                o.Name,
                o.Slug,
                o.OrganisationType,
                o.RegistrationNumber,
                o.ContactEmail,
                o.ContactPhone,
                o.City,
                o.State,
                o.IsVerified,
                IsEnabled = o.IsActive,
                PropertyCount = propCounts.GetValueOrDefault(o.Id, 0),
                ApartmentCount = unitCounts.GetValueOrDefault(o.Id, 0),
                PlanName = latestSub?.Plan?.Name ?? "No Active Plan",
                SubscriptionStatus = latestSub?.Status ?? "None",
                o.CreatedAtUtc
            };
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    [Authorize]
    [HttpPatch("admin/landlords/{id:guid}/status")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleLandlordStatus(
        Guid id,
        [FromBody] ToggleEntityStatusRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var org = await _db.Organisations.FirstOrDefaultAsync(o => o.Id == id, ct)
                  ?? throw new KeyNotFoundException("Landlord organisation not found.");

        org.IsActive = req.IsEnabled;

        // Pause or resume published listings owned by this organisation
        var orgListings = await _db.PropertyListings.Where(l => l.OrganisationId == org.Id).ToListAsync(ct);
        foreach (var l in orgListings)
        {
            if (!req.IsEnabled && l.Status == ListingStatus.Published)
                l.Status = ListingStatus.Paused;
            else if (req.IsEnabled && l.Status == ListingStatus.Paused)
                l.Status = ListingStatus.Published;
        }

        _audit.EnqueueAudit(req.IsEnabled ? "Admin.LandlordEnabled" : "Admin.LandlordDisabled", nameof(Domain.Modules.Organisations.Organisation), org.Id.ToString(), org.Id);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { org.Id, IsEnabled = org.IsActive },
            req.IsEnabled ? $"Enabled landlord '{org.Name}'." : $"Disabled landlord '{org.Name}' (essential tenant services remain active)."));
    }

    // =========================================================================
    // 2B. PAGINATED TENANTS LISTING WITH ENABLE / DISABLE & PASS ASSIGNMENT
    // =========================================================================
    [Authorize]
    [HttpGet("admin/tenants")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPaginatedAdminTenants(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        [FromQuery] string? search = null,
        CancellationToken ct = default)
    {
        RequireSupportOrAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 250);
        var now = DateTime.UtcNow;
        var activeTenancyStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var tenantRoles = new[] { SystemRole.Tenant, SystemRole.ProspectiveTenant };
        var tenantRoleUserIds = (await _db.UserRoleAssignments.AsNoTracking()
            .Where(r => tenantRoles.Contains(r.Role))
            .Select(r => new { r.UserId, r.Role })
            .ToListAsync(ct));

        var roleMap = tenantRoleUserIds
            .GroupBy(x => x.UserId)
            .ToDictionary(g => g.Key, g => g.Select(x => x.Role).Distinct().ToHashSet());

        var allTenantRecords = await _db.Tenants.AsNoTracking().ToListAsync(ct);
        var hhEntitlements = await _db.HouseHuntingEntitlements.AsNoTracking()
            .Where(e => e.IsActive && !e.IsCancelledOrRefunded)
            .ToListAsync(ct);
        var creditWalletsMap = await _db.TenantAiCreditWallets.AsNoTracking()
            .ToDictionaryAsync(w => w.UserId, ct);
        var hhRequests = await _db.HouseHuntingRequests.AsNoTracking()
            .Include(r => r.PreferredLocations)
            .ToListAsync(ct);
        var hhShortlists = await _db.HouseHuntingShortlists.AsNoTracking()
            .GroupBy(s => s.UserId)
            .Select(g => new { UserId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UserId, x => x.Count, ct);

        var candidateUserIds = roleMap.Keys
            .Concat(allTenantRecords.Where(t => t.UserId.HasValue).Select(t => t.UserId!.Value))
            .Concat(hhEntitlements.Select(e => e.UserId))
            .Concat(creditWalletsMap.Keys)
            .Concat(hhRequests.Select(r => r.UserId))
            .Distinct()
            .ToHashSet();

        var users = await _db.Users.AsNoTracking()
            .Where(u => candidateUserIds.Contains(u.Id))
            .ToListAsync(ct);
        var profiles = await _db.UserProfiles.AsNoTracking()
            .Where(p => candidateUserIds.Contains(p.UserId))
            .ToDictionaryAsync(p => p.UserId, ct);

        var allTenancies = await _db.Tenancies.AsNoTracking().ToListAsync(ct);
        var propIds = allTenancies.Select(t => t.PropertyId).Distinct().ToList();
        var unitIds = allTenancies.Select(t => t.UnitId).Distinct().ToList();
        var orgIds = allTenancies.Select(t => t.OrganisationId).Distinct().ToList();

        var propsMap = await _db.Properties.AsNoTracking()
            .Where(p => propIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, ct);
        var unitsMap = await _db.Units.AsNoTracking()
            .Where(u => unitIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, ct);
        var orgsMap = await _db.Organisations.AsNoTracking()
            .Where(o => orgIds.Contains(o.Id))
            .ToDictionaryAsync(o => o.Id, o => o.Name, ct);

        var obligations = await _db.RentObligations.AsNoTracking()
            .Where(o => o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .GroupBy(o => o.TenantId)
            .Select(g => new
            {
                TenantId = g.Key,
                Paid = g.Sum(x => x.AmountPaid),
                Arrears = g.Sum(x => x.BalanceAmount)
            })
            .ToDictionaryAsync(x => x.TenantId, ct);

        var matchedTenantRecordIds = new HashSet<Guid>();
        var unifiedRows = new List<TenantAdminRowDto>();

        foreach (var u in users)
        {
            var prof = profiles.GetValueOrDefault(u.Id);
            var linkedTenants = allTenantRecords
                .Where(t => t.UserId == u.Id || string.Equals(t.Email, u.Email, StringComparison.OrdinalIgnoreCase))
                .ToList();
            foreach (var lt in linkedTenants)
                matchedTenantRecordIds.Add(lt.Id);

            var linkedTenantIds = linkedTenants.Select(t => t.Id).ToHashSet();
            var userTenancies = allTenancies
                .Where(t => linkedTenantIds.Contains(t.TenantId))
                .OrderByDescending(t => activeTenancyStatuses.Contains(t.Status))
                .ThenByDescending(t => t.EndDateUtc)
                .ToList();

            var activeTenancy = userTenancies.FirstOrDefault(t =>
                activeTenancyStatuses.Contains(t.Status) && t.EndDateUtc >= now.AddDays(-7));
            var latestTenancy = activeTenancy ?? userTenancies.FirstOrDefault();

            var latestProp = latestTenancy is not null ? propsMap.GetValueOrDefault(latestTenancy.PropertyId) : null;
            var latestUnit = latestTenancy is not null ? unitsMap.GetValueOrDefault(latestTenancy.UnitId) : null;
            var latestLandlord = latestTenancy is not null ? orgsMap.GetValueOrDefault(latestTenancy.OrganisationId, "Landlord") : null;

            var userHhReqs = hhRequests.Where(r => r.UserId == u.Id).ToList();
            var prefLoc = userHhReqs.SelectMany(r => r.PreferredLocations).OrderBy(l => l.PriorityRank).FirstOrDefault();

            string state = latestProp?.State
                ?? (!string.IsNullOrWhiteSpace(prof?.ResidentialState) ? prof!.ResidentialState! : null)
                ?? prefLoc?.State
                ?? "Lagos";
            string city = latestProp?.CityOrLga
                ?? (!string.IsNullOrWhiteSpace(prof?.ResidentialCity) ? prof!.ResidentialCity! : null)
                ?? (!string.IsNullOrWhiteSpace(prefLoc?.CityOrLga) ? prefLoc!.CityOrLga : prefLoc?.Neighbourhood)
                ?? "Metropolitan";

            decimal totalPaid = linkedTenantIds.Sum(tid => obligations.GetValueOrDefault(tid)?.Paid ?? 0m);
            decimal totalArrears = linkedTenantIds.Sum(tid => obligations.GetValueOrDefault(tid)?.Arrears ?? 0m);

            var activePass = hhEntitlements
                .Where(e => e.UserId == u.Id && e.StartsAtUtc <= now && e.ExpiresAtUtc >= now)
                .OrderByDescending(e => e.ExpiresAtUtc)
                .FirstOrDefault();
            var wallet = creditWalletsMap.GetValueOrDefault(u.Id);
            decimal creditBal = wallet?.BalanceCredits ?? 0m;

            var roles = roleMap.GetValueOrDefault(u.Id);
            string category = activeTenancy is not null
                ? "Active Lease Tenant"
                : userTenancies.Count > 0
                    ? "Past Lease Tenant"
                    : (roles != null && roles.Contains(SystemRole.ProspectiveTenant)) || userHhReqs.Count > 0 || creditBal > 0m || activePass is not null
                        ? "Prospective House-Hunter"
                        : "Registered Tenant";

            string fullName = prof is not null && !string.IsNullOrWhiteSpace($"{prof.FirstName} {prof.LastName}".Trim())
                ? $"{prof.FirstName} {prof.LastName}".Trim()
                : linkedTenants.FirstOrDefault()?.FullName ?? u.Email;

            bool isEnabled = !u.IsSuspended && (linkedTenants.Count == 0 || linkedTenants.Any(t => t.IsEnabled));

            unifiedRows.Add(new TenantAdminRowDto(
                Id: u.Id,
                UserId: u.Id,
                TenantRecordId: linkedTenants.FirstOrDefault()?.Id,
                FullName: fullName,
                Email: u.Email,
                PhoneNumber: !string.IsNullOrWhiteSpace(u.PhoneNumber) ? u.PhoneNumber : (linkedTenants.FirstOrDefault()?.PhoneNumber ?? ""),
                Occupation: linkedTenants.FirstOrDefault(t => !string.IsNullOrWhiteSpace(t.EmployerOrOccupation))?.EmployerOrOccupation,
                TenantCategory: category,
                City: city,
                State: state,
                HasPortalAccount: true,
                EmailVerified: u.EmailVerified,
                ActiveTenancyCount: userTenancies.Count(t => activeTenancyStatuses.Contains(t.Status)),
                TotalTenancyCount: userTenancies.Count,
                CurrentApartment: latestUnit is not null && latestProp is not null ? $"{latestUnit.UnitNumber} — {latestProp.Name}" : null,
                CurrentLandlordName: latestLandlord,
                CurrentRentAmount: latestTenancy?.RentAmount ?? 0m,
                CurrentRentFrequency: latestTenancy?.RentFrequency.ToString(),
                TenancyStatus: latestTenancy?.Status.ToString() ?? "No Lease",
                LeaseEndsAtUtc: latestTenancy?.EndDateUtc,
                TotalRentPaid: totalPaid,
                ArrearsBalance: totalArrears,
                PlanName: creditBal > 0m ? "AI Credits Active" : "Free Tenant Portal",
                SubscriptionStatus: creditBal > 0m
                    ? $"{creditBal:0.##} Credits Available (Used {wallet?.TotalCreditsUsed ?? 0m:0.##})"
                    : "0 AI Credits",
                PassExpiresAtUtc: null,
                ActiveSearchAlertsCount: userHhReqs.Count(r => r.Status == HouseHuntingRequestStatus.Active),
                ShortlistedCount: hhShortlists.GetValueOrDefault(u.Id, 0),
                IsEnabled: isEnabled,
                CreatedAtUtc: u.CreatedAtUtc));
        }

        // Include Landlord-recorded / invited Tenants who haven't created a portal User account yet
        foreach (var orphan in allTenantRecords.Where(t => !matchedTenantRecordIds.Contains(t.Id)))
        {
            var tTenancies = allTenancies
                .Where(t => t.TenantId == orphan.Id)
                .OrderByDescending(t => activeTenancyStatuses.Contains(t.Status))
                .ThenByDescending(t => t.EndDateUtc)
                .ToList();
            var activeTenancy = tTenancies.FirstOrDefault(t => activeTenancyStatuses.Contains(t.Status));
            var latestTenancy = activeTenancy ?? tTenancies.FirstOrDefault();
            var latestProp = latestTenancy is not null ? propsMap.GetValueOrDefault(latestTenancy.PropertyId) : null;
            var latestUnit = latestTenancy is not null ? unitsMap.GetValueOrDefault(latestTenancy.UnitId) : null;
            var latestLandlord = orgsMap.GetValueOrDefault(orphan.OrganisationId, "Landlord");
            var ob = obligations.GetValueOrDefault(orphan.Id);

            unifiedRows.Add(new TenantAdminRowDto(
                Id: orphan.Id,
                UserId: null,
                TenantRecordId: orphan.Id,
                FullName: orphan.FullName,
                Email: orphan.Email,
                PhoneNumber: orphan.PhoneNumber,
                Occupation: orphan.EmployerOrOccupation,
                TenantCategory: activeTenancy is not null ? "Active Lease Tenant" : "Invited (Pending Signup)",
                City: latestProp?.CityOrLga ?? "Metropolitan",
                State: latestProp?.State ?? "Lagos",
                HasPortalAccount: false,
                EmailVerified: orphan.ContactVerified,
                ActiveTenancyCount: tTenancies.Count(t => activeTenancyStatuses.Contains(t.Status)),
                TotalTenancyCount: tTenancies.Count,
                CurrentApartment: latestUnit is not null && latestProp is not null ? $"{latestUnit.UnitNumber} — {latestProp.Name}" : null,
                CurrentLandlordName: latestLandlord,
                CurrentRentAmount: latestTenancy?.RentAmount ?? 0m,
                CurrentRentFrequency: latestTenancy?.RentFrequency.ToString(),
                TenancyStatus: latestTenancy?.Status.ToString() ?? "PendingInvitation",
                LeaseEndsAtUtc: latestTenancy?.EndDateUtc,
                TotalRentPaid: ob?.Paid ?? 0m,
                ArrearsBalance: ob?.Arrears ?? 0m,
                PlanName: "Free Tenant Portal",
                SubscriptionStatus: "0 AI Credits",
                PassExpiresAtUtc: null,
                ActiveSearchAlertsCount: 0,
                ShortlistedCount: 0,
                IsEnabled: orphan.IsEnabled,
                CreatedAtUtc: orphan.CreatedAtUtc));
        }

        IEnumerable<TenantAdminRowDto> filtered = unifiedRows.OrderByDescending(r => r.CreatedAtUtc);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            filtered = filtered.Where(r =>
                r.FullName.ToLowerInvariant().Contains(term) ||
                r.Email.ToLowerInvariant().Contains(term) ||
                r.State.ToLowerInvariant().Contains(term) ||
                (r.CurrentApartment != null && r.CurrentApartment.ToLowerInvariant().Contains(term)) ||
                (r.CurrentLandlordName != null && r.CurrentLandlordName.ToLowerInvariant().Contains(term)));
        }

        var filteredList = filtered.ToList();
        int total = filteredList.Count;
        var pagedItems = filteredList.Skip((page - 1) * pageSize).Take(pageSize).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Summary = new
            {
                TotalTenants = unifiedRows.Count,
                ActiveLeaseTenants = unifiedRows.Count(r => r.TenantCategory == "Active Lease Tenant"),
                HouseHunters = unifiedRows.Count(r => r.TenantCategory == "Prospective House-Hunter"),
                ActivePaidPasses = unifiedRows.Count(r => r.PlanName == "AI Credits Active"),
                TotalTenantCreditBalance = decimal.Round(creditWalletsMap.Values.Sum(w => w.BalanceCredits), 2),
                EnabledTenants = unifiedRows.Count(r => r.IsEnabled),
                DisabledTenants = unifiedRows.Count(r => !r.IsEnabled),
                TotalTenantArrears = unifiedRows.Sum(r => r.ArrearsBalance)
            },
            Items = pagedItems,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    private sealed record TenantAdminRowDto(
        Guid Id,
        Guid? UserId,
        Guid? TenantRecordId,
        string FullName,
        string Email,
        string PhoneNumber,
        string? Occupation,
        string TenantCategory,
        string City,
        string State,
        bool HasPortalAccount,
        bool EmailVerified,
        int ActiveTenancyCount,
        int TotalTenancyCount,
        string? CurrentApartment,
        string? CurrentLandlordName,
        decimal CurrentRentAmount,
        string? CurrentRentFrequency,
        string TenancyStatus,
        DateTime? LeaseEndsAtUtc,
        decimal TotalRentPaid,
        decimal ArrearsBalance,
        string PlanName,
        string SubscriptionStatus,
        DateTime? PassExpiresAtUtc,
        int ActiveSearchAlertsCount,
        int ShortlistedCount,
        bool IsEnabled,
        DateTime CreatedAtUtc);

    [Authorize]
    [HttpPatch("admin/tenants/{id:guid}/status")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleAdminTenantStatus(
        Guid id,
        [FromBody] ToggleEntityStatusRequest req,
        CancellationToken ct)
    {
        RequireAdmin();

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == id, ct);
        var tenantById = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == id, ct);

        if (user is null && tenantById is not null && tenantById.UserId.HasValue)
        {
            user = await _db.Users.FirstOrDefaultAsync(u => u.Id == tenantById.UserId.Value, ct);
        }

        if (user is null && tenantById is null)
            throw new KeyNotFoundException("Tenant record not found.");

        string displayLabel = tenantById?.FullName ?? user?.Email ?? id.ToString();

        if (user is not null)
        {
            user.IsSuspended = !req.IsEnabled;
            user.SuspensionReason = req.IsEnabled ? null : "Disabled by Platform Administrator";

            if (!req.IsEnabled)
            {
                var activeSessions = await _db.UserSessions
                    .Where(s => s.UserId == user.Id && !s.IsRevoked)
                    .ToListAsync(ct);
                foreach (var sess in activeSessions)
                {
                    sess.IsRevoked = true;
                    sess.RevokedAtUtc = DateTime.UtcNow;
                    sess.RevocationReason = "Tenant account disabled by Admin";
                }
            }

            var linkedTenants = await _db.Tenants
                .Where(t => t.UserId == user.Id || t.Email.ToLower() == user.Email.ToLower())
                .ToListAsync(ct);
            foreach (var lt in linkedTenants)
            {
                lt.IsEnabled = req.IsEnabled;
            }
        }
        else if (tenantById is not null)
        {
            tenantById.IsEnabled = req.IsEnabled;
        }

        _audit.EnqueueAudit(
            req.IsEnabled ? "Admin.TenantEnabled" : "Admin.TenantDisabled",
            nameof(Domain.Modules.Tenancies.Tenant),
            id.ToString(),
            tenantById?.OrganisationId,
            _currentUser.UserId,
            new { summary = $"{(req.IsEnabled ? "Enabled" : "Disabled")} tenant '{displayLabel}'" });

        await _db.SaveChangesAsync(ct);
        if (user is not null)
        {
            AuthSessionSecurityTracker.InvalidateUser(user.Id);
        }

        return Ok(new ApiEnvelope<object>(
            true,
            new { Id = id, req.IsEnabled },
            req.IsEnabled ? $"Enabled tenant '{displayLabel}'." : $"Disabled tenant '{displayLabel}'."));
    }

    [Authorize]
    [HttpPost("admin/tenants/{userId:guid}/assign-pass")]
    public async Task<ActionResult<ApiEnvelope<object>>> AssignTenantPackageAdmin(
        Guid userId,
        [FromBody] AssignOrgSubscriptionRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId, ct)
                   ?? throw new KeyNotFoundException("Registered tenant user account not found.");

        var plan = await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.Id == req.SubscriptionPlanId && p.Audience == "Tenant", ct)
                   ?? throw new KeyNotFoundException("Tenant subscription package not found.");

        var now = DateTime.UtcNow;
        var activeEnts = await _db.HouseHuntingEntitlements
            .Where(e => e.UserId == userId && e.IsActive)
            .ToListAsync(ct);

        if (plan.IsFreemium)
        {
            foreach (var ent in activeEnts)
            {
                ent.IsActive = false;
                ent.ExpiresAtUtc = now;
            }
            _audit.EnqueueAudit("Admin.TenantSwitchedToFreemium", nameof(Domain.Modules.Identity.User), userId.ToString(), null, _currentUser.UserId,
                new { summary = $"Switched tenant '{user.Email}' to {plan.Name}" });
            await _db.SaveChangesAsync(ct);
            return Ok(new ApiEnvelope<object>(true, new { UserId = userId, PlanName = plan.Name }, $"Tenant '{user.Email}' set to '{plan.Name}'."));
        }

        int validityDays = plan.ValidityDays > 0 ? plan.ValidityDays : 30;
        var existingActive = activeEnts.OrderByDescending(e => e.ExpiresAtUtc).FirstOrDefault(e => e.ExpiresAtUtc >= now);
        if (existingActive is not null)
        {
            existingActive.ExpiresAtUtc = existingActive.ExpiresAtUtc.AddDays(validityDays);
            existingActive.AllowedActiveRequests = Math.Max(1, plan.IncludedActiveRequests);
            existingActive.AllowedAiComparisons = Math.Max(10, plan.MonthlyAiRequestsAllowance);
        }
        else
        {
            var feeCfg = await _db.HouseHuntingFeeConfigs.OrderByDescending(c => c.UpdatedAtUtc).FirstOrDefaultAsync(ct);
            var purchase = new Domain.Modules.HouseHunting.HouseHuntingPurchase
            {
                UserId = userId,
                FeeConfigId = feeCfg?.Id ?? Guid.Empty,
                PaymentReference = $"ADM-PASS-{Guid.NewGuid():N}"[..20].ToUpperInvariant(),
                AmountPaid = 0m,
                PaymentStatus = PaymentStatus.Verified,
                VerifiedAtUtc = now
            };
            _db.HouseHuntingPurchases.Add(purchase);
            _db.HouseHuntingEntitlements.Add(new Domain.Modules.HouseHunting.HouseHuntingEntitlement
            {
                UserId = userId,
                PurchaseId = purchase.Id,
                StartsAtUtc = now,
                ExpiresAtUtc = now.AddDays(validityDays),
                AllowedActiveRequests = Math.Max(1, plan.IncludedActiveRequests),
                AllowedAiComparisons = Math.Max(10, plan.MonthlyAiRequestsAllowance),
                MaxResultsPerRun = 25,
                IsActive = true
            });
        }

        _audit.EnqueueAudit("Admin.TenantPassAssigned", nameof(Domain.Modules.Identity.User), userId.ToString(), null, _currentUser.UserId,
            new { summary = $"Assigned '{plan.Name}' ({validityDays} days) to tenant '{user.Email}'" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { UserId = userId, PlanName = plan.Name }, $"Assigned '{plan.Name}' ({validityDays} days) to '{user.Email}'."));
    }

    [Authorize]
    [HttpGet("admin/properties")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPaginatedAdminProperties(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 8,
        [FromQuery] string? search = null,
        [FromQuery] string? state = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 1000);

        var query = _db.Properties.AsNoTracking().Where(p => !p.IsDeleted);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(p =>
                p.Name.ToLower().Contains(term) ||
                p.Code.ToLower().Contains(term) ||
                p.Neighbourhood.ToLower().Contains(term));
        }
        if (!string.IsNullOrWhiteSpace(state))
            query = query.Where(p => p.State.ToLower() == state.Trim().ToLower());

        int total = await query.CountAsync(ct);
        var props = await query
            .OrderByDescending(p => p.CreatedAtUtc)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var orgIds = props.Select(p => p.OrganisationId).Distinct().ToList();
        var orgNames = await _db.Organisations.AsNoTracking()
            .Where(o => orgIds.Contains(o.Id))
            .ToDictionaryAsync(o => o.Id, o => o.Name, ct);

        var propIds = props.Select(p => p.Id).ToList();
        var unitCounts = await _db.Units.AsNoTracking()
            .Where(u => propIds.Contains(u.PropertyId) && !u.IsDeleted)
            .GroupBy(u => u.PropertyId)
            .Select(g => new { PropId = g.Key, Total = g.Count(), Enabled = g.Count(x => x.IsEnabled) })
            .ToDictionaryAsync(x => x.PropId, ct);

        var items = props.Select(p =>
        {
            var uc = unitCounts.GetValueOrDefault(p.Id);
            bool isEnabled = p.Status != PropertyStatus.Archived;
            return new
            {
                p.Id,
                p.Name,
                p.Code,
                OrganisationId = p.OrganisationId,
                LandlordName = orgNames.GetValueOrDefault(p.OrganisationId, "Unknown"),
                PropertyType = p.PropertyType.ToString(),
                Condition = p.Condition.ToString(),
                Status = p.Status.ToString(),
                IsEnabled = isEnabled,
                p.StreetAddress,
                p.Neighbourhood,
                p.CityOrLga,
                p.State,
                ApartmentCount = uc?.Total ?? 0,
                EnabledApartmentCount = uc?.Enabled ?? 0,
                p.CreatedAtUtc
            };
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    [Authorize]
    [HttpPatch("admin/properties/{id:guid}/status")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleAdminPropertyStatus(
        Guid id,
        [FromBody] ToggleEntityStatusRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == id && !p.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Property not found.");

        prop.Status = req.IsEnabled ? PropertyStatus.Active : PropertyStatus.Archived;

        var listings = await _db.PropertyListings.Where(l => l.PropertyId == prop.Id).ToListAsync(ct);
        foreach (var l in listings)
        {
            if (!req.IsEnabled && l.Status == ListingStatus.Published)
                l.Status = ListingStatus.Paused;
            else if (req.IsEnabled && l.Status == ListingStatus.Paused)
                l.Status = ListingStatus.Published;
        }

        _audit.EnqueueAudit(req.IsEnabled ? "Admin.PropertyEnabled" : "Admin.PropertyDisabled", nameof(Domain.Modules.Properties.Property), prop.Id.ToString(), prop.OrganisationId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { prop.Id, Status = prop.Status.ToString(), IsEnabled = req.IsEnabled },
            req.IsEnabled ? $"Property '{prop.Name}' enabled." : $"Property '{prop.Name}' disabled."));
    }

    [Authorize]
    [HttpGet("admin/apartments")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPaginatedAdminApartments(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 8,
        [FromQuery] string? search = null,
        [FromQuery] Guid? propertyId = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 1000);
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var query = from u in _db.Units.AsNoTracking()
                    join p in _db.Properties.AsNoTracking() on u.PropertyId equals p.Id
                    join o in _db.Organisations.AsNoTracking() on u.OrganisationId equals o.Id
                    where !u.IsDeleted && !p.IsDeleted
                    select new { Unit = u, Prop = p, Org = o };

        if (propertyId.HasValue)
            query = query.Where(x => x.Unit.PropertyId == propertyId.Value);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(x =>
                x.Unit.UnitNumber.ToLower().Contains(term) ||
                x.Prop.Name.ToLower().Contains(term) ||
                x.Org.Name.ToLower().Contains(term) ||
                x.Prop.Neighbourhood.ToLower().Contains(term));
        }

        int total = await query.CountAsync(ct);
        var rows = await query
            .OrderByDescending(x => x.Unit.CreatedAtUtc)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var unitIds = rows.Select(r => r.Unit.Id).ToList();
        var occupiedSet = (await _db.Tenancies.AsNoTracking()
            .Where(t => unitIds.Contains(t.UnitId) && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .Distinct()
            .ToListAsync(ct)).ToHashSet();

        var billCounts = await _db.UnitBills.AsNoTracking()
            .Where(b => unitIds.Contains(b.UnitId))
            .GroupBy(b => b.UnitId)
            .Select(g => new { UnitId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.UnitId, x => x.Count, ct);

        var items = rows.Select(r => new
        {
            r.Unit.Id,
            r.Unit.UnitNumber,
            PropertyId = r.Prop.Id,
            PropertyName = r.Prop.Name,
            Location = $"{r.Prop.Neighbourhood}, {r.Prop.State}",
            LandlordName = r.Org.Name,
            UnitType = r.Unit.UnitType.ToString(),
            r.Unit.Bedrooms,
            r.Unit.Bathrooms,
            r.Unit.StandardRentAmount,
            RentFrequency = r.Unit.RentFrequency.ToString(),
            r.Unit.LegalFeeAmount,
            SecurityDamagesAmount = r.Unit.CautionDepositAmount,
            r.Unit.AnnualServiceCharge,
            RecurringBillsCount = billCounts.GetValueOrDefault(r.Unit.Id, 0),
            IsOccupied = occupiedSet.Contains(r.Unit.Id),
            r.Unit.IsMarkedVacant,
            r.Unit.VacantDateUtc,
            r.Unit.IsEnabled
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    [Authorize]
    [HttpPatch("admin/apartments/{id:guid}/status")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleAdminApartmentStatus(
        Guid id,
        [FromBody] ToggleEntityStatusRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == id && !u.IsDeleted, ct)
                   ?? throw new KeyNotFoundException("Apartment not found.");

        unit.IsEnabled = req.IsEnabled;

        var listings = await _db.PropertyListings.Where(l => l.UnitId == unit.Id).ToListAsync(ct);
        foreach (var l in listings)
        {
            if (!req.IsEnabled && l.Status == ListingStatus.Published)
                l.Status = ListingStatus.Paused;
            else if (req.IsEnabled && l.Status == ListingStatus.Paused)
                l.Status = ListingStatus.Published;
        }

        _audit.EnqueueAudit(req.IsEnabled ? "Admin.ApartmentEnabled" : "Admin.ApartmentDisabled", nameof(Domain.Modules.Properties.Unit), unit.Id.ToString(), unit.OrganisationId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { unit.Id, unit.IsEnabled },
            req.IsEnabled ? $"Apartment '{unit.UnitNumber}' enabled." : $"Apartment '{unit.UnitNumber}' disabled."));
    }

    // =========================================================================
    // 3. FEES & SUBSCRIPTIONS MANAGEMENT (ANNUAL PLANS CRUD + ORG SUBS + UNIFORM FEE)
    // =========================================================================
    [Authorize]
    [HttpGet("admin/subscriptions/plans")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAllAdminSubscriptionPlans(CancellationToken ct)
    {
        RequireAdmin();
        var plans = await _db.SubscriptionPlans.AsNoTracking()
            .OrderBy(p => p.Audience)
            .ThenBy(p => p.SortOrder)
            .ThenBy(p => p.AnnualPrice)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, plans.Select(SubscriptionAccessGuard.MapPlanResponse).ToList()));
    }

    [Authorize]
    [HttpPost("admin/subscriptions/plans")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateSubscriptionPlan(
        [FromBody] UpsertSubscriptionPlanRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var code = req.Code.Trim().ToUpperInvariant();
        if (await _db.SubscriptionPlans.AnyAsync(p => p.Code == code, ct))
            throw new InvalidOperationException($"Subscription plan with code '{code}' already exists.");

        string audience = string.Equals(req.Audience?.Trim(), "Tenant", StringComparison.OrdinalIgnoreCase)
            ? "Tenant"
            : "Landlord";
        bool isFreemium = req.IsFreemium || req.AnnualPrice <= 0m;
        var resolvedFeatures = req.EnabledFeatures is not null
            ? req.EnabledFeatures
            : SubscriptionFeatureCatalog.ParseFeatures(null, audience, isFreemium, code);

        var plan = new SubscriptionPlan
        {
            Name = req.Name.Trim(),
            Code = code,
            Audience = audience,
            IsFreemium = isFreemium,
            Description = req.Description.Trim(),
            MonthlyPrice = 0m,
            AnnualPrice = isFreemium ? 0m : decimal.Round(req.AnnualPrice, 2),
            MaxProperties = audience == "Tenant" ? 0 : req.MaxProperties,
            MaxUnits = audience == "Tenant" ? 0 : req.MaxUnits,
            MaxStaffAccounts = audience == "Tenant" ? 0 : req.MaxStaffAccounts,
            MonthlyAiRequestsAllowance = req.MonthlyAiRequestsAllowance,
            ActiveMarketplaceListingsAllowance = audience == "Tenant" ? 0 : req.ActiveMarketplaceListingsAllowance,
            StorageQuotaMb = req.StorageQuotaMb,
            ValidityDays = audience == "Tenant" ? Math.Max(1, req.ValidityDays) : 365,
            IncludedActiveRequests = audience == "Tenant" ? Math.Max(1, req.IncludedActiveRequests) : 0,
            IncludesAdvancedReports = resolvedFeatures.Contains(SubscriptionFeatureCatalog.AdvancedFinancialReports, StringComparer.OrdinalIgnoreCase) || req.IncludesAdvancedReports,
            FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(resolvedFeatures),
            SortOrder = req.SortOrder,
            IsActive = req.IsActive
        };
        _db.SubscriptionPlans.Add(plan);

        if (audience == "Tenant" && !isFreemium)
        {
            await SyncLegacyHouseHuntingFeeRowAsync(plan, ct);
        }
        _audit.EnqueueAudit("SubscriptionPlan.Created", nameof(SubscriptionPlan), plan.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Created {plan.Audience} package '{plan.Name}' ({resolvedFeatures.Count} features)" });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, SubscriptionAccessGuard.MapPlanResponse(plan), $"Created {plan.Audience} subscription package '{plan.Name}'."));
    }

    [Authorize]
    [HttpPut("admin/subscriptions/plans/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateSubscriptionPlan(
        Guid id,
        [FromBody] UpsertSubscriptionPlanRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var plan = await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.Id == id, ct)
                   ?? throw new KeyNotFoundException("Subscription plan not found.");

        string audience = string.Equals(req.Audience?.Trim(), "Tenant", StringComparison.OrdinalIgnoreCase)
            ? "Tenant"
            : (string.IsNullOrWhiteSpace(req.Audience) ? plan.Audience : "Landlord");
        bool isFreemium = req.IsFreemium || req.AnnualPrice <= 0m;
        var resolvedFeatures = req.EnabledFeatures is not null
            ? req.EnabledFeatures
            : SubscriptionFeatureCatalog.ParseFeatures(plan.FeaturesJson, audience, isFreemium, plan.Code);

        plan.Name = req.Name.Trim();
        plan.Code = req.Code.Trim().ToUpperInvariant();
        plan.Audience = audience;
        plan.IsFreemium = isFreemium;
        plan.Description = req.Description.Trim();
        plan.MonthlyPrice = 0m;
        plan.AnnualPrice = isFreemium ? 0m : decimal.Round(req.AnnualPrice, 2);
        plan.MaxProperties = audience == "Tenant" ? 0 : req.MaxProperties;
        plan.MaxUnits = audience == "Tenant" ? 0 : req.MaxUnits;
        plan.MaxStaffAccounts = audience == "Tenant" ? 0 : req.MaxStaffAccounts;
        plan.MonthlyAiRequestsAllowance = req.MonthlyAiRequestsAllowance;
        plan.ActiveMarketplaceListingsAllowance = audience == "Tenant" ? 0 : req.ActiveMarketplaceListingsAllowance;
        plan.StorageQuotaMb = req.StorageQuotaMb;
        plan.ValidityDays = audience == "Tenant" ? Math.Max(1, req.ValidityDays) : 365;
        plan.IncludedActiveRequests = audience == "Tenant" ? Math.Max(1, req.IncludedActiveRequests) : 0;
        plan.IncludesAdvancedReports = resolvedFeatures.Contains(SubscriptionFeatureCatalog.AdvancedFinancialReports, StringComparer.OrdinalIgnoreCase) || req.IncludesAdvancedReports;
        plan.FeaturesJson = SubscriptionFeatureCatalog.SerializeFeatures(resolvedFeatures);
        plan.SortOrder = req.SortOrder;
        plan.IsActive = req.IsActive;

        if (audience == "Tenant" && !isFreemium)
        {
            await SyncLegacyHouseHuntingFeeRowAsync(plan, ct);
        }

        // Propagate updated numeric limits immediately to active organisation entitlements on this plan
        var subIds = await _db.OrganisationSubscriptions.AsNoTracking()
            .Where(s => s.SubscriptionPlanId == plan.Id)
            .Select(s => s.Id)
            .ToListAsync(ct);
        if (subIds.Count > 0)
        {
            var ents = await _db.SubscriptionEntitlements
                .Where(e => subIds.Contains(e.OrganisationSubscriptionId))
                .ToListAsync(ct);
            foreach (var ent in ents)
            {
                ent.MaxProperties = plan.MaxProperties;
                ent.MaxUnits = plan.MaxUnits;
                ent.MaxStaffAccounts = plan.MaxStaffAccounts;
                ent.MonthlyAiAllowance = plan.MonthlyAiRequestsAllowance;
            }
        }

        _audit.EnqueueAudit("SubscriptionPlan.Updated", nameof(SubscriptionPlan), plan.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Updated {plan.Audience} package '{plan.Name}' ({resolvedFeatures.Count} features enabled)" });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, SubscriptionAccessGuard.MapPlanResponse(plan), $"Updated subscription package '{plan.Name}'."));
    }

    [Authorize]
    [HttpPatch("admin/subscriptions/plans/{id:guid}/status")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleSubscriptionPlanStatus(
        Guid id,
        [FromBody] ToggleEntityStatusRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var plan = await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.Id == id, ct)
                   ?? throw new KeyNotFoundException("Subscription plan not found.");

        plan.IsActive = req.IsEnabled;
        _audit.EnqueueAudit(req.IsEnabled ? "SubscriptionPlan.Enabled" : "SubscriptionPlan.Disabled", nameof(SubscriptionPlan), plan.Id.ToString());
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, plan, req.IsEnabled ? "Plan enabled." : "Plan disabled."));
    }

    [Authorize]
    [HttpGet("admin/subscriptions/organisations")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetOrganisationSubscriptions(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        CancellationToken ct = default)
    {
        RequireAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 1000);

        var query = from s in _db.OrganisationSubscriptions.AsNoTracking()
                    join o in _db.Organisations.AsNoTracking() on s.OrganisationId equals o.Id
                    join p in _db.SubscriptionPlans.AsNoTracking() on s.SubscriptionPlanId equals p.Id
                    orderby s.CreatedAtUtc descending
                    select new
                    {
                        s.Id,
                        s.OrganisationId,
                        OrganisationName = o.Name,
                        o.ContactEmail,
                        PlanId = p.Id,
                        PlanName = p.Name,
                        AnnualPrice = p.AnnualPrice,
                        BillingCycle = "Annual",
                        s.Status,
                        s.StartsAtUtc,
                        s.ExpiresAtUtc,
                        s.AutoRenew
                    };

        int total = await query.CountAsync(ct);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    [Authorize]
    [HttpPost("admin/subscriptions/organisations/{orgId:guid}/assign")]
    public async Task<ActionResult<ApiEnvelope<object>>> AssignOrganisationSubscription(
        Guid orgId,
        [FromBody] AssignOrgSubscriptionRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var plan = await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.Id == req.SubscriptionPlanId, ct)
                   ?? throw new KeyNotFoundException("Subscription plan not found.");

        int years = req.DurationYears > 0
            ? req.DurationYears
            : Math.Max(1, req.DurationMonths / 12);

        var existing = await _db.OrganisationSubscriptions
            .Where(s => s.OrganisationId == orgId)
            .OrderByDescending(s => s.ExpiresAtUtc)
            .FirstOrDefaultAsync(ct);

        if (existing is null)
        {
            existing = new OrganisationSubscription
            {
                OrganisationId = orgId,
                SubscriptionPlanId = plan.Id,
                BillingCycle = "Annual",
                Status = req.Status,
                StartsAtUtc = DateTime.UtcNow,
                ExpiresAtUtc = DateTime.UtcNow.AddYears(years)
            };
            _db.OrganisationSubscriptions.Add(existing);
        }
        else
        {
            existing.SubscriptionPlanId = plan.Id;
            existing.BillingCycle = "Annual";
            existing.Status = req.Status;
            existing.ExpiresAtUtc = DateTime.UtcNow.AddYears(years);
        }

        var ent = await _db.SubscriptionEntitlements
            .FirstOrDefaultAsync(e => e.OrganisationSubscriptionId == existing.Id, ct);
        if (ent is null)
        {
            _db.SubscriptionEntitlements.Add(new SubscriptionEntitlement
            {
                OrganisationId = orgId,
                OrganisationSubscriptionId = existing.Id,
                MaxProperties = plan.MaxProperties,
                MaxUnits = plan.MaxUnits,
                MaxStaffAccounts = plan.MaxStaffAccounts,
                MonthlyAiAllowance = plan.MonthlyAiRequestsAllowance,
                IsActive = true
            });
        }
        else
        {
            ent.MaxProperties = plan.MaxProperties;
            ent.MaxUnits = plan.MaxUnits;
            ent.MaxStaffAccounts = plan.MaxStaffAccounts;
            ent.MonthlyAiAllowance = plan.MonthlyAiRequestsAllowance;
            ent.IsActive = true;
        }

        _audit.EnqueueAudit("OrganisationSubscription.AssignedAnnual", nameof(OrganisationSubscription), existing.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, existing, $"Assigned annual subscription '{plan.Name}' ({years} yr) to organisation."));
    }

    private async Task SyncLegacyHouseHuntingFeeRowAsync(SubscriptionPlan tenantPass, CancellationToken ct)
    {
        var cfg = await _db.HouseHuntingFeeConfigs.OrderByDescending(c => c.UpdatedAtUtc).FirstOrDefaultAsync(ct);
        if (cfg is null) return;
        cfg.PackageName = tenantPass.Name;
        cfg.UniformFeeAmount = tenantPass.AnnualPrice;
        cfg.PromotionalFeeAmount = null;
        cfg.IsPromotionalActive = false;
        cfg.ValidityDays = Math.Max(1, tenantPass.ValidityDays);
        cfg.IncludedActiveRequests = Math.Max(1, tenantPass.IncludedActiveRequests);
        cfg.MaxAiComparisons = Math.Max(5, tenantPass.MonthlyAiRequestsAllowance);
        cfg.IsActive = tenantPass.IsActive;
    }

    // =========================================================================
    // 4. PLATFORM FINANCIAL REPORTS & CSV EXPORT
    // =========================================================================
    [Authorize]
    [HttpGet("admin/reports/financial")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAdminFinancialReport(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        [FromQuery] PaymentPurpose? purpose = null,
        [FromQuery] PaymentStatus? status = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 250);

        // Push financial summary aggregation down to SQL GroupBy (zero full-table Payments materialisation!)
        var payReportGroups = await _db.Payments.AsNoTracking()
            .GroupBy(p => new
            {
                p.Purpose,
                p.SourceType,
                p.Status,
                p.IsReversed,
                IsLive = p.ActualProviderMode != null && p.ActualProviderMode.ToUpper() == "LIVE"
            })
            .Select(g => new
            {
                g.Key.Purpose,
                g.Key.SourceType,
                g.Key.Status,
                g.Key.IsReversed,
                g.Key.IsLive,
                TotalAmount = g.Sum(x => x.Amount),
                TxCount = g.Count()
            })
            .ToListAsync(ct);

        // Section 11: Real revenue strictly excludes TEST transactions!
        decimal saasVerified = payReportGroups
            .Where(g => g.Purpose == PaymentPurpose.LandlordSubscription && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount);
        decimal aiCreditsVerified = payReportGroups
            .Where(g => g.Purpose == PaymentPurpose.TenantAiCredits && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount);
        decimal hhVerified = payReportGroups
            .Where(g => g.Purpose == PaymentPurpose.HouseHuntingFee && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount) + aiCreditsVerified;
        decimal testTransactionsVolume = payReportGroups
            .Where(g => g.Purpose != PaymentPurpose.RentalPayment && g.Status == PaymentStatus.Verified && !g.IsReversed && !g.IsLive)
            .Sum(g => g.TotalAmount);
        int testTransactionsCount = payReportGroups
            .Where(g => g.Purpose != PaymentPurpose.RentalPayment && g.Status == PaymentStatus.Verified && !g.IsReversed && !g.IsLive)
            .Sum(g => g.TxCount);
        decimal rentalGateway = payReportGroups
            .Where(g => g.Purpose == PaymentPurpose.RentalPayment && g.SourceType == PaymentSourceType.GatewayVerified && g.Status == PaymentStatus.Verified && !g.IsReversed && g.IsLive)
            .Sum(g => g.TotalAmount);
        decimal rentalManual = payReportGroups
            .Where(g => g.Purpose == PaymentPurpose.RentalPayment && g.SourceType == PaymentSourceType.ManualRecord && g.Status == PaymentStatus.Verified && !g.IsReversed)
            .Sum(g => g.TotalAmount);
        decimal reversedTotal = payReportGroups.Where(g => g.IsReversed).Sum(g => g.TotalAmount);

        decimal depositsHeld = await _db.Deposits.AsNoTracking().SumAsync(d => (decimal?)(d.AmountHeld - d.AmountRefunded), ct) ?? 0m;
        decimal expensesLogged = await _db.Expenses.AsNoTracking().SumAsync(e => (decimal?)e.Amount, ct) ?? 0m;
        decimal arrearsOutstanding = await _db.RentObligations.AsNoTracking()
            .Where(o => o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .SumAsync(o => (decimal?)o.BalanceAmount, ct) ?? 0m;

        var filteredQuery = from p in _db.Payments.AsNoTracking()
                            join u in _db.Users.AsNoTracking() on p.PayerUserId equals u.Id into ujoin
                            from payer in ujoin.DefaultIfEmpty()
                            join o in _db.Organisations.AsNoTracking() on p.OrganisationId equals o.Id into ojoin
                            from org in ojoin.DefaultIfEmpty()
                            orderby p.PaidAtUtc descending
                            select new
                            {
                                p.Id,
                                p.PaymentReference,
                                Purpose = p.Purpose,
                                PurposeLabel = p.Purpose.ToString(),
                                SourceType = p.SourceType.ToString(),
                                Status = p.Status,
                                StatusLabel = p.Status.ToString(),
                                p.Provider,
                                p.PaymentMethod,
                                p.ApplicationMode,
                                p.ActualProviderMode,
                                p.IsFallbackToTest,
                                p.FallbackReason,
                                p.ProviderTransactionId,
                                p.FulfilmentStatus,
                                p.ClientPlatform,
                                p.VerifiedAtUtc,
                                p.CreatedAtUtc,
                                IsTestTransaction = p.ActualProviderMode != "LIVE",
                                p.Amount,
                                p.AllocatedAmount,
                                p.Currency,
                                p.IsReversed,
                                p.PaidAtUtc,
                                PayerEmail = payer != null ? payer.Email : "Unknown",
                                OrganisationName = org != null ? org.Name : "Platform Direct"
                            };

        if (purpose.HasValue)
            filteredQuery = filteredQuery.Where(x => x.Purpose == purpose.Value);
        if (status.HasValue)
            filteredQuery = filteredQuery.Where(x => x.Status == status.Value);

        int totalCount = await filteredQuery.CountAsync(ct);
        var pagedPayments = await filteredQuery.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);

        var reconciliations = await _db.PaymentReconciliations.AsNoTracking()
            .OrderByDescending(r => r.CreatedAtUtc)
            .Take(20)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Summary = new
            {
                LandlordSaaSRevenue = saasVerified,
                TenantAiCreditsRevenue = aiCreditsVerified,
                UniformHouseHuntingRevenue = hhVerified,
                TotalPlatformRevenue = saasVerified + hhVerified,
                TestTransactionsVolumeExcluded = testTransactionsVolume,
                TestTransactionsCountExcluded = testTransactionsCount,
                RentalGatewayVerifiedVolume = rentalGateway,
                RentalManualRecordedVolume = rentalManual,
                TotalRentalVolumeFacilitated = rentalGateway + rentalManual,
                ReversedTransactionsVolume = reversedTotal,
                ActiveSecurityDepositsHeld = depositsHeld,
                LandlordExpensesTracked = expensesLogged,
                OutstandingRentArrears = arrearsOutstanding
            },
            Transactions = new
            {
                Items = pagedPayments,
                Page = page,
                PageSize = pageSize,
                TotalCount = totalCount,
                TotalPages = Math.Max(1, (int)Math.Ceiling(totalCount / (double)pageSize))
            },
            Reconciliations = reconciliations
        }));
    }

    [Authorize]
    [HttpGet("admin/reports/financial/export-csv")]
    public async Task<IActionResult> ExportFinancialReportCsv(CancellationToken ct)
    {
        RequireAdmin();
        var rows = await (
            from p in _db.Payments.AsNoTracking()
            join u in _db.Users.AsNoTracking() on p.PayerUserId equals u.Id into ujoin
            from payer in ujoin.DefaultIfEmpty()
            join o in _db.Organisations.AsNoTracking() on p.OrganisationId equals o.Id into ojoin
            from org in ojoin.DefaultIfEmpty()
            orderby p.PaidAtUtc descending
            select new
            {
                p.PaidAtUtc,
                p.VerifiedAtUtc,
                p.PaymentReference,
                p.Purpose,
                p.SourceType,
                p.Status,
                p.Provider,
                p.ApplicationMode,
                p.ActualProviderMode,
                p.IsFallbackToTest,
                p.FallbackReason,
                p.FulfilmentStatus,
                p.Amount,
                p.Currency,
                p.IsReversed,
                PayerEmail = payer != null ? payer.Email : "",
                OrganisationName = org != null ? org.Name : "Platform Direct"
            }).Take(25_000).ToListAsync(ct);

        var sb = new StringBuilder();
        sb.AppendLine("PaidAtUtc,VerifiedAtUtc,PaymentReference,Purpose,VerificationSource,Status,Provider,ApplicationMode,ActualProviderMode,IsFallbackToTest,FallbackReason,FulfilmentStatus,Amount,Currency,IsReversed,PayerEmail,Organisation");
        foreach (var r in rows)
        {
            sb.AppendLine($"{r.PaidAtUtc:O},{r.VerifiedAtUtc:O},{EscapeCsv(r.PaymentReference)},{r.Purpose},{r.SourceType},{r.Status},{EscapeCsv(r.Provider)},{r.ApplicationMode},{r.ActualProviderMode},{r.IsFallbackToTest},{EscapeCsv(r.FallbackReason)},{EscapeCsv(r.FulfilmentStatus)},{r.Amount:0.00},{r.Currency},{r.IsReversed},{EscapeCsv(r.PayerEmail)},{EscapeCsv(r.OrganisationName)}");
        }

        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"ogalandlord-financial-report-{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    private static string EscapeCsv(string? val)
    {
        if (string.IsNullOrEmpty(val)) return "";
        string safe = val.Replace("\"", "\"\"");
        if (safe.Length > 0 && (safe[0] is '=' or '+' or '-' or '@' or '\t' or '\r'))
        {
            safe = $"'{safe}";
        }
        return $"\"{safe}\"";
    }

    // =========================================================================
    // 5. USERS, MODERATION, CONNECTORS, VALUATION RULES, AI & AUDIT LOGS
    // =========================================================================
    [Authorize]
    [HttpGet("admin/users")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetUsers(CancellationToken ct)
    {
        RequireSupportOrAdmin();
        var list = await (
            from u in _db.Users.AsNoTracking()
            join p in _db.UserProfiles.AsNoTracking() on u.Id equals p.UserId into profs
            from prof in profs.DefaultIfEmpty()
            orderby u.CreatedAtUtc descending
            select new
            {
                u.Id,
                u.Email,
                u.PhoneNumber,
                FullName = prof != null ? $"{prof.FirstName} {prof.LastName}" : u.Email,
                u.EmailVerified,
                u.PhoneVerified,
                u.MfaEnabled,
                u.IsSuspended,
                u.SuspensionReason,
                u.LastLoginAtUtc,
                u.CreatedAtUtc
            }).Take(1000).ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("admin/users/{id:guid}/suspend")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleUserSuspension(Guid id, [FromQuery] bool suspend = true, [FromQuery] string? reason = null, CancellationToken ct = default)
    {
        RequireAdmin();
        var u = await _db.Users.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw new KeyNotFoundException("User not found.");
        u.IsSuspended = suspend;
        u.SuspensionReason = suspend ? (reason ?? "Suspended by Platform Administrator") : null;

        if (suspend)
        {
            var activeSessions = await _db.UserSessions
                .Where(s => s.UserId == u.Id && !s.IsRevoked)
                .ToListAsync(ct);
            var now = DateTime.UtcNow;
            foreach (var sess in activeSessions)
            {
                sess.IsRevoked = true;
                sess.RevokedAtUtc = now;
                sess.RevocationReason = "UserSuspendedByAdmin";
            }
        }

        _audit.EnqueueAudit(suspend ? "User.Suspended" : "User.Unsuspended", nameof(Domain.Modules.Identity.User), u.Id.ToString());
        await _db.SaveChangesAsync(ct);
        AuthSessionSecurityTracker.InvalidateUser(u.Id);

        return Ok(new ApiEnvelope<object>(true, new
        {
            u.Id,
            u.Email,
            u.PhoneNumber,
            u.IsSuspended,
            u.SuspensionReason,
            u.UpdatedAtUtc
        }));
    }

    [Authorize]
    [HttpGet("admin/organisations")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetOrganisations(CancellationToken ct)
    {
        RequireSupportOrAdmin();
        var orgs = await _db.Organisations.AsNoTracking().OrderByDescending(o => o.CreatedAtUtc).Take(1000).ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, orgs));
    }

    [Authorize]
    [HttpGet("admin/listings/moderation")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetModerationQueue(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 8,
        CancellationToken ct = default)
    {
        RequireSupportOrAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 250);

        var query = _db.PropertyListings.AsNoTracking()
            .OrderByDescending(l => l.IsFlaggedPotentialDuplicate)
            .ThenByDescending(l => l.CreatedAtUtc);

        int total = await query.CountAsync(ct);
        var listings = await query.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);
        var reports = await _db.ListingReports.AsNoTracking().OrderByDescending(r => r.CreatedAtUtc).Take(30).ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Listings = listings,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize)),
            Reports = reports
        }));
    }

    [Authorize]
    [HttpPost("admin/listings/{id:guid}/moderate")]
    public async Task<ActionResult<ApiEnvelope<object>>> ModerateListing(Guid id, [FromQuery] ListingStatus newStatus, [FromQuery] string notes = "Reviewed by moderator", CancellationToken ct = default)
    {
        RequireSupportOrAdmin();
        var listing = await _db.PropertyListings.FirstOrDefaultAsync(l => l.Id == id, ct)
                      ?? throw new KeyNotFoundException("Listing not found.");
        var prev = listing.Status;
        listing.Status = newStatus;
        if (newStatus == ListingStatus.Published) listing.IsFlaggedPotentialDuplicate = false;

        _db.ListingModerationRecords.Add(new ListingModerationRecord
        {
            PropertyListingId = listing.Id,
            ModeratorUserId = _currentUser.UserId!.Value,
            PreviousStatus = prev,
            NewStatus = newStatus,
            Notes = notes
        });
        _audit.EnqueueAudit("Listing.Moderated", nameof(PropertyListing), listing.Id.ToString(), null, _currentUser.UserId, new { prev, newStatus, notes });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, listing, $"Listing status updated to {newStatus}."));
    }

    // =========================================================================
    // 6. DATA CONNECTORS SETUP & PUBLIC HOUSE RENTALS EXTRACTION
    // =========================================================================
    [Authorize]
    [HttpGet("admin/connectors")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetConnectors(CancellationToken ct)
    {
        RequireAdmin();
        var sources = await _db.ListingSources.AsNoTracking().OrderBy(s => s.Name).ToListAsync(ct);
        var connectors = await _db.SourceConnectors.AsNoTracking()
            .Include(c => c.Source)
            .OrderBy(c => c.ConnectorImplementationKey == "InternalMarketplace" ? 0 : 1)
            .ThenBy(c => c.Source != null ? c.Source.Name : c.ConnectorImplementationKey)
            .ToListAsync(ct);

        var now = DateTime.UtcNow;
        var extCounts = await _db.ExternalListings.AsNoTracking()
            .GroupBy(e => e.ListingSourceId)
            .Select(g => new
            {
                SourceId = g.Key,
                Total = g.Count(),
                Active = g.Count(x => x.IsActive && x.ExpiresRetentionAtUtc > now)
            })
            .ToDictionaryAsync(x => x.SourceId, ct);

        int internalPublished = await _db.PropertyListings.AsNoTracking()
            .CountAsync(l => l.Status == ListingStatus.Published, ct);
        int internalTotal = await _db.PropertyListings.AsNoTracking().CountAsync(ct);

        var snapshots = await (
            from snap in _db.ListingSourceSnapshots.AsNoTracking()
            join src in _db.ListingSources.AsNoTracking() on snap.ListingSourceId equals src.Id into sjoin
            from src in sjoin.DefaultIfEmpty()
            orderby snap.CreatedAtUtc descending
            select new
            {
                snap.Id,
                snap.ListingSourceId,
                SourceName = src != null ? src.Name : "Connector Source",
                SourceCode = src != null ? src.Code : "SRC",
                snap.RecordsRetrieved,
                snap.RecordsNormalised,
                snap.DuplicatesDetected,
                snap.Summary,
                snap.CreatedAtUtc
            }).Take(100).ToListAsync(ct);

        var enrichedConnectors = connectors.Select(c =>
        {
            bool isInternal = c.ConnectorImplementationKey == "InternalMarketplace";
            var counts = extCounts.GetValueOrDefault(c.ListingSourceId);
            int activeCount = isInternal ? internalPublished : (counts?.Active ?? 0);
            int totalCount = isInternal ? internalTotal : (counts?.Total ?? 0);

            return new
            {
                c.Id,
                c.ListingSourceId,
                c.ConnectorImplementationKey,
                c.EndpointOrFeedPath,
                HealthStatus = c.HealthStatus.ToString(),
                c.LastSuccessfulSyncAtUtc,
                c.LastFailureAtUtc,
                c.LastErrorMessage,
                c.ConsecutiveFailures,
                c.IsDisabled,
                c.ExtractionEnabled,
                c.ExtractionMode,
                c.SyncIntervalMinutes,
                c.MaxRecordsPerSync,
                c.TargetStatesCsv,
                TotalRecordsExtracted = totalCount,
                ActiveRentalsCount = activeCount,
                IsInternalFirstParty = isInternal,
                Source = c.Source == null ? null : new
                {
                    c.Source.Id,
                    c.Source.Name,
                    c.Source.Code,
                    ConnectorType = c.Source.ConnectorType.ToString(),
                    c.Source.PermissionStatus,
                    c.Source.LicenseReference,
                    c.Source.AttributionRequirement,
                    c.Source.RetentionDaysLimit,
                    c.Source.RateLimitRequestsPerMinute,
                    c.Source.IsRealtimeVerified,
                    c.Source.IsEnabled
                }
            };
        }).ToList();

        int totalPublicRentals = extCounts.Values.Sum(x => x.Total);
        int activePublicRentals = extCounts.Values.Sum(x => x.Active);
        var ollamaModels = _liveScraper is not null
            ? await _liveScraper.GetAvailableOllamaModelsAsync(ct)
            : Array.Empty<string>();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Summary = new
            {
                TotalConnectors = enrichedConnectors.Count,
                ActiveConnectors = enrichedConnectors.Count(c => !c.IsDisabled && (c.Source?.IsEnabled ?? true)),
                ExtractionEnabledCount = enrichedConnectors.Count(c => !c.IsInternalFirstParty && !c.IsDisabled && c.ExtractionEnabled),
                ExtractionPausedCount = enrichedConnectors.Count(c => !c.IsInternalFirstParty && (!c.ExtractionEnabled || c.IsDisabled)),
                TotalPublicRentalsExtracted = totalPublicRentals,
                ActivePublicRentalsAvailable = activePublicRentals,
                TotalExtractionRuns = snapshots.Count
            },
            AvailableOllamaModels = ollamaModels,
            DefaultAiEngine = "gpt-4o-mini",
            Sources = sources,
            Connectors = enrichedConnectors,
            Snapshots = snapshots
        }));
    }

    [Authorize]
    [HttpPost("admin/connectors")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateDataConnector(
        [FromBody] UpsertDataConnectorRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        if (string.IsNullOrWhiteSpace(req.Name) || string.IsNullOrWhiteSpace(req.Code))
            throw new InvalidOperationException("Connector name and unique code are required.");

        string code = req.Code.Trim().ToUpperInvariant();
        if (await _db.ListingSources.AnyAsync(s => s.Code.ToLower() == code.ToLower(), ct))
            throw new InvalidOperationException($"A data connector with code '{code}' already exists.");

        if (!Enum.TryParse<ConnectorType>(req.ConnectorType, true, out var parsedType))
            parsedType = ConnectorType.ApprovedPortalApi;

        var source = new Domain.Modules.Discovery.ListingSource
        {
            Name = req.Name.Trim(),
            Code = code,
            ConnectorType = parsedType,
            PermissionStatus = string.IsNullOrWhiteSpace(req.PermissionStatus) ? "ApprovedAuthorised" : req.PermissionStatus.Trim(),
            LicenseReference = string.IsNullOrWhiteSpace(req.LicenseReference) ? $"SYND-{code}-2026" : req.LicenseReference.Trim(),
            AttributionRequirement = string.IsNullOrWhiteSpace(req.AttributionRequirement) ? req.Name.Trim() : req.AttributionRequirement.Trim(),
            RetentionDaysLimit = Math.Clamp(req.RetentionDaysLimit, 7, 3650),
            RateLimitRequestsPerMinute = Math.Clamp(req.RateLimitRequestsPerMinute, 5, 1000),
            IsRealtimeVerified = req.IsRealtimeVerified,
            IsEnabled = req.IsEnabled
        };
        _db.ListingSources.Add(source);

        string candidateEndpoint = req.EndpointOrFeedPath?.Trim() ?? $"https://feeds.ogalandlord.ng/{code.ToLowerInvariant()}";
        OgaLandLord.Infrastructure.Connectors.LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl(candidateEndpoint);

        var connector = new Domain.Modules.Discovery.SourceConnector
        {
            ListingSourceId = source.Id,
            ConnectorImplementationKey = "PartnerJsonFeed",
            EndpointOrFeedPath = candidateEndpoint,
            HealthStatus = req.IsEnabled ? ConnectorHealthStatus.Healthy : ConnectorHealthStatus.Disabled,
            IsDisabled = !req.IsEnabled,
            ExtractionEnabled = req.ExtractionEnabled,
            ExtractionMode = string.IsNullOrWhiteSpace(req.ExtractionMode) ? "ApprovedPortalFeed" : req.ExtractionMode.Trim(),
            SyncIntervalMinutes = Math.Clamp(req.SyncIntervalMinutes, 15, 10080),
            MaxRecordsPerSync = Math.Clamp(req.MaxRecordsPerSync, 5, 250),
            TargetStatesCsv = string.IsNullOrWhiteSpace(req.TargetStatesCsv) ? "All 36 States + FCT" : req.TargetStatesCsv.Trim(),
            TotalRecordsExtracted = 0
        };
        _db.SourceConnectors.Add(connector);

        _audit.EnqueueAudit("DataConnector.Created", nameof(Domain.Modules.Discovery.SourceConnector), connector.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Created data connector '{source.Name}' ({source.Code}) [Extraction={(connector.ExtractionEnabled ? "ON" : "OFF")}]" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { connector.Id, SourceId = source.Id, source.Name, source.Code }, $"Created data connector '{source.Name}'."));
    }

    [Authorize]
    [HttpPut("admin/connectors/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateDataConnector(
        Guid id,
        [FromBody] UpsertDataConnectorRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var connector = await _db.SourceConnectors.Include(c => c.Source).FirstOrDefaultAsync(c => c.Id == id, ct)
                        ?? throw new KeyNotFoundException("Data connector not found.");

        if (connector.Source is not null)
        {
            connector.Source.Name = req.Name.Trim();
            if (connector.ConnectorImplementationKey != "InternalMarketplace" && !string.IsNullOrWhiteSpace(req.Code))
            {
                string nextCode = req.Code.Trim().ToUpperInvariant();
                bool dup = await _db.ListingSources.AnyAsync(
                    s => s.Id != connector.Source.Id && s.Code.ToLower() == nextCode.ToLower(), ct);
                if (dup) throw new InvalidOperationException($"Another connector already uses code '{nextCode}'.");
                connector.Source.Code = nextCode;
            }
            if (Enum.TryParse<ConnectorType>(req.ConnectorType, true, out var parsedType) &&
                connector.ConnectorImplementationKey != "InternalMarketplace")
            {
                connector.Source.ConnectorType = parsedType;
            }
            connector.Source.PermissionStatus = string.IsNullOrWhiteSpace(req.PermissionStatus) ? "ApprovedAuthorised" : req.PermissionStatus.Trim();
            connector.Source.LicenseReference = req.LicenseReference?.Trim() ?? connector.Source.LicenseReference;
            connector.Source.AttributionRequirement = req.AttributionRequirement?.Trim() ?? connector.Source.AttributionRequirement;
            connector.Source.RetentionDaysLimit = Math.Clamp(req.RetentionDaysLimit, 7, 3650);
            connector.Source.RateLimitRequestsPerMinute = Math.Clamp(req.RateLimitRequestsPerMinute, 5, 1000);
            connector.Source.IsRealtimeVerified = req.IsRealtimeVerified;
            connector.Source.IsEnabled = req.IsEnabled;
        }

        if (!string.IsNullOrWhiteSpace(req.EndpointOrFeedPath) && connector.ConnectorImplementationKey != "InternalMarketplace")
        {
            OgaLandLord.Infrastructure.Connectors.LiveConnectorWebScraperService.EnsureSafeExternalConnectorUrl(req.EndpointOrFeedPath.Trim());
        }
        connector.EndpointOrFeedPath = req.EndpointOrFeedPath?.Trim() ?? connector.EndpointOrFeedPath;
        connector.ExtractionMode = string.IsNullOrWhiteSpace(req.ExtractionMode) ? connector.ExtractionMode : req.ExtractionMode.Trim();
        connector.SyncIntervalMinutes = Math.Clamp(req.SyncIntervalMinutes, 15, 10080);
        connector.MaxRecordsPerSync = Math.Clamp(req.MaxRecordsPerSync, 5, 250);
        connector.TargetStatesCsv = string.IsNullOrWhiteSpace(req.TargetStatesCsv) ? "All 36 States + FCT" : req.TargetStatesCsv.Trim();
        connector.ExtractionEnabled = req.ExtractionEnabled;
        connector.IsDisabled = !req.IsEnabled;
        connector.HealthStatus = req.IsEnabled ? ConnectorHealthStatus.Healthy : ConnectorHealthStatus.Disabled;

        _audit.EnqueueAudit("DataConnector.Updated", nameof(Domain.Modules.Discovery.SourceConnector), connector.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Updated data connector '{connector.Source?.Name}'" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { connector.Id }, $"Updated data connector '{connector.Source?.Name}'."));
    }

    [Authorize]
    [HttpPatch("admin/connectors/{id:guid}/extraction")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleConnectorDataExtraction(
        Guid id,
        [FromBody] ToggleDataExtractionRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var c = await _db.SourceConnectors.Include(x => x.Source).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw new KeyNotFoundException("Data connector not found.");

        c.ExtractionEnabled = req.ExtractionEnabled;
        _audit.EnqueueAudit(
            req.ExtractionEnabled ? "DataConnector.ExtractionEnabled" : "DataConnector.ExtractionDisabled",
            nameof(Domain.Modules.Discovery.SourceConnector),
            c.Id.ToString(),
            null,
            _currentUser.UserId,
            new { summary = $"{(req.ExtractionEnabled ? "Enabled" : "Disabled")} data extraction for '{c.Source?.Name}'" });

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(
            true,
            new { c.Id, c.ExtractionEnabled },
            req.ExtractionEnabled
                ? $"Data extraction ENABLED for '{c.Source?.Name}'."
                : $"Data extraction PAUSED/DISABLED for '{c.Source?.Name}'."));
    }

    [Authorize]
    [HttpPost("admin/connectors/{id:guid}/toggle")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleConnector(Guid id, [FromQuery] bool disabled, CancellationToken ct)
    {
        RequireAdmin();
        var c = await _db.SourceConnectors.Include(x => x.Source).FirstOrDefaultAsync(x => x.Id == id, ct)
                ?? throw new KeyNotFoundException("Connector not found.");
        c.IsDisabled = disabled;
        c.HealthStatus = disabled ? ConnectorHealthStatus.Disabled : ConnectorHealthStatus.Healthy;
        if (c.Source is not null && c.ConnectorImplementationKey != "InternalMarketplace")
        {
            c.Source.IsEnabled = !disabled;
        }
        _audit.EnqueueAudit("SourceConnector.Toggled", nameof(Domain.Modules.Discovery.SourceConnector), c.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"{(disabled ? "Disabled" : "Enabled")} connector '{c.Source?.Name}'", disabled });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { c.Id, c.IsDisabled }, disabled ? $"Disabled connector '{c.Source?.Name}'." : $"Enabled connector '{c.Source?.Name}'."));
    }

    [AllowAnonymous]
    [HttpGet("connectors/ad-preview")]
    public IActionResult RenderSimulatedExtractedAdvertPreview(
        [FromQuery(Name = "ref")] string externalRef = "SIM-AD",
        [FromQuery] string source = "Authorised Rental Feed",
        [FromQuery] string code = "FEED",
        [FromQuery] string title = "Extracted Rental Property",
        [FromQuery] string loc = "Lagos, Nigeria",
        [FromQuery] decimal rent = 3500000m,
        [FromQuery] decimal median = 3400000m,
        [FromQuery] string cls = "Moderate (Fair Market)",
        [FromQuery] int match = 92,
        [FromQuery] int beds = 2,
        [FromQuery] int baths = 2,
        [FromQuery] decimal sqm = 120m,
        [FromQuery] string furn = "Unfurnished",
        [FromQuery] string cond = "NewlyBuilt",
        [FromQuery] string? img1 = null,
        [FromQuery] string? img2 = null,
        [FromQuery] string? img3 = null,
        [FromQuery] string? portalUrl = null)
    {
        static string H(string? s) => System.Net.WebUtility.HtmlEncode(s ?? string.Empty);
        static bool IsAllowedPreviewUrl(string? candidate)
        {
            if (string.IsNullOrWhiteSpace(candidate))
                return false;
            if (!Uri.TryCreate(candidate.Trim(), UriKind.Absolute, out var uri) ||
                !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                return false;
            string host = uri.Host.ToLowerInvariant();
            return AllowedPreviewPortalHostSuffixes.Any(suffix =>
                host == suffix || host.EndsWith("." + suffix, StringComparison.OrdinalIgnoreCase));
        }

        string safePortal = IsAllowedPreviewUrl(portalUrl)
            ? portalUrl!.Trim()
            : "https://nigeriapropertycentre.com/for-rent";

        var photos = new[] { img1, img2, img3 }
            .Where(u => !string.IsNullOrWhiteSpace(u) && Uri.TryCreate(u.Trim(), UriKind.Absolute, out var pUri) && pUri.Scheme == Uri.UriSchemeHttps)
            .ToArray();
        string heroImg = photos.FirstOrDefault() ?? "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=900&q=80";

        var thumbsHtml = new StringBuilder();
        foreach (var p in photos)
        {
            thumbsHtml.Append($"<a href=\"{H(p)}\" target=\"_blank\" rel=\"noreferrer\"><img src=\"{H(p)}\" alt=\"Extracted photo\" style=\"width:100%;height:150px;object-fit:cover;border-radius:14px;border:1px solid #d8dfdc;\" /></a>");
        }

        string html = $@"<!DOCTYPE html>
<html lang=""en"">
<head>
  <meta charset=""utf-8"" />
  <meta name=""viewport"" content=""width=device-width, initial-scale=1"" />
  <title>{H(title)} — Extracted Advert Preview</title>
  <style>
    body {{ margin:0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#f6f7f3; color:#17211d; }}
    .top {{ background:#123d32; color:#fff; padding:18px 24px; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; }}
    .badge {{ background:#16845b; color:#fff; padding:4px 10px; border-radius:999px; font-size:11px; font-weight:800; letter-spacing:.04em; text-transform:uppercase; }}
    .wrap {{ max-width:980px; margin:28px auto; padding:0 18px 48px; }}
    .card {{ background:#fff; border:1px solid #e2e7e4; border-radius:24px; overflow:hidden; box-shadow:0 8px 28px rgba(18,61,50,.06); }}
    .hero {{ width:100%; height:360px; object-fit:cover; display:block; }}
    .grid3 {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:12px; padding:16px 24px 0; }}
    .body {{ padding:24px; }}
    .price-box {{ display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:16px; background:#eaf6ee; border:1px solid #cce8d6; border-radius:18px; padding:18px 20px; margin:18px 0; }}
    .specs {{ display:flex; flex-wrap:wrap; gap:10px; margin:14px 0; }}
    .pill {{ background:#f6f7f3; border:1px solid #d8dfdc; padding:6px 12px; border-radius:10px; font-size:13px; font-weight:600; }}
    .btn {{ display:inline-flex; align-items:center; gap:8px; background:#16845b; color:#fff; text-decoration:none; padding:11px 18px; border-radius:12px; font-weight:700; font-size:13px; }}
    .btn:hover {{ background:#123d32; }}
  </style>
</head>
<body>
  <div class=""top"">
    <div>
      <span class=""badge"">AI Background House-Hunting · Extracted Advert Preview</span>
      <div style=""font-size:12px;opacity:.85;margin-top:4px;"">Source: <strong>{H(source)} ({H(code)})</strong> · Ref: {H(externalRef)}</div>
    </div>
    <a class=""btn"" href=""{H(safePortal)}"" target=""_blank"" rel=""noreferrer"">Browse Live Matching Adverts on {H(code)} &#8599;</a>
  </div>
  <div class=""wrap"">
    <div class=""card"">
      <img class=""hero"" src=""{H(heroImg)}"" alt=""{H(title)}"" />
      {(photos.Length > 1 ? $"<div class=\"grid3\">{thumbsHtml}</div>" : "")}
      <div class=""body"">
        <div style=""font-size:12px;color:#16845b;font-weight:800;text-transform:uppercase;"">{H(loc)}</div>
        <h1 style=""margin:6px 0 8px;font-size:24px;"">{H(title)}</h1>
        <p style=""margin:0;color:#4a5550;font-size:14px;line-height:1.6;"">
          Extracted by Oga-Landlord&rsquo;s background AI House-Hunting connector from <strong>{H(source)}</strong> for automated tenant matching and deterministic neighbourhood rent benchmarking. External connector adverts remain strictly internal to AI House-Hunting and are never published as first-party Oga-Landlord Marketplace listings.
        </p>
        <div class=""price-box"">
          <div>
            <div style=""font-size:11px;font-weight:700;text-transform:uppercase;color:#4a5550;"">Extracted Annual Asking Rent</div>
            <div style=""font-size:28px;font-weight:900;color:#123d32;"">&#8358;{rent:N0} <span style=""font-size:13px;font-weight:500;"">/ Annual</span></div>
          </div>
          <div style=""text-align:right;"">
            <div style=""font-size:11px;font-weight:700;text-transform:uppercase;color:#4a5550;"">AI Neighbourhood Median: &#8358;{median:N0}</div>
            <div style=""margin-top:4px;font-size:14px;font-weight:800;color:#16845b;"">{H(cls)} &middot; {match}% AI Match Readiness</div>
          </div>
        </div>
        <div class=""specs"">
          <span class=""pill"">{beds} Bedrooms</span>
          <span class=""pill"">{baths} Bathrooms</span>
          <span class=""pill"">{sqm} sqm Floor Area</span>
          <span class=""pill"">Furnishing: {H(furn)}</span>
          <span class=""pill"">Condition: {H(cond)}</span>
        </div>
        <div style=""margin-top:22px;padding-top:18px;border-top:1px solid #e2e7e4;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;"">
          <span style=""font-size:12px;color:#65716b;"">Want to inspect live market listings in this exact corridor on {H(source)}?</span>
          <a class=""btn"" href=""{H(safePortal)}"" target=""_blank"" rel=""noreferrer"">Open Live {H(code)} Search Results &#8599;</a>
        </div>
      </div>
    </div>
  </div>
</body>
</html>";

        return Content(html, "text/html; charset=utf-8");
    }

    [Authorize]
    [HttpPost("admin/connectors/{id:guid}/simulate-extraction")]
    public async Task<ActionResult<ApiEnvelope<object>>> SimulateConnectorExtraction(
        Guid id,
        [FromBody] RunConnectorExtractionRequest? req,
        CancellationToken ct)
    {
        RequireAdmin();
        var connector = await _db.SourceConnectors.Include(c => c.Source).FirstOrDefaultAsync(c => c.Id == id, ct)
                        ?? throw new KeyNotFoundException("Data connector not found.");

        if (connector.ConnectorImplementationKey == "InternalMarketplace")
            throw new InvalidOperationException("Internal Marketplace listings are first-party landlord listings and do not use external extraction.");

        if (connector.IsDisabled || (connector.Source is not null && !connector.Source.IsEnabled))
            throw new InvalidOperationException($"Connector '{connector.Source?.Name}' is currently disabled. Enable the connector first.");

        if (!connector.ExtractionEnabled)
            throw new InvalidOperationException($"Data extraction is disabled for '{connector.Source?.Name}'. Toggle Data Extraction ON to scrape adverts.");

        if (connector.Source is null)
            throw new InvalidOperationException("Connector source configuration is missing.");

        int sampleCount = req?.Count > 0 ? Math.Clamp(req.Count, 1, 25) : 8;
        string aiEngine = string.IsNullOrWhiteSpace(req?.AiEngine) ? "gpt-4o-mini" : req!.AiEngine;

        if (_liveScraper is not null)
        {
            var scrapeRes = await _liveScraper.ScrapeConnectorLiveAsync(
                connector.Source,
                connector,
                req?.SearchQuery,
                req?.TargetState,
                sampleCount,
                aiEngine,
                req?.OllamaModel,
                req?.PersistToBackgroundPool ?? false,
                ct);

            _audit.EnqueueAudit("DataConnector.LiveScrapedPreview", nameof(Domain.Modules.Discovery.SourceConnector), connector.Id.ToString(), null, _currentUser.UserId,
                new { summary = $"Live web scrape via {scrapeRes.AiEngineUsed} extracted {scrapeRes.TotalAdsExtracted} verified advert(s) from '{connector.Source.Name}'" });
            await _db.SaveChangesAsync(ct);

            return Ok(new ApiEnvelope<object>(
                true,
                new
                {
                    SimulationId = scrapeRes.RunId,
                    SimulatedAtUtc = scrapeRes.ExecutedAtUtc,
                    AiEngineUsed = scrapeRes.AiEngineUsed,
                    ElapsedMs = scrapeRes.ElapsedMs,
                    ConnectorsSimulated = 1,
                    SourceName = connector.Source.Name,
                    SearchQuery = req?.SearchQuery,
                    TargetState = string.IsNullOrWhiteSpace(req?.TargetState) ? connector.TargetStatesCsv : req!.TargetState,
                    FetchedSearchUrls = scrapeRes.FetchedSearchUrls,
                    Warnings = scrapeRes.Warnings,
                    TotalAdsExtracted = scrapeRes.TotalAdsExtracted,
                    Ads = scrapeRes.Ads
                },
                $"Live web scrape extracted {scrapeRes.TotalAdsExtracted} verified rental advert(s) from '{connector.Source.Name}'."));
        }

        // Offline unit-test harness fallback when HttpClient scraper is not injected
        var fallbackAds = await OgaLandLord.Infrastructure.Persistence.PublicRentalConnectorsSeeder.SimulateExtractionBatchAsync(
            _db, connector.Source, connector, req?.TargetState, sampleCount, seedOffset: null, ct: ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new
            {
                SimulationId = $"TEST-{Guid.NewGuid():N}"[..10].ToUpperInvariant(),
                SimulatedAtUtc = DateTime.UtcNow,
                AiEngineUsed = aiEngine,
                ElapsedMs = 5,
                ConnectorsSimulated = 1,
                SourceName = connector.Source.Name,
                TargetState = string.IsNullOrWhiteSpace(req?.TargetState) ? connector.TargetStatesCsv : req!.TargetState,
                FetchedSearchUrls = Array.Empty<string>(),
                Warnings = Array.Empty<string>(),
                TotalAdsExtracted = fallbackAds.Count,
                Ads = fallbackAds
            },
            $"Extracted {fallbackAds.Count} advert(s) in offline test mode."));
    }

    [Authorize]
    [HttpPost("admin/connectors/simulate-extraction")]
    public async Task<ActionResult<ApiEnvelope<object>>> SimulateAllActiveConnectorsExtraction(
        [FromBody] RunConnectorExtractionRequest? req,
        CancellationToken ct)
    {
        RequireAdmin();
        var activeConnectors = await _db.SourceConnectors
            .Include(c => c.Source)
            .Where(c => c.ConnectorImplementationKey != "InternalMarketplace" &&
                        !c.IsDisabled &&
                        c.ExtractionEnabled &&
                        c.Source != null &&
                        c.Source.IsEnabled &&
                        c.Source.Code != "NG-PARTNER-FEED")
            .ToListAsync(ct);

        if (activeConnectors.Count == 0)
            throw new InvalidOperationException("No active external connectors currently have Data Extraction enabled.");

        int totalRequested = req?.Count > 0 ? Math.Clamp(req.Count, 2, 25) : 10;
        int perConnector = Math.Clamp((int)Math.Ceiling(totalRequested / (double)Math.Min(3, activeConnectors.Count)), 2, 8);
        string aiEngine = string.IsNullOrWhiteSpace(req?.AiEngine) ? "gpt-4o-mini" : req!.AiEngine;

        if (_liveScraper is not null)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var combinedAds = new List<OgaLandLord.Infrastructure.Connectors.LiveScrapedAdvertDto>();
            var fetchedUrls = new List<string>();
            var warnings = new List<string>();
            string engineUsed = aiEngine;

            // Query top reachable public portals (NPC, PropertyPro, Jiji, etc.)
            var orderedConnectors = activeConnectors
                .OrderBy(c => c.Source!.Code switch
                {
                    "NPC-NG" => 1,
                    "PPRO-NG" => 2,
                    "JIJI-RENTALS" => 3,
                    "BUYLETLIVE-NG" => 4,
                    "HUTBAY-NG" => 5,
                    _ => 6
                })
                .Take(4)
                .ToList();

            var parallelResults = await _liveScraper.ScrapeConnectorsInParallelAsync(
                orderedConnectors,
                req?.SearchQuery,
                req?.TargetState,
                perConnector,
                aiEngine,
                req?.OllamaModel,
                req?.PersistToBackgroundPool ?? false,
                ct);

            foreach (var res in parallelResults)
            {
                engineUsed = res.AiEngineUsed;
                fetchedUrls.AddRange(res.FetchedSearchUrls);
                warnings.AddRange(res.Warnings);
                combinedAds.AddRange(res.Ads);
            }

            sw.Stop();
            var trimmed = combinedAds.Take(totalRequested).ToList();

            _audit.EnqueueAudit("DataConnector.LiveBulkScrapePreview", "Discovery", "ALL", null, _currentUser.UserId,
                new { summary = $"Live multi-connector web scrape via {engineUsed} extracted {trimmed.Count} verified advert(s)" });
            await _db.SaveChangesAsync(ct);

            return Ok(new ApiEnvelope<object>(
                true,
                new
                {
                    SimulationId = $"SCRAPE-{Guid.NewGuid():N}"[..12].ToUpperInvariant(),
                    SimulatedAtUtc = DateTime.UtcNow,
                    AiEngineUsed = engineUsed,
                    ElapsedMs = sw.ElapsedMilliseconds,
                    ConnectorsSimulated = orderedConnectors.Count,
                    SourceName = $"Live Multi-Portal Scrape ({orderedConnectors.Count} Portals)",
                    SearchQuery = req?.SearchQuery,
                    TargetState = string.IsNullOrWhiteSpace(req?.TargetState) ? "Lagos / Nationwide" : req!.TargetState,
                    FetchedSearchUrls = fetchedUrls,
                    Warnings = warnings,
                    TotalAdsExtracted = trimmed.Count,
                    Ads = trimmed
                },
                $"Live web scrape extracted {trimmed.Count} verified rental advert(s) across {orderedConnectors.Count} portal(s)."));
        }

        return Ok(new ApiEnvelope<object>(true, new { TotalAdsExtracted = 0, Ads = Array.Empty<object>() }));
    }

    // =========================================================================
    // ADMIN AI MODEL, LLM PROVIDER & OANDA DAILY EXCHANGE RATE + AI TEST GROUND
    // =========================================================================
    [Authorize]
    [HttpGet("admin/ai-settings")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPlatformAiSettings(CancellationToken ct)
    {
        RequireAdmin();

        if (_oandaFx is not null)
        {
            try
            {
                await _oandaFx.SyncDailyUsdToNgnRateAsync(force: false, ct);
            }
            catch
            {
                // Keep last persisted rate if OANDA is temporarily unreachable
            }
        }

        var resolved = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, null, ct);
        var ollamaModels = _liveScraper is not null
            ? await _liveScraper.GetAvailableOllamaModelsAsync(ct)
            : Array.Empty<string>();
        var dbModels = await _db.AIModels.AsNoTracking().OrderByDescending(m => m.IsDefault).ThenBy(m => m.Provider).ToListAsync(ct);

        var openAiCatalog = new[]
        {
            new
            {
                Provider = "OpenAI",
                ModelName = "gpt-5-nano",
                Label = "OpenAI · gpt-5-nano / gpt-nano (Default Landlord AI · Web + Fast)",
                InputCostPer1mUsd = 0.05m,
                OutputCostPer1mUsd = 0.40m,
                SupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing("OpenAI", "gpt-5-nano")
            },
            new
            {
                Provider = "OpenAI",
                ModelName = "gpt-5-mini",
                Label = "OpenAI · gpt-5-mini (Deep Reasoning + Live Web Search)",
                InputCostPer1mUsd = 0.25m,
                OutputCostPer1mUsd = 2.00m,
                SupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing("OpenAI", "gpt-5-mini")
            },
            new
            {
                Provider = "OpenAI",
                ModelName = "gpt-4o-mini",
                Label = "OpenAI · gpt-4o-mini (Fast & High Precision + Web Search)",
                InputCostPer1mUsd = 0.15m,
                OutputCostPer1mUsd = 0.60m,
                SupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing("OpenAI", "gpt-4o-mini")
            },
            new
            {
                Provider = "OpenAI",
                ModelName = "gpt-4.1-mini",
                Label = "OpenAI · gpt-4.1-mini (Balanced Tooling + Web Search)",
                InputCostPer1mUsd = 0.40m,
                OutputCostPer1mUsd = 1.60m,
                SupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing("OpenAI", "gpt-4.1-mini")
            },
            new
            {
                Provider = "OpenAI",
                ModelName = "gpt-4o",
                Label = "OpenAI · gpt-4o (Flagship Multimodal + Web Search)",
                InputCostPer1mUsd = 2.50m,
                OutputCostPer1mUsd = 10.00m,
                SupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing("OpenAI", "gpt-4o")
            },
            new
            {
                Provider = "OpenAI",
                ModelName = "gpt-4.1-nano",
                Label = "OpenAI · gpt-4.1-nano (Ultra-Light · Oga-Landlord DB Only — No Web)",
                InputCostPer1mUsd = 0.10m,
                OutputCostPer1mUsd = 0.40m,
                SupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing("OpenAI", "gpt-4.1-nano")
            }
        };

        var ollamaNames = (ollamaModels.Count > 0 ? ollamaModels : new[] { "qwen3:8b", "qwen3.5:9b" })
            .Concat(string.Equals(resolved.ActiveAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase) ? new[] { resolved.ActiveAiModel } : Array.Empty<string>())
            .Concat(string.Equals(resolved.LandlordAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase) ? new[] { resolved.LandlordAiModel } : Array.Empty<string>())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var ollamaCatalog = ollamaNames.Select(m => new
        {
            Provider = "Ollama",
            ModelName = m,
            Label = $"Ollama Local · {m} ($0 API Token Cost · Oga-Landlord DB Only)",
            InputCostPer1mUsd = 0.00m,
            OutputCostPer1mUsd = 0.00m,
            SupportsWebBrowsing = false
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            ActiveAiProvider = resolved.ActiveAiProvider,
            ActiveAiModel = resolved.ActiveAiModel,
            ActiveSelectionKey = resolved.SelectionKey,
            LandlordAiProvider = resolved.LandlordAiProvider,
            LandlordAiModel = resolved.LandlordAiModel,
            LandlordSelectionKey = resolved.LandlordSelectionKey,
            LandlordSupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing(resolved.LandlordAiProvider, resolved.LandlordAiModel),
            UsdToNgnExchangeRate = resolved.UsdToNgnExchangeRate,
            ExchangeRateSource = resolved.ExchangeRateSource,
            OandaDailyBid = resolved.OandaDailyBid,
            OandaDailyAsk = resolved.OandaDailyAsk,
            OandaRateDate = resolved.OandaRateDate,
            ExchangeRateLastSyncedAtUtc = resolved.ExchangeRateLastSyncedAtUtc,
            TenantPricePerCreditNgn = resolved.TenantPricePerCreditNgn,
            TenantMinCreditPurchase = resolved.TenantMinCreditPurchase,
            TenantAiProfitMarginPercent = resolved.TenantAiProfitMarginPercent,
            InputTokensPerCredit = Domain.Modules.AI.AiCreditCalculator.InputTokensPerCredit,
            OutputTokensPerCredit = Domain.Modules.AI.AiCreditCalculator.OutputTokensPerCredit,
            OutputToInputWeight = Domain.Modules.AI.AiCreditCalculator.OutputToInputWeight,
            DetectedOllamaModels = ollamaModels,
            OpenAiModels = openAiCatalog,
            OllamaModels = ollamaCatalog,
            ConfiguredDbModels = dbModels
        }));
    }

    [Authorize]
    [HttpPut("admin/ai-credits/config")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateTenantAiCreditPricing(
        [FromBody] UpdateTenantAiCreditPricingRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        if (req.PricePerCreditNgn <= 0m)
            throw new InvalidOperationException("Price per AI credit (NGN) must be greater than zero.");
        if (req.MinCreditPurchase <= 0m)
            throw new InvalidOperationException("Minimum credit purchase quantity must be greater than zero.");
        if (req.ProfitMarginPercent.HasValue && req.ProfitMarginPercent.Value <= 0m)
            throw new InvalidOperationException("Provider profit margin (%) must be greater than zero.");

        var settings = await _db.PlatformRuntimeSettings
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (settings is null)
        {
            settings = new Domain.Modules.Lookups.PlatformRuntimeSettings
            {
                EnvironmentMode = "Development",
                ActivePaymentProvider = "Paystack",
                PaymentCallbackUrl = "http://127.0.0.1:5173/payment-callback"
            };
            _db.PlatformRuntimeSettings.Add(settings);
        }

        settings.TenantPricePerCreditNgn = decimal.Round(req.PricePerCreditNgn, 2);
        settings.TenantMinCreditPurchase = decimal.Round(req.MinCreditPurchase, 2);
        if (req.ProfitMarginPercent.HasValue)
        {
            settings.TenantAiProfitMarginPercent = decimal.Round(req.ProfitMarginPercent.Value, 2);
        }
        else if (settings.TenantAiProfitMarginPercent <= 0m)
        {
            settings.TenantAiProfitMarginPercent = Domain.Modules.AI.AiCreditCalculator.DefaultTenantProfitMarginPercent;
        }
        settings.UpdatedByUserId = _currentUser.UserId;

        _audit.EnqueueAudit("Platform.TenantAiCreditPricingUpdated", "AI", settings.Id.ToString(), null, _currentUser.UserId,
            new
            {
                summary = $"Updated Tenant AI Pricing: Margin {settings.TenantAiProfitMarginPercent:N2}%, Credit price ₦{settings.TenantPricePerCreditNgn:N2}/credit (min {settings.TenantMinCreditPurchase:N0} credits)"
            });

        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new
            {
                PricePerCreditNgn = settings.TenantPricePerCreditNgn,
                MinCreditPurchase = settings.TenantMinCreditPurchase,
                ProfitMarginPercent = settings.TenantAiProfitMarginPercent,
                InputTokensPerCredit = Domain.Modules.AI.AiCreditCalculator.InputTokensPerCredit,
                OutputTokensPerCredit = Domain.Modules.AI.AiCreditCalculator.OutputTokensPerCredit,
                OutputToInputWeight = Domain.Modules.AI.AiCreditCalculator.OutputToInputWeight
            },
            $"Updated Tenant AI Profit Margin to {settings.TenantAiProfitMarginPercent:N2}% and Credit rate to ₦{settings.TenantPricePerCreditNgn:N2}/credit."));
    }

    [Authorize]
    [HttpPost("admin/ai-settings/sync-oanda-rate")]
    public async Task<ActionResult<ApiEnvelope<object>>> SyncOandaExchangeRateNow(CancellationToken ct)
    {
        RequireAdmin();
        if (_oandaFx is null)
            throw new InvalidOperationException("OANDA exchange rate service is not registered.");

        var synced = await _oandaFx.SyncDailyUsdToNgnRateAsync(force: true, ct)
                     ?? throw new InvalidOperationException("Unable to fetch daily USD → NGN exchange rate from OANDA right now.");

        _audit.EnqueueAudit("Platform.OandaExchangeRateSynced", "AI", "OANDA-USD-NGN", null, _currentUser.UserId,
            new
            {
                summary = $"Synced OANDA daily USD→NGN rate: ₦{synced.MidpointRate:N2}/$1 (Bid ₦{synced.BidRate:N2} / Ask ₦{synced.AskRate:N2}, Date {synced.EffectiveDate})"
            });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new
            {
                UsdToNgnExchangeRate = synced.MidpointRate,
                ExchangeRateSource = "OANDA",
                OandaDailyBid = synced.BidRate,
                OandaDailyAsk = synced.AskRate,
                OandaRateDate = synced.EffectiveDate,
                SourceEndpoint = synced.SourceEndpoint,
                ExchangeRateLastSyncedAtUtc = synced.FetchedAtUtc
            },
            $"Synced OANDA daily USD → NGN rate: ₦{synced.MidpointRate:N2}/$1 (effective {synced.EffectiveDate})."));
    }

    [Authorize]
    [HttpPut("admin/ai-settings")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdatePlatformAiSettings(
        [FromBody] UpdatePlatformAiSettingsRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        if (string.IsNullOrWhiteSpace(req.ActiveAiModel))
            throw new InvalidOperationException("Please specify an AI model name to persist.");
        if (req.UsdToNgnExchangeRate.HasValue && req.UsdToNgnExchangeRate.Value <= 0m)
            throw new InvalidOperationException("USD to NGN exchange rate must be greater than zero.");

        string cleanProvider = string.Equals(req.ActiveAiProvider?.Trim(), "Ollama", StringComparison.OrdinalIgnoreCase) ||
                               req.ActiveAiModel.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase)
            ? "Ollama"
            : "OpenAI";

        string cleanModel = req.ActiveAiModel.Trim();
        if (cleanModel.StartsWith("openai:", StringComparison.OrdinalIgnoreCase))
            cleanModel = cleanModel["openai:".Length..].Trim();
        else if (cleanModel.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase))
            cleanModel = cleanModel["ollama:".Length..].Trim();
        if (string.Equals(cleanModel, "gpt-nano", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(cleanModel, "gtp-5-nano", StringComparison.OrdinalIgnoreCase))
        {
            cleanModel = "gpt-5-nano";
        }

        string? cleanLandlordProvider = null;
        string? cleanLandlordModel = null;
        if (!string.IsNullOrWhiteSpace(req.LandlordAiModel))
        {
            cleanLandlordProvider = string.Equals(req.LandlordAiProvider?.Trim(), "Ollama", StringComparison.OrdinalIgnoreCase) ||
                                    req.LandlordAiModel.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase)
                ? "Ollama"
                : "OpenAI";
            cleanLandlordModel = req.LandlordAiModel.Trim();
            if (cleanLandlordModel.StartsWith("openai:", StringComparison.OrdinalIgnoreCase))
                cleanLandlordModel = cleanLandlordModel["openai:".Length..].Trim();
            else if (cleanLandlordModel.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase))
                cleanLandlordModel = cleanLandlordModel["ollama:".Length..].Trim();
            if (string.Equals(cleanLandlordModel, "gpt-nano", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(cleanLandlordModel, "gtp-5-nano", StringComparison.OrdinalIgnoreCase))
            {
                cleanLandlordModel = "gpt-5-nano";
            }
        }

        OandaDailyRateResult? oandaSynced = null;
        if (!req.UsdToNgnExchangeRate.HasValue && _oandaFx is not null)
        {
            try
            {
                oandaSynced = await _oandaFx.SyncDailyUsdToNgnRateAsync(force: false, ct);
            }
            catch
            {
                // Preserve existing stored rate if OANDA sync fails
            }
        }

        var settings = await _db.PlatformRuntimeSettings
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (settings is null)
        {
            settings = new Domain.Modules.Lookups.PlatformRuntimeSettings
            {
                EnvironmentMode = "Development",
                ActivePaymentProvider = "Paystack",
                PaymentCallbackUrl = "http://127.0.0.1:5173/payment-callback"
            };
            _db.PlatformRuntimeSettings.Add(settings);
        }

        settings.ActiveAiProvider = cleanProvider;
        settings.ActiveAiModel = cleanModel;
        if (!string.IsNullOrWhiteSpace(cleanLandlordModel) && !string.IsNullOrWhiteSpace(cleanLandlordProvider))
        {
            settings.LandlordAiProvider = cleanLandlordProvider;
            settings.LandlordAiModel = cleanLandlordModel;
        }
        else if (cleanProvider == "Ollama")
        {
            settings.LandlordAiProvider = "Ollama";
            settings.LandlordAiModel = cleanModel;
        }
        else if (string.IsNullOrWhiteSpace(settings.LandlordAiModel))
        {
            settings.LandlordAiProvider = "OpenAI";
            settings.LandlordAiModel = "gpt-5-nano";
        }
        if (req.UsdToNgnExchangeRate.HasValue)
        {
            settings.UsdToNgnExchangeRate = decimal.Round(req.UsdToNgnExchangeRate.Value, 2);
        }
        else if (oandaSynced is not null && oandaSynced.MidpointRate > 0m)
        {
            settings.UsdToNgnExchangeRate = oandaSynced.MidpointRate;
            settings.ExchangeRateSource = "OANDA";
            settings.OandaDailyBid = oandaSynced.BidRate;
            settings.OandaDailyAsk = oandaSynced.AskRate;
            settings.OandaRateDate = oandaSynced.EffectiveDate;
            settings.ExchangeRateLastSyncedAtUtc = oandaSynced.FetchedAtUtc;
        }
        else if (settings.UsdToNgnExchangeRate <= 0m)
        {
            settings.UsdToNgnExchangeRate = Domain.Modules.AI.AiModelPricingCatalog.DefaultUsdToNgnRate;
        }

        if (req.TenantPricePerCreditNgn.HasValue && req.TenantPricePerCreditNgn.Value > 0m)
        {
            settings.TenantPricePerCreditNgn = decimal.Round(req.TenantPricePerCreditNgn.Value, 2);
        }
        if (req.TenantMinCreditPurchase.HasValue && req.TenantMinCreditPurchase.Value > 0m)
        {
            settings.TenantMinCreditPurchase = decimal.Round(req.TenantMinCreditPurchase.Value, 2);
        }
        if (req.TenantAiProfitMarginPercent.HasValue)
        {
            if (req.TenantAiProfitMarginPercent.Value <= 0m)
                throw new InvalidOperationException("Provider profit margin (%) must be greater than zero.");
            settings.TenantAiProfitMarginPercent = decimal.Round(req.TenantAiProfitMarginPercent.Value, 2);
        }
        else if (settings.TenantAiProfitMarginPercent <= 0m)
        {
            settings.TenantAiProfitMarginPercent = Domain.Modules.AI.AiCreditCalculator.DefaultTenantProfitMarginPercent;
        }

        decimal cleanRate = settings.UsdToNgnExchangeRate;
        settings.UpdatedByUserId = _currentUser.UserId;

        // Keep ai.AIModels IsDefault in sync with Admin's persisted provider & model
        var allModels = await _db.AIModels.ToListAsync(ct);
        foreach (var m in allModels)
            m.IsDefault = false;

        var rateSpec = Domain.Modules.AI.AiModelPricingCatalog.ResolveModelRates(
            cleanProvider == "Ollama" ? $"ollama:{cleanModel}" : $"openai:{cleanModel}");

        var targetRow = allModels.FirstOrDefault(m =>
            string.Equals(m.ModelName, cleanModel, StringComparison.OrdinalIgnoreCase) &&
            m.Provider.Contains(cleanProvider, StringComparison.OrdinalIgnoreCase));

        if (targetRow is null)
        {
            targetRow = new Domain.Modules.AI.AIModel
            {
                Provider = cleanProvider,
                ModelName = cleanModel,
                InputCostPer1kTokensUsd = cleanProvider == "Ollama" ? 0m : rateSpec.InputCostPer1kTokensUsd,
                OutputCostPer1kTokensUsd = cleanProvider == "Ollama" ? 0m : rateSpec.OutputCostPer1kTokensUsd,
                IsDefault = true,
                IsEnabled = true
            };
            _db.AIModels.Add(targetRow);
            allModels.Add(targetRow);
        }
        else
        {
            targetRow.IsDefault = true;
            targetRow.IsEnabled = true;
            if (cleanProvider == "Ollama")
            {
                targetRow.InputCostPer1kTokensUsd = 0m;
                targetRow.OutputCostPer1kTokensUsd = 0m;
            }
            else if (targetRow.InputCostPer1kTokensUsd <= 0m && targetRow.OutputCostPer1kTokensUsd <= 0m)
            {
                targetRow.InputCostPer1kTokensUsd = rateSpec.InputCostPer1kTokensUsd;
                targetRow.OutputCostPer1kTokensUsd = rateSpec.OutputCostPer1kTokensUsd;
            }
        }

        // Ensure Landlord AI model also has an AIModel catalog row for accurate token cost tracking
        string llProv = string.IsNullOrWhiteSpace(settings.LandlordAiProvider) ? "OpenAI" : settings.LandlordAiProvider;
        string llMdl = string.IsNullOrWhiteSpace(settings.LandlordAiModel) ? "gpt-5-nano" : settings.LandlordAiModel;
        if (!allModels.Any(m => string.Equals(m.ModelName, llMdl, StringComparison.OrdinalIgnoreCase) && m.Provider.Contains(llProv, StringComparison.OrdinalIgnoreCase)))
        {
            var llRate = Domain.Modules.AI.AiModelPricingCatalog.ResolveModelRates(llProv == "Ollama" ? $"ollama:{llMdl}" : $"openai:{llMdl}");
            _db.AIModels.Add(new Domain.Modules.AI.AIModel
            {
                Provider = llProv,
                ModelName = llMdl,
                InputCostPer1kTokensUsd = llProv == "Ollama" ? 0m : llRate.InputCostPer1kTokensUsd,
                OutputCostPer1kTokensUsd = llProv == "Ollama" ? 0m : llRate.OutputCostPer1kTokensUsd,
                IsDefault = false,
                IsEnabled = true
            });
        }

        _audit.EnqueueAudit("Platform.AiSettingsUpdated", "AI", settings.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Persisted Tenant AI '{cleanProvider}:{cleanModel}', Landlord AI '{llProv}:{llMdl}', and USD→NGN rate ₦{cleanRate:N2}/$1" });

        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new
            {
                ActiveAiProvider = settings.ActiveAiProvider,
                ActiveAiModel = settings.ActiveAiModel,
                ActiveSelectionKey = settings.ActiveLlmSelectionKey,
                LandlordAiProvider = settings.LandlordAiProvider,
                LandlordAiModel = settings.LandlordAiModel,
                LandlordSelectionKey = settings.LandlordLlmSelectionKey,
                LandlordSupportsWebBrowsing = Domain.Modules.AI.AiModelPricingCatalog.SupportsWebBrowsing(settings.LandlordAiProvider, settings.LandlordAiModel),
                UsdToNgnExchangeRate = settings.UsdToNgnExchangeRate,
                ExchangeRateSource = settings.ExchangeRateSource,
                OandaDailyBid = settings.OandaDailyBid,
                OandaDailyAsk = settings.OandaDailyAsk,
                OandaRateDate = settings.OandaRateDate,
                ExchangeRateLastSyncedAtUtc = settings.ExchangeRateLastSyncedAtUtc,
                TenantPricePerCreditNgn = settings.TenantPricePerCreditNgn,
                TenantMinCreditPurchase = settings.TenantMinCreditPurchase,
                TenantAiProfitMarginPercent = settings.TenantAiProfitMarginPercent
            },
            $"Persisted Tenant AI '{cleanProvider} · {cleanModel}', Landlord AI '{llProv} · {llMdl}', margin {settings.TenantAiProfitMarginPercent:N2}%, credit rate ₦{settings.TenantPricePerCreditNgn:N2}/cr, and OANDA rate ₦{cleanRate:N2}/$1."));
    }

    [Authorize]
    [HttpGet("admin/ai-test-ground/config")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAiTestGroundConfig(CancellationToken ct)
    {
        RequireAdmin();

        if (_oandaFx is not null)
        {
            try
            {
                await _oandaFx.SyncDailyUsdToNgnRateAsync(force: false, ct);
            }
            catch
            {
                // Keep last persisted rate if OANDA is temporarily unreachable
            }
        }

        var persistedAi = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, null, ct);

        var ollamaModels = _liveScraper is not null
            ? await _liveScraper.GetAvailableOllamaModelsAsync(ct)
            : Array.Empty<string>();

        var modelOptions = new List<object>
        {
            new
            {
                Id = "openai:gpt-4o-mini",
                Label = "OpenAI · gpt-4o-mini (Fast & High Precision)",
                Provider = "OpenAI",
                InputCostPer1mUsd = 0.15m,
                OutputCostPer1mUsd = 0.60m
            },
            new
            {
                Id = "openai:gpt-5-nano",
                Label = "OpenAI · gpt-5-nano (Ultra Low-Cost Reasoning)",
                Provider = "OpenAI",
                InputCostPer1mUsd = 0.05m,
                OutputCostPer1mUsd = 0.40m
            },
            new
            {
                Id = "openai:gpt-4o",
                Label = "OpenAI · gpt-4o (Flagship Multimodal)",
                Provider = "OpenAI",
                InputCostPer1mUsd = 2.50m,
                OutputCostPer1mUsd = 10.00m
            }
        };

        var ollamaList = ollamaModels.Count > 0 ? ollamaModels : new[] { "qwen3:8b", "qwen3.5:9b" };
        foreach (var om in ollamaList.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            modelOptions.Add(new
            {
                Id = $"ollama:{om}",
                Label = $"Ollama Local · {om} ($0 API Cost)",
                Provider = "Ollama (Local)",
                InputCostPer1mUsd = 0.00m,
                OutputCostPer1mUsd = 0.00m
            });
        }

        var activeConnectors = await _db.SourceConnectors.AsNoTracking()
            .Include(c => c.Source)
            .Where(c => !c.IsDisabled &&
                        c.ExtractionEnabled &&
                        c.ConnectorImplementationKey != "InternalMarketplace" &&
                        c.Source != null &&
                        c.Source.IsEnabled &&
                        c.Source.Code != "NG-PARTNER-FEED")
            .Select(c => new
            {
                c.Id,
                Name = c.Source!.Name,
                Code = c.Source!.Code,
                c.EndpointOrFeedPath
            })
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Models = modelOptions,
            DetectedOllamaModels = ollamaModels,
            ActiveConnectors = activeConnectors,
            ActiveAiProvider = persistedAi.ActiveAiProvider,
            ActiveAiModel = persistedAi.ActiveAiModel,
            ActiveSelectionKey = persistedAi.SelectionKey,
            UsdToNgnExchangeRate = persistedAi.UsdToNgnExchangeRate,
            ExchangeRateSource = persistedAi.ExchangeRateSource,
            OandaRateDate = persistedAi.OandaRateDate
        }));
    }

    [Authorize]
    [HttpPost("admin/ai-test-ground/chat")]
    public async Task<ActionResult<ApiEnvelope<object>>> RunAiTestGroundChat(
        [FromBody] AiTestGroundChatRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        if (string.IsNullOrWhiteSpace(req.Query))
            throw new InvalidOperationException("Please enter a search query or message to test.");
        if (_liveScraper is null)
            throw new InvalidOperationException("Live AI scraper service is not registered.");

        var steps = new List<OgaLandLord.Infrastructure.Connectors.AiTestGroundProgressEvent>();
        var result = await _liveScraper.RunInteractiveAiTestGroundAsync(
            req,
            ev =>
            {
                steps.Add(ev);
                return Task.CompletedTask;
            },
            ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Result = result,
            Steps = steps
        }));
    }

    [Authorize]
    [HttpPost("admin/ai-test-ground/stream")]
    public async Task StreamAiTestGroundChat(
        [FromBody] AiTestGroundChatRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        Response.StatusCode = StatusCodes.Status200OK;
        Response.ContentType = "text/event-stream; charset=utf-8";
        Response.Headers["Cache-Control"] = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no";

        var jsonOpts = new System.Text.Json.JsonSerializerOptions
        {
            PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase
        };

        using var sseLock = new System.Threading.SemaphoreSlim(1, 1);
        async Task WriteSseEventAsync(string eventType, object data)
        {
            string payload = System.Text.Json.JsonSerializer.Serialize(new { type = eventType, data }, jsonOpts);
            byte[] bytes = Encoding.UTF8.GetBytes($"data: {payload}\n\n");
            await sseLock.WaitAsync(ct);
            try
            {
                await Response.Body.WriteAsync(bytes, ct);
                await Response.Body.FlushAsync(ct);
            }
            finally
            {
                sseLock.Release();
            }
        }

        if (string.IsNullOrWhiteSpace(req.Query))
        {
            await WriteSseEventAsync("error", new { message = "Please enter a query to test." });
            return;
        }

        if (_liveScraper is null)
        {
            await WriteSseEventAsync("error", new { message = "Live AI scraper service is not available." });
            return;
        }

        try
        {
            var result = await _liveScraper.RunInteractiveAiTestGroundAsync(
                req,
                async ev => await WriteSseEventAsync("progress", ev),
                ct);

            await WriteSseEventAsync("complete", result);
        }
        catch (OperationCanceledException)
        {
            // Client disconnected cleanly
        }
        catch (Exception ex)
        {
            await WriteSseEventAsync("error", new { message = ex.Message });
        }
    }

    [Authorize]
    [HttpPost("admin/connectors/{id:guid}/extract")]
    public async Task<ActionResult<ApiEnvelope<object>>> RunConnectorDataExtraction(
        Guid id,
        [FromBody] RunConnectorExtractionRequest? req,
        CancellationToken ct)
    {
        RequireAdmin();
        var connector = await _db.SourceConnectors.Include(c => c.Source).FirstOrDefaultAsync(c => c.Id == id, ct)
                        ?? throw new KeyNotFoundException("Data connector not found.");

        if (connector.ConnectorImplementationKey == "InternalMarketplace")
            throw new InvalidOperationException("Internal Marketplace listings are published directly by verified landlords and do not require external extraction.");

        if (connector.IsDisabled || (connector.Source is not null && !connector.Source.IsEnabled))
            throw new InvalidOperationException($"Connector '{connector.Source?.Name}' is currently disabled. Enable the connector first.");

        if (!connector.ExtractionEnabled)
            throw new InvalidOperationException($"Data extraction is disabled for '{connector.Source?.Name}'. Toggle Data Extraction ON to extract rentals.");

        if (connector.Source is null)
            throw new InvalidOperationException("Connector source configuration is missing.");

        int batchCount = req?.Count > 0 ? req.Count : Math.Min(10, connector.MaxRecordsPerSync);

        if (_liveScraper is not null)
        {
            var scrapeRes = await _liveScraper.ScrapeConnectorLiveAsync(
                connector.Source,
                connector,
                req?.SearchQuery,
                req?.TargetState,
                batchCount,
                req?.AiEngine ?? "gpt-4o-mini",
                req?.OllamaModel,
                persistToBackgroundPool: true,
                ct: ct);

            return Ok(new ApiEnvelope<object>(
                true,
                new { ConnectorId = connector.Id, SourceName = connector.Source.Name, Added = scrapeRes.TotalAdsExtracted, Ads = scrapeRes.Ads },
                $"Live-scraped and indexed {scrapeRes.TotalAdsExtracted} verified rental advert(s) from '{connector.Source.Name}'."));
        }

        var (added, duplicates, snapshot) = await OgaLandLord.Infrastructure.Persistence.PublicRentalConnectorsSeeder.ExtractPublicRentalsBatchAsync(
            _db, connector.Source, connector, req?.TargetState, batchCount, seedOffset: null, ct: ct);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { ConnectorId = connector.Id, SourceName = connector.Source.Name, Added = added, Duplicates = duplicates, SnapshotId = snapshot.Id },
            $"Indexed {added} rental listing(s) from '{connector.Source.Name}'."));
    }

    [Authorize]
    [HttpPost("admin/connectors/extract-all")]
    public async Task<ActionResult<ApiEnvelope<object>>> RunAllActiveConnectorExtractions(
        [FromBody] RunConnectorExtractionRequest? req,
        CancellationToken ct)
    {
        RequireAdmin();
        var activeConnectors = await _db.SourceConnectors
            .Include(c => c.Source)
            .Where(c => c.ConnectorImplementationKey != "InternalMarketplace" &&
                        !c.IsDisabled &&
                        c.ExtractionEnabled &&
                        c.Source != null &&
                        c.Source.IsEnabled)
            .ToListAsync(ct);

        if (activeConnectors.Count == 0)
            throw new InvalidOperationException("No active external connectors currently have Data Extraction enabled.");

        int perConnector = req?.Count > 0 ? Math.Clamp(req.Count, 1, 25) : 6;
        int totalAdded = 0;
        int idx = 0;

        foreach (var conn in activeConnectors)
        {
            var (added, _, _) = await OgaLandLord.Infrastructure.Persistence.PublicRentalConnectorsSeeder.ExtractPublicRentalsBatchAsync(
                _db, conn.Source!, conn, req?.TargetState, perConnector, seedOffset: null, ct: ct);
            totalAdded += added;
            idx++;
        }

        _audit.EnqueueAudit("DataConnector.BulkExtractionRun", "Discovery", "ALL", null, _currentUser.UserId,
            new { summary = $"Extracted {totalAdded} public house rentals across {activeConnectors.Count} active connector(s)" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { ConnectorsRun = activeConnectors.Count, TotalAdded = totalAdded },
            $"Extracted {totalAdded} public house rental(s) across {activeConnectors.Count} extraction-enabled connector(s)."));
    }

    [Authorize]
    [HttpGet("admin/external-listings")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetExtractedPublicRentals(
        [FromQuery] Guid? sourceId = null,
        [FromQuery] string? state = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 1000,
        CancellationToken ct = default)
    {
        RequireAdmin();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 1000);

        var query = from e in _db.ExternalListings.AsNoTracking()
                    join s in _db.ListingSources.AsNoTracking() on e.ListingSourceId equals s.Id into sjoin
                    from src in sjoin.DefaultIfEmpty()
                    join c in _db.SourceConnectors.AsNoTracking() on e.ListingSourceId equals c.ListingSourceId into cjoin
                    from conn in cjoin.DefaultIfEmpty()
                    orderby e.RetrievedAtUtc descending
                    select new
                    {
                        e.Id,
                        e.ListingSourceId,
                        ConnectorId = conn != null ? (Guid?)conn.Id : null,
                        SourceName = src != null ? src.Name : "External Feed",
                        SourceCode = src != null ? src.Code : "EXT",
                        ConnectorEnabled = conn == null || (!conn.IsDisabled && (src == null || src.IsEnabled)),
                        ExtractionEnabled = conn == null || conn.ExtractionEnabled,
                        e.ExternalRecordId,
                        e.SourceUrl,
                        e.AttributionText,
                        e.Title,
                        PropertyType = e.PropertyType.ToString(),
                        Condition = e.Condition.ToString(),
                        Furnishing = e.Furnishing.ToString(),
                        e.EstateName,
                        e.Neighbourhood,
                        e.CityOrLga,
                        e.State,
                        e.Bedrooms,
                        e.Bathrooms,
                        e.FloorAreaSqm,
                        e.AskingRent,
                        RentFrequency = e.RentFrequency.ToString(),
                        e.Currency,
                        e.RetrievedAtUtc,
                        e.ExpiresRetentionAtUtc,
                        e.IsActive
                    };

        if (sourceId.HasValue)
            query = query.Where(x => x.ListingSourceId == sourceId.Value);
        if (!string.IsNullOrWhiteSpace(state))
            query = query.Where(x => x.State.ToLower() == state.Trim().ToLower());

        int total = await query.CountAsync(ct);
        var items = await query.Skip((page - 1) * pageSize).Take(pageSize).ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = total,
            TotalPages = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize))
        }));
    }

    [Authorize]
    [HttpPatch("admin/external-listings/{id:guid}/status")]
    public async Task<ActionResult<ApiEnvelope<object>>> ToggleExternalRentalStatus(
        Guid id,
        [FromBody] ToggleEntityStatusRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var item = await _db.ExternalListings.FirstOrDefaultAsync(e => e.Id == id, ct)
                   ?? throw new KeyNotFoundException("Extracted public rental listing not found.");

        item.IsActive = req.IsEnabled;
        _audit.EnqueueAudit(
            req.IsEnabled ? "ExternalListing.Enabled" : "ExternalListing.Disabled",
            nameof(Domain.Modules.Discovery.ExternalListing),
            item.Id.ToString(),
            null,
            _currentUser.UserId,
            new { summary = $"{(req.IsEnabled ? "Enabled" : "Disabled")} public rental '{item.Title}'" });

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(
            true,
            new { item.Id, item.IsActive },
            req.IsEnabled ? $"Enabled public rental '{item.Title}'." : $"Disabled public rental '{item.Title}'."));
    }

    [Authorize]
    [HttpDelete("admin/connectors/{id:guid}/listings")]
    public async Task<ActionResult<ApiEnvelope<object>>> ClearConnectorExtractedRentals(Guid id, CancellationToken ct)
    {
        RequireAdmin();
        var connector = await _db.SourceConnectors.Include(c => c.Source).FirstOrDefaultAsync(c => c.Id == id, ct)
                        ?? throw new KeyNotFoundException("Data connector not found.");

        var items = await _db.ExternalListings.Where(e => e.ListingSourceId == connector.ListingSourceId).ToListAsync(ct);
        int count = items.Count;
        if (count > 0)
        {
            _db.ExternalListings.RemoveRange(items);
        }
        connector.TotalRecordsExtracted = 0;

        _audit.EnqueueAudit("DataConnector.ClearedExtractedRentals", nameof(Domain.Modules.Discovery.SourceConnector), connector.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Purged {count} extracted public rental(s) from '{connector.Source?.Name}'" });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { PurgedCount = count }, $"Purged {count} extracted rental(s) from '{connector.Source?.Name}'."));
    }

    [Authorize]
    [HttpGet("admin/valuation-rules")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetValuationRules(CancellationToken ct)
    {
        RequireAdmin();
        var rule = await _db.ValuationRules.AsNoTracking().OrderByDescending(r => r.UpdatedAtUtc).FirstOrDefaultAsync(ct);
        return Ok(new ApiEnvelope<object>(true, rule));
    }

    [Authorize]
    [HttpPut("admin/valuation-rules")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateValuationRules([FromBody] UpdateValuationRulesRequest req, CancellationToken ct)
    {
        RequireAdmin();
        var rule = await _db.ValuationRules.OrderByDescending(r => r.UpdatedAtUtc).FirstAsync(ct);
        rule.LowDeviationThresholdPercent = req.LowDeviationThresholdPercent;
        rule.ModerateUpperThresholdPercent = req.ModerateUpperThresholdPercent;
        rule.HighUpperThresholdPercent = req.HighUpperThresholdPercent;
        rule.MinimumComparableSampleCount = Math.Max(1, req.MinimumComparableSampleCount);
        rule.HighConfidenceMinSampleCount = Math.Max(rule.MinimumComparableSampleCount, req.HighConfidenceMinSampleCount);

        _audit.EnqueueAudit("ValuationRule.Updated", nameof(Domain.Modules.Valuation.ValuationRule), rule.Id.ToString(), null, _currentUser.UserId, req);
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, rule, "Valuation classification thresholds updated."));
    }

    private sealed record EnrichedAiLogItem(
        Guid Id,
        string RequestDateUtc,
        DateTime CreatedAtUtc,
        Guid UserId,
        Guid? OrganisationId,
        string RequestorType,
        string RequestorName,
        string RequestorEmail,
        string? OrganisationName,
        string AssistantDomain,
        string ModelUsed,
        string Provider,
        int PromptTokens,
        int CompletionTokens,
        int TotalTokens,
        int WeightedTokens,
        decimal CreditsUsed,
        decimal? CreditsBalanceAfter,
        decimal PricePerCreditNgn,
        decimal ProfitMarginPercent,
        decimal ChargedAmountNgn,
        decimal ChargedAmountUsd,
        decimal InputCostPer1kUsd,
        decimal OutputCostPer1kUsd,
        decimal InputCostPer1mUsd,
        decimal OutputCostPer1mUsd,
        decimal InputCostPer1mNgn,
        decimal OutputCostPer1mNgn,
        decimal EstimatedCostUsd,
        decimal UsdToNgnRate,
        decimal EstimatedCostNgn,
        decimal ProfitNgn,
        decimal ProfitUsd,
        int LatencyMs,
        bool Succeeded,
        bool WasPromptInjectionFlagged,
        string RedactedInputSummary,
        IReadOnlyList<string> ToolsExecuted);

    private async Task<(DateTime? EffectiveFrom, DateTime EffectiveTo, decimal EffectiveFxRate, List<EnrichedAiLogItem> Items)> BuildEnrichedAiTelemetryAsync(
        DateTime? fromUtc,
        DateTime? toUtc,
        int? days,
        string? audience,
        string? model,
        decimal? usdToNgnRate,
        CancellationToken ct)
    {
        DateTime effectiveTo = toUtc.HasValue
            ? DateTime.SpecifyKind(toUtc.Value.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc)
            : DateTime.UtcNow.AddMinutes(5);

        DateTime? effectiveFrom = null;
        if (fromUtc.HasValue)
        {
            effectiveFrom = DateTime.SpecifyKind(fromUtc.Value.Date, DateTimeKind.Utc);
        }
        else if (days.HasValue && days.Value > 0)
        {
            effectiveFrom = DateTime.UtcNow.Date.AddDays(-(days.Value - 1));
        }

        if (!usdToNgnRate.HasValue && _oandaFx is not null)
        {
            try
            {
                await _oandaFx.SyncDailyUsdToNgnRateAsync(force: false, ct);
            }
            catch
            {
                // Keep last persisted rate if OANDA is temporarily unreachable
            }
        }

        var persistedAi = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, null, ct);

        decimal fxRate = usdToNgnRate is > 0m
            ? usdToNgnRate.Value
            : persistedAi.UsdToNgnExchangeRate;

        var reqQuery = _db.AIRequests.AsNoTracking().AsQueryable();
        if (effectiveFrom.HasValue)
            reqQuery = reqQuery.Where(r => r.CreatedAtUtc >= effectiveFrom.Value);
        reqQuery = reqQuery.Where(r => r.CreatedAtUtc <= effectiveTo);

        var rawRequests = await reqQuery
            .OrderByDescending(r => r.CreatedAtUtc)
            .Take(5000)
            .ToListAsync(ct);

        var reqIds = rawRequests.Select(r => r.Id).ToList();
        var usageRows = reqIds.Count == 0
            ? new List<Domain.Modules.AI.AIUsageRecord>()
            : await _db.AIUsageRecords.AsNoTracking()
                .Where(u => reqIds.Contains(u.AIRequestId))
                .ToListAsync(ct);
        var usageByReqId = usageRows
            .GroupBy(u => u.AIRequestId)
            .ToDictionary(g => g.Key, g => g.First());

        var toolRows = reqIds.Count == 0
            ? new List<Domain.Modules.AI.AIToolExecution>()
            : await _db.AIToolExecutions.AsNoTracking()
                .Where(t => reqIds.Contains(t.AIRequestId))
                .ToListAsync(ct);
        var toolsByReqId = toolRows
            .GroupBy(t => t.AIRequestId)
            .ToDictionary(g => g.Key, g => (IReadOnlyList<string>)g.Select(x => x.ToolName).Distinct().ToList());

        var userIds = rawRequests.Where(r => r.UserId != Guid.Empty).Select(r => r.UserId).Distinct().ToList();
        var usersMap = userIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.Users.AsNoTracking()
                .Where(u => userIds.Contains(u.Id))
                .ToDictionaryAsync(u => u.Id, u => u.Email, ct);
        var profilesMap = userIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.UserProfiles.AsNoTracking()
                .Where(p => userIds.Contains(p.UserId))
                .ToDictionaryAsync(p => p.UserId, p => $"{p.FirstName} {p.LastName}".Trim(), ct);
        var rolesLookup = userIds.Count == 0
            ? new Dictionary<Guid, List<SystemRole>>()
            : (await _db.UserRoleAssignments.AsNoTracking()
                .Where(r => userIds.Contains(r.UserId))
                .ToListAsync(ct))
                .GroupBy(r => r.UserId)
                .ToDictionary(g => g.Key, g => g.Select(x => x.Role).ToList());
        var membershipsLookup = userIds.Count == 0
            ? new Dictionary<Guid, Guid>()
            : (await _db.UserOrganisationMemberships.AsNoTracking()
                .Where(m => userIds.Contains(m.UserId) && m.IsActive)
                .ToListAsync(ct))
                .GroupBy(m => m.UserId)
                .ToDictionary(g => g.Key, g => g.First().OrganisationId);

        var orgIds = rawRequests
            .Select(r => r.OrganisationId)
            .Concat(membershipsLookup.Values.Select(v => (Guid?)v))
            .Where(id => id.HasValue)
            .Select(id => id!.Value)
            .Distinct()
            .ToList();
        var orgNamesMap = orgIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.Organisations.AsNoTracking()
                .Where(o => orgIds.Contains(o.Id))
                .ToDictionaryAsync(o => o.Id, o => o.Name, ct);

        var configuredModels = await _db.AIModels.AsNoTracking().Where(m => m.IsEnabled).ToListAsync(ct);

        var items = new List<EnrichedAiLogItem>(rawRequests.Count);
        foreach (var r in rawRequests)
        {
            var u = usageByReqId.GetValueOrDefault(r.Id);
            Guid? orgId = r.OrganisationId;
            if (!orgId.HasValue && r.UserId != Guid.Empty && membershipsLookup.TryGetValue(r.UserId, out var mOrg))
                orgId = mOrg;

            string email = !string.IsNullOrWhiteSpace(r.RequestorEmail)
                ? r.RequestorEmail
                : (r.UserId != Guid.Empty && usersMap.TryGetValue(r.UserId, out var em) ? em : string.Empty);

            string name = !string.IsNullOrWhiteSpace(r.RequestorName)
                ? r.RequestorName
                : (r.UserId != Guid.Empty && profilesMap.TryGetValue(r.UserId, out var nm) && !string.IsNullOrWhiteSpace(nm)
                    ? nm
                    : (!string.IsNullOrWhiteSpace(email) ? email : "Guest User"));

            string? orgName = !string.IsNullOrWhiteSpace(r.OrganisationName)
                ? r.OrganisationName
                : (orgId.HasValue ? orgNamesMap.GetValueOrDefault(orgId.Value) : null);

            string reqType = r.RequestorType;
            var userRoles = r.UserId != Guid.Empty && rolesLookup.TryGetValue(r.UserId, out var rl) ? rl : new List<SystemRole>();
            if (string.IsNullOrWhiteSpace(reqType) ||
                (reqType == "Tenant" && (orgId.HasValue || userRoles.Contains(SystemRole.PlatformAdministrator) || userRoles.Contains(SystemRole.OrganisationOwner))))
            {
                if (userRoles.Contains(SystemRole.PlatformAdministrator) || string.Equals(r.AssistantDomain, "ConnectorWebScraper", StringComparison.OrdinalIgnoreCase))
                    reqType = "Admin";
                else if (orgId.HasValue || string.Equals(r.AssistantDomain, "Landlord", StringComparison.OrdinalIgnoreCase) || userRoles.Contains(SystemRole.OrganisationOwner) || userRoles.Contains(SystemRole.PropertyManager))
                    reqType = "Landlord";
                else if (r.UserId == Guid.Empty)
                    reqType = "PublicGuest";
                else
                    reqType = "Tenant";
            }

            int pTokens = u?.PromptTokens ?? Math.Max(16, (r.RedactedInputSummary?.Length ?? 0) / 4);
            int cTokens = u?.CompletionTokens ?? Math.Max(24, (r.OutputSummary?.Length ?? 0) / 4);
            int totalTokens = u?.TotalTokens > 0 ? u.TotalTokens : (pTokens + cTokens);

            bool isOllama = Domain.Modules.AI.AiModelPricingCatalog.IsOllamaModel(r.ModelUsed, configuredModels);
            var calc = Domain.Modules.AI.AiModelPricingCatalog.CalculateCost(
                r.ModelUsed,
                pTokens,
                cTokens,
                usdToNgnRate is > 0m ? fxRate : (u?.UsdToNgnRate > 0m ? u.UsdToNgnRate : fxRate),
                configuredModels);

            decimal costUsd = isOllama
                ? 0m
                : (u is not null && u.EstimatedCostUsd > 0m && usdToNgnRate is null
                    ? u.EstimatedCostUsd
                    : calc.EstimatedCostUsd);
            decimal costNgn = isOllama
                ? 0m
                : (u is not null && u.EstimatedCostNgn > 0m && u.EstimatedCostUsd > 0m && usdToNgnRate is null
                    ? u.EstimatedCostNgn
                    : decimal.Round(costUsd * calc.UsdToNgnRate, 4));

            decimal inRate1k = isOllama ? 0m : (u is not null && u.InputCostPer1kTokensUsd > 0m ? u.InputCostPer1kTokensUsd : calc.InputCostPer1kTokensUsd);
            decimal outRate1k = isOllama ? 0m : (u is not null && u.OutputCostPer1kTokensUsd > 0m ? u.OutputCostPer1kTokensUsd : calc.OutputCostPer1kTokensUsd);
            decimal inRate1mUsd = isOllama ? 0m : decimal.Round(inRate1k * 1000m, 4);
            decimal outRate1mUsd = isOllama ? 0m : decimal.Round(outRate1k * 1000m, 4);
            decimal inRate1mNgn = isOllama ? 0m : decimal.Round(inRate1mUsd * calc.UsdToNgnRate, 2);
            decimal outRate1mNgn = isOllama ? 0m : decimal.Round(outRate1mUsd * calc.UsdToNgnRate, 2);

            var calcEcon = Domain.Modules.AI.AiCreditCalculator.CalculateTenantCallEconomics(
                pTokens,
                cTokens,
                u?.PricePerCreditNgn > 0m ? u.PricePerCreditNgn : persistedAi.TenantPricePerCreditNgn,
                costUsd,
                costNgn,
                calc.UsdToNgnRate > 0m ? calc.UsdToNgnRate : fxRate,
                u?.ProfitMarginPercent > 0m ? u.ProfitMarginPercent : persistedAi.TenantAiProfitMarginPercent);
            int weightedTokens = u?.WeightedTokens > 0 ? u.WeightedTokens : calcEcon.WeightedTokens;
            bool isTenantReq = string.Equals(reqType, "Tenant", StringComparison.OrdinalIgnoreCase);
            decimal unitCreditPrice = isTenantReq
                ? (u?.PricePerCreditNgn > 0m ? u.PricePerCreditNgn : persistedAi.TenantPricePerCreditNgn)
                : 0m;
            decimal appliedMarginPct = isTenantReq
                ? (u?.ProfitMarginPercent > 0m ? u.ProfitMarginPercent : persistedAi.TenantAiProfitMarginPercent)
                : 0m;
            decimal chargedNgn = isTenantReq
                ? (u is not null && u.ChargedAmountNgn > 0m ? u.ChargedAmountNgn : calcEcon.ChargedAmountNgn)
                : 0m;
            decimal creditsUsed = isTenantReq
                ? (u is not null && u.CreditsUsed > 0m ? u.CreditsUsed : calcEcon.CreditsUsed)
                : 0m;
            decimal? creditsBalanceAfter = isTenantReq ? u?.CreditsBalanceAfter : null;
            decimal chargedUsd = isTenantReq
                ? decimal.Round(chargedNgn / (calc.UsdToNgnRate > 0m ? calc.UsdToNgnRate : fxRate), 6)
                : 0m;
            decimal profitNgn = isTenantReq ? decimal.Round(chargedNgn - costNgn, 4) : 0m;
            decimal profitUsd = isTenantReq ? decimal.Round(chargedUsd - costUsd, 6) : 0m;

            items.Add(new EnrichedAiLogItem(
                r.Id,
                r.CreatedAtUtc.ToString("yyyy-MM-dd"),
                r.CreatedAtUtc,
                r.UserId,
                orgId,
                reqType,
                name,
                email,
                orgName,
                r.AssistantDomain,
                r.ModelUsed,
                calc.Provider,
                pTokens,
                cTokens,
                totalTokens,
                weightedTokens,
                creditsUsed,
                creditsBalanceAfter,
                unitCreditPrice,
                appliedMarginPct,
                chargedNgn,
                chargedUsd,
                inRate1k,
                outRate1k,
                inRate1mUsd,
                outRate1mUsd,
                inRate1mNgn,
                outRate1mNgn,
                costUsd,
                calc.UsdToNgnRate,
                costNgn,
                profitNgn,
                profitUsd,
                r.LatencyMs,
                r.Succeeded,
                r.WasPromptInjectionFlagged,
                r.RedactedInputSummary ?? string.Empty,
                toolsByReqId.GetValueOrDefault(r.Id) ?? Array.Empty<string>()));
        }

        if (!string.IsNullOrWhiteSpace(audience) && !string.Equals(audience, "all", StringComparison.OrdinalIgnoreCase))
        {
            items = items.Where(x => string.Equals(x.RequestorType, audience.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
        }

        if (!string.IsNullOrWhiteSpace(model) && !string.Equals(model, "all", StringComparison.OrdinalIgnoreCase))
        {
            items = items.Where(x => x.ModelUsed.Contains(model.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
        }

        return (effectiveFrom, effectiveTo, fxRate, items);
    }

    [Authorize]
    [HttpGet("admin/ai-usage")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAiUsage(
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        [FromQuery] int? days = 30,
        [FromQuery] string? audience = null,
        [FromQuery] string? model = null,
        [FromQuery] decimal? usdToNgnRate = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        var (effectiveFrom, effectiveTo, fxRate, items) = await BuildEnrichedAiTelemetryAsync(
            fromUtc, toUtc, days, audience, model, usdToNgnRate, ct);

        var consumerUserIds = items.Where(x => x.UserId != Guid.Empty).Select(x => x.UserId).Distinct().ToList();
        var walletBalances = consumerUserIds.Count == 0
            ? new Dictionary<Guid, decimal>()
            : await _db.TenantAiCreditWallets.AsNoTracking()
                .Where(w => consumerUserIds.Contains(w.UserId))
                .ToDictionaryAsync(w => w.UserId, w => w.BalanceCredits, ct);

        static object BuildGroupTotals(IEnumerable<EnrichedAiLogItem> subset)
        {
            var list = subset.ToList();
            return new
            {
                Requests = list.Count,
                ActiveRequestors = list.Select(x => x.UserId != Guid.Empty ? x.UserId.ToString() : x.RequestorEmail).Distinct().Count(),
                PromptTokens = list.Sum(x => (long)x.PromptTokens),
                CompletionTokens = list.Sum(x => (long)x.CompletionTokens),
                TotalTokens = list.Sum(x => (long)x.TotalTokens),
                CreditsUsed = decimal.Round(list.Sum(x => x.CreditsUsed), 4),
                ChargedAmountUsd = decimal.Round(list.Sum(x => x.ChargedAmountUsd), 6),
                ChargedAmountNgn = decimal.Round(list.Sum(x => x.ChargedAmountNgn), 4),
                CostUsd = decimal.Round(list.Sum(x => x.EstimatedCostUsd), 6),
                CostNgn = decimal.Round(list.Sum(x => x.EstimatedCostNgn), 4),
                ProfitUsd = decimal.Round(list.Sum(x => x.ProfitUsd), 6),
                ProfitNgn = decimal.Round(list.Sum(x => x.ProfitNgn), 4)
            };
        }

        var consumerReport = items
            .GroupBy(x => new
            {
                Key = x.UserId != Guid.Empty
                    ? $"{x.RequestorType}:{x.UserId:N}"
                    : $"{x.RequestorType}:{x.RequestorEmail}",
                x.UserId,
                x.RequestorType
            })
            .Select(g =>
            {
                var first = g.First();
                decimal? currentBalance = g.Key.RequestorType == "Tenant" && g.Key.UserId != Guid.Empty
                    ? walletBalances.GetValueOrDefault(g.Key.UserId, 0m)
                    : null;
                return new
                {
                    ConsumerKey = g.Key.Key,
                    UserId = g.Key.UserId,
                    OrganisationId = first.OrganisationId,
                    RequestorType = g.Key.RequestorType,
                    RequestorName = first.RequestorName,
                    RequestorEmail = first.RequestorEmail,
                    OrganisationName = first.OrganisationName,
                    RequestsCount = g.Count(),
                    PromptTokens = g.Sum(x => (long)x.PromptTokens),
                    CompletionTokens = g.Sum(x => (long)x.CompletionTokens),
                    TotalTokens = g.Sum(x => (long)x.TotalTokens),
                    CreditsUsed = decimal.Round(g.Sum(x => x.CreditsUsed), 4),
                    CurrentCreditBalance = currentBalance,
                    TotalChargedUsd = decimal.Round(g.Sum(x => x.ChargedAmountUsd), 6),
                    TotalChargedNgn = decimal.Round(g.Sum(x => x.ChargedAmountNgn), 4),
                    ModelsUsed = g.Select(x => x.ModelUsed).Distinct().ToList(),
                    ModelsWithRates = g.GroupBy(x => x.ModelUsed)
                        .Select(mg =>
                        {
                            var ms = mg.First();
                            return new
                            {
                                ModelUsed = mg.Key,
                                ms.Provider,
                                ms.InputCostPer1mUsd,
                                ms.OutputCostPer1mUsd,
                                ms.InputCostPer1mNgn,
                                ms.OutputCostPer1mNgn
                            };
                        }).ToList(),
                    DomainsUsed = g.Select(x => x.AssistantDomain).Distinct().ToList(),
                    TotalCostUsd = decimal.Round(g.Sum(x => x.EstimatedCostUsd), 6),
                    TotalCostNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4),
                    TotalProfitUsd = decimal.Round(g.Sum(x => x.ProfitUsd), 6),
                    TotalProfitNgn = decimal.Round(g.Sum(x => x.ProfitNgn), 4),
                    AvgLatencyMs = (int)Math.Round(g.Average(x => x.LatencyMs)),
                    FirstRequestAtUtc = g.Min(x => x.CreatedAtUtc),
                    LastRequestAtUtc = g.Max(x => x.CreatedAtUtc)
                };
            })
            .OrderByDescending(x => x.TotalChargedNgn)
            .ThenByDescending(x => x.TotalCostUsd)
            .ThenByDescending(x => x.TotalTokens)
            .ToList();

        var dailySeries = items
            .GroupBy(x => x.CreatedAtUtc.Date)
            .OrderBy(g => g.Key)
            .Select(g => new
            {
                Date = g.Key.ToString("yyyy-MM-dd"),
                Requests = g.Count(),
                LandlordRequests = g.Count(x => x.RequestorType == "Landlord"),
                TenantRequests = g.Count(x => x.RequestorType == "Tenant"),
                PromptTokens = g.Sum(x => (long)x.PromptTokens),
                CompletionTokens = g.Sum(x => (long)x.CompletionTokens),
                LandlordTokens = g.Where(x => x.RequestorType == "Landlord").Sum(x => (long)x.TotalTokens),
                TenantTokens = g.Where(x => x.RequestorType == "Tenant").Sum(x => (long)x.TotalTokens),
                TotalTokens = g.Sum(x => (long)x.TotalTokens),
                CostUsd = decimal.Round(g.Sum(x => x.EstimatedCostUsd), 6),
                CostNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4)
            })
            .ToList();

        var modelBreakdown = items
            .GroupBy(x => x.ModelUsed)
            .Select(g =>
            {
                var sample = g.First();
                return new
                {
                    ModelUsed = g.Key,
                    sample.Provider,
                    sample.InputCostPer1kUsd,
                    sample.OutputCostPer1kUsd,
                    sample.InputCostPer1mUsd,
                    sample.OutputCostPer1mUsd,
                    sample.InputCostPer1mNgn,
                    sample.OutputCostPer1mNgn,
                    sample.UsdToNgnRate,
                    RequestsCount = g.Count(),
                    PromptTokens = g.Sum(x => (long)x.PromptTokens),
                    CompletionTokens = g.Sum(x => (long)x.CompletionTokens),
                    TotalTokens = g.Sum(x => (long)x.TotalTokens),
                    TotalCostUsd = decimal.Round(g.Sum(x => x.EstimatedCostUsd), 6),
                    TotalCostNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4)
                };
            })
            .OrderByDescending(x => x.TotalCostUsd)
            .ThenByDescending(x => x.TotalTokens)
            .ToList();

        var persistedSettings = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, null, ct);

        var summary = new
        {
            FromUtc = effectiveFrom,
            ToUtc = effectiveTo,
            UsdToNgnRate = fxRate,
            TenantPricePerCreditNgn = persistedSettings.TenantPricePerCreditNgn,
            TenantAiProfitMarginPercent = persistedSettings.TenantAiProfitMarginPercent,
            TotalRequests = items.Count,
            PromptTokens = items.Sum(x => (long)x.PromptTokens),
            CompletionTokens = items.Sum(x => (long)x.CompletionTokens),
            TotalTokens = items.Sum(x => (long)x.TotalTokens),
            TotalCreditsUsed = decimal.Round(items.Sum(x => x.CreditsUsed), 4),
            TotalChargedUsd = decimal.Round(items.Sum(x => x.ChargedAmountUsd), 6),
            TotalChargedNgn = decimal.Round(items.Sum(x => x.ChargedAmountNgn), 4),
            TotalCostUsd = decimal.Round(items.Sum(x => x.EstimatedCostUsd), 6),
            TotalCostNgn = decimal.Round(items.Sum(x => x.EstimatedCostNgn), 4),
            TotalProfitUsd = decimal.Round(items.Sum(x => x.ProfitUsd), 6),
            TotalProfitNgn = decimal.Round(items.Sum(x => x.ProfitNgn), 4),
            Landlords = BuildGroupTotals(items.Where(x => x.RequestorType == "Landlord")),
            Tenants = BuildGroupTotals(items.Where(x => x.RequestorType == "Tenant")),
            AdminAndScraper = BuildGroupTotals(items.Where(x => x.RequestorType == "Admin"))
        };

        return Ok(new ApiEnvelope<object>(true, new
        {
            Summary = summary,
            ConsumerReport = consumerReport,
            DailySeries = dailySeries,
            ModelBreakdown = modelBreakdown,
            Requests = items.Take(500).ToList()
        }));
    }

    [Authorize]
    [HttpGet("admin/ai-profit")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAdminAiProfitReport(
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        [FromQuery] int? days = 30,
        [FromQuery] string? provider = null,
        [FromQuery] string? domain = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        var (effectiveFrom, effectiveTo, fxRate, allItems) = await BuildEnrichedAiTelemetryAsync(
            fromUtc, toUtc, days, audience: null, model: null, usdToNgnRate: null, ct: ct);

        var persistedSettings = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, null, ct);

        var tenantItems = allItems
            .Where(x => string.Equals(x.RequestorType, "Tenant", StringComparison.OrdinalIgnoreCase))
            .ToList();
        var nonTenantItems = allItems
            .Where(x => !string.Equals(x.RequestorType, "Tenant", StringComparison.OrdinalIgnoreCase))
            .ToList();

        if (!string.IsNullOrWhiteSpace(provider) && !string.Equals(provider, "all", StringComparison.OrdinalIgnoreCase))
        {
            tenantItems = tenantItems
                .Where(x => x.Provider.Contains(provider.Trim(), StringComparison.OrdinalIgnoreCase))
                .ToList();
        }
        if (!string.IsNullOrWhiteSpace(domain) && !string.Equals(domain, "all", StringComparison.OrdinalIgnoreCase))
        {
            tenantItems = tenantItems
                .Where(x => string.Equals(x.AssistantDomain, domain.Trim(), StringComparison.OrdinalIgnoreCase))
                .ToList();
        }

        decimal tenantSpendNgn = decimal.Round(tenantItems.Sum(x => x.EstimatedCostNgn), 4);
        decimal tenantSpendUsd = decimal.Round(tenantItems.Sum(x => x.EstimatedCostUsd), 6);
        decimal totalChargedNgn = decimal.Round(tenantItems.Sum(x => x.ChargedAmountNgn), 4);
        decimal totalChargedUsd = decimal.Round(tenantItems.Sum(x => x.ChargedAmountUsd), 6);
        decimal totalCreditsDeducted = decimal.Round(tenantItems.Sum(x => x.CreditsUsed), 4);
        decimal grossTenantProfitNgn = decimal.Round(tenantItems.Sum(x => x.ProfitNgn), 4);
        decimal grossTenantProfitUsd = decimal.Round(tenantItems.Sum(x => x.ProfitUsd), 6);

        decimal landlordAndSystemSpendNgn = decimal.Round(nonTenantItems.Sum(x => x.EstimatedCostNgn), 4);
        decimal landlordAndSystemSpendUsd = decimal.Round(nonTenantItems.Sum(x => x.EstimatedCostUsd), 6);
        decimal netPlatformProfitNgn = decimal.Round(grossTenantProfitNgn - landlordAndSystemSpendNgn, 4);
        decimal netPlatformProfitUsd = decimal.Round(grossTenantProfitUsd - landlordAndSystemSpendUsd, 6);

        var purchaseQuery = _db.TenantAiCreditPurchases.AsNoTracking()
            .Where(p => p.PaymentStatus == Domain.Common.PaymentStatus.Verified);
        if (effectiveFrom.HasValue)
            purchaseQuery = purchaseQuery.Where(p => p.CreatedAtUtc >= effectiveFrom.Value);
        purchaseQuery = purchaseQuery.Where(p => p.CreatedAtUtc <= effectiveTo);

        var verifiedPurchases = await purchaseQuery.ToListAsync(ct);
        decimal verifiedPurchasesNgn = decimal.Round(verifiedPurchases.Sum(p => p.AmountPaidNgn), 2);
        decimal verifiedCreditsSold = decimal.Round(verifiedPurchases.Sum(p => p.CreditsPurchased), 4);
        decimal outstandingWalletCredits = decimal.Round(
            await _db.TenantAiCreditWallets.AsNoTracking().SumAsync(w => (decimal?)w.BalanceCredits, ct) ?? 0m,
            4);

        var tenantUserIds = tenantItems.Where(x => x.UserId != Guid.Empty).Select(x => x.UserId).Distinct().ToList();
        var walletMap = tenantUserIds.Count == 0
            ? new Dictionary<Guid, decimal>()
            : await _db.TenantAiCreditWallets.AsNoTracking()
                .Where(w => tenantUserIds.Contains(w.UserId))
                .ToDictionaryAsync(w => w.UserId, w => w.BalanceCredits, ct);

        var providerModelBreakdown = tenantItems
            .GroupBy(x => new { x.Provider, x.ModelUsed })
            .Select(g => new
            {
                g.Key.Provider,
                g.Key.ModelUsed,
                RequestsCount = g.Count(),
                ProviderSpendNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4),
                ProviderSpendUsd = decimal.Round(g.Sum(x => x.EstimatedCostUsd), 6),
                ChargedAmountNgn = decimal.Round(g.Sum(x => x.ChargedAmountNgn), 4),
                CreditsDeducted = decimal.Round(g.Sum(x => x.CreditsUsed), 4),
                ProfitNgn = decimal.Round(g.Sum(x => x.ProfitNgn), 4),
                ProfitUsd = decimal.Round(g.Sum(x => x.ProfitUsd), 6)
            })
            .OrderByDescending(x => x.ProfitNgn)
            .ToList();

        var domainBreakdown = tenantItems
            .GroupBy(x => x.AssistantDomain)
            .Select(g => new
            {
                AssistantDomain = g.Key,
                RequestsCount = g.Count(),
                ProviderSpendNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4),
                ChargedAmountNgn = decimal.Round(g.Sum(x => x.ChargedAmountNgn), 4),
                CreditsDeducted = decimal.Round(g.Sum(x => x.CreditsUsed), 4),
                ProfitNgn = decimal.Round(g.Sum(x => x.ProfitNgn), 4)
            })
            .OrderByDescending(x => x.ProfitNgn)
            .ToList();

        var tenantProfitLeaderboard = tenantItems
            .GroupBy(x => new { x.UserId, x.RequestorName, x.RequestorEmail })
            .Select(g => new
            {
                g.Key.UserId,
                g.Key.RequestorName,
                g.Key.RequestorEmail,
                RequestsCount = g.Count(),
                ProviderSpendNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4),
                ChargedAmountNgn = decimal.Round(g.Sum(x => x.ChargedAmountNgn), 4),
                CreditsDeducted = decimal.Round(g.Sum(x => x.CreditsUsed), 4),
                CurrentCreditBalance = g.Key.UserId != Guid.Empty ? walletMap.GetValueOrDefault(g.Key.UserId, 0m) : 0m,
                ProfitNgn = decimal.Round(g.Sum(x => x.ProfitNgn), 4),
                ProfitUsd = decimal.Round(g.Sum(x => x.ProfitUsd), 6)
            })
            .OrderByDescending(x => x.ProfitNgn)
            .ToList();

        var dailyProfitSeries = tenantItems
            .GroupBy(x => x.CreatedAtUtc.Date)
            .OrderBy(g => g.Key)
            .Select(g => new
            {
                Date = g.Key.ToString("yyyy-MM-dd"),
                Requests = g.Count(),
                ProviderSpendNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4),
                ChargedNgn = decimal.Round(g.Sum(x => x.ChargedAmountNgn), 4),
                CreditsDeducted = decimal.Round(g.Sum(x => x.CreditsUsed), 4),
                ProfitNgn = decimal.Round(g.Sum(x => x.ProfitNgn), 4)
            })
            .ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            PricingConfig = new
            {
                persistedSettings.ActiveAiProvider,
                persistedSettings.ActiveAiModel,
                persistedSettings.TenantAiProfitMarginPercent,
                persistedSettings.TenantPricePerCreditNgn,
                persistedSettings.TenantMinCreditPurchase,
                UsdToNgnExchangeRate = fxRate,
                persistedSettings.ExchangeRateSource
            },
            Kpis = new
            {
                FromUtc = effectiveFrom,
                ToUtc = effectiveTo,
                TenantRequestsCount = tenantItems.Count,
                ProviderSpendNgn = tenantSpendNgn,
                ProviderSpendUsd = tenantSpendUsd,
                TotalChargedNgn = totalChargedNgn,
                TotalChargedUsd = totalChargedUsd,
                TotalCreditsDeducted = totalCreditsDeducted,
                GrossTenantAiProfitNgn = grossTenantProfitNgn,
                GrossTenantAiProfitUsd = grossTenantProfitUsd,
                LandlordAndSystemSpendNgn = landlordAndSystemSpendNgn,
                LandlordAndSystemSpendUsd = landlordAndSystemSpendUsd,
                NetPlatformAiProfitNgn = netPlatformProfitNgn,
                NetPlatformAiProfitUsd = netPlatformProfitUsd,
                VerifiedCreditPurchasesNgn = verifiedPurchasesNgn,
                VerifiedCreditsSold = verifiedCreditsSold,
                OutstandingTenantWalletCredits = outstandingWalletCredits
            },
            ProviderModelBreakdown = providerModelBreakdown,
            DomainBreakdown = domainBreakdown,
            TenantProfitLeaderboard = tenantProfitLeaderboard,
            DailyProfitSeries = dailyProfitSeries,
            RequestProfitLedger = tenantItems.Take(500).ToList()
        }));
    }

    [Authorize]
    [HttpGet("admin/ai-profit/export-csv")]
    public async Task<IActionResult> ExportAdminAiProfitCsv(
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        [FromQuery] int? days = 30,
        [FromQuery] string? provider = null,
        [FromQuery] string? domain = null,
        CancellationToken ct = default)
    {
        RequireAdmin();
        var (_, _, _, allItems) = await BuildEnrichedAiTelemetryAsync(
            fromUtc, toUtc, days, audience: "Tenant", model: null, usdToNgnRate: null, ct: ct);

        if (!string.IsNullOrWhiteSpace(provider) && !string.Equals(provider, "all", StringComparison.OrdinalIgnoreCase))
            allItems = allItems.Where(x => x.Provider.Contains(provider.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();
        if (!string.IsNullOrWhiteSpace(domain) && !string.Equals(domain, "all", StringComparison.OrdinalIgnoreCase))
            allItems = allItems.Where(x => string.Equals(x.AssistantDomain, domain.Trim(), StringComparison.OrdinalIgnoreCase)).ToList();

        static string Csv(string? s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            string escaped = s.Replace("\"", "\"\"");
            if (escaped.Length > 0 && (escaped[0] is '=' or '+' or '-' or '@' or '\t' or '\r'))
                escaped = $"'{escaped}";
            return $"\"{escaped}\"";
        }

        var sb = new StringBuilder();
        sb.AppendLine("RequestDateUtc,TimestampUtc,TenantName,TenantEmail,Feature,Provider,ModelUsed,ProviderSpendNgn,ProviderSpendUsd,ProfitMarginPercent,ChargedAmountNgn,PricePerCreditNgn,CreditsDeducted,BalanceAfterCredits,NetProfitNgn,NetProfitUsd");
        foreach (var r in allItems)
        {
            sb.AppendLine($"{r.RequestDateUtc},{r.CreatedAtUtc:O},{Csv(r.RequestorName)},{Csv(r.RequestorEmail)},{Csv(r.AssistantDomain)},{Csv(r.Provider)},{Csv(r.ModelUsed)},{r.EstimatedCostNgn:0.0000},{r.EstimatedCostUsd:0.000000},{r.ProfitMarginPercent:0.00},{r.ChargedAmountNgn:0.0000},{r.PricePerCreditNgn:0.00},{r.CreditsUsed:0.0000},{r.CreditsBalanceAfter?.ToString("0.0000") ?? ""},{r.ProfitNgn:0.0000},{r.ProfitUsd:0.000000}");
        }

        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"ogalandlord-ai-profit-{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [Authorize]
    [HttpGet("admin/ai-usage/export-csv")]
    public async Task<IActionResult> ExportAiUsageReportCsv(
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        [FromQuery] int? days = 30,
        [FromQuery] string? audience = null,
        [FromQuery] string? model = null,
        [FromQuery] decimal? usdToNgnRate = null,
        [FromQuery] string mode = "consumers",
        CancellationToken ct = default)
    {
        RequireAdmin();
        var (_, _, _, items) = await BuildEnrichedAiTelemetryAsync(
            fromUtc, toUtc, days, audience, model, usdToNgnRate, ct);

        static string Csv(string? s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            string escaped = s.Replace("\"", "\"\"");
            if (escaped.Length > 0 && (escaped[0] is '=' or '+' or '-' or '@' or '\t' or '\r'))
                escaped = $"'{escaped}";
            return $"\"{escaped}\"";
        }

        var sb = new StringBuilder();
        if (string.Equals(mode, "requests", StringComparison.OrdinalIgnoreCase))
        {
            sb.AppendLine("RequestDateUtc,TimestampUtc,RequestorType,RequestorName,RequestorEmail,OrganisationName,AssistantDomain,ModelUsed,Provider,CostPer1mTokensInUsd,CostPer1mTokensOutUsd,CostPer1mTokensInNgn,CostPer1mTokensOutNgn,PromptTokens,CompletionTokens,TotalTokens,WeightedTokens,CreditsUsed,CreditsBalanceAfter,ChargedAmountNgn,CostUsd,UsdToNgnRate,CostNgn,ProfitNgn,ProfitUsd,LatencyMs,InputSummary");
            foreach (var r in items)
            {
                sb.AppendLine($"{r.RequestDateUtc},{r.CreatedAtUtc:O},{Csv(r.RequestorType)},{Csv(r.RequestorName)},{Csv(r.RequestorEmail)},{Csv(r.OrganisationName)},{Csv(r.AssistantDomain)},{Csv(r.ModelUsed)},{Csv(r.Provider)},{r.InputCostPer1mUsd:0.0000},{r.OutputCostPer1mUsd:0.0000},{r.InputCostPer1mNgn:0.00},{r.OutputCostPer1mNgn:0.00},{r.PromptTokens},{r.CompletionTokens},{r.TotalTokens},{r.WeightedTokens},{r.CreditsUsed:0.0000},{r.CreditsBalanceAfter?.ToString("0.0000") ?? ""},{r.ChargedAmountNgn:0.0000},{r.EstimatedCostUsd:0.000000},{r.UsdToNgnRate:0.00},{r.EstimatedCostNgn:0.0000},{r.ProfitNgn:0.0000},{r.ProfitUsd:0.000000},{r.LatencyMs},{Csv(r.RedactedInputSummary)}");
            }
            return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"ogalandlord-ai-requests-{DateTime.UtcNow:yyyy-MM-dd}.csv");
        }

        var grouped = items
            .GroupBy(x => new
            {
                Key = x.UserId != Guid.Empty ? $"{x.RequestorType}:{x.UserId:N}" : $"{x.RequestorType}:{x.RequestorEmail}",
                x.RequestorType
            })
            .Select(g =>
            {
                var f = g.First();
                return new
                {
                    g.Key.RequestorType,
                    f.RequestorName,
                    f.RequestorEmail,
                    f.OrganisationName,
                    RequestsCount = g.Count(),
                    PromptTokens = g.Sum(x => (long)x.PromptTokens),
                    CompletionTokens = g.Sum(x => (long)x.CompletionTokens),
                    TotalTokens = g.Sum(x => (long)x.TotalTokens),
                    Models = string.Join(" | ", g.Select(x => x.ModelUsed).Distinct()),
                    CostUsd = decimal.Round(g.Sum(x => x.EstimatedCostUsd), 6),
                    CostNgn = decimal.Round(g.Sum(x => x.EstimatedCostNgn), 4),
                    LastRequestAtUtc = g.Max(x => x.CreatedAtUtc)
                };
            })
            .OrderByDescending(x => x.CostUsd)
            .ThenByDescending(x => x.TotalTokens);

        sb.AppendLine("RequestorType,RequestorName,RequestorEmail,OrganisationName,RequestsCount,PromptTokens,CompletionTokens,TotalTokens,ModelsUsed,TotalCostUsd,TotalCostNgn,LastRequestAtUtc");
        foreach (var c in grouped)
        {
            sb.AppendLine($"{Csv(c.RequestorType)},{Csv(c.RequestorName)},{Csv(c.RequestorEmail)},{Csv(c.OrganisationName)},{c.RequestsCount},{c.PromptTokens},{c.CompletionTokens},{c.TotalTokens},{Csv(c.Models)},{c.CostUsd:0.000000},{c.CostNgn:0.0000},{c.LastRequestAtUtc:O}");
        }

        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"ogalandlord-tenant-landlord-ai-usage-{DateTime.UtcNow:yyyy-MM-dd}.csv");
    }

    [Authorize]
    [HttpGet("admin/audit-logs")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAuditAndSecurityLogs(
        [FromQuery] string? module = null,
        [FromQuery] string? user = null,
        [FromQuery] DateTime? fromUtc = null,
        [FromQuery] DateTime? toUtc = null,
        [FromQuery] int limit = 250,
        CancellationToken ct = default)
    {
        RequireSupportOrAdmin();
        limit = Math.Clamp(limit, 25, 1000);

        DateTime? normalizedFrom = fromUtc.HasValue
            ? DateTime.SpecifyKind(fromUtc.Value, DateTimeKind.Utc)
            : null;
        DateTime? normalizedTo = toUtc.HasValue
            ? (toUtc.Value.TimeOfDay == TimeSpan.Zero
                ? DateTime.SpecifyKind(toUtc.Value.Date.AddDays(1).AddTicks(-1), DateTimeKind.Utc)
                : DateTime.SpecifyKind(toUtc.Value, DateTimeKind.Utc))
            : null;

        var rawAuditsQuery = _db.AuditLogs.AsNoTracking().AsQueryable();
        if (normalizedFrom.HasValue)
            rawAuditsQuery = rawAuditsQuery.Where(a => a.CreatedAtUtc >= normalizedFrom.Value);
        if (normalizedTo.HasValue)
            rawAuditsQuery = rawAuditsQuery.Where(a => a.CreatedAtUtc <= normalizedTo.Value);
        if (!string.IsNullOrWhiteSpace(user) && Guid.TryParse(user.Trim(), out var filterActorGuid))
            rawAuditsQuery = rawAuditsQuery.Where(a => a.ActorUserId == filterActorGuid);

        int fetchCap = (!string.IsNullOrWhiteSpace(module) || !string.IsNullOrWhiteSpace(user))
            ? Math.Clamp(limit * 4, 200, 2000)
            : limit;

        var rawAudits = await rawAuditsQuery
            .OrderByDescending(a => a.CreatedAtUtc)
            .Take(fetchCap)
            .ToListAsync(ct);

        var distinctActorIds = rawAudits
            .Where(a => a.ActorUserId.HasValue && a.ActorUserId.Value != Guid.Empty)
            .Select(a => a.ActorUserId!.Value)
            .Distinct()
            .ToList();
        var distinctOrgIds = rawAudits
            .Where(a => a.OrganisationId.HasValue && a.OrganisationId.Value != Guid.Empty)
            .Select(a => a.OrganisationId!.Value)
            .Distinct()
            .ToList();

        var referencedUsers = distinctActorIds.Count == 0
            ? new List<Domain.Modules.Identity.User>()
            : await _db.Users.AsNoTracking().Where(u => distinctActorIds.Contains(u.Id)).ToListAsync(ct);
        var allProfiles = distinctActorIds.Count == 0
            ? new Dictionary<Guid, Domain.Modules.Identity.UserProfile>()
            : await _db.UserProfiles.AsNoTracking().Where(p => distinctActorIds.Contains(p.UserId)).ToDictionaryAsync(p => p.UserId, ct);
        var orgNames = distinctOrgIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.Organisations.AsNoTracking().Where(o => distinctOrgIds.Contains(o.Id)).ToDictionaryAsync(o => o.Id, o => o.Name, ct);
        var usersById = referencedUsers.ToDictionary(u => u.Id);

        var enrichedAll = rawAudits.Select(a =>
        {
            string mod = AuditLogHumaniser.ResolveModule(a.Action, a.EntityType);
            var (cat, summary) = AuditLogHumaniser.Humanise(a.Action, a.EntityType, a.MetadataJson);

            string actorName = "System";
            string actorEmail = string.Empty;
            string actorKey = "system";

            if (a.ActorUserId.HasValue && a.ActorUserId.Value != Guid.Empty)
            {
                actorKey = a.ActorUserId.Value.ToString();
                usersById.TryGetValue(a.ActorUserId.Value, out var uObj);
                allProfiles.TryGetValue(a.ActorUserId.Value, out var pObj);
                actorEmail = uObj?.Email ?? string.Empty;
                string fullName = pObj is not null ? $"{pObj.FirstName} {pObj.LastName}".Trim() : string.Empty;
                actorName = !string.IsNullOrWhiteSpace(fullName)
                    ? fullName
                    : (!string.IsNullOrWhiteSpace(actorEmail) ? actorEmail : a.ActorUserId.Value.ToString()[..8]);
            }

            string actorDisplay = !string.IsNullOrWhiteSpace(actorEmail) && !string.Equals(actorName, actorEmail, StringComparison.OrdinalIgnoreCase)
                ? $"{actorName} ({actorEmail})"
                : actorName;

            return new
            {
                a.Id,
                Module = mod,
                Category = cat,
                Summary = summary,
                a.Action,
                a.EntityType,
                EntityName = string.IsNullOrWhiteSpace(a.EntityType) ? "System" : a.EntityType,
                a.EntityId,
                a.ActorUserId,
                ActorKey = actorKey,
                ActorName = actorName,
                ActorEmail = actorEmail,
                ActorDisplay = actorDisplay,
                a.OrganisationId,
                OrganisationName = a.OrganisationId.HasValue ? orgNames.GetValueOrDefault(a.OrganisationId.Value) : null,
                a.IpAddress,
                a.CorrelationId,
                a.CreatedAtUtc
            };
        }).ToList();

        var availableModules = enrichedAll
            .Select(x => x.Module)
            .Concat(new[]
            {
                "Authentication & Users",
                "Organisations & Team",
                "Properties",
                "Apartments",
                "Tenancies",
                "Agreements",
                "Finance & Payments",
                "Maintenance",
                "Marketplace & House-Hunting",
                "Valuation",
                "AI & Assistant",
                "Subscriptions",
                "Storage & Documents",
                "Security & Secrets",
                "Communications",
                "System & Governance"
            })
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(x => x, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var availableUsers = referencedUsers
            .Select(u =>
            {
                allProfiles.TryGetValue(u.Id, out var p);
                string fullName = p is not null ? $"{p.FirstName} {p.LastName}".Trim() : string.Empty;
                string label = !string.IsNullOrWhiteSpace(fullName) ? $"{fullName} ({u.Email})" : u.Email;
                return new { Key = u.Id.ToString(), Name = string.IsNullOrWhiteSpace(fullName) ? u.Email : fullName, Email = u.Email, Label = label };
            })
            .OrderBy(x => x.Label, StringComparer.OrdinalIgnoreCase)
            .ToList();

        IEnumerable<dynamic> filtered = enrichedAll;
        if (!string.IsNullOrWhiteSpace(module))
        {
            string mTrim = module.Trim();
            filtered = enrichedAll.Where(x => string.Equals(x.Module, mTrim, StringComparison.OrdinalIgnoreCase)).Cast<dynamic>();
        }
        if (!string.IsNullOrWhiteSpace(user))
        {
            string uTrim = user.Trim();
            filtered = filtered.Where(x =>
                string.Equals((string)x.ActorKey, uTrim, StringComparison.OrdinalIgnoreCase) ||
                ((string)x.ActorDisplay).Contains(uTrim, StringComparison.OrdinalIgnoreCase) ||
                ((string)x.ActorEmail).Contains(uTrim, StringComparison.OrdinalIgnoreCase));
        }

        var securityQuery = _db.SecurityEvents.AsNoTracking().AsQueryable();
        if (normalizedFrom.HasValue) securityQuery = securityQuery.Where(s => s.CreatedAtUtc >= normalizedFrom.Value);
        if (normalizedTo.HasValue) securityQuery = securityQuery.Where(s => s.CreatedAtUtc <= normalizedTo.Value);

        var security = await securityQuery.OrderByDescending(s => s.CreatedAtUtc).Take(200).ToListAsync(ct);
        var outbox = await _db.OutboxMessages.AsNoTracking().OrderByDescending(o => o.CreatedAtUtc).Take(100).ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            AuditLogs = filtered.Take(limit).ToList(),
            AvailableModules = availableModules,
            AvailableUsers = availableUsers,
            SecurityEvents = security,
            OutboxMessages = outbox
        }));
    }

    /// <summary>
    /// Platform Administrator purge: removes all Tenancies, Tenants, Tenant User accounts &amp; UserProfiles,
    /// Agreements, TenancyDocuments, Maintenance tickets/photos, Tenancy payments/receipts/obligations,
    /// Tenant conversations, House-Hunting records, AI credit wallets, and associated StoredFiles + GCS objects,
    /// while strictly preserving Admin, Landlord, and Property Manager accounts, Organisations, Properties, and Apartments.
    /// </summary>
    [Authorize]
    [HttpDelete("admin/system/purge-all-tenancies-and-tenants")]
    public async Task<ActionResult<ApiEnvelope<object>>> PurgeAllTenanciesAndTenants(CancellationToken ct)
    {
        RequireAdmin();

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(s => s.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        if (_env?.IsProduction() == true || runtime?.IsLiveMode == true)
        {
            _audit.LogSecurityEvent(
                "DestructivePurgeBlockedInLive",
                "Critical",
                "Blocked attempt to execute global tenant/tenancy purge while platform is in Live/Production mode.",
                _currentUser.UserId);
            await _db.SaveChangesAsync(ct);
            throw new UnauthorizedAccessException(
                "Global tenant and tenancy purge is strictly prohibited when Oga-Landlord is operating in Live or Production mode.");
        }

        // 1. Identify protected non-tenant accounts (Admins, Support, Landlords, Property Managers, Organisation Staff)
        var adminUserIds = await _db.UserRoleAssignments.AsNoTracking()
            .Where(r => r.Role == SystemRole.PlatformAdministrator || r.Role == SystemRole.SupportAdministrator)
            .Select(r => r.UserId)
            .ToListAsync(ct);
        var orgOwnerIds = await _db.Organisations.AsNoTracking()
            .Select(o => o.OwnerUserId)
            .ToListAsync(ct);
        var orgMemberIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Select(m => m.UserId)
            .ToListAsync(ct);

        var protectedUserIds = adminUserIds
            .Concat(orgOwnerIds)
            .Concat(orgMemberIds)
            .Distinct()
            .ToHashSet();
        if (_currentUser.UserId.HasValue)
            protectedUserIds.Add(_currentUser.UserId.Value);

        var allUsers = await _db.Users.ToListAsync(ct);
        var tenantUsersToDelete = allUsers.Where(u => !protectedUserIds.Contains(u.Id)).ToList();
        var tenantUserIds = tenantUsersToDelete.Select(u => u.Id).ToHashSet();
        var tenantEmails = tenantUsersToDelete
            .Select(u => u.Email.ToLowerInvariant())
            .Concat(await _db.Tenants.AsNoTracking().Select(t => t.Email.ToLower()).ToListAsync(ct))
            .Distinct()
            .ToHashSet();

        // 2. Collect all document / attachment StoredFile IDs and ObjectKeys belonging to tenancies & tenants
        var tenancyDocs = await _db.TenancyDocuments.ToListAsync(ct);
        var agrVersions = await _db.AgreementVersions.ToListAsync(ct);
        var agrAcks = await _db.AgreementAcknowledgements.ToListAsync(ct);
        var agreements = await _db.Agreements.ToListAsync(ct);
        var mntAttachments = await _db.MaintenanceAttachments.ToListAsync(ct);
        var mntAssignments = await _db.MaintenanceAssignments.ToListAsync(ct);
        var mntUpdates = await _db.MaintenanceUpdates.ToListAsync(ct);
        var mntCosts = await _db.MaintenanceCosts.ToListAsync(ct);
        var mntRequests = await _db.MaintenanceRequests.ToListAsync(ct);

        var convMembers = await _db.ConversationMembers.ToListAsync(ct);
        var conversations = await _db.Conversations.ToListAsync(ct);
        var convIdsToDelete = conversations
            .Where(c =>
                c.ConversationType == ConversationType.PrivateLandlordTenant ||
                c.ConversationType == ConversationType.GroupChatroom ||
                convMembers.Any(m => m.ConversationId == c.Id && tenantUserIds.Contains(m.UserId)))
            .Select(c => c.Id)
            .ToHashSet();

        var messagesToDelete = await _db.Messages
            .Where(m => convIdsToDelete.Contains(m.ConversationId) || tenantUserIds.Contains(m.SenderUserId))
            .ToListAsync(ct);
        var msgIdsToDelete = messagesToDelete.Select(m => m.Id).ToHashSet();
        var msgAttachmentsToDelete = await _db.MessageAttachments
            .Where(ma => msgIdsToDelete.Contains(ma.MessageId))
            .ToListAsync(ct);

        var referencedFileIds = new HashSet<Guid>();
        var objectKeysToDelete = new HashSet<string>(StringComparer.Ordinal);

        foreach (var td in tenancyDocs)
        {
            referencedFileIds.Add(td.StoredFileId);
            if (!string.IsNullOrWhiteSpace(td.ObjectKey)) objectKeysToDelete.Add(td.ObjectKey);
        }
        foreach (var av in agrVersions)
        {
            if (av.UploadedFileId.HasValue) referencedFileIds.Add(av.UploadedFileId.Value);
            if (!string.IsNullOrWhiteSpace(av.DocumentUrl)) objectKeysToDelete.Add(av.DocumentUrl!);
        }
        foreach (var ma in mntAttachments)
        {
            if (ma.StorageFileId.HasValue) referencedFileIds.Add(ma.StorageFileId.Value);
            if (!string.IsNullOrWhiteSpace(ma.FileUrl)) objectKeysToDelete.Add(ma.FileUrl);
        }
        foreach (var msa in msgAttachmentsToDelete)
        {
            if (msa.StorageFileId.HasValue) referencedFileIds.Add(msa.StorageFileId.Value);
            if (!string.IsNullOrWhiteSpace(msa.FileUrl)) objectKeysToDelete.Add(msa.FileUrl);
        }

        // Preserve any StoredFile explicitly attached to PropertyImages, PropertyDocuments, or ListingImages
        var propertyImgKeys = (await _db.PropertyImages.AsNoTracking().Select(x => x.Url).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var propertyImgFileIds = (await _db.PropertyImages.AsNoTracking().Where(x => x.StorageFileId != null).Select(x => x.StorageFileId!.Value).ToListAsync(ct)).ToHashSet();
        var propertyDocKeys = (await _db.PropertyDocuments.AsNoTracking().Select(x => x.FileUrl).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var propertyDocFileIds = (await _db.PropertyDocuments.AsNoTracking().Where(x => x.StorageFileId != null).Select(x => x.StorageFileId!.Value).ToListAsync(ct)).ToHashSet();
        var listingImgKeys = (await _db.ListingImages.AsNoTracking().Select(x => x.Url).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var allStoredFiles = await _db.StoredFiles.ToListAsync(ct);
        var storedFilesToDelete = allStoredFiles.Where(f =>
            !propertyImgFileIds.Contains(f.Id) &&
            !propertyDocFileIds.Contains(f.Id) &&
            !propertyImgKeys.Contains(f.ObjectKey) &&
            !propertyDocKeys.Contains(f.ObjectKey) &&
            !listingImgKeys.Contains(f.ObjectKey) &&
            (referencedFileIds.Contains(f.Id) ||
             tenantUserIds.Contains(f.UploadedByUserId) ||
             f.ObjectKey.StartsWith("personal/", StringComparison.OrdinalIgnoreCase) ||
             f.ObjectKey.Contains("/agreements/generated/", StringComparison.OrdinalIgnoreCase) ||
             f.ObjectKey.Contains("/tenancy-agreements/", StringComparison.OrdinalIgnoreCase) ||
             f.ObjectKey.Contains("/payment-receipts/", StringComparison.OrdinalIgnoreCase) ||
             f.ObjectKey.Contains("/maintenance-evidence/", StringComparison.OrdinalIgnoreCase) ||
             f.ObjectKey.Contains("/apartments/inspections/", StringComparison.OrdinalIgnoreCase))).ToList();

        var storedFileIdsToDelete = storedFilesToDelete.Select(f => f.Id).ToHashSet();
        foreach (var sf in storedFilesToDelete)
        {
            if (!string.IsNullOrWhiteSpace(sf.ObjectKey))
                objectKeysToDelete.Add(sf.ObjectKey);
        }

        // Delete physical objects in Google Cloud Storage bucket (if connected)
        int gcsObjectsDeleted = 0;
        if (_fileStorage is not null)
        {
            gcsObjectsDeleted = await _fileStorage.DeleteObjectsAsync(objectKeysToDelete, tenantUserIds, ct);
        }

        // 3. Remove dependent DB records in strict child-to-parent order
        var fileAccessToDelete = await _db.FileAccessRecords
            .Where(fa => storedFileIdsToDelete.Contains(fa.StoredFileId) || tenantUserIds.Contains(fa.AccessedByUserId))
            .ToListAsync(ct);
        var fileJobsToDelete = await _db.FileProcessingJobs
            .Where(fj => storedFileIdsToDelete.Contains(fj.StoredFileId))
            .ToListAsync(ct);
        _db.FileAccessRecords.RemoveRange(fileAccessToDelete);
        _db.FileProcessingJobs.RemoveRange(fileJobsToDelete);
        _db.StoredFiles.RemoveRange(storedFilesToDelete);

        // Unlink any landlord Expenses pointing to deleted MaintenanceRequests
        var linkedExpenses = await _db.Expenses.Where(e => e.MaintenanceRequestId != null).ToListAsync(ct);
        foreach (var exp in linkedExpenses) exp.MaintenanceRequestId = null;

        _db.TenancyDocuments.RemoveRange(tenancyDocs);
        _db.AgreementAcknowledgements.RemoveRange(agrAcks);
        _db.AgreementVersions.RemoveRange(agrVersions);
        _db.Agreements.RemoveRange(agreements);

        _db.MaintenanceAttachments.RemoveRange(mntAttachments);
        _db.MaintenanceAssignments.RemoveRange(mntAssignments);
        _db.MaintenanceUpdates.RemoveRange(mntUpdates);
        _db.MaintenanceCosts.RemoveRange(mntCosts);
        _db.MaintenanceRequests.RemoveRange(mntRequests);

        _db.MessageAttachments.RemoveRange(msgAttachmentsToDelete);
        _db.Messages.RemoveRange(messagesToDelete);
        _db.ConversationMembers.RemoveRange(convMembers.Where(cm => convIdsToDelete.Contains(cm.ConversationId) || tenantUserIds.Contains(cm.UserId)));
        _db.Conversations.RemoveRange(conversations.Where(c => convIdsToDelete.Contains(c.Id)));

        // Finance (Tenancies & Tenants only — keep LandlordSubscription records intact)
        var paymentsToDelete = await _db.Payments
            .Where(p => p.TenancyId != null || p.TenantId != null || tenantUserIds.Contains(p.PayerUserId) || p.Purpose != PaymentPurpose.LandlordSubscription)
            .ToListAsync(ct);
        var paymentIdsToDelete = paymentsToDelete.Select(p => p.Id).ToHashSet();

        var refundsToDelete = await _db.Refunds.ToListAsync(ct);
        var depositsToDelete = await _db.Deposits.ToListAsync(ct);
        var receiptsToDelete = await _db.Receipts.ToListAsync(ct);
        var allocationsToDelete = await _db.PaymentAllocations.ToListAsync(ct);
        var finTxIdsToDelete = await _db.FinancialTransactions.AsNoTracking()
            .Where(ft => ft.TenancyId != null ||
                         (ft.PaymentId != null && paymentIdsToDelete.Contains(ft.PaymentId.Value)) ||
                         ft.Purpose != PaymentPurpose.LandlordSubscription ||
                         tenantUserIds.Contains(ft.ActorUserId))
            .Select(ft => ft.Id)
            .ToListAsync(ct);
        var obligationsToDelete = await _db.RentObligations.ToListAsync(ct);
        var schedulesToDelete = await _db.RentSchedules.ToListAsync(ct);

        if (finTxIdsToDelete.Count > 0 && _db is DbContext efCtx && efCtx.Database.IsRelational())
        {
            await _db.FinancialTransactions
                .Where(ft => finTxIdsToDelete.Contains(ft.Id))
                .ExecuteDeleteAsync(ct);
        }

        _db.Refunds.RemoveRange(refundsToDelete);
        _db.Deposits.RemoveRange(depositsToDelete);
        _db.Receipts.RemoveRange(receiptsToDelete);
        _db.PaymentAllocations.RemoveRange(allocationsToDelete);
        _db.Payments.RemoveRange(paymentsToDelete);
        _db.RentObligations.RemoveRange(obligationsToDelete);
        _db.RentSchedules.RemoveRange(schedulesToDelete);

        // Valuation comparables derived from verified tenancies
        var verifiedComps = await _db.ValuationComparables
            .Where(vc => vc.PriceBasis == DataPriceBasis.VerifiedTransactionRent)
            .ToListAsync(ct);
        _db.ValuationComparables.RemoveRange(verifiedComps);

        // Tenancies & Tenants core
        var renewalsToDelete = await _db.TenancyRenewals.ToListAsync(ct);
        var termsToDelete = await _db.TenancyTerms.ToListAsync(ct);
        var invitesToDelete = await _db.TenantInvitations.ToListAsync(ct);
        var tenanciesToDelete = await _db.Tenancies.ToListAsync(ct);
        var tenantsToDelete = await _db.Tenants.ToListAsync(ct);

        _db.TenancyRenewals.RemoveRange(renewalsToDelete);
        _db.TenancyTerms.RemoveRange(termsToDelete);
        _db.TenantInvitations.RemoveRange(invitesToDelete);
        _db.Tenancies.RemoveRange(tenanciesToDelete);
        _db.Tenants.RemoveRange(tenantsToDelete);

        // House-hunting, Marketplace enquiries/reports, and Tenant AI Credit wallets
        _db.HouseHuntingShortlists.RemoveRange(await _db.HouseHuntingShortlists.ToListAsync(ct));
        _db.HouseHuntingActions.RemoveRange(await _db.HouseHuntingActions.ToListAsync(ct));
        _db.HouseHuntingMatches.RemoveRange(await _db.HouseHuntingMatches.ToListAsync(ct));
        _db.HouseHuntingAmenities.RemoveRange(await _db.HouseHuntingAmenities.ToListAsync(ct));
        _db.HouseHuntingLocations.RemoveRange(await _db.HouseHuntingLocations.ToListAsync(ct));
        _db.HouseHuntingCriteria.RemoveRange(await _db.HouseHuntingCriteria.ToListAsync(ct));
        _db.HouseHuntingRequests.RemoveRange(await _db.HouseHuntingRequests.ToListAsync(ct));
        _db.HouseHuntingEntitlements.RemoveRange(await _db.HouseHuntingEntitlements.ToListAsync(ct));
        _db.HouseHuntingPurchases.RemoveRange(await _db.HouseHuntingPurchases.ToListAsync(ct));

        _db.TenantAiCreditTransactions.RemoveRange(await _db.TenantAiCreditTransactions.ToListAsync(ct));
        _db.TenantAiCreditPurchases.RemoveRange(await _db.TenantAiCreditPurchases.ToListAsync(ct));
        _db.TenantAiCreditWallets.RemoveRange(await _db.TenantAiCreditWallets.ToListAsync(ct));

        var tenantAiReqIds = (await _db.AIRequests
            .Where(r => tenantUserIds.Contains(r.UserId))
            .Select(r => r.Id)
            .ToListAsync(ct)).ToHashSet();
        if (tenantAiReqIds.Count > 0)
        {
            _db.AIToolExecutions.RemoveRange(await _db.AIToolExecutions.Where(t => tenantAiReqIds.Contains(t.AIRequestId)).ToListAsync(ct));
            _db.AIUsageRecords.RemoveRange(await _db.AIUsageRecords.Where(u => tenantAiReqIds.Contains(u.AIRequestId)).ToListAsync(ct));
            _db.AIRequests.RemoveRange(await _db.AIRequests.Where(r => tenantAiReqIds.Contains(r.Id)).ToListAsync(ct));
        }

        _db.ListingEnquiries.RemoveRange(await _db.ListingEnquiries.ToListAsync(ct));
        _db.ListingReports.RemoveRange(await _db.ListingReports.ToListAsync(ct));

        // Notifications for deleted tenant users or tenancy events
        var notifsToDelete = await _db.Notifications
            .Where(n => tenantUserIds.Contains(n.UserId) ||
                        n.EventType.Contains("Tenancy") ||
                        n.EventType.Contains("Invitation") ||
                        n.EventType.Contains("Agreement"))
            .ToListAsync(ct);
        var notifIds = notifsToDelete.Select(n => n.Id).ToHashSet();
        if (notifIds.Count > 0)
        {
            _db.NotificationDeliveries.RemoveRange(await _db.NotificationDeliveries.Where(d => notifIds.Contains(d.NotificationId)).ToListAsync(ct));
            _db.Notifications.RemoveRange(notifsToDelete);
        }
        _db.NotificationPreferences.RemoveRange(await _db.NotificationPreferences.Where(np => tenantUserIds.Contains(np.UserId)).ToListAsync(ct));
        _db.PushSubscriptions.RemoveRange(await _db.PushSubscriptions.Where(ps => tenantUserIds.Contains(ps.UserId)).ToListAsync(ct));

        // Tenant Identity Users, UserProfiles, Sessions, Devices, Role Assignments & OTP Challenges
        var profilesToDelete = await _db.UserProfiles
            .Where(up => tenantUserIds.Contains(up.UserId))
            .ToListAsync(ct);
        var sessionsToDelete = await _db.UserSessions
            .Where(us => tenantUserIds.Contains(us.UserId))
            .ToListAsync(ct);
        var devicesToDelete = await _db.UserDevices
            .Where(ud => tenantUserIds.Contains(ud.UserId))
            .ToListAsync(ct);
        var roleAssignmentsToDelete = await _db.UserRoleAssignments
            .Where(ra => tenantUserIds.Contains(ra.UserId) ||
                         ra.Role == SystemRole.Tenant ||
                         ra.Role == SystemRole.ProspectiveTenant)
            .ToListAsync(ct);
        var otpChallengesToDelete = await _db.RegistrationOtpChallenges
            .Where(c => tenantEmails.Contains(c.Email.ToLower()))
            .ToListAsync(ct);

        _db.RegistrationOtpChallenges.RemoveRange(otpChallengesToDelete);
        _db.UserSessions.RemoveRange(sessionsToDelete);
        _db.UserDevices.RemoveRange(devicesToDelete);
        _db.UserRoleAssignments.RemoveRange(roleAssignmentsToDelete);
        _db.UserProfiles.RemoveRange(profilesToDelete);
        _db.Users.RemoveRange(tenantUsersToDelete);

        // 4. Mark all non-deleted Landlord apartment Units back to Vacant since 0 tenancies remain
        var nowDate = DateTime.UtcNow.Date;
        var unitsToFree = await _db.Units.Where(u => !u.IsDeleted && !u.IsMarkedVacant).ToListAsync(ct);
        foreach (var u in unitsToFree)
        {
            u.IsMarkedVacant = true;
            u.VacantDateUtc ??= nowDate;
            u.IsAvailableForListing = true;
        }

        _audit.EnqueueAudit(
            "Platform.PurgedTenanciesAndTenants",
            "System",
            "AllTenanciesAndTenants",
            null,
            _currentUser.UserId,
            new
            {
                summary = $"Purged {tenanciesToDelete.Count} tenancies, {tenantsToDelete.Count} tenant records, {tenantUsersToDelete.Count} tenant user logins, {profilesToDelete.Count} user profiles, {agreements.Count} agreements, {tenancyDocs.Count} tenancy documents, and {storedFilesToDelete.Count} stored files."
            });

        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            DeletedTenancies = tenanciesToDelete.Count,
            DeletedTenants = tenantsToDelete.Count,
            DeletedTenantInvitations = invitesToDelete.Count,
            DeletedTenantUsers = tenantUsersToDelete.Count,
            DeletedTenantUserProfiles = profilesToDelete.Count,
            DeletedAgreements = agreements.Count,
            DeletedAgreementVersions = agrVersions.Count,
            DeletedTenancyDocuments = tenancyDocs.Count,
            DeletedMaintenanceRequests = mntRequests.Count,
            DeletedStoredFiles = storedFilesToDelete.Count,
            DeletedGcsObjects = gcsObjectsDeleted,
            ResetVacantUnits = unitsToFree.Count,
            RemainingTenancies = await _db.Tenancies.CountAsync(ct),
            RemainingTenants = await _db.Tenants.CountAsync(ct),
            RemainingAgreements = await _db.Agreements.CountAsync(ct),
            RemainingTenancyDocuments = await _db.TenancyDocuments.CountAsync(ct)
        }, "Deleted all tenancies, tenants, tenant profiles, agreements, and tenant/tenancy documents from the system."));
    }
}
