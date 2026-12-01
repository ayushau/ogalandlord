using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Google.Apis.Auth.OAuth2;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;

namespace OgaLandLord.Infrastructure.Secrets;

public sealed class GoogleSecretManagerOptions
{
    public const string SectionName = "GoogleSecretManager";

    public bool Enabled { get; set; } = true;
    public string ProjectId { get; set; } = "oga-landlord-515908";
    public string ServiceAccountKeyPath { get; set; } = "Credentials/gcp-service-account.json";
    public bool AutoSyncLocalSecretsOnStartup { get; set; } = true;
    public int CacheTtlSeconds { get; set; } = 300;
}

public sealed record CanonicalSecretDescriptor(
    string SecretId,
    string ConfigKey,
    string Category,
    string Description,
    bool RequiredInProduction);

public static class GoogleSecretCatalog
{
    public const string PostgresConnection = "ogl-postgres-connection";
    public const string RedisConnection = "ogl-redis-connection";
    public const string RabbitMqUsername = "ogl-rabbitmq-username";
    public const string RabbitMqPassword = "ogl-rabbitmq-password";
    public const string JwtSecretKey = "ogl-jwt-secret-key";
    public const string ShareSigningKey = "ogl-share-signing-key";
    public const string SmtpUsername = "ogl-smtp-username";
    public const string SmtpPassword = "ogl-smtp-password";
    public const string OpenAiApiKey = "ogl-openai-api-key";
    public const string PaystackSecretKey = "ogl-paystack-secret-key";
    public const string PaystackLiveSecretKey = "ogl-paystack-live-secret-key";
    public const string FlutterwaveSecretKey = "ogl-flutterwave-secret-key";
    public const string FlutterwaveLiveSecretKey = "ogl-flutterwave-live-secret-key";
    public const string FlutterwaveWebhookHash = "ogl-flutterwave-webhook-hash";
    public const string FlutterwaveLiveWebhookHash = "ogl-flutterwave-live-webhook-hash";
    public const string TermiiApiKey = "ogl-termii-api-key";
    public const string ExpoAccessToken = "ogl-expo-access-token";

    public static readonly IReadOnlyList<CanonicalSecretDescriptor> All =
    [
        new(PostgresConnection, "ConnectionStrings:Postgres", "Database", "Primary PostgreSQL connection string", RequiredInProduction: true),
        new(RedisConnection, "ConnectionStrings:Redis", "Cache", "Redis distributed cache connection string", RequiredInProduction: false),
        new(RabbitMqUsername, "RabbitMq:Username", "Messaging", "RabbitMQ broker username", RequiredInProduction: false),
        new(RabbitMqPassword, "RabbitMq:Password", "Messaging", "RabbitMQ broker password", RequiredInProduction: false),
        new(JwtSecretKey, "Jwt:SecretKey", "Security", "JWT HMAC-SHA256 signing key (>= 32 characters)", RequiredInProduction: true),
        new(ShareSigningKey, "Security:ShareSigningKey", "Security", "Tenancy agreement & invitation HMAC signing secret", RequiredInProduction: true),
        new(SmtpUsername, "MailSettings:Credentials:Username", "Email", "Outbound SMTP / AWS SES username", RequiredInProduction: false),
        new(SmtpPassword, "MailSettings:Credentials:Password", "Email", "Outbound SMTP / AWS SES password", RequiredInProduction: false),
        new(OpenAiApiKey, "OpenAI:ApiKey", "AI", "OpenAI API secret key for Grounded AI & live web search", RequiredInProduction: false),
        new(PaystackSecretKey, "Payments:PaystackSecretKey", "Payments", "Paystack default/sandbox secret key", RequiredInProduction: false),
        new(PaystackLiveSecretKey, "Payments:PaystackLiveSecretKey", "Live Payments", "Paystack production live secret key (sk_live_...)", RequiredInProduction: false),
        new(FlutterwaveSecretKey, "Payments:FlutterwaveSecretKey", "Payments", "Flutterwave default/sandbox secret key", RequiredInProduction: false),
        new(FlutterwaveLiveSecretKey, "Payments:FlutterwaveLiveSecretKey", "Live Payments", "Flutterwave production live secret key (FLWSECK-...)", RequiredInProduction: false),
        new(FlutterwaveWebhookHash, "Payments:FlutterwaveWebhookSecretHash", "Payments", "Flutterwave default webhook verification hash", RequiredInProduction: false),
        new(FlutterwaveLiveWebhookHash, "Payments:FlutterwaveLiveWebhookHash", "Live Payments", "Flutterwave production live webhook verification hash", RequiredInProduction: false),
        new(TermiiApiKey, "Notifications:Termii:ApiKey", "Notifications", "Termii SMS API key (Nigerian SMS delivery)", RequiredInProduction: false),
        new(ExpoAccessToken, "Notifications:Expo:AccessToken", "Notifications", "Expo push service access token (enhanced push security)", RequiredInProduction: false)
    ];

    public static readonly IReadOnlyDictionary<string, CanonicalSecretDescriptor> BySecretId =
        All.ToDictionary(x => x.SecretId, StringComparer.OrdinalIgnoreCase);

    public static readonly IReadOnlyDictionary<string, CanonicalSecretDescriptor> ByConfigKey =
        All.ToDictionary(x => x.ConfigKey, StringComparer.OrdinalIgnoreCase);
}

public interface IGoogleSecretTokenProvider
{
    string? ServiceAccountEmail { get; }
    Task<string?> TryGetAccessTokenAsync(CancellationToken ct = default);
}

public sealed class DefaultGoogleCredentialTokenProvider : IGoogleSecretTokenProvider
{
    private readonly string? _resolvedKeyFilePath;
    private GoogleCredential? _cachedCredential;

    public string? ServiceAccountEmail { get; }

    public DefaultGoogleCredentialTokenProvider(IConfiguration configuration)
    {
        _resolvedKeyFilePath = ResolveCredentialFilePath(configuration);
        if (!string.IsNullOrWhiteSpace(_resolvedKeyFilePath) && File.Exists(_resolvedKeyFilePath))
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(_resolvedKeyFilePath));
                if (doc.RootElement.TryGetProperty("client_email", out var ce))
                    ServiceAccountEmail = ce.GetString();
            }
            catch
            {
                // Ignore metadata extraction errors
            }
        }
    }

    public static string? ResolveCredentialFilePath(IConfiguration configuration)
    {
        string? envCred = Environment.GetEnvironmentVariable("GOOGLE_APPLICATION_CREDENTIALS");
        if (!string.IsNullOrWhiteSpace(envCred) && File.Exists(envCred))
            return envCred;

        string configured = configuration["GoogleSecretManager:ServiceAccountKeyPath"]
                            ?? configuration["GoogleCloudStorage:ServiceAccountKeyPath"]
                            ?? "Credentials/gcp-service-account.json";

        if (Path.IsPathRooted(configured) && File.Exists(configured))
            return configured;

        string[] candidates =
        [
            Path.Combine(AppContext.BaseDirectory, configured),
            Path.Combine(Directory.GetCurrentDirectory(), configured),
            Path.Combine(Directory.GetCurrentDirectory(), "..", "OgaLandLord.Infrastructure", configured),
            Path.Combine(Directory.GetCurrentDirectory(), "backend", "OgaLandLord.Infrastructure", configured),
            Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "OgaLandLord.Infrastructure", configured))
        ];

        return candidates.FirstOrDefault(File.Exists);
    }

    public async Task<string?> TryGetAccessTokenAsync(CancellationToken ct = default)
    {
        try
        {
            if (_cachedCredential is null)
            {
                if (!string.IsNullOrWhiteSpace(_resolvedKeyFilePath) && File.Exists(_resolvedKeyFilePath))
                {
#pragma warning disable CS0618
                    _cachedCredential = GoogleCredential.FromFile(_resolvedKeyFilePath)
                        .CreateScoped("https://www.googleapis.com/auth/cloud-platform");
#pragma warning restore CS0618
                }
                else
                {
                    _cachedCredential = (await GoogleCredential.GetApplicationDefaultAsync(ct))
                        .CreateScoped("https://www.googleapis.com/auth/cloud-platform");
                }
            }

            return await _cachedCredential.UnderlyingCredential.GetAccessTokenForRequestAsync(cancellationToken: ct);
        }
        catch
        {
            return null;
        }
    }
}

public sealed record SecretAccessOutcome(
    bool Found,
    bool PermissionDenied,
    string? Value,
    string? VersionName,
    string? ErrorMessage);

public sealed class GoogleSecretManagerClient
{
    private const string BaseApiUrl = "https://secretmanager.googleapis.com/v1";

    private readonly HttpClient _http;
    private readonly IGoogleSecretTokenProvider _tokenProvider;
    private readonly string _projectId;

    public string ProjectId => _projectId;
    public string? ServiceAccountEmail => _tokenProvider.ServiceAccountEmail;

    public GoogleSecretManagerClient(
        HttpClient http,
        IConfiguration configuration,
        IGoogleSecretTokenProvider? tokenProvider = null)
    {
        _http = http;
        _projectId = ResolveProjectId(configuration);
        _tokenProvider = tokenProvider ?? new DefaultGoogleCredentialTokenProvider(configuration);
    }

    public static string ResolveProjectId(IConfiguration configuration)
    {
        string? configured = configuration["GoogleSecretManager:ProjectId"]
                             ?? configuration["GoogleCloudStorage:ProjectId"];
        if (!string.IsNullOrWhiteSpace(configured))
            return configured.Trim();

        string? keyPath = DefaultGoogleCredentialTokenProvider.ResolveCredentialFilePath(configuration);
        if (!string.IsNullOrWhiteSpace(keyPath) && File.Exists(keyPath))
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(keyPath));
                if (doc.RootElement.TryGetProperty("project_id", out var pid) && !string.IsNullOrWhiteSpace(pid.GetString()))
                    return pid.GetString()!;
            }
            catch
            {
                // Fall back to default
            }
        }

        return "oga-landlord-515908";
    }

    public async Task<(bool Ok, bool PermissionDenied, HashSet<string> SecretIds, string? ErrorMessage)> ListSecretIdsAsync(CancellationToken ct = default)
    {
        var result = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string? token = await _tokenProvider.TryGetAccessTokenAsync(ct);
        if (string.IsNullOrWhiteSpace(token))
            return (false, false, result, "No Google Cloud credential (ADC or service account JSON) is available.");

        string? pageToken = null;
        do
        {
            string url = $"{BaseApiUrl}/projects/{Uri.EscapeDataString(_projectId)}/secrets?pageSize=200" +
                         (string.IsNullOrWhiteSpace(pageToken) ? string.Empty : $"&pageToken={Uri.EscapeDataString(pageToken)}");

            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            using var resp = await _http.SendAsync(req, ct);
            string body = await resp.Content.ReadAsStringAsync(ct);

            if (resp.StatusCode == HttpStatusCode.Forbidden)
                return (false, true, result, ExtractGoogleApiError(body, resp.StatusCode));

            if (!resp.IsSuccessStatusCode)
                return (false, false, result, ExtractGoogleApiError(body, resp.StatusCode));

            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
            if (doc.RootElement.TryGetProperty("secrets", out var arr) && arr.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in arr.EnumerateArray())
                {
                    if (item.TryGetProperty("name", out var nEl))
                    {
                        string? fullName = nEl.GetString();
                        if (!string.IsNullOrWhiteSpace(fullName))
                            result.Add(fullName.Split('/').Last());
                    }
                }
            }

            pageToken = doc.RootElement.TryGetProperty("nextPageToken", out var nextEl) ? nextEl.GetString() : null;
        } while (!string.IsNullOrWhiteSpace(pageToken));

        return (true, false, result, null);
    }

    public async Task<SecretAccessOutcome> AccessLatestSecretAsync(string secretId, CancellationToken ct = default)
    {
        string? token = await _tokenProvider.TryGetAccessTokenAsync(ct);
        if (string.IsNullOrWhiteSpace(token))
            return new SecretAccessOutcome(false, false, null, null, "No Google Cloud credential available.");

        string url = $"{BaseApiUrl}/projects/{Uri.EscapeDataString(_projectId)}/secrets/{Uri.EscapeDataString(secretId)}/versions/latest:access";
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        using var resp = await _http.SendAsync(req, ct);
        string body = await resp.Content.ReadAsStringAsync(ct);

        if (resp.StatusCode == HttpStatusCode.NotFound)
            return new SecretAccessOutcome(false, false, null, null, null);

        if (resp.StatusCode == HttpStatusCode.Forbidden)
            return new SecretAccessOutcome(false, true, null, null, ExtractGoogleApiError(body, resp.StatusCode));

        if (!resp.IsSuccessStatusCode)
            return new SecretAccessOutcome(false, false, null, null, ExtractGoogleApiError(body, resp.StatusCode));

        using var doc = JsonDocument.Parse(body);
        string? versionName = doc.RootElement.TryGetProperty("name", out var vEl) ? vEl.GetString() : null;
        if (!doc.RootElement.TryGetProperty("payload", out var payloadEl) ||
            !payloadEl.TryGetProperty("data", out var dataEl))
        {
            return new SecretAccessOutcome(false, false, null, versionName, "Secret payload was empty.");
        }

        string b64 = dataEl.GetString() ?? string.Empty;
        byte[] rawBytes = DecodeFlexibleBase64(b64);
        string decoded = Encoding.UTF8.GetString(rawBytes);
        return new SecretAccessOutcome(true, false, decoded, versionName, null);
    }

    public async Task<string> UpsertSecretVersionAsync(string secretId, string secretValue, CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(secretId);
        ArgumentNullException.ThrowIfNull(secretValue);

        string? token = await _tokenProvider.TryGetAccessTokenAsync(ct);
        if (string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("Google Cloud credentials are not configured; unable to write secret to Google Secret Manager.");

        // 1. Check if latest version already matches byte-for-byte to avoid redundant version churn
        var current = await AccessLatestSecretAsync(secretId, ct);
        if (current.PermissionDenied)
        {
            throw new UnauthorizedAccessException(BuildIamRemediationMessage(_projectId, ServiceAccountEmail, current.ErrorMessage));
        }

        if (current.Found && current.Value is not null)
        {
            byte[] existingBytes = Encoding.UTF8.GetBytes(current.Value);
            byte[] incomingBytes = Encoding.UTF8.GetBytes(secretValue);
            if (existingBytes.Length == incomingBytes.Length &&
                CryptographicOperations.FixedTimeEquals(existingBytes, incomingBytes))
            {
                return current.VersionName ?? $"projects/{_projectId}/secrets/{secretId}/versions/latest";
            }
        }

        // 2. Ensure parent secret container exists
        string getSecretUrl = $"{BaseApiUrl}/projects/{Uri.EscapeDataString(_projectId)}/secrets/{Uri.EscapeDataString(secretId)}";
        using (var checkReq = new HttpRequestMessage(HttpMethod.Get, getSecretUrl))
        {
            checkReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var checkResp = await _http.SendAsync(checkReq, ct);
            if (checkResp.StatusCode == HttpStatusCode.NotFound)
            {
                string createUrl = $"{BaseApiUrl}/projects/{Uri.EscapeDataString(_projectId)}/secrets?secretId={Uri.EscapeDataString(secretId)}";
                using var createReq = new HttpRequestMessage(HttpMethod.Post, createUrl);
                createReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                createReq.Content = new StringContent(
                    JsonSerializer.Serialize(new
                    {
                        replication = new { automatic = new { } },
                        labels = new Dictionary<string, string>
                        {
                            ["application"] = "ogalandlord",
                            ["managed_by"] = "ogalandlord-secret-vault"
                        }
                    }),
                    Encoding.UTF8,
                    "application/json");

                using var createResp = await _http.SendAsync(createReq, ct);
                string createBody = await createResp.Content.ReadAsStringAsync(ct);
                if (createResp.StatusCode == HttpStatusCode.Forbidden)
                    throw new UnauthorizedAccessException(BuildIamRemediationMessage(_projectId, ServiceAccountEmail, ExtractGoogleApiError(createBody, createResp.StatusCode)));
                if (!createResp.IsSuccessStatusCode && createResp.StatusCode != HttpStatusCode.Conflict)
                    throw new InvalidOperationException($"Failed to create secret '{secretId}' in Google Secret Manager: {ExtractGoogleApiError(createBody, createResp.StatusCode)}");
            }
            else if (checkResp.StatusCode == HttpStatusCode.Forbidden)
            {
                string errBody = await checkResp.Content.ReadAsStringAsync(ct);
                throw new UnauthorizedAccessException(BuildIamRemediationMessage(_projectId, ServiceAccountEmail, ExtractGoogleApiError(errBody, checkResp.StatusCode)));
            }
        }

        // 3. Add new secret version
        string addVersionUrl = $"{BaseApiUrl}/projects/{Uri.EscapeDataString(_projectId)}/secrets/{Uri.EscapeDataString(secretId)}:addVersion";
        string encodedPayload = Convert.ToBase64String(Encoding.UTF8.GetBytes(secretValue));

        using var verReq = new HttpRequestMessage(HttpMethod.Post, addVersionUrl);
        verReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        verReq.Content = new StringContent(
            JsonSerializer.Serialize(new { payload = new { data = encodedPayload } }),
            Encoding.UTF8,
            "application/json");

        using var verResp = await _http.SendAsync(verReq, ct);
        string verBody = await verResp.Content.ReadAsStringAsync(ct);
        if (verResp.StatusCode == HttpStatusCode.Forbidden)
            throw new UnauthorizedAccessException(BuildIamRemediationMessage(_projectId, ServiceAccountEmail, ExtractGoogleApiError(verBody, verResp.StatusCode)));
        if (!verResp.IsSuccessStatusCode)
            throw new InvalidOperationException($"Failed to add version for secret '{secretId}' in Google Secret Manager: {ExtractGoogleApiError(verBody, verResp.StatusCode)}");

        using var verDoc = JsonDocument.Parse(verBody);
        return verDoc.RootElement.TryGetProperty("name", out var vn) && !string.IsNullOrWhiteSpace(vn.GetString())
            ? vn.GetString()!
            : $"projects/{_projectId}/secrets/{secretId}/versions/latest";
    }

    public static string BuildIamRemediationMessage(string projectId, string? serviceAccountEmail, string? rawApiError)
    {
        string principal = string.IsNullOrWhiteSpace(serviceAccountEmail)
            ? $"serviceAccount:oga-landlord@{projectId}.iam.gserviceaccount.com"
            : $"serviceAccount:{serviceAccountEmail}";

        return $"Google Secret Manager IAM permission denied on project '{projectId}' for '{principal}'. " +
               $"Grant role 'Secret Manager Admin' (roles/secretmanager.admin) to {principal.Replace("serviceAccount:", "")} in Google Cloud Console -> IAM & Admin -> IAM, " +
               $"or run: gcloud projects add-iam-policy-binding {projectId} --member=\"{principal}\" --role=\"roles/secretmanager.admin\" " +
               (string.IsNullOrWhiteSpace(rawApiError) ? string.Empty : $"({rawApiError})");
    }

    private static byte[] DecodeFlexibleBase64(string input)
    {
        string normalized = input.Trim().Replace('-', '+').Replace('_', '/');
        switch (normalized.Length % 4)
        {
            case 2: normalized += "=="; break;
            case 3: normalized += "="; break;
        }
        return Convert.FromBase64String(normalized);
    }

    private static string ExtractGoogleApiError(string body, HttpStatusCode status)
    {
        if (string.IsNullOrWhiteSpace(body))
            return $"HTTP {(int)status} ({status})";

        try
        {
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.TryGetProperty("error", out var errEl) &&
                errEl.TryGetProperty("message", out var msgEl) &&
                !string.IsNullOrWhiteSpace(msgEl.GetString()))
            {
                return msgEl.GetString()!;
            }
        }
        catch
        {
            // Ignore malformed JSON
        }

        return body.Length > 240 ? body[..240] : body;
    }
}

public sealed class GoogleSecretManagerVaultService : ISecretVaultService
{
    public const string VaultReferencePrefix = "gsm://";
    private const string NegativeCacheSentinel = "__GSM_SECRET_NOT_FOUND__";

    private static readonly ConcurrentDictionary<string, (string Value, DateTimeOffset ExpiresAt)> SharedSecretCache =
        new(StringComparer.OrdinalIgnoreCase);

    private readonly GoogleSecretManagerClient _client;
    private readonly IConfiguration _config;
    private readonly IAppDbContext? _db;
    private readonly ILogger<GoogleSecretManagerVaultService>? _logger;
    private readonly TimeSpan _cacheTtl;

    public bool IsEnabled => _config.GetValue("GoogleSecretManager:Enabled", true);
    public string ProjectId => _client.ProjectId;

    public GoogleSecretManagerVaultService(
        GoogleSecretManagerClient client,
        IConfiguration config,
        IAppDbContext? db = null,
        ILogger<GoogleSecretManagerVaultService>? logger = null)
    {
        _client = client;
        _config = config;
        _db = db;
        _logger = logger;
        int ttlSeconds = Math.Clamp(_config.GetValue("GoogleSecretManager:CacheTtlSeconds", 300), 15, 3600);
        _cacheTtl = TimeSpan.FromSeconds(ttlSeconds);
    }

    public static void SeedSharedCache(string secretId, string value, int ttlSeconds = 300)
    {
        if (string.IsNullOrWhiteSpace(secretId) || string.IsNullOrEmpty(value))
            return;
        SharedSecretCache[secretId] = (value, DateTimeOffset.UtcNow.AddSeconds(Math.Clamp(ttlSeconds, 15, 3600)));
    }

    public static void ClearSharedCache() => SharedSecretCache.Clear();

    public static string MaskSecretPreview(string? rawSecret)
    {
        if (string.IsNullOrWhiteSpace(rawSecret))
            return "••••••••";
        string trimmed = rawSecret.Trim();
        if (IsVaultReference(trimmed))
            return ExtractMaskedPreviewFromReference(trimmed) ?? "••••••••";
        if (trimmed.Length <= 8)
            return "••••••••";
        return $"{trimmed[..6]}••••••••{trimmed[^4..]}";
    }

    public static bool IsVaultReference(string? rawOrRef) =>
        !string.IsNullOrWhiteSpace(rawOrRef) &&
        rawOrRef.TrimStart().StartsWith(VaultReferencePrefix, StringComparison.OrdinalIgnoreCase);

    public static string BuildVaultReference(string projectId, string secretId, string rawSecretForMask)
    {
        string masked = MaskSecretPreview(rawSecretForMask);
        return $"{VaultReferencePrefix}projects/{projectId}/secrets/{secretId}|{masked}";
    }

    public static string? ExtractMaskedPreviewFromReference(string? vaultRef)
    {
        if (!IsVaultReference(vaultRef))
            return MaskSecretPreview(vaultRef);
        int pipeIdx = vaultRef!.IndexOf('|');
        return pipeIdx >= 0 && pipeIdx + 1 < vaultRef.Length
            ? vaultRef[(pipeIdx + 1)..].Trim()
            : "Stored in Google Secret Manager";
    }

    public static string? ExtractSecretIdFromReference(string? vaultRef)
    {
        if (!IsVaultReference(vaultRef))
            return null;
        string clean = vaultRef!.Trim();
        int pipeIdx = clean.IndexOf('|');
        if (pipeIdx >= 0)
            clean = clean[..pipeIdx];
        var parts = clean.Split('/', StringSplitOptions.RemoveEmptyEntries);
        return parts.Length > 0 ? parts[^1] : null;
    }

    public string? GetCachedOrConfiguredSecret(string secretId, string? fallbackConfigKey = null)
    {
        bool negativeCached = false;
        if (SharedSecretCache.TryGetValue(secretId, out var hit) && hit.ExpiresAt > DateTimeOffset.UtcNow)
        {
            if (hit.Value == NegativeCacheSentinel)
                negativeCached = true;
            else
                return hit.Value;
        }

        if (IsEnabled && !negativeCached)
        {
            try
            {
                var outcome = _client.AccessLatestSecretAsync(secretId).GetAwaiter().GetResult();
                if (outcome.Found && !string.IsNullOrWhiteSpace(outcome.Value))
                {
                    SharedSecretCache[secretId] = (outcome.Value, DateTimeOffset.UtcNow.Add(_cacheTtl));
                    return outcome.Value;
                }

                if (!outcome.Found && !outcome.PermissionDenied && outcome.ErrorMessage is null)
                {
                    SharedSecretCache[secretId] = (NegativeCacheSentinel, DateTimeOffset.UtcNow.Add(_cacheTtl));
                }
            }
            catch (Exception ex)
            {
                _logger?.LogDebug(ex, "Unable to read secret '{SecretId}' from Google Secret Manager; checking configuration fallback.", secretId);
            }
        }

        string? cfgKey = fallbackConfigKey ?? (GoogleSecretCatalog.BySecretId.TryGetValue(secretId, out var desc) ? desc.ConfigKey : null);
        if (!string.IsNullOrWhiteSpace(cfgKey))
        {
            string? val = _config[cfgKey];
            if (!string.IsNullOrWhiteSpace(val) && !IsVaultReference(val))
                return val;
        }

        return null;
    }

    public async Task<string?> GetSecretAsync(string secretId, CancellationToken ct = default)
    {
        bool negativeCached = false;
        if (SharedSecretCache.TryGetValue(secretId, out var hit) && hit.ExpiresAt > DateTimeOffset.UtcNow)
        {
            if (hit.Value == NegativeCacheSentinel)
                negativeCached = true;
            else
                return hit.Value;
        }

        if (IsEnabled && !negativeCached)
        {
            var outcome = await _client.AccessLatestSecretAsync(secretId, ct);
            if (outcome.Found && !string.IsNullOrWhiteSpace(outcome.Value))
            {
                SharedSecretCache[secretId] = (outcome.Value, DateTimeOffset.UtcNow.Add(_cacheTtl));
                return outcome.Value;
            }

            if (!outcome.Found && !outcome.PermissionDenied && outcome.ErrorMessage is null)
            {
                SharedSecretCache[secretId] = (NegativeCacheSentinel, DateTimeOffset.UtcNow.Add(_cacheTtl));
            }
        }

        if (GoogleSecretCatalog.BySecretId.TryGetValue(secretId, out var desc))
        {
            string? fallback = _config[desc.ConfigKey];
            if (!string.IsNullOrWhiteSpace(fallback) && !IsVaultReference(fallback))
                return fallback;
        }

        return null;
    }

    public async Task<string> SetSecretAsync(string secretId, string secretValue, CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(secretId);
        ArgumentException.ThrowIfNullOrWhiteSpace(secretValue);

        string trimmed = secretValue.Trim();
        string versionName = await _client.UpsertSecretVersionAsync(secretId, trimmed, ct);
        SharedSecretCache[secretId] = (trimmed, DateTimeOffset.UtcNow.Add(_cacheTtl));
        return versionName;
    }

    public async Task<GoogleSecretManagerHealthDto> InspectHealthAsync(CancellationToken ct = default)
    {
        if (!IsEnabled)
        {
            return new GoogleSecretManagerHealthDto(
                Enabled: false,
                ProjectId: ProjectId,
                ServiceAccountEmail: _client.ServiceAccountEmail,
                Connected: false,
                HasIamAccess: false,
                StatusMessage: "Google Secret Manager integration is disabled via configuration.",
                RequiredIamRemediation: null,
                Secrets: GoogleSecretCatalog.All.Select(d => new SecretItemStatusDto(
                    d.SecretId,
                    d.ConfigKey,
                    d.Category,
                    d.Description,
                    d.RequiredInProduction,
                    ExistsInGoogleSecretManager: false,
                    HasLocalFallbackValue: !string.IsNullOrWhiteSpace(_config[d.ConfigKey]))).ToList());
        }

        var listOutcome = await _client.ListSecretIdsAsync(ct);
        if (listOutcome.PermissionDenied)
        {
            string remediation = GoogleSecretManagerClient.BuildIamRemediationMessage(
                ProjectId,
                _client.ServiceAccountEmail,
                listOutcome.ErrorMessage);

            return new GoogleSecretManagerHealthDto(
                Enabled: true,
                ProjectId: ProjectId,
                ServiceAccountEmail: _client.ServiceAccountEmail,
                Connected: true,
                HasIamAccess: false,
                StatusMessage: $"Authenticated to Google Cloud project '{ProjectId}', awaiting 'Secret Manager Admin' IAM role on service account '{_client.ServiceAccountEmail ?? "default"}'.",
                RequiredIamRemediation: remediation,
                Secrets: GoogleSecretCatalog.All.Select(d => new SecretItemStatusDto(
                    d.SecretId,
                    d.ConfigKey,
                    d.Category,
                    d.Description,
                    d.RequiredInProduction,
                    ExistsInGoogleSecretManager: false,
                    HasLocalFallbackValue: !string.IsNullOrWhiteSpace(_config[d.ConfigKey]),
                    Error: "IAM_PERMISSION_DENIED")).ToList());
        }

        if (!listOutcome.Ok)
        {
            return new GoogleSecretManagerHealthDto(
                Enabled: true,
                ProjectId: ProjectId,
                ServiceAccountEmail: _client.ServiceAccountEmail,
                Connected: false,
                HasIamAccess: false,
                StatusMessage: listOutcome.ErrorMessage ?? "Unable to reach Google Cloud Secret Manager API.",
                RequiredIamRemediation: null,
                Secrets: GoogleSecretCatalog.All.Select(d => new SecretItemStatusDto(
                    d.SecretId,
                    d.ConfigKey,
                    d.Category,
                    d.Description,
                    d.RequiredInProduction,
                    ExistsInGoogleSecretManager: false,
                    HasLocalFallbackValue: !string.IsNullOrWhiteSpace(_config[d.ConfigKey]),
                    Error: listOutcome.ErrorMessage)).ToList());
        }

        var items = GoogleSecretCatalog.All.Select(d => new SecretItemStatusDto(
            d.SecretId,
            d.ConfigKey,
            d.Category,
            d.Description,
            d.RequiredInProduction,
            ExistsInGoogleSecretManager: listOutcome.SecretIds.Contains(d.SecretId),
            HasLocalFallbackValue: !string.IsNullOrWhiteSpace(_config[d.ConfigKey]))).ToList();

        int provisionedCount = items.Count(x => x.ExistsInGoogleSecretManager);
        return new GoogleSecretManagerHealthDto(
            Enabled: true,
            ProjectId: ProjectId,
            ServiceAccountEmail: _client.ServiceAccountEmail,
            Connected: true,
            HasIamAccess: true,
            StatusMessage: $"Connected to Google Secret Manager ({provisionedCount}/{items.Count} platform secrets provisioned in '{ProjectId}').",
            RequiredIamRemediation: null,
            Secrets: items);
    }

    public async Task<SecretMigrationResultDto> SyncLocalSecretsToGoogleSecretManagerAsync(
        bool scrubLocalDevelopmentFiles = true,
        CancellationToken ct = default)
    {
        var candidates = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        // 1. Gather non-empty values from active IConfiguration
        foreach (var desc in GoogleSecretCatalog.All)
        {
            string? val = _config[desc.ConfigKey];
            if (!string.IsNullOrWhiteSpace(val) && !IsVaultReference(val))
            {
                candidates[desc.SecretId] = SanitizeSecretForUpload(desc.SecretId, val.Trim());
            }
        }

        // 2. Gather any values from local gitignored appsettings.Development.json files
        foreach (string devFile in ResolveLocalDevelopmentSettingsPaths())
        {
            ReadSecretsFromJsonFile(devFile, candidates);
        }

        // 3. Gather any legacy plaintext live payment keys from PostgreSQL PlatformRuntimeSettings
        Domain.Modules.Lookups.PlatformRuntimeSettings? runtimeRow = null;
        if (_db is not null)
        {
            runtimeRow = await _db.PlatformRuntimeSettings
                .OrderByDescending(x => x.UpdatedAtUtc)
                .FirstOrDefaultAsync(ct);

            if (runtimeRow is not null)
            {
                if (!string.IsNullOrWhiteSpace(runtimeRow.PaystackTestSecretKey) && !IsVaultReference(runtimeRow.PaystackTestSecretKey))
                    candidates[GoogleSecretCatalog.PaystackSecretKey] = runtimeRow.PaystackTestSecretKey.Trim();

                if (!string.IsNullOrWhiteSpace(runtimeRow.PaystackLiveSecretKey) && !IsVaultReference(runtimeRow.PaystackLiveSecretKey))
                    candidates[GoogleSecretCatalog.PaystackLiveSecretKey] = runtimeRow.PaystackLiveSecretKey.Trim();

                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveTestSecretKey) && !IsVaultReference(runtimeRow.FlutterwaveTestSecretKey))
                    candidates[GoogleSecretCatalog.FlutterwaveSecretKey] = runtimeRow.FlutterwaveTestSecretKey.Trim();

                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveTestWebhookHash) && !IsVaultReference(runtimeRow.FlutterwaveTestWebhookHash))
                    candidates[GoogleSecretCatalog.FlutterwaveWebhookHash] = runtimeRow.FlutterwaveTestWebhookHash.Trim();

                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveLiveSecretKey) && !IsVaultReference(runtimeRow.FlutterwaveLiveSecretKey))
                    candidates[GoogleSecretCatalog.FlutterwaveLiveSecretKey] = runtimeRow.FlutterwaveLiveSecretKey.Trim();

                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveLiveWebhookHash) && !IsVaultReference(runtimeRow.FlutterwaveLiveWebhookHash))
                    candidates[GoogleSecretCatalog.FlutterwaveLiveWebhookHash] = runtimeRow.FlutterwaveLiveWebhookHash.Trim();
            }
        }

        var uploaded = new List<string>();
        int skippedEmpty = GoogleSecretCatalog.All.Count - candidates.Count;

        try
        {
            foreach (var (secretId, rawValue) in candidates)
            {
                if (string.IsNullOrWhiteSpace(rawValue))
                {
                    skippedEmpty++;
                    continue;
                }

                await _client.UpsertSecretVersionAsync(secretId, rawValue, ct);

                // Verify round-trip readback before scrubbing any local file
                var verified = await _client.AccessLatestSecretAsync(secretId, ct);
                if (!verified.Found || verified.Value != rawValue)
                {
                    throw new InvalidOperationException(
                        $"Round-trip verification failed for secret '{secretId}' in Google Secret Manager; aborting local scrub to prevent data loss.");
                }

                SharedSecretCache[secretId] = (rawValue, DateTimeOffset.UtcNow.Add(_cacheTtl));
                uploaded.Add(secretId);
            }

            // Replace any legacy plaintext DB payment secrets with gsm:// vault references
            if (_db is not null && runtimeRow is not null)
            {
                bool dbChanged = false;
                if (!string.IsNullOrWhiteSpace(runtimeRow.PaystackTestSecretKey) && !IsVaultReference(runtimeRow.PaystackTestSecretKey))
                {
                    runtimeRow.PaystackTestSecretKey = BuildVaultReference(ProjectId, GoogleSecretCatalog.PaystackSecretKey, runtimeRow.PaystackTestSecretKey);
                    dbChanged = true;
                }
                if (!string.IsNullOrWhiteSpace(runtimeRow.PaystackLiveSecretKey) && !IsVaultReference(runtimeRow.PaystackLiveSecretKey))
                {
                    runtimeRow.PaystackLiveSecretKey = BuildVaultReference(ProjectId, GoogleSecretCatalog.PaystackLiveSecretKey, runtimeRow.PaystackLiveSecretKey);
                    dbChanged = true;
                }
                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveTestSecretKey) && !IsVaultReference(runtimeRow.FlutterwaveTestSecretKey))
                {
                    runtimeRow.FlutterwaveTestSecretKey = BuildVaultReference(ProjectId, GoogleSecretCatalog.FlutterwaveSecretKey, runtimeRow.FlutterwaveTestSecretKey);
                    dbChanged = true;
                }
                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveTestWebhookHash) && !IsVaultReference(runtimeRow.FlutterwaveTestWebhookHash))
                {
                    runtimeRow.FlutterwaveTestWebhookHash = BuildVaultReference(ProjectId, GoogleSecretCatalog.FlutterwaveWebhookHash, runtimeRow.FlutterwaveTestWebhookHash);
                    dbChanged = true;
                }
                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveLiveSecretKey) && !IsVaultReference(runtimeRow.FlutterwaveLiveSecretKey))
                {
                    runtimeRow.FlutterwaveLiveSecretKey = BuildVaultReference(ProjectId, GoogleSecretCatalog.FlutterwaveLiveSecretKey, runtimeRow.FlutterwaveLiveSecretKey);
                    dbChanged = true;
                }
                if (!string.IsNullOrWhiteSpace(runtimeRow.FlutterwaveLiveWebhookHash) && !IsVaultReference(runtimeRow.FlutterwaveLiveWebhookHash))
                {
                    runtimeRow.FlutterwaveLiveWebhookHash = BuildVaultReference(ProjectId, GoogleSecretCatalog.FlutterwaveLiveWebhookHash, runtimeRow.FlutterwaveLiveWebhookHash);
                    dbChanged = true;
                }

                if (dbChanged)
                    await _db.SaveChangesAsync(ct);
            }

            bool scrubbedFiles = false;
            if (scrubLocalDevelopmentFiles && uploaded.Count > 0)
            {
                foreach (string devFile in ResolveLocalDevelopmentSettingsPaths())
                {
                    if (ScrubSecretsFromJsonFile(devFile, uploaded))
                        scrubbedFiles = true;
                }
            }

            return new SecretMigrationResultDto(
                Succeeded: true,
                ProjectId: ProjectId,
                UploadedOrVerifiedCount: uploaded.Count,
                SkippedEmptyCount: Math.Max(0, skippedEmpty),
                ScrubbedLocalDevelopmentFiles: scrubbedFiles,
                Message: $"Successfully provisioned and verified {uploaded.Count} secret(s) in Google Cloud Secret Manager (project '{ProjectId}').",
                UploadedSecretIds: uploaded);
        }
        catch (UnauthorizedAccessException uaEx)
        {
            _logger?.LogWarning("Google Secret Manager migration blocked by IAM permissions: {Message}", uaEx.Message);
            return new SecretMigrationResultDto(
                Succeeded: false,
                ProjectId: ProjectId,
                UploadedOrVerifiedCount: uploaded.Count,
                SkippedEmptyCount: Math.Max(0, skippedEmpty),
                ScrubbedLocalDevelopmentFiles: false,
                Message: "Google Secret Manager IAM permission required before secrets can be uploaded and scrubbed locally.",
                UploadedSecretIds: uploaded,
                ErrorDetails: uaEx.Message);
        }
        catch (Exception ex)
        {
            _logger?.LogError(ex, "Google Secret Manager migration failed.");
            return new SecretMigrationResultDto(
                Succeeded: false,
                ProjectId: ProjectId,
                UploadedOrVerifiedCount: uploaded.Count,
                SkippedEmptyCount: Math.Max(0, skippedEmpty),
                ScrubbedLocalDevelopmentFiles: false,
                Message: "Failed to migrate secrets to Google Secret Manager.",
                UploadedSecretIds: uploaded,
                ErrorDetails: ex.Message);
        }
    }

    private static string SanitizeSecretForUpload(string secretId, string rawValue)
    {
        if (string.Equals(secretId, GoogleSecretCatalog.PostgresConnection, StringComparison.OrdinalIgnoreCase))
        {
            return rawValue
                .Replace(";Include Error Detail=true", string.Empty, StringComparison.OrdinalIgnoreCase)
                .Replace("Include Error Detail=true;", string.Empty, StringComparison.OrdinalIgnoreCase)
                .Trim();
        }
        return rawValue;
    }

    public static IReadOnlyList<string> ResolveLocalDevelopmentSettingsPaths()
    {
        string[] relativePaths =
        [
            Path.Combine("backend", "OgaLandLord.Api", "appsettings.Development.json"),
            Path.Combine("backend", "OgaLandLord.Workers", "appsettings.Development.json"),
            Path.Combine("OgaLandLord.Api", "appsettings.Development.json"),
            Path.Combine("OgaLandLord.Workers", "appsettings.Development.json"),
            Path.Combine("..", "OgaLandLord.Api", "appsettings.Development.json"),
            Path.Combine("..", "OgaLandLord.Workers", "appsettings.Development.json"),
            "appsettings.Development.json"
        ];

        var found = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string rel in relativePaths)
        {
            string fullFromCwd = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), rel));
            if (File.Exists(fullFromCwd))
                found.Add(fullFromCwd);

            string fullFromBase = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", rel));
            if (File.Exists(fullFromBase))
                found.Add(fullFromBase);
        }
        return found.ToList();
    }

    private static void ReadSecretsFromJsonFile(string path, IDictionary<string, string> target)
    {
        if (!File.Exists(path)) return;
        try
        {
            var root = JsonNode.Parse(File.ReadAllText(path)) as JsonObject;
            if (root is null) return;

            foreach (var desc in GoogleSecretCatalog.All)
            {
                if (target.ContainsKey(desc.SecretId)) continue;
                string? val = GetNestedJsonValue(root, desc.ConfigKey);
                if (!string.IsNullOrWhiteSpace(val) && !IsVaultReference(val))
                {
                    target[desc.SecretId] = SanitizeSecretForUpload(desc.SecretId, val.Trim());
                }
            }
        }
        catch
        {
            // Ignore unreadable local files
        }
    }

    private static bool ScrubSecretsFromJsonFile(string path, IEnumerable<string> uploadedSecretIds)
    {
        if (!File.Exists(path)) return false;
        try
        {
            var root = JsonNode.Parse(File.ReadAllText(path)) as JsonObject;
            if (root is null) return false;

            bool modified = false;
            var uploadedSet = uploadedSecretIds.ToHashSet(StringComparer.OrdinalIgnoreCase);

            foreach (var desc in GoogleSecretCatalog.All)
            {
                if (!uploadedSet.Contains(desc.SecretId)) continue;
                if (ClearNestedJsonValue(root, desc.ConfigKey))
                    modified = true;
            }

            if (modified)
            {
                string updatedJson = root.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
                File.WriteAllText(path, updatedJson + Environment.NewLine, Encoding.UTF8);
            }
            return modified;
        }
        catch
        {
            return false;
        }
    }

    private static string? GetNestedJsonValue(JsonObject root, string colonKey)
    {
        string[] segments = colonKey.Split(':');
        JsonNode? current = root;
        foreach (string seg in segments)
        {
            if (current is JsonObject obj && obj.TryGetPropertyValue(seg, out var next))
                current = next;
            else
                return null;
        }
        return current is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : null;
    }

    private static bool ClearNestedJsonValue(JsonObject root, string colonKey)
    {
        string[] segments = colonKey.Split(':');
        JsonNode? current = root;
        for (int i = 0; i < segments.Length - 1; i++)
        {
            if (current is JsonObject obj && obj.TryGetPropertyValue(segments[i], out var next))
                current = next;
            else
                return false;
        }

        string leaf = segments[^1];
        if (current is JsonObject parentObj &&
            parentObj.TryGetPropertyValue(leaf, out var leafNode) &&
            leafNode is JsonValue leafVal &&
            leafVal.TryGetValue<string>(out var existing) &&
            !string.IsNullOrEmpty(existing))
        {
            parentObj[leaf] = string.Empty;
            return true;
        }

        return false;
    }
}
