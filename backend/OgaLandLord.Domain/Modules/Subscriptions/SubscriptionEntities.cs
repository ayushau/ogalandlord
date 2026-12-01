using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Subscriptions;

public class SubscriptionPlan : BaseEntity
{
    public string Name { get; set; } = string.Empty; // Landlord Freemium, Starter Landlord, Growth Portfolio, Enterprise Estate, Tenant Freemium, etc.
    public string Code { get; set; } = string.Empty;
    public string Audience { get; set; } = "Landlord"; // Landlord | Tenant
    public bool IsFreemium { get; set; }
    public string Description { get; set; } = string.Empty;
    public decimal MonthlyPrice { get; set; } // NUMERIC(18,2)
    public decimal AnnualPrice { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public int MaxProperties { get; set; } = 5;
    public int MaxUnits { get; set; } = 20;
    public int MaxStaffAccounts { get; set; } = 3;
    public int MonthlyAiRequestsAllowance { get; set; } = 100;
    public int ActiveMarketplaceListingsAllowance { get; set; } = 10;
    public int StorageQuotaMb { get; set; } = 2048;
    public int ValidityDays { get; set; } = 365;
    public int IncludedActiveRequests { get; set; } = 2;
    public bool IncludesAdvancedReports { get; set; }
    public string FeaturesJson { get; set; } = "[]";
    public int SortOrder { get; set; } = 10;
    public bool IsActive { get; set; } = true;
}

public class OrganisationSubscription : OrgScopedEntity
{
    public Guid SubscriptionPlanId { get; set; }
    public string BillingCycle { get; set; } = "Annual"; // Monthly, Annual
    public string Status { get; set; } = "Active"; // Trial, Active, PastDue, Expired, Cancelled
    public DateTime StartsAtUtc { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public bool AutoRenew { get; set; } = true;
    public bool IsTestEntitlement { get; set; }
    public Guid? SourcePaymentId { get; set; }

    public SubscriptionPlan? Plan { get; set; }
}

public class SubscriptionPurchase : OrgScopedEntity
{
    public Guid SubscriptionPlanId { get; set; }
    public Guid? PaymentId { get; set; }
    public string BillingCycle { get; set; } = "Annual";
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public string PaymentReference { get; set; } = string.Empty;
    public string ApplicationMode { get; set; } = "TEST"; // TEST | LIVE
    public string ActualProviderMode { get; set; } = "TEST"; // TEST | LIVE
    public string? FallbackReason { get; set; }
    public PaymentStatus Status { get; set; } = PaymentStatus.Verified;
}

public class SubscriptionEntitlement : OrgScopedEntity
{
    public Guid OrganisationSubscriptionId { get; set; }
    public int MaxProperties { get; set; }
    public int MaxUnits { get; set; }
    public int MaxStaffAccounts { get; set; }
    public int MonthlyAiAllowance { get; set; }
    public int UsedAiAllowanceCurrentMonth { get; set; }
    public bool IsActive { get; set; } = true;
}

public class BillingRecord : OrgScopedEntity
{
    public string InvoiceNumber { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "NGN";
    public string Description { get; set; } = string.Empty;
    public string Status { get; set; } = "Paid";
    public DateTime IssuedAtUtc { get; set; } = DateTime.UtcNow;
}
