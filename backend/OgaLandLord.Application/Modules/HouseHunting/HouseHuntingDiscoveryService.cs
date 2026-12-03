using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.AI;
using OgaLandLord.Domain.Modules.Discovery;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.HouseHunting;
using OgaLandLord.Domain.Modules.Valuation;

namespace OgaLandLord.Application.Modules.HouseHunting;

public sealed record CachedAreaTokenRule(
    string Neighbourhood,
    string CityOrLga,
    string State,
    IReadOnlyList<string> MatchTokens,
    int SortOrder);

public sealed record CachedPropertyTypeTokenRule(
    PropertyType PropertyType,
    IReadOnlyList<string> MatchTokens,
    int SortOrder);

public sealed record CachedSubtypeTokenRule(
    string SubtypeLabel,
    IReadOnlyList<string> MatchTokens,
    int SortOrder);

public sealed record HouseHuntingParserTokenSnapshot(
    DateTime LoadedAtUtc,
    IReadOnlyList<CachedAreaTokenRule> Areas,
    IReadOnlyList<CachedPropertyTypeTokenRule> PropertyTypeRules,
    IReadOnlyList<CachedSubtypeTokenRule> SubtypeRules,
    IReadOnlyDictionary<string, IReadOnlyList<string>> FeatureTokensByKey);

public class HouseHuntingDiscoveryService
{
    public const string ParserTokensCacheKey = "house_hunting:parser_tokens:v1";
    public static readonly TimeSpan ParserTokensCacheDuration = TimeSpan.FromHours(2);

    private static readonly ConcurrentDictionary<string, (HouseHuntingParserTokenSnapshot Snapshot, DateTimeOffset ExpiresAt)> FallbackMemoryCache = new();

    private readonly IAppDbContext _db;
    private readonly DeterministicValuationEngine _valuationEngine;
    private readonly IEnumerable<IPropertyListingConnector> _connectors;
    private readonly IAuditService _audit;
    private readonly INotificationService _notifications;
    private readonly IDistributedCache? _cache;
    private readonly TimeProvider _timeProvider;

    public HouseHuntingDiscoveryService(
        IAppDbContext db,
        DeterministicValuationEngine valuationEngine,
        IEnumerable<IPropertyListingConnector> connectors,
        IAuditService audit,
        INotificationService notifications,
        IDistributedCache? cache = null,
        TimeProvider? timeProvider = null)
    {
        _db = db;
        _valuationEngine = valuationEngine;
        _connectors = connectors;
        _audit = audit;
        _notifications = notifications;
        _cache = cache;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public static async Task InvalidateParserTokensCacheAsync(IDistributedCache? cache, CancellationToken ct = default)
    {
        FallbackMemoryCache.Clear();
        if (cache is not null)
        {
            try
            {
                await cache.RemoveAsync(ParserTokensCacheKey, ct);
            }
            catch
            {
                // Ignore transient distributed cache disconnect on eviction
            }
        }
    }

    public async Task<HouseHuntingParserTokenSnapshot> GetCachedParserTokensAsync(CancellationToken ct = default)
    {
        var now = _timeProvider.GetUtcNow();

        // 1. Primary 2-hour cache via IDistributedCache (Redis / DistributedMemoryCache)
        if (_cache is not null)
        {
            try
            {
                string? cachedJson = await _cache.GetStringAsync(ParserTokensCacheKey, ct);
                if (!string.IsNullOrWhiteSpace(cachedJson))
                {
                    var deserialized = JsonSerializer.Deserialize<HouseHuntingParserTokenSnapshot>(cachedJson);
                    if (deserialized is not null && (now - new DateTimeOffset(DateTime.SpecifyKind(deserialized.LoadedAtUtc, DateTimeKind.Utc))) < ParserTokensCacheDuration)
                    {
                        return deserialized;
                    }
                }
            }
            catch
            {
                // Fall through to in-process 2-hour cache / DB load if Redis is momentarily unreachable
            }
        }

        string memKey = $"{ParserTokensCacheKey}:{_db.GetHashCode()}";
        if (_cache is null && FallbackMemoryCache.TryGetValue(memKey, out var memEntry) && memEntry.ExpiresAt > now)
        {
            return memEntry.Snapshot;
        }

        // 2. Load fresh tokens from DB (lookup.LookupItems + lookup.NigeriaStates + lookup.NigeriaLgas)
        var snapshot = await LoadParserTokensFromDbAsync(now.UtcDateTime, ct);

        // 3. Store in cache with strict 2-hour TTL
        if (_cache is not null)
        {
            try
            {
                var options = new DistributedCacheEntryOptions
                {
                    AbsoluteExpirationRelativeToNow = ParserTokensCacheDuration
                };
                await _cache.SetStringAsync(ParserTokensCacheKey, JsonSerializer.Serialize(snapshot), options, ct);
            }
            catch
            {
                FallbackMemoryCache[memKey] = (snapshot, now.Add(ParserTokensCacheDuration));
            }
        }
        else
        {
            FallbackMemoryCache[memKey] = (snapshot, now.Add(ParserTokensCacheDuration));
        }

        return snapshot;
    }

    private async Task<HouseHuntingParserTokenSnapshot> LoadParserTokensFromDbAsync(DateTime loadedAtUtc, CancellationToken ct)
    {
        var targetCategories = new[]
        {
            "HouseHuntingArea",
            "HouseHuntingPropertyToken",
            "HouseHuntingSubtypeToken",
            "HouseHuntingFeatureToken",
            "PropertyType",
            "PropertySubtype",
            "Amenity"
        };

        var lookupRows = await _db.LookupItems.AsNoTracking()
            .Where(i => i.IsActive && targetCategories.Contains(i.Category))
            .OrderBy(i => i.SortOrder)
            .ThenBy(i => i.Label)
            .ToListAsync(ct);

        var activeStates = await _db.NigeriaStates.AsNoTracking()
            .Where(s => s.IsActive)
            .OrderBy(s => s.SortOrder)
            .ToListAsync(ct);

        var activeLgas = await _db.NigeriaLgas.AsNoTracking()
            .Where(l => l.IsActive)
            .OrderBy(l => l.SortOrder)
            .ToListAsync(ct);

        var activeStateIds = activeStates.Select(s => s.Id).ToHashSet();
        var activeNeighbourhoods = await _db.NigeriaNeighbourhoods.AsNoTracking()
            .Where(n => n.IsActive && activeStateIds.Contains(n.StateId))
            .ToListAsync(ct);

        // A. Build Area rules from State-tied NigeriaNeighbourhoods + HouseHuntingArea lookup rows + NigeriaStates / NigeriaLgas
        var areas = new List<CachedAreaTokenRule>();
        int specificOrder = 1;

        // Order more specific multi-word neighbourhood names ahead of broader single-word names (e.g. "Lekki Phase 1" before "Lekki", "Ikeja GRA" before "Ikeja")
        foreach (var nb in activeNeighbourhoods
            .OrderBy(n => n.SortOrder)
            .ThenByDescending(n => n.Name.Length)
            .ThenBy(n => n.Name))
        {
            var tokens = SplitCsvTokens(nb.SearchAliases);
            string lowerName = nb.Name.Trim().ToLowerInvariant();
            if (!tokens.Contains(lowerName))
                tokens.Insert(0, lowerName);

            string city = !string.IsNullOrWhiteSpace(nb.CityOrAxis) ? nb.CityOrAxis.Trim() : nb.Name.Trim();
            areas.Add(new CachedAreaTokenRule(nb.Name.Trim(), city, nb.StateName, tokens, Math.Min(9500, specificOrder++)));
        }

        foreach (var row in lookupRows.Where(r => string.Equals(r.Category, "HouseHuntingArea", StringComparison.OrdinalIgnoreCase)))
        {
            var locParts = (row.SystemEnumValue ?? string.Empty).Split('|', StringSplitOptions.TrimEntries);
            string state = locParts.Length >= 1 && !string.IsNullOrWhiteSpace(locParts[0]) ? locParts[0] : string.Empty;
            string city = locParts.Length >= 2 && !string.IsNullOrWhiteSpace(locParts[1]) ? locParts[1] : row.Label;
            if (string.IsNullOrWhiteSpace(state)) continue;
            if (areas.Any(a => string.Equals(a.State, state, StringComparison.OrdinalIgnoreCase) &&
                               string.Equals(a.Neighbourhood, row.Label, StringComparison.OrdinalIgnoreCase)))
                continue;

            var tokens = SplitCsvTokens(row.Description);
            if (!tokens.Contains(row.Label.ToLowerInvariant()))
                tokens.Insert(0, row.Label.ToLowerInvariant());

            areas.Add(new CachedAreaTokenRule(row.Label, city, state, tokens, Math.Min(9900, specificOrder++)));
        }

        // Supplement with active Nigerian LGAs & State Capitals from DB so every LGA/State in Nigeria resolves dynamically
        int dynamicSort = 10_000;
        var existingNeighbourhoods = areas.Select(a => $"{a.State}|{a.Neighbourhood}").ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var lga in activeLgas)
        {
            string cleanLga = Regex.Replace(lga.Name, @"\s*\([^)]*\)", "").Trim();
            if (existingNeighbourhoods.Contains($"{lga.StateName}|{cleanLga}")) continue;
            var tokens = new List<string> { cleanLga.ToLowerInvariant() };
            areas.Add(new CachedAreaTokenRule(cleanLga, cleanLga, lga.StateName, tokens, dynamicSort++));
        }

        foreach (var st in activeStates)
        {
            var tokens = new List<string> { st.Name.ToLowerInvariant() };
            if (!string.IsNullOrWhiteSpace(st.CapitalCity) && !tokens.Contains(st.CapitalCity.ToLowerInvariant()))
                tokens.Add(st.CapitalCity.ToLowerInvariant());
            string defaultCity = !string.IsNullOrWhiteSpace(st.CapitalCity) ? st.CapitalCity : st.Name;
            areas.Add(new CachedAreaTokenRule(defaultCity, defaultCity, st.Name, tokens, dynamicSort++));
        }

        // B. Build PropertyType token rules from HouseHuntingPropertyToken (+ PropertyType lookup labels)
        var propTypeRules = new List<CachedPropertyTypeTokenRule>();
        foreach (var row in lookupRows.Where(r => string.Equals(r.Category, "HouseHuntingPropertyToken", StringComparison.OrdinalIgnoreCase)))
        {
            if (Enum.TryParse<PropertyType>(row.SystemEnumValue ?? row.Code, true, out var pt))
            {
                var tokens = SplitCsvTokens(row.Description);
                if (tokens.Count == 0) tokens.Add(row.Label.ToLowerInvariant());
                propTypeRules.Add(new CachedPropertyTypeTokenRule(pt, tokens, row.SortOrder));
            }
        }
        if (propTypeRules.Count == 0)
        {
            foreach (var row in lookupRows.Where(r => string.Equals(r.Category, "PropertyType", StringComparison.OrdinalIgnoreCase)))
            {
                if (Enum.TryParse<PropertyType>(row.SystemEnumValue ?? row.Code, true, out var pt))
                {
                    propTypeRules.Add(new CachedPropertyTypeTokenRule(pt, new[] { row.Label.ToLowerInvariant(), row.Code.ToLowerInvariant() }, row.SortOrder));
                }
            }
        }

        // C. Build PropertySubtype token rules from HouseHuntingSubtypeToken (+ PropertySubtype lookup labels)
        var subtypeRules = new List<CachedSubtypeTokenRule>();
        foreach (var row in lookupRows.Where(r => string.Equals(r.Category, "HouseHuntingSubtypeToken", StringComparison.OrdinalIgnoreCase)))
        {
            var tokens = SplitCsvTokens(row.Description);
            if (tokens.Count == 0) tokens.Add(row.Label.ToLowerInvariant());
            subtypeRules.Add(new CachedSubtypeTokenRule(row.Label, tokens, row.SortOrder));
        }
        foreach (var row in lookupRows.Where(r => string.Equals(r.Category, "PropertySubtype", StringComparison.OrdinalIgnoreCase)))
        {
            if (subtypeRules.Any(s => string.Equals(s.SubtypeLabel, row.Label, StringComparison.OrdinalIgnoreCase)))
                continue;
            subtypeRules.Add(new CachedSubtypeTokenRule(row.Label, new[] { row.Label.ToLowerInvariant() }, 500 + row.SortOrder));
        }

        // D. Build Feature / Requirement / Unit / LettingCategory token dictionary from HouseHuntingFeatureToken
        var featureDict = new Dictionary<string, IReadOnlyList<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var row in lookupRows.Where(r => string.Equals(r.Category, "HouseHuntingFeatureToken", StringComparison.OrdinalIgnoreCase)))
        {
            string key = !string.IsNullOrWhiteSpace(row.SystemEnumValue) ? row.SystemEnumValue.Trim() : row.Code.Trim();
            var tokens = SplitCsvTokens(row.Description);
            if (tokens.Count > 0)
            {
                featureDict[key] = tokens;
            }
        }

        return new HouseHuntingParserTokenSnapshot(
            LoadedAtUtc: loadedAtUtc,
            Areas: areas,
            PropertyTypeRules: propTypeRules,
            SubtypeRules: subtypeRules,
            FeatureTokensByKey: featureDict);
    }

    private static List<string> SplitCsvTokens(string? raw) =>
        string.IsNullOrWhiteSpace(raw)
            ? new List<string>()
            : raw.Split(new[] { ',', '|' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Select(s => s.ToLowerInvariant())
                .Distinct()
                .ToList();

    private static bool MatchesTokenRule(string lowerPrompt, IReadOnlyDictionary<string, IReadOnlyList<string>> map, string key)
    {
        if (!map.TryGetValue(key, out var tokens) || tokens.Count == 0)
            return false;

        var negatives = tokens.Where(t => t.StartsWith('!') && t.Length > 1).Select(t => t[1..]).ToList();
        if (negatives.Any(neg => lowerPrompt.Contains(neg, StringComparison.Ordinal)))
            return false;

        var positives = tokens.Where(t => !t.StartsWith('!')).ToList();
        return positives.Any(pos => lowerPrompt.Contains(pos, StringComparison.Ordinal));
    }

    private static string BuildRegexAlternation(IReadOnlyDictionary<string, IReadOnlyList<string>> map, string key)
    {
        if (!map.TryGetValue(key, out var tokens) || tokens.Count == 0)
            return string.Empty;
        return string.Join("|", tokens.Where(t => !t.StartsWith('!')).OrderByDescending(t => t.Length).Select(Regex.Escape));
    }

    public async Task<HouseHuntingFeeConfig> GetActiveUniformFeeConfigAsync(CancellationToken ct = default)
    {
        var tenantPassPlan = await _db.SubscriptionPlans.AsNoTracking()
            .Where(p => p.IsActive && p.Audience == "Tenant" && !p.IsFreemium)
            .OrderBy(p => p.SortOrder)
            .ThenByDescending(p => p.AnnualPrice)
            .FirstOrDefaultAsync(ct);

        var cfg = await _db.HouseHuntingFeeConfigs.AsNoTracking()
            .Where(c => c.IsActive)
            .OrderByDescending(c => c.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (tenantPassPlan is not null)
        {
            return new HouseHuntingFeeConfig
            {
                Id = cfg?.Id ?? tenantPassPlan.Id,
                PackageName = tenantPassPlan.Name,
                UniformFeeAmount = tenantPassPlan.AnnualPrice,
                PromotionalFeeAmount = null,
                IsPromotionalActive = false,
                ValidityDays = tenantPassPlan.ValidityDays > 0 ? tenantPassPlan.ValidityDays : 30,
                IncludedActiveRequests = tenantPassPlan.IncludedActiveRequests > 0 ? tenantPassPlan.IncludedActiveRequests : 2,
                MaxMatchesPerDiscovery = cfg?.MaxMatchesPerDiscovery ?? 25,
                MaxAiComparisons = Math.Max(5, tenantPassPlan.MonthlyAiRequestsAllowance),
                IsActive = tenantPassPlan.IsActive
            };
        }

        return cfg ?? new HouseHuntingFeeConfig();
    }

    /// <summary>
    /// Server-side verified activation of a uniform fixed-fee house-hunting purchase (SRS §5.8).
    /// Fee NEVER varies by rent, property value, bedrooms, property type, or location.
    /// </summary>
    public async Task<HouseHuntingEntitlement> ActivateVerifiedPurchaseEntitlementAsync(
        Guid userId,
        Payment verifiedPayment,
        Guid? feeConfigId,
        CancellationToken ct = default)
    {
        if (verifiedPayment.Status != PaymentStatus.Verified || verifiedPayment.Purpose != PaymentPurpose.HouseHuntingFee)
            throw new InvalidOperationException("Entitlement requires a server-verified HouseHuntingFee payment.");

        var existingPurchase = await _db.HouseHuntingPurchases
            .FirstOrDefaultAsync(p => p.PaymentReference == verifiedPayment.PaymentReference, ct);
        if (existingPurchase is not null)
        {
            var existingEnt = await _db.HouseHuntingEntitlements
                .FirstOrDefaultAsync(e => e.PurchaseId == existingPurchase.Id, ct);
            if (existingEnt is not null) return existingEnt;
        }

        var cfg = await GetActiveUniformFeeConfigAsync(ct);
        var dbFeeRow = await _db.HouseHuntingFeeConfigs.OrderByDescending(c => c.UpdatedAtUtc).FirstOrDefaultAsync(ct);
        if (dbFeeRow is null)
        {
            dbFeeRow = new HouseHuntingFeeConfig
            {
                PackageName = cfg.PackageName,
                UniformFeeAmount = cfg.UniformFeeAmount,
                ValidityDays = cfg.ValidityDays,
                IncludedActiveRequests = cfg.IncludedActiveRequests,
                MaxAiComparisons = cfg.MaxAiComparisons
            };
            _db.HouseHuntingFeeConfigs.Add(dbFeeRow);
        }

        var purchase = new HouseHuntingPurchase
        {
            UserId = userId,
            FeeConfigId = dbFeeRow.Id,
            PaymentId = verifiedPayment.Id,
            PaymentReference = verifiedPayment.PaymentReference,
            AmountPaid = verifiedPayment.Amount,
            Currency = verifiedPayment.Currency,
            PaymentStatus = PaymentStatus.Verified,
            VerifiedAtUtc = DateTime.UtcNow
        };
        _db.HouseHuntingPurchases.Add(purchase);

        var entitlement = new HouseHuntingEntitlement
        {
            UserId = userId,
            PurchaseId = purchase.Id,
            StartsAtUtc = DateTime.UtcNow,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(cfg.ValidityDays),
            AllowedActiveRequests = cfg.IncludedActiveRequests,
            AllowedAiComparisons = cfg.MaxAiComparisons,
            MaxResultsPerRun = cfg.MaxMatchesPerDiscovery,
            IsActive = true
        };
        _db.HouseHuntingEntitlements.Add(entitlement);

        var pendingReq = await _db.HouseHuntingRequests
            .Where(r => r.UserId == userId && (r.Status == HouseHuntingRequestStatus.Draft || r.Status == HouseHuntingRequestStatus.PendingPayment))
            .OrderByDescending(r => r.CreatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (pendingReq is not null)
        {
            pendingReq.EntitlementId = entitlement.Id;
            pendingReq.Status = HouseHuntingRequestStatus.Active;
            pendingReq.NextScheduledDiscoveryAtUtc = DateTime.UtcNow;
            _audit.EnqueueOutboxEvent(EventRoutingKeys.HouseHuntingRequestActivated, pendingReq.Id, null, userId);
        }

        _audit.EnqueueAudit("HouseHuntingEntitlement.Activated", nameof(HouseHuntingEntitlement), entitlement.Id.ToString(), null, userId, new { cfg.UniformFeeAmount, cfg.ValidityDays });
        await _db.SaveChangesAsync(ct);
        return entitlement;
    }

    public async Task<(decimal PricePerCreditNgn, decimal MinCreditPurchase)> GetTenantAiCreditPricingAsync(CancellationToken ct = default)
    {
        var rt = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        decimal price = rt?.TenantPricePerCreditNgn > 0m
            ? rt.TenantPricePerCreditNgn
            : AiCreditCalculator.DefaultPricePerCreditNgn;
        decimal minCredits = rt?.TenantMinCreditPurchase > 0m
            ? rt.TenantMinCreditPurchase
            : AiCreditCalculator.DefaultMinCreditPurchase;

        return (price, minCredits);
    }

    public async Task<TenantAiCreditWallet> ActivateVerifiedTenantCreditPurchaseAsync(
        Guid userId,
        Payment verifiedPayment,
        CancellationToken ct = default)
    {
        if (verifiedPayment.Status != PaymentStatus.Verified || verifiedPayment.Purpose != PaymentPurpose.TenantAiCredits)
            throw new InvalidOperationException("Credit top-up requires a server-verified TenantAiCredits payment.");

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isPlatformLive = runtime?.IsLiveMode == true;
        bool allowTestEntitlements = runtime?.AllowTestPaymentEntitlements ?? true;
        bool isLivePayment = string.Equals(verifiedPayment.ActualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase) &&
                             string.Equals(verifiedPayment.ApplicationMode, "LIVE", StringComparison.OrdinalIgnoreCase);

        var (currentPricePerCredit, _) = await GetTenantAiCreditPricingAsync(ct);
        var purchase = await _db.TenantAiCreditPurchases
            .FirstOrDefaultAsync(p => p.PaymentReference == verifiedPayment.PaymentReference, ct);

        if (purchase is null)
        {
            decimal derivedCredits = decimal.Round(verifiedPayment.Amount / currentPricePerCredit, 4);
            purchase = new TenantAiCreditPurchase
            {
                UserId = userId,
                PaymentId = verifiedPayment.Id,
                PaymentReference = verifiedPayment.PaymentReference,
                CreditsPurchased = derivedCredits,
                PricePerCreditNgn = currentPricePerCredit,
                AmountPaidNgn = verifiedPayment.Amount,
                Currency = verifiedPayment.Currency,
                ApplicationMode = verifiedPayment.ApplicationMode,
                ActualProviderMode = isLivePayment ? "LIVE" : "TEST",
                IsTestEntitlement = !isLivePayment,
                PaymentStatus = PaymentStatus.Initiated
            };
            _db.TenantAiCreditPurchases.Add(purchase);
        }

        var wallet = await _db.TenantAiCreditWallets.FirstOrDefaultAsync(w => w.UserId == userId, ct);
        if (wallet is null)
        {
            wallet = new TenantAiCreditWallet
            {
                UserId = userId,
                BalanceCredits = 0m,
                LiveBalanceCredits = 0m,
                TestBalanceCredits = 0m,
                TotalCreditsPurchased = 0m,
                TotalCreditsUsed = 0m,
                TotalAmountSpentNgn = 0m,
                TotalLiveAmountSpentNgn = 0m
            };
            _db.TenantAiCreditWallets.Add(wallet);
        }

        // Idempotency guard: never credit the same verified payment reference twice
        bool alreadyCredited = await _db.TenantAiCreditTransactions.AsNoTracking()
            .AnyAsync(t => t.CreditPurchaseId == purchase.Id && t.TransactionType == "CreditPurchase", ct);
        if (alreadyCredited)
        {
            return wallet;
        }

        purchase.PaymentId = verifiedPayment.Id;
        purchase.ApplicationMode = verifiedPayment.ApplicationMode;
        purchase.ActualProviderMode = isLivePayment ? "LIVE" : "TEST";
        purchase.IsTestEntitlement = !isLivePayment;
        purchase.PaymentStatus = PaymentStatus.Verified;
        purchase.VerifiedAtUtc = DateTime.UtcNow;

        // Section 11: A TEST payment MUST NEVER grant a real customer's paid LIVE entitlement!
        // Test entitlements may ONLY be activated in TEST application mode when AllowTestPaymentEntitlements == true.
        if (!isLivePayment && (isPlatformLive || string.Equals(verifiedPayment.ApplicationMode, "LIVE", StringComparison.OrdinalIgnoreCase) || !allowTestEntitlements))
        {
            verifiedPayment.FulfilmentStatus = "TestOnlyNoLiveEntitlement";
            verifiedPayment.FulfilledAtUtc = DateTime.UtcNow;
            _audit.EnqueueAudit("TenantAiCredits.TestTransactionNoLiveEntitlement", nameof(TenantAiCreditWallet), wallet.Id.ToString(), null, userId,
                new { summary = $"Verified TEST transaction {verifiedPayment.PaymentReference} recorded without granting LIVE paid AI credits." });
            await _db.SaveChangesAsync(ct);
            return wallet;
        }

        decimal balanceBefore = wallet.BalanceCredits;
        if (isLivePayment)
        {
            wallet.LiveBalanceCredits = decimal.Round(wallet.LiveBalanceCredits + purchase.CreditsPurchased, 4);
            wallet.TotalLiveAmountSpentNgn = decimal.Round(wallet.TotalLiveAmountSpentNgn + verifiedPayment.Amount, 2);
            verifiedPayment.FulfilmentStatus = "Fulfilled";
        }
        else
        {
            wallet.TestBalanceCredits = decimal.Round(wallet.TestBalanceCredits + purchase.CreditsPurchased, 4);
            verifiedPayment.FulfilmentStatus = "TestFulfilled";
        }
        verifiedPayment.FulfilledAtUtc = DateTime.UtcNow;

        decimal balanceAfter = decimal.Round(balanceBefore + purchase.CreditsPurchased, 4);
        wallet.BalanceCredits = balanceAfter;
        wallet.TotalCreditsPurchased = decimal.Round(wallet.TotalCreditsPurchased + purchase.CreditsPurchased, 4);
        wallet.TotalAmountSpentNgn = decimal.Round(wallet.TotalAmountSpentNgn + verifiedPayment.Amount, 2);
        wallet.LastTopUpAtUtc = DateTime.UtcNow;

        _db.TenantAiCreditTransactions.Add(new TenantAiCreditTransaction
        {
            UserId = userId,
            TransactionType = "CreditPurchase",
            CreditPurchaseId = purchase.Id,
            CreditsDelta = purchase.CreditsPurchased,
            BalanceBefore = balanceBefore,
            BalanceAfter = balanceAfter,
            PricePerCreditNgn = purchase.PricePerCreditNgn,
            ChargedAmountNgn = verifiedPayment.Amount,
            ProviderCostNgn = 0m,
            ProfitNgn = 0m,
            Description = $"{(isLivePayment ? "" : "[TEST] ")}Purchased {purchase.CreditsPurchased:N2} AI credits @ ₦{purchase.PricePerCreditNgn:N2}/credit ({verifiedPayment.PaymentReference})"
        });

        // Activate any pending house-hunting search alerts for this tenant
        var pendingReqs = await _db.HouseHuntingRequests
            .Where(r => r.UserId == userId &&
                        (r.Status == HouseHuntingRequestStatus.Draft || r.Status == HouseHuntingRequestStatus.PendingPayment))
            .ToListAsync(ct);

        foreach (var pr in pendingReqs)
        {
            pr.Status = HouseHuntingRequestStatus.Active;
            pr.NextScheduledDiscoveryAtUtc = DateTime.UtcNow;
        }

        _audit.EnqueueAudit("TenantAiCredits.Purchased", nameof(TenantAiCreditWallet), wallet.Id.ToString(), null, userId,
            new { summary = $"Purchased {purchase.CreditsPurchased:N2} AI credits for ₦{verifiedPayment.Amount:N2} (New balance: {balanceAfter:N2} credits)" });

        await _db.SaveChangesAsync(ct);
        return wallet;
    }

    /// <summary>
    /// Converts natural-language search requirements into structured criteria + targeted clarification prompts
    /// using DB-configured lookup tokens cached for 2 hours (PRD §7.2, FR-HH-010/011).
    /// </summary>
    public async Task<(CreateHouseHuntingRequestDto Structured, List<string> ClarificationQuestions)> ParseNaturalLanguageSearchAsync(
        string prompt,
        CancellationToken ct = default)
    {
        var tokens = await GetCachedParserTokensAsync(ct);
        var lower = (prompt ?? string.Empty).ToLowerInvariant();
        var questions = new List<string>();

        // 1. Bedrooms (DB-loaded unit tokens + single-bedroom alias tokens)
        int? beds = null;
        string bedUnitsPattern = BuildRegexAlternation(tokens.FeatureTokensByKey, "BedroomUnitTokens");
        if (!string.IsNullOrWhiteSpace(bedUnitsPattern))
        {
            var bedMatch = Regex.Match(lower, $@"(\d+)\s*[- ]?\s*(?:{bedUnitsPattern})\b");
            if (bedMatch.Success && int.TryParse(bedMatch.Groups[1].Value, out int parsedBeds))
                beds = parsedBeds;
        }
        if (!beds.HasValue && MatchesTokenRule(lower, tokens.FeatureTokensByKey, "SingleBedroomAlias"))
        {
            beds = 1;
        }

        // 2. PropertyType (DB-loaded ordered token rules)
        PropertyType propType = PropertyType.FlatApartment;
        foreach (var rule in tokens.PropertyTypeRules.OrderBy(r => r.SortOrder))
        {
            if (rule.MatchTokens.Any(t => lower.Contains(t, StringComparison.Ordinal)))
            {
                propType = rule.PropertyType;
                break;
            }
        }

        // 3. Budget (DB-loaded prefix + million/thousand multiplier tokens)
        decimal? maxBudget = null;
        string prefixAlt = BuildRegexAlternation(tokens.FeatureTokensByKey, "BudgetPrefixTokens");
        string millionAlt = BuildRegexAlternation(tokens.FeatureTokensByKey, "BudgetMillionTokens");
        string thousandAlt = BuildRegexAlternation(tokens.FeatureTokensByKey, "BudgetThousandTokens");

        if (!string.IsNullOrWhiteSpace(millionAlt))
        {
            string prefixClause = !string.IsNullOrWhiteSpace(prefixAlt) ? $@"(?:{prefixAlt})?\s*" : string.Empty;
            var millionMatch = Regex.Match(lower, $@"{prefixClause}(\d+(?:\.\d+)?)\s*(?:{millionAlt})\b");
            if (millionMatch.Success && decimal.TryParse(millionMatch.Groups[1].Value, out decimal mVal))
                maxBudget = decimal.Round(mVal * 1_000_000m, 2);
        }

        if (!maxBudget.HasValue && !string.IsNullOrWhiteSpace(thousandAlt))
        {
            var kMatch = Regex.Match(lower, $@"(\d{{3,4}})\s*(?:{thousandAlt})\b");
            if (kMatch.Success && decimal.TryParse(kMatch.Groups[1].Value, out decimal kVal))
                maxBudget = decimal.Round(kVal * 1_000m, 2);
        }

        // 4. Locations (DB-loaded HouseHuntingArea + NigeriaLgas + NigeriaStates)
        var matchedLocations = new List<PreferredLocationInput>();
        var seenAreaKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // Match priority-seeded State Neighbourhoods & HouseHuntingArea entries first (SortOrder < 10_000), only falling back to LGA/State entry if no neighbourhood matched
        var specificAreas = tokens.Areas.Where(a => a.SortOrder < 10_000).OrderBy(a => a.SortOrder).ToList();
        foreach (var area in specificAreas)
        {
            if (area.MatchTokens.Any(tok => Regex.IsMatch(lower, $@"\b{Regex.Escape(tok)}\b")))
            {
                string key = $"{area.State}|{area.Neighbourhood}";
                if (seenAreaKeys.Add(key))
                    matchedLocations.Add(new PreferredLocationInput(area.State, area.CityOrLga, area.Neighbourhood));
            }
        }

        if (matchedLocations.Count == 0)
        {
            foreach (var fallbackArea in tokens.Areas.Where(a => a.SortOrder >= 10_000).OrderBy(a => a.SortOrder))
            {
                if (fallbackArea.MatchTokens.Any(tok => tok.Length >= 3 && Regex.IsMatch(lower, $@"\b{Regex.Escape(tok)}\b")))
                {
                    matchedLocations.Add(new PreferredLocationInput(fallbackArea.State, fallbackArea.CityOrLga, fallbackArea.Neighbourhood));
                    break;
                }
            }
        }

        if (matchedLocations.Count == 0)
        {
            string sampleAreas = string.Join(", ", specificAreas.Take(5).Select(a => a.Neighbourhood));
            questions.Add(!string.IsNullOrWhiteSpace(sampleAreas)
                ? $"Which specific neighbourhood(s) or city in Nigeria do you prefer (e.g., {sampleAreas})?"
                : "Which specific neighbourhood(s) or city in Nigeria do you prefer?");
        }

        if (!beds.HasValue)
            questions.Add("How many bedrooms do you require?");
        if (!maxBudget.HasValue)
            questions.Add("What is your maximum annual rent budget in Naira (₦)?");

        // 5. Amenity & Requirement Flags (DB-loaded HouseHuntingFeatureToken rules)
        bool reqSecurity = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "Require24HrSecurity");
        bool reqPower = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireBackupPower");
        bool reqParking = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireParking");
        bool reqWater = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireConstantWater");
        bool reqServiced = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireServiced");
        bool reqFurnished = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireFurnished");
        bool reqNewlyBuilt = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireNewlyBuilt");
        bool reqBq = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireBoysQuarters");
        bool reqEnSuite = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireAllRoomsEnSuite");
        bool reqPrepaid = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequirePrepaidMeter");
        bool reqSolar = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireSolarInverter");
        bool reqPool = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireSwimmingPool");
        bool reqGym = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireGym");
        bool reqElevator = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireElevator");
        bool reqPet = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequirePetFriendly");
        bool reqDirectLandlord = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RequireVerifiedDirectLandlord");

        // 6. Property Subtype (DB-loaded HouseHuntingSubtypeToken rules)
        string? subtype = tokens.SubtypeRules
            .OrderBy(r => r.SortOrder)
            .FirstOrDefault(r => r.MatchTokens.Any(t => lower.Contains(t, StringComparison.Ordinal)))
            ?.SubtypeLabel;

        // 7. Letting Category & Rent Frequency (DB-loaded HouseHuntingFeatureToken rules)
        string lettingCategory =
            MatchesTokenRule(lower, tokens.FeatureTokensByKey, "LettingCategory:CommercialRent")
                ? "CommercialRent"
                : MatchesTokenRule(lower, tokens.FeatureTokensByKey, "LettingCategory:ShortLet")
                    ? "ShortLet"
                    : "ResidentialRent";

        RentFrequency preferredFrequency = MatchesTokenRule(lower, tokens.FeatureTokensByKey, "RentFrequency:Monthly")
            ? RentFrequency.Monthly
            : RentFrequency.Annual;

        int? toilets = null;
        string toiletUnitsPattern = BuildRegexAlternation(tokens.FeatureTokensByKey, "ToiletUnitTokens");
        if (!string.IsNullOrWhiteSpace(toiletUnitsPattern))
        {
            var toiletMatch = Regex.Match(lower, $@"(\d+)\s*[- ]?\s*(?:{toiletUnitsPattern})\b");
            if (toiletMatch.Success && int.TryParse(toiletMatch.Groups[1].Value, out int parsedToilets))
                toilets = parsedToilets;
        }

        var dto = new CreateHouseHuntingRequestDto(
            Title: beds.HasValue && matchedLocations.Count > 0
                ? $"{beds}-Bedroom {subtype ?? propType.ToString()} in {string.Join(", ", matchedLocations.Select(l => l.Neighbourhood))}"
                : "Registered Tenant House-Hunting Search",
            NaturalLanguagePrompt: prompt,
            PropertyType: propType,
            MinBedrooms: beds,
            MaxBedrooms: beds,
            MinBathrooms: beds,
            MinBudget: null,
            MaxBudget: maxBudget,
            PreferredFrequency: preferredFrequency,
            FurnishingPreference: reqFurnished ? FurnishingType.FullyFurnished : null,
            Locations: matchedLocations,
            Amenities: null,
            Require24HrSecurity: reqSecurity,
            RequireParking: reqParking,
            RequireConstantWater: reqWater,
            RequireBackupPower: reqPower,
            LettingCategory: lettingCategory,
            PropertySubtype: subtype,
            MinToilets: toilets,
            RequireServiced: reqServiced,
            RequireFurnished: reqFurnished,
            RequireNewlyBuilt: reqNewlyBuilt,
            RequireBoysQuarters: reqBq,
            RequireAllRoomsEnSuite: reqEnSuite,
            RequireGatedEstate: reqSecurity,
            RequirePrepaidMeter: reqPrepaid,
            RequireSolarInverter: reqSolar,
            RequireSwimmingPool: reqPool,
            RequireGym: reqGym,
            RequireElevator: reqElevator,
            RequirePetFriendly: reqPet,
            RequireVerifiedDirectLandlord: reqDirectLandlord);

        return (dto, questions);
    }

    /// <summary>
    /// Executes discovery for a specific active paid HouseHuntingRequest across all enabled authorised connectors,
    /// deduplicates, filters deterministically, computes comparable valuations, and notifies new matches (SRS §5.2).
    /// Stops immediately if entitlement is expired (FR-DISC-012, FR-HHF-008).
    /// </summary>
    public async Task<DiscoveryRun> ExecuteDiscoveryForRequestAsync(
        Guid requestId,
        string triggerMode = "ScheduledDaily",
        CancellationToken ct = default)
    {
        var request = await _db.HouseHuntingRequests
            .Include(r => r.Criteria)
            .Include(r => r.PreferredLocations)
            .FirstOrDefaultAsync(r => r.Id == requestId, ct)
            ?? throw new InvalidOperationException("House-hunting request not found.");

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var wallet = await _db.TenantAiCreditWallets.AsNoTracking()
            .FirstOrDefaultAsync(w => w.UserId == request.UserId, ct);
        bool hasPositiveCredits = wallet is not null &&
                                  (isLiveMode
                                      ? (wallet.LiveBalanceCredits > 0m || (wallet.TestBalanceCredits == 0m && wallet.BalanceCredits > 0m))
                                      : wallet.BalanceCredits > 0m);

        var entitlement = request.EntitlementId.HasValue
            ? await _db.HouseHuntingEntitlements.FirstOrDefaultAsync(e => e.Id == request.EntitlementId.Value, ct)
            : await _db.HouseHuntingEntitlements
                .Where(e => e.UserId == request.UserId && e.IsActive && !e.IsCancelledOrRefunded)
                .OrderByDescending(e => e.ExpiresAtUtc)
                .FirstOrDefaultAsync(ct);

        bool hasValidLegacyEntitlement = entitlement is not null &&
                                         entitlement.IsActive &&
                                         !entitlement.IsCancelledOrRefunded &&
                                         entitlement.ExpiresAtUtc > DateTime.UtcNow;

        if (!hasPositiveCredits && !hasValidLegacyEntitlement)
        {
            if (entitlement is not null && entitlement.ExpiresAtUtc <= DateTime.UtcNow)
            {
                entitlement.IsActive = false;
            }
            request.Status = HouseHuntingRequestStatus.Expired;
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("House-hunting discovery requires available AI credits. Purchase AI credits on the portal to activate discovery.");
        }

        int maxResultsPerRun = entitlement?.MaxResultsPerRun > 0 ? entitlement.MaxResultsPerRun : 25;

        var run = new DiscoveryRun
        {
            HouseHuntingRequestId = request.Id,
            TriggeredByUserId = request.UserId,
            TriggerMode = triggerMode,
            StartedAtUtc = DateTime.UtcNow,
            Status = "Running"
        };
        _db.DiscoveryRuns.Add(run);

        var criteria = request.Criteria ?? new HouseHuntingCriteria { HouseHuntingRequestId = request.Id };
        var primaryLocation = request.PreferredLocations.OrderBy(l => l.PriorityRank).FirstOrDefault();

        var searchFilter = new ConnectorSearchFilter(
            State: primaryLocation?.State,
            CityOrLga: null,
            Neighbourhood: null,
            PropertyType: criteria.PropertyType,
            MinBedrooms: criteria.MinBedrooms,
            MaxBedrooms: criteria.MaxBedrooms,
            MinAnnualBudget: criteria.MinBudget,
            MaxAnnualBudget: criteria.MaxBudget);

        var enabledConnectors = await _db.SourceConnectors
            .Include(sc => sc.Source)
            .Where(sc => !sc.IsDisabled && sc.ExtractionEnabled && sc.Source != null && sc.Source.IsEnabled && sc.Source.PermissionStatus == "ApprovedAuthorised")
            .ToListAsync(ct);

        var gatheredCandidates = new List<NormalisedConnectorListing>();
        int internalScanned = 0;
        int externalScanned = 0;

        foreach (var connectorImpl in _connectors)
        {
            SourceConnector? connectorMeta = connectorImpl.ConnectorKey == "InternalMarketplace"
                ? enabledConnectors.FirstOrDefault(c => c.ConnectorImplementationKey == "InternalMarketplace")
                : enabledConnectors.FirstOrDefault(c => c.ConnectorImplementationKey != "InternalMarketplace");

            if (connectorMeta is null && connectorImpl.ConnectorKey != "InternalMarketplace")
                continue;

            try
            {
                var items = await connectorImpl.SearchAsync(searchFilter, ct);
                if (connectorImpl.ConnectorKey == "InternalMarketplace")
                    internalScanned += items.Count;
                else
                    externalScanned += items.Count;

                gatheredCandidates.AddRange(items);

                if (connectorMeta is not null)
                {
                    connectorMeta.LastSuccessfulSyncAtUtc = DateTime.UtcNow;
                    connectorMeta.HealthStatus = ConnectorHealthStatus.Healthy;
                    connectorMeta.ConsecutiveFailures = 0;
                }
            }
            catch (Exception ex)
            {
                if (connectorMeta is not null)
                {
                    connectorMeta.LastFailureAtUtc = DateTime.UtcNow;
                    connectorMeta.ConsecutiveFailures += 1;
                    connectorMeta.HealthStatus = connectorMeta.ConsecutiveFailures >= 3 ? ConnectorHealthStatus.Failing : ConnectorHealthStatus.Degraded;
                    connectorMeta.LastErrorMessage = ex.Message;
                }
            }
        }

        var seenSignatures = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var existingMatchedInternalIds = (await _db.HouseHuntingMatches.AsNoTracking()
            .Where(m => m.HouseHuntingRequestId == request.Id && m.InternalListingId != null)
            .Select(m => m.InternalListingId!.Value)
            .ToListAsync(ct)).ToHashSet();
        var existingMatchedExternalIds = (await _db.HouseHuntingMatches.AsNoTracking()
            .Where(m => m.HouseHuntingRequestId == request.Id && m.ExternalListingId != null)
            .Select(m => m.ExternalListingId!.Value)
            .ToListAsync(ct)).ToHashSet();

        int savedMatches = 0;
        var preferredNeighbourhoods = request.PreferredLocations
            .Select(l => l.Neighbourhood.Trim().ToLowerInvariant())
            .Where(n => !string.IsNullOrEmpty(n))
            .ToHashSet();

        var internalMetadataMap = await _db.PropertyListings.AsNoTracking()
            .Where(l => l.Status == ListingStatus.Published)
            .ToDictionaryAsync(l => l.Id, ct);

        foreach (var cand in gatheredCandidates)
        {
            decimal annualAsk = DeterministicValuationEngine.AnnualiseRent(cand.AskingRent, cand.RentFrequency);
            string sig = $"{cand.State}|{cand.Neighbourhood}|{cand.Bedrooms}|{Math.Round(annualAsk / 50000m)}";
            if (!seenSignatures.Add(sig)) continue;

            var internalListing = cand.InternalListingId.HasValue
                ? internalMetadataMap.GetValueOrDefault(cand.InternalListingId.Value)
                : null;

            bool passesLocation = preferredNeighbourhoods.Count == 0 ||
                                  preferredNeighbourhoods.Contains(cand.Neighbourhood.Trim().ToLowerInvariant()) ||
                                  request.PreferredLocations.Any(l => string.Equals(l.CityOrLga, cand.CityOrLga, StringComparison.OrdinalIgnoreCase));

            bool passesBudget = (!criteria.MaxBudget.HasValue || annualAsk <= criteria.MaxBudget.Value * 1.05m) &&
                                (!criteria.MinBudget.HasValue || annualAsk >= criteria.MinBudget.Value);

            bool passesBeds = (!criteria.MinBedrooms.HasValue || cand.Bedrooms >= criteria.MinBedrooms.Value) &&
                              (!criteria.MaxBedrooms.HasValue || cand.Bedrooms <= criteria.MaxBedrooms.Value) &&
                              (!criteria.MinBathrooms.HasValue || cand.Bathrooms >= criteria.MinBathrooms.Value);

            bool passesMetadata = true;
            if (internalListing is not null)
            {
                if (!string.IsNullOrWhiteSpace(criteria.LettingCategory) &&
                    !string.Equals(internalListing.LettingCategory, criteria.LettingCategory, StringComparison.OrdinalIgnoreCase))
                    passesMetadata = false;
                if (!string.IsNullOrWhiteSpace(criteria.PropertySubtype) &&
                    !internalListing.PropertySubtype.Contains(criteria.PropertySubtype, StringComparison.OrdinalIgnoreCase))
                    passesMetadata = false;
                if (criteria.MinToilets.HasValue && internalListing.Toilets < criteria.MinToilets.Value)
                    passesMetadata = false;
                if (criteria.MinParkingSpaces.HasValue && internalListing.ParkingSpaces < criteria.MinParkingSpaces.Value)
                    passesMetadata = false;
                if (criteria.MaxTotalPackage.HasValue && internalListing.TotalInitialPackage > 0 &&
                    internalListing.TotalInitialPackage > criteria.MaxTotalPackage.Value * 1.05m)
                    passesMetadata = false;
                if (criteria.RequireServiced && !internalListing.IsServiced && internalListing.Furnishing != FurnishingType.Serviced)
                    passesMetadata = false;
                if (criteria.RequireFurnished && internalListing.Furnishing == FurnishingType.Unfurnished)
                    passesMetadata = false;
                if (criteria.RequireNewlyBuilt && !internalListing.IsNewlyBuilt && internalListing.Condition != PropertyCondition.NewlyBuilt)
                    passesMetadata = false;
                if (criteria.RequireBoysQuarters && !internalListing.HasBoysQuarters)
                    passesMetadata = false;
                if (criteria.RequireSwimmingPool && !internalListing.HasSwimmingPool)
                    passesMetadata = false;
                if (criteria.RequireGym && !internalListing.HasGym)
                    passesMetadata = false;
                if (criteria.RequireElevator && !internalListing.HasElevator)
                    passesMetadata = false;
                if (criteria.RequireVerifiedDirectLandlord && !string.Equals(internalListing.AttributionType, "DirectLandlord", StringComparison.OrdinalIgnoreCase))
                    passesMetadata = false;
            }

            bool passed = passesLocation && passesBudget && passesBeds && passesMetadata;
            _db.DiscoveryRunItems.Add(new DiscoveryRunItem
            {
                DiscoveryRunId = run.Id,
                InternalListingId = cand.InternalListingId,
                ExternalListingId = cand.ExternalListingId,
                PassedHardFilters = passed,
                FilterOutcomeReason = passed ? "Matched deterministic criteria" : "Filtered out by location/budget/bedroom constraint"
            });

            if (!passed) continue;
            if (cand.InternalListingId.HasValue && existingMatchedInternalIds.Contains(cand.InternalListingId.Value))
                continue;
            if (cand.ExternalListingId.HasValue && existingMatchedExternalIds.Contains(cand.ExternalListingId.Value))
                continue;
            if (savedMatches >= maxResultsPerRun)
                break;

            var valuation = await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
                SubjectTitle: cand.Title,
                State: cand.State,
                CityOrLga: cand.CityOrLga,
                Neighbourhood: cand.Neighbourhood,
                EstateName: cand.EstateName,
                PropertyType: cand.PropertyType,
                Condition: cand.Condition,
                Furnishing: cand.Furnishing,
                Bedrooms: cand.Bedrooms,
                Bathrooms: cand.Bathrooms,
                FloorAreaSqm: cand.FloorAreaSqm,
                AskingRent: cand.AskingRent,
                RentFrequency: cand.RentFrequency,
                Latitude: cand.Latitude,
                Longitude: cand.Longitude,
                InternalListingId: cand.InternalListingId,
                ExternalListingId: cand.ExternalListingId), ct);

            _db.PropertyValuations.Add(valuation);

            decimal matchScore = 75m;
            if (preferredNeighbourhoods.Contains(cand.Neighbourhood.Trim().ToLowerInvariant())) matchScore += 15m;
            if (valuation.Classification is PriceClassification.Low or PriceClassification.Moderate) matchScore += 10m;
            matchScore = Math.Clamp(matchScore, 0m, 100m);

            var match = new HouseHuntingMatch
            {
                HouseHuntingRequestId = request.Id,
                InternalListingId = cand.InternalListingId,
                ExternalListingId = cand.ExternalListingId,
                ValuationId = valuation.Id,
                DiscoveryRunId = run.Id,
                MatchScore = matchScore,
                PriceClassification = valuation.Classification,
                ValuationConfidence = valuation.Confidence,
                SourceAttribution = cand.AttributionText,
                AlertSent = true
            };
            _db.HouseHuntingMatches.Add(match);
            savedMatches++;
        }

        run.InternalCandidatesScanned = internalScanned;
        run.ExternalCandidatesScanned = externalScanned;
        run.NewMatchesSaved = savedMatches;
        run.CompletedAtUtc = DateTime.UtcNow;
        run.Status = "Completed";

        request.LastDiscoveryRunAtUtc = DateTime.UtcNow;
        request.NextScheduledDiscoveryAtUtc = DateTime.UtcNow.AddDays(1);

        await _db.SaveChangesAsync(ct);

        if (savedMatches > 0)
        {
            await _notifications.NotifyUserAsync(
                request.UserId, null,
                "NewPropertyMatch",
                $"{savedMatches} New AI-Evaluated Property Match(es)",
                $"Your daily discovery for '{request.Title}' found {savedMatches} new matching property listing(s) with comparable rental assessments.",
                $"Oga-Landlord found {savedMatches} new property match(es) for your search.",
                $"/tenant?tab=house-hunting", $"hh-run-{run.Id}", ct);
        }

        return run;
    }

    public async Task<int> ExpireElapsedEntitlementsJobAsync(CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var expired = await _db.HouseHuntingEntitlements
            .Where(e => e.IsActive && e.ExpiresAtUtc <= now)
            .ToListAsync(ct);

        foreach (var ent in expired)
        {
            ent.IsActive = false;
            var activeRequests = await _db.HouseHuntingRequests
                .Where(r => r.EntitlementId == ent.Id && r.Status == HouseHuntingRequestStatus.Active)
                .ToListAsync(ct);

            foreach (var req in activeRequests)
            {
                req.Status = HouseHuntingRequestStatus.Expired;
            }
        }

        if (expired.Count > 0)
            await _db.SaveChangesAsync(ct);

        return expired.Count;
    }
}
