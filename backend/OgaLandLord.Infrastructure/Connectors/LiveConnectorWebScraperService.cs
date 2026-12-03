using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.AI;
using OgaLandLord.Domain.Modules.Discovery;
using OgaLandLord.Domain.Modules.Marketplace;

namespace OgaLandLord.Infrastructure.Connectors;

public sealed record ParsedRentalSearchIntent(
    string OriginalQuery,
    string? State,
    string? CityOrArea,
    string? SubAreaOrRoad,
    string? EstateName,
    string? EstateStem,
    int? ExactBedrooms,
    int? MinBedrooms,
    int? MaxBedrooms,
    string? PropertyCategory, // Duplex | FlatApartment | StudioSelfContain | Bungalow | CommercialPremises
    decimal? MinBudgetNgn,
    decimal? MaxBudgetNgn,
    IReadOnlyList<string> RequiredAmenities,
    string CleanPortalKeywords,
    string CleanSearchPhrase)
{
    public string DescribeSummary()
    {
        var parts = new List<string>();
        if (ExactBedrooms.HasValue) parts.Add($"{ExactBedrooms}-Bedroom");
        else if (MinBedrooms.HasValue) parts.Add($"{MinBedrooms}+ Bedroom");

        if (!string.IsNullOrWhiteSpace(PropertyCategory))
            parts.Add(PropertyCategory == "FlatApartment" ? "Flat / Apartment" : PropertyCategory);
        else
            parts.Add("Rental Property");

        var locParts = new[] { EstateName, SubAreaOrRoad, CityOrArea, State }
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();
        if (locParts.Length > 0)
            parts.Add($"in {string.Join(", ", locParts)}");

        if (MinBudgetNgn.HasValue && MaxBudgetNgn.HasValue)
            parts.Add($"₦{MinBudgetNgn.Value:N0}–₦{MaxBudgetNgn.Value:N0}/yr");
        else if (MaxBudgetNgn.HasValue)
            parts.Add($"≤ ₦{MaxBudgetNgn.Value:N0}/yr");
        else if (MinBudgetNgn.HasValue)
            parts.Add($"≥ ₦{MinBudgetNgn.Value:N0}/yr");

        if (RequiredAmenities.Count > 0)
            parts.Add($"with {string.Join(", ", RequiredAmenities)}");

        return string.Join(" ", parts);
    }
}

public sealed record LiveScrapedAdvertDto(
    string ExternalRecordId,
    string SourceName,
    string SourceCode,
    string EvidenceUrl,
    string SearchPageUrl,
    string CoverImageUrl,
    IReadOnlyList<string> MediaUrls,
    string Title,
    string RawSnippet,
    string AiSummary,
    string PropertyType,
    string Condition,
    string Furnishing,
    string? EstateName,
    string Neighbourhood,
    string CityOrLga,
    string State,
    int Bedrooms,
    int Bathrooms,
    decimal? FloorAreaSqm,
    decimal AskingRent,
    decimal BenchmarkMedianRent,
    string Currency,
    string RentFrequency,
    string AiPriceClassification,
    int AiMatchReadinessPercent,
    string AiEngineUsed,
    IReadOnlyList<string> Facilities,
    DateTime ExtractedAtUtc,
    int MatchScorePercent = 92,
    IReadOnlyList<string>? MatchedCriteria = null,
    string? MatchExplanation = null);

public sealed record LiveConnectorScrapeResultDto(
    string RunId,
    DateTime ExecutedAtUtc,
    string AiEngineUsed,
    long ElapsedMs,
    int ConnectorsQueried,
    IReadOnlyList<string> FetchedSearchUrls,
    IReadOnlyList<string> Warnings,
    int TotalAdsExtracted,
    IReadOnlyList<LiveScrapedAdvertDto> Ads,
    int RawCandidatesScanned = 0,
    int RejectedNonMatchingCount = 0,
    ParsedRentalSearchIntent? ParsedIntent = null,
    IReadOnlyList<string>? SampleRejections = null,
    int PromptTokensUsed = 0,
    int CompletionTokensUsed = 0);

public sealed record AiTestGroundProgressEvent(
    string Stage,          // intent | marketplace | connector | verification | synthesis | error
    string Status,         // running | done | warning
    string Title,
    string Detail,
    string? ConnectorCode = null,
    string? SearchUrl = null,
    int? RawScanned = null,
    int? MatchedCount = null,
    int? RejectedCount = null,
    object? Payload = null);

public sealed record AiTestConnectorBreakdownDto(
    string SourceName,
    string SourceCode,
    string SearchUrl,
    int RawScanned,
    int MatchedCount,
    int RejectedCount,
    IReadOnlyList<string> SampleRejectionReasons,
    string? Warning);

public sealed record AiTestTelemetryDto(
    string ModelUsed,
    string Provider,
    int PromptTokens,
    int CompletionTokens,
    int TotalTokens,
    decimal InputCostPer1mUsd,
    decimal OutputCostPer1mUsd,
    decimal EstimatedCostUsd,
    decimal UsdToNgnRate,
    decimal EstimatedCostNgn,
    long ElapsedMs);

public sealed record AiTestGroundResultDto(
    string RunId,
    string ReplyMarkdown,
    ParsedRentalSearchIntent ParsedIntent,
    IReadOnlyList<LiveScrapedAdvertDto> Matches,
    IReadOnlyList<AiTestConnectorBreakdownDto> ConnectorBreakdown,
    AiTestTelemetryDto Telemetry);

public interface ILiveConnectorWebScraperService
{
    Task<IReadOnlyList<string>> GetAvailableOllamaModelsAsync(CancellationToken ct = default);

    Task<LiveConnectorScrapeResultDto> ScrapeConnectorLiveAsync(
        ListingSource source,
        SourceConnector connector,
        string? searchQuery,
        string? targetState,
        int maxAds,
        string aiEngine = "gpt-4o-mini",
        string? ollamaModel = null,
        bool persistToBackgroundPool = false,
        CancellationToken ct = default);

    Task<IReadOnlyList<LiveConnectorScrapeResultDto>> ScrapeConnectorsInParallelAsync(
        IReadOnlyList<SourceConnector> connectors,
        string? searchQuery,
        string? targetState,
        int maxAdsPerConnector,
        string aiEngine = "gpt-4o-mini",
        string? ollamaModel = null,
        bool persistToBackgroundPool = false,
        CancellationToken ct = default,
        bool logAiUsage = true,
        OgaLandLord.Application.Modules.AI.RephrasedTenantSearchPrompt? preParsedPrompt = null);

    Task<AiTestGroundResultDto> RunInteractiveAiTestGroundAsync(
        AiTestGroundChatRequest request,
        Func<AiTestGroundProgressEvent, Task>? onProgress = null,
        CancellationToken ct = default);
}

/// <summary>
/// Precision Live Web Search, LLM Intent Parser &amp; Strict Query-Matching Engine for Background AI House-Hunting &amp; Admin AI Test Ground.
/// - Parses conversational queries (e.g. "what 4 bedroom duplexes are available in royal pine estates, orchid. lekki")
///   into structured filters (Estate, Sub-Area/Road, City/Area, State, Exact Bedrooms, Property Type, Budget, Amenities).
/// - Builds portal-optimal search URLs (NPC ?bedrooms=&amp;keywords=, PropertyPro ?search=&amp;bedroom=, Jiji area-scoped query).
/// - Strictly verifies every candidate via both deterministic hard-constraint checks AND LLM semantic verification so
///   ONLY adverts matching the user's exact query are returned, ranked with an explicit Match Score (0–100%).
/// </summary>
public class LiveConnectorWebScraperService : ILiveConnectorWebScraperService
{
    private readonly HttpClient _http;
    private readonly IAppDbContext _db;
    private readonly IConfiguration _config;
    private readonly ICurrentUserContext? _currentUser;

    private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "what", "which", "where", "who", "are", "is", "was", "were", "available", "currently",
        "in", "at", "on", "inside", "within", "around", "for", "rent", "to", "let", "lease",
        "please", "show", "me", "find", "search", "looking", "need", "want", "can", "i", "get",
        "any", "some", "the", "a", "an", "of", "and", "or", "with", "that", "have", "has",
        "list", "give", "tell", "about", "there", "now", "good", "nice", "affordable",
        "check", "checking", "decent", "clean", "neat", "modern", "luxury", "standard",
        "executive", "tastefully", "finished", "built", "newly", "brand", "new",
        "per", "annum", "pa", "yearly", "annual", "annually", "month", "monthly",
        "naira", "ngn", "million", "millions", "thousand", "thousands",
        "below", "under", "less", "than", "maximum", "max", "minimum", "min",
        "above", "over", "budget", "price", "amount", "cost", "between", "from", "up", "most", "least"
    };

    private static readonly string[] AllNigerianStates =
    [
        "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno",
        "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT", "Gombe", "Imo",
        "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa",
        "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba",
        "Yobe", "Zamfara"
    ];

    private static readonly (string AreaName, string StateName, string PortalSlug, string[] Aliases)[] KnownCitiesAndAreas =
    [
        ("Lekki", "Lagos", "lekki", ["lekki", "lekki phase 1", "lekki phase 2"]),
        ("Ikoyi", "Lagos", "ikoyi", ["ikoyi", "old ikoyi", "banana island", "parkview"]),
        ("Victoria Island", "Lagos", "victoria-island", ["victoria island", "oniru"]),
        ("Ajah", "Lagos", "ajah", ["ajah", "sangotedo", "badore", "abraham adesanya"]),
        ("Ikeja", "Lagos", "ikeja", ["ikeja", "ikeja gra", "opebi", "allen avenue", "alausa", "adeniyi jones"]),
        ("Yaba", "Lagos", "yaba", ["yaba", "akoka", "alagomeji", "sabo yaba"]),
        ("Surulere", "Lagos", "surulere", ["surulere", "bode thomas", "adeniran ogunsanya"]),
        ("Magodo", "Lagos", "magodo", ["magodo"]),
        ("Gbagada", "Lagos", "gbagada", ["gbagada"]),
        ("Maryland", "Lagos", "maryland", ["maryland"]),
        ("Ogudu", "Lagos", "ogudu", ["ogudu"]),
        ("Ilupeju", "Lagos", "ilupeju", ["ilupeju"]),
        ("Festac", "Lagos", "festac", ["festac"]),
        ("Ikorodu", "Lagos", "ikorodu", ["ikorodu"]),
        ("Epe", "Lagos", "epe", ["epe"]),
        ("Maitama", "FCT", "maitama", ["maitama"]),
        ("Wuse", "FCT", "wuse", ["wuse 2", "wuse ii", "wuse"]),
        ("Asokoro", "FCT", "asokoro", ["asokoro"]),
        ("Gwarinpa", "FCT", "gwarinpa", ["gwarinpa"]),
        ("Jabi", "FCT", "jabi", ["jabi"]),
        ("Utako", "FCT", "utako", ["utako"]),
        ("Katampe", "FCT", "katampe", ["katampe", "katampe extension"]),
        ("Guzape", "FCT", "guzape", ["guzape"]),
        ("Jahi", "FCT", "jahi", ["jahi"]),
        ("Mabushi", "FCT", "mabushi", ["mabushi"]),
        ("Life Camp", "FCT", "life-camp", ["life camp", "lifecamp"]),
        ("Garki", "FCT", "garki", ["garki"]),
        ("Apo", "FCT", "apo", ["apo"]),
        ("Lokogoma", "FCT", "lokogoma", ["lokogoma"]),
        ("Lugbe", "FCT", "lugbe", ["lugbe"]),
        ("Kubwa", "FCT", "kubwa", ["kubwa"]),
        ("Port Harcourt", "Rivers", "port-harcourt", ["port harcourt", "peter odili", "trans amadi", "woji", "ada george"]),
        ("Ibadan", "Oyo", "ibadan", ["ibadan", "bodija", "jericho", "oluyole", "akobo"]),
        ("Abeokuta", "Ogun", "abeokuta", ["abeokuta"]),
        ("Enugu", "Enugu", "enugu", ["enugu", "independence layout", "new haven"]),
        ("Benin City", "Edo", "benin-city", ["benin city", "benin"]),
        ("Asaba", "Delta", "asaba", ["asaba"]),
        ("Uyo", "Akwa Ibom", "uyo", ["uyo"]),
        ("Owerri", "Imo", "owerri", ["owerri"]),
        ("Kano", "Kano", "kano", ["kano"])
    ];

    private static readonly (string SubAreaName, string ParentArea, string StateName, string[] Aliases)[] KnownSubAreasAndCorridors =
    [
        ("Orchid", "Lekki", "Lagos", ["orchid road", "orchid"]),
        ("Ikate", "Lekki", "Lagos", ["ikate elegushi", "ikate"]),
        ("Chevron", "Lekki", "Lagos", ["chevron drive", "chevron toll", "chevron alternative", "chevron"]),
        ("Osapa", "Lekki", "Lagos", ["osapa london", "osapa"]),
        ("Agungi", "Lekki", "Lagos", ["agungi"]),
        ("Ologolo", "Lekki", "Lagos", ["ologolo"]),
        ("Igbo Efon", "Lekki", "Lagos", ["igbo efon", "igbo-efon"]),
        ("Jakande", "Lekki", "Lagos", ["jakande"]),
        ("Ikota", "Lekki", "Lagos", ["ikota", "ikota villa"]),
        ("VGC", "Lekki", "Lagos", ["victoria garden city", "vgc"]),
        ("Conservation", "Lekki", "Lagos", ["conservation road", "lekki conservation"]),
        ("Lekki Phase 1", "Lekki", "Lagos", ["lekki phase 1", "lekki phase i", "phase 1 lekki"]),
        ("Lekki Phase 2", "Lekki", "Lagos", ["lekki phase 2", "lekki phase ii"]),
        ("Oniru", "Victoria Island", "Lagos", ["oniru"]),
        ("Banana Island", "Ikoyi", "Lagos", ["banana island"]),
        ("Old Ikoyi", "Ikoyi", "Lagos", ["old ikoyi"]),
        ("Parkview", "Ikoyi", "Lagos", ["parkview"]),
        ("Sangotedo", "Ajah", "Lagos", ["sangotedo"]),
        ("Badore", "Ajah", "Lagos", ["badore"]),
        ("Abraham Adesanya", "Ajah", "Lagos", ["abraham adesanya"]),
        ("Awoyaya", "Ajah", "Lagos", ["awoyaya", "abijo"]),
        ("Ikeja GRA", "Ikeja", "Lagos", ["ikeja gra"]),
        ("Opebi", "Ikeja", "Lagos", ["opebi", "allen avenue", "adeniyi jones"]),
        ("Omole", "Ikeja", "Lagos", ["omole phase 1", "omole phase 2", "omole", "ojodu berger"]),
        ("Wuse 2", "Wuse", "FCT", ["wuse 2", "wuse ii"]),
        ("Bodija", "Ibadan", "Oyo", ["bodija", "old bodija", "new bodija"]),
        ("Akobo", "Ibadan", "Oyo", ["akobo", "kolapo ishola"]),
        ("Oluyole", "Ibadan", "Oyo", ["oluyole", "alao akala"]),
        ("Jericho", "Ibadan", "Oyo", ["jericho", "iyaganku"])
    ];

    private sealed class RawCandidateAd
    {
        public string ExternalId { get; set; } = string.Empty;
        public string EvidenceUrl { get; set; } = string.Empty;
        public string SearchPageUrl { get; set; } = string.Empty;
        public List<string> ImageUrls { get; set; } = new();
        public string RawTitle { get; set; } = string.Empty;
        public string RawDescription { get; set; } = string.Empty;
        public string DetailedPropertyInfo { get; set; } = string.Empty;
        public List<string> ExtractedHighlights { get; set; } = new();
        public List<string> ExtractedFeeNotes { get; set; } = new();
        public string RawLocation { get; set; } = string.Empty;
        public string RawPriceText { get; set; } = string.Empty;
        public decimal? ParsedPriceNgn { get; set; }
        public int? ParsedBeds { get; set; }
        public int? ParsedBaths { get; set; }
        public int? ParsedToilets { get; set; }
        public decimal? ParsedFloorAreaSqm { get; set; }
    }

    public LiveConnectorWebScraperService(
        HttpClient http,
        IAppDbContext db,
        IConfiguration config,
        ICurrentUserContext? currentUser = null)
    {
        _http = http;
        _http.Timeout = TimeSpan.FromSeconds(95);
        _db = db;
        _config = config;
        _currentUser = currentUser;
    }

    public async Task<IReadOnlyList<string>> GetAvailableOllamaModelsAsync(CancellationToken ct = default)
    {
        string ollamaBase = _config["Ollama:BaseUrl"] ?? "http://localhost:11434";
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(3));
            using var resp = await _http.GetAsync($"{ollamaBase.TrimEnd('/')}/api/tags", cts.Token);
            if (!resp.IsSuccessStatusCode) return Array.Empty<string>();

            var json = await resp.Content.ReadAsStringAsync(cts.Token);
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("models", out var modelsArr) || modelsArr.ValueKind != JsonValueKind.Array)
                return Array.Empty<string>();

            var list = new List<string>();
            foreach (var m in modelsArr.EnumerateArray())
            {
                if (m.TryGetProperty("name", out var nameProp) && !string.IsNullOrWhiteSpace(nameProp.GetString()))
                    list.Add(nameProp.GetString()!);
            }
            return list;
        }
        catch
        {
            return Array.Empty<string>();
        }
    }

    // =========================================================================
    // 1. DETERMINISTIC + LLM CONVERSATIONAL SEARCH INTENT PARSER
    // =========================================================================
    public static ParsedRentalSearchIntent ParseDeterministicSearchIntent(
        string? rawQuery,
        string? explicitState,
        ParsedRentalSearchIntent? priorTurnIntent = null)
    {
        string q = (rawQuery ?? string.Empty).Trim();
        string lower = Regex.Replace(q.ToLowerInvariant(), @"\s+", " ");

        // 1. Bedrooms
        int? exactBeds = null;
        int? minBeds = null;
        int? maxBeds = null;

        var rangeBedMatch = Regex.Match(lower, @"(\d+)\s*(?:to|-)\s*(\d+)\s*(?:bed(?:room)?s?|bdrms?|br\b)");
        if (rangeBedMatch.Success &&
            int.TryParse(rangeBedMatch.Groups[1].Value, out int bMin) &&
            int.TryParse(rangeBedMatch.Groups[2].Value, out int bMax))
        {
            minBeds = bMin;
            maxBeds = bMax;
        }
        else
        {
            var bedMatch = Regex.Match(lower, @"\b(\d+)\s*(?:-\s*)?(?:bed(?:room)?s?|bdrms?|br\b)");
            if (bedMatch.Success && int.TryParse(bedMatch.Groups[1].Value, out int b) && b >= 1 && b <= 12)
            {
                if (Regex.IsMatch(lower, $@"(?:at\s+least|minimum|min)\s+{b}\s*bed"))
                    minBeds = b;
                else
                    exactBeds = b;
            }
            else
            {
                var wordMap = new Dictionary<string, int>
                {
                    ["one"] = 1, ["two"] = 2, ["three"] = 3, ["four"] = 4, ["five"] = 5, ["six"] = 6
                };
                foreach (var kv in wordMap)
                {
                    if (Regex.IsMatch(lower, $@"\b{kv.Key}\s*(?:-\s*)?bed(?:room)?s?\b"))
                    {
                        exactBeds = kv.Value;
                        break;
                    }
                }
            }
        }

        // 2. Property Category
        string? propCategory = null;
        if (Regex.IsMatch(lower, @"\b(?:duplex|duplexes|terrace|terraced|semi-detached|semi\s+detached|detached|maisonette|triplex|townhouse)\b"))
            propCategory = "Duplex";
        else if (Regex.IsMatch(lower, @"\b(?:mini\s*flat|miniflat|self\s*contain|self-contain|studio|room\s+and\s+parlour)\b"))
        {
            propCategory = "StudioSelfContain";
            exactBeds ??= 1;
        }
        else if (Regex.IsMatch(lower, @"\b(?:bungalow|bungalows)\b"))
            propCategory = "Bungalow";
        else if (Regex.IsMatch(lower, @"\b(?:office|shop|warehouse|plaza|commercial)\b"))
            propCategory = "CommercialPremises";
        else if (Regex.IsMatch(lower, @"\b(?:flat|flats|apartment|apartments|penthouse)\b"))
            propCategory = "FlatApartment";

        // 3. Budget (e.g. "between 5m and 10m", "from ₦5,000,000 to ₦10,000,000", "under 10m", "above 5m")
        decimal? minBudget = null;
        decimal? maxBudget = null;

        var rangePriceMatch = Regex.Match(
            lower,
            @"(?:between|from)\s*(?:₦|ngn|naira)?\s*([\d,]+(?:\.\d+)?)\s*(m|million|k|thousand)?\s*(?:and|to|-|–)\s*(?:₦|ngn|naira)?\s*([\d,]+(?:\.\d+)?)\s*(m|million|k|thousand)?\b");
        if (rangePriceMatch.Success)
        {
            string sharedUnit = string.IsNullOrWhiteSpace(rangePriceMatch.Groups[2].Value)
                ? rangePriceMatch.Groups[4].Value
                : rangePriceMatch.Groups[2].Value;
            minBudget = ParseBudgetMagnitude(rangePriceMatch.Groups[1].Value, sharedUnit);
            maxBudget = ParseBudgetMagnitude(rangePriceMatch.Groups[3].Value, rangePriceMatch.Groups[4].Value);
        }
        else
        {
            var inlineDashBudget = Regex.Match(
                lower,
                @"(?:₦|ngn|naira)\s*([\d,]+(?:\.\d+)?)\s*(m|million|k|thousand)?\s*(?:to|-|–)\s*(?:₦|ngn|naira)?\s*([\d,]+(?:\.\d+)?)\s*(m|million|k|thousand)?\b");
            if (inlineDashBudget.Success)
            {
                string sharedUnit = string.IsNullOrWhiteSpace(inlineDashBudget.Groups[2].Value)
                    ? inlineDashBudget.Groups[4].Value
                    : inlineDashBudget.Groups[2].Value;
                minBudget = ParseBudgetMagnitude(inlineDashBudget.Groups[1].Value, sharedUnit);
                maxBudget = ParseBudgetMagnitude(inlineDashBudget.Groups[3].Value, inlineDashBudget.Groups[4].Value);
            }
        }

        if (!maxBudget.HasValue)
        {
            var maxMatch = Regex.Match(lower, @"(?:under|below|less\s+than|max(?:imum)?|up\s+to|at\s+most|not\s+more\s+than|within)\s*(?:₦|ngn|naira)?\s*([\d,]+(?:\.\d+)?)\s*(m|million|k|thousand)?\b");
            if (maxMatch.Success)
                maxBudget = ParseBudgetMagnitude(maxMatch.Groups[1].Value, maxMatch.Groups[2].Value);
        }

        if (!minBudget.HasValue)
        {
            var minMatch = Regex.Match(lower, @"(?:above|over|more\s+than|min(?:imum)?(?:\s+price|\s+budget)?|starting\s+from)\s*(?:₦|ngn|naira)?\s*([\d,]+(?:\.\d+)?)\s*(m|million|k|thousand)?\b");
            if (minMatch.Success)
            {
                var parsedMin = ParseBudgetMagnitude(minMatch.Groups[1].Value, minMatch.Groups[2].Value);
                if (parsedMin >= 50_000m) minBudget = parsedMin;
            }
        }

        // 4. Sub-Area / Corridor & City / Area & State
        string? state = !string.IsNullOrWhiteSpace(explicitState) && !string.Equals(explicitState, "ALL", StringComparison.OrdinalIgnoreCase)
            ? NormalizeStateName(explicitState.Trim())
            : null;
        string? cityOrArea = null;
        string? subArea = null;

        foreach (var sa in KnownSubAreasAndCorridors)
        {
            if (sa.Aliases.Any(a => Regex.IsMatch(lower, $@"\b{Regex.Escape(a)}\b")))
            {
                subArea = sa.SubAreaName;
                cityOrArea = sa.ParentArea;
                state ??= sa.StateName;
                break;
            }
        }

        foreach (var ca in KnownCitiesAndAreas)
        {
            if (ca.Aliases.Any(a => Regex.IsMatch(lower, $@"\b{Regex.Escape(a)}\b")))
            {
                cityOrArea ??= ca.AreaName;
                state ??= ca.StateName;
                break;
            }
        }

        if (state is null)
        {
            if (Regex.IsMatch(lower, @"\babuja\b|\bfct\b")) state = "FCT";
            else if (Regex.IsMatch(lower, @"\blagos\b")) state = "Lagos";
            else if (Regex.IsMatch(lower, @"\brivers\b")) state = "Rivers";
            else if (Regex.IsMatch(lower, @"\boyo\b")) state = "Oyo";
            else if (Regex.IsMatch(lower, @"\bogun\b")) state = "Ogun";
        }

        // 5. Specific Estate / Micro-Landmark (e.g. "royal pine estates", "emerald court", "chevron alternative")
        string? estateName = null;
        string? estateStem = null;

        var estateRegex = new Regex(
            @"(?:(?:\bin|\bat|\binside|\bwithin|\baround|,|\.)\s+)?(?<stem>[a-z0-9][a-z0-9\s'-]{1,34}?)\s+(?<kind>estates?|courts?|gardens?|villas?|residences?|mews|manor|heights)\b",
            RegexOptions.IgnoreCase);

        foreach (Match em in estateRegex.Matches(lower))
        {
            string rawStem = CleanEstateStem(em.Groups["stem"].Value);
            if (string.IsNullOrWhiteSpace(rawStem) || rawStem.Length < 3) continue;
            if (IsGenericPropertyPhrase(rawStem)) continue;

            // Avoid treating "lekki phase 1" or "victoria garden" as a separate estate if already captured as subArea
            if (string.Equals(rawStem, "victoria garden", StringComparison.OrdinalIgnoreCase)) continue;

            string kindSingular = em.Groups["kind"].Value.TrimEnd('s', 'S');
            if (kindSingular.Equals("estat", StringComparison.OrdinalIgnoreCase)) kindSingular = "Estate";
            estateStem = rawStem.ToLowerInvariant();
            estateName = $"{CultureTitle(rawStem)} {CultureTitle(kindSingular)}";
            break;
        }

        // Carry forward context on follow-up conversational refinements (e.g. "only show ones under 9m" or "what about 5 bedroom ones there?")
        bool isFollowUp = priorTurnIntent is not null &&
                          cityOrArea is null &&
                          subArea is null &&
                          estateStem is null &&
                          (Regex.IsMatch(lower, @"\b(?:those|them|there|ones|same|instead|filter|only|under|below|above|with|what\s+about|how\s+about)\b") ||
                           maxBudget.HasValue || minBudget.HasValue);

        if (isFollowUp && priorTurnIntent is not null)
        {
            state ??= priorTurnIntent.State;
            cityOrArea ??= priorTurnIntent.CityOrArea;
            subArea ??= priorTurnIntent.SubAreaOrRoad;
            estateName ??= priorTurnIntent.EstateName;
            estateStem ??= priorTurnIntent.EstateStem;
            exactBeds ??= priorTurnIntent.ExactBedrooms;
            propCategory ??= priorTurnIntent.PropertyCategory;
        }

        // 6. Amenities
        var amenities = new List<string>();
        if (Regex.IsMatch(lower, @"\bbq\b|\bboys\s*quarters?\b")) amenities.Add("Boys Quarters (BQ)");
        if (Regex.IsMatch(lower, @"\bswimming\s*pool\b|\bpool\b")) amenities.Add("Swimming Pool");
        if (Regex.IsMatch(lower, @"\bgym\b")) amenities.Add("Gym");
        if (Regex.IsMatch(lower, @"\bserviced\b")) amenities.Add("Serviced");
        if (Regex.IsMatch(lower, @"\bfurnished\b") && !lower.Contains("unfurnished")) amenities.Add("Furnished");
        if (Regex.IsMatch(lower, @"\bnewly\s*built\b|\bbrand\s*new\b")) amenities.Add("Newly Built");

        // 7. Build clean portal keywords & clean search phrase (ZERO conversational stop-words!)
        string cleanPortalKeywords = BuildCleanPortalKeywords(q, estateStem, subArea, cityOrArea);
        string cleanSearchPhrase = BuildCleanSearchPhrase(exactBeds ?? minBeds, propCategory, estateName, subArea, cityOrArea, state, cleanPortalKeywords);

        return new ParsedRentalSearchIntent(
            OriginalQuery: q,
            State: state,
            CityOrArea: cityOrArea,
            SubAreaOrRoad: subArea,
            EstateName: estateName,
            EstateStem: estateStem,
            ExactBedrooms: exactBeds,
            MinBedrooms: minBeds,
            MaxBedrooms: maxBeds,
            PropertyCategory: propCategory,
            MinBudgetNgn: minBudget,
            MaxBudgetNgn: maxBudget,
            RequiredAmenities: amenities,
            CleanPortalKeywords: cleanPortalKeywords,
            CleanSearchPhrase: cleanSearchPhrase);
    }

    private async Task<(ParsedRentalSearchIntent Intent, int PromptTokens, int CompletionTokens, string ResolvedModel)> ParseIntentWithLlmAsync(
        string? rawQuery,
        string? explicitState,
        string llmSelection,
        IReadOnlyList<AiTestChatTurnDto>? history,
        CancellationToken ct)
    {
        // Build baseline deterministic intent (and prior user turn intent if conversational follow-up)
        ParsedRentalSearchIntent? priorIntent = null;
        if (history is { Count: > 0 })
        {
            var lastUserMsg = history.LastOrDefault(h => string.Equals(h.Role, "user", StringComparison.OrdinalIgnoreCase));
            if (lastUserMsg is not null && !string.IsNullOrWhiteSpace(lastUserMsg.Content))
                priorIntent = ParseDeterministicSearchIntent(lastUserMsg.Content, explicitState);
        }

        var det = ParseDeterministicSearchIntent(rawQuery, explicitState, priorIntent);
        if (string.IsNullOrWhiteSpace(rawQuery))
            return (det, 0, 0, llmSelection);

        string sysPrompt =
            "You are a strict Nigerian real-estate search query parser. " +
            "Extract the user's exact rental requirements into JSON with fields: " +
            "state (string|null, e.g. 'Lagos', 'FCT', 'Rivers'), " +
            "cityOrArea (string|null, e.g. 'Lekki', 'Ikoyi', 'Victoria Island', 'Wuse', 'Maitama'), " +
            "subAreaOrRoad (string|null, e.g. 'Orchid', 'Ikate', 'Chevron', 'Osapa', 'Wuse 2'), " +
            "estateName (string|null, specific estate/court/street if named e.g. 'Royal Pine Estate'; normalize plural 'Estates' to 'Estate'), " +
            "estateStem (string|null, core lowercase name without the word 'estate'/'court', e.g. 'royal pine'), " +
            "exactBedrooms (int|null), minBedrooms (int|null), maxBedrooms (int|null), " +
            "propertyCategory (string|null, one of: Duplex | FlatApartment | StudioSelfContain | Bungalow | CommercialPremises), " +
            "minBudgetNgn (number|null), maxBudgetNgn (number|null), " +
            "requiredAmenities (array of strings). " +
            "If the user is asking a follow-up referring to previous messages, carry forward unchanged location/property constraints from conversation history. Return ONLY JSON.";

        var histSummary = history is { Count: > 0 }
            ? history.TakeLast(4).Select(h => new { h.Role, h.Content }).ToArray()
            : Array.Empty<object>();

        string usrPrompt = JsonSerializer.Serialize(new
        {
            selectedState = explicitState,
            conversationHistory = histSummary,
            currentQuery = rawQuery
        });

        var (jsonDoc, pTok, cTok, resolvedMdl, _) = await InvokeSelectedLlmJsonAsync(llmSelection, sysPrompt, usrPrompt, TimeSpan.FromSeconds(18), ct);
        if (jsonDoc is null)
            return (det, pTok, cTok, resolvedMdl);

        using (jsonDoc)
        {
            var root = jsonDoc.RootElement;
            string? llmState = !string.IsNullOrWhiteSpace(explicitState) && !string.Equals(explicitState, "ALL", StringComparison.OrdinalIgnoreCase)
                ? det.State
                : (GetJsonString(root, "state") is { } s ? NormalizeStateName(s) : det.State);

            string? llmArea = det.CityOrArea ?? GetJsonString(root, "cityOrArea");
            string? llmSubArea = det.SubAreaOrRoad ?? GetJsonString(root, "subAreaOrRoad");
            string? llmEstateName = det.EstateName ?? GetJsonString(root, "estateName");
            string? llmEstateStem = det.EstateStem ?? GetJsonString(root, "estateStem")?.ToLowerInvariant();
            if (!string.IsNullOrWhiteSpace(llmEstateName) && string.IsNullOrWhiteSpace(llmEstateStem))
                llmEstateStem = CleanEstateStem(llmEstateName).ToLowerInvariant();
            if (!string.IsNullOrWhiteSpace(llmEstateStem) && IsGenericPropertyPhrase(llmEstateStem))
            {
                llmEstateStem = det.EstateStem;
                llmEstateName = det.EstateName;
            }

            int? exactBeds = det.ExactBedrooms ?? GetJsonInt(root, "exactBedrooms");
            int? minBeds = det.MinBedrooms ?? GetJsonInt(root, "minBedrooms");
            int? maxBeds = det.MaxBedrooms ?? GetJsonInt(root, "maxBedrooms");
            string? propCat = det.PropertyCategory ?? NormalizePropertyCategory(GetJsonString(root, "propertyCategory"));
            decimal? minBud = det.MinBudgetNgn ?? GetJsonDecimal(root, "minBudgetNgn");
            decimal? maxBud = det.MaxBudgetNgn ?? GetJsonDecimal(root, "maxBudgetNgn");

            var llmAmenities = GetJsonStringList(root, "requiredAmenities") ?? new List<string>();
            var mergedAmenities = det.RequiredAmenities.Concat(llmAmenities).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

            string cleanKeywords = BuildCleanPortalKeywords(rawQuery, llmEstateStem, llmSubArea, llmArea);
            string cleanPhrase = BuildCleanSearchPhrase(exactBeds ?? minBeds, propCat, llmEstateName, llmSubArea, llmArea, llmState, cleanKeywords);

            var merged = new ParsedRentalSearchIntent(
                OriginalQuery: rawQuery.Trim(),
                State: llmState,
                CityOrArea: llmArea,
                SubAreaOrRoad: llmSubArea,
                EstateName: llmEstateName,
                EstateStem: llmEstateStem,
                ExactBedrooms: exactBeds,
                MinBedrooms: minBeds,
                MaxBedrooms: maxBeds,
                PropertyCategory: propCat,
                MinBudgetNgn: minBud,
                MaxBudgetNgn: maxBud,
                RequiredAmenities: mergedAmenities,
                CleanPortalKeywords: cleanKeywords,
                CleanSearchPhrase: cleanPhrase);

            return (merged, pTok, cTok, resolvedMdl);
        }
    }

    // =========================================================================
    // 2. SINGLE-CONNECTOR LIVE SCRAPE WITH STRICT QUERY MATCHING
    // =========================================================================
    public async Task<LiveConnectorScrapeResultDto> ScrapeConnectorLiveAsync(
        ListingSource source,
        SourceConnector connector,
        string? searchQuery,
        string? targetState,
        int maxAds,
        string aiEngine = "gpt-4o-mini",
        string? ollamaModel = null,
        bool persistToBackgroundPool = false,
        CancellationToken ct = default)
    {
        var persistedAi = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, _config, ct);
        string llmSelection = string.IsNullOrWhiteSpace(aiEngine) || string.Equals(aiEngine, "default", StringComparison.OrdinalIgnoreCase)
            ? persistedAi.SelectionKey
            : BuildLlmSelectionKey(aiEngine, ollamaModel);
        var intent = ParseDeterministicSearchIntent(searchQuery, targetState);
        var (result, _, _) = await ScrapeConnectorWithIntentAsync(
            source,
            connector,
            intent,
            maxAds,
            llmSelection,
            persistToBackgroundPool,
            logIndividualAiCall: true,
            ct);
        return result;
    }

    public async Task<IReadOnlyList<LiveConnectorScrapeResultDto>> ScrapeConnectorsInParallelAsync(
        IReadOnlyList<SourceConnector> connectors,
        string? searchQuery,
        string? targetState,
        int maxAdsPerConnector,
        string aiEngine = "gpt-4o-mini",
        string? ollamaModel = null,
        bool persistToBackgroundPool = false,
        CancellationToken ct = default,
        bool logAiUsage = true,
        OgaLandLord.Application.Modules.AI.RephrasedTenantSearchPrompt? preParsedPrompt = null)
    {
        var validConnectors = connectors.Where(c => c.Source is not null).ToList();
        if (validConnectors.Count == 0)
            return Array.Empty<LiveConnectorScrapeResultDto>();

        var persistedAi = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, _config, ct);
        string llmSelection = string.IsNullOrWhiteSpace(aiEngine) || string.Equals(aiEngine, "default", StringComparison.OrdinalIgnoreCase)
            ? persistedAi.SelectionKey
            : BuildLlmSelectionKey(aiEngine, ollamaModel);

        ParsedRentalSearchIntent intent;
        if (preParsedPrompt is not null)
        {
            string cleanKeywords = !string.IsNullOrWhiteSpace(preParsedPrompt.EstateStem)
                ? preParsedPrompt.EstateStem
                : (!string.IsNullOrWhiteSpace(preParsedPrompt.PortalSearchKeywords)
                    ? preParsedPrompt.PortalSearchKeywords
                    : BuildCleanPortalKeywords(preParsedPrompt.OriginalQuery, preParsedPrompt.EstateStem, preParsedPrompt.SubAreaOrRoad, preParsedPrompt.CityOrArea));
            string cleanPhrase = BuildCleanSearchPhrase(
                preParsedPrompt.ExactBedrooms ?? preParsedPrompt.MinBedrooms,
                preParsedPrompt.PropertyCategory,
                preParsedPrompt.EstateName,
                preParsedPrompt.SubAreaOrRoad,
                preParsedPrompt.CityOrArea,
                preParsedPrompt.State,
                cleanKeywords);

            intent = new ParsedRentalSearchIntent(
                OriginalQuery: !string.IsNullOrWhiteSpace(preParsedPrompt.RephrasedPrompt) ? preParsedPrompt.RephrasedPrompt : preParsedPrompt.OriginalQuery,
                State: !string.IsNullOrWhiteSpace(targetState) && !string.Equals(targetState, "ALL", StringComparison.OrdinalIgnoreCase)
                    ? NormalizeStateName(targetState)
                    : preParsedPrompt.State,
                CityOrArea: preParsedPrompt.CityOrArea,
                SubAreaOrRoad: preParsedPrompt.SubAreaOrRoad,
                EstateName: preParsedPrompt.EstateName,
                EstateStem: preParsedPrompt.EstateStem,
                ExactBedrooms: preParsedPrompt.ExactBedrooms,
                MinBedrooms: preParsedPrompt.MinBedrooms,
                MaxBedrooms: preParsedPrompt.MaxBedrooms,
                PropertyCategory: preParsedPrompt.PropertyCategory,
                MinBudgetNgn: preParsedPrompt.MinBudgetNgn,
                MaxBudgetNgn: preParsedPrompt.MaxBudgetNgn,
                RequiredAmenities: preParsedPrompt.RequiredAmenities,
                CleanPortalKeywords: cleanKeywords,
                CleanSearchPhrase: cleanPhrase);
        }
        else
        {
            intent = ParseDeterministicSearchIntent(searchQuery, targetState);
        }

        // Execute all site HTTP scrapes, detail enrichments & LLM structurings concurrently (zero DbContext access inside Task.WhenAll)
        var parallelTasks = validConnectors.Select(async conn =>
        {
            var (res, pTok, cTok) = await ScrapeConnectorWithIntentAsync(
                conn.Source!,
                conn,
                intent,
                maxAdsPerConnector,
                llmSelection,
                persistToBackgroundPool: false,
                logIndividualAiCall: false,
                ct);
            return (Connector: conn, Result: res, PromptTokens: pTok, CompletionTokens: cTok);
        }).ToArray();

        var completed = await Task.WhenAll(parallelTasks);

        // Sequentially persist AI usage logs & optional background pool records on DbContext after parallel network completion
        foreach (var item in completed)
        {
            if (logAiUsage && (item.PromptTokens > 0 || item.CompletionTokens > 0 || item.Result.TotalAdsExtracted > 0))
            {
                await LogScraperAiUsageAsync(
                    item.Connector.Source!.Name,
                    "ConnectorWebScraper",
                    intent.OriginalQuery.Length > 0 ? intent.OriginalQuery : intent.DescribeSummary(),
                    $"Parallel scrape scanned {item.Result.RawCandidatesScanned} ads on {item.Connector.Source.Name}; {item.Result.TotalAdsExtracted} matched.",
                    item.Result.TotalAdsExtracted,
                    item.Result.AiEngineUsed,
                    (int)item.Result.ElapsedMs,
                    item.PromptTokens,
                    item.CompletionTokens,
                    ct);
            }

            if (persistToBackgroundPool && item.Result.Ads.Count > 0)
            {
                await PersistScrapedAdsToBackgroundPoolAsync(item.Connector.Source!, item.Connector, item.Result.Ads.ToList(), ct);
            }
        }

        return completed
            .Select(x => x.Result with { PromptTokensUsed = x.PromptTokens, CompletionTokensUsed = x.CompletionTokens })
            .ToList();
    }

    private async Task<(LiveConnectorScrapeResultDto Result, int PromptTokens, int CompletionTokens)> ScrapeConnectorWithIntentAsync(
        ListingSource source,
        SourceConnector connector,
        ParsedRentalSearchIntent intent,
        int maxAds,
        string llmSelection,
        bool persistToBackgroundPool,
        bool logIndividualAiCall,
        CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        int desiredCount = Math.Clamp(maxAds <= 0 ? 8 : maxAds, 1, 25);
        var warnings = new List<string>();
        var fetchedUrls = new List<string>();

        string searchUrl = BuildLiveSearchUrlForIntent(source.Code, connector.EndpointOrFeedPath, intent);
        fetchedUrls.Add(searchUrl);

        string? html = null;
        try
        {
            html = await FetchHtmlSafelyAsync(searchUrl, TimeSpan.FromSeconds(14), ct);
        }
        catch (HttpRequestException httpEx)
        {
            warnings.Add($"{source.Name} ({searchUrl}): {httpEx.Message}");
        }
        catch (TaskCanceledException)
        {
            warnings.Add($"{source.Name} ({searchUrl}): Request timed out after 14s.");
        }
        catch (Exception ex)
        {
            warnings.Add($"{source.Name} ({searchUrl}): {ex.Message}");
        }

        if (string.IsNullOrWhiteSpace(html))
        {
            sw.Stop();
            return (new LiveConnectorScrapeResultDto(
                RunId: $"SCRAPE-{Guid.NewGuid():N}"[..12].ToUpperInvariant(),
                ExecutedAtUtc: DateTime.UtcNow,
                AiEngineUsed: llmSelection,
                ElapsedMs: sw.ElapsedMilliseconds,
                ConnectorsQueried: 1,
                FetchedSearchUrls: fetchedUrls,
                Warnings: warnings,
                TotalAdsExtracted: 0,
                Ads: Array.Empty<LiveScrapedAdvertDto>(),
                RawCandidatesScanned: 0,
                RejectedNonMatchingCount: 0,
                ParsedIntent: intent,
                SampleRejections: Array.Empty<string>()), 0, 0);
        }

        // 1. Harvest ALL candidate cards across the full search page (up to 45 cards so promoted banners at top never crowd out real estate matches!)
        var rawCandidates = ExtractCandidatesFromLiveHtml(html, searchUrl, source.Code)
            .Where(c => IsValidEvidenceUrl(c.EvidenceUrl, searchUrl) &&
                        c.ImageUrls.Count > 0 &&
                        !c.EvidenceUrl.Contains("/for-sale/", StringComparison.OrdinalIgnoreCase) &&
                        !c.RawTitle.Contains("for sale", StringComparison.OrdinalIgnoreCase))
            .GroupBy(c => c.EvidenceUrl, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .Take(45)
            .ToList();

        int rawScannedCount = rawCandidates.Count;
        if (rawScannedCount == 0)
        {
            warnings.Add($"Fetched {html.Length:N0} bytes from {source.Name}, but 0 rental cards with verifiable URLs and photos were present.");
            sw.Stop();
            return (new LiveConnectorScrapeResultDto(
                RunId: $"SCRAPE-{Guid.NewGuid():N}"[..12].ToUpperInvariant(),
                ExecutedAtUtc: DateTime.UtcNow,
                AiEngineUsed: llmSelection,
                ElapsedMs: sw.ElapsedMilliseconds,
                ConnectorsQueried: 1,
                FetchedSearchUrls: fetchedUrls,
                Warnings: warnings,
                TotalAdsExtracted: 0,
                Ads: Array.Empty<LiveScrapedAdvertDto>(),
                RawCandidatesScanned: 0,
                RejectedNonMatchingCount: 0,
                ParsedIntent: intent,
                SampleRejections: Array.Empty<string>()), 0, 0);
        }

        // 2. Prioritise candidates with strongest lexical overlap with the user's intent, then enrich top 12 from detail pages
        var rankedCandidates = rawCandidates
            .OrderByDescending(c => ComputePreliminaryCandidateRelevance(c, intent))
            .Take(Math.Max(desiredCount + 6, 14))
            .ToList();

        await EnrichCandidatesFromDetailPagesAsync(rankedCandidates, ct);

        // 3. Pre-filter blatantly non-matching candidates BEFORE LLM structuring, recording exact rejection reasons
        var rejectionReasons = new List<string>();
        var viableCandidates = new List<RawCandidateAd>();
        foreach (var cand in rankedCandidates)
        {
            var (passesPreCheck, preRejectReason) = PassesHardPreCheck(cand, intent);
            if (!passesPreCheck)
            {
                if (!string.IsNullOrWhiteSpace(preRejectReason))
                    rejectionReasons.Add($"{CleanScrapedTitle(cand.RawTitle)} — {preRejectReason}");
                continue;
            }
            viableCandidates.Add(cand);
        }

        // Also count remaining uninspected lower-ranked cards as rejected if they failed preliminary check
        int totalRejected = (rawScannedCount - rankedCandidates.Count) + (rankedCandidates.Count - viableCandidates.Count);

        if (viableCandidates.Count == 0)
        {
            sw.Stop();
            return (new LiveConnectorScrapeResultDto(
                RunId: $"SCRAPE-{Guid.NewGuid():N}"[..12].ToUpperInvariant(),
                ExecutedAtUtc: DateTime.UtcNow,
                AiEngineUsed: llmSelection,
                ElapsedMs: sw.ElapsedMilliseconds,
                ConnectorsQueried: 1,
                FetchedSearchUrls: fetchedUrls,
                Warnings: warnings,
                TotalAdsExtracted: 0,
                Ads: Array.Empty<LiveScrapedAdvertDto>(),
                RawCandidatesScanned: rawScannedCount,
                RejectedNonMatchingCount: rawScannedCount,
                ParsedIntent: intent,
                SampleRejections: rejectionReasons.Take(5).ToList()), 0, 0);
        }

        // 4. Structure, read & summarize top viable candidates with the selected LLM + final strict constraint gate!
        var candidatesForLlm = viableCandidates
            .Take(Math.Clamp(desiredCount + 2, 4, 8))
            .ToList();

        var aiSw = Stopwatch.StartNew();
        var (verifiedAds, postRejections, actualAiEngineUsed, aiWarn, promptTokens, completionTokens) =
            await StructureAndStrictlyVerifyAdsAsync(candidatesForLlm, source, intent, llmSelection, desiredCount, ct);
        aiSw.Stop();

        rejectionReasons.AddRange(postRejections);
        totalRejected = rawScannedCount - verifiedAds.Count;

        if (!string.IsNullOrWhiteSpace(aiWarn))
            warnings.Add(aiWarn!);

        if (logIndividualAiCall && (promptTokens > 0 || completionTokens > 0 || verifiedAds.Count > 0))
        {
            await LogScraperAiUsageAsync(
                source.Name,
                "ConnectorWebScraper",
                intent.OriginalQuery.Length > 0 ? intent.OriginalQuery : intent.DescribeSummary(),
                $"Scanned {rawScannedCount} ads on {source.Name}; {verifiedAds.Count} matched strict query ({totalRejected} rejected).",
                verifiedAds.Count,
                actualAiEngineUsed,
                (int)aiSw.ElapsedMilliseconds,
                promptTokens,
                completionTokens,
                ct);
        }

        if (persistToBackgroundPool && verifiedAds.Count > 0)
        {
            await PersistScrapedAdsToBackgroundPoolAsync(source, connector, verifiedAds, ct);
        }

        sw.Stop();
        return (new LiveConnectorScrapeResultDto(
            RunId: $"SCRAPE-{Guid.NewGuid():N}"[..12].ToUpperInvariant(),
            ExecutedAtUtc: DateTime.UtcNow,
            AiEngineUsed: actualAiEngineUsed,
            ElapsedMs: sw.ElapsedMilliseconds,
            ConnectorsQueried: 1,
            FetchedSearchUrls: fetchedUrls,
            Warnings: warnings,
            TotalAdsExtracted: verifiedAds.Count,
            Ads: verifiedAds,
            RawCandidatesScanned: rawScannedCount,
            RejectedNonMatchingCount: Math.Max(0, totalRejected),
            ParsedIntent: intent,
            SampleRejections: rejectionReasons.Take(6).ToList()), promptTokens, completionTokens);
    }

    // =========================================================================
    // 3. INTERACTIVE ADMIN AI TEST GROUND (STREAMING PROGRESS + MULTI-TURN CHAT)
    // =========================================================================
    public async Task<AiTestGroundResultDto> RunInteractiveAiTestGroundAsync(
        AiTestGroundChatRequest request,
        Func<AiTestGroundProgressEvent, Task>? onProgress = null,
        CancellationToken ct = default)
    {
        var totalSw = Stopwatch.StartNew();
        var persistedAi = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, _config, ct);
        string llmSelection = string.IsNullOrWhiteSpace(request.LlmModel) || string.Equals(request.LlmModel, "default", StringComparison.OrdinalIgnoreCase)
            ? persistedAi.SelectionKey
            : request.LlmModel.Trim();
        int totalPromptTokens = 0;
        int totalCompletionTokens = 0;
        string finalModelUsed = llmSelection;

        using var emitGate = new SemaphoreSlim(1, 1);
        async Task EmitAsync(AiTestGroundProgressEvent ev)
        {
            if (onProgress is null) return;
            await emitGate.WaitAsync(ct);
            try
            {
                await onProgress(ev);
            }
            finally
            {
                emitGate.Release();
            }
        }

        // STEP 1: Parse Intent with Selected LLM + Deterministic Nigerian Real-Estate Entity Extractor
        await EmitAsync(new AiTestGroundProgressEvent(
            Stage: "intent",
            Status: "running",
            Title: $"Parsing Query Intent with {llmSelection}",
            Detail: $"Extracting exact bedroom count, property type, estate/landmark, neighbourhood, and state from \"{request.Query}\"…"));

        var (intent, intentPTok, intentCTok, resolvedIntentMdl) = await ParseIntentWithLlmAsync(
            request.Query,
            request.State,
            llmSelection,
            request.History,
            ct);
        totalPromptTokens += intentPTok;
        totalCompletionTokens += intentCTok;
        if (!string.IsNullOrWhiteSpace(resolvedIntentMdl)) finalModelUsed = resolvedIntentMdl;

        await EmitAsync(new AiTestGroundProgressEvent(
            Stage: "intent",
            Status: "done",
            Title: "Structured Search Criteria Locked",
            Detail: $"Target: {intent.DescribeSummary()} (Strict matching enabled — non-matching ads will be excluded).",
            Payload: intent));

        var allVerifiedMatches = new List<LiveScrapedAdvertDto>();
        var connectorBreakdowns = new List<AiTestConnectorBreakdownDto>();

        // STEP 2 & 3: Load active connectors from DB, then launch ALL external site searches IN PARALLEL while checking Oga-Landlord Marketplace!
        var rawActiveConnectors = await _db.SourceConnectors
            .Include(c => c.Source)
            .Where(c => !c.IsDisabled &&
                        c.ExtractionEnabled &&
                        c.ConnectorImplementationKey != "InternalMarketplace" &&
                        c.Source != null &&
                        c.Source.IsEnabled &&
                        c.Source.Code != "NG-PARTNER-FEED")
            .ToListAsync(ct);

        var activeConnectors = rawActiveConnectors
            .OrderBy(c => c.Source!.Code switch
            {
                "NPC-NG" => 1,
                "PPRO-NG" => 2,
                "PRIVPROP-NG" => 3,
                "JIJI-RENTALS" => 4,
                "BUYLETLIVE-NG" => 5,
                "HUTBAY-NG" => 6,
                _ => 7
            })
            .Take(6)
            .ToList();

        int maxPerConnector = Math.Clamp(request.MaxResultsPerConnector <= 0 ? 8 : request.MaxResultsPerConnector, 2, 16);

        // Kick off ALL external portal HTTP scrapes & LLM verifications concurrently!
        var parallelConnectorTasks = activeConnectors.Select(async (conn, orderIndex) =>
        {
            var src = conn.Source!;
            string previewUrl = BuildLiveSearchUrlForIntent(src.Code, conn.EndpointOrFeedPath, intent);

            await EmitAsync(new AiTestGroundProgressEvent(
                Stage: "connector",
                Status: "running",
                Title: $"Live Scraping {src.Name} ({src.Code})",
                Detail: $"Searching {previewUrl} in parallel…",
                ConnectorCode: src.Code,
                SearchUrl: previewUrl));

            var res = await ScrapeConnectorAndReturnTokensAsync(
                src,
                conn,
                intent,
                maxPerConnector,
                llmSelection,
                persistToPool: false,
                ct);

            string? warn = res.Result.Warnings.FirstOrDefault();
            var breakdown = new AiTestConnectorBreakdownDto(
                SourceName: src.Name,
                SourceCode: src.Code,
                SearchUrl: res.Result.FetchedSearchUrls.FirstOrDefault() ?? previewUrl,
                RawScanned: res.Result.RawCandidatesScanned,
                MatchedCount: res.Result.TotalAdsExtracted,
                RejectedCount: res.Result.RejectedNonMatchingCount,
                SampleRejectionReasons: res.Result.SampleRejections ?? Array.Empty<string>(),
                Warning: warn);

            string statusType = !string.IsNullOrWhiteSpace(warn) && res.Result.RawCandidatesScanned == 0 ? "warning" : "done";
            string doneDetail = !string.IsNullOrWhiteSpace(warn) && res.Result.RawCandidatesScanned == 0
                ? warn!
                : $"Scanned {res.Result.RawCandidatesScanned} raw listing(s) in {res.Result.ElapsedMs:N0}ms → {res.Result.TotalAdsExtracted} verified match(es), {res.Result.RejectedNonMatchingCount} non-matching excluded.";

            await EmitAsync(new AiTestGroundProgressEvent(
                Stage: "connector",
                Status: statusType,
                Title: $"{src.Name} ({src.Code}) — {res.Result.TotalAdsExtracted} Verified Match(es)",
                Detail: doneDetail,
                ConnectorCode: src.Code,
                SearchUrl: res.Result.FetchedSearchUrls.FirstOrDefault() ?? previewUrl,
                RawScanned: res.Result.RawCandidatesScanned,
                MatchedCount: res.Result.TotalAdsExtracted,
                RejectedCount: res.Result.RejectedNonMatchingCount));

            return (
                OrderIndex: orderIndex,
                Connector: conn,
                Source: src,
                ScrapeResult: res.Result,
                res.PromptTokens,
                res.CompletionTokens,
                Breakdown: breakdown);
        }).ToArray();

        // Search Oga-Landlord Internal Marketplace concurrently while external portal HTTP tasks are already in flight
        await EmitAsync(new AiTestGroundProgressEvent(
            Stage: "marketplace",
            Status: "running",
            Title: "Searching Oga-Landlord First-Party Marketplace",
            Detail: "Checking direct landlord listings against strict bedroom, property type, estate, and location filters…"));

        var internalMatches = await SearchInternalMarketplaceStrictlyAsync(intent, finalModelUsed, ct);
        allVerifiedMatches.AddRange(internalMatches);

        await EmitAsync(new AiTestGroundProgressEvent(
            Stage: "marketplace",
            Status: "done",
            Title: "Oga-Landlord Marketplace Checked",
            Detail: internalMatches.Count > 0
                ? $"Found {internalMatches.Count} verified direct-landlord listing(s) matching {intent.DescribeSummary()}."
                : $"0 direct-landlord listings matched {intent.DescribeSummary()} — awaiting parallel external portal searches.",
            ConnectorCode: "OGL-INTERNAL",
            RawScanned: internalMatches.Count,
            MatchedCount: internalMatches.Count,
            RejectedCount: 0));

        // Await all parallel portal searches
        var completedScrapes = await Task.WhenAll(parallelConnectorTasks);

        foreach (var item in completedScrapes.OrderBy(x => x.OrderIndex))
        {
            totalPromptTokens += item.PromptTokens;
            totalCompletionTokens += item.CompletionTokens;
            if (!string.IsNullOrWhiteSpace(item.ScrapeResult.AiEngineUsed) &&
                !item.ScrapeResult.AiEngineUsed.StartsWith("deterministic", StringComparison.OrdinalIgnoreCase))
            {
                finalModelUsed = item.ScrapeResult.AiEngineUsed;
            }

            allVerifiedMatches.AddRange(item.ScrapeResult.Ads);
            connectorBreakdowns.Add(item.Breakdown);

            if (request.PersistMatchesToPool && item.ScrapeResult.Ads.Count > 0)
            {
                await PersistScrapedAdsToBackgroundPoolAsync(item.Source, item.Connector, item.ScrapeResult.Ads.ToList(), ct);
            }
        }

        // Deduplicate across portals by EvidenceUrl and sort by MatchScorePercent descending, then fair rent
        var dedupedMatches = allVerifiedMatches
            .GroupBy(a => a.EvidenceUrl, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderByDescending(a => a.MatchScorePercent)
            .ThenBy(a => a.AskingRent <= 0 ? decimal.MaxValue : a.AskingRent)
            .ToList();

        // Recompute cross-portal cohort median across all verified matches so pricing classification is unified
        var pricedMatches = dedupedMatches.Where(m => m.AskingRent > 0).Select(m => m.AskingRent).ToList();
        if (pricedMatches.Count > 0)
        {
            decimal unifiedMedian = CalculateMedian(pricedMatches);
            dedupedMatches = dedupedMatches.Select(m =>
            {
                if (m.AskingRent <= 0)
                    return m with { BenchmarkMedianRent = decimal.Round(unifiedMedian, 0) };
                decimal dev = unifiedMedian > 0 ? ((m.AskingRent - unifiedMedian) / unifiedMedian) * 100m : 0m;
                string cls = dev <= -10m
                    ? "Low (Below Market Median)"
                    : dev <= 15m
                        ? "Moderate (Fair Market)"
                        : "High (Above Cohort Median)";
                return m with
                {
                    BenchmarkMedianRent = decimal.Round(unifiedMedian, 0),
                    AiPriceClassification = cls
                };
            }).ToList();
        }

        // STEP 4: Synthesise Interactive Conversational AI Response Grounded ONLY in the Verified Matches
        await EmitAsync(new AiTestGroundProgressEvent(
            Stage: "synthesis",
            Status: "running",
            Title: $"Synthesising Grounded Response & Match Summary ({finalModelUsed})",
            Detail: $"Preparing conversational answer across {dedupedMatches.Count} strictly verified match(es)…"));

        var (replyMarkdown, synthPTok, synthCTok, synthModel) = await SynthesiseTestGroundConversationalReplyAsync(
            request.Query,
            intent,
            dedupedMatches,
            connectorBreakdowns,
            llmSelection,
            request.History,
            ct);
        totalPromptTokens += synthPTok;
        totalCompletionTokens += synthCTok;
        if (!string.IsNullOrWhiteSpace(synthModel)) finalModelUsed = synthModel;

        totalSw.Stop();

        // Calculate exact USD & NGN model cost using Admin-persisted exchange rate and log to AIRequests + AIUsageRecords
        decimal fxRate = persistedAi.UsdToNgnExchangeRate;
        var configuredModels = await _db.AIModels.AsNoTracking().Where(m => m.IsEnabled).ToListAsync(ct);
        var cost = AiModelPricingCatalog.CalculateCost(finalModelUsed, totalPromptTokens, totalCompletionTokens, fxRate, configuredModels);

        await LogScraperAiUsageAsync(
            "AI Test Ground (Multi-Portal)",
            "AdminAiTestGround",
            request.Query,
            $"Matched {dedupedMatches.Count} verified advert(s) for '{intent.DescribeSummary()}' (excluded {connectorBreakdowns.Sum(x => x.RejectedCount)} non-matching).",
            dedupedMatches.Count,
            finalModelUsed,
            (int)totalSw.ElapsedMilliseconds,
            totalPromptTokens,
            totalCompletionTokens,
            ct);

        var telemetry = new AiTestTelemetryDto(
            ModelUsed: finalModelUsed,
            Provider: cost.Provider,
            PromptTokens: totalPromptTokens,
            CompletionTokens: totalCompletionTokens,
            TotalTokens: totalPromptTokens + totalCompletionTokens,
            InputCostPer1mUsd: decimal.Round(cost.InputCostPer1kTokensUsd * 1000m, 4),
            OutputCostPer1mUsd: decimal.Round(cost.OutputCostPer1kTokensUsd * 1000m, 4),
            EstimatedCostUsd: cost.EstimatedCostUsd,
            UsdToNgnRate: cost.UsdToNgnRate,
            EstimatedCostNgn: cost.EstimatedCostNgn,
            ElapsedMs: totalSw.ElapsedMilliseconds);

        await EmitAsync(new AiTestGroundProgressEvent(
            Stage: "synthesis",
            Status: "done",
            Title: $"Completed in {totalSw.ElapsedMilliseconds:N0}ms — {dedupedMatches.Count} Strict Match(es)",
            Detail: $"Tokens: {telemetry.TotalTokens:N0} ({telemetry.PromptTokens:N0} in / {telemetry.CompletionTokens:N0} out) · Cost: ${telemetry.EstimatedCostUsd:0.000000} (₦{telemetry.EstimatedCostNgn:0.0000})"));

        return new AiTestGroundResultDto(
            RunId: $"AITEST-{Guid.NewGuid():N}"[..10].ToUpperInvariant(),
            ReplyMarkdown: replyMarkdown,
            ParsedIntent: intent,
            Matches: dedupedMatches,
            ConnectorBreakdown: connectorBreakdowns,
            Telemetry: telemetry);
    }

    private Task<(LiveConnectorScrapeResultDto Result, int PromptTokens, int CompletionTokens)> ScrapeConnectorAndReturnTokensAsync(
        ListingSource source,
        SourceConnector connector,
        ParsedRentalSearchIntent intent,
        int maxAds,
        string llmSelection,
        bool persistToPool,
        CancellationToken ct) =>
        ScrapeConnectorWithIntentAsync(
            source,
            connector,
            intent,
            maxAds,
            llmSelection,
            persistToPool,
            logIndividualAiCall: false,
            ct);

    // =========================================================================
    // 4. PORTAL-OPTIMAL URL BUILDER (NPC ?keywords=, PropertyPro ?bedroom=, Jiji)
    // =========================================================================
    public static string BuildLiveSearchUrl(string sourceCode, string? configuredEndpoint, string? searchQuery, string? targetState)
    {
        var intent = ParseDeterministicSearchIntent(searchQuery, targetState);
        return BuildLiveSearchUrlForIntent(sourceCode, configuredEndpoint, intent);
    }

    public static string BuildLiveSearchUrlForIntent(string sourceCode, string? configuredEndpoint, ParsedRentalSearchIntent intent)
    {
        string code = (sourceCode ?? string.Empty).Trim().ToUpperInvariant();
        string stateClean = intent.State ?? string.Empty;
        string stateSlug = stateClean.Equals("FCT", StringComparison.OrdinalIgnoreCase) ||
                           stateClean.Contains("Abuja", StringComparison.OrdinalIgnoreCase)
            ? "abuja"
            : Regex.Replace(stateClean.ToLowerInvariant(), @"[^a-z0-9]+", "-").Trim('-');

        string? areaSlug = ResolveAreaSlug(intent.CityOrArea);
        int? beds = intent.ExactBedrooms ?? intent.MinBedrooms;

        // 1. Nigeria Property Centre — uses /for-rent/{houses|flats-apartments}/{state}/{area}?bedrooms=4&keywords=royal+pine
        if (code == "NPC-NG" || configuredEndpoint?.Contains("nigeriapropertycentre.com", StringComparison.OrdinalIgnoreCase) == true)
        {
            string catSegment = intent.PropertyCategory switch
            {
                "Duplex" or "Bungalow" => "/houses",
                "FlatApartment" or "StudioSelfContain" => "/flats-apartments",
                "CommercialPremises" => "/commercial",
                _ => string.IsNullOrWhiteSpace(stateSlug) ? "" : "/flats-apartments"
            };

            var pathSb = new StringBuilder("https://nigeriapropertycentre.com/for-rent");
            pathSb.Append(catSegment);
            if (!string.IsNullOrWhiteSpace(stateSlug))
            {
                pathSb.Append('/').Append(stateSlug);
                if (!string.IsNullOrWhiteSpace(areaSlug))
                    pathSb.Append('/').Append(areaSlug);
            }

            var qs = new List<string>();
            if (beds.HasValue && beds.Value > 0)
                qs.Add($"bedrooms={beds.Value}");
            if (intent.MaxBudgetNgn.HasValue && intent.MaxBudgetNgn.Value > 0)
                qs.Add($"maxprice={ decimal.Truncate(intent.MaxBudgetNgn.Value) }");

            string npcKeywords = !string.IsNullOrWhiteSpace(intent.EstateStem)
                ? intent.EstateStem
                : (!string.IsNullOrWhiteSpace(intent.SubAreaOrRoad)
                    ? intent.SubAreaOrRoad.ToLowerInvariant()
                    : intent.CleanPortalKeywords);

            if (!string.IsNullOrWhiteSpace(npcKeywords))
                qs.Add($"keywords={Uri.EscapeDataString(npcKeywords)}");

            return qs.Count > 0 ? $"{pathSb}?{string.Join("&", qs)}" : pathSb.ToString();
        }

        // 2. PropertyPro Nigeria — uses ?search={estate+subArea+area}&bedroom={beds}
        if (code == "PPRO-NG" || configuredEndpoint?.Contains("propertypro.ng", StringComparison.OrdinalIgnoreCase) == true)
        {
            var searchTokens = new[]
            {
                intent.EstateStem,
                intent.SubAreaOrRoad,
                intent.CityOrArea,
                string.IsNullOrWhiteSpace(intent.EstateStem) && string.IsNullOrWhiteSpace(intent.SubAreaOrRoad) ? intent.CleanPortalKeywords : null,
                string.IsNullOrWhiteSpace(intent.CityOrArea) ? stateClean : null
            }.Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase);

            string pproSearch = string.Join(" ", searchTokens).Trim();
            if (string.IsNullOrWhiteSpace(pproSearch)) pproSearch = "lagos";

            var qs = new List<string> { $"search={Uri.EscapeDataString(pproSearch)}" };
            if (beds.HasValue && beds.Value > 0)
                qs.Add($"bedroom={beds.Value}");
            if (intent.MaxBudgetNgn.HasValue && intent.MaxBudgetNgn.Value > 0)
                qs.Add($"max_price={decimal.Truncate(intent.MaxBudgetNgn.Value)}");

            return $"https://www.propertypro.ng/property-for-rent?{string.Join("&", qs)}";
        }

        // 3. Jiji Nigeria Real Estate — area-scoped path /{areaSlug}/houses-apartments-for-rent?query=...
        if (code == "JIJI-RENTALS" || configuredEndpoint?.Contains("jiji.ng", StringComparison.OrdinalIgnoreCase) == true)
        {
            string jijiLoc = !string.IsNullOrWhiteSpace(areaSlug)
                ? $"/{areaSlug}"
                : (!string.IsNullOrWhiteSpace(stateSlug) ? $"/{stateSlug}" : "");

            var jijiWords = new List<string>();
            if (beds.HasValue) jijiWords.Add($"{beds.Value} bedroom");
            if (intent.PropertyCategory == "Duplex") jijiWords.Add("duplex");
            else if (intent.PropertyCategory == "FlatApartment") jijiWords.Add("flat");
            if (!string.IsNullOrWhiteSpace(intent.EstateStem)) jijiWords.Add(intent.EstateStem);
            else if (!string.IsNullOrWhiteSpace(intent.SubAreaOrRoad)) jijiWords.Add(intent.SubAreaOrRoad);
            else if (!string.IsNullOrWhiteSpace(intent.CleanPortalKeywords)) jijiWords.Add(intent.CleanPortalKeywords);

            string qStr = jijiWords.Count > 0 ? string.Join(" ", jijiWords) : intent.CleanSearchPhrase;
            return $"https://jiji.ng{jijiLoc}/houses-apartments-for-rent?query={Uri.EscapeDataString(qStr)}";
        }

        // 4. PrivateProperty Nigeria — exact GET search format:
        //    https://privateproperty.ng/{duplexes-for-rent|flats-apartments-for-rent|property-for-rent}?search={term}&auto=&bedroom={beds}&min_price={min}&max_price={max}&button=
        if (code == "PRIVPROP-NG" || configuredEndpoint?.Contains("privateproperty", StringComparison.OrdinalIgnoreCase) == true)
        {
            string ppPath = intent.PropertyCategory switch
            {
                "Duplex" => "/duplexes-for-rent",
                "FlatApartment" => "/flats-apartments-for-rent",
                "StudioSelfContain" => "/mini-flats-for-rent",
                "Bungalow" => "/houses-for-rent",
                "CommercialPremises" => "/commercial-property-for-rent",
                _ => "/property-for-rent"
            };

            string ppSearch;
            if (!string.IsNullOrWhiteSpace(intent.EstateStem) && !string.IsNullOrWhiteSpace(intent.SubAreaOrRoad))
                ppSearch = $"{intent.EstateStem} {intent.SubAreaOrRoad.ToLowerInvariant()}".Trim();
            else if (!string.IsNullOrWhiteSpace(intent.EstateStem))
                ppSearch = intent.EstateStem.Trim();
            else if (!string.IsNullOrWhiteSpace(intent.SubAreaOrRoad))
                ppSearch = intent.SubAreaOrRoad.Trim().ToLowerInvariant();
            else if (!string.IsNullOrWhiteSpace(intent.CityOrArea))
                ppSearch = intent.CityOrArea.Trim().ToLowerInvariant();
            else if (!string.IsNullOrWhiteSpace(intent.CleanPortalKeywords))
                ppSearch = intent.CleanPortalKeywords.Trim().ToLowerInvariant();
            else
                ppSearch = string.IsNullOrWhiteSpace(stateClean) ? "lagos" : stateClean.Trim().ToLowerInvariant();

            string bedParam = beds.HasValue && beds.Value > 0 ? beds.Value.ToString() : string.Empty;
            string minPriceParam = intent.MinBudgetNgn.HasValue && intent.MinBudgetNgn.Value > 0
                ? decimal.Truncate(intent.MinBudgetNgn.Value).ToString()
                : string.Empty;
            string maxPriceParam = intent.MaxBudgetNgn.HasValue && intent.MaxBudgetNgn.Value > 0
                ? decimal.Truncate(intent.MaxBudgetNgn.Value).ToString()
                : string.Empty;

            return $"https://privateproperty.ng{ppPath}?search={Uri.EscapeDataString(ppSearch)}&auto=&bedroom={bedParam}&min_price={minPriceParam}&max_price={maxPriceParam}&button=";
        }

        // 5. BuyLetLive
        if (code == "BUYLETLIVE-NG" || configuredEndpoint?.Contains("buyletlive.com", StringComparison.OrdinalIgnoreCase) == true)
        {
            string loc = !string.IsNullOrWhiteSpace(areaSlug) ? areaSlug : (string.IsNullOrWhiteSpace(stateSlug) ? "lagos" : stateSlug);
            return $"https://buyletlive.com/for-rent/{loc}?search={Uri.EscapeDataString(intent.CleanSearchPhrase)}";
        }

        // 6. Hutbay
        if (code == "HUTBAY-NG" || configuredEndpoint?.Contains("hutbay.com", StringComparison.OrdinalIgnoreCase) == true)
        {
            return $"https://www.hutbay.com/for-rent?query={Uri.EscapeDataString(intent.CleanSearchPhrase)}";
        }

        // 7. Custom configured portal URL
        if (!string.IsNullOrWhiteSpace(configuredEndpoint) && configuredEndpoint.StartsWith("http", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(intent.OriginalQuery) && string.IsNullOrWhiteSpace(stateClean))
                return configuredEndpoint;
            string sep = configuredEndpoint.Contains('?') ? "&" : "?";
            return $"{configuredEndpoint.TrimEnd('/')}{sep}q={Uri.EscapeDataString(intent.CleanSearchPhrase)}";
        }

        return $"https://www.propertypro.ng/property-for-rent?search={Uri.EscapeDataString(intent.CleanSearchPhrase)}";
    }

    // =========================================================================
    // 5. STRICT HARD-CONSTRAINT + ADJACENCY TRAP VERIFICATION & SCORING
    // =========================================================================
    private static int ComputePreliminaryCandidateRelevance(RawCandidateAd c, ParsedRentalSearchIntent intent)
    {
        int score = 0;
        string hay = $"{c.RawTitle} {c.RawLocation} {c.EvidenceUrl} {c.RawDescription}".ToLowerInvariant();

        if (!string.IsNullOrWhiteSpace(intent.EstateStem))
        {
            if (ContainsNormalizedPhrase(hay, intent.EstateStem)) score += 60;
            if (IsAdjacentOrOutsideTargetEstate(hay, intent.EstateStem)) score -= 80;
        }
        if (!string.IsNullOrWhiteSpace(intent.SubAreaOrRoad) && ContainsNormalizedPhrase(hay, intent.SubAreaOrRoad))
            score += 30;
        if (!string.IsNullOrWhiteSpace(intent.CityOrArea) && ContainsNormalizedPhrase(hay, intent.CityOrArea))
            score += 20;

        int? wantBeds = intent.ExactBedrooms;
        if (wantBeds.HasValue)
        {
            int? detectedBeds = c.ParsedBeds ?? TryExtractExplicitBedrooms($"{c.RawTitle} {c.EvidenceUrl}");
            if (detectedBeds == wantBeds.Value) score += 25;
            else if (detectedBeds.HasValue && detectedBeds != wantBeds.Value) score -= 50;
        }

        if (!string.IsNullOrWhiteSpace(intent.PropertyCategory))
        {
            if (MatchesPropertyCategoryText(hay, intent.PropertyCategory)) score += 20;
            else if (ContradictsPropertyCategoryText($"{c.RawTitle} {c.EvidenceUrl}".ToLowerInvariant(), intent.PropertyCategory)) score -= 50;
        }

        return score;
    }

    private static (bool Passes, string? RejectReason) PassesHardPreCheck(RawCandidateAd c, ParsedRentalSearchIntent intent)
    {
        string titleAndUrl = $"{c.RawTitle} {c.EvidenceUrl}".ToLowerInvariant();
        string fullHay = $"{c.RawTitle} {c.RawLocation} {c.EvidenceUrl} {c.RawDescription}".ToLowerInvariant();

        // 1. Exclude sales / land / shortlet unless shortlet requested
        if (Regex.IsMatch(titleAndUrl, @"\bfor[\s-]+sale\b|\bland[\s-]+for\b"))
            return (false, "Property is listed for sale rather than rent");
        if (!intent.OriginalQuery.Contains("short", StringComparison.OrdinalIgnoreCase) &&
            Regex.IsMatch(titleAndUrl, @"\bshort[\s-]*let\b|\bper\s+day\b|\bper\s+night\b"))
            return (false, "Short-let daily listing rather than residential annual tenancy");

        // 2. Exact Bedroom Hard Check
        if (intent.ExactBedrooms.HasValue)
        {
            int? explicitBeds = c.ParsedBeds ?? TryExtractExplicitBedrooms($"{c.RawTitle} {c.EvidenceUrl} {c.RawDescription}");
            if (explicitBeds.HasValue && explicitBeds.Value != intent.ExactBedrooms.Value)
                return (false, $"{explicitBeds.Value}-bedroom property (requested {intent.ExactBedrooms.Value}-bedroom)");
        }
        if (intent.MinBedrooms.HasValue)
        {
            int? explicitBeds = c.ParsedBeds ?? TryExtractExplicitBedrooms($"{c.RawTitle} {c.EvidenceUrl}");
            if (explicitBeds.HasValue && explicitBeds.Value < intent.MinBedrooms.Value)
                return (false, $"{explicitBeds.Value}-bedroom is below minimum {intent.MinBedrooms.Value} bedrooms");
        }

        // 3. Property Category Hard Check (e.g. Duplex vs Flat/Apartment)
        if (!string.IsNullOrWhiteSpace(intent.PropertyCategory))
        {
            if (ContradictsPropertyCategoryText(titleAndUrl, intent.PropertyCategory))
                return (false, $"Property type mismatch (expected {intent.PropertyCategory})");
            if (!MatchesPropertyCategoryText(fullHay, intent.PropertyCategory))
                return (false, $"Does not match requested property type ({intent.PropertyCategory})");
        }

        // 4. Specific Estate Hard Check + Adjacent/Opposite-Gate Trap Guard!
        if (!string.IsNullOrWhiteSpace(intent.EstateStem))
        {
            if (IsAdjacentOrOutsideTargetEstate(fullHay, intent.EstateStem))
                return (false, $"Outside {intent.EstateName} (located opposite/beside/by gate rather than inside the estate)");

            if (!ContainsNormalizedPhrase(fullHay, intent.EstateStem))
                return (false, $"Not located in {intent.EstateName}");
        }

        // 5. Sub-Area / Corridor Hard Check (when no more-specific estate was requested, or verify no conflicting city)
        if (!string.IsNullOrWhiteSpace(intent.SubAreaOrRoad) && string.IsNullOrWhiteSpace(intent.EstateStem))
        {
            if (!ContainsNormalizedPhrase(fullHay, intent.SubAreaOrRoad))
                return (false, $"Not located in {intent.SubAreaOrRoad}");
        }

        // 6. City / Macro-Area Hard Check (e.g. Lekki vs Old Ikoyi / Ikeja / Yaba)
        if (!string.IsNullOrWhiteSpace(intent.CityOrArea))
        {
            if (!ContainsNormalizedPhrase(fullHay, intent.CityOrArea))
                return (false, $"Outside {intent.CityOrArea}");

            // Reject if title/location explicitly names a rival macro-area in the same state (e.g. Old Ikoyi when Lekki was requested)
            foreach (var otherArea in KnownCitiesAndAreas.Where(a =>
                         !string.Equals(a.AreaName, intent.CityOrArea, StringComparison.OrdinalIgnoreCase)))
            {
                if (Regex.IsMatch($"{c.RawTitle} {c.RawLocation}".ToLowerInvariant(), $@"\bin\s+{Regex.Escape(otherArea.AreaName.ToLowerInvariant())}\b") &&
                    !ContainsNormalizedPhrase($"{c.RawTitle} {c.RawLocation}".ToLowerInvariant(), intent.CityOrArea))
                {
                    return (false, $"Located in {otherArea.AreaName} instead of {intent.CityOrArea}");
                }
            }
        }

        // 7. State Hard Check (Eliminate cross-state hallucinations such as Oyo/Ibadan/Abuja when Lagos is requested)
        if (!string.IsNullOrWhiteSpace(intent.State))
        {
            string targetStateNorm = NormalizeStateName(intent.State);
            string locAndUrlLower = $"{c.RawTitle} {c.RawLocation} {c.EvidenceUrl}".ToLowerInvariant();

            string? detectedOtherState = DetectConflictingNigerianState(locAndUrlLower, targetStateNorm);
            if (detectedOtherState is not null)
            {
                return (false, $"Located in {detectedOtherState} State instead of {targetStateNorm}");
            }

            foreach (var ca in KnownCitiesAndAreas)
            {
                if (!string.Equals(ca.StateName, targetStateNorm, StringComparison.OrdinalIgnoreCase) &&
                    Regex.IsMatch($"{c.RawTitle} {c.RawLocation}".ToLowerInvariant(), $@"\b{Regex.Escape(ca.AreaName.ToLowerInvariant())}\b") &&
                    !ContainsNormalizedPhrase($"{c.RawTitle} {c.RawLocation}", targetStateNorm))
                {
                    return (false, $"Located in {ca.AreaName} ({ca.StateName}) instead of {targetStateNorm}");
                }
            }
        }

        // 8. Budget Hard Check
        if (intent.MaxBudgetNgn.HasValue && c.ParsedPriceNgn.HasValue && c.ParsedPriceNgn.Value > intent.MaxBudgetNgn.Value)
            return (false, $"Asking rent ₦{c.ParsedPriceNgn.Value:N0} exceeds max budget ₦{intent.MaxBudgetNgn.Value:N0}");
        if (intent.MinBudgetNgn.HasValue && c.ParsedPriceNgn.HasValue && c.ParsedPriceNgn.Value < intent.MinBudgetNgn.Value)
            return (false, $"Asking rent ₦{c.ParsedPriceNgn.Value:N0} is below min budget ₦{intent.MinBudgetNgn.Value:N0}");

        return (true, null);
    }

    private static bool IsAdjacentOrOutsideTargetEstate(string text, string estateStem)
    {
        string escaped = Regex.Escape(estateStem.Trim().ToLowerInvariant());
        // Catch "opposite royal pine", "beside royal pine", "near royal pine", "by royal pine gate", "estateby-royal-pine"
        if (Regex.IsMatch(text, $@"\b(?:opposite|opp|beside|behind|near|close[\s-]+to|adjacent[\s-]+to|next[\s-]+to|before|after)\s+{escaped}s?\b", RegexOptions.IgnoreCase))
            return true;
        if (Regex.IsMatch(text, $@"estate[\s-]*by[\s-]+{escaped}s?", RegexOptions.IgnoreCase))
            return true;
        return false;
    }

    private static bool ContainsNormalizedPhrase(string haystack, string phrase)
    {
        if (string.IsNullOrWhiteSpace(phrase)) return true;
        string normHay = Regex.Replace(haystack.ToLowerInvariant(), @"[^a-z0-9]+", " ");
        string normNeedle = Regex.Replace(phrase.ToLowerInvariant(), @"[^a-z0-9]+", " ").Trim();
        if (string.IsNullOrWhiteSpace(normNeedle)) return true;

        if (normHay.Contains(normNeedle, StringComparison.Ordinal))
            return true;

        // Handle singular/plural e.g. "royal pine" vs "royal pines"
        if (normNeedle.EndsWith('s') && normHay.Contains(normNeedle[..^1], StringComparison.Ordinal))
            return true;
        if (normHay.Contains($"{normNeedle}s", StringComparison.Ordinal))
            return true;

        // Compact slug match e.g. "royalpine"
        string compactHay = normHay.Replace(" ", "");
        string compactNeedle = normNeedle.Replace(" ", "");
        return compactNeedle.Length >= 5 && compactHay.Contains(compactNeedle, StringComparison.Ordinal);
    }

    private static bool MatchesPropertyCategoryText(string hay, string category) =>
        category switch
        {
            "Duplex" => Regex.IsMatch(hay, @"\b(?:duplex|duplexes|terrace|terraced|semi[\s-]+detached|detached|maisonette|triplex|townhouse|house\s+for\s+rent|bedroom\s+house)\b"),
            "FlatApartment" => Regex.IsMatch(hay, @"\b(?:flat|flats|apartment|apartments|penthouse)\b"),
            "StudioSelfContain" => Regex.IsMatch(hay, @"\b(?:mini[\s-]*flat|miniflat|self[\s-]*contain|studio|1\s*bed)\b"),
            "Bungalow" => Regex.IsMatch(hay, @"\bbungalow\b"),
            "CommercialPremises" => Regex.IsMatch(hay, @"\b(?:office|shop|warehouse|commercial|plaza)\b"),
            _ => true
        };

    private static bool ContradictsPropertyCategoryText(string titleAndUrl, string category) =>
        category switch
        {
            "Duplex" => Regex.IsMatch(titleAndUrl, @"\b(?:mini[\s-]*flat|miniflat|self[\s-]*contain|studio|bungalow|office|shop|warehouse|flat[\s-]+for[\s-]+rent|bedroom[\s-]+flat|bedroom[\s-]+apartment)\b") &&
                        !Regex.IsMatch(titleAndUrl, @"\b(?:duplex|terrace|detached|maisonette)\b"),
            "FlatApartment" => Regex.IsMatch(titleAndUrl, @"\b(?:duplex|terraced?[\s-]+duplex|detached[\s-]+duplex|bungalow|warehouse|shop)\b") &&
                               !Regex.IsMatch(titleAndUrl, @"\b(?:flat|apartment)\b"),
            _ => false
        };

    private static (bool Verified, int MatchScore, List<string> MatchedCriteria, string Explanation, string? RejectReason) EvaluateFinalStructuredAd(
        LiveScrapedAdvertDto ad,
        RawCandidateAd raw,
        ParsedRentalSearchIntent intent,
        bool? llmMatchesQuery,
        int? llmMatchScore,
        string? llmRejectReason)
    {
        string combined = $"{ad.Title} {ad.EstateName} {ad.Neighbourhood} {ad.CityOrLga} {ad.State} {raw.RawLocation} {raw.EvidenceUrl} {raw.RawDescription}".ToLowerInvariant();
        var matched = new List<string>();
        int score = 72;

        // 1. Bedrooms strict check
        if (intent.ExactBedrooms.HasValue)
        {
            if (ad.Bedrooms != intent.ExactBedrooms.Value)
                return (false, 0, matched, "", $"Structured bedroom count is {ad.Bedrooms} instead of {intent.ExactBedrooms.Value}");
            matched.Add($"{ad.Bedrooms} Bedrooms");
            score += 7;
        }
        else if (intent.MinBedrooms.HasValue)
        {
            if (ad.Bedrooms < intent.MinBedrooms.Value)
                return (false, 0, matched, "", $"Structured bedroom count {ad.Bedrooms} is below {intent.MinBedrooms.Value}");
            matched.Add($"{ad.Bedrooms} Bedrooms");
            score += 5;
        }

        // 2. Property Category strict check
        if (!string.IsNullOrWhiteSpace(intent.PropertyCategory))
        {
            bool catOk = intent.PropertyCategory switch
            {
                "Duplex" => ad.PropertyType is "Duplex" or "DetachedHouse" or "SemiDetachedHouse" || MatchesPropertyCategoryText(combined, "Duplex"),
                "FlatApartment" => ad.PropertyType is "FlatApartment" or "ServicedApartment" || MatchesPropertyCategoryText(combined, "FlatApartment"),
                "StudioSelfContain" => ad.PropertyType is "StudioSelfContain" or "FlatApartment",
                "Bungalow" => ad.PropertyType == "Bungalow",
                "CommercialPremises" => ad.PropertyType == "CommercialPremises",
                _ => true
            };
            if (!catOk || ContradictsPropertyCategoryText($"{ad.Title} {ad.EvidenceUrl}".ToLowerInvariant(), intent.PropertyCategory))
                return (false, 0, matched, "", $"Property type is {ad.PropertyType} instead of {intent.PropertyCategory}");

            matched.Add(intent.PropertyCategory == "FlatApartment" ? "Flat / Apartment" : intent.PropertyCategory);
            score += 6;
        }

        // 3. Estate strict check
        if (!string.IsNullOrWhiteSpace(intent.EstateStem))
        {
            if (IsAdjacentOrOutsideTargetEstate(combined, intent.EstateStem) || !ContainsNormalizedPhrase(combined, intent.EstateStem))
                return (false, 0, matched, "", $"Does not fall inside {intent.EstateName}");
            matched.Add(intent.EstateName!);
            score += 8;
        }

        // 4. Sub-Area / Corridor check
        if (!string.IsNullOrWhiteSpace(intent.SubAreaOrRoad))
        {
            bool hasSubArea = ContainsNormalizedPhrase(combined, intent.SubAreaOrRoad);
            if (!hasSubArea && string.IsNullOrWhiteSpace(intent.EstateStem))
                return (false, 0, matched, "", $"Not located in {intent.SubAreaOrRoad}");
            if (hasSubArea)
            {
                matched.Add(intent.SubAreaOrRoad);
                score += 4;
            }
        }

        // 5. City / Macro-Area strict check
        if (!string.IsNullOrWhiteSpace(intent.CityOrArea))
        {
            if (!ContainsNormalizedPhrase(combined, intent.CityOrArea))
                return (false, 0, matched, "", $"Not located in {intent.CityOrArea}");
            matched.Add(intent.CityOrArea);
            score += 3;
        }

        // 6. State strict check (Zero cross-state tolerance)
        if (!string.IsNullOrWhiteSpace(intent.State))
        {
            string targetStateNorm = NormalizeStateName(intent.State);
            string adStateNorm = !string.IsNullOrWhiteSpace(ad.State) ? NormalizeStateName(ad.State) : string.Empty;
            if (!string.IsNullOrWhiteSpace(adStateNorm) && !string.Equals(adStateNorm, targetStateNorm, StringComparison.OrdinalIgnoreCase))
                return (false, 0, matched, "", $"State mismatch ({ad.State} vs {targetStateNorm})");

            string? conflictingState = DetectConflictingNigerianState($"{ad.Title} {ad.Neighbourhood} {ad.CityOrLga} {raw.RawLocation} {raw.EvidenceUrl}".ToLowerInvariant(), targetStateNorm);
            if (conflictingState is not null)
                return (false, 0, matched, "", $"State mismatch ({conflictingState} vs {targetStateNorm})");

            if (!matched.Contains(targetStateNorm, StringComparer.OrdinalIgnoreCase))
                matched.Add(targetStateNorm);
        }

        // 7. Budget strict check
        if (intent.MaxBudgetNgn.HasValue && ad.AskingRent > intent.MaxBudgetNgn.Value)
            return (false, 0, matched, "", $"Asking rent ₦{ad.AskingRent:N0} exceeds max budget ₦{intent.MaxBudgetNgn.Value:N0}");
        if (intent.MinBudgetNgn.HasValue && ad.AskingRent > 0 && ad.AskingRent < intent.MinBudgetNgn.Value)
            return (false, 0, matched, "", $"Asking rent ₦{ad.AskingRent:N0} is below min budget ₦{intent.MinBudgetNgn.Value:N0}");
        if (intent.MaxBudgetNgn.HasValue && ad.AskingRent > 0)
        {
            matched.Add(intent.MinBudgetNgn.HasValue
                ? $"Within ₦{intent.MinBudgetNgn.Value:N0}–₦{intent.MaxBudgetNgn.Value:N0} Budget"
                : $"Within ₦{intent.MaxBudgetNgn.Value:N0} Budget");
            score += 3;
        }

        // 8. Respect LLM explicit rejection if LLM spotted a semantic mismatch in description
        if (llmMatchesQuery == false && !string.IsNullOrWhiteSpace(intent.OriginalQuery))
        {
            return (false, 0, matched, "", llmRejectReason ?? "Excluded by LLM semantic relevance check");
        }

        // 9. Bonus points for requested amenities + rich verified evidence
        foreach (var reqAm in intent.RequiredAmenities)
        {
            if (ad.Facilities.Any(f => f.Contains(reqAm.Split(' ')[0], StringComparison.OrdinalIgnoreCase)) ||
                ContainsNormalizedPhrase(combined, reqAm.Split(' ')[0]))
            {
                matched.Add(reqAm);
                score += 2;
            }
        }
        if (ad.AskingRent > 0) score += 2;
        if (ad.MediaUrls.Count >= 3) score += 2;

        int finalScore = Math.Clamp(score, 84, 99);
        if (llmMatchScore.HasValue && llmMatchScore.Value >= 70 && llmMatchScore.Value <= 100)
        {
            finalScore = Math.Clamp((int)Math.Round((finalScore * 0.65) + (llmMatchScore.Value * 0.35)), 84, 99);
        }

        string explanation = matched.Count > 0
            ? $"Verified match on {string.Join(" · ", matched)}"
            : "Verified rental listing matching search filters";

        return (true, finalScore, matched, explanation, null);
    }

    // =========================================================================
    // 6. HTML EXTRACTION + DETAIL PAGE ADDRESS & DESCRIPTION HARVESTING
    // =========================================================================
    public static bool IsDisallowedInternalIp(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6)
        {
            ip = ip.MapToIPv4();
        }

        if (IPAddress.IsLoopback(ip) ||
            ip.Equals(IPAddress.Any) ||
            ip.Equals(IPAddress.Broadcast) ||
            ip.Equals(IPAddress.IPv6Any) ||
            ip.Equals(IPAddress.IPv6None) ||
            ip.IsIPv6LinkLocal ||
            ip.IsIPv6SiteLocal ||
            ip.IsIPv6Multicast)
        {
            return true;
        }

        if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
        {
            byte[] b = ip.GetAddressBytes();
            return b[0] == 0 ||
                   b[0] == 10 ||
                   b[0] == 127 ||
                   (b[0] == 169 && b[1] == 254) ||
                   (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
                   (b[0] == 192 && b[1] == 168) ||
                   (b[0] == 100 && b[1] >= 64 && b[1] <= 127) ||
                   (b[0] == 198 && (b[1] == 18 || b[1] == 19)) ||
                   b[0] >= 224; // Multicast & Reserved
        }

        if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetworkV6)
        {
            byte[] b = ip.GetAddressBytes();
            // fc00::/7 Unique Local Addresses (0xFC / 0xFD) & ::/128 / ::1
            if ((b[0] & 0xFE) == 0xFC)
                return true;
        }

        return false;
    }

    public static SocketsHttpHandler CreateSafeOutboundSocketsHandler()
    {
        return new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli,
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            ConnectTimeout = TimeSpan.FromSeconds(10),
            ConnectCallback = async (context, cancellationToken) =>
            {
                string host = context.DnsEndPoint.Host;
                IPAddress[] addresses = IPAddress.TryParse(host, out var literalIp)
                    ? [literalIp]
                    : await Dns.GetHostAddressesAsync(host, cancellationToken);

                if (addresses.Length == 0)
                    throw new HttpRequestException($"DNS resolution returned no addresses for '{host}'.");

                foreach (var addr in addresses)
                {
                    if (IsDisallowedInternalIp(addr))
                    {
                        throw new InvalidOperationException($"SSRF guard blocked connection to internal/private address '{addr}' resolved for '{host}'.");
                    }
                }

                var targetIp = addresses.FirstOrDefault(a => a.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork) ?? addresses[0];
                var socket = new System.Net.Sockets.Socket(targetIp.AddressFamily, System.Net.Sockets.SocketType.Stream, System.Net.Sockets.ProtocolType.Tcp)
                {
                    NoDelay = true
                };

                try
                {
                    await socket.ConnectAsync(new IPEndPoint(targetIp, context.DnsEndPoint.Port), cancellationToken);
                    return new System.Net.Sockets.NetworkStream(socket, ownsSocket: true);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            }
        };
    }

    public static void EnsureSafeExternalConnectorUrl(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new InvalidOperationException("Connector URL must use a valid http:// or https:// scheme.");
        }

        if (!string.IsNullOrEmpty(uri.UserInfo))
            throw new InvalidOperationException("Embedded credentials in external URLs are prohibited.");

        string host = uri.DnsSafeHost.Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(host) ||
            host is "localhost" or "metadata.google.internal" or "metadata" or "169.254.169.254" or "100.100.100.200" ||
            host.EndsWith(".internal", StringComparison.OrdinalIgnoreCase) ||
            host.EndsWith(".local", StringComparison.OrdinalIgnoreCase) ||
            host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException($"Blocked unsafe internal or cloud-metadata host '{host}' in connector request.");
        }

        if (IPAddress.TryParse(host, out var ip) && IsDisallowedInternalIp(ip))
        {
            throw new InvalidOperationException("Private, loopback, link-local, and cloud-metadata IP addresses are strictly prohibited for external connectors.");
        }
    }

    private async Task<string> FetchHtmlSafelyAsync(string url, TimeSpan timeout, CancellationToken ct)
    {
        string currentUrl = url;
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);

        for (int redirectHop = 0; redirectHop <= 3; redirectHop++)
        {
            EnsureSafeExternalConnectorUrl(currentUrl);
            var currentUri = new Uri(currentUrl);
            if (!IPAddress.TryParse(currentUri.DnsSafeHost, out _))
            {
                var resolvedIps = await Dns.GetHostAddressesAsync(currentUri.DnsSafeHost, cts.Token);
                if (resolvedIps.Length == 0 || resolvedIps.Any(IsDisallowedInternalIp))
                    throw new InvalidOperationException($"SSRF guard blocked DNS resolution to internal/private network for '{currentUri.DnsSafeHost}'.");
            }

            using var req = new HttpRequestMessage(HttpMethod.Get, currentUrl);
            req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
            req.Headers.TryAddWithoutValidation("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
            req.Headers.TryAddWithoutValidation("Accept-Language", "en-NG,en-US;q=0.9,en;q=0.8");

            using var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cts.Token);
            if ((int)resp.StatusCode is 301 or 302 or 303 or 307 or 308)
            {
                var loc = resp.Headers.Location;
                if (loc is null)
                    throw new HttpRequestException("Redirect response omitted Location header.");
                var nextUri = loc.IsAbsoluteUri ? loc : new Uri(currentUri, loc);
                EnsureSafeExternalConnectorUrl(nextUri.ToString());
                currentUrl = nextUri.ToString();
                continue;
            }

            if (resp.StatusCode == HttpStatusCode.Forbidden || resp.StatusCode == HttpStatusCode.TooManyRequests || (int)resp.StatusCode == 503)
            {
                throw new HttpRequestException($"Connector site returned HTTP {(int)resp.StatusCode} ({resp.ReasonPhrase} / anti-bot or rate-limit protection). Stopped cleanly without bypassing.");
            }
            resp.EnsureSuccessStatusCode();
            return await resp.Content.ReadAsStringAsync(cts.Token);
        }

        throw new HttpRequestException("Maximum safe redirect hops (3) exceeded while fetching external connector page.");
    }

    private static List<RawCandidateAd> ExtractCandidatesFromLiveHtml(string html, string pageUrl, string sourceCode)
    {
        var baseUri = new Uri(pageUrl);
        var list = new List<RawCandidateAd>();

        // Detect NPC canonical locality when NPC resolves ?keywords=royal+pine -> og:url "...?n=royal+pine+estate" / og:title "... in Royal Pine Estate, Lekki, Lagos"
        string? npcResolvedPageLocality = null;
        if (pageUrl.Contains("nigeriapropertycentre.com", StringComparison.OrdinalIgnoreCase))
        {
            var ogUrlMatch = Regex.Match(html, @"property=[""']og:url[""']\s+content=[""']([^""']+)[""']", RegexOptions.IgnoreCase);
            var ogTitleMatch = Regex.Match(html, @"property=[""']og:title[""']\s+content=[""']([^""']+)[""']", RegexOptions.IgnoreCase);
            if (ogUrlMatch.Success && ogUrlMatch.Groups[1].Value.Contains("n=", StringComparison.OrdinalIgnoreCase) && ogTitleMatch.Success)
            {
                var inLoc = Regex.Match(WebUtility.HtmlDecode(ogTitleMatch.Groups[1].Value), @"\bin\s+(.+)$", RegexOptions.IgnoreCase);
                if (inLoc.Success)
                    npcResolvedPageLocality = inLoc.Groups[1].Value.Trim();
            }
        }

        // Strategy A: Schema.org application/ld+json ItemList (Nigeria Property Centre, PropertyPro, etc.)
        var ldMatches = Regex.Matches(html, @"<script[^>]*type=[""']application/ld\+json[""'][^>]*>(.*?)</script>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        foreach (Match m in ldMatches)
        {
            string rawJson = m.Groups[1].Value.Trim();
            if (!rawJson.Contains("itemListElement", StringComparison.OrdinalIgnoreCase)) continue;

            try
            {
                using var doc = JsonDocument.Parse(rawJson);
                ExtractFromJsonLdElement(doc.RootElement, baseUri, pageUrl, html, npcResolvedPageLocality, list);
            }
            catch
            {
                // Ignore malformed JSON-LD blocks and continue to HTML card parsers
            }
        }

        // Strategy B: Jiji.ng server-rendered advert cards
        if (pageUrl.Contains("jiji.ng", StringComparison.OrdinalIgnoreCase) || list.Count == 0)
        {
            var jijiCardRegex = new Regex(
                @"<a[^>]+href=[""'](?<href>/[^""']+\.html[^""']*)[""'][^>]*class=[""'][^""']*b-list-advert-base[^""']*[""'][^>]*>(?<body>.*?)</a>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);

            foreach (Match jm in jijiCardRegex.Matches(html))
            {
                string rawHref = WebUtility.HtmlDecode(jm.Groups["href"].Value);
                string cleanPath = rawHref.Split('?')[0];
                string absUrl = new Uri(baseUri, cleanPath).ToString();
                string body = jm.Groups["body"].Value;

                var imgMatch = Regex.Match(body, @"https://pictures-nigeria\.jijistatic\.net/[^""'\s>]+\.(?:webp|jpg|jpeg|png)", RegexOptions.IgnoreCase);
                if (!imgMatch.Success) continue;

                string priceText = StripTags(Regex.Match(body, @"class=[""'][^""']*qa-advert-price[^""']*[""'][^>]*>(.*?)</div>", RegexOptions.Singleline).Groups[1].Value);
                string periodText = StripTags(Regex.Match(body, @"class=[""'][^""']*b-list-advert__price__period[^""']*[""'][^>]*>(.*?)</div>", RegexOptions.Singleline).Groups[1].Value);
                string titleText = StripTags(Regex.Match(body, @"class=[""'][^""']*qa-advert-title[^""']*[""'][^>]*>(.*?)</div>", RegexOptions.Singleline).Groups[1].Value);
                string descText = StripTags(Regex.Match(body, @"class=[""'][^""']*b-list-advert-base__description-text[^""']*[""'][^>]*>(.*?)</div>", RegexOptions.Singleline).Groups[1].Value);
                string regionText = StripTags(Regex.Match(body, @"class=[""'][^""']*b-list-advert__region__text[^""']*[""'][^>]*>(.*?)</span>", RegexOptions.Singleline).Groups[1].Value);

                if (string.IsNullOrWhiteSpace(titleText)) continue;

                list.Add(new RawCandidateAd
                {
                    ExternalId = $"JIJI-{ExtractSlugId(cleanPath)}",
                    EvidenceUrl = absUrl,
                    SearchPageUrl = pageUrl,
                    ImageUrls = new List<string> { imgMatch.Value },
                    RawTitle = titleText,
                    RawDescription = descText,
                    RawLocation = regionText,
                    RawPriceText = $"{priceText} {periodText}".Trim(),
                    ParsedPriceNgn = ParseNairaAmount(priceText)
                });
            }
        }

        // Strategy B2: PrivateProperty.ng server-rendered listing cards (similar-listings-item / single-room-text / media-body)
        if (pageUrl.Contains("privateproperty", StringComparison.OrdinalIgnoreCase) && list.Count == 0)
        {
            var ppCardRegex = new Regex(
                @"<div[^>]+class=[""'][^""']*(?:similar-listings-item|single-room-sale|property-listing-card)[^""']*[""'][^>]*>(?<body>.*?)</div>\s*</div>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);

            foreach (Match pm in ppCardRegex.Matches(html))
            {
                string body = pm.Groups["body"].Value;
                var linkMatch = Regex.Match(body, @"<a[^>]+href=[""'](?<href>(?:https?://(?:www\.)?privateproperty\.ng)?/(?:listings|for-rent|duplexes-for-rent|flats-apartments-for-rent|property)/[^""'#]+)[""'][^>]*>(?<title>.*?)</a>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
                if (!linkMatch.Success) continue;

                string absUrl = new Uri(baseUri, WebUtility.HtmlDecode(linkMatch.Groups["href"].Value.Trim())).ToString();
                string titleTxt = StripTags(linkMatch.Groups["title"].Value);
                if (string.IsNullOrWhiteSpace(titleTxt))
                {
                    titleTxt = StripTags(Regex.Match(body, @"<h[2-5][^>]*>(.*?)</h[2-5]>", RegexOptions.Singleline | RegexOptions.IgnoreCase).Groups[1].Value);
                }

                var imgMatches = Regex.Matches(body, @"(?:src|data-src)=[""'](?<img>https?://[^""']+\.(?:webp|jpg|jpeg|png)[^""']*)[""']", RegexOptions.IgnoreCase);
                var imgs = imgMatches
                    .Select(im => WebUtility.HtmlDecode(im.Groups["img"].Value))
                    .Where(u => !u.Contains("logo", StringComparison.OrdinalIgnoreCase) && !u.Contains("icon", StringComparison.OrdinalIgnoreCase))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
                if (imgs.Count == 0 || string.IsNullOrWhiteSpace(titleTxt)) continue;

                string bodyPlain = StripTags(body);
                var priceMatch = Regex.Match(bodyPlain, @"(?:₦|NGN)\s*([\d,]{5,15})", RegexOptions.IgnoreCase);
                decimal? parsedPrice = priceMatch.Success ? ParseNairaAmount(priceMatch.Groups[1].Value) : null;
                int? parsedBeds = TryExtractExplicitBedrooms($"{titleTxt} {bodyPlain}");

                string locText = StripTags(Regex.Match(body, @"<(?:p|div|span)[^>]*class=[""'][^""']*(?:listings-location|location|address)[^""']*[""'][^>]*>(.*?)</(?:p|div|span)>", RegexOptions.Singleline | RegexOptions.IgnoreCase).Groups[1].Value);
                if (string.IsNullOrWhiteSpace(locText))
                    locText = InferLocationFromUrlOrTitle(absUrl, titleTxt);

                list.Add(new RawCandidateAd
                {
                    ExternalId = $"PRIVPROP-{ExtractSlugId(absUrl)}",
                    EvidenceUrl = absUrl,
                    SearchPageUrl = pageUrl,
                    ImageUrls = imgs,
                    RawTitle = titleTxt,
                    RawDescription = bodyPlain.Length > 600 ? bodyPlain[..600] : bodyPlain,
                    RawLocation = locText,
                    RawPriceText = priceMatch.Value,
                    ParsedPriceNgn = parsedPrice,
                    ParsedBeds = parsedBeds
                });
            }
        }

        // Strategy C: Next.js __NEXT_DATA__ embedded state
        var nextMatch = Regex.Match(html, @"<script[^>]*id=[""']__NEXT_DATA__[""'][^>]*>(.*?)</script>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        if (nextMatch.Success)
        {
            try
            {
                using var doc = JsonDocument.Parse(nextMatch.Groups[1].Value);
                if (doc.RootElement.TryGetProperty("props", out var props) &&
                    props.TryGetProperty("pageProps", out var pageProps) &&
                    pageProps.TryGetProperty("properties", out var propsArr) &&
                    propsArr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var p in propsArr.EnumerateArray())
                    {
                        string category = p.TryGetProperty("category", out var catEl) ? (catEl.GetString() ?? "") : "";
                        if (category.Contains("sale", StringComparison.OrdinalIgnoreCase)) continue;

                        string slug = p.TryGetProperty("slug", out var sl) ? (sl.GetString() ?? "") : "";
                        string idStr = p.TryGetProperty("id", out var idEl) ? idEl.ToString() : Guid.NewGuid().ToString("N")[..8];
                        string title = p.TryGetProperty("title", out var tEl) ? (tEl.GetString() ?? "") : "";
                        string loc = p.TryGetProperty("location", out var lEl) ? (lEl.GetString() ?? "") : "";
                        string desc = p.TryGetProperty("fullDescription", out var dEl) ? (dEl.GetString() ?? "") : "";
                        string priceTxt = p.TryGetProperty("price", out var prEl) ? (prEl.GetString() ?? "") : "";
                        decimal? priceNum = p.TryGetProperty("priceInt", out var piEl) && piEl.TryGetDecimal(out var dec) ? dec : ParseNairaAmount(priceTxt);
                        int? beds = p.TryGetProperty("beds", out var bEl) && bEl.TryGetInt32(out var bi) ? bi : null;
                        int? baths = p.TryGetProperty("baths", out var baEl) && baEl.TryGetInt32(out var bai) ? bai : null;

                        var imgs = new List<string>();
                        if (p.TryGetProperty("images", out var imgArr) && imgArr.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var im in imgArr.EnumerateArray())
                            {
                                var s = im.GetString();
                                if (!string.IsNullOrWhiteSpace(s) && s.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                                    imgs.Add(s);
                            }
                        }
                        if (imgs.Count == 0 && p.TryGetProperty("image", out var singleImg) && !string.IsNullOrWhiteSpace(singleImg.GetString()))
                            imgs.Add(singleImg.GetString()!);

                        if (string.IsNullOrWhiteSpace(slug) || imgs.Count == 0) continue;

                        string areaSlug = Regex.Replace((loc.Split(',')[0] ?? "lagos").Trim().ToLowerInvariant(), @"[^a-z0-9]+", "-").Trim('-');
                        string evUrl = new Uri(baseUri, $"/for-rent/{(string.IsNullOrEmpty(areaSlug) ? "lagos" : areaSlug)}/{slug}").ToString();

                        list.Add(new RawCandidateAd
                        {
                            ExternalId = $"{sourceCode}-{idStr}",
                            EvidenceUrl = evUrl,
                            SearchPageUrl = pageUrl,
                            ImageUrls = imgs.Distinct().Take(6).ToList(),
                            RawTitle = title,
                            RawDescription = desc,
                            RawLocation = loc,
                            RawPriceText = priceTxt,
                            ParsedPriceNgn = priceNum,
                            ParsedBeds = beds,
                            ParsedBaths = baths
                        });
                    }
                }
            }
            catch
            {
                // Continue if __NEXT_DATA__ schema differs
            }
        }

        // Strategy D: Generic HTML DOM Link + Image Anchor Extraction
        if (list.Count == 0)
        {
            var anchorBlocks = Regex.Matches(
                html,
                @"<a[^>]+href=[""'](?<href>[^""'#]+)[""'][^>]*>(?<body>.{20,2500}?)</a>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);

            foreach (Match am in anchorBlocks)
            {
                string href = WebUtility.HtmlDecode(am.Groups["href"].Value.Trim());
                if (href.StartsWith("javascript:", StringComparison.OrdinalIgnoreCase) || href.StartsWith("mailto:")) continue;

                Uri absUri;
                try { absUri = new Uri(baseUri, href); } catch { continue; }
                if (absUri.Host != baseUri.Host) continue;
                if (absUri.AbsolutePath.Trim('/').Split('/').Length < 2) continue;

                string body = am.Groups["body"].Value;
                var imgMatch = Regex.Match(body, @"<img[^>]+(?:src|data-src)=[""'](?<img>https?://[^""']+\.(?:jpg|jpeg|png|webp)[^""']*)[""']", RegexOptions.IgnoreCase);
                if (!imgMatch.Success) continue;

                string text = StripTags(body);
                if (text.Length < 12) continue;

                list.Add(new RawCandidateAd
                {
                    ExternalId = $"{sourceCode}-{ExtractSlugId(absUri.AbsolutePath)}",
                    EvidenceUrl = absUri.ToString(),
                    SearchPageUrl = pageUrl,
                    ImageUrls = new List<string> { WebUtility.HtmlDecode(imgMatch.Groups["img"].Value) },
                    RawTitle = text.Length > 140 ? text[..140] : text,
                    RawDescription = text,
                    RawPriceText = Regex.Match(text, @"(?:₦|NGN)\s*[\d,]+(?:\.\d+)?", RegexOptions.IgnoreCase).Value
                });
            }
        }

        return list;
    }

    private static void ExtractFromJsonLdElement(
        JsonElement el,
        Uri baseUri,
        string pageUrl,
        string fullHtml,
        string? npcResolvedLocality,
        List<RawCandidateAd> output)
    {
        if (el.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in el.EnumerateArray())
                ExtractFromJsonLdElement(item, baseUri, pageUrl, fullHtml, npcResolvedLocality, output);
            return;
        }
        if (el.ValueKind != JsonValueKind.Object) return;

        if (el.TryGetProperty("itemListElement", out var items) && items.ValueKind == JsonValueKind.Array)
        {
            foreach (var rawItem in items.EnumerateArray())
            {
                if (rawItem.ValueKind != JsonValueKind.Object) continue;
                var item = rawItem.TryGetProperty("item", out var nestedItem) && nestedItem.ValueKind == JsonValueKind.Object
                    ? nestedItem
                    : rawItem;

                string? url = item.TryGetProperty("url", out var uProp) ? uProp.GetString() : null;
                string? name = item.TryGetProperty("name", out var nProp) ? nProp.GetString() : null;
                string? desc = item.TryGetProperty("description", out var dProp) ? dProp.GetString() : null;
                var imgList = new List<string>();

                if (item.TryGetProperty("image", out var imgProp))
                {
                    if (imgProp.ValueKind == JsonValueKind.String)
                    {
                        var image = imgProp.GetString();
                        if (!string.IsNullOrWhiteSpace(image)) imgList.Add(UpgradeNpcThumbToFullImage(image));
                    }
                    else if (imgProp.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var sub in imgProp.EnumerateArray())
                        {
                            if (sub.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(sub.GetString()))
                                imgList.Add(UpgradeNpcThumbToFullImage(sub.GetString()!));
                        }
                    }
                }

                if (string.IsNullOrWhiteSpace(url) || string.IsNullOrWhiteSpace(name) || imgList.Count == 0)
                    continue;

                if (item.TryGetProperty("@type", out var tProp) &&
                    string.Equals(tProp.GetString(), "SiteNavigationElement", StringComparison.OrdinalIgnoreCase))
                    continue;

                string absUrl = url.StartsWith("http", StringComparison.OrdinalIgnoreCase)
                    ? url
                    : new Uri(baseUri, url).ToString();

                decimal? offerPrice = null;
                string currency = "NGN";
                string priceRaw = "";

                if (item.TryGetProperty("offers", out var offers) && offers.ValueKind == JsonValueKind.Object)
                {
                    if (offers.TryGetProperty("priceCurrency", out var curProp) && !string.IsNullOrWhiteSpace(curProp.GetString()))
                        currency = curProp.GetString()!;

                    if (offers.TryGetProperty("price", out var prProp))
                    {
                        if (prProp.ValueKind == JsonValueKind.Number && prProp.TryGetDecimal(out var pDec))
                            offerPrice = pDec;
                        else if (prProp.ValueKind == JsonValueKind.String)
                            offerPrice = ParseNairaAmount(prProp.GetString());
                    }
                    priceRaw = offerPrice.HasValue ? $"{currency} {offerPrice.Value:N0}" : "";
                }

                if (!offerPrice.HasValue && !string.IsNullOrWhiteSpace(desc))
                {
                    var mPrice = Regex.Match(desc, @"₦\s*([\d,]+)");
                    if (mPrice.Success)
                    {
                        offerPrice = ParseNairaAmount(mPrice.Groups[1].Value);
                        priceRaw = mPrice.Value;
                    }
                }

                if (offerPrice.HasValue && string.Equals(currency, "USD", StringComparison.OrdinalIgnoreCase))
                {
                    offerPrice = offerPrice.Value * 1550m;
                }

                // Extract exact <address> from the HTML card surrounding this listing's path/slug (crucial for NPC where JSON-LD omits <address>!)
                string cardAddress = ExtractNearbyHtmlAddress(fullHtml, absUrl)
                                     ?? npcResolvedLocality
                                     ?? InferLocationFromUrlOrTitle(absUrl, name);

                output.Add(new RawCandidateAd
                {
                    ExternalId = ExtractSlugId(absUrl),
                    EvidenceUrl = absUrl,
                    SearchPageUrl = pageUrl,
                    ImageUrls = imgList,
                    RawTitle = WebUtility.HtmlDecode(name),
                    RawDescription = WebUtility.HtmlDecode(string.IsNullOrWhiteSpace(desc) ? $"{name} — {cardAddress}" : desc),
                    RawLocation = cardAddress,
                    RawPriceText = priceRaw,
                    ParsedPriceNgn = offerPrice
                });
            }
        }
    }

    private static string? ExtractNearbyHtmlAddress(string fullHtml, string absUrl)
    {
        if (string.IsNullOrWhiteSpace(fullHtml) || !Uri.TryCreate(absUrl, UriKind.Absolute, out var uri))
            return null;

        string path = uri.AbsolutePath;
        int idx = fullHtml.LastIndexOf(path, StringComparison.OrdinalIgnoreCase);
        if (idx < 0) return null;

        int len = Math.Min(2600, fullHtml.Length - idx);
        string window = fullHtml.Substring(idx, len);
        var addrMatch = Regex.Match(window, @"<address[^>]*>(.*?)</address>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        if (addrMatch.Success)
        {
            string cleaned = StripTags(addrMatch.Groups[1].Value);
            if (!string.IsNullOrWhiteSpace(cleaned))
                return cleaned;
        }
        return null;
    }

    private async Task EnrichCandidatesFromDetailPagesAsync(List<RawCandidateAd> candidates, CancellationToken ct)
    {
        var targets = candidates.Take(12).ToList();
        await Parallel.ForEachAsync(targets, new ParallelOptions { MaxDegreeOfParallelism = 5, CancellationToken = ct }, async (cand, token) =>
        {
            try
            {
                if (!Uri.TryCreate(cand.EvidenceUrl, UriKind.Absolute, out var detailUri) ||
                    !Uri.TryCreate(cand.SearchPageUrl, UriKind.Absolute, out var parentUri) ||
                    !detailUri.Host.EndsWith(GetRegistrableDomainSuffix(parentUri.Host), StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                string detailHtml = await FetchHtmlSafelyAsync(cand.EvidenceUrl, TimeSpan.FromSeconds(6.5), token);
                var extraImgs = new List<string>();

                foreach (Match m in Regex.Matches(detailHtml,
                             @"https://(?:images\.nigeriapropertycentre\.com/properties/images/(?!thumbs/)[^""'\s>]+|images\.propertypro\.ng/large/[^""'\s>]+|(?:images\.|www\.)?privateproperty\.(?:ng|com\.ng)/[^""'\s>]+|pictures-nigeria\.jijistatic\.net/[^""'\s>]+|admin\.buyletlive\.com/storage/property/images/[^""'\s>]+|buyletlivespaces\.[^""'\s>]+|images\.hutbay\.com/listings/[^""'\s>]+)\.(?:webp|jpg|jpeg|png)",
                             RegexOptions.IgnoreCase))
                {
                    extraImgs.Add(WebUtility.HtmlDecode(m.Value));
                }

                if (extraImgs.Count == 0)
                {
                    foreach (Match gm in Regex.Matches(detailHtml, @"<img[^>]+(?:src|data-src)=[""'](?<img>https?://[^""']+\.(?:webp|jpg|jpeg|png))[""']", RegexOptions.IgnoreCase))
                    {
                        string imgUrl = WebUtility.HtmlDecode(gm.Groups["img"].Value);
                        if (imgUrl.Contains("logo", StringComparison.OrdinalIgnoreCase) ||
                            imgUrl.Contains("icon", StringComparison.OrdinalIgnoreCase) ||
                            imgUrl.Contains("avatar", StringComparison.OrdinalIgnoreCase) ||
                            imgUrl.Contains("shield", StringComparison.OrdinalIgnoreCase) ||
                            imgUrl.Contains("heart", StringComparison.OrdinalIgnoreCase) ||
                            imgUrl.Contains("feature-icons", StringComparison.OrdinalIgnoreCase) ||
                            imgUrl.Contains("unsplash.com", StringComparison.OrdinalIgnoreCase))
                            continue;
                        extraImgs.Add(imgUrl);
                    }
                }

                if (extraImgs.Count > 0)
                {
                    cand.ImageUrls = cand.ImageUrls
                        .Concat(extraImgs)
                        .Distinct(StringComparer.OrdinalIgnoreCase)
                        .Take(6)
                        .ToList();
                }

                // Read full property information, specifications, features, and fee breakdown from the detail page
                EnrichCandidatePropertyDetailsFromHtml(cand, detailHtml);
            }
            catch
            {
                // Keep search-page real image & metadata if individual detail page times out
            }
        });
    }

    public static void EnrichCandidatePropertyDetailsFromHtml(string detailHtml, out string detailedInfo, out List<string> highlights, out List<string> feeNotes, out decimal? floorAreaSqm)
    {
        var probe = new RawCandidateAd();
        EnrichCandidatePropertyDetailsFromHtml(probe, detailHtml);
        detailedInfo = probe.DetailedPropertyInfo;
        highlights = probe.ExtractedHighlights;
        feeNotes = probe.ExtractedFeeNotes;
        floorAreaSqm = probe.ParsedFloorAreaSqm;
    }

    private static void EnrichCandidatePropertyDetailsFromHtml(RawCandidateAd cand, string detailHtml)
    {
        if (string.IsNullOrWhiteSpace(detailHtml)) return;

        // 1. Extract <title> and <address> / Property address blocks
        var titleMatch = Regex.Match(detailHtml, @"<title[^>]*>(.*?)</title>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        string pageTitle = titleMatch.Success ? StripTags(titleMatch.Groups[1].Value) : string.Empty;

        var addrMatch = Regex.Match(detailHtml, @"<address[^>]*>(.*?)</address>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        if (addrMatch.Success)
        {
            string detailAddr = StripTags(addrMatch.Groups[1].Value);
            if (!string.IsNullOrWhiteSpace(detailAddr) && detailAddr.Length > cand.RawLocation.Length)
                cand.RawLocation = detailAddr;
        }
        else
        {
            var pproAddr = Regex.Match(
                detailHtml,
                @"<h[2-4][^>]*>\s*Property\s+address\s*</h[2-4]>.*?<p[^>]*>(.*?)</p>",
                RegexOptions.Singleline | RegexOptions.IgnoreCase);
            if (pproAddr.Success)
            {
                string detailAddr = StripTags(pproAddr.Groups[1].Value);
                if (!string.IsNullOrWhiteSpace(detailAddr) && detailAddr.Length > cand.RawLocation.Length)
                    cand.RawLocation = detailAddr;
            }
        }

        // 2. Extract JSON-LD RealEstateListing / House / Apartment / Product description BEFORE stripping <script>
        var narrativeBlocks = new List<string>();
        foreach (Match ldMatch in Regex.Matches(detailHtml, @"<script[^>]*type=[""']application/ld\+json[""'][^>]*>(.*?)</script>", RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            try
            {
                using var ldDoc = JsonDocument.Parse(ldMatch.Groups[1].Value.Trim());
                ExtractDetailJsonLdDescriptions(ldDoc.RootElement, narrativeBlocks, cand);
            }
            catch
            {
                // Continue if malformed JSON-LD
            }
        }

        // 3. Remove <script>, <style>, <svg>, <template>, <noscript>, and Safety Tips / Subscribe modals so boilerplate is never read as property info
        string cleanDom = Regex.Replace(detailHtml, @"<(?:script|style|svg|template|noscript|nav|footer)\b[^>]*>.*?</(?:script|style|svg|template|noscript|nav|footer)>", " ", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        cleanDom = Regex.Replace(cleanDom, @"<div[^>]*>\s*<h[1-5][^>]*>\s*Safety\s+Tips.*?</h[1-5]>.*?</ul>\s*</div>", " ", RegexOptions.Singleline | RegexOptions.IgnoreCase);

        // 4. Extract Portal-Specific & Semantic Property Description Sections
        // 4a. PropertyPro: <h2>Description</h2> <div class="des-inner ...">...</div>
        foreach (Match pproDesc in Regex.Matches(
                     cleanDom,
                     @"<h[1-4][^>]*>\s*(?:Property\s+)?Description\s*</h[1-4]>\s*<div[^>]*class=[""'][^""']*des-inner[^""']*[""'][^>]*>(.*?)</div>",
                     RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            string txt = CleanPropertyParagraph(pproDesc.Groups[1].Value);
            if (IsMeaningfulPropertyText(txt)) narrativeBlocks.Add(txt);
        }

        // 4b. Jiji: <span class="qa-description-text">...</span> or b-advert__description-wrapper
        foreach (Match jijiDesc in Regex.Matches(
                     cleanDom,
                     @"class=[""'][^""']*(?:qa-description-text|b-advert__description-text)[^""']*[""'][^>]*>(.*?)</(?:span|div)>",
                     RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            string txt = CleanPropertyParagraph(jijiDesc.Groups[1].Value);
            if (IsMeaningfulPropertyText(txt)) narrativeBlocks.Add(txt);
        }

        // 4c. Heading-anchored Description / Overview sections (NPC modern & classic UI, BuyLetLive, Hutbay, PrivateProperty)
        foreach (Match secMatch in Regex.Matches(
                     cleanDom,
                     @"<h[1-4][^>]*>\s*(?:Property\s+Description|Detailed\s+Description|Description|About\s+(?:this\s+)?Property|Property\s+Overview)\s*</h[1-4]>\s*(?<body>.{25,3600}?)(?=<h[1-4]\b|</section>|</article>|$)",
                     RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            string txt = CleanPropertyParagraph(secMatch.Groups["body"].Value);
            if (IsMeaningfulPropertyText(txt)) narrativeBlocks.Add(txt);
        }

        // 4d. itemprop="description" blocks
        foreach (Match itemProp in Regex.Matches(
                     cleanDom,
                     @"itemprop=[""']description[""'][^>]*>(?<body>.{25,3000}?)</(?:div|section|article|p|span)>",
                     RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            string txt = CleanPropertyParagraph(itemProp.Groups["body"].Value);
            if (IsMeaningfulPropertyText(txt)) narrativeBlocks.Add(txt);
        }

        // 4e. Meta description fallback (only if non-boilerplate)
        var metaDesc = Regex.Match(detailHtml, @"<meta[^>]+(?:name|property)=[""'](?:description|og:description)[""'][^>]+content=[""']([^""']+)[""']", RegexOptions.IgnoreCase);
        if (metaDesc.Success)
        {
            string metaTxt = WebUtility.HtmlDecode(metaDesc.Groups[1].Value).Trim();
            if (IsMeaningfulPropertyText(metaTxt))
                narrativeBlocks.Add(metaTxt);
        }

        // 5. Extract Structured Property Attributes (Jiji b-advert-attribute, HTML spec tables, definition lists)
        var specPairs = new List<string>();
        foreach (Match attrMatch in Regex.Matches(
                     cleanDom,
                     @"class=[""'][^""']*b-advert-attribute[""'\s][^>]*>.*?class=[""'][^""']*b-advert-attribute__value[^""']*[""'][^>]*>(?<val>.*?)</div>.*?class=[""'][^""']*b-advert-attribute__key[^""']*[""'][^>]*>(?<key>.*?)</div>",
                     RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            string key = StripTags(attrMatch.Groups["key"].Value);
            string val = StripTags(attrMatch.Groups["val"].Value);
            if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(val) && key.Length <= 40 && val.Length <= 90)
            {
                specPairs.Add($"{key}: {val}");
                ApplyExtractedSpecPair(cand, key, val);
            }
        }

        foreach (Match rowMatch in Regex.Matches(
                     cleanDom,
                     @"<tr[^>]*>\s*<(?:th|td)[^>]*>(?<k>[^<]{2,40})</(?:th|td)>\s*<td[^>]*>(?<v>.*?)</td>\s*</tr>",
                     RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            string key = StripTags(rowMatch.Groups["k"].Value).TrimEnd(':');
            string val = StripTags(rowMatch.Groups["v"].Value);
            if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(val) && val.Length <= 90)
            {
                specPairs.Add($"{key}: {val}");
                ApplyExtractedSpecPair(cand, key, val);
            }
        }

        // 6. Extract Portal Amenity / Feature Lists (e.g. PropertyPro amen-grid, Features sections)
        var scrapedFeatures = new List<string>();
        var amenGridMatch = Regex.Match(cleanDom, @"class=[""'][^""']*amen-grid[^""']*[""'][^>]*>(.*?)</div>\s*</div>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        if (amenGridMatch.Success)
        {
            foreach (Match am in Regex.Matches(amenGridMatch.Groups[1].Value, @"<a[^>]*>(.*?)</a>", RegexOptions.Singleline | RegexOptions.IgnoreCase))
            {
                string f = StripTags(am.Groups[1].Value);
                if (!string.IsNullOrWhiteSpace(f) && f.Length is >= 3 and <= 45)
                    scrapedFeatures.Add(f);
            }
        }

        var featHeadingMatch = Regex.Match(
            cleanDom,
            @"<h[2-4][^>]*>\s*(?:Key\s+Features|Features\s*(?:&amp;|&)?\s*Amenities|Amenities|Facilities)\s*</h[2-4]>\s*(?<body>.{15,1800}?)(?=<h[2-4]\b|</section>|$)",
            RegexOptions.Singleline | RegexOptions.IgnoreCase);
        if (featHeadingMatch.Success)
        {
            foreach (Match li in Regex.Matches(featHeadingMatch.Groups["body"].Value, @"<li[^>]*>(.*?)</li>", RegexOptions.Singleline | RegexOptions.IgnoreCase))
            {
                string f = StripTags(li.Groups[1].Value);
                if (!string.IsNullOrWhiteSpace(f) && f.Length is >= 3 and <= 55 && IsMeaningfulPropertyText(f))
                    scrapedFeatures.Add(f);
            }
        }

        // Deduplicate narrative paragraphs (keep longest/richest version when one block is a substring of another)
        var dedupedNarratives = DeduplicateTextSegments(narrativeBlocks);
        string fullNarrative = string.Join(" ", dedupedNarratives);

        // Extract floor area, bath/toilet counts, highlights & fee breakdown from the combined property text
        string combinedDetailCorpus = $"{fullNarrative} {string.Join("; ", specPairs)} {cand.RawDescription}";
        if (!cand.ParsedFloorAreaSqm.HasValue)
            cand.ParsedFloorAreaSqm = TryExtractFloorAreaSqm(combinedDetailCorpus);

        if (!cand.ParsedBaths.HasValue)
        {
            var bathMatch = Regex.Match(combinedDetailCorpus, @"\b(\d{1,2})\s*(?:-\s*)?(?:bath(?:room)?s?)\b", RegexOptions.IgnoreCase);
            if (bathMatch.Success && int.TryParse(bathMatch.Groups[1].Value, out int bVal) && bVal is >= 1 and <= 15)
                cand.ParsedBaths = bVal;
        }

        if (!cand.ParsedToilets.HasValue)
        {
            var toiletMatch = Regex.Match(combinedDetailCorpus, @"\b(\d{1,2})\s*(?:-\s*)?toilets?\b", RegexOptions.IgnoreCase);
            if (toiletMatch.Success && int.TryParse(toiletMatch.Groups[1].Value, out int tVal) && tVal is >= 1 and <= 16)
                cand.ParsedToilets = tVal;
        }

        var feeNotes = ExtractFeeBreakdownNotes(combinedDetailCorpus);
        cand.ExtractedFeeNotes = feeNotes;

        var mergedHighlights = scrapedFeatures
            .Concat(ExtractFacilitiesFromText(combinedDetailCorpus).Where(x => x != "Verified Live Portal Advert"))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(8)
            .ToList();
        cand.ExtractedHighlights = mergedHighlights;

        // Build clean DetailedPropertyInfo dossier for LLM reading & summarization
        var infoSections = new List<string>();
        if (!string.IsNullOrWhiteSpace(fullNarrative))
            infoSections.Add(fullNarrative.Length > 1400 ? fullNarrative[..1400] : fullNarrative);
        else if (IsMeaningfulPropertyText(cand.RawDescription))
            infoSections.Add(cand.RawDescription);

        if (specPairs.Count > 0)
            infoSections.Add($"Specifications: {string.Join(", ", specPairs.Distinct(StringComparer.OrdinalIgnoreCase).Take(10))}.");
        if (mergedHighlights.Count > 0)
            infoSections.Add($"Features & Amenities: {string.Join(", ", mergedHighlights)}.");
        if (feeNotes.Count > 0)
            infoSections.Add($"Stated Fees & Charges: {string.Join(", ", feeNotes)}.");

        string cleanDetailedInfo = string.Join(" ", infoSections).Trim();
        if (cleanDetailedInfo.Length > 2000)
            cleanDetailedInfo = cleanDetailedInfo[..2000];

        if (!string.IsNullOrWhiteSpace(cleanDetailedInfo))
            cand.DetailedPropertyInfo = cleanDetailedInfo;

        var rawDescParts = new List<string>();
        if (!string.IsNullOrWhiteSpace(cleanDetailedInfo)) rawDescParts.Add(cleanDetailedInfo);
        if (!string.IsNullOrWhiteSpace(pageTitle)) rawDescParts.Add(pageTitle);
        if (rawDescParts.Count > 0)
        {
            string combinedDesc = string.Join(" | ", rawDescParts);
            cand.RawDescription = combinedDesc.Length > 2200 ? combinedDesc[..2200] : combinedDesc;
        }

        if (!cand.ParsedPriceNgn.HasValue || cand.ParsedPriceNgn.Value <= 0)
        {
            var nairaMatch = Regex.Match(detailHtml, @"₦\s*([\d,]{5,15})");
            if (nairaMatch.Success)
            {
                cand.ParsedPriceNgn = ParseNairaAmount(nairaMatch.Groups[1].Value);
                cand.RawPriceText = nairaMatch.Value;
            }
        }
    }

    private static void ExtractDetailJsonLdDescriptions(JsonElement el, List<string> narratives, RawCandidateAd cand)
    {
        if (el.ValueKind == JsonValueKind.Array)
        {
            foreach (var sub in el.EnumerateArray())
                ExtractDetailJsonLdDescriptions(sub, narratives, cand);
            return;
        }
        if (el.ValueKind != JsonValueKind.Object) return;

        if (el.TryGetProperty("@graph", out var graph) && graph.ValueKind == JsonValueKind.Array)
            ExtractDetailJsonLdDescriptions(graph, narratives, cand);

        string typeName = el.TryGetProperty("@type", out var tEl) && tEl.ValueKind == JsonValueKind.String
            ? (tEl.GetString() ?? "")
            : "";

        // Skip ItemList of related/similar properties on detail pages so we only read THIS property's description
        if (typeName.Equals("ItemList", StringComparison.OrdinalIgnoreCase) ||
            typeName.Equals("BreadcrumbList", StringComparison.OrdinalIgnoreCase) ||
            typeName.Equals("Organization", StringComparison.OrdinalIgnoreCase) ||
            typeName.Equals("WebSite", StringComparison.OrdinalIgnoreCase))
            return;

        if (el.TryGetProperty("description", out var dEl) && dEl.ValueKind == JsonValueKind.String)
        {
            string desc = CleanPropertyParagraph(dEl.GetString() ?? "");
            if (IsMeaningfulPropertyText(desc))
                narratives.Add(desc);
        }

        if (el.TryGetProperty("numberOfBedrooms", out var nb) && nb.TryGetInt32(out int beds) && beds is >= 1 and <= 12)
            cand.ParsedBeds ??= beds;
        if (el.TryGetProperty("numberOfBathroomsTotal", out var nba) && nba.TryGetInt32(out int baths) && baths is >= 1 and <= 15)
            cand.ParsedBaths ??= baths;
        if (el.TryGetProperty("floorSize", out var fs) && fs.ValueKind == JsonValueKind.Object &&
            fs.TryGetProperty("value", out var fsv))
        {
            if (fsv.ValueKind == JsonValueKind.Number && fsv.TryGetDecimal(out decimal sqm) && sqm > 10)
                cand.ParsedFloorAreaSqm ??= sqm;
            else if (fsv.ValueKind == JsonValueKind.String && decimal.TryParse(fsv.GetString(), out decimal sqmStr) && sqmStr > 10)
                cand.ParsedFloorAreaSqm ??= sqmStr;
        }
    }

    private static void ApplyExtractedSpecPair(RawCandidateAd cand, string key, string val)
    {
        string k = key.ToLowerInvariant();
        if ((k.Contains("address") || k.Contains("estate")) && val.Length > 3 &&
            !cand.RawLocation.Contains(val, StringComparison.OrdinalIgnoreCase))
        {
            cand.RawLocation = string.IsNullOrWhiteSpace(cand.RawLocation) ? val : $"{val}, {cand.RawLocation}";
        }
        else if (k.Contains("size") || k.Contains("area"))
        {
            cand.ParsedFloorAreaSqm ??= TryExtractFloorAreaSqm(val) ?? (decimal.TryParse(Regex.Match(val, @"\d+(?:\.\d+)?").Value, out decimal s) && s > 15 ? s : null);
        }
        else if (k.Contains("bedroom") && int.TryParse(Regex.Match(val, @"\d+").Value, out int bd) && bd is >= 1 and <= 12)
        {
            cand.ParsedBeds ??= bd;
        }
        else if (k.Contains("bathroom") && int.TryParse(Regex.Match(val, @"\d+").Value, out int ba) && ba is >= 1 and <= 15)
        {
            cand.ParsedBaths ??= ba;
        }
        else if (k.Contains("toilet") && int.TryParse(Regex.Match(val, @"\d+").Value, out int to) && to is >= 1 and <= 16)
        {
            cand.ParsedToilets ??= to;
        }
    }

    private static string CleanPropertyParagraph(string rawHtmlOrText)
    {
        if (string.IsNullOrWhiteSpace(rawHtmlOrText)) return string.Empty;
        string withBreaks = Regex.Replace(rawHtmlOrText, @"<(?:br\s*/?|/p|/li|/div)>", ". ", RegexOptions.IgnoreCase);
        string stripped = StripTags(withBreaks);
        stripped = Regex.Replace(stripped, @"(?:\.\s*){2,}", ". ");
        stripped = Regex.Replace(stripped, @"\s+", " ").Trim();
        return stripped;
    }

    private static bool IsMeaningfulPropertyText(string? text)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length < 18) return false;
        string l = text.ToLowerInvariant();
        if (l.Contains("do not make any inspection fee") ||
            l.Contains("propertypro is not liable for any monetary transaction") ||
            l.Contains("see property details on propertypro") ||
            l.Contains("receive alerts for new properties") ||
            l.Contains("get instant notifications for recent listings") ||
            l.Contains("social button clicked"))
            return false;
        return true;
    }

    private static List<string> DeduplicateTextSegments(List<string> segments)
    {
        var result = new List<string>();
        foreach (var seg in segments.Where(s => !string.IsNullOrWhiteSpace(s)).OrderByDescending(s => s.Length))
        {
            string normSeg = Regex.Replace(seg.ToLowerInvariant(), @"[^a-z0-9]+", " ").Trim();
            if (normSeg.Length < 12) continue;
            bool alreadyCovered = result.Any(existing =>
            {
                string normEx = Regex.Replace(existing.ToLowerInvariant(), @"[^a-z0-9]+", " ").Trim();
                int probeLen = Math.Min(80, normSeg.Length);
                return normEx.Contains(normSeg[..probeLen], StringComparison.Ordinal);
            });
            if (!alreadyCovered)
                result.Add(seg);
        }
        return result;
    }

    private static decimal? TryExtractFloorAreaSqm(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var m = Regex.Match(text, @"\b(\d{2,4}(?:\.\d+)?)\s*(?:sqm|sq\.?\s*m|square\s+met(?:er|re)s?)\b", RegexOptions.IgnoreCase);
        if (m.Success && decimal.TryParse(m.Groups[1].Value, out decimal sqm) && sqm is >= 18m and <= 5000m)
            return sqm;
        return null;
    }

    private static List<string> ExtractFeeBreakdownNotes(string text)
    {
        var notes = new List<string>();
        if (string.IsNullOrWhiteSpace(text)) return notes;

        var svcMatch = Regex.Match(text, @"service\s*charge\s*[:\-–]?\s*(?:₦|ngn\s*)?([\d,]+(?:\.\d+)?\s*(?:m|million|k)?)", RegexOptions.IgnoreCase);
        if (svcMatch.Success) notes.Add($"Service Charge: ₦{svcMatch.Groups[1].Value.Trim()}");

        var cautionMatch = Regex.Match(text, @"caution(?:\s*(?:fee|deposit))?\s*[:\-–]?\s*((?:₦|ngn\s*)?[\d,]+(?:\.\d+)?\s*(?:%|m|million|k)?)", RegexOptions.IgnoreCase);
        if (cautionMatch.Success) notes.Add($"Caution: {cautionMatch.Groups[1].Value.Trim()}");

        var agencyMatch = Regex.Match(text, @"agency(?:\s*fee)?\s*[:\-–]?\s*(\d{1,2}\s*%|(?:₦|ngn\s*)?[\d,]+(?:\s*(?:k|m))?)", RegexOptions.IgnoreCase);
        if (agencyMatch.Success) notes.Add($"Agency: {agencyMatch.Groups[1].Value.Trim()}");

        var legalMatch = Regex.Match(text, @"legal(?:\s*(?:and\s+agreement\s*)?fee)?\s*[:\-–]?\s*(\d{1,2}\s*%|(?:₦|ngn\s*)?[\d,]+(?:\s*(?:k|m))?)", RegexOptions.IgnoreCase);
        if (legalMatch.Success) notes.Add($"Legal: {legalMatch.Groups[1].Value.Trim()}");

        return notes;
    }

    // =========================================================================
    // 7. LLM PROPERTY READING, SUMMARIZATION + STRICT RELEVANCE GATE
    // =========================================================================
    private async Task<(List<LiveScrapedAdvertDto> VerifiedAds, List<string> PostRejections, string EngineUsed, string? Warning, int PromptTokens, int CompletionTokens)> StructureAndStrictlyVerifyAdsAsync(
        List<RawCandidateAd> candidates,
        ListingSource source,
        ParsedRentalSearchIntent intent,
        string llmSelection,
        int desiredCount,
        CancellationToken ct)
    {
        var llmInputItems = candidates.Select((c, idx) =>
        {
            string fullInfo = !string.IsNullOrWhiteSpace(c.DetailedPropertyInfo)
                ? c.DetailedPropertyInfo
                : c.RawDescription;
            return new
            {
                index = idx,
                evidenceUrl = c.EvidenceUrl,
                rawTitle = c.RawTitle,
                rawLocation = c.RawLocation,
                rawPrice = c.RawPriceText,
                parsedPriceNgn = c.ParsedPriceNgn,
                parsedFloorAreaSqm = c.ParsedFloorAreaSqm,
                extractedHighlights = c.ExtractedHighlights,
                extractedFees = c.ExtractedFeeNotes,
                propertyInformation = fullInfo.Length > 1500 ? fullInfo[..1500] : fullInfo
            };
        }).ToList();

        string systemPrompt =
            "You are Oga-Landlord's strict real-estate web-scraping verifier, property reader, and summarizer for Nigeria. " +
            "You receive a user's exact rental query/criteria AND real rental adverts scraped from a Nigerian property portal (including the full `propertyInformation` read from each property's detail page). " +
            "Carefully read all scraped `propertyInformation`, `extractedHighlights`, and `extractedFees` for every candidate, then return ONLY valid JSON with key \"ads\" containing an array of objects with exact fields: " +
            "index (int), " +
            "matchesQuery (bool — TRUE ONLY if the advert genuinely satisfies ALL specified criteria in userQuery: exact bedroom count, property type e.g. Duplex vs Flat, specific estate e.g. inside Royal Pine Estate rather than opposite/outside it, neighbourhood/area, and state; FALSE if any criterion fails!), " +
            "matchScore (int 0-100), " +
            "mismatchReason (string|null — explain why if matchesQuery is false), " +
            "cleanTitle (string), askingRentNgn (number, annual Naira rent), bedrooms (int, 1-12), bathrooms (int, 1-12), floorAreaSqm (number|null), " +
            "propertyType (FlatApartment|Duplex|DetachedHouse|SemiDetachedHouse|Bungalow|StudioSelfContain|ServicedApartment|CommercialPremises), " +
            "condition (NewlyBuilt|Renovated|Good|LuxuryServiced), furnishing (Unfurnished|SemiFurnished|FullyFurnished|Serviced), " +
            "estateName (string|null), neighbourhood (string), cityOrLga (string), state (string), " +
            "facilities (array of up to 8 concrete features/amenities read from the property page), " +
            "aiSummary (thorough, informative 2-4 sentence factual summary of the property based strictly on `propertyInformation` — summarize the room layout/BQ/condition/furnishing, exact estate & location context, key interior/exterior amenities such as fitted kitchen, pool, power/inverter, security or floor size, and any stated fee breakdown like service charge, caution, agency or legal fees; NEVER invent facts not in the scraped text). " +
            "NEVER invent URLs or listings; only evaluate the items provided by index.";

        string userPrompt = JsonSerializer.Serialize(new
        {
            userQuery = intent.OriginalQuery,
            strictCriteria = new
            {
                intent.State,
                intent.CityOrArea,
                intent.SubAreaOrRoad,
                intent.EstateName,
                intent.ExactBedrooms,
                intent.MinBedrooms,
                intent.PropertyCategory,
                intent.MaxBudgetNgn
            },
            portal = source.Name,
            items = llmInputItems
        });

        var (doc, usedPromptTokens, usedCompletionTokens, engineLabel, err) =
            await InvokeSelectedLlmJsonAsync(llmSelection, systemPrompt, userPrompt, TimeSpan.FromSeconds(45), ct);

        string? aiWarning = null;
        Dictionary<int, JsonElement>? aiStructuredByIndex = null;
        if (doc is not null)
        {
            using (doc)
            {
                var (map, mapErr) = ParseAiAdsJsonElement(doc.RootElement);
                aiStructuredByIndex = map;
                if (map is null && !string.IsNullOrWhiteSpace(mapErr))
                    aiWarning = mapErr;
            }
        }
        else if (!string.IsNullOrWhiteSpace(err))
        {
            aiWarning = $"LLM structuring note ({err}) — applied strict deterministic verification and property summarization on live-scraped HTML.";
        }

        var verified = new List<LiveScrapedAdvertDto>();
        var postRejections = new List<string>();
        var validRents = new List<decimal>();

        for (int i = 0; i < candidates.Count; i++)
        {
            var raw = candidates[i];
            JsonElement? aiObj = aiStructuredByIndex != null && aiStructuredByIndex.TryGetValue(i, out var found)
                ? found
                : null;

            string combinedText = $"{raw.RawTitle} {raw.RawLocation} {raw.DetailedPropertyInfo} {raw.RawDescription}";
            string cleanTitle = GetJsonString(aiObj, "cleanTitle") ?? CleanScrapedTitle(raw.RawTitle);
            decimal rent = GetJsonDecimal(aiObj, "askingRentNgn") ?? raw.ParsedPriceNgn ?? ParseNairaAmount(raw.RawDescription) ?? 0m;
            int beds = TryExtractExplicitBedrooms($"{raw.RawTitle} {raw.EvidenceUrl}")
                       ?? GetJsonInt(aiObj, "bedrooms")
                       ?? raw.ParsedBeds
                       ?? ParseBedrooms(combinedText);
            int baths = GetJsonInt(aiObj, "bathrooms") ?? raw.ParsedBaths ?? Math.Max(1, beds);
            decimal? floorSqm = GetJsonDecimal(aiObj, "floorAreaSqm") ?? raw.ParsedFloorAreaSqm;
            string propType = GetJsonString(aiObj, "propertyType") ?? InferPropertyType(combinedText);
            string condition = GetJsonString(aiObj, "condition") ?? InferCondition(combinedText);
            string furnishing = GetJsonString(aiObj, "furnishing") ?? InferFurnishing(combinedText);
            string? estateName = GetJsonString(aiObj, "estateName") ?? (ContainsNormalizedPhrase(combinedText, intent.EstateStem ?? "") ? intent.EstateName : null);

            var (inferredNeighbourhood, inferredLga, inferredState) = ParseLocationParts(raw.RawLocation, raw.EvidenceUrl, intent.State);
            string neighbourhood = GetJsonString(aiObj, "neighbourhood") ?? inferredNeighbourhood;
            string cityOrLga = GetJsonString(aiObj, "cityOrLga") ?? inferredLga;
            string state = GetJsonString(aiObj, "state") ?? inferredState;

            var llmFacilities = GetJsonStringList(aiObj, "facilities") ?? new List<string>();
            var facilities = llmFacilities
                .Concat(raw.ExtractedHighlights)
                .Concat(ExtractFacilitiesFromText(combinedText))
                .Where(f => !string.IsNullOrWhiteSpace(f))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (facilities.Count > 1)
                facilities = facilities.Where(f => f != "Verified Live Portal Advert").ToList();
            facilities = facilities.Take(8).ToList();

            string? llmSummary = GetJsonString(aiObj, "aiSummary");
            string deterministicSummary = BuildDetailedPropertySummary(
                raw,
                cleanTitle,
                beds,
                baths,
                floorSqm,
                propType,
                condition,
                furnishing,
                estateName,
                neighbourhood,
                cityOrLga,
                state,
                rent,
                facilities);

            // Use the LLM summary when substantive; if offline or ultra-terse stub, enrich with the scraped-detail summary
            string aiSummary = !string.IsNullOrWhiteSpace(llmSummary) && llmSummary.Length >= 55
                ? llmSummary
                : deterministicSummary;

            string snippetSource = !string.IsNullOrWhiteSpace(raw.DetailedPropertyInfo) ? raw.DetailedPropertyInfo : raw.RawDescription;
            string cleanSnippet = snippetSource.Length > 420 ? $"{snippetSource[..420]}…" : snippetSource;

            bool? llmMatches = GetJsonBool(aiObj, "matchesQuery");
            int? llmScore = GetJsonInt(aiObj, "matchScore");
            string? llmMismatchReason = GetJsonString(aiObj, "mismatchReason");

            var draft = new LiveScrapedAdvertDto(
                ExternalRecordId: raw.ExternalId,
                SourceName: source.Name,
                SourceCode: source.Code,
                EvidenceUrl: raw.EvidenceUrl,
                SearchPageUrl: raw.SearchPageUrl,
                CoverImageUrl: raw.ImageUrls[0],
                MediaUrls: raw.ImageUrls,
                Title: cleanTitle,
                RawSnippet: cleanSnippet,
                AiSummary: aiSummary,
                PropertyType: propType,
                Condition: condition,
                Furnishing: furnishing,
                EstateName: estateName,
                Neighbourhood: neighbourhood,
                CityOrLga: cityOrLga,
                State: state,
                Bedrooms: Math.Clamp(beds, 1, 12),
                Bathrooms: Math.Clamp(baths, 1, 12),
                FloorAreaSqm: floorSqm,
                AskingRent: rent,
                BenchmarkMedianRent: rent,
                Currency: "NGN",
                RentFrequency: "Annual",
                AiPriceClassification: "Moderate (Fair Market)",
                AiMatchReadinessPercent: 92,
                AiEngineUsed: engineLabel,
                Facilities: facilities,
                ExtractedAtUtc: DateTime.UtcNow);

            var (passesFinal, matchScore, matchedCriteria, matchExplanation, rejectReason) =
                EvaluateFinalStructuredAd(draft, raw, intent, llmMatches, llmScore, llmMismatchReason);

            if (!passesFinal)
            {
                postRejections.Add($"{cleanTitle} — {rejectReason}");
                continue;
            }

            if (rent > 0) validRents.Add(rent);
            verified.Add(draft with
            {
                AiMatchReadinessPercent = matchScore,
                MatchScorePercent = matchScore,
                MatchedCriteria = matchedCriteria,
                MatchExplanation = matchExplanation
            });
        }

        decimal cohortMedian = validRents.Count > 0 ? CalculateMedian(validRents) : 3500000m;
        var benchmarked = verified
            .OrderByDescending(a => a.MatchScorePercent)
            .ThenBy(a => a.AskingRent <= 0 ? decimal.MaxValue : a.AskingRent)
            .Take(desiredCount)
            .Select(ad =>
            {
                if (ad.AskingRent <= 0)
                {
                    return ad with
                    {
                        BenchmarkMedianRent = cohortMedian,
                        AiPriceClassification = "Price On Request"
                    };
                }

                decimal devPct = cohortMedian > 0 ? ((ad.AskingRent - cohortMedian) / cohortMedian) * 100m : 0m;
                string cls = devPct <= -10m
                    ? "Low (Below Market Median)"
                    : devPct <= 15m
                        ? "Moderate (Fair Market)"
                        : "High (Above Cohort Median)";

                return ad with
                {
                    BenchmarkMedianRent = decimal.Round(cohortMedian, 0),
                    AiPriceClassification = cls
                };
            }).ToList();

        return (benchmarked, postRejections, engineLabel, aiWarning, usedPromptTokens, usedCompletionTokens);
    }

    private async Task<List<LiveScrapedAdvertDto>> SearchInternalMarketplaceStrictlyAsync(
        ParsedRentalSearchIntent intent,
        string modelUsedLabel,
        CancellationToken ct)
    {
        var q = _db.PropertyListings.AsNoTracking()
            .Include(l => l.Images)
            .Where(l => l.Status == ListingStatus.Published);

        if (!string.IsNullOrWhiteSpace(intent.State))
            q = q.Where(l => l.State.ToLower() == intent.State.ToLower());
        if (intent.ExactBedrooms.HasValue)
            q = q.Where(l => l.Bedrooms == intent.ExactBedrooms.Value);
        else if (intent.MinBedrooms.HasValue)
            q = q.Where(l => l.Bedrooms >= intent.MinBedrooms.Value);

        if (intent.MaxBudgetNgn.HasValue)
            q = q.Where(l => l.AskingRent <= intent.MaxBudgetNgn.Value);

        var candidates = await q.Take(40).ToListAsync(ct);
        var results = new List<LiveScrapedAdvertDto>();
        string webBase = (_config["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');

        foreach (var l in candidates)
        {
            var imgs = l.Images.OrderBy(i => i.SortOrder).Select(i => i.Url).Where(u => !string.IsNullOrWhiteSpace(u)).ToList();
            if (imgs.Count == 0) continue;

            var raw = new RawCandidateAd
            {
                ExternalId = l.PropertyRef.Length > 0 ? l.PropertyRef : $"OGL-{l.Id.ToString("N")[..6].ToUpperInvariant()}",
                EvidenceUrl = $"{webBase}/listings/{l.Id}",
                SearchPageUrl = $"{webBase}/listings",
                ImageUrls = imgs,
                RawTitle = l.Title,
                RawDescription = $"{l.Description} {l.EstateName} {l.StreetAddress}",
                RawLocation = $"{l.EstateName}, {l.Neighbourhood}, {l.CityOrLga}, {l.State}".Trim(',', ' '),
                ParsedPriceNgn = l.AskingRent,
                ParsedBeds = l.Bedrooms,
                ParsedBaths = l.Bathrooms
            };

            var (preOk, _) = PassesHardPreCheck(raw, intent);
            if (!preOk) continue;

            var dto = new LiveScrapedAdvertDto(
                ExternalRecordId: raw.ExternalId,
                SourceName: "Oga-Landlord Verified Marketplace",
                SourceCode: "OGL-DIRECT",
                EvidenceUrl: raw.EvidenceUrl,
                SearchPageUrl: raw.SearchPageUrl,
                CoverImageUrl: imgs[0],
                MediaUrls: imgs,
                Title: l.Title,
                RawSnippet: l.Description.Length > 240 ? $"{l.Description[..240]}…" : l.Description,
                AiSummary: $"Verified direct-landlord {l.Bedrooms}-bedroom {l.PropertyType} on Oga-Landlord in {l.EstateName ?? l.Neighbourhood}, {l.State}.",
                PropertyType: l.PropertyType.ToString(),
                Condition: l.Condition.ToString(),
                Furnishing: l.Furnishing.ToString(),
                EstateName: l.EstateName,
                Neighbourhood: l.Neighbourhood,
                CityOrLga: l.CityOrLga,
                State: l.State,
                Bedrooms: l.Bedrooms,
                Bathrooms: l.Bathrooms,
                FloorAreaSqm: l.FloorAreaSqm,
                AskingRent: l.AskingRent,
                BenchmarkMedianRent: l.AskingRent,
                Currency: "NGN",
                RentFrequency: l.RentFrequency.ToString(),
                AiPriceClassification: "Moderate (Fair Market)",
                AiMatchReadinessPercent: 98,
                AiEngineUsed: modelUsedLabel,
                Facilities: new[] { "Direct Verified Landlord" },
                ExtractedAtUtc: DateTime.UtcNow);

            var (finalOk, score, criteria, expl, _) = EvaluateFinalStructuredAd(dto, raw, intent, true, 98, null);
            if (!finalOk) continue;

            results.Add(dto with
            {
                AiMatchReadinessPercent = score,
                MatchScorePercent = score,
                MatchedCriteria = criteria,
                MatchExplanation = expl
            });
        }

        return results;
    }

    private async Task<(string Markdown, int PromptTokens, int CompletionTokens, string ResolvedModel)> SynthesiseTestGroundConversationalReplyAsync(
        string userQuery,
        ParsedRentalSearchIntent intent,
        IReadOnlyList<LiveScrapedAdvertDto> matches,
        IReadOnlyList<AiTestConnectorBreakdownDto> connectorStats,
        string llmSelection,
        IReadOnlyList<AiTestChatTurnDto>? history,
        CancellationToken ct)
    {
        int totalScanned = connectorStats.Sum(c => c.RawScanned);
        int totalRejected = connectorStats.Sum(c => c.RejectedCount);
        var priced = matches.Where(m => m.AskingRent > 0).Select(m => m.AskingRent).OrderBy(x => x).ToList();

        string fallbackReply;
        if (matches.Count == 0)
        {
            fallbackReply =
                $"I searched **{connectorStats.Count} live rental portals** plus the Oga-Landlord Marketplace for **{intent.DescribeSummary()}**, scanning **{totalScanned} raw listings** and strictly excluding **{totalRejected} non-matching adverts** (wrong bedroom count, non-{intent.PropertyCategory ?? "matching"} type, or outside {intent.EstateName ?? intent.SubAreaOrRoad ?? intent.CityOrArea ?? "the requested area"}).\n\n" +
                "No live listing satisfied **100%** of those strict constraints right now. You can ask a follow-up to broaden the estate (e.g. *\"include all of Orchid Road, Lekki\"*) or adjust the bedroom/budget filter.";
        }
        else
        {
            string priceRangeStr = priced.Count > 0
                ? $"Asking rents range from **₦{priced.First():N0}** to **₦{priced.Last():N0}/year** (cohort median **₦{CalculateMedian(priced):N0}/year**)."
                : "Review individual advert pages for rent confirmation.";

            var topLines = matches.Take(5).Select(m =>
                $"- **{m.Title}** ({m.SourceCode}) — **{(m.AskingRent > 0 ? $"₦{m.AskingRent:N0}/yr" : "Price on Request")}** · **{m.MatchScorePercent}% Match**\n  {m.AiSummary}");

            fallbackReply =
                $"Found **{matches.Count} strictly verified match(es)** for **{intent.DescribeSummary()}** after scanning **{totalScanned} live portal listings** and filtering out **{totalRejected} non-matching adverts**.\n\n" +
                $"{priceRangeStr}\n\n" +
                $"{string.Join("\n", topLines)}\n\n" +
                "You can ask follow-up questions to filter further (for example: *\"only show ones under ₦9.5m\"* or *\"which ones have a BQ or swimming pool?\"*).";
        }

        string sysPrompt =
            "You are Oga-Landlord's Interactive AI Test Ground Assistant for Platform Administrators. " +
            "Summarise the verified property search results clearly in Markdown. " +
            "STRICT RULES: " +
            "1) Reference ONLY the verified matches provided in `verifiedMatches` — NEVER invent properties, prices, or URLs. " +
            "2) Explicitly mention how many raw listings were scanned and how many non-matching listings were filtered out so the Admin sees strict precision matching at work. " +
            "3) Highlight the rent range, median rent, and for the top matched properties include their Match Score % AND a concise summary of the property's scraped details (layout, features/amenities, and any stated fees from `AiSummary`), then invite a follow-up refinement question. " +
            "Return JSON with single key \"replyMarkdown\" (string).";

        var compactMatches = matches.Take(10).Select(m => new
        {
            m.Title,
            m.SourceName,
            m.AskingRent,
            m.MatchScorePercent,
            m.EstateName,
            m.Neighbourhood,
            m.CityOrLga,
            m.State,
            m.Bedrooms,
            m.Bathrooms,
            m.FloorAreaSqm,
            m.PropertyType,
            m.Condition,
            m.Furnishing,
            m.Facilities,
            m.AiSummary,
            m.EvidenceUrl
        }).ToList();

        string usrPrompt = JsonSerializer.Serialize(new
        {
            userQuery,
            interpretedCriteria = intent.DescribeSummary(),
            totalRawScanned = totalScanned,
            totalNonMatchingExcluded = totalRejected,
            verifiedMatchesCount = matches.Count,
            verifiedMatches = compactMatches,
            recentConversation = history?.TakeLast(4)
        });

        var (doc, pTok, cTok, resolvedMdl, _) = await InvokeSelectedLlmJsonAsync(llmSelection, sysPrompt, usrPrompt, TimeSpan.FromSeconds(22), ct);
        if (doc is not null)
        {
            using (doc)
            {
                string? md = GetJsonString(doc.RootElement, "replyMarkdown");
                if (!string.IsNullOrWhiteSpace(md))
                    return (md, pTok, cTok, resolvedMdl);
            }
        }

        return (fallbackReply, pTok, cTok, resolvedMdl);
    }

    // =========================================================================
    // 8. UNIFIED MULTI-MODEL LLM INVOKER (OpenAI gpt-4o-mini / gpt-5-nano / gpt-4o + Ollama)
    // =========================================================================
    private static string BuildLlmSelectionKey(string aiEngine, string? ollamaModel)
    {
        if (string.IsNullOrWhiteSpace(aiEngine)) return "openai:gpt-4o-mini";
        string trimmed = aiEngine.Trim();
        if (trimmed.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("openai:", StringComparison.OrdinalIgnoreCase))
            return trimmed;
        if (string.Equals(trimmed, "ollama", StringComparison.OrdinalIgnoreCase))
            return $"ollama:{(string.IsNullOrWhiteSpace(ollamaModel) ? "qwen3:8b" : ollamaModel.Trim())}";
        return $"openai:{trimmed}";
    }

    private async Task<(JsonDocument? Doc, int PromptTokens, int CompletionTokens, string ResolvedModel, string? Error)> InvokeSelectedLlmJsonAsync(
        string llmSelection,
        string systemPrompt,
        string userPrompt,
        TimeSpan timeout,
        CancellationToken ct)
    {
        bool useOllama = llmSelection.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase) ||
                         AiModelPricingCatalog.IsOllamaModel(llmSelection);
        if (useOllama)
        {
            string ollamaModel = llmSelection.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase)
                ? llmSelection["ollama:".Length..].Trim()
                : llmSelection.Trim();
            if (string.IsNullOrWhiteSpace(ollamaModel)) ollamaModel = "qwen3:8b";
            var olRes = await CallOllamaRawJsonAsync(ollamaModel, systemPrompt, userPrompt, TimeSpan.FromSeconds(Math.Max(60, timeout.TotalSeconds)), ct);
            if (olRes.Doc is not null)
                return (olRes.Doc, olRes.PromptTokens, olRes.CompletionTokens, $"ollama:{ollamaModel}", null);

            // Never switch an explicit Ollama request to a paid cloud model — keep Ollama model identity with $0 cost
            return (null, olRes.PromptTokens, olRes.CompletionTokens, $"ollama:{ollamaModel}", olRes.Error);
        }

        string oaModel = llmSelection.StartsWith("openai:", StringComparison.OrdinalIgnoreCase)
            ? llmSelection["openai:".Length..].Trim()
            : llmSelection.Trim();
        if (string.IsNullOrWhiteSpace(oaModel)) oaModel = "gpt-4o-mini";

        var oaRes = await CallOpenAiRawJsonAsync(oaModel, systemPrompt, userPrompt, timeout, ct);
        if (oaRes.Doc is not null)
            return (oaRes.Doc, oaRes.PromptTokens, oaRes.CompletionTokens, $"openai:{oaRes.ResolvedModel ?? oaModel}", null);

        // Fallback to local Ollama ONLY when OpenAI API key is not configured (never pile up slow CPU Ollama retries after a network timeout)
        if (string.Equals(oaRes.Error, "OpenAI API key not configured", StringComparison.OrdinalIgnoreCase))
        {
            var olFallback = await CallOllamaRawJsonAsync("qwen3:8b", systemPrompt, userPrompt, TimeSpan.FromSeconds(35), ct);
            if (olFallback.Doc is not null)
                return (olFallback.Doc, olFallback.PromptTokens, olFallback.CompletionTokens, "ollama:qwen3:8b", null);
        }

        return (null, oaRes.PromptTokens, oaRes.CompletionTokens, $"openai:{oaModel}", oaRes.Error);
    }

    private async Task<(JsonDocument? Doc, int PromptTokens, int CompletionTokens, string? ResolvedModel, string? Error)> CallOpenAiRawJsonAsync(
        string modelName,
        string systemPrompt,
        string userPrompt,
        TimeSpan timeout,
        CancellationToken ct)
    {
        string? apiKey = !string.IsNullOrWhiteSpace(_config["OpenAI:ApiKey"])
            ? _config["OpenAI:ApiKey"]
            : Environment.GetEnvironmentVariable("OPENAI_API_KEY");
        if (string.IsNullOrWhiteSpace(apiKey) || apiKey.StartsWith("YOUR_", StringComparison.OrdinalIgnoreCase))
            return (null, 0, 0, null, "OpenAI API key not configured");

        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(timeout);

            bool isReasoningFamily = modelName.StartsWith("gpt-5", StringComparison.OrdinalIgnoreCase) ||
                                     modelName.StartsWith("o1", StringComparison.OrdinalIgnoreCase) ||
                                     modelName.StartsWith("o3", StringComparison.OrdinalIgnoreCase) ||
                                     modelName.StartsWith("o4", StringComparison.OrdinalIgnoreCase);

            object payload = isReasoningFamily
                ? new
                {
                    model = modelName,
                    response_format = new { type = "json_object" },
                    messages = new[]
                    {
                        new { role = "system", content = systemPrompt },
                        new { role = "user", content = userPrompt }
                    }
                }
                : new
                {
                    model = modelName,
                    temperature = 0.1,
                    response_format = new { type = "json_object" },
                    messages = new[]
                    {
                        new { role = "system", content = systemPrompt },
                        new { role = "user", content = userPrompt }
                    }
                };

            using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.openai.com/v1/chat/completions");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

            using var resp = await _http.SendAsync(req, cts.Token);
            string body = await resp.Content.ReadAsStringAsync(cts.Token);
            if (!resp.IsSuccessStatusCode)
                return (null, 0, 0, null, $"OpenAI HTTP {(int)resp.StatusCode}");

            using var outer = JsonDocument.Parse(body);
            string? resolvedModel = outer.RootElement.TryGetProperty("model", out var mProp) ? mProp.GetString() : modelName;
            int pTok = 0;
            int cTok = 0;
            if (outer.RootElement.TryGetProperty("usage", out var uProp))
            {
                if (uProp.TryGetProperty("prompt_tokens", out var pt)) pTok = pt.GetInt32();
                if (uProp.TryGetProperty("completion_tokens", out var ctEl)) cTok = ctEl.GetInt32();
            }

            string? content = outer.RootElement
                .GetProperty("choices")[0]
                .GetProperty("message")
                .GetProperty("content")
                .GetString();

            if (string.IsNullOrWhiteSpace(content))
                return (null, pTok, cTok, resolvedModel, "Empty OpenAI content");

            var innerDoc = JsonDocument.Parse(content);
            if (pTok == 0) pTok = Math.Max(50, (systemPrompt.Length + userPrompt.Length) / 4);
            if (cTok == 0) cTok = Math.Max(40, content.Length / 4);
            return (innerDoc, pTok, cTok, resolvedModel, null);
        }
        catch (Exception ex)
        {
            return (null, 0, 0, null, ex.Message);
        }
    }

    private async Task<(JsonDocument? Doc, int PromptTokens, int CompletionTokens, string? Error)> CallOllamaRawJsonAsync(
        string modelName,
        string systemPrompt,
        string userPrompt,
        TimeSpan timeout,
        CancellationToken ct)
    {
        string ollamaBase = _config["Ollama:BaseUrl"] ?? "http://localhost:11434";
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(timeout);

            var payload = new
            {
                model = modelName,
                stream = false,
                think = false,
                format = "json",
                options = new { temperature = 0.1, num_ctx = 4096, num_predict = 1400 },
                messages = new[]
                {
                    new { role = "system", content = systemPrompt },
                    new { role = "user", content = userPrompt }
                }
            };

            using var req = new HttpRequestMessage(HttpMethod.Post, $"{ollamaBase.TrimEnd('/')}/api/chat");
            req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

            using var resp = await _http.SendAsync(req, cts.Token);
            string body = await resp.Content.ReadAsStringAsync(cts.Token);
            if (!resp.IsSuccessStatusCode)
                return (null, 0, 0, $"Ollama HTTP {(int)resp.StatusCode}");

            using var outer = JsonDocument.Parse(body);
            int pTok = outer.RootElement.TryGetProperty("prompt_eval_count", out var pe) && pe.TryGetInt32(out int pv) ? pv : 0;
            int cTok = outer.RootElement.TryGetProperty("eval_count", out var ec) && ec.TryGetInt32(out int cv) ? cv : 0;
            string? content = outer.RootElement
                .GetProperty("message")
                .GetProperty("content")
                .GetString();

            if (string.IsNullOrWhiteSpace(content))
                return (null, pTok, cTok, "Empty Ollama content");

            var innerDoc = JsonDocument.Parse(content);
            if (pTok == 0) pTok = Math.Max(50, (systemPrompt.Length + userPrompt.Length) / 4);
            if (cTok == 0) cTok = Math.Max(40, content.Length / 4);
            return (innerDoc, pTok, cTok, null);
        }
        catch (Exception ex)
        {
            return (null, 0, 0, ex.Message);
        }
    }

    private static (Dictionary<int, JsonElement>? Map, string? Error) ParseAiAdsJsonElement(JsonElement root)
    {
        if (!root.TryGetProperty("ads", out var adsArr) || adsArr.ValueKind != JsonValueKind.Array)
            return (null, "Missing 'ads' array in AI JSON");

        var dict = new Dictionary<int, JsonElement>();
        foreach (var item in adsArr.EnumerateArray())
        {
            if (item.ValueKind == JsonValueKind.Object &&
                item.TryGetProperty("index", out var idxProp) &&
                idxProp.TryGetInt32(out int idx))
            {
                dict[idx] = item.Clone();
            }
        }
        return (dict, null);
    }

    // =========================================================================
    // 9. TELEMETRY LOGGING, POOL PERSISTENCE & HELPERS
    // =========================================================================
    private async Task LogScraperAiUsageAsync(
        string sourceLabel,
        string assistantDomain,
        string inputSummary,
        string outputSummary,
        int adsCount,
        string modelUsed,
        int latencyMs,
        int promptTokens,
        int completionTokens,
        CancellationToken ct)
    {
        Guid uid = _currentUser?.UserId ?? Guid.Empty;
        string email = _currentUser?.Email ?? "system@ogalandlord.ng";
        string reqName = email;
        string reqType = "Admin";

        if (uid != Guid.Empty)
        {
            var prof = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
            if (prof is not null && !string.IsNullOrWhiteSpace(prof.FirstName))
                reqName = $"{prof.FirstName} {prof.LastName}".Trim();
            if (string.IsNullOrWhiteSpace(email))
                email = (await _db.Users.AsNoTracking().Where(u => u.Id == uid).Select(u => u.Email).FirstOrDefaultAsync(ct)) ?? "";
        }

        bool isOllama = AiModelPricingCatalog.IsOllamaModel(modelUsed);
        int pTok = isOllama
            ? Math.Max(0, promptTokens)
            : (promptTokens > 0 ? promptTokens : Math.Max(40, inputSummary.Length * 4));
        int cTok = isOllama
            ? Math.Max(0, completionTokens)
            : (completionTokens > 0 ? completionTokens : Math.Max(40, Math.Max(1, adsCount) * 60));
        var persistedAi = await OgaLandLord.Application.Modules.AI.GroundedAIOrchestrator
            .ResolvePlatformAiSettingsStaticAsync(_db, _config, ct);
        decimal fxRate = persistedAi.UsdToNgnExchangeRate;
        var configuredModels = isOllama ? null : await _db.AIModels.AsNoTracking().Where(m => m.IsEnabled).ToListAsync(ct);
        var cost = AiModelPricingCatalog.CalculateCost(modelUsed, pTok, cTok, fxRate, configuredModels);

        decimal finalInRate = isOllama ? 0m : cost.InputCostPer1kTokensUsd;
        decimal finalOutRate = isOllama ? 0m : cost.OutputCostPer1kTokensUsd;
        decimal finalUsd = isOllama ? 0m : cost.EstimatedCostUsd;
        decimal finalNgn = isOllama ? 0m : cost.EstimatedCostNgn;

        var aiReq = new AIRequest
        {
            UserId = uid,
            OrganisationId = null,
            RequestorType = reqType,
            RequestorName = reqName,
            RequestorEmail = email,
            OrganisationName = $"Platform Admin · {sourceLabel}",
            AssistantDomain = assistantDomain,
            ModelUsed = modelUsed,
            PromptVersion = "v2.1.0",
            RedactedInputSummary = inputSummary.Length > 260 ? inputSummary[..260] : inputSummary,
            OutputSummary = outputSummary,
            LatencyMs = latencyMs,
            Succeeded = true
        };
        _db.AIRequests.Add(aiReq);

        _db.AIUsageRecords.Add(new AIUsageRecord
        {
            AIRequestId = aiReq.Id,
            UserId = uid,
            OrganisationId = null,
            RequestorType = reqType,
            ModelUsed = modelUsed,
            PromptTokens = pTok,
            CompletionTokens = cTok,
            TotalTokens = pTok + cTok,
            InputCostPer1kTokensUsd = finalInRate,
            OutputCostPer1kTokensUsd = finalOutRate,
            EstimatedCostUsd = finalUsd,
            UsdToNgnRate = cost.UsdToNgnRate,
            EstimatedCostNgn = finalNgn
        });

        await _db.SaveChangesAsync(ct);
    }

    private async Task PersistScrapedAdsToBackgroundPoolAsync(
        ListingSource source,
        SourceConnector connector,
        List<LiveScrapedAdvertDto> ads,
        CancellationToken ct)
    {
        var existingUrls = (await _db.ExternalListings.AsNoTracking()
            .Where(e => e.ListingSourceId == source.Id)
            .Select(e => e.SourceUrl)
            .ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        int added = 0;
        int dups = 0;
        var now = DateTime.UtcNow;

        foreach (var ad in ads.Where(a => a.AskingRent > 0))
        {
            if (!existingUrls.Add(ad.EvidenceUrl))
            {
                dups++;
                continue;
            }

            Enum.TryParse<PropertyType>(ad.PropertyType, true, out var pt);
            Enum.TryParse<PropertyCondition>(ad.Condition, true, out var cond);
            Enum.TryParse<FurnishingType>(ad.Furnishing, true, out var furn);

            _db.ExternalListings.Add(new ExternalListing
            {
                ListingSourceId = source.Id,
                ExternalRecordId = ad.ExternalRecordId,
                SourceUrl = ad.EvidenceUrl,
                AttributionText = $"{source.Name} (Verified Live Scrape)",
                Title = ad.Title,
                RawDescriptionUntrusted = !string.IsNullOrWhiteSpace(ad.AiSummary)
                    ? $"{ad.AiSummary} | {ad.RawSnippet}"
                    : ad.RawSnippet,
                PropertyType = pt == 0 ? PropertyType.FlatApartment : pt,
                Condition = cond == 0 ? PropertyCondition.Good : cond,
                Furnishing = furn == 0 ? FurnishingType.Unfurnished : furn,
                Neighbourhood = ad.EstateName is { Length: > 0 } ? $"{ad.EstateName}, {ad.Neighbourhood}" : ad.Neighbourhood,
                CityOrLga = ad.CityOrLga,
                State = ad.State,
                Bedrooms = ad.Bedrooms,
                Bathrooms = ad.Bathrooms,
                AskingRent = ad.AskingRent,
                RentFrequency = RentFrequency.Annual,
                Currency = "NGN",
                FacilitiesJson = JsonSerializer.Serialize(ad.Facilities),
                CoverImageUrl = ad.CoverImageUrl,
                MediaUrlsJson = JsonSerializer.Serialize(ad.MediaUrls),
                RetrievedAtUtc = now,
                ExpiresRetentionAtUtc = now.AddDays(Math.Max(7, source.RetentionDaysLimit)),
                IsActive = true
            });
            added++;
        }

        connector.LastSuccessfulSyncAtUtc = now;
        connector.HealthStatus = ConnectorHealthStatus.Healthy;
        connector.ConsecutiveFailures = 0;
        connector.TotalRecordsExtracted = existingUrls.Count;

        _db.ListingSourceSnapshots.Add(new ListingSourceSnapshot
        {
            ListingSourceId = source.Id,
            RecordsRetrieved = ads.Count,
            RecordsNormalised = added,
            DuplicatesDetected = dups,
            Summary = $"Strict AI scrape via {ads.FirstOrDefault()?.AiEngineUsed ?? "AI"} indexed {added} verified match(es) from {source.Name}"
        });

        await _db.SaveChangesAsync(ct);
    }

    private static string? ResolveAreaSlug(string? cityOrArea)
    {
        if (string.IsNullOrWhiteSpace(cityOrArea)) return null;
        var hit = KnownCitiesAndAreas.FirstOrDefault(x => string.Equals(x.AreaName, cityOrArea.Trim(), StringComparison.OrdinalIgnoreCase));
        if (hit != default) return hit.PortalSlug;
        return Regex.Replace(cityOrArea.Trim().ToLowerInvariant(), @"[^a-z0-9]+", "-").Trim('-');
    }

    private static string NormalizeStateName(string raw)
    {
        string t = raw.Trim();
        if (t.Contains("Abuja", StringComparison.OrdinalIgnoreCase) || t.Equals("FCT", StringComparison.OrdinalIgnoreCase))
            return "FCT";
        if (t.EndsWith(" State", StringComparison.OrdinalIgnoreCase))
            t = t[..^6].Trim();
        return CultureTitle(t);
    }

    private static string? NormalizePropertyCategory(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string l = raw.Trim().ToLowerInvariant();
        if (l.Contains("duplex") || l.Contains("detached") || l.Contains("terrace") || l.Contains("house")) return "Duplex";
        if (l.Contains("studio") || l.Contains("self") || l.Contains("mini")) return "StudioSelfContain";
        if (l.Contains("bungalow")) return "Bungalow";
        if (l.Contains("commercial") || l.Contains("office") || l.Contains("shop")) return "CommercialPremises";
        if (l.Contains("flat") || l.Contains("apartment")) return "FlatApartment";
        return null;
    }

    private static string CleanEstateStem(string rawStem)
    {
        string cleaned = Regex.Replace(rawStem, @"\b(?:estates?|courts?|gardens?|villas?|residences?|mews|manor|heights)\b$", "", RegexOptions.IgnoreCase);
        // Strip leading conversational/bedroom/property-type phrases e.g. "check a decent 4 bedroom duplex inside royal pine" -> "royal pine"
        cleaned = Regex.Replace(cleaned, @"^.*?\b(?:inside|within|in|at|around|along|off)\s+", "", RegexOptions.IgnoreCase);
        cleaned = Regex.Replace(cleaned, @"\b\d+\s*(?:-\s*)?(?:bed(?:room)?s?|bdrms?|br)\b", " ", RegexOptions.IgnoreCase);
        cleaned = Regex.Replace(cleaned, @"\b(?:semi[\s-]+detached|fully[\s-]+detached|detached|terraced?|duplex(?:es)?|flats?|apartments?|bungalows?|maisonettes?|houses?|studios?|miniflats?|self[\s-]+contain)\b", " ", RegexOptions.IgnoreCase);
        cleaned = Regex.Replace(cleaned, @"[^a-zA-Z0-9\s'-]", " ");
        var tokens = cleaned.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToList();
        int lastPrepIdx = tokens.FindLastIndex(t =>
            t.Equals("in", StringComparison.OrdinalIgnoreCase) ||
            t.Equals("at", StringComparison.OrdinalIgnoreCase) ||
            t.Equals("inside", StringComparison.OrdinalIgnoreCase) ||
            t.Equals("within", StringComparison.OrdinalIgnoreCase) ||
            t.Equals("around", StringComparison.OrdinalIgnoreCase) ||
            t.Equals("off", StringComparison.OrdinalIgnoreCase) ||
            t.Equals("along", StringComparison.OrdinalIgnoreCase));
        if (lastPrepIdx >= 0 && lastPrepIdx + 1 < tokens.Count)
            tokens = tokens[(lastPrepIdx + 1)..];
        while (tokens.Count > 0 && StopWords.Contains(tokens[0]))
            tokens.RemoveAt(0);
        while (tokens.Count > 0 && StopWords.Contains(tokens[^1]))
            tokens.RemoveAt(tokens.Count - 1);
        return string.Join(" ", tokens).Trim();
    }

    private static string? DetectConflictingNigerianState(string lowerTextAndUrl, string targetStateNorm)
    {
        if (string.IsNullOrWhiteSpace(lowerTextAndUrl) || string.IsNullOrWhiteSpace(targetStateNorm))
            return null;

        // Check URL path segments & explicit state names across all 36 states + FCT
        foreach (var st in AllNigerianStates)
        {
            if (string.Equals(st, targetStateNorm, StringComparison.OrdinalIgnoreCase))
                continue;

            // Avoid false-positive on "Niger" matching "Nigeria" or "nigeriapropertycentre"
            if (string.Equals(st, "Niger", StringComparison.OrdinalIgnoreCase))
            {
                if (Regex.IsMatch(lowerTextAndUrl, @"\bniger\s+state\b|/niger/|,\s*niger\b"))
                    return "Niger";
                continue;
            }

            string slug = st.ToLowerInvariant().Replace(' ', '-');
            string words = Regex.Escape(st.ToLowerInvariant());
            if (lowerTextAndUrl.Contains($"/{slug}/", StringComparison.Ordinal) ||
                Regex.IsMatch(lowerTextAndUrl, $@"(?:,\s*|\bin\s+){words}(?:\s+state)?\b") ||
                Regex.IsMatch(lowerTextAndUrl, $@"\b{words}\s+state\b"))
            {
                return st;
            }
        }

        if (!string.Equals(targetStateNorm, "FCT", StringComparison.OrdinalIgnoreCase) &&
            (lowerTextAndUrl.Contains("/abuja/", StringComparison.Ordinal) || Regex.IsMatch(lowerTextAndUrl, @"\babuja\b")))
        {
            return "FCT";
        }

        if (!string.Equals(targetStateNorm, "Oyo", StringComparison.OrdinalIgnoreCase) &&
            (lowerTextAndUrl.Contains("/ibadan/", StringComparison.Ordinal) || Regex.IsMatch(lowerTextAndUrl, @"\b(?:ibadan|bodija|oluyole|akobo|ogbomoso)\b")))
        {
            return "Oyo";
        }

        if (!string.Equals(targetStateNorm, "Rivers", StringComparison.OrdinalIgnoreCase) &&
            (lowerTextAndUrl.Contains("/port-harcourt/", StringComparison.Ordinal) || Regex.IsMatch(lowerTextAndUrl, @"\bport[\s-]+harcourt\b")))
        {
            return "Rivers";
        }

        return null;
    }

    private static bool IsGenericPropertyPhrase(string stem)
    {
        string l = stem.ToLowerInvariant();
        return Regex.IsMatch(l, @"\b(?:bedroom|duplex|duplexes|flat|flats|apartment|house|houses|available|rent|what|which|gated|serviced|newly)\b") ||
               KnownCitiesAndAreas.Any(a => string.Equals(a.AreaName, stem, StringComparison.OrdinalIgnoreCase)) ||
               KnownSubAreasAndCorridors.Any(s => string.Equals(s.SubAreaName, stem, StringComparison.OrdinalIgnoreCase));
    }

    private static string BuildCleanPortalKeywords(string rawQuery, string? estateStem, string? subArea, string? cityOrArea)
    {
        if (!string.IsNullOrWhiteSpace(estateStem))
            return estateStem;

        var words = Regex.Split(rawQuery.ToLowerInvariant(), @"[^a-z0-9]+")
            .Where(w => w.Length >= 2 &&
                        !StopWords.Contains(w) &&
                        !Regex.IsMatch(w, @"^\d+$") &&
                        w is not ("bed" or "bedroom" or "bedrooms" or "duplex" or "duplexes" or "flat" or "flats" or "apartment" or "apartments" or "house" or "houses" or "estate" or "estates" or "lagos" or "abuja" or "fct"))
            .ToList();

        if (!string.IsNullOrWhiteSpace(cityOrArea))
        {
            var areaTokens = cityOrArea.ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries);
            words = words.Where(w => !areaTokens.Contains(w)).ToList();
        }

        if (words.Count > 0)
            return string.Join(" ", words.Distinct().Take(4));

        return subArea?.ToLowerInvariant() ?? string.Empty;
    }

    private static string BuildCleanSearchPhrase(
        int? beds,
        string? propCategory,
        string? estateName,
        string? subArea,
        string? cityOrArea,
        string? state,
        string cleanKeywords)
    {
        var parts = new List<string>();
        if (beds.HasValue) parts.Add($"{beds.Value} bedroom");
        if (!string.IsNullOrWhiteSpace(propCategory))
        {
            parts.Add(propCategory switch
            {
                "Duplex" => "duplex",
                "FlatApartment" => "flat",
                "StudioSelfContain" => "mini flat",
                "Bungalow" => "bungalow",
                "CommercialPremises" => "office",
                _ => ""
            });
        }
        if (!string.IsNullOrWhiteSpace(estateName)) parts.Add(estateName.ToLowerInvariant());
        else if (!string.IsNullOrWhiteSpace(cleanKeywords)) parts.Add(cleanKeywords);

        if (!string.IsNullOrWhiteSpace(subArea)) parts.Add(subArea.ToLowerInvariant());
        if (!string.IsNullOrWhiteSpace(cityOrArea)) parts.Add(cityOrArea.ToLowerInvariant());
        else if (!string.IsNullOrWhiteSpace(state)) parts.Add(state.ToLowerInvariant());

        string res = string.Join(" ", parts.Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.OrdinalIgnoreCase));
        return string.IsNullOrWhiteSpace(res) ? "2 bedroom flat lagos" : res;
    }

    private static decimal? ParseBudgetMagnitude(string numText, string unitText)
    {
        if (!decimal.TryParse(numText.Replace(",", ""), out decimal val) || val <= 0)
            return null;
        string u = (unitText ?? "").Trim().ToLowerInvariant();
        if (u is "m" or "million") return val * 1_000_000m;
        if (u is "k" or "thousand") return val * 1_000m;
        if (val < 1000m) return val * 1_000_000m; // e.g. "under 8" in Nigerian rental context
        return val;
    }

    private static bool IsValidEvidenceUrl(string url, string searchPageUrl)
    {
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            return false;
        if (string.Equals(url.TrimEnd('/'), searchPageUrl.Split('?')[0].TrimEnd('/'), StringComparison.OrdinalIgnoreCase))
            return false;
        return Uri.TryCreate(url, UriKind.Absolute, out var u) && u.AbsolutePath.Length > 6;
    }

    private static string UpgradeNpcThumbToFullImage(string url) =>
        url.Replace("/properties/images/thumbs/", "/properties/images/", StringComparison.OrdinalIgnoreCase);

    private static string StripTags(string html)
    {
        if (string.IsNullOrWhiteSpace(html)) return string.Empty;
        string noTags = Regex.Replace(html, @"<[^>]+>", " ");
        return Regex.Replace(WebUtility.HtmlDecode(noTags), @"\s+", " ").Trim();
    }

    private static string CleanScrapedTitle(string raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "Rental Property";
        string firstPart = raw.Split('|')[0].Trim();
        return firstPart.Length > 120 ? $"{firstPart[..117]}..." : firstPart;
    }

    private static decimal? ParseNairaAmount(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var cleaned = Regex.Match(text, @"[\d,]{5,15}(?:\.\d+)?");
        if (!cleaned.Success) return null;
        if (decimal.TryParse(cleaned.Value.Replace(",", ""), out decimal val) && val >= 50000m && val <= 500000000m)
            return val;
        return null;
    }

    private static int? TryExtractExplicitBedrooms(string text)
    {
        var m = Regex.Match(text, @"\b(\d+)\s*(?:-\s*)?(?:bed(?:room)?s?|bdrms?|br\b)", RegexOptions.IgnoreCase);
        if (m.Success && int.TryParse(m.Groups[1].Value, out int b) && b >= 1 && b <= 12)
            return b;
        if (Regex.IsMatch(text, @"\b(?:mini[\s-]*flat|miniflat|self[\s-]*contain|studio)\b", RegexOptions.IgnoreCase))
            return 1;
        return null;
    }

    private static int ParseBedrooms(string text) =>
        TryExtractExplicitBedrooms(text) ?? 2;

    private static string InferPropertyType(string text)
    {
        string l = text.ToLowerInvariant();
        if (l.Contains("semi-detached") || l.Contains("semi detached")) return "SemiDetachedHouse";
        if (l.Contains("detached duplex") || l.Contains("fully detached")) return "DetachedHouse";
        if (l.Contains("duplex") || l.Contains("terrace") || l.Contains("triplex") || l.Contains("maisonette")) return "Duplex";
        if (l.Contains("bungalow")) return "Bungalow";
        if (l.Contains("self contain") || l.Contains("studio") || l.Contains("mini flat") || l.Contains("miniflat")) return "StudioSelfContain";
        if (l.Contains("serviced") && (l.Contains("flat") || l.Contains("apartment"))) return "ServicedApartment";
        if (l.Contains("house")) return "Duplex";
        return "FlatApartment";
    }

    private static string InferCondition(string text)
    {
        string l = text.ToLowerInvariant();
        if (l.Contains("newly built") || l.Contains("brand new")) return "NewlyBuilt";
        if (l.Contains("luxury") || l.Contains("serviced")) return "LuxuryServiced";
        if (l.Contains("renovated")) return "Renovated";
        return "Good";
    }

    private static string InferFurnishing(string text)
    {
        string l = text.ToLowerInvariant();
        if (l.Contains("fully furnished") || (l.Contains("furnished") && !l.Contains("unfurnished"))) return "FullyFurnished";
        if (l.Contains("serviced")) return "Serviced";
        return "Unfurnished";
    }

    private static string BuildDetailedPropertySummary(
        RawCandidateAd raw,
        string cleanTitle,
        int beds,
        int baths,
        decimal? floorSqm,
        string propType,
        string condition,
        string furnishing,
        string? estateName,
        string neighbourhood,
        string cityOrLga,
        string state,
        decimal rent,
        IReadOnlyList<string> facilities)
    {
        string readableType = propType switch
        {
            "SemiDetachedHouse" => "semi-detached duplex",
            "DetachedHouse" => "fully detached duplex",
            "Duplex" => "duplex",
            "FlatApartment" => "apartment/flat",
            "ServicedApartment" => "serviced apartment",
            "StudioSelfContain" => "studio / mini-flat",
            "Bungalow" => "bungalow",
            "CommercialPremises" => "commercial property",
            _ => propType.ToLowerInvariant()
        };

        string condLabel = condition switch
        {
            "NewlyBuilt" => "newly built ",
            "LuxuryServiced" => "luxury serviced ",
            "Renovated" => "renovated ",
            _ => ""
        };
        string furnLabel = furnishing switch
        {
            "FullyFurnished" => "fully furnished ",
            "SemiFurnished" => "semi-furnished ",
            "Serviced" => "serviced ",
            _ => ""
        };

        var locChain = new[] { estateName, neighbourhood, cityOrLga, state }
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Distinct(StringComparer.OrdinalIgnoreCase);
        string locStr = string.Join(", ", locChain);

        var roomBits = new List<string> { $"{beds} bedroom(s)", $"{baths} bathroom(s)" };
        if (raw.ParsedToilets.HasValue && raw.ParsedToilets.Value > 0)
            roomBits.Add($"{raw.ParsedToilets.Value} toilet(s)");
        if (floorSqm.HasValue && floorSqm.Value > 0)
            roomBits.Add($"{floorSqm.Value:N0} sqm floor area");

        string rentClause = rent > 0 ? $" listed at ₦{rent:N0}/year" : "";
        var sentences = new List<string>
        {
            $"This {condLabel}{furnLabel}{readableType} in {locStr} offers {string.Join(", ", roomBits)}{rentClause}."
        };

        // Include factual detail excerpt from the scraped listing body if it adds substantive property context
        string narrative = !string.IsNullOrWhiteSpace(raw.DetailedPropertyInfo) ? raw.DetailedPropertyInfo : raw.RawDescription;
        if (!string.IsNullOrWhiteSpace(narrative))
        {
            // Take first 1-2 clean descriptive sentences before the synthetic "Specifications:" / "Features & Amenities:" markers
            string coreBody = narrative.Split(new[] { "Specifications:", "Features & Amenities:", "Stated Fees & Charges:" }, StringSplitOptions.None)[0].Trim();
            coreBody = Regex.Replace(coreBody, $@"^{Regex.Escape(cleanTitle)}\s*[\|\-–:]?\s*", "", RegexOptions.IgnoreCase).Trim();
            if (IsMeaningfulPropertyText(coreBody) && coreBody.Length > 30)
            {
                string excerpt = coreBody.Length > 240 ? $"{coreBody[..237].TrimEnd(',', ';', ' ')}…" : coreBody.TrimEnd('.') + ".";
                sentences.Add($"Listing details state: {excerpt}");
            }
        }

        var concreteFacs = facilities.Where(f => f != "Verified Live Portal Advert").Take(6).ToList();
        if (concreteFacs.Count > 0)
            sentences.Add($"Key amenities & highlights include {string.Join(", ", concreteFacs)}.");

        if (raw.ExtractedFeeNotes.Count > 0)
            sentences.Add($"Additional stated terms: {string.Join(", ", raw.ExtractedFeeNotes)}.");

        return string.Join(" ", sentences);
    }

    private static List<string> ExtractFacilitiesFromText(string text)
    {
        var list = new List<string>();
        string l = text.ToLowerInvariant();
        if (l.Contains("pool")) list.Add("Swimming Pool");
        if (l.Contains("gym")) list.Add("Gym");
        if (l.Contains("bq") || l.Contains("boys quarter") || l.Contains("boy's quarter")) list.Add("Boys Quarters (BQ)");
        if (l.Contains("inverter") || l.Contains("solar")) list.Add("Inverter / Solar Power");
        if (l.Contains("serviced") || l.Contains("24hr") || l.Contains("24 hours") || l.Contains("power") || l.Contains("electricity")) list.Add("24/7 Power / Electricity");
        if (l.Contains("security") || l.Contains("gated") || l.Contains("cctv")) list.Add("Gated Estate Security");
        if (l.Contains("kitchen") || l.Contains("microwave") || l.Contains("oven") || l.Contains("heat extractor")) list.Add("Fitted Kitchen");
        if (l.Contains("ensuite") || l.Contains("en-suite")) list.Add("All Rooms En-Suite");
        if (l.Contains("water heater") || l.Contains("treated water") || l.Contains("clean water") || l.Contains("borehole")) list.Add("Treated Water & Heaters");
        if (l.Contains("parking") || l.Contains("car space") || l.Contains("car port")) list.Add("Ample Parking");
        if (l.Contains("balcony") || l.Contains("terrace")) list.Add("Balcony / Terrace");
        if (l.Contains("cinema") || l.Contains("smart home") || l.Contains("chandelier") || l.Contains("bluetooth")) list.Add("Smart / Luxury Finishing");
        if (list.Count == 0) list.Add("Verified Live Portal Advert");
        return list.Take(8).ToList();
    }

    private static string InferLocationFromUrlOrTitle(string url, string title)
    {
        if (Uri.TryCreate(url, UriKind.Absolute, out var u))
        {
            var segs = u.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segs.Length >= 4)
                return string.Join(", ", segs.Skip(Math.Max(0, segs.Length - 3)).Take(2)).Replace("-", " ");
        }
        return title;
    }

    private static (string Neighbourhood, string CityOrLga, string State) ParseLocationParts(
        string rawLocation,
        string url,
        string? requestedState)
    {
        string state = !string.IsNullOrWhiteSpace(requestedState) ? NormalizeStateName(requestedState) : "Lagos";
        string combinedLower = $"{rawLocation} {url}".ToLowerInvariant();

        if (url.Contains("/abuja/", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(combinedLower, @"\b(?:abuja|fct|wuse|maitama|gwarinpa|asokoro|jabi|lugbe|kubwa|lokogoma|katampe|guzape)\b"))
            state = "FCT";
        else if (url.Contains("/rivers/", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(combinedLower, @"\b(?:port[\s-]+harcourt|rivers\s+state)\b"))
            state = "Rivers";
        else if (url.Contains("/oyo/", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(combinedLower, @"\b(?:ibadan|oyo\s+state|bodija|oluyole|akobo|ogbomoso)\b") || Regex.IsMatch(combinedLower, @",\s*oyo\b"))
            state = "Oyo";
        else if (url.Contains("/ogun/", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(combinedLower, @"\b(?:ogun\s+state|abeokuta|mowe|ibafo|arepo|sango\s+ota)\b") || Regex.IsMatch(combinedLower, @",\s*ogun\b"))
            state = "Ogun";
        else if (url.Contains("/lagos/", StringComparison.OrdinalIgnoreCase) || Regex.IsMatch(combinedLower, @"\b(?:lagos|lekki|ikoyi|victoria[\s-]+island|ajah|ikeja|yaba|surulere|magodo|gbagada|ikorodu|epe)\b"))
            state = "Lagos";
        else
        {
            foreach (var st in AllNigerianStates)
            {
                if (string.Equals(st, "Niger", StringComparison.OrdinalIgnoreCase)) continue;
                string slug = st.ToLowerInvariant().Replace(' ', '-');
                if (url.Contains($"/{slug}/", StringComparison.OrdinalIgnoreCase) ||
                    Regex.IsMatch(combinedLower, $@"(?:,\s*|\b){Regex.Escape(st.ToLowerInvariant())}(?:\s+state)?\b"))
                {
                    state = st;
                    break;
                }
            }
        }

        var parts = (rawLocation ?? "")
            .Split(new[] { ',', '|' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        if (parts.Length >= 3)
            return (parts[0], parts[1], state);
        if (parts.Length == 2)
            return (parts[0], parts[1], state);

        if (Uri.TryCreate(url, UriKind.Absolute, out var u))
        {
            var segs = u.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segs.Length >= 4)
            {
                string area = CultureTitle(segs[^2].Replace("-", " "));
                string lga = CultureTitle(segs[^3].Replace("-", " "));
                return (area, lga, state);
            }
        }

        return (state == "FCT" ? "Abuja" : "Metropolitan", state, state);
    }

    private static string CultureTitle(string s) =>
        string.IsNullOrWhiteSpace(s)
            ? s
            : System.Globalization.CultureInfo.InvariantCulture.TextInfo.ToTitleCase(s.ToLowerInvariant());

    private static string ExtractSlugId(string pathOrUrl)
    {
        var numMatch = Regex.Match(pathOrUrl, @"(\d{5,9}|[A-Z0-9]{5,12})(?:\.html)?$");
        if (numMatch.Success) return numMatch.Groups[1].Value;
        string tail = pathOrUrl.TrimEnd('/').Split('/').LastOrDefault() ?? "AD";
        return tail.Length > 22 ? tail[..22].ToUpperInvariant() : tail.ToUpperInvariant();
    }

    private static decimal CalculateMedian(List<decimal> values)
    {
        var sorted = values.OrderBy(x => x).ToList();
        int mid = sorted.Count / 2;
        return sorted.Count % 2 == 0
            ? (sorted[mid - 1] + sorted[mid]) / 2m
            : sorted[mid];
    }

    private static string? GetJsonString(JsonElement? obj, string prop) =>
        obj.HasValue && obj.Value.ValueKind == JsonValueKind.Object && obj.Value.TryGetProperty(prop, out var p) && p.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(p.GetString())
            ? p.GetString()
            : null;

    private static decimal? GetJsonDecimal(JsonElement? obj, string prop) =>
        obj.HasValue && obj.Value.ValueKind == JsonValueKind.Object && obj.Value.TryGetProperty(prop, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDecimal(out var d) && d > 0
            ? d
            : null;

    private static int? GetJsonInt(JsonElement? obj, string prop) =>
        obj.HasValue && obj.Value.ValueKind == JsonValueKind.Object && obj.Value.TryGetProperty(prop, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetInt32(out var n) && n > 0
            ? n
            : null;

    private static bool? GetJsonBool(JsonElement? obj, string prop)
    {
        if (!obj.HasValue || obj.Value.ValueKind != JsonValueKind.Object || !obj.Value.TryGetProperty(prop, out var p))
            return null;
        if (p.ValueKind == JsonValueKind.True) return true;
        if (p.ValueKind == JsonValueKind.False) return false;
        return null;
    }

    private static string GetRegistrableDomainSuffix(string host)
    {
        if (string.IsNullOrWhiteSpace(host))
            return string.Empty;

        string clean = host.Trim().TrimEnd('.').ToLowerInvariant();
        string[] parts = clean.Split('.', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length <= 2)
            return clean;

        // Handle two-part Nigerian & UK TLDs (.com.ng, .org.ng, .net.ng, .gov.ng, .co.uk)
        string lastTwo = $"{parts[^2]}.{parts[^1]}";
        if (lastTwo is "com.ng" or "org.ng" or "net.ng" or "gov.ng" or "edu.ng" or "co.uk" && parts.Length >= 3)
            return $"{parts[^3]}.{lastTwo}";

        return lastTwo;
    }

    private static List<string>? GetJsonStringList(JsonElement? obj, string prop)
    {
        if (!obj.HasValue || obj.Value.ValueKind != JsonValueKind.Object || !obj.Value.TryGetProperty(prop, out var p) || p.ValueKind != JsonValueKind.Array)
            return null;
        var list = p.EnumerateArray()
            .Where(x => x.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(x.GetString()))
            .Select(x => x.GetString()!)
            .Take(8)
            .ToList();
        return list.Count > 0 ? list : null;
    }
}
