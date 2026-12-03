using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.AI;

public class AIModel : BaseEntity
{
    public string Provider { get; set; } = "OpenAI";
    public string ModelName { get; set; } = "gpt-5-nano";
    public decimal InputCostPer1kTokensUsd { get; set; } = 0.00005m;
    public decimal OutputCostPer1kTokensUsd { get; set; } = 0.00040m;
    public bool IsDefault { get; set; } = true;
    public bool IsEnabled { get; set; } = true;
}

public class AIPromptVersion : BaseEntity
{
    public string AssistantDomain { get; set; } = string.Empty; // ValuationExplanation, PropertyComparison, LandlordAssistant, AgreementClause, MaintenanceTriage, NLSearchParser
    public string VersionTag { get; set; } = "v2.0.0";
    public string SystemInstruction { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
}

public class AIRequest : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string RequestorType { get; set; } = "Tenant"; // Landlord | Tenant | Admin | PublicGuest
    public string RequestorName { get; set; } = string.Empty;
    public string RequestorEmail { get; set; } = string.Empty;
    public string? OrganisationName { get; set; }
    public string AssistantDomain { get; set; } = string.Empty;
    public string ModelUsed { get; set; } = "deterministic-grounded-v2";
    public string PromptVersion { get; set; } = "v2.0.0";
    public string RedactedInputSummary { get; set; } = string.Empty;
    public string OutputSummary { get; set; } = string.Empty;
    public bool WasPromptInjectionFlagged { get; set; }
    public int LatencyMs { get; set; }
    public bool Succeeded { get; set; } = true;
}

public class AIUsageRecord : BaseEntity
{
    public Guid AIRequestId { get; set; }
    public Guid UserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string RequestorType { get; set; } = "Tenant";
    public string ModelUsed { get; set; } = string.Empty;
    public int PromptTokens { get; set; }
    public int CompletionTokens { get; set; }
    public int TotalTokens { get; set; }
    public int WeightedTokens { get; set; } // PromptTokens + (4 * CompletionTokens)
    public decimal CreditsUsed { get; set; } // WeightedTokens / 1000m (1 credit = 1000 in / 250 out)
    public decimal? CreditsBalanceAfter { get; set; }
    public decimal PricePerCreditNgn { get; set; }
    public decimal ProfitMarginPercent { get; set; } = AiCreditCalculator.DefaultTenantProfitMarginPercent;
    public decimal ChargedAmountNgn { get; set; }
    public decimal ChargedAmountUsd { get; set; }
    public decimal InputCostPer1kTokensUsd { get; set; }
    public decimal OutputCostPer1kTokensUsd { get; set; }
    public decimal EstimatedCostUsd { get; set; }
    public decimal UsdToNgnRate { get; set; } = AiModelPricingCatalog.DefaultUsdToNgnRate;
    public decimal EstimatedCostNgn { get; set; }
    public decimal ProfitNgn { get; set; }
    public decimal ProfitUsd { get; set; }
}

public class TenantAiCreditWallet : BaseEntity
{
    public Guid UserId { get; set; }
    public decimal BalanceCredits { get; set; }
    public decimal LiveBalanceCredits { get; set; }
    public decimal TestBalanceCredits { get; set; }
    public decimal TotalCreditsPurchased { get; set; }
    public decimal TotalCreditsUsed { get; set; }
    public decimal TotalAmountSpentNgn { get; set; }
    public decimal TotalLiveAmountSpentNgn { get; set; }
    public DateTime? LastTopUpAtUtc { get; set; }
    public DateTime? LastUsedAtUtc { get; set; }
}

public class TenantAiCreditPurchase : BaseEntity
{
    public Guid UserId { get; set; }
    public Guid? PaymentId { get; set; }
    public string PaymentReference { get; set; } = string.Empty;
    public decimal CreditsPurchased { get; set; }
    public decimal PricePerCreditNgn { get; set; }
    public decimal AmountPaidNgn { get; set; }
    public string Currency { get; set; } = "NGN";
    public string ApplicationMode { get; set; } = "TEST"; // TEST | LIVE
    public string ActualProviderMode { get; set; } = "TEST"; // TEST | LIVE
    public bool IsTestEntitlement { get; set; }
    public PaymentStatus PaymentStatus { get; set; } = PaymentStatus.Initiated;
    public DateTime? VerifiedAtUtc { get; set; }
}

public class TenantAiCreditTransaction : BaseEntity
{
    public Guid UserId { get; set; }
    public string TransactionType { get; set; } = "UsageDebit"; // CreditPurchase | UsageDebit | AdminAdjustment
    public Guid? AIRequestId { get; set; }
    public Guid? CreditPurchaseId { get; set; }
    public int PromptTokens { get; set; }
    public int CompletionTokens { get; set; }
    public int WeightedTokens { get; set; }
    public decimal CreditsDelta { get; set; } // +purchased or -used
    public decimal BalanceBefore { get; set; }
    public decimal BalanceAfter { get; set; }
    public decimal PricePerCreditNgn { get; set; }
    public decimal ProfitMarginPercent { get; set; } = AiCreditCalculator.DefaultTenantProfitMarginPercent;
    public decimal ChargedAmountNgn { get; set; }
    public decimal ProviderCostNgn { get; set; }
    public decimal ProfitNgn { get; set; }
    public string Description { get; set; } = string.Empty;
}

public static class AiCreditCalculator
{
    public const int InputTokensPerCredit = 1000;
    public const int OutputTokensPerCredit = 250;
    public const int OutputToInputWeight = 4; // 1 output token = 4 input tokens (1000 / 250 = 4:1)
    public const decimal DefaultPricePerCreditNgn = 50.00m;
    public const decimal DefaultMinCreditPurchase = 10.00m;
    public const decimal DefaultTenantProfitMarginPercent = 500.00m;

    public sealed record TenantCallCreditEconomics(
        int WeightedTokens,
        decimal CreditsUsed,
        decimal PricePerCreditNgn,
        decimal ProfitMarginPercent,
        decimal ChargedAmountNgn,
        decimal ChargedAmountUsd,
        decimal ProfitNgn,
        decimal ProfitUsd);

    public static (int WeightedTokens, decimal CreditsUsed) CalculateCreditsFromTokens(int promptTokens, int completionTokens)
    {
        int safeIn = Math.Max(0, promptTokens);
        int safeOut = Math.Max(0, completionTokens);
        int weighted = safeIn + (OutputToInputWeight * safeOut);
        decimal credits = decimal.Round(weighted / (decimal)InputTokensPerCredit, 4);
        return (weighted, credits);
    }

    /// <summary>
    /// Computes Tenant AI request billing from the provider amount spent (NGN) and configured provider profit margin (%).
    /// Example: If provider spend = ₦1.00 and profit margin = 500%, ChargedAmountNgn = ₦1.00 * (500 / 100) = ₦5.00,
    /// and equivalent credits deducted = ChargedAmountNgn / PricePerCreditNgn.
    /// </summary>
    public static TenantCallCreditEconomics CalculateTenantCallEconomics(
        int promptTokens,
        int completionTokens,
        decimal pricePerCreditNgn,
        decimal providerCostUsd,
        decimal providerCostNgn,
        decimal usdToNgnRate,
        decimal profitMarginPercent = DefaultTenantProfitMarginPercent)
    {
        var (weighted, _) = CalculateCreditsFromTokens(promptTokens, completionTokens);
        decimal effectiveCreditPrice = pricePerCreditNgn > 0m ? pricePerCreditNgn : DefaultPricePerCreditNgn;
        decimal effectiveMarginPercent = profitMarginPercent > 0m ? profitMarginPercent : DefaultTenantProfitMarginPercent;
        decimal effectiveFx = usdToNgnRate > 0m ? usdToNgnRate : AiModelPricingCatalog.DefaultUsdToNgnRate;

        decimal safeProviderCostNgn = Math.Max(0m, providerCostNgn);
        decimal safeProviderCostUsd = Math.Max(0m, providerCostUsd);

        decimal chargedNgn = decimal.Round(safeProviderCostNgn * (effectiveMarginPercent / 100m), 4);
        decimal chargedUsd = decimal.Round(chargedNgn / effectiveFx, 6);
        decimal creditsUsed = effectiveCreditPrice > 0m
            ? decimal.Round(chargedNgn / effectiveCreditPrice, 4)
            : 0m;
        decimal profitNgn = decimal.Round(chargedNgn - safeProviderCostNgn, 4);
        decimal profitUsd = decimal.Round(chargedUsd - safeProviderCostUsd, 6);

        return new TenantCallCreditEconomics(
            weighted,
            creditsUsed,
            effectiveCreditPrice,
            effectiveMarginPercent,
            chargedNgn,
            chargedUsd,
            profitNgn,
            profitUsd);
    }
}

public static class AiModelPricingCatalog
{
    public const decimal DefaultUsdToNgnRate = 1600.00m;

    public sealed record ModelRateSpec(
        string CanonicalModel,
        string Provider,
        decimal InputCostPer1kTokensUsd,
        decimal OutputCostPer1kTokensUsd);

    public sealed record CalculatedAiCost(
        string CanonicalModel,
        string Provider,
        decimal InputCostPer1kTokensUsd,
        decimal OutputCostPer1kTokensUsd,
        decimal EstimatedCostUsd,
        decimal UsdToNgnRate,
        decimal EstimatedCostNgn);

    private static readonly string[] OllamaModelPrefixes =
    [
        "qwen", "llama", "mistral", "mixtral", "gemma", "deepseek", "phi", "yi", "aya",
        "granite", "smollm", "falcon", "command-r", "codellama", "starcoder", "glm",
        "solar", "nemotron", "orca", "zephyr", "dolphin", "vicuna", "tinyllama", "minicpm"
    ];

    public static bool IsOllamaModel(string? rawModelName, IEnumerable<AIModel>? configuredModels = null)
    {
        if (string.IsNullOrWhiteSpace(rawModelName))
            return false;

        string raw = rawModelName.Trim();
        if (raw.StartsWith("ollama:", StringComparison.OrdinalIgnoreCase) ||
            raw.Contains("ollama", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (raw.StartsWith("openai:", StringComparison.OrdinalIgnoreCase))
            return false;

        string lower = raw.ToLowerInvariant();
        if (OllamaModelPrefixes.Any(prefix => lower.StartsWith(prefix, StringComparison.Ordinal)))
            return true;

        // Ollama tag notation e.g. "custom-model:8b" or "model:latest"
        if (raw.Contains(':', StringComparison.Ordinal) && !lower.StartsWith("gpt-") && !lower.StartsWith("o1") && !lower.StartsWith("o3") && !lower.StartsWith("o4"))
            return true;

        if (configuredModels is not null)
        {
            var matched = configuredModels.FirstOrDefault(m =>
                string.Equals(m.ModelName, raw, StringComparison.OrdinalIgnoreCase) &&
                m.Provider.Contains("Ollama", StringComparison.OrdinalIgnoreCase));
            if (matched is not null)
                return true;
        }

        return false;
    }

    /// <summary>
    /// Determines whether a configured provider + model supports live web browsing / web search tools.
    /// Local Ollama models and non-web OpenAI models (e.g., gpt-4.1-nano, o1-mini, o3-mini, gpt-3.5)
    /// operate strictly in Oga-Landlord database-only mode.
    /// </summary>
    public static bool SupportsWebBrowsing(string? provider, string? rawModelName)
    {
        if (string.IsNullOrWhiteSpace(rawModelName))
            return false;

        if (string.Equals(provider?.Trim(), "Ollama", StringComparison.OrdinalIgnoreCase) ||
            IsOllamaModel(rawModelName))
        {
            return false;
        }

        string cleaned = rawModelName.Trim();
        if (cleaned.StartsWith("openai:", StringComparison.OrdinalIgnoreCase))
            cleaned = cleaned["openai:".Length..].Trim();
        if (cleaned.Contains(" (", StringComparison.Ordinal))
            cleaned = cleaned.Split(" (", 2)[0].Trim();

        string lower = cleaned.ToLowerInvariant();
        if (lower.Contains("deterministic") ||
            lower.StartsWith("ogl-") ||
            lower.Contains("noweb") ||
            lower.Contains("offline"))
        {
            return false;
        }

        if (lower.Contains("gpt-4.1-nano") ||
            lower.StartsWith("gpt-3.5") ||
            lower.StartsWith("gpt-4-turbo") ||
            lower.StartsWith("gpt-4-0613") ||
            lower.StartsWith("gpt-4-0314") ||
            lower.StartsWith("gpt-4-32k") ||
            lower == "gpt-4" ||
            lower.StartsWith("o1") ||
            lower.StartsWith("o3-mini") ||
            lower.StartsWith("babbage") ||
            lower.StartsWith("davinci") ||
            lower.Contains("instruct"))
        {
            return false;
        }

        return lower.StartsWith("gpt-5") ||
               lower.StartsWith("gpt-4o") ||
               lower.StartsWith("gpt-4.1") ||
               lower.StartsWith("gpt-6") ||
               lower.StartsWith("o3") ||
               lower.StartsWith("o4") ||
               lower.Contains("search") ||
               lower.Contains("web");
    }

    public static ModelRateSpec ResolveModelRates(string? rawModelName, IEnumerable<AIModel>? configuredModels = null)
    {
        string raw = (rawModelName ?? "ogl-deterministic-grounded-v2").Trim();

        // Local Ollama models ALWAYS have zero cost — only token usage is recorded
        if (IsOllamaModel(raw, configuredModels))
        {
            return new ModelRateSpec(raw, "Ollama (Local)", 0m, 0m);
        }

        string cleaned = raw.StartsWith("openai:", StringComparison.OrdinalIgnoreCase)
            ? raw["openai:".Length..].Trim()
            : raw;
        if (cleaned.Contains(" (", StringComparison.Ordinal))
            cleaned = cleaned.Split(" (", 2)[0].Trim();

        if (configuredModels is not null)
        {
            var match = configuredModels.FirstOrDefault(m =>
                m.IsEnabled &&
                !m.Provider.Contains("Ollama", StringComparison.OrdinalIgnoreCase) &&
                (m.InputCostPer1kTokensUsd > 0m || m.OutputCostPer1kTokensUsd > 0m) &&
                (string.Equals(m.ModelName, cleaned, StringComparison.OrdinalIgnoreCase) ||
                 cleaned.StartsWith(m.ModelName, StringComparison.OrdinalIgnoreCase)));
            if (match is not null)
            {
                return new ModelRateSpec(match.ModelName, match.Provider, match.InputCostPer1kTokensUsd, match.OutputCostPer1kTokensUsd);
            }
        }

        string lower = cleaned.ToLowerInvariant();

        // Local deterministic Oga-Landlord engines ($0 API token cost)
        if (lower.Contains("deterministic") || lower.StartsWith("ogl-"))
        {
            return new ModelRateSpec(raw, "Oga-Landlord Local Engine", 0m, 0m);
        }

        // OpenAI Model Family Rates (USD per 1,000 tokens)
        if (lower.Contains("gpt-5-nano") || lower.Contains("gpt-50-nano") || lower.Contains("gtp-5"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.000050m, 0.000400m); // $0.05 / $0.40 per 1M
        if (lower.Contains("gpt-5-mini"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.000250m, 0.002000m); // $0.25 / $2.00 per 1M
        if (lower.StartsWith("gpt-5"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.001250m, 0.010000m); // $1.25 / $10.00 per 1M

        if (lower.Contains("gpt-4o-mini"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.000150m, 0.000600m); // $0.15 / $0.60 per 1M
        if (lower.StartsWith("gpt-4o"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.002500m, 0.010000m); // $2.50 / $10.00 per 1M

        if (lower.Contains("gpt-4.1-nano"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.000100m, 0.000400m); // $0.10 / $0.40 per 1M
        if (lower.Contains("gpt-4.1-mini"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.000400m, 0.001600m); // $0.40 / $1.60 per 1M
        if (lower.StartsWith("gpt-4.1"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.002000m, 0.008000m); // $2.00 / $8.00 per 1M

        if (lower.StartsWith("o1-mini") || lower.StartsWith("o3-mini") || lower.StartsWith("o4-mini"))
            return new ModelRateSpec(cleaned, "OpenAI", 0.001100m, 0.004400m); // $1.10 / $4.40 per 1M

        // Default cloud LLM baseline (gpt-4o-mini equivalent)
        return new ModelRateSpec(cleaned, "OpenAI", 0.000150m, 0.000600m);
    }

    public static CalculatedAiCost CalculateCost(
        string? rawModelName,
        int promptTokens,
        int completionTokens,
        decimal usdToNgnRate = DefaultUsdToNgnRate,
        IEnumerable<AIModel>? configuredModels = null)
    {
        decimal effectiveRate = usdToNgnRate > 0m ? usdToNgnRate : DefaultUsdToNgnRate;
        if (IsOllamaModel(rawModelName, configuredModels))
        {
            return new CalculatedAiCost(
                (rawModelName ?? "ollama").Trim(),
                "Ollama (Local)",
                0m,
                0m,
                0m,
                effectiveRate,
                0m);
        }

        var spec = ResolveModelRates(rawModelName, configuredModels);
        int p = Math.Max(0, promptTokens);
        int c = Math.Max(0, completionTokens);

        decimal costUsd = ((p / 1000m) * spec.InputCostPer1kTokensUsd) +
                          ((c / 1000m) * spec.OutputCostPer1kTokensUsd);
        decimal roundedUsd = decimal.Round(costUsd, 6);
        decimal roundedNgn = decimal.Round(costUsd * effectiveRate, 4);

        return new CalculatedAiCost(
            spec.CanonicalModel,
            spec.Provider,
            spec.InputCostPer1kTokensUsd,
            spec.OutputCostPer1kTokensUsd,
            roundedUsd,
            effectiveRate,
            roundedNgn);
    }
}

public class AIToolExecution : BaseEntity
{
    public Guid AIRequestId { get; set; }
    public Guid UserId { get; set; }
    public Guid? OrganisationId { get; set; }
    public string ToolName { get; set; } = string.Empty; // e.g., get_rental_benchmark, get_property_summary
    public bool Authorised { get; set; }
    public string ExecutionOutcome { get; set; } = "Success";
}
