using System.Text.Json.Serialization;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Lookups;

public class NigeriaState : BaseEntity
{
    public string Code { get; set; } = string.Empty; // e.g., LA, FC, RV, KN
    public string Name { get; set; } = string.Empty; // e.g., Lagos, FCT, Rivers, Kano
    public string CapitalCity { get; set; } = string.Empty;
    public string GeopoliticalZone { get; set; } = string.Empty; // South-West, North-Central, etc.
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;

    public ICollection<NigeriaLga> Lgas { get; set; } = new List<NigeriaLga>();
    public ICollection<NigeriaNeighbourhood> Neighbourhoods { get; set; } = new List<NigeriaNeighbourhood>();
}

public class NigeriaLga : BaseEntity
{
    public Guid StateId { get; set; }
    public string StateCode { get; set; } = string.Empty;
    public string StateName { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;

    [JsonIgnore]
    public NigeriaState? State { get; set; }
}

public class NigeriaNeighbourhood : BaseEntity
{
    public Guid StateId { get; set; }
    public string StateCode { get; set; } = string.Empty;
    public string StateName { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? CityOrAxis { get; set; }
    public string? SearchAliases { get; set; }
    public int SortOrder { get; set; } = 10;
    public bool IsSystemSeeded { get; set; }
    public bool IsActive { get; set; } = true;

    [JsonIgnore]
    public NigeriaState? State { get; set; }
}

public class LookupItem : BaseEntity
{
    /// <summary>
    /// Lookup group key, e.g.:
    /// PropertyType, PropertyCondition, FurnishingType, PropertySubtype,
    /// BillCategory, ChargeType, MaintenanceCategory, Amenity
    /// </summary>
    public string Category { get; set; } = string.Empty;

    /// <summary>
    /// Unique code within Category, e.g. FlatApartment, NewlyBuilt, Water
    /// </summary>
    public string Code { get; set; } = string.Empty;

    /// <summary>
    /// Human-friendly label shown in dropdowns and cards, e.g. "Block of Flats / Apartments"
    /// </summary>
    public string Label { get; set; } = string.Empty;

    public string? Description { get; set; }

    /// <summary>
    /// Maps custom admin-created entries cleanly to underlying domain enums where needed
    /// (e.g., "Other" for custom PropertyType, "Good" for custom PropertyCondition, "Unfurnished" for custom FurnishingType).
    /// </summary>
    public string? SystemEnumValue { get; set; }

    public int SortOrder { get; set; }
    public bool IsSystemSeeded { get; set; }
    public bool IsActive { get; set; } = true;
}

public class PlatformRuntimeSettings : BaseEntity
{
    /// <summary>
    /// "Development" / "TEST" or "Live" / "LIVE"
    /// </summary>
    public string EnvironmentMode { get; set; } = "Development";

    public bool IsLiveMode =>
        string.Equals(EnvironmentMode, "Live", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(EnvironmentMode, "LIVE", StringComparison.OrdinalIgnoreCase);

    public string ApplicationPaymentMode => IsLiveMode ? "LIVE" : "TEST";

    /// <summary>
    /// "Paystack" or "Flutterwave"
    /// </summary>
    public string ActivePaymentProvider { get; set; } = "Paystack";

    public string? PaystackTestPublicKey { get; set; }
    public string? PaystackTestSecretKey { get; set; }
    public string? PaystackLivePublicKey { get; set; }
    public string? PaystackLiveSecretKey { get; set; }

    public string? FlutterwaveTestPublicKey { get; set; }
    public string? FlutterwaveTestSecretKey { get; set; }
    public string? FlutterwaveTestWebhookHash { get; set; }
    public string? FlutterwaveLivePublicKey { get; set; }
    public string? FlutterwaveLiveSecretKey { get; set; }
    public string? FlutterwaveLiveWebhookHash { get; set; }

    /// <summary>
    /// Explicitly controlled testing policy: when true AND ApplicationPaymentMode == "TEST",
    /// verified TEST transactions may activate isolated TEST-marked entitlements for acceptance testing.
    /// A TEST payment NEVER grants a paid LIVE entitlement in LIVE mode.
    /// </summary>
    public bool AllowTestPaymentEntitlements { get; set; } = true;

    public string? PaymentCallbackUrl { get; set; } = "http://127.0.0.1:5173/payment-callback";

    /// <summary>
    /// Admin-configured Google Play Store &amp; Apple App Store installation links included in all platform emails.
    /// </summary>
    public string GooglePlayStoreUrl { get; set; } = "https://play.google.com/store/apps/details?id=ng.ogalandlord.app";
    public string AppleAppStoreUrl { get; set; } = "https://apps.apple.com/app/ogalandlord/id6730000000";

    /// <summary>
    /// Admin-persisted platform LLM provider ("OpenAI" or "Ollama").
    /// </summary>
    public string ActiveAiProvider { get; set; } = "OpenAI";

    /// <summary>
    /// Admin-persisted active LLM model name (e.g. "gpt-4o-mini", "gpt-5-nano", "gpt-4o", "qwen3:8b").
    /// </summary>
    public string ActiveAiModel { get; set; } = "gpt-4o-mini";

    /// <summary>
    /// Dedicated LLM provider &amp; model for the Landlord Portfolio AI Assistant (defaults to OpenAI gpt-5-nano).
    /// </summary>
    public string LandlordAiProvider { get; set; } = "OpenAI";
    public string LandlordAiModel { get; set; } = "gpt-5-nano";

    /// <summary>
    /// Daily USD to NGN exchange rate sourced from OANDA and used across AI token cost calculations &amp; reports.
    /// </summary>
    public decimal UsdToNgnExchangeRate { get; set; } = 1600.00m;

    /// <summary>
    /// Exchange rate provider source (defaults to "OANDA").
    /// </summary>
    public string ExchangeRateSource { get; set; } = "OANDA";

    public decimal? OandaDailyBid { get; set; }
    public decimal? OandaDailyAsk { get; set; }
    public string? OandaRateDate { get; set; }
    public DateTime? ExchangeRateLastSyncedAtUtc { get; set; }

    /// <summary>
    /// Admin-configured Naira charge per 1 AI Credit for Tenants.
    /// 1 Credit = 1,000 Input Tokens OR 250 Output Tokens (4:1 output-to-input token weight).
    /// </summary>
    public decimal TenantPricePerCreditNgn { get; set; } = 50.00m;

    /// <summary>
    /// Minimum number of AI credits a Tenant can buy in a single checkout.
    /// </summary>
    public decimal TenantMinCreditPurchase { get; set; } = 10.00m;

    /// <summary>
    /// Provider profit margin (%) applied to total provider spend (NGN) on every Tenant AI request.
    /// Example: ₦1.00 provider spend at 500% margin charges ₦5.00 and deducts 5.00 / TenantPricePerCreditNgn credits.
    /// </summary>
    public decimal TenantAiProfitMarginPercent { get; set; } = 500.00m;

    public string ActiveLlmSelectionKey =>
        string.Equals(ActiveAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase)
            ? $"ollama:{(string.IsNullOrWhiteSpace(ActiveAiModel) ? "qwen3:8b" : ActiveAiModel.Trim())}"
            : $"openai:{(string.IsNullOrWhiteSpace(ActiveAiModel) ? "gpt-4o-mini" : ActiveAiModel.Trim())}";

    public string LandlordLlmSelectionKey =>
        string.Equals(LandlordAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase)
            ? $"ollama:{(string.IsNullOrWhiteSpace(LandlordAiModel) ? "qwen3:8b" : LandlordAiModel.Trim())}"
            : $"openai:{(string.IsNullOrWhiteSpace(LandlordAiModel) ? "gpt-5-nano" : LandlordAiModel.Trim())}";

    /// <summary>
    /// JSON-serialised Platform Brand &amp; Design Theme configuration (logo setup, colours, brand name, tagline).
    /// Null means the built-in Oga-Landlord default Executive Forest design theme is active across Web, Admin, and Mobile.
    /// </summary>
    public string? BrandSettingsJson { get; set; }

    public Guid? UpdatedByUserId { get; set; }
}
