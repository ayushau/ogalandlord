using Microsoft.EntityFrameworkCore;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Marketplace;
using OgaLandLord.Domain.Modules.Subscriptions;

namespace OgaLandLord.Api.Infrastructure;

public record ResolvedPackageEntitlementDto(
    Guid? PlanId,
    string PlanCode,
    string PlanName,
    string Audience,
    bool IsFreemium,
    decimal AnnualPrice,
    string BillingCycle,
    string Status,
    DateTime? ExpiresAtUtc,
    IReadOnlyList<string> EnabledFeatures,
    IReadOnlyDictionary<string, bool> FeatureFlags,
    PackageLimitsSnapshotDto Limits,
    PackageUsageSnapshotDto Usage);

public record PackageLimitsSnapshotDto(
    int MaxProperties,
    int MaxUnits,
    int MaxStaffAccounts,
    int MonthlyAiRequestsAllowance,
    int ActiveMarketplaceListingsAllowance,
    int StorageQuotaMb);

public record PackageUsageSnapshotDto(
    int UsedProperties,
    int UsedUnits,
    int UsedStaffAccounts,
    int UsedAiRequestsThisMonth,
    int UsedActiveMarketplaceListings);

/// <summary>
/// Centralises subscription package feature & quota resolution and server-side enforcement
/// for both Web Portal and Mobile App clients.
/// </summary>
public static class SubscriptionAccessGuard
{
    public static object MapPlanResponse(SubscriptionPlan p)
    {
        var features = SubscriptionFeatureCatalog.ParseFeatures(p.FeaturesJson, p.Audience, p.IsFreemium, p.Code);
        return new
        {
            p.Id,
            p.Name,
            p.Code,
            Audience = string.IsNullOrWhiteSpace(p.Audience) ? "Landlord" : p.Audience,
            p.IsFreemium,
            AnnualPrice = p.IsFreemium ? 0m : p.AnnualPrice,
            p.MonthlyPrice,
            p.Currency,
            p.Description,
            p.MaxProperties,
            p.MaxUnits,
            p.MaxStaffAccounts,
            p.MonthlyAiRequestsAllowance,
            p.ActiveMarketplaceListingsAllowance,
            p.StorageQuotaMb,
            ValidityDays = p.ValidityDays > 0 ? p.ValidityDays : (p.Audience == "Tenant" ? 30 : 365),
            IncludedActiveRequests = p.IncludedActiveRequests > 0 ? p.IncludedActiveRequests : 2,
            IncludesAdvancedReports = features.Contains(SubscriptionFeatureCatalog.AdvancedFinancialReports, StringComparer.OrdinalIgnoreCase) || p.IncludesAdvancedReports,
            EnabledFeatures = features,
            p.SortOrder,
            p.IsActive,
            p.UpdatedAtUtc
        };
    }

    public static async Task<ResolvedPackageEntitlementDto?> ResolveLandlordEntitlementAsync(
        IAppDbContext db,
        Guid orgId,
        CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        bool anyPlansSeeded = await db.SubscriptionPlans.AsNoTracking().AnyAsync(ct);
        var runtime = await db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var activeSub = await db.OrganisationSubscriptions.AsNoTracking()
            .Include(s => s.Plan)
            .Where(s => s.OrganisationId == orgId &&
                        (!isLiveMode || !s.IsTestEntitlement) &&
                        (s.Status == "Active" || s.Status == "Trial") &&
                        s.ExpiresAtUtc >= now &&
                        s.Plan != null &&
                        s.Plan.IsActive)
            .OrderByDescending(s => s.Plan!.AnnualPrice)
            .ThenByDescending(s => s.ExpiresAtUtc)
            .FirstOrDefaultAsync(ct);

        SubscriptionPlan? effectivePlan = activeSub?.Plan;

        if (effectivePlan is null && anyPlansSeeded)
        {
            // Fall back to Landlord Freemium package if configured and active
            effectivePlan = await db.SubscriptionPlans.AsNoTracking()
                .Where(p => p.IsActive && p.Audience == "Landlord" && p.IsFreemium)
                .OrderBy(p => p.SortOrder)
                .FirstOrDefaultAsync(ct)
                ?? await db.SubscriptionPlans.AsNoTracking()
                    .Where(p => p.IsActive && p.Audience == "Landlord")
                    .OrderBy(p => p.AnnualPrice)
                    .FirstOrDefaultAsync(ct);
        }

        var startOfMonth = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        int usedProps = await db.Properties.CountAsync(p => p.OrganisationId == orgId && !p.IsDeleted, ct);
        int usedUnits = await db.Units.CountAsync(u => u.OrganisationId == orgId && !u.IsDeleted, ct);
        int ownerAndStaffCount = await db.UserOrganisationMemberships.CountAsync(m => m.OrganisationId == orgId && m.IsActive, ct);
        int usedStaffSeats = Math.Max(0, ownerAndStaffCount - 1); // Owner does not consume delegated staff seat
        int usedListings = await db.PropertyListings.CountAsync(l => l.OrganisationId == orgId && l.Status == ListingStatus.Published, ct);
        int usedAi = await db.AIRequests.CountAsync(r => r.OrganisationId == orgId && r.CreatedAtUtc >= startOfMonth, ct);

        if (effectivePlan is null)
        {
            // Unseeded test harness fallback
            var allLandlord = SubscriptionFeatureCatalog.LandlordFullDefaults;
            return BuildDto(
                null, "UNSEEDED_DEFAULT", "Default Landlord Access", "Landlord", false, 0m, "Annual", "Active", null,
                allLandlord, "Landlord",
                new PackageLimitsSnapshotDto(100, 500, 25, 500, 100, 10240),
                new PackageUsageSnapshotDto(usedProps, usedUnits, usedStaffSeats, usedAi, usedListings));
        }

        var enabled = SubscriptionFeatureCatalog.ParseFeatures(
            effectivePlan.FeaturesJson,
            effectivePlan.Audience,
            effectivePlan.IsFreemium,
            effectivePlan.Code);

        return BuildDto(
            effectivePlan.Id,
            effectivePlan.Code,
            effectivePlan.Name,
            "Landlord",
            effectivePlan.IsFreemium,
            effectivePlan.IsFreemium ? 0m : effectivePlan.AnnualPrice,
            effectivePlan.IsFreemium ? "Free Forever" : "Annual",
            activeSub?.Status ?? (effectivePlan.IsFreemium ? "Freemium" : "Active"),
            activeSub?.ExpiresAtUtc,
            enabled,
            "Landlord",
            new PackageLimitsSnapshotDto(
                effectivePlan.MaxProperties,
                effectivePlan.MaxUnits,
                effectivePlan.MaxStaffAccounts,
                effectivePlan.MonthlyAiRequestsAllowance,
                effectivePlan.ActiveMarketplaceListingsAllowance,
                effectivePlan.StorageQuotaMb),
            new PackageUsageSnapshotDto(usedProps, usedUnits, usedStaffSeats, usedAi, usedListings));
    }

    public static async Task<ResolvedPackageEntitlementDto> ResolveTenantEntitlementAsync(
        IAppDbContext db,
        Guid userId,
        CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var runtime = await db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var wallet = await db.TenantAiCreditWallets.AsNoTracking()
            .FirstOrDefaultAsync(w => w.UserId == userId, ct);
        decimal effectiveCredits = wallet is null
            ? 0m
            : (isLiveMode
                ? (wallet.LiveBalanceCredits > 0m || wallet.TestBalanceCredits > 0m ? wallet.LiveBalanceCredits : wallet.BalanceCredits)
                : wallet.BalanceCredits);
        bool hasCredits = effectiveCredits > 0m;

        var startOfMonth = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        int usedAi = await db.AIRequests.CountAsync(
            r => r.UserId == userId && r.OrganisationId == null && r.CreatedAtUtc >= startOfMonth, ct);

        var enabledFeatures = hasCredits
            ? SubscriptionFeatureCatalog.TenantFullDefaults
            : SubscriptionFeatureCatalog.TenantFreemiumDefaults;

        return BuildDto(
            null,
            hasCredits ? "TENANT_AI_CREDITS" : "TENANT_PORTAL_FREE",
            hasCredits
                ? $"AI Credits Active ({effectiveCredits:N2} Credits)"
                : "Free Tenant Portal (Pay-As-You-Go AI Credits)",
            "Tenant",
            !hasCredits,
            0m,
            hasCredits ? "Pay-As-You-Go Credits" : "Free Portal",
            "Active",
            null,
            enabledFeatures,
            "Tenant",
            new PackageLimitsSnapshotDto(0, 0, 0, 100000, 0, 1024),
            new PackageUsageSnapshotDto(0, 0, 0, usedAi, 0));
    }

    public static async Task<ResolvedPackageEntitlementDto> RequireLandlordFeatureAsync(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        Guid orgId,
        string featureKey,
        CancellationToken ct = default)
    {
        var ent = await ResolveLandlordEntitlementAsync(db, orgId, ct)
                  ?? throw new InvalidOperationException("Unable to resolve landlord subscription package.");

        if (currentUser.IsPlatformAdmin)
            return ent;

        if (!ent.EnabledFeatures.Contains(featureKey, StringComparer.OrdinalIgnoreCase))
        {
            var def = SubscriptionFeatureCatalog.All.FirstOrDefault(f => f.Key.Equals(featureKey, StringComparison.OrdinalIgnoreCase));
            string featureLabel = def?.Label ?? featureKey;
            throw new InvalidOperationException(
                $"'{featureLabel}' is not enabled on your current package ({ent.PlanName}). Please upgrade your subscription package to use this feature.");
        }

        return ent;
    }

    public static async Task<ResolvedPackageEntitlementDto> RequireTenantFeatureAsync(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        Guid userId,
        string featureKey,
        CancellationToken ct = default)
    {
        var ent = await ResolveTenantEntitlementAsync(db, userId, ct);
        if (currentUser.IsPlatformAdmin)
            return ent;

        // If the user is also an active Landlord/Manager with marketplace access, allow listing search & rent checker
        if (!ent.EnabledFeatures.Contains(featureKey, StringComparer.OrdinalIgnoreCase))
        {
            bool hasOrgMembership = await db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.UserId == userId && m.IsActive, ct);
            if (hasOrgMembership && (featureKey == SubscriptionFeatureCatalog.TenantMarketplaceSearch ||
                                     featureKey == SubscriptionFeatureCatalog.TenantAiRentChecker))
            {
                return ent;
            }

            var def = SubscriptionFeatureCatalog.All.FirstOrDefault(f => f.Key.Equals(featureKey, StringComparison.OrdinalIgnoreCase));
            string featureLabel = def?.Label ?? featureKey;
            throw new InvalidOperationException(
                $"'{featureLabel}' is not included in your current tenant package ({ent.PlanName}). Activate the House-Hunting Add-On or upgrade your package to continue.");
        }

        return ent;
    }

    private static ResolvedPackageEntitlementDto BuildDto(
        Guid? planId,
        string code,
        string name,
        string audience,
        bool isFreemium,
        decimal annualPrice,
        string billingCycle,
        string status,
        DateTime? expiresAtUtc,
        IReadOnlyList<string> enabled,
        string catalogAudience,
        PackageLimitsSnapshotDto limits,
        PackageUsageSnapshotDto usage)
    {
        var flags = SubscriptionFeatureCatalog.All
            .Where(f => f.Audience.Equals(catalogAudience, StringComparison.OrdinalIgnoreCase))
            .ToDictionary(
                f => f.Key,
                f => enabled.Contains(f.Key, StringComparer.OrdinalIgnoreCase),
                StringComparer.OrdinalIgnoreCase);

        return new ResolvedPackageEntitlementDto(
            planId,
            code,
            name,
            audience,
            isFreemium,
            annualPrice,
            billingCycle,
            status,
            expiresAtUtc,
            enabled,
            flags,
            limits,
            usage);
    }
}
