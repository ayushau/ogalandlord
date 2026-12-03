using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Lookups;
using OgaLandLord.Infrastructure.Secrets;
using OgaLandLord.Infrastructure.Services;

namespace OgaLandLord.Api.Controllers;

[ApiController]
[Route("api/v1")]
public class LookupsAndLocationsController : ControllerBase
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly IAuditService _audit;
    private readonly IDistributedCache? _cache;
    private readonly ISecretVaultService? _secretVault;
    private readonly IConfiguration _config;

    private static readonly IReadOnlyList<(string Key, string Title, string Description)> SupportedCategories = new[]
    {
        ("PropertyType", "Property & Apartment Types", "Types selectable when registering properties or adding apartments"),
        ("PropertyCondition", "Building & Apartment Conditions", "Structural and finishing condition grades for properties and apartments"),
        ("FurnishingType", "Furnishing Levels", "Furnishing classifications for apartments and listings"),
        ("PropertySubtype", "House-Hunting Subtypes", "Detailed architectural subtypes used in rental search filters"),
        ("BillCategory", "Recurring Utility Bill Categories", "Categories for recurring apartment utility and estate service bills"),
        ("ChargeType", "Tenancy & Onboarding Charges", "Standard move-in and administrative fee types"),
        ("MaintenanceCategory", "Maintenance Issue Categories", "Categories for tenant maintenance and repair requests"),
        ("Amenity", "Property & Estate Amenities", "Selectable facilities and infrastructure features"),
        ("HouseHuntingArea", "House-Hunting Neighbourhood Tokens", "DB-driven neighbourhood & estate search tokens (cached 2 hours)"),
        ("HouseHuntingPropertyToken", "House-Hunting Property Type Tokens", "DB-driven NL property-type keyword mappings (cached 2 hours)"),
        ("HouseHuntingSubtypeToken", "House-Hunting Subtype Tokens", "DB-driven NL subtype keyword mappings (cached 2 hours)"),
        ("HouseHuntingFeatureToken", "House-Hunting Amenity & Rule Tokens", "DB-driven NL requirement, budget & unit tokens (cached 2 hours)")
    };

    public LookupsAndLocationsController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        IAuditService audit,
        IDistributedCache? cache = null,
        ISecretVaultService? secretVault = null,
        IConfiguration? configuration = null)
    {
        _db = db;
        _currentUser = currentUser;
        _audit = audit;
        _cache = cache;
        _secretVault = secretVault;
        _config = configuration ?? new ConfigurationBuilder().Build();
    }

    public const string BootstrapLookupCacheKey = "lookups:bootstrap:v2";
    private static readonly TimeSpan BootstrapCacheDuration = TimeSpan.FromHours(2);
    private static readonly TimeSpan RuntimeSettingsCacheDuration = TimeSpan.FromMinutes(2);
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (string Json, DateTimeOffset ExpiresAt)> LocalBootstrapFallbackCache = new();
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (PlatformRuntimeSettings Settings, DateTimeOffset ExpiresAt)> LocalRuntimeSettingsCache = new();

    public static void InvalidateRuntimeSettingsCache() => LocalRuntimeSettingsCache.Clear();

    public static async Task InvalidateLookupBootstrapCacheAsync(IDistributedCache? cache, CancellationToken ct = default)
    {
        LocalBootstrapFallbackCache.Clear();
        if (cache is not null)
        {
            try
            {
                await cache.RemoveAsync(BootstrapLookupCacheKey, ct);
            }
            catch
            {
                // Ignore transient Redis disconnect during eviction
            }
        }
    }
    private void RequireAdmin()
    {
        if (!_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Platform Administrator permissions required.");
    }

    // =========================================================================
    // PUBLIC & ADMIN PLATFORM ENVIRONMENT MODE (DEVELOPMENT vs LIVE)
    // =========================================================================

    [AllowAnonymous]
    [HttpGet("system/runtime-mode")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetPublicRuntimeMode(CancellationToken ct)
    {
        var settings = await GetOrSeedRuntimeSettingsAsync(ct);
        bool isLive = settings.IsLiveMode;
        var resolver = new PaymentEnvironmentResolver(_config, _secretVault);
        var pskEnv = resolver.Resolve("Paystack", settings).PublicSummary;
        var activeEnv = pskEnv;

        return Ok(new ApiEnvelope<object>(true, new
        {
            EnvironmentMode = isLive ? "Live" : "Development",
            ApplicationPaymentMode = settings.ApplicationPaymentMode, // "TEST" | "LIVE"
            IsLiveMode = isLive,
            DemoLoginsEnabled = !isLive,
            DemoFeaturesEnabled = !isLive,
            PaymentMode = "HostedGateway",
            ActivePaymentProvider = "Paystack",
            ActualProviderMode = activeEnv.ActualProviderMode,
            IsFallbackToTest = activeEnv.IsFallbackToTest,
            FallbackReason = activeEnv.FallbackReason,
            PaystackActualMode = pskEnv.ActualProviderMode,
            PaystackPublicKey = pskEnv.ResolvedPublicKey,
            LivePaymentKeysConfigured = activeEnv.HasLiveCredentials,
            PaymentCallbackUrl = settings.PaymentCallbackUrl,
            GooglePlayStoreUrl = settings.GooglePlayStoreUrl,
            AppleAppStoreUrl = settings.AppleAppStoreUrl
        }));
    }

    // =========================================================================
    // PLATFORM BRAND & DESIGN THEME (DEFAULT EXECUTIVE FOREST + ADMIN SETUP)
    // =========================================================================

    private static readonly System.Text.RegularExpressions.Regex HexColorRx =
        new("^#[0-9A-Fa-f]{6}$", System.Text.RegularExpressions.RegexOptions.Compiled);

    public sealed record PlatformBrandThemeDto(
        string ThemeName,
        string BrandName,
        string Tagline,
        string LogoMode, // "default-web-logo" | "custom"
        string? CustomLogoUrl,
        string PrimaryColor,       // Forest Green #123D32
        string SecondaryColor,     // Emerald Green #16845B
        string DeepAccentColor,    // Deep Green #075B3D
        string LightMintColor,     // Light Mint #D9F2E4
        string MintAccentColor,    // Mint Accent #6EE7B7
        string BackgroundColor,    // Warm Ivory #F6F7F3
        string SurfaceColor,       // Pure White #FFFFFF
        string AccentGoldColor,    // Muted Gold #D9A441
        string TextPrimaryColor,   // Charcoal #17211D
        string TextSecondaryColor, // Slate Grey #65716B
        bool IsDefault,
        DateTime? UpdatedAtUtc);

    public sealed record UpdateBrandThemeRequest(
        string? ThemeName,
        string? BrandName,
        string? Tagline,
        string? LogoMode,
        string? CustomLogoUrl,
        string? PrimaryColor,
        string? SecondaryColor,
        string? DeepAccentColor,
        string? LightMintColor,
        string? MintAccentColor,
        string? BackgroundColor,
        string? SurfaceColor,
        string? AccentGoldColor,
        string? TextPrimaryColor,
        string? TextSecondaryColor);

    private static PlatformBrandThemeDto DefaultBrandTheme(DateTime? updatedAtUtc = null) => new(
        ThemeName: "Oga-Landlord Executive Forest (Default)",
        BrandName: "Oga-Landlord",
        Tagline: "Smarter Property Decisions. Better Rental Experiences.",
        LogoMode: "default-web-logo",
        CustomLogoUrl: null,
        PrimaryColor: "#123D32",
        SecondaryColor: "#16845B",
        DeepAccentColor: "#075B3D",
        LightMintColor: "#D9F2E4",
        MintAccentColor: "#6EE7B7",
        BackgroundColor: "#F6F7F3",
        SurfaceColor: "#FFFFFF",
        AccentGoldColor: "#D9A441",
        TextPrimaryColor: "#17211D",
        TextSecondaryColor: "#65716B",
        IsDefault: true,
        UpdatedAtUtc: updatedAtUtc);

    private static string ValidHex(string? candidate, string fallback) =>
        !string.IsNullOrWhiteSpace(candidate) && HexColorRx.IsMatch(candidate.Trim())
            ? candidate.Trim().ToUpperInvariant()
            : fallback;

    private static PlatformBrandThemeDto ParseBrandTheme(PlatformRuntimeSettings settings)
    {
        var def = DefaultBrandTheme(settings.UpdatedAtUtc);
        if (string.IsNullOrWhiteSpace(settings.BrandSettingsJson))
            return def;

        try
        {
            var stored = System.Text.Json.JsonSerializer.Deserialize<PlatformBrandThemeDto>(
                settings.BrandSettingsJson,
                new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (stored is null) return def;
            var rawBrandName = string.IsNullOrWhiteSpace(stored.BrandName) ? def.BrandName : stored.BrandName.Trim();
            if (string.Equals(rawBrandName, "OgaLandLord", StringComparison.OrdinalIgnoreCase))
                rawBrandName = "Oga-Landlord";
            return new PlatformBrandThemeDto(
                ThemeName: string.IsNullOrWhiteSpace(stored.ThemeName) ? def.ThemeName : stored.ThemeName.Trim().Replace("OgaLandLord", "Oga-Landlord", StringComparison.OrdinalIgnoreCase),
                BrandName: rawBrandName,
                Tagline: string.IsNullOrWhiteSpace(stored.Tagline) ? def.Tagline : stored.Tagline.Trim(),
                LogoMode: string.Equals(stored.LogoMode, "custom", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(stored.CustomLogoUrl)
                    ? "custom"
                    : "default-web-logo",
                CustomLogoUrl: string.IsNullOrWhiteSpace(stored.CustomLogoUrl) ? null : stored.CustomLogoUrl.Trim(),
                PrimaryColor: ValidHex(stored.PrimaryColor, def.PrimaryColor),
                SecondaryColor: ValidHex(stored.SecondaryColor, def.SecondaryColor),
                DeepAccentColor: ValidHex(stored.DeepAccentColor, def.DeepAccentColor),
                LightMintColor: ValidHex(stored.LightMintColor, def.LightMintColor),
                MintAccentColor: ValidHex(stored.MintAccentColor, def.MintAccentColor),
                BackgroundColor: ValidHex(stored.BackgroundColor, def.BackgroundColor),
                SurfaceColor: ValidHex(stored.SurfaceColor, def.SurfaceColor),
                AccentGoldColor: ValidHex(stored.AccentGoldColor, def.AccentGoldColor),
                TextPrimaryColor: ValidHex(stored.TextPrimaryColor, def.TextPrimaryColor),
                TextSecondaryColor: ValidHex(stored.TextSecondaryColor, def.TextSecondaryColor),
                IsDefault: false,
                UpdatedAtUtc: settings.UpdatedAtUtc);
        }
        catch
        {
            return def;
        }
    }

    [AllowAnonymous]
    [HttpGet("system/branding")]
    public async Task<ActionResult<ApiEnvelope<PlatformBrandThemeDto>>> GetPublicBranding(CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";
        var settings = await GetOrSeedRuntimeSettingsAsync(ct);
        return Ok(new ApiEnvelope<PlatformBrandThemeDto>(true, ParseBrandTheme(settings)));
    }

    [Authorize]
    [HttpGet("admin/branding")]
    public async Task<ActionResult<ApiEnvelope<PlatformBrandThemeDto>>> GetAdminBranding(CancellationToken ct)
    {
        RequireAdmin();
        Response.Headers.CacheControl = "no-store, no-cache, must-revalidate";
        var settings = await GetOrSeedRuntimeSettingsAsync(ct);
        return Ok(new ApiEnvelope<PlatformBrandThemeDto>(true, ParseBrandTheme(settings)));
    }

    [Authorize]
    [HttpPut("admin/branding")]
    public async Task<ActionResult<ApiEnvelope<PlatformBrandThemeDto>>> UpdateAdminBranding(
        [FromBody] UpdateBrandThemeRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var settings = await GetOrSeedRuntimeSettingsAsync(ct, asTracking: true);
        var cur = ParseBrandTheme(settings);

        string? logoUrl = req.CustomLogoUrl is null ? cur.CustomLogoUrl : (string.IsNullOrWhiteSpace(req.CustomLogoUrl) ? null : req.CustomLogoUrl.Trim());
        if (logoUrl is not null)
        {
            bool safeUrl = logoUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                           logoUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                           logoUrl.StartsWith("data:image/png;base64,", StringComparison.OrdinalIgnoreCase) ||
                           logoUrl.StartsWith("data:image/jpeg;base64,", StringComparison.OrdinalIgnoreCase) ||
                           logoUrl.StartsWith("data:image/webp;base64,", StringComparison.OrdinalIgnoreCase);
            if (!safeUrl || logoUrl.Length > 750_000)
                throw new InvalidOperationException("Logo must be a valid HTTPS URL or uploaded PNG/JPEG/WebP image under 500 KB.");
        }

        string logoMode = string.Equals(req.LogoMode, "custom", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(logoUrl)
            ? "custom"
            : "default-web-logo";

        var updated = new PlatformBrandThemeDto(
            ThemeName: string.IsNullOrWhiteSpace(req.ThemeName) ? cur.ThemeName : req.ThemeName.Trim()[..Math.Min(80, req.ThemeName.Trim().Length)],
            BrandName: string.IsNullOrWhiteSpace(req.BrandName) ? cur.BrandName : req.BrandName.Trim()[..Math.Min(60, req.BrandName.Trim().Length)],
            Tagline: string.IsNullOrWhiteSpace(req.Tagline) ? cur.Tagline : req.Tagline.Trim()[..Math.Min(160, req.Tagline.Trim().Length)],
            LogoMode: logoMode,
            CustomLogoUrl: logoUrl,
            PrimaryColor: ValidHex(req.PrimaryColor, cur.PrimaryColor),
            SecondaryColor: ValidHex(req.SecondaryColor, cur.SecondaryColor),
            DeepAccentColor: ValidHex(req.DeepAccentColor, cur.DeepAccentColor),
            LightMintColor: ValidHex(req.LightMintColor, cur.LightMintColor),
            MintAccentColor: ValidHex(req.MintAccentColor, cur.MintAccentColor),
            BackgroundColor: ValidHex(req.BackgroundColor, cur.BackgroundColor),
            SurfaceColor: ValidHex(req.SurfaceColor, cur.SurfaceColor),
            AccentGoldColor: ValidHex(req.AccentGoldColor, cur.AccentGoldColor),
            TextPrimaryColor: ValidHex(req.TextPrimaryColor, cur.TextPrimaryColor),
            TextSecondaryColor: ValidHex(req.TextSecondaryColor, cur.TextSecondaryColor),
            IsDefault: false,
            UpdatedAtUtc: DateTime.UtcNow);

        settings.BrandSettingsJson = System.Text.Json.JsonSerializer.Serialize(updated);
        settings.UpdatedByUserId = _currentUser.UserId;
        settings.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        InvalidateRuntimeSettingsCache();

        _audit.EnqueueAudit("BrandThemeUpdated", "PlatformRuntimeSettings", settings.Id.ToString(), null, _currentUser.UserId,
            new { updated.ThemeName, updated.BrandName, updated.LogoMode, updated.PrimaryColor, updated.SecondaryColor });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<PlatformBrandThemeDto>(true, updated, "Brand & design theme updated across Web, Admin, and Mobile."));
    }

    [Authorize]
    [HttpPost("admin/branding/upload-logo")]
    [RequestSizeLimit(1_048_576)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadBrandLogo(IFormFile file, CancellationToken ct)
    {
        RequireAdmin();
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("Please select a PNG, JPEG, or WebP logo file.");
        if (file.Length > 512 * 1024)
            throw new InvalidOperationException("Logo file must be 512 KB or smaller.");

        using var ms = new MemoryStream();
        await file.CopyToAsync(ms, ct);
        var bytes = ms.ToArray();

        string? mime = null;
        if (bytes.Length >= 8 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47)
            mime = "image/png";
        else if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
            mime = "image/jpeg";
        else if (bytes.Length >= 12 && bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 &&
                 bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50)
            mime = "image/webp";

        if (mime is null)
            throw new InvalidOperationException("Unsupported logo format. Please upload a PNG, JPEG, or WebP image.");

        string dataUrl = $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
        var settings = await GetOrSeedRuntimeSettingsAsync(ct, asTracking: true);
        var cur = ParseBrandTheme(settings);
        var updated = cur with { LogoMode = "custom", CustomLogoUrl = dataUrl, IsDefault = false, UpdatedAtUtc = DateTime.UtcNow };
        settings.BrandSettingsJson = System.Text.Json.JsonSerializer.Serialize(updated);
        settings.UpdatedByUserId = _currentUser.UserId;
        settings.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        InvalidateRuntimeSettingsCache();

        return Ok(new ApiEnvelope<object>(true, new { logoUrl = dataUrl, branding = updated }, "Custom brand logo uploaded and activated."));
    }

    [Authorize]
    [HttpPost("admin/branding/reset")]
    public async Task<ActionResult<ApiEnvelope<PlatformBrandThemeDto>>> ResetAdminBranding(CancellationToken ct)
    {
        RequireAdmin();
        var settings = await GetOrSeedRuntimeSettingsAsync(ct, asTracking: true);
        settings.BrandSettingsJson = null;
        settings.UpdatedByUserId = _currentUser.UserId;
        settings.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        InvalidateRuntimeSettingsCache();

        _audit.EnqueueAudit("BrandThemeReset", "PlatformRuntimeSettings", settings.Id.ToString(), null, _currentUser.UserId,
            new { ResetToDefault = true });
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<PlatformBrandThemeDto>(true, DefaultBrandTheme(settings.UpdatedAtUtc), "Brand & theme restored to Oga-Landlord Executive Forest default."));
    }

    [AllowAnonymous]
    [HttpGet("public/assets/android-mascot.png")]
    public IActionResult GetAndroidMascotPng()
    {
        Response.Headers.CacheControl = "public, max-age=604800, immutable";
        return File(OgaLandLord.Infrastructure.Services.SmtpTemplatedEmailService.AndroidMascotPngBytes, "image/png");
    }

    [AllowAnonymous]
    [HttpGet("public/assets/apple-logo.png")]
    public IActionResult GetAppleLogoPng()
    {
        Response.Headers.CacheControl = "public, max-age=604800, immutable";
        return File(OgaLandLord.Infrastructure.Services.SmtpTemplatedEmailService.AppleLogoPngBytes, "image/png");
    }

    [Authorize]
    [HttpGet("admin/secrets/status")]
    public async Task<ActionResult<ApiEnvelope<GoogleSecretManagerHealthDto>>> AdminGetSecretManagerStatus(CancellationToken ct)
    {
        RequireAdmin();
        if (_secretVault is null)
        {
            return Ok(new ApiEnvelope<GoogleSecretManagerHealthDto>(true, new GoogleSecretManagerHealthDto(
                Enabled: false,
                ProjectId: "oga-landlord-515908",
                ServiceAccountEmail: null,
                Connected: false,
                HasIamAccess: false,
                StatusMessage: "Secret vault service is not registered in this host.",
                RequiredIamRemediation: null,
                Secrets: Array.Empty<SecretItemStatusDto>())));
        }

        var health = await _secretVault.InspectHealthAsync(ct);
        return Ok(new ApiEnvelope<GoogleSecretManagerHealthDto>(true, health));
    }

    [Authorize]
    [HttpPost("admin/secrets/sync")]
    public async Task<ActionResult<ApiEnvelope<SecretMigrationResultDto>>> AdminSyncSecretsToGoogleSecretManager(CancellationToken ct)
    {
        RequireAdmin();
        if (_secretVault is null)
            throw new InvalidOperationException("Google Secret Manager vault service is not configured.");

        var result = await _secretVault.SyncLocalSecretsToGoogleSecretManagerAsync(scrubLocalDevelopmentFiles: true, ct);
        if (result.Succeeded)
        {
            _audit.EnqueueAudit(
                "Platform.SecretsSyncedToGoogleSecretManager",
                "GoogleSecretManager",
                result.ProjectId,
                null,
                _currentUser.UserId,
                new { summary = $"Synced {result.UploadedOrVerifiedCount} secret(s) to Google Secret Manager ({result.ProjectId})" });
            await _db.SaveChangesAsync(ct);
            InvalidateRuntimeSettingsCache();
        }

        return Ok(new ApiEnvelope<SecretMigrationResultDto>(result.Succeeded, result, result.Message));
    }

    [Authorize]
    [HttpGet("admin/runtime-settings")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminGetRuntimeSettings(CancellationToken ct)
    {
        RequireAdmin();
        var s = await GetOrSeedRuntimeSettingsAsync(ct);
        return Ok(new ApiEnvelope<object>(true, await MapAdminRuntimeDtoAsync(s, ct)));
    }

    [Authorize]
    [HttpPatch("admin/runtime-settings/mode")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminSwitchEnvironmentMode(
        [FromBody] SwitchEnvironmentModeRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var s = await GetOrSeedRuntimeSettingsAsync(ct, asTracking: true);
        string targetMode = string.Equals(req.EnvironmentMode?.Trim(), "Live", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(req.EnvironmentMode?.Trim(), "LIVE", StringComparison.OrdinalIgnoreCase)
            ? "Live"
            : "Development";

        s.EnvironmentMode = targetMode;
        s.UpdatedByUserId = _currentUser.UserId;

        _audit.EnqueueAudit("Platform.EnvironmentSwitched", nameof(PlatformRuntimeSettings), s.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Switched platform environment mode to {(targetMode == "Live" ? "LIVE" : "TEST")}" });
        await _db.SaveChangesAsync(ct);
        InvalidateRuntimeSettingsCache();

        var dto = await MapAdminRuntimeDtoAsync(s, ct);
        return Ok(new ApiEnvelope<object>(true, dto,
            targetMode == "Live"
                ? "Platform switched to LIVE payment mode. Demo logins are disabled; provider checkouts use LIVE keys (or safely fall back to TEST checkout with prominent warning if LIVE keys are missing)."
                : "Platform switched to TEST (Development) mode. Provider checkouts strictly use hosted TEST checkout."));
    }

    [Authorize]
    [HttpPut("admin/runtime-settings")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminUpdateRuntimeSettings(
        [FromBody] UpdateRuntimeSettingsRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        var s = await GetOrSeedRuntimeSettingsAsync(ct, asTracking: true);

        s.EnvironmentMode = string.Equals(req.EnvironmentMode?.Trim(), "Live", StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(req.EnvironmentMode?.Trim(), "LIVE", StringComparison.OrdinalIgnoreCase)
            ? "Live"
            : "Development";
        s.ActivePaymentProvider = "Paystack";

        // Validate cross-environment key hygiene before persisting
        if (!string.IsNullOrWhiteSpace(req.PaystackTestSecretKey) && req.PaystackTestSecretKey.Trim().StartsWith("sk_live_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Cannot save a LIVE Paystack secret key (sk_live_...) in the Paystack TEST Secret Key field.");
        if (!string.IsNullOrWhiteSpace(req.PaystackLiveSecretKey) && req.PaystackLiveSecretKey.Trim().StartsWith("sk_test_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Cannot save a TEST Paystack secret key (sk_test_...) in the Paystack LIVE Secret Key field.");
        if (!string.IsNullOrWhiteSpace(req.FlutterwaveTestSecretKey) &&
            req.FlutterwaveTestSecretKey.Trim().StartsWith("FLWSECK-", StringComparison.OrdinalIgnoreCase) &&
            !req.FlutterwaveTestSecretKey.Contains("TEST", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Cannot save a LIVE Flutterwave secret key in the Flutterwave TEST Secret Key field.");
        if (!string.IsNullOrWhiteSpace(req.FlutterwaveLiveSecretKey) &&
            (req.FlutterwaveLiveSecretKey.Trim().StartsWith("FLWSECK_TEST", StringComparison.OrdinalIgnoreCase) ||
             req.FlutterwaveLiveSecretKey.Contains("_TEST-", StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("Cannot save a TEST Flutterwave secret key in the Flutterwave LIVE Secret Key field.");

        if (req.PaystackTestPublicKey is not null)
            s.PaystackTestPublicKey = string.IsNullOrWhiteSpace(req.PaystackTestPublicKey) ? null : req.PaystackTestPublicKey.Trim();
        if (!string.IsNullOrWhiteSpace(req.PaystackTestSecretKey) && !req.PaystackTestSecretKey.Contains('•'))
            s.PaystackTestSecretKey = await VaultOrFallbackSecretAsync(GoogleSecretCatalog.PaystackSecretKey, req.PaystackTestSecretKey.Trim(), ct);

        if (req.PaystackLivePublicKey is not null)
            s.PaystackLivePublicKey = string.IsNullOrWhiteSpace(req.PaystackLivePublicKey) ? null : req.PaystackLivePublicKey.Trim();
        if (!string.IsNullOrWhiteSpace(req.PaystackLiveSecretKey) && !req.PaystackLiveSecretKey.Contains('•'))
            s.PaystackLiveSecretKey = await VaultOrFallbackSecretAsync(GoogleSecretCatalog.PaystackLiveSecretKey, req.PaystackLiveSecretKey.Trim(), ct);

        if (req.FlutterwaveTestPublicKey is not null)
            s.FlutterwaveTestPublicKey = string.IsNullOrWhiteSpace(req.FlutterwaveTestPublicKey) ? null : req.FlutterwaveTestPublicKey.Trim();
        if (!string.IsNullOrWhiteSpace(req.FlutterwaveTestSecretKey) && !req.FlutterwaveTestSecretKey.Contains('•'))
            s.FlutterwaveTestSecretKey = await VaultOrFallbackSecretAsync(GoogleSecretCatalog.FlutterwaveSecretKey, req.FlutterwaveTestSecretKey.Trim(), ct);
        if (!string.IsNullOrWhiteSpace(req.FlutterwaveTestWebhookHash) && !req.FlutterwaveTestWebhookHash.Contains('•'))
            s.FlutterwaveTestWebhookHash = await VaultOrFallbackSecretAsync(GoogleSecretCatalog.FlutterwaveWebhookHash, req.FlutterwaveTestWebhookHash.Trim(), ct);

        if (req.FlutterwaveLivePublicKey is not null)
            s.FlutterwaveLivePublicKey = string.IsNullOrWhiteSpace(req.FlutterwaveLivePublicKey) ? null : req.FlutterwaveLivePublicKey.Trim();
        if (!string.IsNullOrWhiteSpace(req.FlutterwaveLiveSecretKey) && !req.FlutterwaveLiveSecretKey.Contains('•'))
            s.FlutterwaveLiveSecretKey = await VaultOrFallbackSecretAsync(GoogleSecretCatalog.FlutterwaveLiveSecretKey, req.FlutterwaveLiveSecretKey.Trim(), ct);
        if (!string.IsNullOrWhiteSpace(req.FlutterwaveLiveWebhookHash) && !req.FlutterwaveLiveWebhookHash.Contains('•'))
            s.FlutterwaveLiveWebhookHash = await VaultOrFallbackSecretAsync(GoogleSecretCatalog.FlutterwaveLiveWebhookHash, req.FlutterwaveLiveWebhookHash.Trim(), ct);

        if (req.AllowTestPaymentEntitlements.HasValue)
            s.AllowTestPaymentEntitlements = req.AllowTestPaymentEntitlements.Value;

        if (!string.IsNullOrWhiteSpace(req.PaymentCallbackUrl))
            s.PaymentCallbackUrl = ValidateSafeAbsoluteHttpUrl(req.PaymentCallbackUrl, "Payment callback URL");

        if (!string.IsNullOrWhiteSpace(req.GooglePlayStoreUrl))
            s.GooglePlayStoreUrl = ValidateSafeAbsoluteHttpUrl(req.GooglePlayStoreUrl, "Google Play Store URL");

        if (!string.IsNullOrWhiteSpace(req.AppleAppStoreUrl))
            s.AppleAppStoreUrl = ValidateSafeAbsoluteHttpUrl(req.AppleAppStoreUrl, "Apple App Store URL");

        s.UpdatedByUserId = _currentUser.UserId;

        _audit.EnqueueAudit("Platform.RuntimeSettingsUpdated", nameof(PlatformRuntimeSettings), s.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Updated unified payment settings (Mode: {s.ApplicationPaymentMode}, Provider: {s.ActivePaymentProvider})" });
        await _db.SaveChangesAsync(ct);
        InvalidateRuntimeSettingsCache();

        var dto = await MapAdminRuntimeDtoAsync(s, ct);
        return Ok(new ApiEnvelope<object>(true, dto,
            $"Saved environment & unified payment gateway configuration (Application Mode: {s.ApplicationPaymentMode})."));
    }

    [Authorize]
    [HttpPut("admin/mobile-app-links")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminUpdateMobileAppLinks(
        [FromBody] UpdateMobileAppLinksRequest req,
        CancellationToken ct)
    {
        RequireAdmin();
        string safePlayUrl = ValidateSafeAbsoluteHttpUrl(req.GooglePlayStoreUrl, "Google Play Store URL");
        string safeAppleUrl = ValidateSafeAbsoluteHttpUrl(req.AppleAppStoreUrl, "Apple App Store URL");

        var s = await GetOrSeedRuntimeSettingsAsync(ct, asTracking: true);
        s.GooglePlayStoreUrl = safePlayUrl;
        s.AppleAppStoreUrl = safeAppleUrl;
        s.UpdatedByUserId = _currentUser.UserId;

        _audit.EnqueueAudit(
            "Platform.MobileAppLinksUpdated",
            nameof(PlatformRuntimeSettings),
            s.Id.ToString(),
            null,
            _currentUser.UserId,
            new { summary = "Updated Google Play Store and Apple App Store installation links for emails & portals" });

        await _db.SaveChangesAsync(ct);
        InvalidateRuntimeSettingsCache();

        var dto = await MapAdminRuntimeDtoAsync(s, ct);
        return Ok(new ApiEnvelope<object>(true, dto,
            "Saved Google Play Store and Apple App Store installation links. All outgoing emails now use these URLs."));
    }

    private static string ValidateSafeAbsoluteHttpUrl(string? rawUrl, string fieldLabel)
    {
        if (string.IsNullOrWhiteSpace(rawUrl))
            throw new InvalidOperationException($"Please provide a valid http(s) {fieldLabel}.");

        string trimmed = rawUrl.Trim();
        if (trimmed.IndexOfAny(['"', '\'', '<', '>', '\r', '\n']) >= 0 ||
            !Uri.TryCreate(trimmed, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new InvalidOperationException($"Please provide a valid http(s) {fieldLabel}.");
        }

        return uri.AbsoluteUri;
    }

    private async Task<PlatformRuntimeSettings> GetOrSeedRuntimeSettingsAsync(CancellationToken ct, bool asTracking = false)
    {
        bool isRelational = _db is not DbContext ef || ef.Database.IsRelational();
        if (!asTracking && isRelational && LocalRuntimeSettingsCache.TryGetValue("pg", out var cachedRt) && cachedRt.ExpiresAt > DateTimeOffset.UtcNow)
        {
            return cachedRt.Settings;
        }

        var query = asTracking ? _db.PlatformRuntimeSettings.AsQueryable() : _db.PlatformRuntimeSettings.AsNoTracking();
        var existing = await query.OrderByDescending(x => x.UpdatedAtUtc).FirstOrDefaultAsync(ct);
        if (existing is not null)
        {
            if (!asTracking && isRelational)
                LocalRuntimeSettingsCache["pg"] = (existing, DateTimeOffset.UtcNow.Add(RuntimeSettingsCacheDuration));
            return existing;
        }

        var seeded = new PlatformRuntimeSettings
        {
            EnvironmentMode = "Development",
            ActivePaymentProvider = "Paystack",
            PaymentCallbackUrl = "http://127.0.0.1:5173/payment-callback"
        };
        _db.PlatformRuntimeSettings.Add(seeded);
        await _db.SaveChangesAsync(ct);
        return seeded;
    }

    private async Task<string> VaultOrFallbackSecretAsync(string secretId, string rawSecret, CancellationToken ct)
    {
        if (_secretVault is { IsEnabled: true })
        {
            try
            {
                await _secretVault.SetSecretAsync(secretId, rawSecret, ct);
                return GoogleSecretManagerVaultService.BuildVaultReference(_secretVault.ProjectId, secretId, rawSecret);
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"[GoogleSecretManager] Failed to vault secret '{secretId}', falling back to database storage: {ex.Message}");
            }
        }

        return rawSecret;
    }

    private bool HasConfiguredLiveSecret(string? dbValueOrRef, string secretId)
    {
        if (GoogleSecretManagerVaultService.IsVaultReference(dbValueOrRef))
            return !string.IsNullOrWhiteSpace(_secretVault?.GetCachedOrConfiguredSecret(secretId));
        if (!string.IsNullOrWhiteSpace(dbValueOrRef))
            return true;
        return !string.IsNullOrWhiteSpace(_secretVault?.GetCachedOrConfiguredSecret(secretId));
    }

    private async Task<object> MapAdminRuntimeDtoAsync(PlatformRuntimeSettings s, CancellationToken ct)
    {
        string? ResolveMasked(string? dbValOrRef, string secretId, string cfgKey)
        {
            if (!string.IsNullOrWhiteSpace(dbValOrRef))
                return GoogleSecretManagerVaultService.MaskSecretPreview(dbValOrRef);
            var fromVault = _secretVault?.GetCachedOrConfiguredSecret(secretId, cfgKey) ?? _config[cfgKey];
            return !string.IsNullOrWhiteSpace(fromVault)
                ? GoogleSecretManagerVaultService.MaskSecretPreview(fromVault)
                : null;
        }

        var resolver = new PaymentEnvironmentResolver(_config, _secretVault);
        var pskEnv = resolver.Resolve("Paystack", s).PublicSummary;
        var selectedEnv = pskEnv;

        var recentGatewayVerifications = await _db.Payments.AsNoTracking()
            .Where(p => p.SourceType == PaymentSourceType.GatewayVerified &&
                        p.Status == PaymentStatus.Verified &&
                        p.VerifiedAtUtc != null)
            .OrderByDescending(p => p.VerifiedAtUtc)
            .Take(20)
            .Select(p => new
            {
                p.Provider,
                p.PaymentReference,
                p.ActualProviderMode,
                p.ApplicationMode,
                p.Amount,
                p.Currency,
                p.VerifiedAtUtc
            })
            .ToListAsync(ct);

        var lastOverall = recentGatewayVerifications.FirstOrDefault();
        var lastPaystack = recentGatewayVerifications.FirstOrDefault(x => string.Equals(x.Provider, "Paystack", StringComparison.OrdinalIgnoreCase));

        static object BuildProviderAdminCard(ResolvedPaymentEnvironment env, dynamic? lastVerified)
        {
            string configStatus = env.HasLiveCredentials && env.HasTestCredentials
                ? "Configured (TEST + LIVE)"
                : env.HasLiveCredentials
                    ? "LIVE Credentials Only"
                    : env.HasTestCredentials
                        ? "TEST Credentials Only"
                        : "Unconfigured";

            string health = !env.CanProceed
                ? "Blocked — Missing Credentials"
                : env.IsFallbackToTest
                    ? "Degraded — Falling Back to TEST"
                    : $"Ready ({env.ActualProviderMode} Hosted Checkout)";

            return new
            {
                env.Provider,
                ConfigurationStatus = configStatus,
                TestCredentialsAvailable = env.HasTestCredentials,
                LiveCredentialsAvailable = env.HasLiveCredentials,
                TestWebhookConfigured = env.HasTestWebhookSecret,
                LiveWebhookConfigured = env.HasLiveWebhookSecret,
                env.ApplicationMode,
                ActualEnvironmentSelected = env.ActualProviderMode,
                env.CanProceed,
                env.IsFallbackToTest,
                env.FallbackReason,
                env.ConfigurationError,
                HealthStatus = health,
                LastSuccessfulVerification = lastVerified
            };
        }

        bool anyFallbackInLive = s.IsLiveMode && pskEnv.IsFallbackToTest;
        string? fallbackWarning = null;
        if (anyFallbackInLive)
        {
            fallbackWarning =
                "WARNING: Application payment mode is LIVE, but Paystack LIVE credentials are missing. " +
                "Checkouts are automatically falling back to genuine Paystack TEST hosted checkout — no real money will be collected until LIVE credentials are configured.";
        }

        return new
        {
            s.Id,
            EnvironmentMode = s.IsLiveMode ? "Live" : "Development",
            ApplicationPaymentMode = s.ApplicationPaymentMode, // "TEST" | "LIVE"
            IsLiveMode = s.IsLiveMode,
            ActivePaymentProvider = "Paystack",
            ActualEnvironmentSelected = selectedEnv.ActualProviderMode,
            IsFallbackToTest = selectedEnv.IsFallbackToTest,
            FallbackReason = selectedEnv.FallbackReason,
            AnyProviderFallingBackToTest = anyFallbackInLive,
            FallbackWarningMessage = fallbackWarning,
            s.AllowTestPaymentEntitlements,
            SecretStorageBackend = _secretVault is { IsEnabled: true } ? "GoogleSecretManager" : "LocalConfiguration",
            SecretManagerProjectId = _secretVault?.ProjectId ?? "oga-landlord-515908",

            // Paystack Masked & Public Config (ZERO raw secrets!)
            PaystackTestPublicKey = s.PaystackTestPublicKey ?? _config["Payments:PaystackTestPublicKey"],
            HasPaystackTestSecretKey = pskEnv.HasTestCredentials,
            MaskedPaystackTestSecretKey = ResolveMasked(s.PaystackTestSecretKey, GoogleSecretCatalog.PaystackSecretKey, "Payments:PaystackSecretKey"),
            s.PaystackLivePublicKey,
            HasPaystackLiveSecretKey = pskEnv.HasLiveCredentials,
            MaskedPaystackLiveSecretKey = ResolveMasked(s.PaystackLiveSecretKey, GoogleSecretCatalog.PaystackLiveSecretKey, "Payments:PaystackLiveSecretKey"),

            // Structured Provider Status Card & Last Verification Telemetry
            PaystackStatus = BuildProviderAdminCard(pskEnv, lastPaystack),
            LastSuccessfulVerification = lastOverall,

            s.PaymentCallbackUrl,
            s.GooglePlayStoreUrl,
            s.AppleAppStoreUrl,
            s.UpdatedAtUtc
        };
    }

    // =========================================================================
    // PUBLIC / WORKSPACE READ ENDPOINTS (Property Forms, Filters & Onboarding)
    // =========================================================================

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("lookups/bootstrap")]
    public async Task<IActionResult> GetLookupBootstrap(CancellationToken ct)
    {
        string dbScopeKey = $"{BootstrapLookupCacheKey}:{(_db is DbContext ef && !ef.Database.IsRelational() ? _db.GetHashCode().ToString() : "pg")}";
        bool useSharedDistributedCache = _cache is not null && (_db is not DbContext efCheck || efCheck.Database.IsRelational());

        // L1 in-process fast-path check first (zero network/serialization overhead)
        if (LocalBootstrapFallbackCache.TryGetValue(dbScopeKey, out var l1Hit) && l1Hit.ExpiresAt > DateTimeOffset.UtcNow)
        {
            return Content(l1Hit.Json, "application/json; charset=utf-8");
        }

        if (useSharedDistributedCache)
        {
            try
            {
                string? cachedJson = await _cache!.GetStringAsync(BootstrapLookupCacheKey, ct);
                if (!string.IsNullOrWhiteSpace(cachedJson))
                {
                    LocalBootstrapFallbackCache[dbScopeKey] = (cachedJson, DateTimeOffset.UtcNow.AddMinutes(15));
                    return Content(cachedJson, "application/json; charset=utf-8");
                }
            }
            catch
            {
                // Fall back to DB if distributed cache is unreachable
            }
        }

        var states = await _db.NigeriaStates.AsNoTracking()
            .Where(s => s.IsActive)
            .OrderBy(s => s.Name)
            .ToListAsync(ct);

        var activeStateIds = states.Select(s => s.Id).ToHashSet();
        var lgas = await _db.NigeriaLgas.AsNoTracking()
            .Where(l => l.IsActive && activeStateIds.Contains(l.StateId))
            .OrderBy(l => l.Name)
            .ToListAsync(ct);

        var lgasByState = lgas
            .GroupBy(l => l.StateId)
            .ToDictionary(
                g => g.Key,
                g => g.Select(l => new { l.Id, l.Name, l.SortOrder }).ToList());

        var neighbourhoods = await _db.NigeriaNeighbourhoods.AsNoTracking()
            .Where(n => n.IsActive && activeStateIds.Contains(n.StateId))
            .OrderBy(n => n.SortOrder)
            .ThenBy(n => n.Name)
            .ToListAsync(ct);

        var neighbourhoodsByState = neighbourhoods
            .GroupBy(n => n.StateId)
            .ToDictionary(
                g => g.Key,
                g => g.Select(n => new { n.Id, n.Name, n.CityOrAxis, n.SortOrder }).ToList());

        var lookupItems = await _db.LookupItems.AsNoTracking()
            .Where(i => i.IsActive)
            .OrderBy(i => i.Category)
            .ThenBy(i => i.SortOrder)
            .ThenBy(i => i.Label)
            .ToListAsync(ct);

        var lookupsByCategory = lookupItems
            .GroupBy(i => i.Category)
            .ToDictionary(
                g => g.Key,
                g => g.Select(i => new
                {
                    i.Id,
                    i.Category,
                    i.Code,
                    i.Label,
                    i.Description,
                    SystemEnumValue = ResolveSystemEnumValue(i.Category, i.Code, i.SystemEnumValue),
                    i.SortOrder
                }).ToList());

        var statePayload = states.Select(s =>
        {
            var mappedLgas = lgasByState.TryGetValue(s.Id, out var list) ? list : new();
            var mappedNeighbourhoods = neighbourhoodsByState.TryGetValue(s.Id, out var nList) ? nList : new();
            return new
            {
                s.Id,
                s.Code,
                s.Name,
                s.CapitalCity,
                s.GeopoliticalZone,
                LgaCount = mappedLgas.Count,
                Lgas = mappedLgas,
                NeighbourhoodCount = mappedNeighbourhoods.Count,
                Neighbourhoods = mappedNeighbourhoods
            };
        }).ToList();

        var envelope = new ApiEnvelope<object>(true, new
        {
            TotalStates = states.Count,
            TotalLgas = lgas.Count,
            TotalNeighbourhoods = neighbourhoods.Count,
            States = statePayload,
            Lookups = lookupsByCategory
        });

        string serialized = System.Text.Json.JsonSerializer.Serialize(envelope, new System.Text.Json.JsonSerializerOptions
        {
            PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase
        });

        LocalBootstrapFallbackCache[dbScopeKey] = (serialized, DateTimeOffset.UtcNow.Add(BootstrapCacheDuration));
        if (useSharedDistributedCache)
        {
            try
            {
                await _cache!.SetStringAsync(
                    BootstrapLookupCacheKey,
                    serialized,
                    new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = BootstrapCacheDuration },
                    ct);
            }
            catch
            {
                // L1 cache already populated above
            }
        }

        return Content(serialized, "application/json; charset=utf-8");
    }

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("lookups/states")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetActiveStates([FromQuery] bool includeLgas = false, CancellationToken ct = default)
    {
        var states = await _db.NigeriaStates.AsNoTracking()
            .Where(s => s.IsActive)
            .OrderBy(s => s.Name)
            .ToListAsync(ct);

        if (!includeLgas)
        {
            var counts = await _db.NigeriaLgas.AsNoTracking()
                .Where(l => l.IsActive)
                .GroupBy(l => l.StateId)
                .Select(g => new { StateId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.StateId, x => x.Count, ct);

            return Ok(new ApiEnvelope<object>(true, states.Select(s => new
            {
                s.Id,
                s.Code,
                s.Name,
                s.CapitalCity,
                s.GeopoliticalZone,
                LgaCount = counts.GetValueOrDefault(s.Id, 0)
            })));
        }

        var lgas = await _db.NigeriaLgas.AsNoTracking()
            .Where(l => l.IsActive)
            .OrderBy(l => l.Name)
            .ToListAsync(ct);
        var map = lgas.GroupBy(l => l.StateId).ToDictionary(g => g.Key, g => g.Select(x => x.Name).ToList());

        return Ok(new ApiEnvelope<object>(true, states.Select(s => new
        {
            s.Id,
            s.Code,
            s.Name,
            s.CapitalCity,
            s.GeopoliticalZone,
            LgaCount = map.TryGetValue(s.Id, out var l) ? l.Count : 0,
            Lgas = map.TryGetValue(s.Id, out var list) ? list : new List<string>()
        })));
    }

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("lookups/states/{stateKey}/lgas")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetLgasForState(string stateKey, CancellationToken ct)
    {
        var trimmed = stateKey.Trim();
        NigeriaState? state = null;

        if (Guid.TryParse(trimmed, out var stateGuid))
        {
            state = await _db.NigeriaStates.AsNoTracking()
                .FirstOrDefaultAsync(s => s.Id == stateGuid && s.IsActive, ct);
        }

        state ??= await _db.NigeriaStates.AsNoTracking()
            .FirstOrDefaultAsync(s =>
                s.IsActive &&
                (s.Name.ToLower() == trimmed.ToLower() || s.Code.ToLower() == trimmed.ToLower()), ct);

        if (state is null)
            throw new KeyNotFoundException($"State '{trimmed}' was not found.");

        var lgas = await _db.NigeriaLgas.AsNoTracking()
            .Where(l => l.StateId == state.Id && l.IsActive)
            .OrderBy(l => l.Name)
            .Select(l => new { l.Id, l.Name, l.StateId, StateName = state.Name, StateCode = state.Code })
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            State = new { state.Id, state.Code, state.Name, state.CapitalCity, state.GeopoliticalZone },
            LgaCount = lgas.Count,
            Lgas = lgas
        }));
    }

    // =========================================================================
    // ADMIN PORTAL: SYSTEM LOOKUP TABLES SETUP
    // =========================================================================

    [Authorize]
    [HttpGet("admin/lookups")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminGetLookups(
        [FromQuery] string? category = null,
        [FromQuery] string? search = null,
        CancellationToken ct = default)
    {
        RequireAdmin();

        var allItems = await _db.LookupItems.AsNoTracking()
            .OrderBy(i => i.Category)
            .ThenBy(i => i.SortOrder)
            .ThenBy(i => i.Label)
            .ToListAsync(ct);

        var totalNbCount = await _db.NigeriaNeighbourhoods.AsNoTracking().CountAsync(ct);
        var activeNbCount = await _db.NigeriaNeighbourhoods.AsNoTracking().CountAsync(n => n.IsActive, ct);

        var categorySummaries = SupportedCategories.Select(c =>
        {
            if (c.Key.Equals("HouseHuntingArea", StringComparison.OrdinalIgnoreCase))
            {
                return new
                {
                    Category = c.Key,
                    c.Title,
                    Description = "State-mapped Nigerian neighbourhoods & estates for House-Hunting NL search (cached 2 hours)",
                    TotalCount = totalNbCount,
                    ActiveCount = activeNbCount
                };
            }

            var catItems = allItems.Where(x => x.Category.Equals(c.Key, StringComparison.OrdinalIgnoreCase)).ToList();
            return new
            {
                Category = c.Key,
                c.Title,
                c.Description,
                TotalCount = catItems.Count,
                ActiveCount = catItems.Count(x => x.IsActive)
            };
        }).ToList();

        // Include any extra custom categories added dynamically
        var knownKeys = SupportedCategories.Select(c => c.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var extra in allItems.Where(i => !knownKeys.Contains(i.Category)).GroupBy(i => i.Category))
        {
            categorySummaries.Add(new
            {
                Category = extra.Key,
                Title = extra.Key,
                Description = "Custom lookup category",
                TotalCount = extra.Count(),
                ActiveCount = extra.Count(x => x.IsActive)
            });
        }

        IEnumerable<LookupItem> filtered = allItems;
        if (!string.IsNullOrWhiteSpace(category))
            filtered = filtered.Where(i => i.Category.Equals(category.Trim(), StringComparison.OrdinalIgnoreCase));

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            filtered = filtered.Where(i =>
                i.Label.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                i.Code.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                (i.Description != null && i.Description.Contains(term, StringComparison.OrdinalIgnoreCase)));
        }

        var items = filtered.Select(i => new
        {
            i.Id,
            i.Category,
            i.Code,
            i.Label,
            i.Description,
            SystemEnumValue = ResolveSystemEnumValue(i.Category, i.Code, i.SystemEnumValue),
            i.SortOrder,
            i.IsSystemSeeded,
            i.IsActive,
            i.UpdatedAtUtc
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, new
        {
            Categories = categorySummaries,
            Items = items
        }));
    }

    [Authorize]
    [HttpPost("admin/lookups")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminCreateLookup([FromBody] UpsertLookupItemRequest req, CancellationToken ct)
    {
        RequireAdmin();

        if (string.IsNullOrWhiteSpace(req.Category) || string.IsNullOrWhiteSpace(req.Label))
            throw new InvalidOperationException("Category and display label are required.");

        string category = req.Category.Trim();
        string label = req.Label.Trim();
        string code = string.IsNullOrWhiteSpace(req.Code)
            ? GenerateSafeCode(label)
            : GenerateSafeCode(req.Code);

        bool exists = await _db.LookupItems.AnyAsync(
            i => i.Category.ToLower() == category.ToLower() && i.Code.ToLower() == code.ToLower(), ct);
        if (exists)
            throw new InvalidOperationException($"A lookup option with code '{code}' already exists in '{category}'.");

        var item = new LookupItem
        {
            Category = category,
            Code = code,
            Label = label,
            Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim(),
            SystemEnumValue = ResolveSystemEnumValue(category, code, req.SystemEnumValue),
            SortOrder = req.SortOrder,
            IsSystemSeeded = false,
            IsActive = req.IsActive
        };

        _db.LookupItems.Add(item);
        _audit.EnqueueAudit("LookupItem.Created", nameof(LookupItem), item.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Added '{item.Label}' to {item.Category} lookup table" });
        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, item, $"Added '{item.Label}' to {item.Category}."));
    }

    [Authorize]
    [HttpPut("admin/lookups/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminUpdateLookup(Guid id, [FromBody] UpsertLookupItemRequest req, CancellationToken ct)
    {
        RequireAdmin();

        var item = await _db.LookupItems.FirstOrDefaultAsync(i => i.Id == id, ct)
                   ?? throw new KeyNotFoundException("Lookup option not found.");

        if (string.IsNullOrWhiteSpace(req.Label))
            throw new InvalidOperationException("Display label is required.");

        item.Label = req.Label.Trim();
        item.Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim();
        item.SortOrder = req.SortOrder;
        item.IsActive = req.IsActive;

        if (!item.IsSystemSeeded && !string.IsNullOrWhiteSpace(req.Code))
        {
            string newCode = GenerateSafeCode(req.Code);
            bool dup = await _db.LookupItems.AnyAsync(
                i => i.Id != item.Id && i.Category.ToLower() == item.Category.ToLower() && i.Code.ToLower() == newCode.ToLower(), ct);
            if (dup)
                throw new InvalidOperationException($"Another option in '{item.Category}' already uses code '{newCode}'.");
            item.Code = newCode;
        }

        if (!item.IsSystemSeeded)
        {
            item.SystemEnumValue = ResolveSystemEnumValue(item.Category, item.Code, req.SystemEnumValue);
        }

        _audit.EnqueueAudit("LookupItem.Updated", nameof(LookupItem), item.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Updated lookup option '{item.Label}' ({item.Category})" });
        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, item, $"Updated '{item.Label}'."));
    }

    [Authorize]
    [HttpPatch("admin/lookups/{id:guid}/toggle")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminToggleLookup(Guid id, [FromBody] ToggleLookupActiveRequest? req, CancellationToken ct)
    {
        RequireAdmin();

        var item = await _db.LookupItems.FirstOrDefaultAsync(i => i.Id == id, ct)
                   ?? throw new KeyNotFoundException("Lookup option not found.");

        item.IsActive = req?.IsActive ?? !item.IsActive;
        _audit.EnqueueAudit(item.IsActive ? "LookupItem.Enabled" : "LookupItem.Disabled", nameof(LookupItem), item.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"{(item.IsActive ? "Enabled" : "Disabled")} lookup option '{item.Label}' ({item.Category})" });
        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, item, $"'{item.Label}' is now {(item.IsActive ? "active" : "disabled")}."));
    }

    // =========================================================================
    // ADMIN PORTAL: NIGERIAN STATES & MAPPED LGAs SETUP
    // =========================================================================

    [Authorize]
    [HttpGet("admin/locations/states")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminGetStates([FromQuery] string? search = null, CancellationToken ct = default)
    {
        RequireAdmin();

        var statesQuery = _db.NigeriaStates.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            statesQuery = statesQuery.Where(s =>
                s.Name.ToLower().Contains(term) ||
                s.Code.ToLower().Contains(term) ||
                s.CapitalCity.ToLower().Contains(term) ||
                s.GeopoliticalZone.ToLower().Contains(term));
        }

        var states = await statesQuery.OrderBy(s => s.Name).ToListAsync(ct);
        var lgaStats = await _db.NigeriaLgas.AsNoTracking()
            .GroupBy(l => l.StateId)
            .Select(g => new
            {
                StateId = g.Key,
                TotalLgas = g.Count(),
                ActiveLgas = g.Count(x => x.IsActive)
            })
            .ToDictionaryAsync(x => x.StateId, ct);

        var nbStats = await _db.NigeriaNeighbourhoods.AsNoTracking()
            .GroupBy(n => n.StateId)
            .Select(g => new
            {
                StateId = g.Key,
                TotalNeighbourhoods = g.Count(),
                ActiveNeighbourhoods = g.Count(x => x.IsActive)
            })
            .ToDictionaryAsync(x => x.StateId, ct);

        var items = states.Select(s =>
        {
            var st = lgaStats.GetValueOrDefault(s.Id);
            var nb = nbStats.GetValueOrDefault(s.Id);
            return new
            {
                s.Id,
                s.Code,
                s.Name,
                s.CapitalCity,
                s.GeopoliticalZone,
                s.SortOrder,
                s.IsActive,
                TotalLgas = st?.TotalLgas ?? 0,
                ActiveLgas = st?.ActiveLgas ?? 0,
                TotalNeighbourhoods = nb?.TotalNeighbourhoods ?? 0,
                ActiveNeighbourhoods = nb?.ActiveNeighbourhoods ?? 0
            };
        });

        return Ok(new ApiEnvelope<object>(true, items));
    }

    [Authorize]
    [HttpPost("admin/locations/states")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminCreateState([FromBody] UpsertNigeriaStateRequest req, CancellationToken ct)
    {
        RequireAdmin();

        if (string.IsNullOrWhiteSpace(req.Name) || string.IsNullOrWhiteSpace(req.Code))
            throw new InvalidOperationException("State name and code are required.");

        string name = req.Name.Trim();
        string code = req.Code.Trim().ToUpperInvariant();

        bool dup = await _db.NigeriaStates.AnyAsync(
            s => s.Name.ToLower() == name.ToLower() || s.Code.ToLower() == code.ToLower(), ct);
        if (dup)
            throw new InvalidOperationException($"State '{name}' ({code}) already exists.");

        var state = new NigeriaState
        {
            Name = name,
            Code = code,
            CapitalCity = req.CapitalCity.Trim(),
            GeopoliticalZone = req.GeopoliticalZone.Trim(),
            SortOrder = req.SortOrder,
            IsActive = req.IsActive
        };

        _db.NigeriaStates.Add(state);
        _audit.EnqueueAudit("NigeriaState.Created", nameof(NigeriaState), state.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Added state '{state.Name}' ({state.Code})" });
        await _db.SaveChangesAsync(ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, state, $"State '{state.Name}' added."));
    }

    [Authorize]
    [HttpPut("admin/locations/states/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminUpdateState(Guid id, [FromBody] UpsertNigeriaStateRequest req, CancellationToken ct)
    {
        RequireAdmin();

        var state = await _db.NigeriaStates.FirstOrDefaultAsync(s => s.Id == id, ct)
                    ?? throw new KeyNotFoundException("State not found.");

        state.Name = req.Name.Trim();
        state.Code = req.Code.Trim().ToUpperInvariant();
        state.CapitalCity = req.CapitalCity.Trim();
        state.GeopoliticalZone = req.GeopoliticalZone.Trim();
        state.SortOrder = req.SortOrder;
        state.IsActive = req.IsActive;

        var mappedLgas = await _db.NigeriaLgas.Where(l => l.StateId == state.Id).ToListAsync(ct);
        foreach (var l in mappedLgas)
        {
            l.StateName = state.Name;
            l.StateCode = state.Code;
        }

        var mappedNeighbourhoods = await _db.NigeriaNeighbourhoods.Where(n => n.StateId == state.Id).ToListAsync(ct);
        foreach (var n in mappedNeighbourhoods)
        {
            n.StateName = state.Name;
            n.StateCode = state.Code;
        }

        _audit.EnqueueAudit("NigeriaState.Updated", nameof(NigeriaState), state.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Updated state '{state.Name}' ({state.Code})" });
        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, state, $"State '{state.Name}' updated."));
    }

    [Authorize]
    [HttpPatch("admin/locations/states/{id:guid}/toggle")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminToggleState(Guid id, [FromBody] ToggleLookupActiveRequest? req, CancellationToken ct)
    {
        RequireAdmin();

        var state = await _db.NigeriaStates.FirstOrDefaultAsync(s => s.Id == id, ct)
                    ?? throw new KeyNotFoundException("State not found.");

        state.IsActive = req?.IsActive ?? !state.IsActive;
        _audit.EnqueueAudit(state.IsActive ? "NigeriaState.Enabled" : "NigeriaState.Disabled", nameof(NigeriaState), state.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"{(state.IsActive ? "Enabled" : "Disabled")} state '{state.Name}'" });
        await _db.SaveChangesAsync(ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, state, $"State '{state.Name}' is now {(state.IsActive ? "active" : "disabled")}."));
    }

    [Authorize]
    [HttpGet("admin/locations/lgas")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminGetLgas(
        [FromQuery] Guid? stateId = null,
        [FromQuery] string? state = null,
        [FromQuery] string? search = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 25,
        CancellationToken ct = default)
    {
        RequireAdmin();

        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 10, 1000);

        var query = _db.NigeriaLgas.AsNoTracking().AsQueryable();

        if (stateId.HasValue)
        {
            query = query.Where(l => l.StateId == stateId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(state))
        {
            var sTerm = state.Trim().ToLower();
            query = query.Where(l => l.StateName.ToLower() == sTerm || l.StateCode.ToLower() == sTerm);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(l => l.Name.ToLower().Contains(term) || l.StateName.ToLower().Contains(term));
        }

        int totalFiltered = await query.CountAsync(ct);
        int totalStates = await _db.NigeriaStates.CountAsync(ct);
        int totalLgas = await _db.NigeriaLgas.CountAsync(ct);

        var items = await query
            .OrderBy(l => l.StateName)
            .ThenBy(l => l.Name)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(l => new
            {
                l.Id,
                l.StateId,
                l.StateCode,
                l.StateName,
                l.Name,
                l.SortOrder,
                l.IsActive,
                l.UpdatedAtUtc
            })
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = totalFiltered,
            TotalPages = Math.Max(1, (int)Math.Ceiling(totalFiltered / (double)pageSize)),
            TotalStatesSeeded = totalStates,
            TotalLgasSeeded = totalLgas
        }));
    }

    [Authorize]
    [HttpPost("admin/locations/lgas")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminCreateLga([FromBody] UpsertNigeriaLgaRequest req, CancellationToken ct)
    {
        RequireAdmin();

        var state = await _db.NigeriaStates.AsNoTracking().FirstOrDefaultAsync(s => s.Id == req.StateId, ct)
                    ?? throw new KeyNotFoundException("Selected state was not found.");

        if (string.IsNullOrWhiteSpace(req.Name))
            throw new InvalidOperationException("LGA name is required.");

        string lgaName = req.Name.Trim();
        bool dup = await _db.NigeriaLgas.AnyAsync(
            l => l.StateId == state.Id && l.Name.ToLower() == lgaName.ToLower(), ct);
        if (dup)
            throw new InvalidOperationException($"LGA '{lgaName}' is already mapped under {state.Name}.");

        var lga = new NigeriaLga
        {
            StateId = state.Id,
            StateCode = state.Code,
            StateName = state.Name,
            Name = lgaName,
            SortOrder = req.SortOrder,
            IsActive = req.IsActive
        };

        _db.NigeriaLgas.Add(lga);
        _audit.EnqueueAudit("NigeriaLga.Created", nameof(NigeriaLga), lga.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Mapped LGA '{lga.Name}' under {state.Name}" });
        await _db.SaveChangesAsync(ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, lga, $"Added LGA '{lga.Name}' under {state.Name}."));
    }

    [Authorize]
    [HttpPut("admin/locations/lgas/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminUpdateLga(Guid id, [FromBody] UpsertNigeriaLgaRequest req, CancellationToken ct)
    {
        RequireAdmin();

        var lga = await _db.NigeriaLgas.FirstOrDefaultAsync(l => l.Id == id, ct)
                  ?? throw new KeyNotFoundException("LGA not found.");

        var state = await _db.NigeriaStates.AsNoTracking().FirstOrDefaultAsync(s => s.Id == req.StateId, ct)
                    ?? throw new KeyNotFoundException("Selected state was not found.");

        string newName = req.Name.Trim();
        bool dup = await _db.NigeriaLgas.AnyAsync(
            l => l.Id != lga.Id && l.StateId == state.Id && l.Name.ToLower() == newName.ToLower(), ct);
        if (dup)
            throw new InvalidOperationException($"LGA '{newName}' already exists under {state.Name}.");

        lga.StateId = state.Id;
        lga.StateCode = state.Code;
        lga.StateName = state.Name;
        lga.Name = newName;
        lga.SortOrder = req.SortOrder;
        lga.IsActive = req.IsActive;

        _audit.EnqueueAudit("NigeriaLga.Updated", nameof(NigeriaLga), lga.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"Updated LGA '{lga.Name}' ({state.Name})" });
        await _db.SaveChangesAsync(ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, lga, $"Updated LGA '{lga.Name}'."));
    }

    [Authorize]
    [HttpPatch("admin/locations/lgas/{id:guid}/toggle")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminToggleLga(Guid id, [FromBody] ToggleLookupActiveRequest? req, CancellationToken ct)
    {
        RequireAdmin();

        var lga = await _db.NigeriaLgas.FirstOrDefaultAsync(l => l.Id == id, ct)
                  ?? throw new KeyNotFoundException("LGA not found.");

        lga.IsActive = req?.IsActive ?? !lga.IsActive;
        _audit.EnqueueAudit(lga.IsActive ? "NigeriaLga.Enabled" : "NigeriaLga.Disabled", nameof(NigeriaLga), lga.Id.ToString(), null, _currentUser.UserId,
            new { summary = $"{(lga.IsActive ? "Enabled" : "Disabled")} LGA '{lga.Name}' ({lga.StateName})" });
        await _db.SaveChangesAsync(ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, lga, $"LGA '{lga.Name}' is now {(lga.IsActive ? "active" : "disabled")}."));
    }

    // =========================================================================
    // PUBLIC & ADMIN: STATE-MAPPED HOUSE-HUNTING NEIGHBOURHOOD TOKENS
    // =========================================================================

    [AllowAnonymous]
    [Microsoft.AspNetCore.OutputCaching.OutputCache(PolicyName = OgaLandLord.Api.Infrastructure.PublicCachePolicies.PublicReference)]
    [HttpGet("lookups/states/{stateKey}/neighbourhoods")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetNeighbourhoodsForState(string stateKey, CancellationToken ct)
    {
        var trimmed = stateKey.Trim();
        NigeriaState? state = null;

        if (Guid.TryParse(trimmed, out var stateGuid))
        {
            state = await _db.NigeriaStates.AsNoTracking()
                .FirstOrDefaultAsync(s => s.Id == stateGuid && s.IsActive, ct);
        }

        state ??= await _db.NigeriaStates.AsNoTracking()
            .FirstOrDefaultAsync(s =>
                s.IsActive &&
                (s.Name.ToLower() == trimmed.ToLower() || s.Code.ToLower() == trimmed.ToLower()), ct);

        if (state is null)
            throw new KeyNotFoundException($"State '{trimmed}' was not found.");

        var items = await _db.NigeriaNeighbourhoods.AsNoTracking()
            .Where(n => n.StateId == state.Id && n.IsActive)
            .OrderBy(n => n.SortOrder)
            .ThenBy(n => n.Name)
            .Select(n => new
            {
                n.Id,
                n.Name,
                n.CityOrAxis,
                n.StateId,
                StateName = state.Name,
                StateCode = state.Code
            })
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            State = new { state.Id, state.Code, state.Name, state.CapitalCity },
            NeighbourhoodCount = items.Count,
            Neighbourhoods = items
        }));
    }

    [Authorize]
    [HttpGet("admin/locations/neighbourhoods")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminGetNeighbourhoods(
        [FromQuery] Guid? stateId = null,
        [FromQuery] string? state = null,
        [FromQuery] string? search = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 2000,
        CancellationToken ct = default)
    {
        RequireAdmin();

        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 10, 5000);

        var query = _db.NigeriaNeighbourhoods.AsNoTracking().AsQueryable();

        if (stateId.HasValue)
        {
            query = query.Where(n => n.StateId == stateId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(state))
        {
            var sTerm = state.Trim().ToLower();
            query = query.Where(n => n.StateName.ToLower() == sTerm || n.StateCode.ToLower() == sTerm);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(n =>
                n.Name.ToLower().Contains(term) ||
                n.StateName.ToLower().Contains(term) ||
                (n.CityOrAxis != null && n.CityOrAxis.ToLower().Contains(term)) ||
                (n.SearchAliases != null && n.SearchAliases.ToLower().Contains(term)));
        }

        int totalFiltered = await query.CountAsync(ct);
        int totalAll = await _db.NigeriaNeighbourhoods.CountAsync(ct);

        var stateBreakdown = await _db.NigeriaNeighbourhoods.AsNoTracking()
            .GroupBy(n => new { n.StateId, n.StateCode, n.StateName })
            .Select(g => new
            {
                g.Key.StateId,
                g.Key.StateCode,
                g.Key.StateName,
                TotalCount = g.Count(),
                ActiveCount = g.Count(x => x.IsActive)
            })
            .OrderByDescending(x => x.TotalCount)
            .ThenBy(x => x.StateName)
            .ToListAsync(ct);

        var items = await query
            .OrderBy(n => n.StateName)
            .ThenBy(n => n.SortOrder)
            .ThenBy(n => n.Name)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(n => new
            {
                n.Id,
                n.StateId,
                n.StateCode,
                n.StateName,
                n.Name,
                n.CityOrAxis,
                n.SearchAliases,
                n.SortOrder,
                n.IsSystemSeeded,
                n.IsActive,
                n.UpdatedAtUtc
            })
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Items = items,
            Page = page,
            PageSize = pageSize,
            TotalCount = totalFiltered,
            TotalPages = Math.Max(1, (int)Math.Ceiling(totalFiltered / (double)pageSize)),
            TotalNeighbourhoodsSeeded = totalAll,
            StatesCovered = stateBreakdown.Count,
            StateBreakdown = stateBreakdown
        }));
    }

    [Authorize]
    [HttpPost("admin/locations/neighbourhoods")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminCreateNeighbourhoods(
        [FromBody] CreateNigeriaNeighbourhoodsRequest req,
        CancellationToken ct)
    {
        RequireAdmin();

        var state = await _db.NigeriaStates.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == req.StateId, ct)
            ?? throw new KeyNotFoundException("Selected state was not found.");

        if (string.IsNullOrWhiteSpace(req.NamesCsv))
            throw new InvalidOperationException("Please provide at least one neighbourhood name (comma-separated supported).");

        var parsedNames = req.NamesCsv
            .Split(new[] { ',', '\n', '\r', ';' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (parsedNames.Count == 0)
            throw new InvalidOperationException("No valid neighbourhood names were found in the input.");

        var existingInState = (await _db.NigeriaNeighbourhoods.AsNoTracking()
            .Where(n => n.StateId == state.Id)
            .Select(n => n.Name)
            .ToListAsync(ct))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        int baseSort = req.SortOrder > 0 ? req.SortOrder : existingInState.Count + 1;
        var created = new List<NigeriaNeighbourhood>();
        var skipped = new List<string>();

        foreach (var rawName in parsedNames)
        {
            string cleanName = rawName.Trim();
            if (!existingInState.Add(cleanName))
            {
                skipped.Add(cleanName);
                continue;
            }

            string aliases = parsedNames.Count == 1 && !string.IsNullOrWhiteSpace(req.SearchAliases)
                ? req.SearchAliases.Trim().ToLowerInvariant()
                : BuildDefaultNeighbourhoodAliases(cleanName);

            var entity = new NigeriaNeighbourhood
            {
                StateId = state.Id,
                StateCode = state.Code,
                StateName = state.Name,
                Name = cleanName,
                CityOrAxis = string.IsNullOrWhiteSpace(req.CityOrAxis) ? null : req.CityOrAxis.Trim(),
                SearchAliases = aliases,
                SortOrder = baseSort++,
                IsSystemSeeded = false,
                IsActive = req.IsActive
            };
            _db.NigeriaNeighbourhoods.Add(entity);
            created.Add(entity);
        }

        if (created.Count == 0)
        {
            throw new InvalidOperationException(
                $"Neighbourhood(s) already exist under {state.Name}: {string.Join(", ", skipped)}.");
        }

        _audit.EnqueueAudit(
            "NigeriaNeighbourhood.Created",
            nameof(NigeriaNeighbourhood),
            created[0].Id.ToString(),
            null,
            _currentUser.UserId,
            new
            {
                summary = $"Added {created.Count} neighbourhood(s) to {state.Name}: {string.Join(", ", created.Select(x => x.Name))}"
            });

        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        string msg = skipped.Count > 0
            ? $"Added {created.Count} neighbourhood(s) to {state.Name} ({skipped.Count} already existed and were skipped: {string.Join(", ", skipped)})."
            : $"Added {created.Count} neighbourhood(s) to {state.Name}: {string.Join(", ", created.Select(x => x.Name))}.";

        return Ok(new ApiEnvelope<object>(true, new
        {
            StateId = state.Id,
            StateName = state.Name,
            CreatedCount = created.Count,
            SkippedCount = skipped.Count,
            Created = created.Select(MapNeighbourhoodDto).ToList(),
            SkippedDuplicates = skipped
        }, msg));
    }

    [Authorize]
    [HttpPut("admin/locations/neighbourhoods/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminUpdateNeighbourhood(
        Guid id,
        [FromBody] UpdateNigeriaNeighbourhoodRequest req,
        CancellationToken ct)
    {
        RequireAdmin();

        var entity = await _db.NigeriaNeighbourhoods.FirstOrDefaultAsync(n => n.Id == id, ct)
                     ?? throw new KeyNotFoundException("Neighbourhood not found.");

        var state = await _db.NigeriaStates.AsNoTracking()
            .FirstOrDefaultAsync(s => s.Id == req.StateId, ct)
            ?? throw new KeyNotFoundException("Selected state was not found.");

        if (string.IsNullOrWhiteSpace(req.Name))
            throw new InvalidOperationException("Neighbourhood name is required.");

        string cleanName = req.Name.Trim();
        bool dup = await _db.NigeriaNeighbourhoods.AnyAsync(
            n => n.Id != entity.Id && n.StateId == state.Id && n.Name.ToLower() == cleanName.ToLower(), ct);
        if (dup)
            throw new InvalidOperationException($"Neighbourhood '{cleanName}' already exists under {state.Name}.");

        entity.StateId = state.Id;
        entity.StateCode = state.Code;
        entity.StateName = state.Name;
        entity.Name = cleanName;
        entity.CityOrAxis = string.IsNullOrWhiteSpace(req.CityOrAxis) ? null : req.CityOrAxis.Trim();
        entity.SearchAliases = string.IsNullOrWhiteSpace(req.SearchAliases)
            ? BuildDefaultNeighbourhoodAliases(cleanName)
            : req.SearchAliases.Trim().ToLowerInvariant();
        entity.SortOrder = req.SortOrder;
        entity.IsActive = req.IsActive;

        _audit.EnqueueAudit(
            "NigeriaNeighbourhood.Updated",
            nameof(NigeriaNeighbourhood),
            entity.Id.ToString(),
            null,
            _currentUser.UserId,
            new { summary = $"Updated neighbourhood '{entity.Name}' under {state.Name}" });

        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, MapNeighbourhoodDto(entity), $"Updated neighbourhood '{entity.Name}' ({state.Name})."));
    }

    [Authorize]
    [HttpDelete("admin/locations/neighbourhoods/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminDeleteNeighbourhood(Guid id, CancellationToken ct)
    {
        RequireAdmin();

        var entity = await _db.NigeriaNeighbourhoods.FirstOrDefaultAsync(n => n.Id == id, ct)
                     ?? throw new KeyNotFoundException("Neighbourhood not found.");

        string removedName = entity.Name;
        string stateName = entity.StateName;

        _db.NigeriaNeighbourhoods.Remove(entity);
        _audit.EnqueueAudit(
            "NigeriaNeighbourhood.Removed",
            nameof(NigeriaNeighbourhood),
            id.ToString(),
            null,
            _currentUser.UserId,
            new { summary = $"Removed neighbourhood '{removedName}' from {stateName}" });

        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, new { Id = id, Name = removedName, StateName = stateName },
            $"Removed neighbourhood '{removedName}' from {stateName}."));
    }

    [Authorize]
    [HttpPatch("admin/locations/neighbourhoods/{id:guid}/toggle")]
    public async Task<ActionResult<ApiEnvelope<object>>> AdminToggleNeighbourhood(
        Guid id,
        [FromBody] ToggleLookupActiveRequest? req,
        CancellationToken ct)
    {
        RequireAdmin();

        var entity = await _db.NigeriaNeighbourhoods.FirstOrDefaultAsync(n => n.Id == id, ct)
                     ?? throw new KeyNotFoundException("Neighbourhood not found.");

        entity.IsActive = req?.IsActive ?? !entity.IsActive;
        _audit.EnqueueAudit(
            entity.IsActive ? "NigeriaNeighbourhood.Enabled" : "NigeriaNeighbourhood.Disabled",
            nameof(NigeriaNeighbourhood),
            entity.Id.ToString(),
            null,
            _currentUser.UserId,
            new { summary = $"{(entity.IsActive ? "Enabled" : "Disabled")} neighbourhood '{entity.Name}' ({entity.StateName})" });

        await _db.SaveChangesAsync(ct);
        await HouseHuntingDiscoveryService.InvalidateParserTokensCacheAsync(_cache, ct);
        await InvalidateLookupBootstrapCacheAsync(_cache, ct);

        return Ok(new ApiEnvelope<object>(true, MapNeighbourhoodDto(entity),
            $"Neighbourhood '{entity.Name}' ({entity.StateName}) is now {(entity.IsActive ? "active" : "disabled")}."));
    }

    private static object MapNeighbourhoodDto(NigeriaNeighbourhood n) => new
    {
        n.Id,
        n.StateId,
        n.StateCode,
        n.StateName,
        n.Name,
        n.CityOrAxis,
        n.SearchAliases,
        n.SortOrder,
        n.IsSystemSeeded,
        n.IsActive,
        n.UpdatedAtUtc
    };

    private static string BuildDefaultNeighbourhoodAliases(string name)
    {
        var lower = name.Trim().ToLowerInvariant();
        var aliases = new List<string> { lower };
        var withoutParens = Regex.Replace(lower, @"\s*\([^)]*\)", "").Trim();
        if (!string.IsNullOrWhiteSpace(withoutParens) && !aliases.Contains(withoutParens))
            aliases.Add(withoutParens);
        return string.Join(",", aliases);
    }

    private static string GenerateSafeCode(string raw)
    {
        var cleaned = Regex.Replace(raw.Trim(), @"[^A-Za-z0-9]+", " ")
            .Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Select(w => char.ToUpperInvariant(w[0]) + (w.Length > 1 ? w[1..] : string.Empty));
        var joined = string.Concat(cleaned);
        return string.IsNullOrWhiteSpace(joined) ? $"Custom{Guid.NewGuid().ToString("N")[..6]}" : joined;
    }

    private static string? ResolveSystemEnumValue(string category, string code, string? explicitValue)
    {
        if (!string.IsNullOrWhiteSpace(explicitValue))
        {
            if (category.Equals("PropertyType", StringComparison.OrdinalIgnoreCase) &&
                Enum.TryParse<PropertyType>(explicitValue, true, out var pt))
                return pt.ToString();
            if (category.Equals("PropertyCondition", StringComparison.OrdinalIgnoreCase) &&
                Enum.TryParse<PropertyCondition>(explicitValue, true, out var pc))
                return pc.ToString();
            if (category.Equals("FurnishingType", StringComparison.OrdinalIgnoreCase) &&
                Enum.TryParse<FurnishingType>(explicitValue, true, out var ft))
                return ft.ToString();
        }

        if (category.Equals("PropertyType", StringComparison.OrdinalIgnoreCase))
            return Enum.TryParse<PropertyType>(code, true, out var pt) ? pt.ToString() : nameof(PropertyType.Other);

        if (category.Equals("PropertyCondition", StringComparison.OrdinalIgnoreCase))
            return Enum.TryParse<PropertyCondition>(code, true, out var pc) ? pc.ToString() : nameof(PropertyCondition.Good);

        if (category.Equals("FurnishingType", StringComparison.OrdinalIgnoreCase))
            return Enum.TryParse<FurnishingType>(code, true, out var ft) ? ft.ToString() : nameof(FurnishingType.Unfurnished);

        return explicitValue;
    }
}
