using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Lookups;
using OgaLandLord.Infrastructure.Secrets;

namespace OgaLandLord.Infrastructure.Services;

/// <summary>
/// Centralises payment mode resolution ("TEST" vs "LIVE"), strict credential validation,
/// and the mandatory 5-case LIVE -> TEST fallback matrix across Web, Android, and iOS.
/// Secret keys are resolved strictly on the server and NEVER exposed in DTOs or responses.
/// </summary>
public sealed class PaymentEnvironmentResolver
{
    private readonly IConfiguration _config;
    private readonly ISecretVaultService? _secretVault;

    public PaymentEnvironmentResolver(IConfiguration config, ISecretVaultService? secretVault = null)
    {
        _config = config;
        _secretVault = secretVault;
    }

    public sealed record ResolvedCredentialsBundle(
        ResolvedPaymentEnvironment PublicSummary,
        string? SelectedSecretKey,
        string? SelectedWebhookSecret,
        string? TestSecretKey,
        string? LiveSecretKey,
        string? TestWebhookSecret,
        string? LiveWebhookSecret);

    public static string NormalizeProviderName(string? rawProvider, string? defaultProvider = "Paystack")
    {
        string candidate = string.IsNullOrWhiteSpace(rawProvider)
            ? (string.IsNullOrWhiteSpace(defaultProvider) ? "Paystack" : defaultProvider.Trim())
            : rawProvider.Trim();

        if (string.Equals(candidate, "Paystack", StringComparison.OrdinalIgnoreCase))
            return "Paystack";
        if (string.Equals(candidate, "Flutterwave", StringComparison.OrdinalIgnoreCase))
            return "Flutterwave";

        throw new InvalidOperationException($"Unsupported payment provider '{rawProvider}'. Supported providers are Paystack and Flutterwave.");
    }

    public ResolvedCredentialsBundle Resolve(string? requestedProvider, PlatformRuntimeSettings? settings)
    {
        string provider = NormalizeProviderName(requestedProvider, settings?.ActivePaymentProvider);
        string appMode = settings?.IsLiveMode == true ? "LIVE" : "TEST";

        string? testSecret;
        string? liveSecret;
        string? testPublic;
        string? livePublic;
        string? testWebhook;
        string? liveWebhook;

        if (provider == "Paystack")
        {
            testSecret = SanitizePaystackTestSecret(ResolvePaystackTestSecretRaw(settings));
            liveSecret = SanitizePaystackLiveSecret(ResolvePaystackLiveSecretRaw(settings));
            testPublic = SanitizePaystackTestPublic(
                FirstNonEmpty(
                    settings?.PaystackTestPublicKey,
                    _config["Payments:PaystackTestPublicKey"],
                    Environment.GetEnvironmentVariable("PAYSTACK_TEST_PUBLIC_KEY")));
            livePublic = SanitizePaystackLivePublic(
                FirstNonEmpty(
                    settings?.PaystackLivePublicKey,
                    _config["Payments:PaystackLivePublicKey"],
                    Environment.GetEnvironmentVariable("PAYSTACK_LIVE_PUBLIC_KEY")));
            // Paystack signs webhooks with HMAC-SHA512 using the environment's secret key
            testWebhook = testSecret;
            liveWebhook = liveSecret;
        }
        else
        {
            testSecret = SanitizeFlutterwaveTestSecret(ResolveFlutterwaveTestSecretRaw(settings));
            liveSecret = SanitizeFlutterwaveLiveSecret(ResolveFlutterwaveLiveSecretRaw(settings));
            testPublic = SanitizeFlutterwaveTestPublic(
                FirstNonEmpty(
                    settings?.FlutterwaveTestPublicKey,
                    _config["Payments:FlutterwaveTestPublicKey"],
                    Environment.GetEnvironmentVariable("FLUTTERWAVE_TEST_PUBLIC_KEY")));
            livePublic = SanitizeFlutterwaveLivePublic(
                FirstNonEmpty(
                    settings?.FlutterwaveLivePublicKey,
                    _config["Payments:FlutterwaveLivePublicKey"],
                    Environment.GetEnvironmentVariable("FLUTTERWAVE_LIVE_PUBLIC_KEY")));
            testWebhook = ResolveFlutterwaveTestWebhookRaw(settings);
            liveWebhook = ResolveFlutterwaveLiveWebhookRaw(settings);
        }

        bool hasTest = !string.IsNullOrWhiteSpace(testSecret);
        bool hasLive = !string.IsNullOrWhiteSpace(liveSecret);
        bool hasTestWebhook = !string.IsNullOrWhiteSpace(testWebhook);
        bool hasLiveWebhook = !string.IsNullOrWhiteSpace(liveWebhook);

        // Enforce exact 5-row mandatory fallback table:
        // 1. TEST + Test Available -> Provider TEST checkout
        // 2. LIVE + Live Available -> Provider LIVE checkout
        // 3. LIVE + Live Missing + Test Available -> Provider TEST checkout (Fallback!)
        // 4. TEST + Test Missing -> Block checkout with configuration error
        // 5. LIVE + Live Missing + Test Missing -> Block checkout with configuration error
        if (appMode == "TEST")
        {
            if (hasTest)
            {
                var summary = new ResolvedPaymentEnvironment(
                    Provider: provider,
                    ApplicationMode: "TEST",
                    ActualProviderMode: "TEST",
                    CanProceed: true,
                    IsFallbackToTest: false,
                    FallbackReason: null,
                    ConfigurationError: null,
                    ResolvedPublicKey: testPublic,
                    HasTestCredentials: true,
                    HasLiveCredentials: hasLive,
                    HasTestWebhookSecret: hasTestWebhook,
                    HasLiveWebhookSecret: hasLiveWebhook);
                return new ResolvedCredentialsBundle(summary, testSecret, testWebhook, testSecret, liveSecret, testWebhook, liveWebhook);
            }

            var blockedTest = new ResolvedPaymentEnvironment(
                Provider: provider,
                ApplicationMode: "TEST",
                ActualProviderMode: "UNAVAILABLE",
                CanProceed: false,
                IsFallbackToTest: false,
                FallbackReason: null,
                ConfigurationError: $"{provider} TEST credentials are not configured. Please configure valid {provider} test API keys in Administrator Payment Configuration before initiating checkout.",
                ResolvedPublicKey: null,
                HasTestCredentials: false,
                HasLiveCredentials: hasLive,
                HasTestWebhookSecret: hasTestWebhook,
                HasLiveWebhookSecret: hasLiveWebhook);
            return new ResolvedCredentialsBundle(blockedTest, null, null, testSecret, liveSecret, testWebhook, liveWebhook);
        }

        // ApplicationMode == "LIVE"
        if (hasLive)
        {
            var liveSummary = new ResolvedPaymentEnvironment(
                Provider: provider,
                ApplicationMode: "LIVE",
                ActualProviderMode: "LIVE",
                CanProceed: true,
                IsFallbackToTest: false,
                FallbackReason: null,
                ConfigurationError: null,
                ResolvedPublicKey: livePublic,
                HasTestCredentials: hasTest,
                HasLiveCredentials: true,
                HasTestWebhookSecret: hasTestWebhook,
                HasLiveWebhookSecret: hasLiveWebhook);
            return new ResolvedCredentialsBundle(liveSummary, liveSecret, liveWebhook, testSecret, liveSecret, testWebhook, liveWebhook);
        }

        if (hasTest)
        {
            var fallbackSummary = new ResolvedPaymentEnvironment(
                Provider: provider,
                ApplicationMode: "LIVE",
                ActualProviderMode: "TEST",
                CanProceed: true,
                IsFallbackToTest: true,
                FallbackReason: "Live credentials not configured",
                ConfigurationError: null,
                ResolvedPublicKey: testPublic,
                HasTestCredentials: true,
                HasLiveCredentials: false,
                HasTestWebhookSecret: hasTestWebhook,
                HasLiveWebhookSecret: hasLiveWebhook);
            return new ResolvedCredentialsBundle(fallbackSummary, testSecret, testWebhook, testSecret, liveSecret, testWebhook, liveWebhook);
        }

        var blockedBoth = new ResolvedPaymentEnvironment(
            Provider: provider,
            ApplicationMode: "LIVE",
            ActualProviderMode: "UNAVAILABLE",
            CanProceed: false,
            IsFallbackToTest: false,
            FallbackReason: null,
            ConfigurationError: $"Neither LIVE nor TEST credentials are configured for {provider}. Checkout is safely blocked until valid {provider} API keys are configured.",
            ResolvedPublicKey: null,
            HasTestCredentials: false,
            HasLiveCredentials: false,
            HasTestWebhookSecret: hasTestWebhook,
            HasLiveWebhookSecret: hasLiveWebhook);
        return new ResolvedCredentialsBundle(blockedBoth, null, null, testSecret, liveSecret, testWebhook, liveWebhook);
    }

    private string? ResolveVaultOrDbValue(string? dbValOrRef, string defaultSecretId, string configKey, string? envVarName = null)
    {
        if (!string.IsNullOrWhiteSpace(dbValOrRef))
        {
            if (GoogleSecretManagerVaultService.IsVaultReference(dbValOrRef))
            {
                string secretId = GoogleSecretManagerVaultService.ExtractSecretIdFromReference(dbValOrRef) ?? defaultSecretId;
                var vaulted = _secretVault?.GetCachedOrConfiguredSecret(secretId, configKey);
                if (!string.IsNullOrWhiteSpace(vaulted))
                    return vaulted.Trim();
            }
            else
            {
                return dbValOrRef.Trim();
            }
        }

        var fromVault = _secretVault?.GetCachedOrConfiguredSecret(defaultSecretId, configKey);
        if (!string.IsNullOrWhiteSpace(fromVault) && !GoogleSecretManagerVaultService.IsVaultReference(fromVault))
            return fromVault.Trim();

        var fromConfig = _config[configKey];
        if (!string.IsNullOrWhiteSpace(fromConfig) && !GoogleSecretManagerVaultService.IsVaultReference(fromConfig))
            return fromConfig.Trim();

        if (!string.IsNullOrWhiteSpace(envVarName))
        {
            var fromEnv = Environment.GetEnvironmentVariable(envVarName);
            if (!string.IsNullOrWhiteSpace(fromEnv))
                return fromEnv.Trim();
        }

        return null;
    }

    private string? ResolvePaystackTestSecretRaw(PlatformRuntimeSettings? settings)
    {
        var primary = ResolveVaultOrDbValue(
            settings?.PaystackTestSecretKey,
            GoogleSecretCatalog.PaystackSecretKey,
            "Payments:PaystackSecretKey",
            "PAYSTACK_TEST_SECRET_KEY");
        if (!string.IsNullOrWhiteSpace(primary))
            return primary;

        var altCfg = _config["Payments:PaystackTestSecretKey"] ?? Environment.GetEnvironmentVariable("PAYSTACK_SECRET_KEY");
        return string.IsNullOrWhiteSpace(altCfg) ? null : altCfg.Trim();
    }

    private string? ResolvePaystackLiveSecretRaw(PlatformRuntimeSettings? settings)
    {
        var primary = ResolveVaultOrDbValue(
            settings?.PaystackLiveSecretKey,
            GoogleSecretCatalog.PaystackLiveSecretKey,
            "Payments:PaystackLiveSecretKey",
            "PAYSTACK_LIVE_SECRET_KEY");
        if (!string.IsNullOrWhiteSpace(primary))
            return primary;

        // Backward-compatibility: if someone placed an explicit sk_live_ key in PaystackSecretKey
        var legacy = _secretVault?.GetCachedOrConfiguredSecret(GoogleSecretCatalog.PaystackSecretKey, "Payments:PaystackSecretKey")
                     ?? _config["Payments:PaystackSecretKey"];
        if (!string.IsNullOrWhiteSpace(legacy) && legacy.Trim().StartsWith("sk_live_", StringComparison.OrdinalIgnoreCase))
            return legacy.Trim();

        return null;
    }

    private string? ResolveFlutterwaveTestSecretRaw(PlatformRuntimeSettings? settings)
    {
        var primary = ResolveVaultOrDbValue(
            settings?.FlutterwaveTestSecretKey,
            GoogleSecretCatalog.FlutterwaveSecretKey,
            "Payments:FlutterwaveSecretKey",
            "FLUTTERWAVE_TEST_SECRET_KEY");
        if (!string.IsNullOrWhiteSpace(primary))
            return primary;

        var altCfg = _config["Payments:FlutterwaveTestSecretKey"] ?? Environment.GetEnvironmentVariable("FLUTTERWAVE_SECRET_KEY");
        return string.IsNullOrWhiteSpace(altCfg) ? null : altCfg.Trim();
    }

    private string? ResolveFlutterwaveLiveSecretRaw(PlatformRuntimeSettings? settings)
    {
        return ResolveVaultOrDbValue(
            settings?.FlutterwaveLiveSecretKey,
            GoogleSecretCatalog.FlutterwaveLiveSecretKey,
            "Payments:FlutterwaveLiveSecretKey",
            "FLUTTERWAVE_LIVE_SECRET_KEY");
    }

    private string? ResolveFlutterwaveTestWebhookRaw(PlatformRuntimeSettings? settings)
    {
        return ResolveVaultOrDbValue(
            settings?.FlutterwaveTestWebhookHash,
            GoogleSecretCatalog.FlutterwaveWebhookHash,
            "Payments:FlutterwaveWebhookSecretHash",
            "FLUTTERWAVE_TEST_WEBHOOK_HASH");
    }

    private string? ResolveFlutterwaveLiveWebhookRaw(PlatformRuntimeSettings? settings)
    {
        return ResolveVaultOrDbValue(
            settings?.FlutterwaveLiveWebhookHash,
            GoogleSecretCatalog.FlutterwaveLiveWebhookHash,
            "Payments:FlutterwaveLiveWebhookHash",
            "FLUTTERWAVE_LIVE_WEBHOOK_HASH");
    }

    // Strict official provider prefix & cross-environment guards:
    // - Rejects legacy dummy placeholders (e.g. "ogl_paystack_secret_2026")
    // - NEVER allows a LIVE key in a TEST slot or a TEST key in a LIVE slot.
    private static string? SanitizePaystackTestSecret(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        return trimmed.StartsWith("sk_test_", StringComparison.OrdinalIgnoreCase) && trimmed.Length >= 14
            ? trimmed
            : null;
    }

    private static string? SanitizePaystackLiveSecret(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        return trimmed.StartsWith("sk_live_", StringComparison.OrdinalIgnoreCase) && trimmed.Length >= 14
            ? trimmed
            : null;
    }

    private static string? SanitizePaystackTestPublic(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        return trimmed.StartsWith("pk_test_", StringComparison.OrdinalIgnoreCase) ? trimmed : null;
    }

    private static string? SanitizePaystackLivePublic(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        return trimmed.StartsWith("pk_live_", StringComparison.OrdinalIgnoreCase) ? trimmed : null;
    }

    private static string? SanitizeFlutterwaveTestSecret(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        bool validPrefix = trimmed.StartsWith("FLWSECK_TEST", StringComparison.OrdinalIgnoreCase) ||
                           (trimmed.StartsWith("FLWSECK-", StringComparison.OrdinalIgnoreCase) &&
                            trimmed.Contains("TEST", StringComparison.OrdinalIgnoreCase));
        return validPrefix && trimmed.Length >= 14 ? trimmed : null;
    }

    private static string? SanitizeFlutterwaveLiveSecret(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        bool validPrefix = trimmed.StartsWith("FLWSECK-", StringComparison.OrdinalIgnoreCase) &&
                           !trimmed.Contains("TEST", StringComparison.OrdinalIgnoreCase);
        return validPrefix && trimmed.Length >= 14 ? trimmed : null;
    }

    private static string? SanitizeFlutterwaveTestPublic(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        if (trimmed.StartsWith("FLWPUBK-", StringComparison.OrdinalIgnoreCase) &&
            !trimmed.Contains("TEST", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        return trimmed;
    }

    private static string? SanitizeFlutterwaveLivePublic(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string trimmed = raw.Trim();
        if (trimmed.StartsWith("FLWPUBK_TEST", StringComparison.OrdinalIgnoreCase) ||
            trimmed.Contains("_TEST-", StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        return trimmed;
    }

    private static string? FirstNonEmpty(params string?[] candidates) =>
        candidates.FirstOrDefault(c => !string.IsNullOrWhiteSpace(c))?.Trim();
}

/// <summary>
/// Official Paystack Hosted Checkout &amp; Server-Side Verification Provider (TEST &amp; LIVE).
/// </summary>
public sealed class PaystackPaymentProvider : IPaymentProvider
{
    private const string InitializeEndpoint = "https://api.paystack.co/transaction/initialize";
    private const string VerifyBaseEndpoint = "https://api.paystack.co/transaction/verify/";

    private readonly HttpClient _http;

    public string ProviderName => "Paystack";

    public PaystackPaymentProvider(HttpClient http)
    {
        _http = http;
    }

    public async Task<GatewayCheckoutSession> CreateHostedCheckoutSessionAsync(
        string email,
        string? customerName,
        decimal amountNgn,
        string currency,
        string reference,
        PaymentPurpose purpose,
        string callbackUrl,
        string applicationMode,
        string actualProviderMode,
        bool isFallbackToTest,
        string? fallbackReason,
        string secretKey,
        string? publicKey,
        Guid? paymentId = null,
        Guid? payerUserId = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(secretKey))
            throw new InvalidOperationException($"Paystack {actualProviderMode} secret key is not configured.");

        if (actualProviderMode == "LIVE" && secretKey.StartsWith("sk_test_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Security violation blocked: cannot use Paystack TEST credentials for a LIVE checkout.");
        if (actualProviderMode == "TEST" && secretKey.StartsWith("sk_live_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Security violation blocked: cannot use Paystack LIVE credentials for a TEST checkout.");

        long amountKobo = (long)decimal.Round(amountNgn * 100m, 0);
        using var reqMsg = new HttpRequestMessage(HttpMethod.Post, InitializeEndpoint);
        reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secretKey.Trim());
        reqMsg.Content = new StringContent(JsonSerializer.Serialize(new
        {
            email,
            amount = amountKobo,
            currency = string.IsNullOrWhiteSpace(currency) ? "NGN" : currency.ToUpperInvariant(),
            reference,
            callback_url = callbackUrl,
            metadata = new
            {
                payment_id = paymentId?.ToString(),
                payer_user_id = payerUserId?.ToString(),
                purpose = purpose.ToString(),
                application_mode = applicationMode,
                actual_provider_mode = actualProviderMode,
                customer_name = customerName
            }
        }), Encoding.UTF8, "application/json");

        HttpResponseMessage resp;
        string body;
        try
        {
            resp = await _http.SendAsync(reqMsg, ct);
            body = await resp.Content.ReadAsStringAsync(ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            throw new InvalidOperationException($"Unable to reach Paystack checkout service right now ({ex.Message}). Please retry shortly.");
        }

        using (resp)
        {
            if (!resp.IsSuccessStatusCode)
            {
                string detail = TryExtractProviderError(body) ?? $"HTTP {(int)resp.StatusCode}";
                throw new InvalidOperationException($"Paystack {actualProviderMode} hosted checkout initialization failed: {detail}");
            }

            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("data", out var dataEl))
                throw new InvalidOperationException("Paystack response did not include checkout session data.");

            string authUrl = dataEl.TryGetProperty("authorization_url", out var urlEl)
                ? urlEl.GetString() ?? string.Empty
                : string.Empty;

            ValidateGenuineProviderCheckoutUrl(authUrl, "Paystack", "paystack.com", "paystack.co");
            string? accessCode = dataEl.TryGetProperty("access_code", out var ac) ? ac.GetString() : null;

            return new GatewayCheckoutSession(
                Provider: "Paystack",
                PaymentReference: reference,
                AuthorizationUrl: authUrl,
                Amount: decimal.Round(amountNgn, 2),
                Currency: string.IsNullOrWhiteSpace(currency) ? "NGN" : currency.ToUpperInvariant(),
                IsLiveMode: string.Equals(actualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase),
                PublicKey: publicKey,
                AccessCode: accessCode,
                ApplicationMode: applicationMode,
                ActualProviderMode: actualProviderMode,
                IsFallbackToTest: isFallbackToTest,
                FallbackReason: fallbackReason);
        }
    }

    public async Task<ProviderVerificationResult> VerifyTransactionAsync(
        string reference,
        string expectedActualMode,
        string secretKey,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(secretKey))
            throw new InvalidOperationException($"Paystack {expectedActualMode} secret key is not configured for verification.");

        if (expectedActualMode == "LIVE" && secretKey.StartsWith("sk_test_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Security violation blocked: cannot verify a LIVE transaction with Paystack TEST credentials.");
        if (expectedActualMode == "TEST" && secretKey.StartsWith("sk_live_", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Security violation blocked: cannot verify a TEST transaction with Paystack LIVE credentials.");

        using var reqMsg = new HttpRequestMessage(HttpMethod.Get, $"{VerifyBaseEndpoint}{Uri.EscapeDataString(reference)}");
        reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secretKey.Trim());

        HttpResponseMessage resp;
        string body;
        try
        {
            resp = await _http.SendAsync(reqMsg, ct);
            body = await resp.Content.ReadAsStringAsync(ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return new ProviderVerificationResult("Unavailable", 0m, "NGN", string.Empty, expectedActualMode, $"Paystack verification temporarily unavailable: {ex.Message}");
        }

        using (resp)
        {
            if (resp.StatusCode == HttpStatusCode.NotFound || resp.StatusCode == HttpStatusCode.BadRequest)
            {
                return new ProviderVerificationResult("Pending", 0m, "NGN", string.Empty, expectedActualMode, TryExtractProviderError(body) ?? "Transaction has not been completed on Paystack yet.");
            }

            if ((int)resp.StatusCode >= 500 || resp.StatusCode == HttpStatusCode.RequestTimeout || resp.StatusCode == HttpStatusCode.TooManyRequests)
            {
                return new ProviderVerificationResult("Unavailable", 0m, "NGN", string.Empty, expectedActualMode, $"Paystack returned HTTP {(int)resp.StatusCode}.");
            }

            if (!resp.IsSuccessStatusCode)
            {
                return new ProviderVerificationResult("Failed", 0m, "NGN", string.Empty, expectedActualMode, TryExtractProviderError(body) ?? $"HTTP {(int)resp.StatusCode}");
            }

            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            bool apiOk = root.TryGetProperty("status", out var st) && st.ValueKind == JsonValueKind.True &&
                         root.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Object;
            if (!apiOk)
            {
                return new ProviderVerificationResult("Pending", 0m, "NGN", string.Empty, expectedActualMode, TryExtractProviderError(body));
            }

            var d = root.GetProperty("data");
            string txStatus = d.TryGetProperty("status", out var txSt) ? (txSt.GetString() ?? "").Trim().ToLowerInvariant() : "";
            string? reportedRef = d.TryGetProperty("reference", out var rEl) ? rEl.GetString() : reference;
            if (!string.IsNullOrWhiteSpace(reportedRef) && !string.Equals(reportedRef, reference, StringComparison.Ordinal))
            {
                return new ProviderVerificationResult("Failed", 0m, "NGN", string.Empty, expectedActualMode, "Paystack transaction reference mismatch.");
            }

            decimal amt = d.TryGetProperty("amount", out var amtEl) && amtEl.TryGetDecimal(out decimal rawKobo)
                ? decimal.Round(rawKobo / 100m, 2)
                : 0m;
            string cur = d.TryGetProperty("currency", out var cEl) ? (cEl.GetString() ?? "NGN") : "NGN";
            string pTxId = d.TryGetProperty("id", out var idEl) ? idEl.ToString() : reference;
            string domain = d.TryGetProperty("domain", out var domEl) ? (domEl.GetString() ?? "").Trim().ToLowerInvariant() : "";
            string reportedEnv = domain == "live"
                ? "LIVE"
                : domain == "test"
                    ? "TEST"
                    : expectedActualMode;

            // Never allow a Paystack "test" domain transaction to be treated as LIVE
            if (expectedActualMode == "LIVE" && reportedEnv == "TEST")
            {
                return new ProviderVerificationResult("Failed", amt, cur, pTxId, "TEST", "Paystack reported a TEST domain transaction against a LIVE payment expectation.");
            }

            string gatewayMsg = d.TryGetProperty("gateway_response", out var gwResp) ? gwResp.GetString() ?? txStatus : txStatus;

            string mappedState = txStatus switch
            {
                "success" => "Succeeded",
                "failed" or "reversed" => "Failed",
                "abandoned" => "Abandoned",
                "cancelled" => "Cancelled",
                _ => "Pending"
            };

            return new ProviderVerificationResult(mappedState, amt, cur, pTxId, reportedEnv, gatewayMsg);
        }
    }

    public bool VerifyWebhookSignature(string rawBody, string? signatureHeader, string webhookSecretOrKey)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader) || string.IsNullOrWhiteSpace(webhookSecretOrKey))
            return false;

        using var hmac = new HMACSHA512(Encoding.UTF8.GetBytes(webhookSecretOrKey.Trim()));
        string computed = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(rawBody))).ToLowerInvariant();
        string candidate = signatureHeader.Trim().ToLowerInvariant();
        byte[] computedBytes = Encoding.ASCII.GetBytes(computed);
        byte[] candidateBytes = Encoding.ASCII.GetBytes(candidate);
        return computedBytes.Length == candidateBytes.Length &&
               CryptographicOperations.FixedTimeEquals(computedBytes, candidateBytes);
    }

    internal static void ValidateGenuineProviderCheckoutUrl(string url, string providerLabel, params string[] allowedDomainSuffixes)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException($"{providerLabel} did not return a valid HTTPS hosted checkout URL.");
        }

        string host = uri.Host.ToLowerInvariant();
        bool domainOk = allowedDomainSuffixes.Any(suffix =>
            string.Equals(host, suffix, StringComparison.OrdinalIgnoreCase) ||
            host.EndsWith($".{suffix}", StringComparison.OrdinalIgnoreCase));

        if (!domainOk)
        {
            throw new InvalidOperationException($"{providerLabel} returned an untrusted checkout host '{uri.Host}'.");
        }
    }

    internal static string? TryExtractProviderError(string? body)
    {
        if (string.IsNullOrWhiteSpace(body)) return null;
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("message", out var msg) && !string.IsNullOrWhiteSpace(msg.GetString()))
                return msg.GetString();
        }
        catch
        {
            // Ignore non-JSON body
        }
        return null;
    }
}

/// <summary>
/// Official Flutterwave v3 Standard Hosted Checkout &amp; Server-Side Verification Provider (TEST &amp; LIVE).
/// </summary>
public sealed class FlutterwavePaymentProvider : IPaymentProvider
{
    private const string CreatePaymentEndpoint = "https://api.flutterwave.com/v3/payments";
    private const string VerifyByReferenceEndpoint = "https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=";

    private readonly HttpClient _http;

    public string ProviderName => "Flutterwave";

    public FlutterwavePaymentProvider(HttpClient http)
    {
        _http = http;
    }

    public async Task<GatewayCheckoutSession> CreateHostedCheckoutSessionAsync(
        string email,
        string? customerName,
        decimal amountNgn,
        string currency,
        string reference,
        PaymentPurpose purpose,
        string callbackUrl,
        string applicationMode,
        string actualProviderMode,
        bool isFallbackToTest,
        string? fallbackReason,
        string secretKey,
        string? publicKey,
        Guid? paymentId = null,
        Guid? payerUserId = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(secretKey))
            throw new InvalidOperationException($"Flutterwave {actualProviderMode} secret key is not configured.");

        if (actualProviderMode == "LIVE" &&
            (secretKey.StartsWith("FLWSECK_TEST", StringComparison.OrdinalIgnoreCase) || secretKey.Contains("_TEST-", StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException("Security violation blocked: cannot use Flutterwave TEST credentials for a LIVE checkout.");
        }
        if (actualProviderMode == "TEST" &&
            secretKey.StartsWith("FLWSECK-", StringComparison.OrdinalIgnoreCase) &&
            !secretKey.Contains("TEST", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Security violation blocked: cannot use Flutterwave LIVE credentials for a TEST checkout.");
        }

        string purposeTitle = purpose == PaymentPurpose.LandlordSubscription
            ? "OgaLandLord Landlord SaaS Subscription"
            : "OgaLandLord Tenant Pay-As-You-Go AI Credits";

        using var reqMsg = new HttpRequestMessage(HttpMethod.Post, CreatePaymentEndpoint);
        reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secretKey.Trim());
        reqMsg.Content = new StringContent(JsonSerializer.Serialize(new
        {
            tx_ref = reference,
            amount = decimal.Round(amountNgn, 2),
            currency = string.IsNullOrWhiteSpace(currency) ? "NGN" : currency.ToUpperInvariant(),
            redirect_url = callbackUrl,
            customer = new
            {
                email,
                name = string.IsNullOrWhiteSpace(customerName) ? email : customerName
            },
            meta = new
            {
                payment_id = paymentId?.ToString(),
                payer_user_id = payerUserId?.ToString(),
                purpose = purpose.ToString(),
                application_mode = applicationMode,
                actual_provider_mode = actualProviderMode
            },
            customizations = new
            {
                title = "OgaLandLord",
                description = purposeTitle
            }
        }), Encoding.UTF8, "application/json");

        HttpResponseMessage resp;
        string body;
        try
        {
            resp = await _http.SendAsync(reqMsg, ct);
            body = await resp.Content.ReadAsStringAsync(ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            throw new InvalidOperationException($"Unable to reach Flutterwave checkout service right now ({ex.Message}). Please retry shortly.");
        }

        using (resp)
        {
            if (!resp.IsSuccessStatusCode)
            {
                string detail = PaystackPaymentProvider.TryExtractProviderError(body) ?? $"HTTP {(int)resp.StatusCode}";
                throw new InvalidOperationException($"Flutterwave {actualProviderMode} hosted checkout initialization failed: {detail}");
            }

            using var doc = JsonDocument.Parse(body);
            if (!doc.RootElement.TryGetProperty("data", out var dataEl) ||
                !dataEl.TryGetProperty("link", out var linkEl))
            {
                throw new InvalidOperationException("Flutterwave response did not include a hosted checkout URL.");
            }

            string link = linkEl.GetString() ?? string.Empty;
            PaystackPaymentProvider.ValidateGenuineProviderCheckoutUrl(link, "Flutterwave", "flutterwave.com", "ravepay.co");

            return new GatewayCheckoutSession(
                Provider: "Flutterwave",
                PaymentReference: reference,
                AuthorizationUrl: link,
                Amount: decimal.Round(amountNgn, 2),
                Currency: string.IsNullOrWhiteSpace(currency) ? "NGN" : currency.ToUpperInvariant(),
                IsLiveMode: string.Equals(actualProviderMode, "LIVE", StringComparison.OrdinalIgnoreCase),
                PublicKey: publicKey,
                AccessCode: null,
                ApplicationMode: applicationMode,
                ActualProviderMode: actualProviderMode,
                IsFallbackToTest: isFallbackToTest,
                FallbackReason: fallbackReason);
        }
    }

    public async Task<ProviderVerificationResult> VerifyTransactionAsync(
        string reference,
        string expectedActualMode,
        string secretKey,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(secretKey))
            throw new InvalidOperationException($"Flutterwave {expectedActualMode} secret key is not configured for verification.");

        if (expectedActualMode == "LIVE" &&
            (secretKey.StartsWith("FLWSECK_TEST", StringComparison.OrdinalIgnoreCase) || secretKey.Contains("_TEST-", StringComparison.OrdinalIgnoreCase)))
        {
            throw new InvalidOperationException("Security violation blocked: cannot verify a LIVE transaction with Flutterwave TEST credentials.");
        }
        if (expectedActualMode == "TEST" &&
            secretKey.StartsWith("FLWSECK-", StringComparison.OrdinalIgnoreCase) &&
            !secretKey.Contains("TEST", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Security violation blocked: cannot verify a TEST transaction with Flutterwave LIVE credentials.");
        }

        using var reqMsg = new HttpRequestMessage(HttpMethod.Get, $"{VerifyByReferenceEndpoint}{Uri.EscapeDataString(reference)}");
        reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secretKey.Trim());

        HttpResponseMessage resp;
        string body;
        try
        {
            resp = await _http.SendAsync(reqMsg, ct);
            body = await resp.Content.ReadAsStringAsync(ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            return new ProviderVerificationResult("Unavailable", 0m, "NGN", string.Empty, expectedActualMode, $"Flutterwave verification temporarily unavailable: {ex.Message}");
        }

        using (resp)
        {
            if (resp.StatusCode == HttpStatusCode.NotFound || resp.StatusCode == HttpStatusCode.BadRequest)
            {
                return new ProviderVerificationResult("Pending", 0m, "NGN", string.Empty, expectedActualMode, PaystackPaymentProvider.TryExtractProviderError(body) ?? "Transaction has not been completed on Flutterwave yet.");
            }

            if ((int)resp.StatusCode >= 500 || resp.StatusCode == HttpStatusCode.RequestTimeout || resp.StatusCode == HttpStatusCode.TooManyRequests)
            {
                return new ProviderVerificationResult("Unavailable", 0m, "NGN", string.Empty, expectedActualMode, $"Flutterwave returned HTTP {(int)resp.StatusCode}.");
            }

            if (!resp.IsSuccessStatusCode)
            {
                return new ProviderVerificationResult("Failed", 0m, "NGN", string.Empty, expectedActualMode, PaystackPaymentProvider.TryExtractProviderError(body) ?? $"HTTP {(int)resp.StatusCode}");
            }

            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            bool apiOk = root.TryGetProperty("status", out var st) &&
                         string.Equals(st.GetString(), "success", StringComparison.OrdinalIgnoreCase) &&
                         root.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Object;
            if (!apiOk)
            {
                return new ProviderVerificationResult("Pending", 0m, "NGN", string.Empty, expectedActualMode, PaystackPaymentProvider.TryExtractProviderError(body));
            }

            var d = root.GetProperty("data");
            string? txRef = d.TryGetProperty("tx_ref", out var refEl) ? refEl.GetString() : reference;
            if (!string.IsNullOrWhiteSpace(txRef) && !string.Equals(txRef, reference, StringComparison.Ordinal))
            {
                return new ProviderVerificationResult("Failed", 0m, "NGN", string.Empty, expectedActualMode, "Flutterwave transaction reference mismatch.");
            }

            string txStatus = d.TryGetProperty("status", out var txSt) ? (txSt.GetString() ?? "").Trim().ToLowerInvariant() : "";
            decimal amt = d.TryGetProperty("amount", out var amtEl) && amtEl.TryGetDecimal(out decimal rawAmt)
                ? decimal.Round(rawAmt, 2)
                : 0m;
            string cur = d.TryGetProperty("currency", out var cEl) ? (cEl.GetString() ?? "NGN") : "NGN";
            string pTxId = d.TryGetProperty("id", out var idEl) ? idEl.ToString() : reference;
            string gwMsg = d.TryGetProperty("processor_response", out var prEl) ? prEl.GetString() ?? txStatus : txStatus;

            string mappedState = txStatus switch
            {
                "successful" or "completed" => "Succeeded",
                "failed" => "Failed",
                "cancelled" => "Cancelled",
                "abandoned" => "Abandoned",
                _ => "Pending"
            };

            return new ProviderVerificationResult(mappedState, amt, cur, pTxId, expectedActualMode, gwMsg);
        }
    }

    public bool VerifyWebhookSignature(string rawBody, string? signatureHeader, string webhookSecretOrKey)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader) || string.IsNullOrWhiteSpace(webhookSecretOrKey))
            return false;

        byte[] headerBytes = Encoding.UTF8.GetBytes(signatureHeader.Trim());
        byte[] secretBytes = Encoding.UTF8.GetBytes(webhookSecretOrKey.Trim());
        return headerBytes.Length == secretBytes.Length &&
               CryptographicOperations.FixedTimeEquals(headerBytes, secretBytes);
    }
}
