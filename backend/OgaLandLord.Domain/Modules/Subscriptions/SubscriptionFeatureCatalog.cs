using System.Text.Json;

namespace OgaLandLord.Domain.Modules.Subscriptions;

public record SubscriptionFeatureDefinition(
    string Key,
    string Audience, // Landlord | Tenant
    string Label,
    string Description,
    string MobileModuleKey);

public static class SubscriptionFeatureCatalog
{
    // --- Landlord Package Feature Keys ---
    public const string PropertyManagement = "property_management";
    public const string RentOutTenancy = "rent_out_tenancy";
    public const string TenancyAgreements = "tenancy_agreements";
    public const string RentCollectionReceipts = "rent_collection_receipts";
    public const string RecurringUtilityBills = "recurring_utility_bills";
    public const string MaintenanceManagement = "maintenance_management";
    public const string TenantMessaging = "tenant_messaging";
    public const string EstateAnnouncements = "estate_announcements";
    public const string MarketplacePublishing = "marketplace_publishing";
    public const string LandlordAiAssistant = "landlord_ai_assistant";
    public const string TeamStaffAccounts = "team_staff_accounts";
    public const string AdvancedFinancialReports = "advanced_financial_reports";

    // --- Tenant Package Feature Keys ---
    public const string TenantTenancyDashboard = "tenant_tenancy_dashboard";
    public const string TenantRentPayments = "tenant_rent_payments";
    public const string TenantAgreementsPortal = "tenant_agreements_portal";
    public const string TenantMaintenanceRequests = "tenant_maintenance_requests";
    public const string TenantLandlordMessaging = "tenant_landlord_messaging";
    public const string TenantMarketplaceSearch = "tenant_marketplace_search";
    public const string TenantAiRentChecker = "tenant_ai_rent_checker";
    public const string TenantAiHouseHunting = "tenant_ai_house_hunting";

    public static readonly IReadOnlyList<SubscriptionFeatureDefinition> All = new List<SubscriptionFeatureDefinition>
    {
        // Landlord Features (12)
        new(PropertyManagement, "Landlord", "Property & Apartment Registry", "Register and manage properties, buildings, and apartments up to package limits.", "landlord.properties"),
        new(RentOutTenancy, "Landlord", "Rent Out Apartment & Tenancy Lifecycle", "Rent out free apartments, invite tenants, renew terms, and close tenancies.", "landlord.tenancies"),
        new(TenancyAgreements, "Landlord", "Tenancy Agreements Upload & Versioning", "Upload signed PDF/Word agreements or generate templates and track tenant confirmation.", "landlord.agreements"),
        new(RentCollectionReceipts, "Landlord", "Contracted Rent Roll & Lease Records", "Track agreed off-platform rent schedules, lease terms, and historical portfolio records.", "landlord.finance"),
        new(RecurringUtilityBills, "Landlord", "Recurring Utility & Service Bills", "Configure recurring apartment bills for Water, Security, Waste, Power, and Cleaning.", "landlord.bills"),
        new(MaintenanceManagement, "Landlord", "Photo-Backed Maintenance Workflow", "Receive tenant repair requests with photos, assign technicians, and resolve tickets.", "landlord.maintenance"),
        new(TenantMessaging, "Landlord", "Direct Tenant Messaging", "Real-time in-app chat with tenants across web and mobile.", "landlord.messages"),
        new(EstateAnnouncements, "Landlord", "Estate & Property Announcements", "Broadcast notices and alerts to apartments, buildings, or entire properties.", "landlord.announcements"),
        new(MarketplacePublishing, "Landlord", "Marketplace Listing & AI Benchmark", "Publish vacant apartments to the verified rental directory up to listing allowance.", "landlord.marketplace"),
        new(LandlordAiAssistant, "Landlord", "Landlord AI Portfolio Assistant", "Run conversational AI portfolio, arrears, vacancy, and yield tools up to monthly quota.", "landlord.ai"),
        new(TeamStaffAccounts, "Landlord", "Team & Staff Role Delegation", "Invite Property Managers, Finance Officers, and Maintenance Officers up to seat limit.", "landlord.team"),
        new(AdvancedFinancialReports, "Landlord", "Advanced Financial Analytics & CSV Export", "Access net operating income statements, revenue analytics, and CSV ledger exports.", "landlord.reports"),

        // Tenant Features (8)
        new(TenantTenancyDashboard, "Tenant", "Tenancy Dashboard & Lease Summary", "View ongoing and past tenancies, rent schedules, and apartment details.", "tenant.dashboard"),
        new(TenantRentPayments, "Tenant", "Lease Terms & Off-Platform Charges Summary", "View contracted rent, service charge, and caution deposit details settled directly with your landlord.", "tenant.payments"),
        new(TenantAgreementsPortal, "Tenant", "Tenancy Agreements Access & Sign-Off", "Download landlord-uploaded tenancy agreements and acknowledge lease versions.", "tenant.agreements"),
        new(TenantMaintenanceRequests, "Tenant", "Photo-Backed Repair Requests", "Report apartment maintenance issues with photo evidence and confirm completed repairs.", "tenant.maintenance"),
        new(TenantLandlordMessaging, "Tenant", "Landlord Messaging & Announcements", "Chat directly with landlords/managers and view property announcements.", "tenant.messages"),
        new(TenantMarketplaceSearch, "Tenant", "Nationwide Rental Directory Search", "Browse verified rental listings across all 37 Nigerian states and 774 LGAs.", "tenant.marketplace"),
        new(TenantAiRentChecker, "Tenant", "AI Fair-Rent Valuation & Price Checker", "View comparable neighbourhood rent medians and check external asking rents.", "tenant.rent_checker"),
        new(TenantAiHouseHunting, "Tenant", "Automated AI House-Hunting & Alerts", "Create natural-language search profiles, run automated multi-source discovery, and compare homes.", "tenant.house_hunting_ai")
    };

    public static IReadOnlyList<string> LandlordFreemiumDefaults => new[]
    {
        PropertyManagement,
        RentOutTenancy,
        TenancyAgreements,
        RentCollectionReceipts,
        MaintenanceManagement,
        TenantMessaging
    };

    public static IReadOnlyList<string> LandlordStarterDefaults => new[]
    {
        PropertyManagement,
        RentOutTenancy,
        TenancyAgreements,
        RentCollectionReceipts,
        RecurringUtilityBills,
        MaintenanceManagement,
        TenantMessaging,
        EstateAnnouncements,
        MarketplacePublishing,
        LandlordAiAssistant,
        TeamStaffAccounts
    };

    public static IReadOnlyList<string> LandlordFullDefaults => All
        .Where(f => f.Audience == "Landlord")
        .Select(f => f.Key)
        .ToList();

    public static IReadOnlyList<string> TenantFreemiumDefaults => new[]
    {
        TenantTenancyDashboard,
        TenantRentPayments,
        TenantAgreementsPortal,
        TenantMaintenanceRequests,
        TenantLandlordMessaging,
        TenantMarketplaceSearch,
        TenantAiRentChecker
    };

    public static IReadOnlyList<string> TenantFullDefaults => All
        .Where(f => f.Audience == "Tenant")
        .Select(f => f.Key)
        .ToList();

    public static List<string> ParseFeatures(string? json, string audience, bool isFreemium, string code)
    {
        if (!string.IsNullOrWhiteSpace(json))
        {
            try
            {
                var parsed = JsonSerializer.Deserialize<List<string>>(json);
                if (parsed is not null && parsed.Count > 0)
                    return parsed.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                if (parsed is not null && json.Trim() == "[]")
                    return new List<string>();
            }
            catch
            {
                // fall through to defaults
            }
        }

        if (string.Equals(audience, "Tenant", StringComparison.OrdinalIgnoreCase))
            return (isFreemium ? TenantFreemiumDefaults : TenantFullDefaults).ToList();

        if (isFreemium || code.Contains("FREE", StringComparison.OrdinalIgnoreCase))
            return LandlordFreemiumDefaults.ToList();
        if (code.Equals("STARTER", StringComparison.OrdinalIgnoreCase))
            return LandlordStarterDefaults.ToList();

        return LandlordFullDefaults.ToList();
    }

    public static string SerializeFeatures(IEnumerable<string>? features)
    {
        var validKeys = All.Select(f => f.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var clean = (features ?? Enumerable.Empty<string>())
            .Where(k => !string.IsNullOrWhiteSpace(k) && validKeys.Contains(k.Trim()))
            .Select(k => All.First(f => f.Key.Equals(k.Trim(), StringComparison.OrdinalIgnoreCase)).Key)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        return JsonSerializer.Serialize(clean);
    }
}
