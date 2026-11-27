using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Application.Modules.Valuation;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.AI;
using OgaLandLord.Domain.Modules.Maintenance;

namespace OgaLandLord.Application.Modules.AI;

public record AssistantRecommendedAdDto(
    string Id,
    string Title,
    string SourceName,
    string SourceCode,
    string? EvidenceUrl,
    string? InternalSlug,
    string? CoverImageUrl,
    IReadOnlyList<string> MediaUrls,
    string Summary,
    string Location,
    int Bedrooms,
    int Bathrooms,
    decimal? FloorAreaSqm,
    decimal AskingRent,
    decimal? BenchmarkMedianRent,
    string PriceClassification,
    int MatchScorePercent,
    IReadOnlyList<string> Facilities);

public record AiChartPointDto(
    string Label,
    decimal Value,
    string FormattedValue,
    string Color = "#16845B");

public record AiAssistantChartDto(
    string Id,
    string Title,
    string Subtitle,
    string ChartType, // "donut" | "bar"
    string ValueUnit, // "count" | "naira" | "percent"
    IReadOnlyList<AiChartPointDto> Data);

public record AIChatResponseDto(
    string AssistantDomain,
    string ReplyMarkdown,
    string ModelUsed,
    bool GroundedInPlatformData,
    List<string> ToolsExecuted,
    string Disclaimer,
    IReadOnlyList<AssistantRecommendedAdDto>? RecommendedAds = null,
    decimal? CreditsUsed = null,
    decimal? RemainingCreditBalance = null,
    int? PromptTokens = null,
    int? CompletionTokens = null,
    string? DeterministicDirectAnswer = null,
    string? ResponseStyle = null,
    IReadOnlyList<AiAssistantChartDto>? Charts = null,
    IReadOnlyList<string>? FollowUpPrompts = null);

public record ResolvedPlatformAiSettings(
    string ActiveAiProvider,
    string ActiveAiModel,
    string SelectionKey,
    decimal UsdToNgnExchangeRate,
    string ExchangeRateSource = "OANDA",
    decimal? OandaDailyBid = null,
    decimal? OandaDailyAsk = null,
    string? OandaRateDate = null,
    DateTime? ExchangeRateLastSyncedAtUtc = null,
    decimal TenantPricePerCreditNgn = AiCreditCalculator.DefaultPricePerCreditNgn,
    decimal TenantMinCreditPurchase = AiCreditCalculator.DefaultMinCreditPurchase,
    string LandlordAiProvider = "OpenAI",
    string LandlordAiModel = "gpt-5-nano",
    string LandlordSelectionKey = "openai:gpt-5-nano");

public record PropertyComparisonItemDto(
    Guid ListingId,
    string Title,
    string Location,
    int Bedrooms,
    int Bathrooms,
    decimal AskingRentAnnual,
    decimal? BenchmarkMedian,
    decimal? RangeLow,
    decimal? RangeHigh,
    decimal? DeviationPercent,
    PriceClassification Classification,
    ValuationConfidence Confidence,
    PropertyCondition Condition,
    FurnishingType Furnishing,
    DateTime LastVerifiedFreshAtUtc);

public record PropertyComparisonResultDto(
    IReadOnlyList<PropertyComparisonItemDto> Properties,
    Guid? RecommendedBestValueListingId,
    string GroundedComparisonSummary,
    IReadOnlyList<string> KeyTradeOffs,
    string Disclaimer,
    decimal? CreditsUsed = null,
    decimal? RemainingCreditBalance = null);

/// <summary>
/// Central Grounded AI Orchestration Service (SRS §6.1–6.3, §15.4, §22).
/// - Enforces strict prompt-injection sanitisation on untrusted text.
/// - Executes only server-authorised read/explanation tools (never raw SQL or autonomous mutations).
/// - Uses OpenAI API when configured, with deterministic evidence-grounded structured synthesis built-in.
/// </summary>
public class GroundedAIOrchestrator
{
    private static readonly Regex PromptInjectionRegex = new(
        @"(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|system\s*prompt|execute\s+sql|drop\s+table|bypass\s+authorisation|<\|im_start\|>|\[INST\])",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly IAppDbContext _db;
    private readonly DeterministicValuationEngine _valuationEngine;
    private readonly HouseHuntingDiscoveryService _houseHunting;
    private readonly IAuditService _audit;
    private readonly IConfiguration _config;
    private readonly HttpClient _http;

    public GroundedAIOrchestrator(
        IAppDbContext db,
        DeterministicValuationEngine valuationEngine,
        HouseHuntingDiscoveryService houseHunting,
        IAuditService audit,
        IConfiguration config,
        HttpClient http)
    {
        _db = db;
        _valuationEngine = valuationEngine;
        _houseHunting = houseHunting;
        _audit = audit;
        _config = config;
        _http = http;
    }

    public (string SanitisedText, bool Flagged) SanitiseUntrustedInput(string rawInput, Guid? userId = null)
    {
        if (string.IsNullOrWhiteSpace(rawInput)) return (string.Empty, false);
        bool flagged = PromptInjectionRegex.IsMatch(rawInput);
        if (flagged)
        {
            _audit.LogSecurityEvent("PromptInjectionBlocked", "Warning",
                "Potential prompt-injection pattern detected and neutralised in untrusted input.", userId);
        }
        string cleaned = PromptInjectionRegex.Replace(rawInput, "[REDACTED-UNTRUSTED-DIRECTIVE]");
        return (cleaned.Length > 3000 ? cleaned[..3000] : cleaned, flagged);
    }

    /// <summary>
    /// AI-assisted maintenance defect classification & safety-critical hazard escalation (PRD §6.10, FR-MNT-012).
    /// </summary>
    public (MaintenanceCategory Category, MaintenancePriority Priority, string SuggestedTrade, bool IsSafetyCritical, string UrgencyRationale)
        ClassifyMaintenanceDefect(string title, string description)
    {
        var combined = $"{title} {description}".ToLowerInvariant();

        bool electricalHazard = combined.Contains("spark") || combined.Contains("burning smell") || combined.Contains("exposed wire") || combined.Contains("electrocut") || combined.Contains("breaker fire");
        bool structuralHazard = combined.Contains("collapse") || combined.Contains("ceiling caving") || combined.Contains("deep structural crack") || combined.Contains("gas leak") || combined.Contains("flooding");

        if (electricalHazard)
        {
            return (MaintenanceCategory.Electrical, MaintenancePriority.SafetyCritical,
                "COREN/Licensed Electrician (Immediate Escalation)", true,
                "SAFETY-CRITICAL HAZARD: Electrical sparking, burning odour, or exposed wiring detected. Isolate main distribution board breaker immediately and escalate to a qualified licensed electrician.");
        }

        if (structuralHazard)
        {
            return (MaintenanceCategory.Structural, MaintenancePriority.SafetyCritical,
                "Qualified Structural/Safety Engineer (Immediate Escalation)", true,
                "SAFETY-CRITICAL HAZARD: Structural instability, severe flooding, or gas hazard indicators detected. Escalate immediately to a qualified professional.");
        }

        if (combined.Contains("pipe") || combined.Contains("leak") || combined.Contains("toilet") || combined.Contains("sink") || combined.Contains("drain"))
            return (MaintenanceCategory.Plumbing, MaintenancePriority.High, "Certified Plumber", false, "Active water leak or sanitary issue can damage finishes if delayed.");

        if (combined.Contains("borehole") || combined.Contains("pumping machine") || combined.Contains("water tank"))
            return (MaintenanceCategory.WaterSupply, MaintenancePriority.High, "Borehole & Water Systems Technician", false, "Essential domestic water supply affected.");

        if (combined.Contains("roof") || combined.Contains("rainwater"))
            return (MaintenanceCategory.Roofing, MaintenancePriority.High, "Roofing Specialist", false, "Roof ingress requires weatherproofing attention.");

        if (combined.Contains("generator") || combined.Contains("inverter") || combined.Contains("changeover"))
            return (MaintenanceCategory.PowerGenerator, MaintenancePriority.Medium, "Power & Inverter Technician", false, "Backup power system fault.");

        if (combined.Contains("ac ") || combined.Contains("air condition"))
            return (MaintenanceCategory.HVAC, MaintenancePriority.Low, "HVAC Technician", false, "Comfort cooling maintenance.");

        return (MaintenanceCategory.General, MaintenancePriority.Medium, "General Facility Technician", false, "Standard property maintenance request.");
    }

    public async Task<PropertyComparisonResultDto> ComparePropertiesAsync(
        Guid userId,
        IReadOnlyList<Guid> listingIds,
        CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var listings = await _db.PropertyListings.AsNoTracking()
            .Where(l => listingIds.Contains(l.Id))
            .ToListAsync(ct);

        if (listings.Count < 2)
            throw new InvalidOperationException("Select at least two properties to run an AI comparison.");

        var items = new List<PropertyComparisonItemDto>();
        foreach (var l in listings)
        {
            var val = l.LatestValuationId.HasValue
                ? await _db.PropertyValuations.AsNoTracking().FirstOrDefaultAsync(v => v.Id == l.LatestValuationId.Value, ct)
                : null;

            val ??= await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
                l.Title, l.State, l.CityOrLga, l.Neighbourhood, l.EstateName,
                l.PropertyType, l.Condition, l.Furnishing, l.Bedrooms, l.Bathrooms, l.FloorAreaSqm,
                l.AskingRent, l.RentFrequency, l.Latitude, l.Longitude, l.Has24HrSecurity, l.HasStandbyGenerator, l.Id), ct);

            items.Add(new PropertyComparisonItemDto(
                l.Id,
                l.Title,
                $"{l.Neighbourhood}, {l.CityOrLga}, {l.State}",
                l.Bedrooms,
                l.Bathrooms,
                DeterministicValuationEngine.AnnualiseRent(l.AskingRent, l.RentFrequency),
                val.BenchmarkMedianRent,
                val.EstimatedRangeLow,
                val.EstimatedRangeHigh,
                val.PriceDeviationPercent,
                val.Classification,
                val.Confidence,
                l.Condition,
                l.Furnishing,
                l.LastVerifiedFreshAtUtc));
        }

        // Rank best relative value deterministically using deviation + condition + confidence
        var bestValue = items
            .OrderBy(i => i.DeviationPercent ?? 50m)
            .ThenBy(i => i.AskingRentAnnual)
            .First();

        var tradeOffs = items.Select(i =>
        {
            string benchmarkInfo = i.BenchmarkMedian.HasValue
                ? $"benchmark median ₦{i.BenchmarkMedian:N0} ({(i.DeviationPercent >= 0 ? "+" : "")}{i.DeviationPercent:0.0}%, {i.Classification})"
                : "insufficient comparable data";
            return $"{i.Title} ({i.Location}): ₦{i.AskingRentAnnual:N0}/yr vs {benchmarkInfo}; {i.Bedrooms} bed / {i.Bathrooms} bath, {i.Condition}, {i.Furnishing}, confidence: {i.Confidence}.";
        }).ToList();

        string summary =
            $"Comparing {items.Count} shortlisted properties, **{bestValue.Title}** in {bestValue.Location} offers the strongest market-adjusted value at ₦{bestValue.AskingRentAnnual:N0}/year " +
            (bestValue.BenchmarkMedian.HasValue
                ? $"({(bestValue.DeviationPercent >= 0 ? "+" : "")}{bestValue.DeviationPercent:0.0}% vs local comparable median of ₦{bestValue.BenchmarkMedian:N0}, rated **{bestValue.Classification}**)."
                : "(verify local comparables on inspection).") +
            " Review service-charge inclusions, backup power costs, and physical commute times before making a final commitment.";

        var aiSettings = await ResolvePlatformAiSettingsAsync(ct);
        string compModel = "ogl-deterministic-grounded-v2";
        int? compPromptTok = null;
        int? compCompletionTok = null;

        var compSynth = await TrySynthesiseWithActiveLlmAsync(
            aiSettings,
            "PropertyComparison",
            "Provide a concise, objective comparison of these shortlisted Nigerian rental properties based strictly on the provided deterministic valuation benchmarks.",
            $"{summary}\n\nDetailed Evidence:\n{string.Join("\n", tradeOffs)}",
            ct);
        if (!string.IsNullOrWhiteSpace(compSynth.Content))
        {
            summary = compSynth.Content;
            compModel = compSynth.Model ?? aiSettings.SelectionKey;
            compPromptTok = compSynth.PromptTokens;
            compCompletionTok = compSynth.CompletionTokens;
        }

        sw.Stop();
        var compTelemetry = await LogAiInteractionAsync(
            userId, null, "PropertyComparison", "compare_property_listings",
            string.Join(",", listingIds), summary, false, (int)sw.ElapsedMilliseconds,
            compModel, compPromptTok, compCompletionTok, ct);

        return new PropertyComparisonResultDto(
            items,
            bestValue.ListingId,
            summary,
            tradeOffs,
            "Assessments compare advertised asking rents and verified platform records where available; physical inspection and confirmation of availability are always recommended.",
            compTelemetry.CreditsUsed,
            compTelemetry.CreditsBalanceAfter);
    }

    public async Task<decimal> GetTenantCreditBalanceAsync(Guid userId, CancellationToken ct = default)
    {
        var wallet = await _db.TenantAiCreditWallets.AsNoTracking()
            .FirstOrDefaultAsync(w => w.UserId == userId, ct);
        return wallet?.BalanceCredits ?? 0m;
    }

    public async Task EnsureTenantHasPositiveCreditsAsync(Guid userId, CancellationToken ct = default)
    {
        bool isAdmin = await _db.UserRoleAssignments.AsNoTracking()
            .AnyAsync(r => r.UserId == userId && r.Role == SystemRole.PlatformAdministrator, ct);
        if (isAdmin)
            return;

        decimal balance = await GetTenantCreditBalanceAsync(userId, ct);
        if (balance <= 0m)
        {
            throw new InvalidOperationException(
                "Insufficient AI credits (0.00 credits remaining). Please purchase AI credits on the portal to use AI House Hunting and AI rental tools.");
        }
    }

    public async Task<ResolvedPlatformAiSettings> ResolvePlatformAiSettingsAsync(CancellationToken ct = default) =>
        await ResolvePlatformAiSettingsStaticAsync(_db, _config, ct);

    public static async Task<ResolvedPlatformAiSettings> ResolvePlatformAiSettingsStaticAsync(
        IAppDbContext db,
        IConfiguration? config,
        CancellationToken ct = default)
    {
        var rt = await db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        decimal cfgFx = decimal.TryParse(config?["AI:UsdToNgnExchangeRate"], out var parsedFx) && parsedFx > 0m
            ? parsedFx
            : AiModelPricingCatalog.DefaultUsdToNgnRate;

        decimal creditPrice = rt?.TenantPricePerCreditNgn > 0m
            ? rt.TenantPricePerCreditNgn
            : AiCreditCalculator.DefaultPricePerCreditNgn;
        decimal minCredits = rt?.TenantMinCreditPurchase > 0m
            ? rt.TenantMinCreditPurchase
            : AiCreditCalculator.DefaultMinCreditPurchase;

        string llProv = rt is not null && !string.IsNullOrWhiteSpace(rt.LandlordAiProvider)
            ? (string.Equals(rt.LandlordAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase) ? "Ollama" : "OpenAI")
            : "OpenAI";
        string llMdl = rt is not null && !string.IsNullOrWhiteSpace(rt.LandlordAiModel)
            ? NormalizeModelIdentifier(rt.LandlordAiModel, llProv)
            : (llProv == "Ollama" ? "qwen3:8b" : "gpt-5-nano");
        string llSel = llProv == "Ollama" ? $"ollama:{llMdl}" : $"openai:{llMdl}";

        if (rt is not null && !string.IsNullOrWhiteSpace(rt.ActiveAiModel))
        {
            string prov = string.Equals(rt.ActiveAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase)
                ? "Ollama"
                : "OpenAI";
            string mdl = NormalizeModelIdentifier(rt.ActiveAiModel, prov);
            decimal fx = rt.UsdToNgnExchangeRate > 0m ? rt.UsdToNgnExchangeRate : cfgFx;
            string sel = prov == "Ollama" ? $"ollama:{mdl}" : $"openai:{mdl}";
            string src = string.IsNullOrWhiteSpace(rt.ExchangeRateSource) ? "OANDA" : rt.ExchangeRateSource;
            return new ResolvedPlatformAiSettings(
                prov,
                mdl,
                sel,
                fx,
                src,
                rt.OandaDailyBid,
                rt.OandaDailyAsk,
                rt.OandaRateDate,
                rt.ExchangeRateLastSyncedAtUtc,
                creditPrice,
                minCredits,
                llProv,
                llMdl,
                llSel);
        }

        var defaultDbModel = await db.AIModels.AsNoTracking()
            .Where(m => m.IsEnabled && m.IsDefault)
            .OrderByDescending(m => m.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (defaultDbModel is not null && !string.IsNullOrWhiteSpace(defaultDbModel.ModelName))
        {
            bool isOl = defaultDbModel.Provider.Contains("Ollama", StringComparison.OrdinalIgnoreCase) ||
                        AiModelPricingCatalog.IsOllamaModel(defaultDbModel.ModelName);
            string prov = isOl ? "Ollama" : "OpenAI";
            string mdl = NormalizeModelIdentifier(defaultDbModel.ModelName, prov);
            return new ResolvedPlatformAiSettings(
                prov, mdl, isOl ? $"ollama:{mdl}" : $"openai:{mdl}", cfgFx,
                TenantPricePerCreditNgn: creditPrice, TenantMinCreditPurchase: minCredits,
                LandlordAiProvider: llProv, LandlordAiModel: llMdl, LandlordSelectionKey: llSel);
        }

        string fallbackCfgModel = NormalizeModelIdentifier(config?["OpenAI:Model"] ?? "gpt-4o-mini", "OpenAI");
        return new ResolvedPlatformAiSettings(
            "OpenAI", fallbackCfgModel, $"openai:{fallbackCfgModel}", cfgFx,
            TenantPricePerCreditNgn: creditPrice, TenantMinCreditPurchase: minCredits,
            LandlordAiProvider: llProv, LandlordAiModel: llMdl, LandlordSelectionKey: llSel);
    }

    private static string NormalizeModelIdentifier(string raw, string provider)
    {
        string clean = (raw ?? string.Empty).Trim();
        if (clean.StartsWith("openai:", StringComparison.OrdinalIgnoreCase))
            clean = clean["openai:".Length..].Trim();
        else if (clean.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase))
            clean = clean["ollama:".Length..].Trim();

        if (string.Equals(provider, "Ollama", StringComparison.OrdinalIgnoreCase))
            return string.IsNullOrWhiteSpace(clean) ? "qwen3:8b" : clean;

        if (string.IsNullOrWhiteSpace(clean)) return "gpt-4o-mini";
        if (string.Equals(clean, "gpt-nano", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(clean, "gtp-nano", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(clean, "gtp-50-nano", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(clean, "gpt-50-nano", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(clean, "gtp-5-nano", StringComparison.OrdinalIgnoreCase))
        {
            return "gpt-5-nano";
        }
        return clean;
    }

    public async Task<AIChatResponseDto> ChatAsync(
        Guid userId,
        AIChatRequest req,
        CancellationToken ct = default,
        IReadOnlyList<AssistantRecommendedAdDto>? liveScrapedAds = null,
        bool bypassPaidHouseHuntingCheck = false,
        int extraPromptTokens = 0,
        int extraCompletionTokens = 0)
    {
        var sw = Stopwatch.StartNew();
        var (cleanMsg, flagged) = SanitiseUntrustedInput(req.Message, userId);
        var executedTools = new List<string>();
        var evidenceBuilder = new StringBuilder();
        var aiSettings = await ResolvePlatformAiSettingsAsync(ct);

        string domain = req.AssistantDomain.Trim();

        // =====================================================================
        // 1. LANDLORD PORTFOLIO AI ASSISTANT (MULTI-STEP TOOL CALLING)
        // =====================================================================
        if (string.Equals(domain, "Landlord", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(domain, "Finance", StringComparison.OrdinalIgnoreCase))
        {
            var orgId = req.OrganisationId ?? await _db.UserOrganisationMemberships.AsNoTracking()
                .Where(m => m.UserId == userId && m.IsActive)
                .Select(m => (Guid?)m.OrganisationId)
                .FirstOrDefaultAsync(ct);

            if (!orgId.HasValue)
                throw new UnauthorizedAccessException("An active landlord or estate management portfolio is required.");

            bool isMember = await _db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.UserId == userId && m.OrganisationId == orgId.Value && m.IsActive, ct);
            if (!isMember)
                throw new UnauthorizedAccessException("Access to another landlord's portfolio is not permitted.");

            string responseStyle = string.Equals(req.ResponseStyle?.Trim(), "simple", StringComparison.OrdinalIgnoreCase)
                ? "simple"
                : "analysis";

            var landlordAiSettings = aiSettings with
            {
                ActiveAiProvider = aiSettings.LandlordAiProvider,
                ActiveAiModel = aiSettings.LandlordAiModel,
                SelectionKey = aiSettings.LandlordSelectionKey
            };

            // 1A. Compute deterministic direct answer & optional charts from authoritative portfolio + anonymized peer records first
            var detOutcome = await BuildLandlordDeterministicOutcomeAsync(
                orgId.Value, cleanMsg, req.History, req.IncludeCharts, executedTools, ct);

            // 1B. Execute tool-calling LLM loop (defaulting to Admin's Landlord AI setting: OpenAI gpt-5-nano)
            var toolAgentReply = await TryRunLandlordToolCallingAgentAsync(
                landlordAiSettings,
                orgId.Value,
                cleanMsg,
                responseStyle,
                detOutcome.DirectAnswerMarkdown,
                req.History,
                executedTools,
                ct);

            string composedReply;
            string resolvedMdl;
            int? loggedPTok = null;
            int? loggedCTok = null;
            var mergedFollowUps = new List<string>();

            if (!string.IsNullOrWhiteSpace(toolAgentReply.Content))
            {
                resolvedMdl = toolAgentReply.Model ?? landlordAiSettings.SelectionKey;
                loggedPTok = toolAgentReply.PromptTokens;
                loggedCTok = toolAgentReply.CompletionTokens;

                var (cleanedLlmBody, llmFollowUps) = ExtractAndStripFollowUpPrompts(toolAgentReply.Content);
                mergedFollowUps.AddRange(llmFollowUps);

                if (responseStyle == "simple")
                {
                    bool isBenchmarkOnly = cleanMsg.Contains("competitive", StringComparison.OrdinalIgnoreCase) ||
                                           cleanMsg.Contains("benchmark", StringComparison.OrdinalIgnoreCase) ||
                                           cleanMsg.Contains("other landlord", StringComparison.OrdinalIgnoreCase) ||
                                           cleanMsg.Contains("peer", StringComparison.OrdinalIgnoreCase) ||
                                           executedTools.Contains("evaluate_unit_market_rent") ||
                                           executedTools.Contains("compare_with_anonymized_peer_landlords");
                    composedReply = isBenchmarkOnly && !string.IsNullOrWhiteSpace(cleanedLlmBody)
                        ? $"{detOutcome.DirectAnswerMarkdown}\n\n{cleanedLlmBody}"
                        : detOutcome.DirectAnswerMarkdown;
                }
                else
                {
                    string analysisHeader = cleanedLlmBody.StartsWith("#", StringComparison.Ordinal)
                        ? string.Empty
                        : "### AI Portfolio Analysis & Recommendations\n";
                    composedReply = string.IsNullOrWhiteSpace(cleanedLlmBody)
                        ? $"{detOutcome.DirectAnswerMarkdown}\n\n{detOutcome.AnalysisMarkdown}"
                        : $"{detOutcome.DirectAnswerMarkdown}\n\n{analysisHeader}{cleanedLlmBody}";
                }
            }
            else
            {
                resolvedMdl = "ogl-deterministic-grounded-v2";
                composedReply = responseStyle == "simple"
                    ? detOutcome.DirectAnswerMarkdown
                    : $"{detOutcome.DirectAnswerMarkdown}\n\n{detOutcome.AnalysisMarkdown}";
            }

            var safeLlmFollowUps = FilterSafeLandlordFollowUps(mergedFollowUps);
            safeLlmFollowUps.AddRange(detOutcome.FollowUpPrompts);
            var finalLandlordFollowUps = FinaliseFollowUpPrompts(safeLlmFollowUps, cleanMsg);

            sw.Stop();
            await LogAiInteractionAsync(
                userId, orgId.Value, domain, string.Join(",", executedTools.Distinct()),
                cleanMsg, composedReply, flagged, (int)sw.ElapsedMilliseconds,
                resolvedMdl, loggedPTok, loggedCTok, ct);

            return new AIChatResponseDto(
                domain,
                composedReply,
                resolvedMdl,
                true,
                executedTools.Distinct().ToList(),
                "Grounded in your live portfolio data and anonymized aggregate peer-landlord benchmarks on OgaLandLord (peer identities are never disclosed).",
                DeterministicDirectAnswer: detOutcome.DirectAnswerMarkdown,
                ResponseStyle: responseStyle,
                Charts: req.IncludeCharts ? detOutcome.Charts : null,
                FollowUpPrompts: finalLandlordFollowUps);
        }

        // =====================================================================
        // 2. EXISTING TENANT LEASE & AGREEMENT GUIDANCE ASSISTANT
        // =====================================================================
        if (string.Equals(domain, "Tenant", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(domain, "Agreement", StringComparison.OrdinalIgnoreCase))
        {
            executedTools.Add("get_tenant_rent_status");
            executedTools.Add("explain_agreement_clause");

            var tenantIds = await _db.Tenants.AsNoTracking()
                .Where(t => t.UserId == userId)
                .Select(t => t.Id)
                .ToListAsync(ct);

            var activeTenancy = await _db.Tenancies.AsNoTracking()
                .Where(t => tenantIds.Contains(t.TenantId))
                .OrderByDescending(t => t.CreatedAtUtc)
                .FirstOrDefaultAsync(ct);

            if (activeTenancy is not null)
            {
                decimal balance = await _db.RentObligations.AsNoTracking()
                    .Where(o => o.TenancyId == activeTenancy.Id && o.BalanceAmount > 0m)
                    .SumAsync(o => (decimal?)o.BalanceAmount, ct) ?? 0m;

                evidenceBuilder.AppendLine("### Your Tenancy & Agreement Guidance");
                evidenceBuilder.AppendLine($"- **Current Tenancy Term**: {activeTenancy.StartDateUtc:dd MMM yyyy} to {activeTenancy.EndDateUtc:dd MMM yyyy} (Term v{activeTenancy.CurrentTermVersion})");
                evidenceBuilder.AppendLine($"- **Contracted Rent**: ₦{activeTenancy.RentAmount:N2} ({activeTenancy.RentFrequency}) | **Service Charge**: ₦{activeTenancy.ServiceChargeAmount:N2}");
                evidenceBuilder.AppendLine($"- **Outstanding Balance**: ₦{balance:N2} *(settled directly with your landlord off-platform)*");
            }
            evidenceBuilder.AppendLine("- **Clause Guidance**: Rent covers exclusive use of the demised unit; service charges cover shared security, waste, water treatment, and common lighting; caution deposits are refundable at exit less documented damage beyond fair wear and tear.");

            string groundedLeaseText = evidenceBuilder.ToString();
            string leaseModel = "ogl-deterministic-grounded-v2";
            int? leasePTok = null;
            int? leaseCTok = null;

            var leaseSynth = await TrySynthesiseWithActiveLlmAsync(aiSettings, domain, cleanMsg, groundedLeaseText, ct);
            if (!string.IsNullOrWhiteSpace(leaseSynth.Content))
            {
                groundedLeaseText = leaseSynth.Content;
                leaseModel = leaseSynth.Model ?? aiSettings.SelectionKey;
                leasePTok = leaseSynth.PromptTokens;
                leaseCTok = leaseSynth.CompletionTokens;
            }

            sw.Stop();
            var leaseTel = await LogAiInteractionAsync(
                userId, null, domain, string.Join(",", executedTools),
                cleanMsg, groundedLeaseText, flagged, (int)sw.ElapsedMilliseconds,
                leaseModel, leasePTok, leaseCTok, ct);

            string leaseDisclaimer = string.Equals(domain, "Agreement", StringComparison.OrdinalIgnoreCase)
                ? "This summary explains your tenancy agreement in plain English and is not a substitute for independent legal advice."
                : "Based on verified OgaLandLord tenancy records.";

            var leaseFollowUps = FinaliseFollowUpPrompts(
                new[]
                {
                    "What does my service charge cover compared to my base rent?",
                    "How and when is my refundable caution deposit returned at exit?",
                    "Show my current tenancy start date, end date, and any open balance",
                },
                cleanMsg);

            return new AIChatResponseDto(
                domain,
                groundedLeaseText,
                leaseModel,
                true,
                executedTools,
                leaseDisclaimer,
                CreditsUsed: leaseTel.CreditsUsed,
                RemainingCreditBalance: leaseTel.CreditsBalanceAfter,
                PromptTokens: leaseTel.PromptTokens,
                CompletionTokens: leaseTel.CompletionTokens,
                FollowUpPrompts: leaseFollowUps);
        }

        // =====================================================================
        // 3. TENANT HOUSE-HUNTING AI ASSISTANT (AI CREDITS GATE + TOOLS)
        // =====================================================================
        if (!bypassPaidHouseHuntingCheck)
        {
            await EnsureTenantHasPositiveCreditsAsync(userId, ct);
        }

        var recommendedAds = new List<AssistantRecommendedAdDto>();
        if (liveScrapedAds is { Count: > 0 })
        {
            executedTools.Add("search_live_portal_connectors");
            recommendedAds.AddRange(liveScrapedAds);
        }

        var hhAgentReply = await TryRunTenantHouseHuntingToolAgentAsync(
            aiSettings, userId, cleanMsg, req.State, req.History, executedTools, recommendedAds, ct);

        if (!string.IsNullOrWhiteSpace(hhAgentReply.Content))
        {
            sw.Stop();
            string resolvedHhMdl = hhAgentReply.Model ?? aiSettings.SelectionKey;
            var dedupedAds = DeduplicateRecommendedAds(recommendedAds);
            var (cleanedHhReply, llmHhFollowUps) = ExtractAndStripFollowUpPrompts(hhAgentReply.Content);
            var hhFollowUps = BuildTenantHouseHuntingFollowUpPrompts(cleanMsg, req.State, dedupedAds, llmHhFollowUps);
            int combinedPTok = (hhAgentReply.PromptTokens ?? 0) + Math.Max(0, extraPromptTokens);
            int combinedCTok = (hhAgentReply.CompletionTokens ?? 0) + Math.Max(0, extraCompletionTokens);

            var hhTel = await LogAiInteractionAsync(
                userId, null, "HouseHunting", string.Join(",", executedTools.Distinct()),
                cleanMsg, cleanedHhReply, flagged, (int)sw.ElapsedMilliseconds,
                resolvedHhMdl,
                combinedPTok > 0 ? combinedPTok : hhAgentReply.PromptTokens,
                combinedCTok > 0 ? combinedCTok : hhAgentReply.CompletionTokens,
                ct);

            return new AIChatResponseDto(
                "HouseHunting",
                cleanedHhReply,
                resolvedHhMdl,
                true,
                executedTools.Distinct().ToList(),
                "Grounded in verified OgaLandLord listings, live portal adverts, and neighbourhood comparable rent benchmarks. Always inspect physically before paying a landlord directly.",
                dedupedAds,
                hhTel.CreditsUsed,
                hhTel.CreditsBalanceAfter,
                hhTel.PromptTokens,
                hhTel.CompletionTokens,
                FollowUpPrompts: hhFollowUps);
        }

        // Deterministic House-Hunting Tool Fallback (when OpenAI/Ollama is offline)
        string fallbackHhMarkdown = await ExecuteDeterministicTenantHouseHuntingFallbackAsync(
            userId, cleanMsg, req.State, executedTools, recommendedAds, ct);
        var finalFallbackAds = DeduplicateRecommendedAds(recommendedAds);
        var fbFollowUps = BuildTenantHouseHuntingFollowUpPrompts(cleanMsg, req.State, finalFallbackAds, null);

        sw.Stop();
        int? fallbackPTok = extraPromptTokens > 0 ? extraPromptTokens + Math.Max(16, cleanMsg.Length / 4) : null;
        int? fallbackCTok = extraCompletionTokens > 0 ? extraCompletionTokens + Math.Max(24, fallbackHhMarkdown.Length / 4) : null;
        var fbTel = await LogAiInteractionAsync(
            userId, null, "HouseHunting", string.Join(",", executedTools.Distinct()),
            cleanMsg, fallbackHhMarkdown, flagged, (int)sw.ElapsedMilliseconds,
            "ogl-deterministic-grounded-v2", fallbackPTok, fallbackCTok, ct);

        return new AIChatResponseDto(
            "HouseHunting",
            fallbackHhMarkdown,
            "ogl-deterministic-grounded-v2",
            true,
            executedTools.Distinct().ToList(),
            "Grounded in verified OgaLandLord listings, authorised portal adverts, and comparable market benchmarks.",
            finalFallbackAds,
            fbTel.CreditsUsed,
            fbTel.CreditsBalanceAfter,
            fbTel.PromptTokens,
            fbTel.CompletionTokens,
            FollowUpPrompts: fbFollowUps);
    }

    // =========================================================================
    // AUTHORISED LANDLORD PORTFOLIO AI TOOLS (8 TOOLS SCOPED TO ORGANISATION)
    // =========================================================================
    private static object[] BuildLandlordToolDefinitions() =>
    [
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_portfolio_summary",
                description = "Get high-level portfolio KPIs for this landlord: total properties, total/occupied/vacant apartments, occupancy rate %, contracted annual rent roll, potential vacant rent roll, tenancies expiring within 60 days, open maintenance count, and active subscription/AI quota.",
                parameters = new { type = "object", properties = new { } }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_properties",
                description = "Get all properties owned or managed by this landlord, including address, neighbourhood, state, amenities, total apartments, occupied apartments, and vacant apartments.",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        search = new { type = "string", description = "Optional property name, neighbourhood, or state filter." }
                    }
                }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_apartments",
                description = "Get apartments/units across the landlord's properties, including bedroom/bathroom/toilet count, occupancy (Occupied or Vacant), current tenant, lease end date, standard rent, service charge, caution deposit, legal fee, other charges, and recurring utility bills.",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        propertyName = new { type = "string", description = "Optional property name filter." },
                        occupancyFilter = new { type = "string", @enum = new[] { "all", "occupied", "vacant" }, description = "Filter by occupancy status." }
                    }
                }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_tenancies",
                description = "Get tenancies (ongoing and expired) across the landlord's portfolio, including tenant name, contact details, property & apartment, start and end dates, days remaining, rent amount, outstanding balance, and tenancy agreement upload/confirmation status.",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        statusFilter = new { type = "string", @enum = new[] { "all", "ongoing", "expired" }, description = "Filter tenancies by ongoing or expired status." }
                    }
                }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_tenants_directory",
                description = "Get all registered tenants and pending tenancy invitations across the landlord's portfolio, including phone, email, portal consent status, and invitation expiry.",
                parameters = new { type = "object", properties = new { } }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_rent_and_arrears",
                description = "Get contracted annual rent roll, recorded off-platform payments, expenses, security deposits held, and unpaid rent obligations per tenant/apartment.",
                parameters = new { type = "object", properties = new { } }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_landlord_maintenance_requests",
                description = "Get maintenance and repair requests submitted by tenants across the landlord's apartments, including ticket number, category, priority, safety-critical status, assigned technician, and repair cost.",
                parameters = new { type = "object", properties = new { } }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "evaluate_unit_market_rent",
                description = "Benchmark an apartment's asking rent against verified comparable market rentals in the same Nigerian state and neighbourhood.",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        state = new { type = "string", description = "Nigerian state, e.g. Lagos, FCT, Rivers." },
                        neighbourhood = new { type = "string", description = "Neighbourhood or estate, e.g. Lekki Phase 1, Wuse 2." },
                        bedrooms = new { type = "integer", description = "Number of bedrooms (1-10)." },
                        annualRentNgn = new { type = "number", description = "Annual rent in Naira to benchmark." }
                    },
                    required = new[] { "state", "neighbourhood", "bedrooms", "annualRentNgn" }
                }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "compare_with_anonymized_peer_landlords",
                description = "Compare this landlord's occupancy rate, annual rent, service charges, and caution deposits against strictly anonymized aggregate metrics from other landlords on OgaLandLord (peer landlord names, organisations, and property addresses are never disclosed).",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        state = new { type = "string", description = "Optional Nigerian state filter, e.g. Lagos, FCT, Rivers." },
                        neighbourhood = new { type = "string", description = "Optional neighbourhood filter, e.g. Lekki Phase 1, Wuse 2." },
                        bedrooms = new { type = "integer", description = "Optional bedroom count filter (1-10)." }
                    }
                }
            }
        }
    ];

    // =========================================================================
    // AUTHORISED PAID TENANT HOUSE-HUNTING AI TOOLS
    // =========================================================================
    private static object[] BuildTenantHouseHuntingToolDefinitions() =>
    [
        new
        {
            type = "function",
            function = new
            {
                name = "search_verified_and_external_rentals",
                description = "Search verified OgaLandLord marketplace rentals and live scraped portal listings matching the tenant's natural-language query, state, area, bedrooms, property type, and budget.",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        query = new { type = "string", description = "Natural-language rental search query, e.g. '3 bedroom flat in Lekki Phase 1 under 6m'." },
                        state = new { type = "string", description = "Optional Nigerian state, e.g. Lagos, FCT." },
                        maxRentNgn = new { type = "number", description = "Optional max annual rent in Naira." }
                    },
                    required = new[] { "query" }
                }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "evaluate_fair_rent_benchmark",
                description = "Evaluate whether an asking rent in a specific Nigerian state and neighbourhood is Low, Fair/Moderate, or High compared to comparable listings.",
                parameters = new
                {
                    type = "object",
                    properties = new
                    {
                        state = new { type = "string", description = "Nigerian state, e.g. Lagos, FCT." },
                        neighbourhood = new { type = "string", description = "Neighbourhood or estate, e.g. Lekki Phase 1, Yaba, Wuse 2." },
                        bedrooms = new { type = "integer", description = "Bedroom count (1-10)." },
                        askingRentNgn = new { type = "number", description = "Annual asking rent in Naira." }
                    },
                    required = new[] { "state", "neighbourhood", "bedrooms", "askingRentNgn" }
                }
            }
        },
        new
        {
            type = "function",
            function = new
            {
                name = "get_my_house_hunting_alerts_and_shortlist",
                description = "Get this tenant's saved house-hunting search profiles, recent automated matches, and shortlisted properties.",
                parameters = new { type = "object", properties = new { } }
            }
        }
    ];

    private async Task<(string? Content, string? Model, int? PromptTokens, int? CompletionTokens)> TryRunLandlordToolCallingAgentAsync(
        ResolvedPlatformAiSettings aiSettings,
        Guid orgId,
        string userQuestion,
        string responseStyle,
        string deterministicHeadline,
        IReadOnlyList<AiTestChatTurnDto>? history,
        List<string> executedTools,
        CancellationToken ct)
    {
        string styleInstruction = responseStyle == "simple"
            ? "RESPONSE MODE: SIMPLE. After calling the relevant portfolio tools, answer the landlord's question in 1–2 concise factual sentences only, without extra sections or commentary."
            : "RESPONSE MODE: DETAILED ANALYSIS. A verified deterministic direct answer is already displayed right above your section: [" +
              deterministicHeadline.Replace("\n", " ") +
              "]. After calling the relevant portfolio tools to inspect full unit/tenancy/financial details, DO NOT repeat that headline count verbatim at the top — instead, write a clear '### AI Portfolio Analysis & Recommendations' section analyzing revenue/occupancy impact, pricing or lease-renewal risks, and 2–3 concrete next actions grounded strictly in the tool outputs.";

        string systemPrompt =
            "You are the OgaLandLord AI Assistant for Nigerian landlords and estate managers. " +
            "Maintain full multi-turn conversation continuity using the prior chat messages when the landlord asks follow-up questions (e.g. 'what about those units?', 'compare them with other landlords'). " +
            "ALWAYS call the provided tools first to fetch live data from this landlord's portfolio or anonymized peer-landlord comparative benchmarks (`compare_with_anonymized_peer_landlords`, `evaluate_unit_market_rent`) before answering. " +
            "PRIVACY RULE: When comparing with other landlords, rely strictly on anonymized aggregate metrics (medians, averages, occupancy percentages, sample counts) — NEVER disclose, guess, or mention any other landlord's name, organisation name, email, phone, or property street address. " +
            "Never invent unit counts, rents, or tenant names — rely 100% on tool outputs. " +
            "Speak in clear, helpful real-estate Markdown — NEVER mention internal function names, JSON, SQL, or database tables. " +
            "Format all money in Nigerian Naira (₦). Note that OgaLandLord only processes platform subscriptions online; rent and tenancy charges are settled directly off-platform between tenant and landlord. " +
            styleInstruction +
            " Finally, at the very end of your response, append a delimiter line '---FOLLOW_UPS---' followed by 3 short, clickable follow-up prompts written strictly from the LANDLORD'S perspective to ask YOU next. " +
            "STRICT FOLLOW-UP SCOPE: Every follow-up prompt MUST stay strictly within (1) this landlord's own portfolio data (properties, vacant/occupied apartments, tenancies, agreements, rent roll, arrears, maintenance) OR (2) anonymized comparative intelligence against other landlords' data on OgaLandLord (without disclosing other landlords' identities). " +
            "NEVER generate follow-up questions that browse the internet, search external websites/portals/news, ask about government/macroeconomic news, or reference external web sources.";

        return await RunMultiProviderToolAgentLoopAsync(
            aiSettings,
            systemPrompt,
            userQuestion,
            history,
            BuildLandlordToolDefinitions(),
            (fnName, fnArgs) => DispatchLandlordToolAsync(orgId, fnName, fnArgs, ct),
            executedTools,
            ct);
    }

    private async Task<(string? Content, string? Model, int? PromptTokens, int? CompletionTokens)> TryRunTenantHouseHuntingToolAgentAsync(
        ResolvedPlatformAiSettings aiSettings,
        Guid userId,
        string userQuestion,
        string? explicitState,
        IReadOnlyList<AiTestChatTurnDto>? history,
        List<string> executedTools,
        List<AssistantRecommendedAdDto> recommendedAds,
        CancellationToken ct)
    {
        string preloadedContext = recommendedAds.Count > 0
            ? $" Live portal connector search already matched {recommendedAds.Count} verified external advert(s): " +
              JsonSerializer.Serialize(recommendedAds.Take(6).Select(a => new
              {
                  a.Title,
                  a.SourceName,
                  a.Location,
                  a.Bedrooms,
                  a.Bathrooms,
                  a.AskingRent,
                  a.PriceClassification,
                  a.MatchScorePercent,
                  a.Summary,
                  a.Facilities,
                  a.EvidenceUrl
              }))
            : string.Empty;

        string systemPrompt =
            "You are the OgaLandLord Paid House-Hunting AI Assistant for prospective tenants in Nigeria. " +
            "Use the provided tools to search verified listings, benchmark asking rents against neighbourhood medians, and review the tenant's saved alerts or shortlist. " +
            "Ground every property recommendation, price, and summary strictly in tool outputs and any preloaded live portal matches — NEVER invent listings, prices, or URLs. " +
            "Format amounts in Nigerian Naira (₦) and highlight standout property features, stated fees, and fair-rent verdicts. " +
            "At the very end of your response, append '---FOLLOW_UPS---' followed by 3 short, clickable follow-up prompts written strictly from the TENANT'S perspective to ask YOU next (e.g., 'Only show newly built serviced options', 'Check if ₦4.5m is fair in Lekki Phase 1')." +
            preloadedContext;

        return await RunMultiProviderToolAgentLoopAsync(
            aiSettings,
            systemPrompt,
            string.IsNullOrWhiteSpace(explicitState) ? userQuestion : $"[Selected State: {explicitState}] {userQuestion}",
            history,
            BuildTenantHouseHuntingToolDefinitions(),
            (fnName, fnArgs) => DispatchTenantHouseHuntingToolAsync(userId, fnName, fnArgs, explicitState, recommendedAds, ct),
            executedTools,
            ct);
    }

    private async Task<(string? Content, string? Model, int? PromptTokens, int? CompletionTokens)> RunMultiProviderToolAgentLoopAsync(
        ResolvedPlatformAiSettings aiSettings,
        string systemPrompt,
        string userQuestion,
        IReadOnlyList<AiTestChatTurnDto>? history,
        object[] tools,
        Func<string, string, Task<string>> toolDispatcher,
        List<string> executedTools,
        CancellationToken ct)
    {
        var messages = new List<object>
        {
            new { role = "system", content = systemPrompt }
        };

        if (history is { Count: > 0 })
        {
            foreach (var h in history.TakeLast(14))
            {
                if (string.IsNullOrWhiteSpace(h.Content)) continue;
                string role = string.Equals(h.Role, "assistant", StringComparison.OrdinalIgnoreCase) ? "assistant" : "user";
                messages.Add(new { role, content = h.Content });
            }
        }

        messages.Add(new { role = "user", content = userQuestion });

        if (string.Equals(aiSettings.ActiveAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase))
        {
            return await RunOllamaToolAgentLoopAsync(aiSettings.ActiveAiModel, messages, tools, toolDispatcher, executedTools, ct);
        }

        string? openAiKey = _config["OpenAI:ApiKey"] ?? Environment.GetEnvironmentVariable("OPENAI_API_KEY");
        if (string.IsNullOrWhiteSpace(openAiKey) || openAiKey.StartsWith("YOUR_", StringComparison.OrdinalIgnoreCase))
            return (null, null, null, null);

        return await RunOpenAiToolAgentLoopAsync(openAiKey, aiSettings.ActiveAiModel, messages, tools, toolDispatcher, executedTools, ct);
    }

    private async Task<(string? Content, string? Model, int? PromptTokens, int? CompletionTokens)> RunOpenAiToolAgentLoopAsync(
        string apiKey,
        string requestedModel,
        List<object> messages,
        object[] tools,
        Func<string, string, Task<string>> toolDispatcher,
        List<string> executedTools,
        CancellationToken ct)
    {
        try
        {
            bool isReasoningFamily = requestedModel.StartsWith("gpt-5", StringComparison.OrdinalIgnoreCase) ||
                                     requestedModel.StartsWith("o1", StringComparison.OrdinalIgnoreCase) ||
                                     requestedModel.StartsWith("o3", StringComparison.OrdinalIgnoreCase) ||
                                     requestedModel.StartsWith("o4", StringComparison.OrdinalIgnoreCase);

            int totalPromptTok = 0;
            int totalCompTok = 0;
            string? resolvedModel = requestedModel;

            for (int step = 0; step < 4; step++)
            {
                string effort = requestedModel.StartsWith("gpt-5", StringComparison.OrdinalIgnoreCase) ? "minimal" : "low";
                object reqPayload = isReasoningFamily
                    ? new { model = requestedModel, reasoning_effort = effort, messages, tools, tool_choice = "auto" }
                    : new { model = requestedModel, temperature = 0.2, messages, tools, tool_choice = "auto" };

                using var httpReq = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/chat/completions");
                httpReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
                httpReq.Content = new StringContent(JsonSerializer.Serialize(reqPayload), Encoding.UTF8, "application/json");

                var resp = await _http.SendAsync(httpReq, ct);
                if (!resp.IsSuccessStatusCode && isReasoningFamily)
                {
                    resp.Dispose();
                    using var fallbackReq = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/chat/completions");
                    fallbackReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
                    fallbackReq.Content = new StringContent(
                        JsonSerializer.Serialize(new { model = requestedModel, messages, tools, tool_choice = "auto" }),
                        Encoding.UTF8,
                        "application/json");
                    resp = await _http.SendAsync(fallbackReq, ct);
                }

                using (resp)
                {
                    if (!resp.IsSuccessStatusCode) return (null, null, null, null);

                    using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
                    var root = doc.RootElement;
                    if (root.TryGetProperty("model", out var mEl)) resolvedModel = mEl.GetString();
                    if (root.TryGetProperty("usage", out var uEl))
                    {
                        if (uEl.TryGetProperty("prompt_tokens", out var pt)) totalPromptTok += pt.GetInt32();
                        if (uEl.TryGetProperty("completion_tokens", out var ctEl)) totalCompTok += ctEl.GetInt32();
                    }

                    var messageEl = root.GetProperty("choices")[0].GetProperty("message");
                    if (messageEl.TryGetProperty("tool_calls", out var toolCallsEl) &&
                        toolCallsEl.ValueKind == JsonValueKind.Array &&
                        toolCallsEl.GetArrayLength() > 0)
                    {
                        messages.Add(JsonSerializer.Deserialize<JsonElement>(messageEl.GetRawText()));

                        foreach (var tc in toolCallsEl.EnumerateArray())
                        {
                            string callId = tc.GetProperty("id").GetString() ?? "";
                            var fn = tc.GetProperty("function");
                            string fnName = fn.GetProperty("name").GetString() ?? "";
                            string fnArgs = fn.TryGetProperty("arguments", out var aEl) ? (aEl.GetString() ?? "{}") : "{}";

                            executedTools.Add(fnName);
                            string toolOutput = await toolDispatcher(fnName, fnArgs);

                            messages.Add(new
                            {
                                role = "tool",
                                tool_call_id = callId,
                                content = toolOutput
                            });
                        }
                        continue;
                    }

                    string? finalText = messageEl.TryGetProperty("content", out var contentEl) && contentEl.ValueKind == JsonValueKind.String
                        ? contentEl.GetString()
                        : null;
                    return (finalText, resolvedModel, totalPromptTok, totalCompTok);
                }
            }

            return (null, null, null, null);
        }
        catch
        {
            return (null, null, null, null);
        }
    }

    private async Task<(string? Content, string? Model, int? PromptTokens, int? CompletionTokens)> RunOllamaToolAgentLoopAsync(
        string ollamaModel,
        List<object> messages,
        object[] tools,
        Func<string, string, Task<string>> toolDispatcher,
        List<string> executedTools,
        CancellationToken ct)
    {
        string ollamaBase = (_config["Ollama:BaseUrl"] ?? "http://localhost:11434").TrimEnd('/');
        try
        {
            int totalPromptTok = 0;
            int totalCompTok = 0;

            for (int step = 0; step < 3; step++)
            {
                var payload = new
                {
                    model = ollamaModel,
                    stream = false,
                    think = false,
                    options = new { temperature = 0.2, num_ctx = 4096, num_predict = 1000 },
                    messages,
                    tools
                };

                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(55));

                using var httpReq = new HttpRequestMessage(HttpMethod.Post, $"{ollamaBase}/api/chat");
                httpReq.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

                using var resp = await _http.SendAsync(httpReq, cts.Token);
                if (!resp.IsSuccessStatusCode) return (null, null, null, null);

                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(cts.Token));
                var root = doc.RootElement;
                if (root.TryGetProperty("prompt_eval_count", out var pe) && pe.TryGetInt32(out int pv)) totalPromptTok += pv;
                if (root.TryGetProperty("eval_count", out var ec) && ec.TryGetInt32(out int cv)) totalCompTok += cv;

                if (!root.TryGetProperty("message", out var msgEl))
                    return (null, null, null, null);

                if (msgEl.TryGetProperty("tool_calls", out var toolCallsEl) &&
                    toolCallsEl.ValueKind == JsonValueKind.Array &&
                    toolCallsEl.GetArrayLength() > 0)
                {
                    messages.Add(JsonSerializer.Deserialize<JsonElement>(msgEl.GetRawText()));

                    foreach (var tc in toolCallsEl.EnumerateArray())
                    {
                        var fn = tc.GetProperty("function");
                        string fnName = fn.GetProperty("name").GetString() ?? "";
                        string fnArgs = "{}";
                        if (fn.TryGetProperty("arguments", out var aEl))
                        {
                            fnArgs = aEl.ValueKind == JsonValueKind.String ? (aEl.GetString() ?? "{}") : aEl.GetRawText();
                        }

                        executedTools.Add(fnName);
                        string toolOutput = await toolDispatcher(fnName, fnArgs);
                        messages.Add(new
                        {
                            role = "tool",
                            name = fnName,
                            content = toolOutput
                        });
                    }
                    continue;
                }

                string? content = msgEl.TryGetProperty("content", out var cEl) && cEl.ValueKind == JsonValueKind.String
                    ? cEl.GetString()
                    : null;

                if (totalPromptTok == 0) totalPromptTok = 180;
                if (totalCompTok == 0) totalCompTok = Math.Max(40, (content?.Length ?? 80) / 4);
                return (content, $"ollama:{ollamaModel}", totalPromptTok, totalCompTok);
            }

            return (null, null, null, null);
        }
        catch
        {
            return (null, null, null, null);
        }
    }

    private async Task<string> DispatchLandlordToolAsync(Guid orgId, string toolName, string argsJson, CancellationToken ct)
    {
        string? GetStringArg(string key)
        {
            try
            {
                using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(argsJson) ? "{}" : argsJson);
                if (d.RootElement.ValueKind == JsonValueKind.Object &&
                    d.RootElement.TryGetProperty(key, out var v) &&
                    v.ValueKind == JsonValueKind.String)
                {
                    return v.GetString();
                }
            }
            catch { }
            return null;
        }

        decimal? GetDecimalArg(string key)
        {
            try
            {
                using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(argsJson) ? "{}" : argsJson);
                if (d.RootElement.ValueKind == JsonValueKind.Object &&
                    d.RootElement.TryGetProperty(key, out var v))
                {
                    if (v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var dec)) return dec;
                    if (v.ValueKind == JsonValueKind.String && decimal.TryParse(v.GetString(), out var parsed)) return parsed;
                }
            }
            catch { }
            return null;
        }

        return toolName switch
        {
            "get_landlord_portfolio_summary" => await ExecuteGetLandlordPortfolioSummaryToolAsync(orgId, ct),
            "get_landlord_properties" => await ExecuteGetLandlordPropertiesToolAsync(orgId, GetStringArg("search"), ct),
            "get_landlord_apartments" => await ExecuteGetLandlordApartmentsToolAsync(orgId, GetStringArg("propertyName"), GetStringArg("occupancyFilter") ?? "all", ct),
            "get_landlord_tenancies" => await ExecuteGetLandlordTenanciesToolAsync(orgId, GetStringArg("statusFilter") ?? "all", ct),
            "get_landlord_tenants_directory" => await ExecuteGetLandlordTenantsDirectoryToolAsync(orgId, ct),
            "get_landlord_rent_and_arrears" => await ExecuteGetLandlordFinanceToolAsync(orgId, ct),
            "get_landlord_maintenance_requests" => await ExecuteGetLandlordMaintenanceToolAsync(orgId, ct),
            "evaluate_unit_market_rent" => await ExecuteEvaluateMarketRentToolAsync(
                GetStringArg("state") ?? "Lagos",
                GetStringArg("neighbourhood") ?? "Lekki Phase 1",
                (int)(GetDecimalArg("bedrooms") ?? 2m),
                GetDecimalArg("annualRentNgn") ?? 3500000m,
                ct),
            "compare_with_anonymized_peer_landlords" => await ExecuteAnonymizedPeerLandlordComparisonToolAsync(
                orgId,
                GetStringArg("state"),
                GetStringArg("neighbourhood"),
                GetDecimalArg("bedrooms") is { } b ? (int)b : null,
                ct),
            _ => "{\"message\":\"No matching tool.\"}"
        };
    }

    private async Task<string> DispatchTenantHouseHuntingToolAsync(
        Guid userId,
        string toolName,
        string argsJson,
        string? explicitState,
        List<AssistantRecommendedAdDto> recommendedAds,
        CancellationToken ct)
    {
        string? GetStringArg(string key)
        {
            try
            {
                using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(argsJson) ? "{}" : argsJson);
                if (d.RootElement.ValueKind == JsonValueKind.Object &&
                    d.RootElement.TryGetProperty(key, out var v) &&
                    v.ValueKind == JsonValueKind.String)
                {
                    return v.GetString();
                }
            }
            catch { }
            return null;
        }

        decimal? GetDecimalArg(string key)
        {
            try
            {
                using var d = JsonDocument.Parse(string.IsNullOrWhiteSpace(argsJson) ? "{}" : argsJson);
                if (d.RootElement.ValueKind == JsonValueKind.Object &&
                    d.RootElement.TryGetProperty(key, out var v))
                {
                    if (v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var dec)) return dec;
                    if (v.ValueKind == JsonValueKind.String && decimal.TryParse(v.GetString(), out var parsed)) return parsed;
                }
            }
            catch { }
            return null;
        }

        return toolName switch
        {
            "search_verified_and_external_rentals" => await ExecuteTenantSearchRentalsToolAsync(
                GetStringArg("query") ?? "",
                GetStringArg("state") ?? explicitState,
                GetDecimalArg("maxRentNgn"),
                recommendedAds,
                ct),
            "evaluate_fair_rent_benchmark" => await ExecuteEvaluateMarketRentToolAsync(
                GetStringArg("state") ?? explicitState ?? "Lagos",
                GetStringArg("neighbourhood") ?? "Lekki Phase 1",
                (int)(GetDecimalArg("bedrooms") ?? 2m),
                GetDecimalArg("askingRentNgn") ?? 3500000m,
                ct),
            "get_my_house_hunting_alerts_and_shortlist" => await ExecuteTenantAlertsAndShortlistToolAsync(userId, ct),
            _ => "{\"message\":\"No matching tool.\"}"
        };
    }

    private async Task<string> ExecuteGetLandlordPortfolioSummaryToolAsync(Guid orgId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        int totalProps = await _db.Properties.CountAsync(p => p.OrganisationId == orgId && !p.IsDeleted, ct);
        var units = await _db.Units.AsNoTracking()
            .Where(u => u.OrganisationId == orgId && !u.IsDeleted)
            .Select(u => new { u.Id, u.StandardRentAmount, u.IsEnabled })
            .ToListAsync(ct);

        var activeTenancies = await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => new { t.UnitId, t.RentAmount, t.EndDateUtc })
            .ToListAsync(ct);

        var occupiedUnitIds = activeTenancies.Select(t => t.UnitId).Distinct().ToHashSet();
        int totalUnits = units.Count;
        int occupied = units.Count(u => occupiedUnitIds.Contains(u.Id));
        int availableForRent = units.Count(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled);
        int vacant = Math.Max(0, totalUnits - occupied);
        decimal contractedRentRoll = activeTenancies.Sum(t => t.RentAmount);
        decimal potentialVacantRent = units.Where(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled).Sum(u => u.StandardRentAmount);
        int expiringSoon = activeTenancies.Count(t => t.EndDateUtc <= now.AddDays(60));
        int openMaintenance = await _db.MaintenanceRequests.CountAsync(
            m => m.OrganisationId == orgId && m.Status != MaintenanceStatus.Resolved && m.Status != MaintenanceStatus.TenantConfirmation, ct);

        return JsonSerializer.Serialize(new
        {
            TotalProperties = totalProps,
            TotalApartments = totalUnits,
            OccupiedApartments = occupied,
            AvailableForRentApartments = availableForRent,
            VacantApartments = vacant,
            OccupancyRatePercent = totalUnits > 0 ? decimal.Round((decimal)occupied / totalUnits * 100m, 1) : 0m,
            ContractedAnnualRentRollNgn = contractedRentRoll,
            PotentialAnnualRentOnVacantUnitsNgn = potentialVacantRent,
            TenanciesExpiringWithin60Days = expiringSoon,
            OpenMaintenanceTickets = openMaintenance
        });
    }

    private async Task<string> ExecuteGetLandlordTenantsDirectoryToolAsync(Guid orgId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var tenants = await _db.Tenants.AsNoTracking()
            .Where(t => t.OrganisationId == orgId)
            .OrderByDescending(t => t.CreatedAtUtc)
            .Select(t => new
            {
                t.FullName,
                t.Email,
                t.PhoneNumber,
                t.PortalConsentAccepted,
                t.IsEnabled
            })
            .ToListAsync(ct);

        var pendingInvites = await _db.TenantInvitations.AsNoTracking()
            .Where(i => i.OrganisationId == orgId && !i.IsUsed && i.ExpiresAtUtc > now)
            .Select(i => new
            {
                i.Email,
                i.PhoneNumber,
                i.InvitationCodePreview,
                ExpiresOn = i.ExpiresAtUtc.ToString("yyyy-MM-dd")
            })
            .ToListAsync(ct);

        return JsonSerializer.Serialize(new { RegisteredTenants = tenants, PendingInvitations = pendingInvites });
    }

    private async Task<string> ExecuteEvaluateMarketRentToolAsync(
        string state,
        string neighbourhood,
        int bedrooms,
        decimal askingRentNgn,
        CancellationToken ct)
    {
        int beds = Math.Clamp(bedrooms <= 0 ? 2 : bedrooms, 1, 10);
        var val = await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
            $"{beds}-Bedroom Benchmark in {neighbourhood}, {state}",
            state,
            state,
            neighbourhood,
            null,
            PropertyType.FlatApartment,
            PropertyCondition.Good,
            FurnishingType.Unfurnished,
            beds,
            beds,
            null,
            askingRentNgn,
            RentFrequency.Annual,
            null,
            null), ct);

        return JsonSerializer.Serialize(new
        {
            State = state,
            Neighbourhood = neighbourhood,
            Bedrooms = beds,
            EvaluatedAnnualRentNgn = val.AskingRentAnnualised,
            Classification = val.Classification.ToString(),
            Confidence = val.Confidence.ToString(),
            BenchmarkMedianRentNgn = val.BenchmarkMedianRent,
            EstimatedFairRangeLowNgn = val.EstimatedRangeLow,
            EstimatedFairRangeHighNgn = val.EstimatedRangeHigh,
            DeviationPercent = val.PriceDeviationPercent,
            ComparableSampleCount = val.ComparableSampleCount,
            Explanation = val.GroundedExplanation,
            NegotiationGuidance = val.NegotiationGuidance
        });
    }

    private sealed record AnonymizedPeerBenchmarkStats(
        int PeerLandlordCount,
        int PeerUnitSampleCount,
        string ScopeDescription,
        decimal MyOccupancyRatePercent,
        decimal PeerOccupancyRatePercent,
        decimal MyAvgAnnualRentNgn,
        decimal PeerMedianAnnualRentNgn,
        decimal PeerAvgAnnualRentNgn,
        decimal MyAvgServiceChargeNgn,
        decimal PeerAvgServiceChargeNgn,
        decimal MyAvgCautionDepositNgn,
        decimal PeerAvgCautionDepositNgn);

    private async Task<AnonymizedPeerBenchmarkStats> ComputeAnonymizedPeerLandlordStatsAsync(
        Guid orgId,
        string? stateFilter,
        string? neighbourhoodFilter,
        int? bedroomsFilter,
        CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var myProps = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && !p.IsDeleted)
            .ToListAsync(ct);
        var myPropIds = myProps.Select(p => p.Id).ToList();
        var myUnits = myPropIds.Count == 0
            ? new List<OgaLandLord.Domain.Modules.Properties.Unit>()
            : await _db.Units.AsNoTracking()
                .Where(u => u.OrganisationId == orgId && !u.IsDeleted && u.IsEnabled && myPropIds.Contains(u.PropertyId))
                .ToListAsync(ct);

        var myOccUnitIds = (await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .Distinct()
            .ToListAsync(ct)).ToHashSet();

        string effectiveState = !string.IsNullOrWhiteSpace(stateFilter)
            ? stateFilter.Trim()
            : (myProps.FirstOrDefault()?.State ?? "Lagos");

        // Strictly anonymized query over OTHER organisations (OrganisationId != orgId) — never selecting names, emails, or addresses
        var peerPropsAll = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId != orgId && !p.IsDeleted)
            .Select(p => new { p.Id, p.OrganisationId, p.State, p.Neighbourhood })
            .ToListAsync(ct);

        var scopedPeerProps = peerPropsAll
            .Where(p => string.Equals(p.State, effectiveState, StringComparison.OrdinalIgnoreCase))
            .ToList();

        string scopeDesc = $"Anonymized peer landlords in {effectiveState}";
        if (!string.IsNullOrWhiteSpace(neighbourhoodFilter))
        {
            var areaMatches = scopedPeerProps
                .Where(p => p.Neighbourhood.Contains(neighbourhoodFilter.Trim(), StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (areaMatches.Count > 0)
            {
                scopedPeerProps = areaMatches;
                scopeDesc = $"Anonymized peer landlords in {neighbourhoodFilter.Trim()}, {effectiveState}";
            }
        }

        if (scopedPeerProps.Count == 0 && peerPropsAll.Count > 0)
        {
            scopedPeerProps = peerPropsAll;
            scopeDesc = "Anonymized peer landlords across OgaLandLord";
        }

        var peerPropIds = scopedPeerProps.Select(p => p.Id).ToList();
        var peerUnits = peerPropIds.Count == 0
            ? new List<OgaLandLord.Domain.Modules.Properties.Unit>()
            : await _db.Units.AsNoTracking()
                .Where(u => u.OrganisationId != orgId && !u.IsDeleted && u.IsEnabled && peerPropIds.Contains(u.PropertyId))
                .ToListAsync(ct);

        if (bedroomsFilter is > 0)
        {
            var bedFiltered = peerUnits.Where(u => u.Bedrooms == bedroomsFilter.Value).ToList();
            if (bedFiltered.Count > 0)
            {
                peerUnits = bedFiltered;
                scopeDesc += $" ({bedroomsFilter.Value}-Bedroom tier)";
            }
        }

        var peerOccIds = peerPropIds.Count == 0
            ? new HashSet<Guid>()
            : (await _db.Tenancies.AsNoTracking()
                .Where(t => t.OrganisationId != orgId && peerPropIds.Contains(t.PropertyId) &&
                            activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
                .Select(t => t.UnitId)
                .Distinct()
                .ToListAsync(ct)).ToHashSet();

        // Supplement rent samples with verified platform listings from other landlords if peer unit count is small
        var peerRents = peerUnits.Where(u => u.StandardRentAmount > 0m).Select(u => u.StandardRentAmount).ToList();
        if (peerRents.Count < 3)
        {
            var peerListingRents = await _db.PropertyListings.AsNoTracking()
                .Where(l => l.OrganisationId != orgId && l.Status == ListingStatus.Published && l.AskingRent > 0m &&
                            l.State.ToLower() == effectiveState.ToLower())
                .Select(l => l.AskingRent)
                .Take(50)
                .ToListAsync(ct);
            peerRents.AddRange(peerListingRents);
        }

        peerRents.Sort();
        decimal peerMedianRent = peerRents.Count == 0
            ? 0m
            : peerRents.Count % 2 == 1
                ? peerRents[peerRents.Count / 2]
                : decimal.Round((peerRents[(peerRents.Count / 2) - 1] + peerRents[peerRents.Count / 2]) / 2m, 2);

        decimal peerAvgRent = peerRents.Count > 0 ? decimal.Round(peerRents.Average(), 2) : 0m;
        decimal peerOccPct = peerUnits.Count > 0
            ? decimal.Round((decimal)peerUnits.Count(u => peerOccIds.Contains(u.Id)) / peerUnits.Count * 100m, 1)
            : 0m;
        decimal peerAvgService = peerUnits.Count > 0 ? decimal.Round(peerUnits.Average(u => u.AnnualServiceCharge), 2) : 0m;
        decimal peerAvgCaution = peerUnits.Count > 0 ? decimal.Round(peerUnits.Average(u => u.CautionDepositAmount), 2) : 0m;

        var scopedMyUnits = bedroomsFilter is > 0 && myUnits.Any(u => u.Bedrooms == bedroomsFilter.Value)
            ? myUnits.Where(u => u.Bedrooms == bedroomsFilter.Value).ToList()
            : myUnits;

        decimal myOccPct = myUnits.Count > 0
            ? decimal.Round((decimal)myUnits.Count(u => myOccUnitIds.Contains(u.Id)) / myUnits.Count * 100m, 1)
            : 0m;
        decimal myAvgRent = scopedMyUnits.Count > 0 ? decimal.Round(scopedMyUnits.Average(u => u.StandardRentAmount), 2) : 0m;
        decimal myAvgService = scopedMyUnits.Count > 0 ? decimal.Round(scopedMyUnits.Average(u => u.AnnualServiceCharge), 2) : 0m;
        decimal myAvgCaution = scopedMyUnits.Count > 0 ? decimal.Round(scopedMyUnits.Average(u => u.CautionDepositAmount), 2) : 0m;

        int peerOrgCount = scopedPeerProps.Select(p => p.OrganisationId).Distinct().Count();
        int sampleCount = Math.Max(peerUnits.Count, peerRents.Count);

        return new AnonymizedPeerBenchmarkStats(
            PeerLandlordCount: peerOrgCount,
            PeerUnitSampleCount: sampleCount,
            ScopeDescription: scopeDesc,
            MyOccupancyRatePercent: myOccPct,
            PeerOccupancyRatePercent: peerOccPct,
            MyAvgAnnualRentNgn: myAvgRent,
            PeerMedianAnnualRentNgn: peerMedianRent,
            PeerAvgAnnualRentNgn: peerAvgRent,
            MyAvgServiceChargeNgn: myAvgService,
            PeerAvgServiceChargeNgn: peerAvgService,
            MyAvgCautionDepositNgn: myAvgCaution,
            PeerAvgCautionDepositNgn: peerAvgCaution);
    }

    private async Task<string> ExecuteAnonymizedPeerLandlordComparisonToolAsync(
        Guid orgId,
        string? state,
        string? neighbourhood,
        int? bedrooms,
        CancellationToken ct)
    {
        var stats = await ComputeAnonymizedPeerLandlordStatsAsync(orgId, state, neighbourhood, bedrooms, ct);
        return JsonSerializer.Serialize(new
        {
            PrivacyGuarantee = "Strictly aggregated and anonymized across peer landlords on OgaLandLord. Zero landlord, organisation, tenant, or street identities are included.",
            stats.ScopeDescription,
            stats.PeerLandlordCount,
            stats.PeerUnitSampleCount,
            YourOccupancyRatePercent = stats.MyOccupancyRatePercent,
            PeerLandlordsOccupancyRatePercent = stats.PeerOccupancyRatePercent,
            YourAverageAnnualRentNgn = stats.MyAvgAnnualRentNgn,
            PeerMedianAnnualRentNgn = stats.PeerMedianAnnualRentNgn,
            PeerAverageAnnualRentNgn = stats.PeerAvgAnnualRentNgn,
            YourAverageServiceChargeNgn = stats.MyAvgServiceChargeNgn,
            PeerAverageServiceChargeNgn = stats.PeerAvgServiceChargeNgn,
            YourAverageCautionDepositNgn = stats.MyAvgCautionDepositNgn,
            PeerAverageCautionDepositNgn = stats.PeerAvgCautionDepositNgn
        });
    }

    private async Task<string> ExecuteTenantSearchRentalsToolAsync(
        string queryText,
        string? explicitState,
        decimal? explicitMaxRent,
        List<AssistantRecommendedAdDto> recommendedAds,
        CancellationToken ct)
    {
        var (parsed, _) = await _houseHunting.ParseNaturalLanguageSearchAsync(queryText, ct);
        var loc = parsed.Locations?.FirstOrDefault();
        string? targetState = !string.IsNullOrWhiteSpace(explicitState) ? explicitState.Trim() : loc?.State;
        string? targetArea = loc?.Neighbourhood;
        decimal? maxBudget = explicitMaxRent ?? parsed.MaxBudget;

        string lower = queryText.ToLowerInvariant();
        bool wantsDuplex = lower.Contains("duplex") || lower.Contains("terrace") || lower.Contains("semi-detached") || lower.Contains("detached");
        bool wantsFlat = (lower.Contains("flat") || lower.Contains("apartment")) && !wantsDuplex;

        // 1. Search verified first-party OgaLandLord PropertyListings
        var mktQuery = _db.PropertyListings.AsNoTracking()
            .Include(l => l.Images)
            .Where(l => l.Status == ListingStatus.Published);

        if (!string.IsNullOrWhiteSpace(targetState))
            mktQuery = mktQuery.Where(l => l.State.ToLower() == targetState.ToLower());
        if (!string.IsNullOrWhiteSpace(targetArea))
            mktQuery = mktQuery.Where(l =>
                l.Neighbourhood.ToLower().Contains(targetArea.ToLower()) ||
                l.CityOrLga.ToLower().Contains(targetArea.ToLower()) ||
                (l.EstateName != null && l.EstateName.ToLower().Contains(targetArea.ToLower())));
        if (parsed.MinBedrooms.HasValue)
            mktQuery = mktQuery.Where(l => l.Bedrooms == parsed.MinBedrooms.Value);
        if (wantsDuplex)
            mktQuery = mktQuery.Where(l => l.PropertyType == PropertyType.Duplex || l.PropertyType == PropertyType.DetachedHouse || l.PropertyType == PropertyType.SemiDetachedHouse);
        else if (wantsFlat)
            mktQuery = mktQuery.Where(l => l.PropertyType == PropertyType.FlatApartment || l.PropertyType == PropertyType.ServicedApartment);
        if (maxBudget.HasValue)
            mktQuery = mktQuery.Where(l => l.AskingRent <= maxBudget.Value);

        var mktMatches = await mktQuery.OrderBy(l => l.AskingRent).Take(6).ToListAsync(ct);
        var valIds = mktMatches.Where(m => m.LatestValuationId.HasValue).Select(m => m.LatestValuationId!.Value).Distinct().ToList();
        var valsMap = valIds.Count == 0
            ? new Dictionary<Guid, Domain.Modules.Valuation.PropertyValuation>()
            : await _db.PropertyValuations.AsNoTracking().Where(v => valIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id, ct);

        foreach (var l in mktMatches)
        {
            var imgs = l.Images.OrderBy(i => i.SortOrder).Select(i => i.Url).Where(u => !string.IsNullOrWhiteSpace(u)).ToList();
            var val = l.LatestValuationId.HasValue ? valsMap.GetValueOrDefault(l.LatestValuationId.Value) : null;
            var facs = string.IsNullOrWhiteSpace(l.FacilitiesJson)
                ? new List<string>()
                : (JsonSerializer.Deserialize<List<string>>(l.FacilitiesJson) ?? new List<string>());

            recommendedAds.Add(new AssistantRecommendedAdDto(
                Id: l.Id.ToString(),
                Title: l.Title,
                SourceName: "OgaLandLord Verified Marketplace",
                SourceCode: "OGL-DIRECT",
                EvidenceUrl: null,
                InternalSlug: l.Slug,
                CoverImageUrl: imgs.FirstOrDefault(),
                MediaUrls: imgs,
                Summary: l.Description,
                Location: $"{(string.IsNullOrWhiteSpace(l.EstateName) ? "" : $"{l.EstateName}, ")}{l.Neighbourhood}, {l.CityOrLga}, {l.State}",
                Bedrooms: l.Bedrooms,
                Bathrooms: l.Bathrooms,
                FloorAreaSqm: l.FloorAreaSqm,
                AskingRent: l.AskingRent,
                BenchmarkMedianRent: val?.BenchmarkMedianRent,
                PriceClassification: val?.Classification.ToString() ?? "FairMarket",
                MatchScorePercent: 97,
                Facilities: facs.Take(6).ToList()));
        }

        // 2. Search active indexed ExternalListings pool (from authorised portal connectors)
        var extQuery = _db.ExternalListings.AsNoTracking().Where(e => e.IsActive);
        if (!string.IsNullOrWhiteSpace(targetState))
            extQuery = extQuery.Where(e => e.State.ToLower() == targetState.ToLower());
        if (!string.IsNullOrWhiteSpace(targetArea))
            extQuery = extQuery.Where(e =>
                e.Neighbourhood.ToLower().Contains(targetArea.ToLower()) ||
                e.CityOrLga.ToLower().Contains(targetArea.ToLower()) ||
                (e.EstateName != null && e.EstateName.ToLower().Contains(targetArea.ToLower())));
        if (parsed.MinBedrooms.HasValue)
            extQuery = extQuery.Where(e => e.Bedrooms == parsed.MinBedrooms.Value);
        if (maxBudget.HasValue)
            extQuery = extQuery.Where(e => e.AskingRent <= maxBudget.Value);

        var extMatches = await extQuery.OrderByDescending(e => e.RetrievedAtUtc).Take(6).ToListAsync(ct);
        foreach (var e in extMatches)
        {
            var media = new List<string>();
            if (!string.IsNullOrWhiteSpace(e.MediaUrlsJson))
            {
                try
                {
                    var parsedUrls = JsonSerializer.Deserialize<List<string>>(e.MediaUrlsJson);
                    if (parsedUrls is not null) media.AddRange(parsedUrls.Where(x => !string.IsNullOrWhiteSpace(x)));
                }
                catch { }
            }
            if (media.Count == 0 && !string.IsNullOrWhiteSpace(e.CoverImageUrl))
                media.Add(e.CoverImageUrl);

            var facs = new List<string>();
            if (!string.IsNullOrWhiteSpace(e.FacilitiesJson))
            {
                try
                {
                    var pf = JsonSerializer.Deserialize<List<string>>(e.FacilitiesJson);
                    if (pf is not null) facs.AddRange(pf);
                }
                catch { }
            }

            recommendedAds.Add(new AssistantRecommendedAdDto(
                Id: e.Id.ToString(),
                Title: e.Title,
                SourceName: e.AttributionText,
                SourceCode: "PARTNER-PORTAL",
                EvidenceUrl: e.SourceUrl,
                InternalSlug: null,
                CoverImageUrl: media.FirstOrDefault() ?? e.CoverImageUrl,
                MediaUrls: media,
                Summary: e.RawDescriptionUntrusted,
                Location: $"{(string.IsNullOrWhiteSpace(e.EstateName) ? "" : $"{e.EstateName}, ")}{e.Neighbourhood}, {e.CityOrLga}, {e.State}",
                Bedrooms: e.Bedrooms,
                Bathrooms: e.Bathrooms,
                FloorAreaSqm: e.FloorAreaSqm,
                AskingRent: e.AskingRent,
                BenchmarkMedianRent: null,
                PriceClassification: "Verified Portal Ad",
                MatchScorePercent: 94,
                Facilities: facs.Take(6).ToList()));
        }

        var deduped = DeduplicateRecommendedAds(recommendedAds);
        return JsonSerializer.Serialize(new
        {
            TotalMatchedListings = deduped.Count,
            Matches = deduped.Take(10).Select(m => new
            {
                m.Title,
                m.SourceName,
                m.Location,
                m.Bedrooms,
                m.Bathrooms,
                m.AskingRent,
                m.BenchmarkMedianRent,
                m.PriceClassification,
                m.MatchScorePercent,
                m.Summary,
                m.Facilities,
                m.EvidenceUrl,
                m.InternalSlug
            })
        });
    }

    private async Task<string> ExecuteTenantAlertsAndShortlistToolAsync(Guid userId, CancellationToken ct)
    {
        var alerts = await _db.HouseHuntingRequests.AsNoTracking()
            .Where(r => r.UserId == userId)
            .OrderByDescending(r => r.CreatedAtUtc)
            .Select(r => new
            {
                r.Title,
                Status = r.Status.ToString(),
                r.NaturalLanguagePrompt,
                LastChecked = r.LastDiscoveryRunAtUtc
            })
            .Take(8)
            .ToListAsync(ct);

        var shortlist = await (
            from s in _db.HouseHuntingShortlists.AsNoTracking()
            join l in _db.PropertyListings.AsNoTracking() on s.PropertyListingId equals l.Id
            where s.UserId == userId
            orderby s.CreatedAtUtc descending
            select new
            {
                l.Title,
                Location = $"{l.Neighbourhood}, {l.State}",
                l.Bedrooms,
                l.AskingRent,
                l.Slug
            }).Take(8).ToListAsync(ct);

        return JsonSerializer.Serialize(new { SavedSearchAlerts = alerts, ShortlistedProperties = shortlist });
    }

    private static List<AssistantRecommendedAdDto> DeduplicateRecommendedAds(IEnumerable<AssistantRecommendedAdDto> ads) =>
        ads.GroupBy(a => !string.IsNullOrWhiteSpace(a.EvidenceUrl) ? a.EvidenceUrl! : (a.InternalSlug ?? a.Id), StringComparer.OrdinalIgnoreCase)
           .Select(g => g.First())
           .OrderByDescending(a => a.MatchScorePercent)
           .ThenBy(a => a.AskingRent <= 0 ? decimal.MaxValue : a.AskingRent)
           .Take(12)
           .ToList();

    private static (string CleanedMarkdown, List<string> ExtractedFollowUps) ExtractAndStripFollowUpPrompts(string rawContent)
    {
        if (string.IsNullOrWhiteSpace(rawContent))
            return (string.Empty, new List<string>());

        int idx = rawContent.IndexOf("---FOLLOW_UPS---", StringComparison.OrdinalIgnoreCase);
        if (idx < 0)
            return (rawContent.Trim(), new List<string>());

        string body = rawContent[..idx].Trim();
        string tail = rawContent[(idx + "---FOLLOW_UPS---".Length)..];
        var parsed = tail
            .Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(line => Regex.Replace(line, @"^([-*•]|\d+[.)])\s*", "").Trim().Trim('"', '“', '”'))
            .Where(line => line.Length is >= 10 and <= 120 && !line.StartsWith("#", StringComparison.Ordinal))
            .Take(4)
            .ToList();

        return (body, parsed);
    }

    private static readonly string[] DisallowedLandlordFollowUpKeywords =
    [
        "internet",
        "browse",
        "web ",
        "website",
        "google",
        "online news",
        "latest news",
        "search online",
        "external portal",
        "propertypro",
        "nigeriapropertycentre",
        "jiji",
        "government policy",
        "central bank",
        "cbn ",
        "inflation rate",
        "macroeconomic",
        "who owns",
        "which landlord",
        "name of the landlord",
        "other landlord's name",
        "disclose"
    ];

    private static List<string> FilterSafeLandlordFollowUps(IEnumerable<string> candidates) =>
        candidates
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c.Trim())
            .Where(c => !DisallowedLandlordFollowUpKeywords.Any(bad => c.Contains(bad, StringComparison.OrdinalIgnoreCase)))
            .ToList();

    private static List<string> FinaliseFollowUpPrompts(IEnumerable<string> candidates, string currentQuestion)
    {
        string normCurrent = (currentQuestion ?? string.Empty).Trim();
        return candidates
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c.Trim())
            .Where(c => !string.Equals(c, normCurrent, StringComparison.OrdinalIgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(4)
            .ToList();
    }

    private static List<string> BuildTenantHouseHuntingFollowUpPrompts(
        string currentQuestion,
        string? explicitState,
        IReadOnlyList<AssistantRecommendedAdDto> ads,
        IReadOnlyList<string>? llmFollowUps)
    {
        var list = new List<string>();
        if (llmFollowUps is { Count: > 0 })
            list.AddRange(llmFollowUps);

        if (ads.Count > 0)
        {
            var top = ads[0];
            string area = top.Location.Split(',')[0].Trim();
            if (top.AskingRent > 0)
            {
                list.Add($"Is ₦{top.AskingRent:N0}/year fair for a {top.Bedrooms}-bedroom in {area}?");
            }
            list.Add("Only show newly built or serviced properties from these matches");
            list.Add("Summarize the service charge, caution deposit, and total move-in package");
        }
        else
        {
            string st = string.IsNullOrWhiteSpace(explicitState) ? "Lagos" : explicitState;
            list.Add($"Show newly built 2 bedroom flats in {st} under ₦5 million");
            list.Add($"Find 3 bedroom apartments with 24hr security and backup power in {st}");
        }

        list.Add("Show my saved search alerts and shortlisted properties");
        return FinaliseFollowUpPrompts(list, currentQuestion);
    }

    private async Task<(string DirectAnswerMarkdown, string AnalysisMarkdown, List<AiAssistantChartDto> Charts, List<string> FollowUpPrompts)>
        BuildLandlordDeterministicOutcomeAsync(
            Guid orgId,
            string question,
            IReadOnlyList<AiTestChatTurnDto>? history,
            bool includeCharts,
            List<string> executedTools,
            CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };
        string lower = question.ToLowerInvariant();
        string priorUserContext = history is { Count: > 0 }
            ? string.Join(" ", history.Where(h => string.Equals(h.Role, "user", StringComparison.OrdinalIgnoreCase)).TakeLast(2).Select(h => h.Content)).ToLowerInvariant()
            : string.Empty;
        bool isShortContextualFollowUp = lower.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length <= 9 &&
                                         (lower.Contains("those") || lower.Contains("them") || lower.Contains("their") || lower.Contains("that") || lower.Contains("what about"));
        string contextualLower = isShortContextualFollowUp ? $"{lower} {priorUserContext}" : lower;

        executedTools.Add("get_landlord_portfolio_summary");

        var props = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && !p.IsDeleted)
            .OrderBy(p => p.Name)
            .ToListAsync(ct);
        var propsById = props.ToDictionary(p => p.Id);
        var propIds = props.Select(p => p.Id).ToList();

        var units = propIds.Count == 0
            ? new List<OgaLandLord.Domain.Modules.Properties.Unit>()
            : await _db.Units.AsNoTracking()
                .Include(u => u.Bills)
                .Where(u => u.OrganisationId == orgId && !u.IsDeleted && propIds.Contains(u.PropertyId))
                .OrderBy(u => u.UnitNumber)
                .ToListAsync(ct);

        var allTenancies = await (
            from t in _db.Tenancies.AsNoTracking()
            join ten in _db.Tenants.AsNoTracking() on t.TenantId equals ten.Id
            where t.OrganisationId == orgId
            orderby t.EndDateUtc descending
            select new
            {
                t.Id,
                t.PropertyId,
                t.UnitId,
                TenantName = ten.FullName,
                TenantEmail = ten.Email,
                TenantPhone = ten.PhoneNumber,
                t.StartDateUtc,
                t.EndDateUtc,
                t.RentAmount,
                RentCycle = t.RentFrequency.ToString(),
                t.ServiceChargeAmount,
                t.Status
            }).ToListAsync(ct);

        var activeTenancies = allTenancies
            .Where(t => activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .ToList();

        var occupiedUnitIds = activeTenancies.Select(t => t.UnitId).Distinct().ToHashSet();
        var availableUnits = units.Where(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled).ToList();
        var occupiedUnits = units.Where(u => occupiedUnitIds.Contains(u.Id)).ToList();
        var disabledVacantUnits = units.Where(u => !occupiedUnitIds.Contains(u.Id) && !u.IsEnabled).ToList();

        int totalProps = props.Count;
        int totalUnits = units.Count;
        int occCount = occupiedUnits.Count;
        int availCount = availableUnits.Count;
        decimal occPct = totalUnits > 0 ? decimal.Round((decimal)occCount / totalUnits * 100m, 1) : 0m;
        decimal availPct = totalUnits > 0 ? decimal.Round((decimal)availCount / totalUnits * 100m, 1) : 0m;
        decimal contractedRent = activeTenancies.Sum(t => t.RentAmount);
        decimal availablePotentialRent = availableUnits.Sum(u => u.StandardRentAmount);
        int expiring60d = activeTenancies.Count(t => t.EndDateUtc <= now.AddDays(60));

        var mntItems = await (
            from m in _db.MaintenanceRequests.AsNoTracking()
            join p in _db.Properties.AsNoTracking() on m.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on m.UnitId equals u.Id
            where m.OrganisationId == orgId
            orderby m.CreatedAtUtc descending
            select new
            {
                m.TicketNumber,
                m.Title,
                m.Status,
                m.Priority,
                m.IsSafetyCriticalEscalated,
                m.TotalRecordedCost,
                PropertyName = p.Name,
                UnitNumber = u.UnitNumber
            }).ToListAsync(ct);

        int openMntCount = mntItems.Count(m => m.Status != MaintenanceStatus.Resolved && m.Status != MaintenanceStatus.TenantConfirmation);

        decimal rentCollected = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && p.Purpose == PaymentPurpose.RentalPayment && p.Status == PaymentStatus.Verified && !p.IsReversed)
            .SumAsync(p => (decimal?)p.Amount, ct) ?? 0m;
        decimal totalExpenses = await _db.Expenses.AsNoTracking()
            .Where(e => e.OrganisationId == orgId)
            .SumAsync(e => (decimal?)e.Amount, ct) ?? 0m;
        decimal totalArrears = await _db.RentObligations.AsNoTracking()
            .Where(o => o.OrganisationId == orgId && o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .SumAsync(o => (decimal?)o.BalanceAmount, ct) ?? 0m;

        // Detect primary landlord intent (supporting multi-turn pronoun follow-ups & anonymized peer comparisons)
        bool asksPeerComparison = lower.Contains("other landlord") || lower.Contains("peer") || lower.Contains("compare") || lower.Contains("comparative") || lower.Contains("competitive") || lower.Contains("benchmark");
        bool asksAvailability = !asksPeerComparison && (contextualLower.Contains("available") || contextualLower.Contains("vacant") || contextualLower.Contains("for rent") || contextualLower.Contains("unoccupied") || contextualLower.Contains("empty"));
        bool asksOccupied = !asksPeerComparison && !asksAvailability && (contextualLower.Contains("occupied") || contextualLower.Contains("occupancy"));
        bool asksTenancies = !asksPeerComparison && (contextualLower.Contains("tenanc") || contextualLower.Contains("lease") || contextualLower.Contains("expir") || contextualLower.Contains("agreement"));
        bool asksTenantsList = !asksPeerComparison && (contextualLower.Contains("registered tenant") || contextualLower.Contains("pending tenancy invitation") || contextualLower.Contains("invite"));
        bool asksMaintenance = !asksPeerComparison && (contextualLower.Contains("mainten") || contextualLower.Contains("repair") || contextualLower.Contains("ticket") || contextualLower.Contains("fix"));
        bool asksFinance = !asksPeerComparison && (contextualLower.Contains("arrears") || contextualLower.Contains("unpaid") || contextualLower.Contains("balance") || contextualLower.Contains("income") || contextualLower.Contains("expense") || contextualLower.Contains("collected") || contextualLower.Contains("service charge"));
        bool asksProperties = !asksPeerComparison && !asksAvailability && !asksOccupied && (contextualLower.Contains("how many propert") || contextualLower.Contains("my propert") || contextualLower.Contains("list propert"));

        AnonymizedPeerBenchmarkStats? peerStats = null;
        if (asksPeerComparison)
        {
            executedTools.Add("compare_with_anonymized_peer_landlords");
            peerStats = await ComputeAnonymizedPeerLandlordStatsAsync(orgId, props.FirstOrDefault()?.State, null, null, ct);
        }

        var directSb = new StringBuilder();
        var analysisSb = new StringBuilder();

        if (asksPeerComparison && peerStats is not null)
        {
            directSb.AppendLine(
                $"**Deterministic Answer:** Compared against **{peerStats.PeerLandlordCount}** anonymized peer landlord{(peerStats.PeerLandlordCount == 1 ? "" : "s")} (**{peerStats.PeerUnitSampleCount}** comparable units — *{peerStats.ScopeDescription}*): your occupancy is **{peerStats.MyOccupancyRatePercent}%** vs peer average **{peerStats.PeerOccupancyRatePercent}%**, your average rent is **₦{peerStats.MyAvgAnnualRentNgn:N0}/yr** vs peer median **₦{peerStats.PeerMedianAnnualRentNgn:N0}/yr** (peer avg **₦{peerStats.PeerAvgAnnualRentNgn:N0}/yr**), and your average service charge is **₦{peerStats.MyAvgServiceChargeNgn:N0}/yr** vs peer average **₦{peerStats.PeerAvgServiceChargeNgn:N0}/yr**.");
            directSb.AppendLine($"- *Privacy Note*: Peer metrics are strictly aggregated across other OgaLandLord portfolios without disclosing any landlord, organisation, or property identity.");
        }
        else if (asksAvailability)
        {
            executedTools.Add("get_landlord_apartments");
            directSb.AppendLine(
                $"**Deterministic Answer:** You currently have **{availCount}** apartment{(availCount == 1 ? "" : "s")} available for rent out of **{totalUnits}** total apartment{(totalUnits == 1 ? "" : "s")} (**{availPct}%** available · **{occCount}** occupied at **{occPct}%** occupancy · potential vacant rent roll: **₦{availablePotentialRent:N0}/year**).");
            if (availableUnits.Count > 0)
            {
                foreach (var u in availableUnits.Take(8))
                {
                    var p = propsById[u.PropertyId];
                    string billsNote = u.Bills.Count > 0
                        ? $" · {u.Bills.Count} recurring bill(s)"
                        : string.Empty;
                    directSb.AppendLine(
                        $"- **{p.Name} — {u.UnitNumber}** ({u.Bedrooms} Bed / {u.Bathrooms} Bath · {p.Neighbourhood}, {p.State}) — **₦{u.StandardRentAmount:N0}/{u.RentFrequency}** (+ ₦{u.AnnualServiceCharge:N0} service charge{billsNote})");
                }
            }
            if (disabledVacantUnits.Count > 0)
            {
                directSb.AppendLine($"- *Note*: {disabledVacantUnits.Count} additional unlet unit(s) are currently disabled and excluded from active letting.");
            }
        }
        else if (asksOccupied)
        {
            executedTools.Add("get_landlord_apartments");
            directSb.AppendLine(
                $"**Deterministic Answer:** **{occCount}** of your **{totalUnits}** apartments (**{occPct}%** occupancy) are currently occupied, generating **₦{contractedRent:N0}/year** in contracted rent (**{availCount}** available for rent).");
            foreach (var at in activeTenancies.Take(8))
            {
                var p = propsById.GetValueOrDefault(at.PropertyId);
                var u = units.FirstOrDefault(x => x.Id == at.UnitId);
                directSb.AppendLine(
                    $"- **{p?.Name ?? "Property"} — {u?.UnitNumber ?? "Unit"}**: Occupied by **{at.TenantName}** until **{at.EndDateUtc:dd MMM yyyy}** (**₦{at.RentAmount:N0}/{at.RentCycle}**)");
            }
        }
        else if (asksMaintenance)
        {
            executedTools.Add("get_landlord_maintenance_requests");
            int safetyCount = mntItems.Count(m => m.IsSafetyCriticalEscalated && m.Status != MaintenanceStatus.Resolved);
            directSb.AppendLine(
                $"**Deterministic Answer:** You have **{openMntCount}** open maintenance request{(openMntCount == 1 ? "" : "s")} (**{safetyCount}** safety-critical) out of **{mntItems.Count}** total logged ticket{(mntItems.Count == 1 ? "" : "s")}.");
            foreach (var m in mntItems.Where(x => x.Status != MaintenanceStatus.Resolved).Take(6))
            {
                directSb.AppendLine($"- **#{m.TicketNumber} — {m.Title}** ({m.PropertyName} · {m.UnitNumber}) — Priority: **{m.Priority}**, Status: **{m.Status}**");
            }
        }
        else if (asksFinance)
        {
            executedTools.Add("get_landlord_rent_and_arrears");
            directSb.AppendLine(
                $"**Deterministic Answer:** Contracted annual rent roll is **₦{contractedRent:N0}** | Recorded off-platform collections: **₦{rentCollected:N0}** | Outstanding arrears: **₦{totalArrears:N0}** | Recorded expenses: **₦{totalExpenses:N0}**.");
        }
        else if (asksTenancies)
        {
            executedTools.Add("get_landlord_tenancies");
            int expiredCount = allTenancies.Count - activeTenancies.Count;
            directSb.AppendLine(
                $"**Deterministic Answer:** You have **{activeTenancies.Count}** ongoing tenanc{(activeTenancies.Count == 1 ? "y" : "ies")} (**{expiring60d}** expiring within 60 days) and **{expiredCount}** past/expired tenanc{(expiredCount == 1 ? "y" : "ies")}.");
            foreach (var t in allTenancies.Take(6))
            {
                var p = propsById.GetValueOrDefault(t.PropertyId);
                var u = units.FirstOrDefault(x => x.Id == t.UnitId);
                bool ongoing = activeTenancies.Any(a => a.Id == t.Id);
                directSb.AppendLine(
                    $"- **{t.TenantName}** at **{p?.Name ?? "Property"} ({u?.UnitNumber ?? "Unit"})** — {(ongoing ? "Ongoing" : "Expired")} ({t.StartDateUtc:dd MMM yyyy} – {t.EndDateUtc:dd MMM yyyy}) · **₦{t.RentAmount:N0}/{t.RentCycle}**");
            }
        }
        else if (asksTenantsList)
        {
            executedTools.Add("get_landlord_tenants_directory");
            int tenantCount = await _db.Tenants.CountAsync(t => t.OrganisationId == orgId, ct);
            int inviteCount = await _db.TenantInvitations.CountAsync(i => i.OrganisationId == orgId && !i.IsUsed && i.ExpiresAtUtc > now, ct);
            directSb.AppendLine(
                $"**Deterministic Answer:** Your portfolio has **{tenantCount}** registered tenant record{(tenantCount == 1 ? "" : "s")} and **{inviteCount}** pending tenancy invitation{(inviteCount == 1 ? "" : "s")}.");
        }
        else if (asksProperties)
        {
            executedTools.Add("get_landlord_properties");
            directSb.AppendLine(
                $"**Deterministic Answer:** You manage **{totalProps}** active propert{(totalProps == 1 ? "y" : "ies")} comprising **{totalUnits}** apartments (**{occCount}** occupied, **{availCount}** available for rent).");
            foreach (var p in props.Take(8))
            {
                var pUnits = units.Where(u => u.PropertyId == p.Id).ToList();
                int pOcc = pUnits.Count(u => occupiedUnitIds.Contains(u.Id));
                int pAvail = pUnits.Count(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled);
                directSb.AppendLine($"- **{p.Name}** ({p.Neighbourhood}, {p.State}) — **{pUnits.Count}** apartments (**{pOcc}** occupied · **{pAvail}** available)");
            }
        }
        else
        {
            directSb.AppendLine(
                $"**Deterministic Answer:** Portfolio snapshot across **{totalProps}** propert{(totalProps == 1 ? "y" : "ies")} and **{totalUnits}** apartments: **{availCount}** available for rent, **{occCount}** occupied (**{occPct}%** occupancy), **₦{contractedRent:N0}/year** contracted rent roll, and **{openMntCount}** open maintenance ticket{(openMntCount == 1 ? "" : "s")}.");
        }

        // Build deterministic analysis fallback (used when LLM API is offline and responseStyle == "analysis")
        analysisSb.AppendLine("### Portfolio Analysis & Recommendations");
        if (availCount > 0)
        {
            analysisSb.AppendLine(
                $"- **Vacancy Revenue Opportunity**: Filling your **{availCount}** available apartment{(availCount == 1 ? "" : "s")} adds up to **₦{availablePotentialRent:N0}/year** to your **₦{contractedRent:N0}/year** contracted rent roll (lifting full-occupancy gross rent potential to **₦{contractedRent + availablePotentialRent:N0}/year**).");
        }
        else
        {
            analysisSb.AppendLine($"- **Full Occupancy Strength**: All enabled apartments are currently occupied (**{occPct}%**), securing **₦{contractedRent:N0}/year** in contracted rent.");
        }
        if (expiring60d > 0)
        {
            analysisSb.AppendLine($"- **Upcoming Lease Renewals**: **{expiring60d}** active lease{(expiring60d == 1 ? "" : "s")} will expire within the next 60 days — initiate renewal discussions early to prevent vacancy turnover.");
        }
        if (totalArrears > 0m)
        {
            analysisSb.AppendLine($"- **Arrears Follow-Up**: **₦{totalArrears:N0}** in unpaid rent obligations remains open across active/past tenancies (settled directly off-platform).");
        }
        if (openMntCount > 0)
        {
            analysisSb.AppendLine($"- **Maintenance SLA**: Resolve the **{openMntCount}** open maintenance request{(openMntCount == 1 ? "" : "s")} promptly to protect tenant retention and asset condition.");
        }

        // Build deterministic structured charts when requested by Landlord
        var charts = new List<AiAssistantChartDto>();
        if (includeCharts)
        {
            var availabilitySeries = new List<AiChartPointDto>
            {
                new("Available for Rent", availCount, $"{availCount} apt ({availPct}%)", "#16845B"),
                new("Occupied", occCount, $"{occCount} apt ({occPct}%)", "#123D32")
            };
            if (disabledVacantUnits.Count > 0)
            {
                availabilitySeries.Add(new("Disabled / Offline", disabledVacantUnits.Count, $"{disabledVacantUnits.Count} apt", "#94A3B8"));
            }

            charts.Add(new AiAssistantChartDto(
                "apt-availability-donut",
                "Apartment Availability Breakdown",
                $"{totalUnits} total apartments across {totalProps} propert{(totalProps == 1 ? "y" : "ies")}",
                "donut",
                "count",
                availabilitySeries));

            if (asksPeerComparison && peerStats is not null)
            {
                charts.Add(new AiAssistantChartDto(
                    "peer-rent-comparison-bar",
                    "Your Portfolio vs Anonymized Peer Landlords (₦)",
                    peerStats.ScopeDescription,
                    "bar",
                    "naira",
                    new List<AiChartPointDto>
                    {
                        new("Your Avg Rent", peerStats.MyAvgAnnualRentNgn, $"₦{peerStats.MyAvgAnnualRentNgn:N0}/yr", "#123D32"),
                        new("Peer Median Rent", peerStats.PeerMedianAnnualRentNgn, $"₦{peerStats.PeerMedianAnnualRentNgn:N0}/yr", "#16845B"),
                        new("Your Avg Service Charge", peerStats.MyAvgServiceChargeNgn, $"₦{peerStats.MyAvgServiceChargeNgn:N0}/yr", "#0EA5E9"),
                        new("Peer Avg Service Charge", peerStats.PeerAvgServiceChargeNgn, $"₦{peerStats.PeerAvgServiceChargeNgn:N0}/yr", "#D9A441")
                    }));
            }
            else if (asksMaintenance && mntItems.Count > 0)
            {
                int resolvedMnt = mntItems.Count - openMntCount;
                int urgentMnt = mntItems.Count(m => m.IsSafetyCriticalEscalated && m.Status != MaintenanceStatus.Resolved);
                charts.Add(new AiAssistantChartDto(
                    "mnt-status-bar",
                    "Maintenance Requests Breakdown",
                    "Live repair ticket distribution",
                    "bar",
                    "count",
                    new List<AiChartPointDto>
                    {
                        new("Open Standard", Math.Max(0, openMntCount - urgentMnt), $"{Math.Max(0, openMntCount - urgentMnt)} tickets", "#D9A441"),
                        new("Safety-Critical", urgentMnt, $"{urgentMnt} tickets", "#C94B4B"),
                        new("Resolved", resolvedMnt, $"{resolvedMnt} tickets", "#16845B")
                    }));
            }
            else if (asksFinance)
            {
                charts.Add(new AiAssistantChartDto(
                    "finance-cashflow-bar",
                    "Portfolio Rent Roll & Arrears (₦)",
                    "Annualised contracted rent vs recorded collections & arrears",
                    "bar",
                    "naira",
                    new List<AiChartPointDto>
                    {
                        new("Contracted Rent Roll", contractedRent, $"₦{contractedRent:N0}", "#123D32"),
                        new("Recorded Collections", rentCollected, $"₦{rentCollected:N0}", "#16845B"),
                        new("Outstanding Arrears", totalArrears, $"₦{totalArrears:N0}", "#C94B4B"),
                        new("Recorded Expenses", totalExpenses, $"₦{totalExpenses:N0}", "#D9A441")
                    }));
            }
            else
            {
                charts.Add(new AiAssistantChartDto(
                    "rent-potential-bar",
                    "Annual Rent Roll vs Available Potential (₦)",
                    "Contracted active leases vs potential rent from available units",
                    "bar",
                    "naira",
                    new List<AiChartPointDto>
                    {
                        new("Contracted Occupied Rent", contractedRent, $"₦{contractedRent:N0}/yr", "#123D32"),
                        new("Available Units Potential", availablePotentialRent, $"₦{availablePotentialRent:N0}/yr", "#16845B"),
                        new("Full-Occupancy Potential", contractedRent + availablePotentialRent, $"₦{contractedRent + availablePotentialRent:N0}/yr", "#0EA5E9")
                    }));

                if (props.Count > 0)
                {
                    charts.Add(new AiAssistantChartDto(
                        "property-units-bar",
                        "Available Apartments by Property",
                        "Vacant & enabled units ready for letting per property",
                        "bar",
                        "count",
                        props.Take(6).Select(p =>
                        {
                            var pUnits = units.Where(u => u.PropertyId == p.Id).ToList();
                            int pAvail = pUnits.Count(u => !occupiedUnitIds.Contains(u.Id) && u.IsEnabled);
                            return new AiChartPointDto(
                                p.Name,
                                pAvail,
                                $"{pAvail} of {pUnits.Count} available",
                                pAvail > 0 ? "#16845B" : "#64748B");
                        }).ToList()));
                }
            }
        }

        // Build strictly portfolio-grounded & anonymized peer-comparative follow-up prompts (NEVER internet-browsing)
        var followUps = new List<string>();
        if (!asksPeerComparison)
        {
            string primaryState = props.FirstOrDefault()?.State ?? "Lagos";
            followUps.Add($"Compare my occupancy rate, rents, and service charges with anonymized peer landlords in {primaryState}");
        }
        if (availableUnits.Count > 0 && !lower.Contains("competitive") && !lower.Contains("benchmark"))
        {
            var u0 = availableUnits[0];
            var p0 = propsById[u0.PropertyId];
            followUps.Add(
                $"How does my ₦{u0.StandardRentAmount:N0}/year {u0.Bedrooms}-bedroom unit in {p0.Neighbourhood} compare with anonymized peer landlords?");
        }
        if (!asksAvailability)
        {
            followUps.Add("How many of my apartments are available for rent right now?");
        }
        if (!asksOccupied && occCount > 0)
        {
            followUps.Add("Which of my apartments are occupied and when do their leases end?");
        }
        if (!asksTenancies)
        {
            followUps.Add(expiring60d > 0
                ? $"Show my {expiring60d} tenanc{(expiring60d == 1 ? "y" : "ies")} expiring within the next 60 days"
                : "Show all my ongoing and expired tenancies with agreement confirmation status");
        }
        if (!asksFinance)
        {
            followUps.Add(totalArrears > 0m
                ? $"Show unpaid rent obligations behind my ₦{totalArrears:N0} arrears balance"
                : "Compare my caution deposits and service charges against anonymized peer landlords");
        }
        if (!asksMaintenance)
        {
            followUps.Add(openMntCount > 0
                ? $"Summarise the {openMntCount} open maintenance request{(openMntCount == 1 ? "s" : "s")} across my apartments"
                : "Are there any open maintenance or safety-critical repair tickets in my portfolio?");
        }

        return (directSb.ToString().Trim(), analysisSb.ToString().Trim(), charts, FilterSafeLandlordFollowUps(followUps));
    }

    private async Task<string> ExecuteDeterministicTenantHouseHuntingFallbackAsync(
        Guid userId,
        string cleanMsg,
        string? explicitState,
        List<string> executedTools,
        List<AssistantRecommendedAdDto> recommendedAds,
        CancellationToken ct)
    {
        executedTools.Add("search_verified_and_external_rentals");
        await ExecuteTenantSearchRentalsToolAsync(cleanMsg, explicitState, null, recommendedAds, ct);

        var (parsed, clarifications) = await _houseHunting.ParseNaturalLanguageSearchAsync(cleanMsg, ct);
        var loc = parsed.Locations?.FirstOrDefault();
        var sb = new StringBuilder();

        if (parsed.MaxBudget.HasValue && loc is not null && parsed.MinBedrooms.HasValue)
        {
            executedTools.Add("evaluate_fair_rent_benchmark");
            var eval = await _valuationEngine.EvaluateAsync(new ValuationSubjectInput(
                $"User Query ({parsed.MinBedrooms}-Bed in {loc.Neighbourhood})",
                loc.State, loc.CityOrLga, loc.Neighbourhood, null,
                parsed.PropertyType ?? PropertyType.FlatApartment,
                PropertyCondition.Good, FurnishingType.Unfurnished,
                parsed.MinBedrooms.Value, parsed.MinBedrooms.Value, null,
                parsed.MaxBudget.Value, parsed.PreferredFrequency, null, null), ct);

            sb.AppendLine($"### Fair-Rent Market Assessment ({loc.Neighbourhood}, {loc.State})");
            sb.AppendLine($"- **Target Rent**: ₦{eval.AskingRentAnnualised:N0}/year → **{eval.Classification}** ({eval.Confidence} confidence)");
            if (eval.BenchmarkMedianRent.HasValue)
                sb.AppendLine($"- **Comparable Median**: ₦{eval.BenchmarkMedianRent:N0}/year (Fair range: ₦{eval.EstimatedRangeLow:N0} – ₦{eval.EstimatedRangeHigh:N0})");
            sb.AppendLine($"- {eval.GroundedExplanation}\n");
        }

        var deduped = DeduplicateRecommendedAds(recommendedAds);
        if (deduped.Count > 0)
        {
            sb.AppendLine($"### Found {deduped.Count} Verified Matching Rental(s)");
            foreach (var ad in deduped.Take(6))
            {
                sb.AppendLine($"- **{ad.Title}** ({ad.Location}) — **₦{ad.AskingRent:N0}/yr** · {ad.Bedrooms} Bed / {ad.Bathrooms} Bath · **{ad.MatchScorePercent}% Match** ({ad.SourceName})\n  {ad.Summary}");
            }
        }
        else
        {
            sb.AppendLine("No exact listings matched every filter right now. Try broadening your area, bedroom count, or budget.");
        }

        if (clarifications.Count > 0)
            sb.AppendLine($"\n*Tip*: {string.Join(" ", clarifications)}");

        return sb.ToString();
    }

    private async Task<string> ExecuteGetLandlordPropertiesToolAsync(Guid orgId, string? search, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var propsQuery = _db.Properties.AsNoTracking().Where(p => p.OrganisationId == orgId && !p.IsDeleted);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            propsQuery = propsQuery.Where(p =>
                p.Name.ToLower().Contains(term) ||
                p.Neighbourhood.ToLower().Contains(term) ||
                p.State.ToLower().Contains(term));
        }

        var props = await propsQuery.OrderBy(p => p.Name).ToListAsync(ct);
        var propIds = props.Select(p => p.Id).ToList();
        var units = await _db.Units.AsNoTracking()
            .Where(u => propIds.Contains(u.PropertyId) && !u.IsDeleted)
            .ToListAsync(ct);

        var occupiedSet = (await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now)
            .Select(t => t.UnitId)
            .Distinct()
            .ToListAsync(ct)).ToHashSet();

        var items = props.Select(p =>
        {
            var pUnits = units.Where(u => u.PropertyId == p.Id).ToList();
            int occ = pUnits.Count(u => occupiedSet.Contains(u.Id));
            return new
            {
                p.Name,
                Type = p.PropertyType.ToString(),
                Condition = p.Condition.ToString(),
                Address = $"{p.StreetAddress}, {p.Neighbourhood}, {p.CityOrLga}, {p.State}",
                TotalApartments = pUnits.Count,
                OccupiedApartments = occ,
                VacantApartments = Math.Max(0, pUnits.Count - occ),
                Amenities = new
                {
                    BoreholeWater = p.HasBoreholeWater,
                    Security24Hr = p.Has24HrSecurity,
                    StandbyGenerator = p.HasStandbyGenerator,
                    p.ParkingSpaces
                }
            };
        });

        return JsonSerializer.Serialize(items);
    }

    private async Task<string> ExecuteGetLandlordApartmentsToolAsync(Guid orgId, string? propertyName, string occupancyFilter, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var propsMap = await _db.Properties.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && !p.IsDeleted)
            .ToDictionaryAsync(p => p.Id, p => new { p.Name, Location = $"{p.Neighbourhood}, {p.State}" }, ct);

        var units = await _db.Units.AsNoTracking()
            .Include(u => u.OtherCharges)
            .Include(u => u.Bills)
            .Where(u => u.OrganisationId == orgId && !u.IsDeleted)
            .OrderBy(u => u.UnitNumber)
            .ToListAsync(ct);

        var occupiedTenancies = await (
            from t in _db.Tenancies.AsNoTracking()
            join ten in _db.Tenants.AsNoTracking() on t.TenantId equals ten.Id
            where t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.StartDateUtc <= now && t.EndDateUtc >= now
            select new { t.UnitId, ten.FullName, t.EndDateUtc }
        ).ToListAsync(ct);

        var result = units
            .Where(u => propsMap.ContainsKey(u.PropertyId))
            .Select(u =>
            {
                var pInfo = propsMap[u.PropertyId];
                var occ = occupiedTenancies.FirstOrDefault(x => x.UnitId == u.Id);
                bool isOccupied = occ is not null;
                return new
                {
                    Apartment = u.UnitNumber,
                    Property = pInfo.Name,
                    pInfo.Location,
                    Type = u.UnitType.ToString(),
                    u.Bedrooms,
                    u.Bathrooms,
                    Furnishing = u.Furnishing.ToString(),
                    Occupancy = isOccupied ? "Occupied" : "Vacant",
                    AvailableForRent = !isOccupied && u.IsEnabled,
                    CurrentTenant = occ?.FullName,
                    TenancyEndsOn = occ?.EndDateUtc.ToString("yyyy-MM-dd"),
                    VacantSince = !isOccupied && u.VacantDateUtc.HasValue ? u.VacantDateUtc.Value.ToString("yyyy-MM-dd") : null,
                    IsEnabled = u.IsEnabled,
                    Rent = u.StandardRentAmount,
                    RentCycle = u.RentFrequency.ToString(),
                    ServiceCharge = u.AnnualServiceCharge,
                    SecurityDeposit = u.CautionDepositAmount,
                    LegalFee = u.LegalFeeAmount,
                    OtherCharges = u.OtherCharges.Select(c => new { c.ChargeName, c.Amount, c.IsRefundable }),
                    RecurringBills = u.Bills.Select(b => new { b.BillName, b.Category, b.Amount, Cycle = b.Cycle.ToString() })
                };
            });

        if (!string.IsNullOrWhiteSpace(propertyName))
            result = result.Where(r => r.Property.Contains(propertyName.Trim(), StringComparison.OrdinalIgnoreCase));

        if (string.Equals(occupancyFilter, "occupied", StringComparison.OrdinalIgnoreCase))
            result = result.Where(r => r.Occupancy == "Occupied");
        else if (string.Equals(occupancyFilter, "vacant", StringComparison.OrdinalIgnoreCase))
            result = result.Where(r => r.Occupancy == "Vacant");

        return JsonSerializer.Serialize(result.ToList());
    }

    private async Task<string> ExecuteGetLandlordTenanciesToolAsync(Guid orgId, string statusFilter, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var rows = await (
            from t in _db.Tenancies.AsNoTracking()
            join ten in _db.Tenants.AsNoTracking() on t.TenantId equals ten.Id
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            where t.OrganisationId == orgId
            orderby t.EndDateUtc descending
            select new
            {
                t.Id,
                TenantName = ten.FullName,
                TenantEmail = ten.Email,
                TenantPhone = ten.PhoneNumber,
                Property = p.Name,
                Apartment = u.UnitNumber,
                t.StartDateUtc,
                t.EndDateUtc,
                t.RentAmount,
                RentCycle = t.RentFrequency.ToString(),
                t.ServiceChargeAmount,
                t.SecurityDepositAmount,
                RawStatus = t.Status
            }).ToListAsync(ct);

        var tIds = rows.Select(r => r.Id).ToList();
        var balances = await _db.RentObligations.AsNoTracking()
            .Where(o => tIds.Contains(o.TenancyId) && o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed)
            .GroupBy(o => o.TenancyId)
            .Select(g => new { TenancyId = g.Key, Balance = g.Sum(x => x.BalanceAmount) })
            .ToDictionaryAsync(x => x.TenancyId, x => x.Balance, ct);

        var agreements = await _db.Agreements.AsNoTracking()
            .Include(a => a.Acknowledgements)
            .Where(a => tIds.Contains(a.TenancyId))
            .ToListAsync(ct);

        var items = rows.Select(r =>
        {
            bool isOngoing = r.RawStatus != TenancyStatus.Expired &&
                             r.RawStatus != TenancyStatus.Terminated &&
                             r.EndDateUtc >= now;
            var agr = agreements.FirstOrDefault(a => a.TenancyId == r.Id);
            return new
            {
                r.TenantName,
                r.TenantEmail,
                r.TenantPhone,
                r.Property,
                r.Apartment,
                StartDate = r.StartDateUtc.ToString("yyyy-MM-dd"),
                EndDate = r.EndDateUtc.ToString("yyyy-MM-dd"),
                Status = isOngoing ? "Ongoing" : (r.RawStatus == TenancyStatus.Terminated ? "Ended" : "Expired"),
                DaysUntilExpiry = (int)Math.Ceiling((r.EndDateUtc - now).TotalDays),
                r.RentAmount,
                r.RentCycle,
                OutstandingBalance = balances.GetValueOrDefault(r.Id, 0m),
                AgreementUploaded = agr is not null,
                AgreementConfirmedByTenant = agr?.Acknowledgements.Any(ack => ack.SignerRole == "Tenant") ?? false
            };
        });

        if (string.Equals(statusFilter, "ongoing", StringComparison.OrdinalIgnoreCase))
            items = items.Where(i => i.Status == "Ongoing");
        else if (string.Equals(statusFilter, "expired", StringComparison.OrdinalIgnoreCase))
            items = items.Where(i => i.Status != "Ongoing");

        return JsonSerializer.Serialize(items.ToList());
    }

    private async Task<string> ExecuteGetLandlordFinanceToolAsync(Guid orgId, CancellationToken ct)
    {
        decimal collected = await _db.Payments.AsNoTracking()
            .Where(p => p.OrganisationId == orgId && p.Purpose == PaymentPurpose.RentalPayment && p.Status == PaymentStatus.Verified && !p.IsReversed)
            .SumAsync(p => (decimal?)p.Amount, ct) ?? 0m;

        decimal expenses = await _db.Expenses.AsNoTracking()
            .Where(e => e.OrganisationId == orgId)
            .SumAsync(e => (decimal?)e.Amount, ct) ?? 0m;

        decimal deposits = await _db.Deposits.AsNoTracking()
            .Where(d => d.OrganisationId == orgId)
            .SumAsync(d => (decimal?)(d.AmountHeld - d.AmountRefunded), ct) ?? 0m;

        var unpaid = await (
            from o in _db.RentObligations.AsNoTracking()
            join t in _db.Tenants.AsNoTracking() on o.TenantId equals t.Id
            join p in _db.Properties.AsNoTracking() on o.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on o.UnitId equals u.Id
            where o.OrganisationId == orgId && o.BalanceAmount > 0m && o.Status != ObligationStatus.Waived && o.Status != ObligationStatus.Reversed
            select new
            {
                Tenant = t.FullName,
                Property = p.Name,
                Apartment = u.UnitNumber,
                o.Title,
                o.TotalAmount,
                o.AmountPaid,
                o.BalanceAmount,
                DueDate = o.DueDateUtc.ToString("yyyy-MM-dd")
            }).ToListAsync(ct);

        return JsonSerializer.Serialize(new
        {
            TotalRentCollected = collected,
            TotalExpenses = expenses,
            NetOperatingIncome = collected - expenses,
            SecurityDepositsHeld = deposits,
            TotalOutstandingArrears = unpaid.Sum(x => x.BalanceAmount),
            UnpaidObligations = unpaid
        });
    }

    private async Task<string> ExecuteGetLandlordMaintenanceToolAsync(Guid orgId, CancellationToken ct)
    {
        var items = await (
            from m in _db.MaintenanceRequests.AsNoTracking()
            join p in _db.Properties.AsNoTracking() on m.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on m.UnitId equals u.Id
            join t in _db.Tenants.AsNoTracking() on m.TenantId equals t.Id
            where m.OrganisationId == orgId
            orderby m.CreatedAtUtc descending
            select new
            {
                m.TicketNumber,
                m.Title,
                Category = m.Category.ToString(),
                Priority = m.Priority.ToString(),
                Status = m.Status.ToString(),
                Property = p.Name,
                Apartment = u.UnitNumber,
                Tenant = t.FullName,
                AssignedTechnician = m.AssignedContractorOrStaffName,
                RepairCost = m.TotalRecordedCost,
                CreatedOn = m.CreatedAtUtc.ToString("yyyy-MM-dd")
            }).ToListAsync(ct);

        return JsonSerializer.Serialize(items);
    }

    private async Task<(string? Content, string? Model, int? PromptTokens, int? CompletionTokens)> TrySynthesiseWithActiveLlmAsync(
        ResolvedPlatformAiSettings aiSettings,
        string domain,
        string userQuestion,
        string deterministicEvidence,
        CancellationToken ct)
    {
        var messages = new object[]
        {
            new
            {
                role = "system",
                content = "You are OgaLandLord AI, a trustworthy Nigerian PropTech assistant. Explain ONLY the deterministic evidence provided below clearly and concisely in Markdown. Never invent benchmarks, property availability, financial figures, or ownership facts. Format money in Nigerian Naira (₦)."
            },
            new
            {
                role = "user",
                content = $"Domain: {domain}\nUser Question: {userQuestion}\n\nAuthoritative Platform Evidence:\n{deterministicEvidence}"
            }
        };

        if (string.Equals(aiSettings.ActiveAiProvider, "Ollama", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                string ollamaBase = (_config["Ollama:BaseUrl"] ?? "http://localhost:11434").TrimEnd('/');
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(TimeSpan.FromSeconds(45));
                using var req = new HttpRequestMessage(HttpMethod.Post, $"{ollamaBase}/api/chat");
                req.Content = new StringContent(JsonSerializer.Serialize(new
                {
                    model = aiSettings.ActiveAiModel,
                    stream = false,
                    think = false,
                    options = new { temperature = 0.2, num_ctx = 4096, num_predict = 700 },
                    messages
                }), Encoding.UTF8, "application/json");

                using var resp = await _http.SendAsync(req, cts.Token);
                if (!resp.IsSuccessStatusCode) return (null, null, null, null);
                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(cts.Token));
                var root = doc.RootElement;
                string? content = root.GetProperty("message").GetProperty("content").GetString();
                int pTok = root.TryGetProperty("prompt_eval_count", out var pe) && pe.TryGetInt32(out int pv) ? pv : 120;
                int cTok = root.TryGetProperty("eval_count", out var ec) && ec.TryGetInt32(out int cv) ? cv : 80;
                return (content, $"ollama:{aiSettings.ActiveAiModel}", pTok, cTok);
            }
            catch
            {
                return (null, null, null, null);
            }
        }

        string? apiKey = _config["OpenAI:ApiKey"] ?? Environment.GetEnvironmentVariable("OPENAI_API_KEY");
        if (string.IsNullOrWhiteSpace(apiKey) || apiKey.StartsWith("YOUR_", StringComparison.OrdinalIgnoreCase))
            return (null, null, null, null);

        try
        {
            string requestedModel = aiSettings.ActiveAiModel;
            bool isReasoningFamily = requestedModel.StartsWith("gpt-5", StringComparison.OrdinalIgnoreCase) ||
                                     requestedModel.StartsWith("o1", StringComparison.OrdinalIgnoreCase) ||
                                     requestedModel.StartsWith("o3", StringComparison.OrdinalIgnoreCase) ||
                                     requestedModel.StartsWith("o4", StringComparison.OrdinalIgnoreCase);

            using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/chat/completions");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

            object payload = isReasoningFamily
                ? new { model = requestedModel, reasoning_effort = "minimal", messages }
                : new { model = requestedModel, temperature = 0.2, messages };

            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            using var resp = await _http.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode) return (null, null, null, null);
            using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
            var root = doc.RootElement;
            string? content = root.GetProperty("choices")[0].GetProperty("message").GetProperty("content").GetString();
            string? resolvedModel = root.TryGetProperty("model", out var mEl) ? mEl.GetString() : requestedModel;
            int? pTok = null;
            int? cTok = null;
            if (root.TryGetProperty("usage", out var usageEl))
            {
                if (usageEl.TryGetProperty("prompt_tokens", out var pt)) pTok = pt.GetInt32();
                if (usageEl.TryGetProperty("completion_tokens", out var ctEl)) cTok = ctEl.GetInt32();
            }
            return (content, resolvedModel, pTok, cTok);
        }
        catch
        {
            return (null, null, null, null);
        }
    }

    public Task<(decimal CreditsUsed, decimal? CreditsBalanceAfter, int PromptTokens, int CompletionTokens)> RecordAiInteractionAsync(
        Guid userId,
        Guid? orgId,
        string domain,
        string toolsCsv,
        string input,
        string output,
        bool injectionFlagged,
        int latencyMs,
        string modelUsed,
        int? actualPromptTokens = null,
        int? actualCompletionTokens = null,
        CancellationToken ct = default) =>
        LogAiInteractionAsync(userId, orgId, domain, toolsCsv, input, output, injectionFlagged, latencyMs, modelUsed, actualPromptTokens, actualCompletionTokens, ct);

    private async Task<(decimal CreditsUsed, decimal? CreditsBalanceAfter, int PromptTokens, int CompletionTokens)> LogAiInteractionAsync(
        Guid userId,
        Guid? orgId,
        string domain,
        string toolsCsv,
        string input,
        string output,
        bool injectionFlagged,
        int latencyMs,
        string modelUsed,
        int? actualPromptTokens,
        int? actualCompletionTokens,
        CancellationToken ct)
    {
        string requestorType = "Tenant";
        string requestorName = "Guest User";
        string requestorEmail = string.Empty;
        string? orgName = null;
        Guid? resolvedOrgId = orgId;

        bool isExplicitTenantDomain =
            !orgId.HasValue &&
            (string.Equals(domain, "HouseHunting", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(domain, "NLSearchParser", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(domain, "PropertyComparison", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(domain, "Tenant", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(domain, "Agreement", StringComparison.OrdinalIgnoreCase));

        if (userId != Guid.Empty)
        {
            var usr = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId, ct);
            var prof = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId, ct);
            var roles = await _db.UserRoleAssignments.AsNoTracking()
                .Where(r => r.UserId == userId)
                .Select(r => r.Role)
                .ToListAsync(ct);

            requestorEmail = usr?.Email ?? string.Empty;
            string fullName = prof is not null ? $"{prof.FirstName} {prof.LastName}".Trim() : string.Empty;
            requestorName = !string.IsNullOrWhiteSpace(fullName)
                ? fullName
                : (!string.IsNullOrWhiteSpace(requestorEmail) ? requestorEmail : userId.ToString()[..8]);

            if (!resolvedOrgId.HasValue &&
                !isExplicitTenantDomain &&
                (string.Equals(domain, "Landlord", StringComparison.OrdinalIgnoreCase) ||
                 roles.Contains(SystemRole.OrganisationOwner) ||
                 roles.Contains(SystemRole.PropertyManager)))
            {
                resolvedOrgId = await _db.UserOrganisationMemberships.AsNoTracking()
                    .Where(m => m.UserId == userId && m.IsActive)
                    .Select(m => (Guid?)m.OrganisationId)
                    .FirstOrDefaultAsync(ct);
            }

            if (resolvedOrgId.HasValue)
            {
                orgName = await _db.Organisations.AsNoTracking()
                    .Where(o => o.Id == resolvedOrgId.Value)
                    .Select(o => o.Name)
                    .FirstOrDefaultAsync(ct);
            }

            if (roles.Contains(SystemRole.PlatformAdministrator) ||
                string.Equals(domain, "ConnectorWebScraper", StringComparison.OrdinalIgnoreCase))
            {
                requestorType = "Admin";
            }
            else if (resolvedOrgId.HasValue ||
                     string.Equals(domain, "Landlord", StringComparison.OrdinalIgnoreCase) ||
                     (!isExplicitTenantDomain && (roles.Contains(SystemRole.OrganisationOwner) || roles.Contains(SystemRole.PropertyManager))))
            {
                requestorType = "Landlord";
            }
            else
            {
                requestorType = "Tenant";
            }
        }
        else
        {
            requestorType = "PublicGuest";
        }

        var configuredModels = await _db.AIModels.AsNoTracking().Where(m => m.IsEnabled).ToListAsync(ct);
        var aiSettings = await ResolvePlatformAiSettingsAsync(ct);
        decimal fxRate = aiSettings.UsdToNgnExchangeRate;

        int pTokens = actualPromptTokens ?? Math.Max(16, (input?.Length ?? 0) / 4);
        int cTokens = actualCompletionTokens ?? Math.Max(24, (output?.Length ?? 0) / 4);
        var cost = AiModelPricingCatalog.CalculateCost(modelUsed, pTokens, cTokens, fxRate, configuredModels);

        var aiReq = new AIRequest
        {
            UserId = userId,
            OrganisationId = resolvedOrgId,
            RequestorType = requestorType,
            RequestorName = requestorName,
            RequestorEmail = requestorEmail,
            OrganisationName = orgName,
            AssistantDomain = domain,
            ModelUsed = modelUsed,
            PromptVersion = "v2.0.0",
            RedactedInputSummary = (input ?? string.Empty).Length > 240 ? input![..240] : (input ?? string.Empty),
            OutputSummary = (output ?? string.Empty).Length > 400 ? output![..400] : (output ?? string.Empty),
            WasPromptInjectionFlagged = injectionFlagged,
            LatencyMs = latencyMs,
            Succeeded = true
        };
        _db.AIRequests.Add(aiReq);

        // Calculate Tenant AI Credit Usage (4:1 output-to-input weight -> 1000 in / 250 out = 1 credit),
        // deduct from Tenant wallet balance, and compute exact per-call Revenue & Profit!
        var (weightedTokens, _) = AiCreditCalculator.CalculateCreditsFromTokens(pTokens, cTokens);
        decimal creditsUsed = 0m;
        decimal? creditsBalanceAfter = null;
        decimal pricePerCreditNgn = aiSettings.TenantPricePerCreditNgn;
        decimal chargedNgn = 0m;
        decimal chargedUsd = 0m;
        decimal profitNgn = 0m;
        decimal profitUsd = 0m;

        if (string.Equals(requestorType, "Tenant", StringComparison.OrdinalIgnoreCase) && userId != Guid.Empty)
        {
            var econ = AiCreditCalculator.CalculateTenantCallEconomics(
                pTokens,
                cTokens,
                pricePerCreditNgn,
                cost.EstimatedCostUsd,
                cost.EstimatedCostNgn,
                cost.UsdToNgnRate);

            creditsUsed = econ.CreditsUsed;
            pricePerCreditNgn = econ.PricePerCreditNgn;
            chargedNgn = econ.ChargedAmountNgn;
            chargedUsd = econ.ChargedAmountUsd;
            profitNgn = econ.ProfitNgn;
            profitUsd = econ.ProfitUsd;

            var wallet = await _db.TenantAiCreditWallets.FirstOrDefaultAsync(w => w.UserId == userId, ct);
            if (wallet is null)
            {
                wallet = new TenantAiCreditWallet
                {
                    UserId = userId,
                    BalanceCredits = 0m,
                    TotalCreditsPurchased = 0m,
                    TotalCreditsUsed = 0m,
                    TotalAmountSpentNgn = 0m
                };
                _db.TenantAiCreditWallets.Add(wallet);
            }

            decimal balanceBefore = wallet.BalanceCredits;
            decimal balanceAfter = Math.Max(0m, decimal.Round(balanceBefore - creditsUsed, 4));
            wallet.BalanceCredits = balanceAfter;
            wallet.TotalCreditsUsed = decimal.Round(wallet.TotalCreditsUsed + creditsUsed, 4);
            wallet.LastUsedAtUtc = DateTime.UtcNow;
            creditsBalanceAfter = balanceAfter;

            _db.TenantAiCreditTransactions.Add(new TenantAiCreditTransaction
            {
                UserId = userId,
                TransactionType = "UsageDebit",
                AIRequestId = aiReq.Id,
                PromptTokens = pTokens,
                CompletionTokens = cTokens,
                WeightedTokens = econ.WeightedTokens,
                CreditsDelta = -creditsUsed,
                BalanceBefore = balanceBefore,
                BalanceAfter = balanceAfter,
                PricePerCreditNgn = pricePerCreditNgn,
                ChargedAmountNgn = chargedNgn,
                ProviderCostNgn = cost.EstimatedCostNgn,
                ProfitNgn = profitNgn,
                Description = $"{domain}: {(aiReq.RedactedInputSummary.Length > 80 ? aiReq.RedactedInputSummary[..80] + "…" : aiReq.RedactedInputSummary)}"
            });
        }

        _db.AIUsageRecords.Add(new AIUsageRecord
        {
            AIRequestId = aiReq.Id,
            UserId = userId,
            OrganisationId = resolvedOrgId,
            RequestorType = requestorType,
            ModelUsed = modelUsed,
            PromptTokens = pTokens,
            CompletionTokens = cTokens,
            TotalTokens = pTokens + cTokens,
            WeightedTokens = weightedTokens,
            CreditsUsed = creditsUsed,
            CreditsBalanceAfter = creditsBalanceAfter,
            PricePerCreditNgn = string.Equals(requestorType, "Tenant", StringComparison.OrdinalIgnoreCase) ? pricePerCreditNgn : 0m,
            ChargedAmountNgn = chargedNgn,
            ChargedAmountUsd = chargedUsd,
            InputCostPer1kTokensUsd = cost.InputCostPer1kTokensUsd,
            OutputCostPer1kTokensUsd = cost.OutputCostPer1kTokensUsd,
            EstimatedCostUsd = cost.EstimatedCostUsd,
            UsdToNgnRate = cost.UsdToNgnRate,
            EstimatedCostNgn = cost.EstimatedCostNgn,
            ProfitNgn = profitNgn,
            ProfitUsd = profitUsd
        });

        foreach (var tool in toolsCsv.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            _db.AIToolExecutions.Add(new AIToolExecution
            {
                AIRequestId = aiReq.Id,
                UserId = userId,
                OrganisationId = resolvedOrgId,
                ToolName = tool,
                Authorised = true,
                ExecutionOutcome = "Success"
            });
        }

        await _db.SaveChangesAsync(ct);
        return (creditsUsed, creditsBalanceAfter, pTokens, cTokens);
    }
}
