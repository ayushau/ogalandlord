using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Audit;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.Identity;
using OgaLandLord.Domain.Modules.Lookups;
using OgaLandLord.Domain.Modules.Notifications;
using OgaLandLord.Domain.Modules.Storage;
using OgaLandLord.Infrastructure.Secrets;

namespace OgaLandLord.Infrastructure.Services;

public class JwtAndPkceTokenService : ITokenService
{
    private readonly IConfiguration _config;

    public JwtAndPkceTokenService(IConfiguration config)
    {
        _config = config;
    }

    private const string DefaultDevJwtSecret = "OgaLandLord-Super-Secure-JWT-Signing-Key-2026-Nigeria-PropTech!";

    public (string AccessToken, DateTime ExpiresAtUtc) GenerateAccessToken(
        User user,
        IEnumerable<SystemRole> roles,
        IEnumerable<Guid> orgIds,
        Guid? sessionId = null)
    {
        var configuredSecret = _config["Jwt:SecretKey"];
        string envName = _config["ASPNETCORE_ENVIRONMENT"] ?? Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") ?? "Development";
        if (string.Equals(envName, "Production", StringComparison.OrdinalIgnoreCase) &&
            (string.IsNullOrWhiteSpace(configuredSecret) || configuredSecret == DefaultDevJwtSecret || configuredSecret.Length < 32))
        {
            throw new InvalidOperationException("Production JWT secret key must be explicitly configured (>= 32 characters) and must not use the development default.");
        }

        var secret = !string.IsNullOrWhiteSpace(configuredSecret)
            ? configuredSecret
            : DefaultDevJwtSecret;
        var issuer = !string.IsNullOrWhiteSpace(_config["Jwt:Issuer"])
            ? _config["Jwt:Issuer"]!
            : "https://api.ogalandlord.ng";
        var audience = !string.IsNullOrWhiteSpace(_config["Jwt:Audience"])
            ? _config["Jwt:Audience"]!
            : "ogalandlord-clients";
        int expiryMinutes = int.TryParse(_config["Jwt:AccessTokenMinutes"], out int m) && m is >= 1 and <= 60 ? m : 15;

        var expiresAt = DateTime.UtcNow.AddMinutes(expiryMinutes);
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new(JwtRegisteredClaimNames.Email, user.Email),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
            new("phone", user.PhoneNumber)
        };

        if (sessionId.HasValue && sessionId.Value != Guid.Empty)
        {
            claims.Add(new Claim("sid", sessionId.Value.ToString()));
        }

        foreach (var role in roles.Distinct())
        {
            claims.Add(new Claim(ClaimTypes.Role, role.ToString()));
        }

        foreach (var orgId in orgIds.Distinct())
        {
            claims.Add(new Claim("org_id", orgId.ToString()));
        }

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secret));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: issuer,
            audience: audience,
            claims: claims,
            notBefore: DateTime.UtcNow,
            expires: expiresAt,
            signingCredentials: creds);

        return (new JwtSecurityTokenHandler().WriteToken(token), expiresAt);
    }

    public string GenerateSecureRandomToken(int byteLength = 32)
    {
        var bytes = RandomNumberGenerator.GetBytes(byteLength);
        return Convert.ToBase64String(bytes)
            .Replace('+', '-')
            .Replace('/', '_')
            .TrimEnd('=');
    }

    public string ComputeSha256(string rawValue)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(rawValue));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public bool VerifyPkceS256(string codeVerifier, string expectedChallenge)
    {
        var bytes = SHA256.HashData(Encoding.ASCII.GetBytes(codeVerifier));
        var computedChallenge = Convert.ToBase64String(bytes)
            .Replace('+', '-')
            .Replace('/', '_')
            .TrimEnd('=');
        return CryptographicOperations.FixedTimeEquals(
            Encoding.ASCII.GetBytes(computedChallenge),
            Encoding.ASCII.GetBytes(expectedChallenge));
    }
}

public class BcryptPasswordHasher : IPasswordHasher
{
    public string HashPassword(string password) => BCrypt.Net.BCrypt.HashPassword(password, workFactor: 11);
    public bool VerifyPassword(string password, string hash) => BCrypt.Net.BCrypt.Verify(password, hash);
}

public class AuditAndOutboxService : IAuditService
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;

    public AuditAndOutboxService(IAppDbContext db, ICurrentUserContext currentUser)
    {
        _db = db;
        _currentUser = currentUser;
    }

    public void EnqueueAudit(string action, string entityType, string entityId, Guid? orgId = null, Guid? actorId = null, object? metadata = null)
    {
        _db.AuditLogs.Add(new AuditLog
        {
            ActorUserId = actorId ?? _currentUser.UserId,
            OrganisationId = orgId ?? _currentUser.VerifiedOrganisationId,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            CorrelationId = _currentUser.CorrelationId,
            IpAddress = _currentUser.IpAddress,
            MetadataJson = metadata is null ? null : JsonSerializer.Serialize(metadata)
        });
    }

    public void EnqueueOutboxEvent(string routingKey, Guid resourceId, Guid? orgId = null, Guid? actorId = null, object? metadata = null, string exchange = "ogalandlord.events")
    {
        var envelope = new IntegrationEventEnvelope(
            Guid.NewGuid(),
            routingKey,
            orgId ?? _currentUser.VerifiedOrganisationId,
            actorId ?? _currentUser.UserId,
            resourceId,
            DateTime.UtcNow,
            metadata is null ? "{}" : JsonSerializer.Serialize(metadata));

        _db.OutboxMessages.Add(new OutboxMessage
        {
            Exchange = exchange,
            RoutingKey = routingKey,
            PayloadJson = JsonSerializer.Serialize(envelope),
            CorrelationId = _currentUser.CorrelationId
        });
    }

    public void LogSecurityEvent(string category, string severity, string description, Guid? userId = null, string? ipAddress = null)
    {
        _db.SecurityEvents.Add(new SecurityEvent
        {
            UserId = userId ?? _currentUser.UserId,
            EventCategory = category,
            Severity = severity,
            Description = description,
            IpAddress = ipAddress ?? _currentUser.IpAddress
        });
    }
}

public class NotificationDispatchService : INotificationService
{
    private readonly IAppDbContext _db;
    private readonly IRealtimeMessenger _realtime;
    private readonly IEmailService? _email;
    private readonly IConfiguration? _config;
    private readonly IPushNotificationSender? _push;
    private readonly ISmsSender? _sms;

    public NotificationDispatchService(
        IAppDbContext db,
        IRealtimeMessenger realtime,
        IEmailService? email = null,
        IConfiguration? config = null,
        IPushNotificationSender? push = null,
        ISmsSender? sms = null)
    {
        _db = db;
        _realtime = realtime;
        _email = email;
        _config = config;
        _push = push;
        _sms = sms;
    }

    public async Task NotifyUserAsync(
        Guid userId,
        Guid? orgId,
        string eventType,
        string title,
        string fullBody,
        string safePushPreviewText,
        string? actionRoute = null,
        string? deduplicationKey = null,
        CancellationToken ct = default,
        bool sendEmail = true)
    {
        if (!string.IsNullOrWhiteSpace(deduplicationKey))
        {
            bool exists = await _db.Notifications.AsNoTracking()
                .AnyAsync(n => n.UserId == userId && n.DeduplicationKey == deduplicationKey, ct);
            if (exists) return;
        }

        var pref = await _db.NotificationPreferences.AsNoTracking()
            .FirstOrDefaultAsync(p => p.UserId == userId, ct) ?? new NotificationPreference { UserId = userId };

        var notification = new Notification
        {
            UserId = userId,
            OrganisationId = orgId,
            EventType = eventType,
            Title = title,
            Body = fullBody,
            SafePushPreviewText = safePushPreviewText, // Never contains sensitive amounts/PII per PRD §6.13
            ActionRoute = actionRoute,
            DeduplicationKey = deduplicationKey
        };
        _db.Notifications.Add(notification);

        if (pref.InAppEnabled)
        {
            _db.NotificationDeliveries.Add(new NotificationDelivery
            {
                NotificationId = notification.Id,
                Channel = NotificationChannel.InApp,
                Status = "Delivered",
                DeliveredAtUtc = DateTime.UtcNow
            });
        }
        if (sendEmail && pref.EmailEnabled)
        {
            string emailStatus = "Delivered";
            string providerResp = "Local render";

            if (_email is not null)
            {
                var recipient = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId, ct);
                if (recipient is not null && !string.IsNullOrWhiteSpace(recipient.Email))
                {
                    string templateFile = ResolveNotificationTemplateFile(eventType);
                    string webBaseUrl = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');
                    string actionUrl = string.IsNullOrWhiteSpace(actionRoute)
                        ? webBaseUrl
                        : (actionRoute.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || actionRoute.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                            ? actionRoute
                            : $"{webBaseUrl}{(actionRoute.StartsWith('/') ? actionRoute : "/" + actionRoute)}");

                    var (ok, resp) = await _email.SendTemplatedEmailAsync(
                        recipient.Email,
                        $"OgaLandLord — {title}",
                        templateFile,
                        new Dictionary<string, string>
                        {
                            ["EventType"] = eventType,
                            ["Title"] = title,
                            ["Body"] = fullBody,
                            ["ActionUrl"] = actionUrl
                        }, ct);

                    emailStatus = ok ? "Delivered" : "Failed";
                    providerResp = resp;
                }
            }

            _db.NotificationDeliveries.Add(new NotificationDelivery
            {
                NotificationId = notification.Id,
                Channel = NotificationChannel.Email,
                Status = emailStatus,
                ProviderResponse = providerResp,
                DeliveredAtUtc = emailStatus == "Delivered" ? DateTime.UtcNow : null
            });
        }
        if (pref.PushEnabled)
        {
            // Real delivery through Expo Push (FCM/APNs). Only the privacy-safe preview is sent.
            var push = _push is null
                ? new OutboundDeliveryResult(OutboundDeliveryStatus.NotConfigured, "Push sender not registered")
                : await _push.SendAsync(userId, title, safePushPreviewText, actionRoute, notification.Id, ct);
            _db.NotificationDeliveries.Add(new NotificationDelivery
            {
                NotificationId = notification.Id,
                Channel = NotificationChannel.Push,
                Status = push.Status.ToString(),
                ProviderResponse = push.ProviderResponse,
                DeliveredAtUtc = push.Status == OutboundDeliveryStatus.Delivered ? DateTime.UtcNow : null
            });
        }
        if (pref.SmsEnabled && _sms is not null)
        {
            var phone = await _db.Users.AsNoTracking()
                .Where(u => u.Id == userId)
                .Select(u => u.PhoneNumber)
                .FirstOrDefaultAsync(ct);
            var sms = string.IsNullOrWhiteSpace(phone)
                ? new OutboundDeliveryResult(OutboundDeliveryStatus.Skipped, "No phone number on account")
                : await _sms.SendAsync(phone, $"OgaLandLord: {title}. {safePushPreviewText}", ct);
            _db.NotificationDeliveries.Add(new NotificationDelivery
            {
                NotificationId = notification.Id,
                Channel = NotificationChannel.Sms,
                Status = sms.Status.ToString(),
                ProviderResponse = sms.ProviderResponse,
                DeliveredAtUtc = sms.Status == OutboundDeliveryStatus.Delivered ? DateTime.UtcNow : null
            });
        }

        await _db.SaveChangesAsync(ct);

        await _realtime.SendUserNotificationAsync(userId, new
        {
            notification.Id,
            notification.EventType,
            notification.Title,
            notification.SafePushPreviewText,
            notification.ActionRoute,
            notification.CreatedAtUtc
        }, ct);
    }

    private static string ResolveNotificationTemplateFile(string eventType)
    {
        var lower = eventType.ToLowerInvariant();
        if (lower.Contains("tenancy")) return "tenancy-notification.html";
        if (lower.Contains("rent") || lower.Contains("overdue") || lower.Contains("arrears")) return "rent-notification.html";
        if (lower.Contains("agreement")) return "agreement-notification.html";
        if (lower.Contains("maintenance")) return "maintenance-notification.html";
        if (lower.Contains("match") || lower.Contains("househunting") || lower.Contains("price") || lower.Contains("valuation")) return "house-hunting-notification.html";
        if (lower.Contains("announcement") || lower.Contains("message")) return "announcement-message-notification.html";
        return "general-notification.html";
    }
}

public class PaystackFlutterwaveGatewayService : IPaymentGatewayService
{
    private static readonly HttpClient SharedFallbackHttpClient = new() { Timeout = TimeSpan.FromSeconds(30) };

    private readonly IConfiguration _config;
    private readonly IAppDbContext? _db;
    private readonly ISecretVaultService? _secretVault;
    private readonly PaymentEnvironmentResolver _resolver;
    private readonly PaystackPaymentProvider _paystack;
    private readonly FlutterwavePaymentProvider _flutterwave;

    public PaystackFlutterwaveGatewayService(IConfiguration config)
        : this(SharedFallbackHttpClient, config, null, null)
    {
    }

    public PaystackFlutterwaveGatewayService(
        HttpClient httpClient,
        IConfiguration config,
        IAppDbContext? db = null,
        ISecretVaultService? secretVault = null)
    {
        _config = config;
        _db = db;
        _secretVault = secretVault;
        _resolver = new PaymentEnvironmentResolver(config, secretVault);
        _paystack = new PaystackPaymentProvider(httpClient);
        _flutterwave = new FlutterwavePaymentProvider(httpClient);
    }

    private async Task<PlatformRuntimeSettings?> GetRuntimeSettingsAsync(CancellationToken ct = default)
    {
        if (_db is null) return null;
        return await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(s => s.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
    }

    private IPaymentProvider SelectProviderImpl(string normalizedProvider) =>
        string.Equals(normalizedProvider, "Flutterwave", StringComparison.OrdinalIgnoreCase)
            ? _flutterwave
            : _paystack;

    public async Task<ResolvedPaymentEnvironment> ResolveProviderEnvironmentAsync(string? provider, CancellationToken ct = default)
    {
        var runtime = await GetRuntimeSettingsAsync(ct);
        return _resolver.Resolve(provider, runtime).PublicSummary;
    }

    public async Task<IReadOnlyList<ResolvedPaymentEnvironment>> GetAllProviderEnvironmentsAsync(CancellationToken ct = default)
    {
        var runtime = await GetRuntimeSettingsAsync(ct);
        return new[]
        {
            _resolver.Resolve("Paystack", runtime).PublicSummary,
            _resolver.Resolve("Flutterwave", runtime).PublicSummary
        };
    }

    public async Task<GatewayCheckoutSession> InitiateCheckoutAsync(
        string provider,
        string email,
        decimal amountNgn,
        string reference,
        PaymentPurpose purpose,
        CancellationToken ct = default,
        Guid? subscriptionPlanId = null,
        string clientPlatform = "Web",
        string? customerName = null,
        Guid? paymentId = null,
        Guid? payerUserId = null)
    {
        var runtime = await GetRuntimeSettingsAsync(ct);
        var resolved = _resolver.Resolve(provider, runtime);
        var summary = resolved.PublicSummary;

        if (!summary.CanProceed || string.IsNullOrWhiteSpace(resolved.SelectedSecretKey))
        {
            throw new InvalidOperationException(
                summary.ConfigurationError ??
                $"Payment checkout is unavailable because {summary.Provider} credentials are not configured.");
        }

        string normalizedPlatform = NormalizeClientPlatform(clientPlatform);
        string callbackUrl = BuildCallbackUrl(runtime, summary.Provider, reference, purpose, subscriptionPlanId, normalizedPlatform);

        var providerImpl = SelectProviderImpl(summary.Provider);
        return await providerImpl.CreateHostedCheckoutSessionAsync(
            email: email,
            customerName: customerName,
            amountNgn: amountNgn,
            currency: "NGN",
            reference: reference,
            purpose: purpose,
            callbackUrl: callbackUrl,
            applicationMode: summary.ApplicationMode,
            actualProviderMode: summary.ActualProviderMode,
            isFallbackToTest: summary.IsFallbackToTest,
            fallbackReason: summary.FallbackReason,
            secretKey: resolved.SelectedSecretKey,
            publicKey: summary.ResolvedPublicKey,
            paymentId: paymentId,
            payerUserId: payerUserId,
            ct: ct);
    }

    public bool VerifyWebhookSignature(string provider, string rawBody, string? signatureHeader, string? expectedActualMode = null) =>
        VerifyWebhookSignatureCore(
            provider,
            rawBody,
            signatureHeader,
            expectedActualMode,
            runtime: _db?.PlatformRuntimeSettings.AsNoTracking().OrderByDescending(s => s.UpdatedAtUtc).FirstOrDefault(),
            inferredMode: string.IsNullOrWhiteSpace(expectedActualMode) && !string.IsNullOrWhiteSpace(rawBody)
                ? TryInferEnvironmentFromWebhookOrDb(rawBody)
                : null);

    public async Task<bool> VerifyWebhookSignatureAsync(
        string provider,
        string rawBody,
        string? signatureHeader,
        string? expectedActualMode = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader))
            return false;

        var runtime = await GetRuntimeSettingsAsync(ct);
        string? inferredMode = null;
        if (NormalizeModeOrNull(expectedActualMode) is null && !string.IsNullOrWhiteSpace(rawBody))
        {
            inferredMode = await TryInferEnvironmentFromWebhookOrDbAsync(rawBody, ct);
        }

        return VerifyWebhookSignatureCore(provider, rawBody, signatureHeader, expectedActualMode, runtime, inferredMode);
    }

    private bool VerifyWebhookSignatureCore(
        string provider,
        string rawBody,
        string? signatureHeader,
        string? expectedActualMode,
        PlatformRuntimeSettings? runtime,
        string? inferredMode)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader))
            return false;

        string normProvider;
        try
        {
            normProvider = PaymentEnvironmentResolver.NormalizeProviderName(provider);
        }
        catch
        {
            return false;
        }

        var resolved = _resolver.Resolve(normProvider, runtime);
        var providerImpl = SelectProviderImpl(normProvider);

        string? targetMode = NormalizeModeOrNull(expectedActualMode) ?? inferredMode;

        if (targetMode == "LIVE")
        {
            return !string.IsNullOrWhiteSpace(resolved.LiveWebhookSecret) &&
                   providerImpl.VerifyWebhookSignature(rawBody, signatureHeader, resolved.LiveWebhookSecret);
        }

        if (targetMode == "TEST")
        {
            return !string.IsNullOrWhiteSpace(resolved.TestWebhookSecret) &&
                   providerImpl.VerifyWebhookSignature(rawBody, signatureHeader, resolved.TestWebhookSecret);
        }

        return !string.IsNullOrWhiteSpace(resolved.SelectedWebhookSecret) &&
               providerImpl.VerifyWebhookSignature(rawBody, signatureHeader, resolved.SelectedWebhookSecret);
    }

    public async Task<ProviderVerificationResult> InspectTransactionServerSideAsync(
        string provider,
        string reference,
        string? expectedActualMode = null,
        CancellationToken ct = default)
    {
        string normProvider = PaymentEnvironmentResolver.NormalizeProviderName(provider);
        var runtime = await GetRuntimeSettingsAsync(ct);
        var resolved = _resolver.Resolve(normProvider, runtime);

        string? persistedMode = NormalizeModeOrNull(expectedActualMode);
        if (persistedMode is null && _db is not null)
        {
            var tx = await _db.Payments.AsNoTracking()
                .FirstOrDefaultAsync(p => p.PaymentReference == reference, ct);
            persistedMode = NormalizeModeOrNull(tx?.ActualProviderMode);
        }

        string effectiveMode = persistedMode ?? (resolved.PublicSummary.ActualProviderMode == "LIVE" ? "LIVE" : "TEST");
        string? secretToUse = effectiveMode == "LIVE" ? resolved.LiveSecretKey : resolved.TestSecretKey;

        if (string.IsNullOrWhiteSpace(secretToUse))
        {
            throw new InvalidOperationException(
                $"{normProvider} {effectiveMode} secret key is not configured to verify transaction '{reference}'.");
        }

        var providerImpl = SelectProviderImpl(normProvider);
        return await providerImpl.VerifyTransactionAsync(reference, effectiveMode, secretToUse, ct);
    }

    public async Task<(bool Verified, decimal AmountNgn, string Currency, string ProviderTxId)> VerifyTransactionServerSideAsync(
        string provider,
        string reference,
        CancellationToken ct = default)
    {
        var outcome = await InspectTransactionServerSideAsync(provider, reference, null, ct);
        return (outcome.Verified, outcome.AmountNgn, outcome.Currency, outcome.ProviderTransactionId);
    }

    public static string NormalizeClientPlatform(string? rawPlatform)
    {
        if (string.Equals(rawPlatform?.Trim(), "Android", StringComparison.OrdinalIgnoreCase))
            return "Android";
        if (string.Equals(rawPlatform?.Trim(), "iOS", StringComparison.OrdinalIgnoreCase))
            return "iOS";
        return "Web";
    }

    private string BuildCallbackUrl(
        PlatformRuntimeSettings? runtime,
        string normProvider,
        string reference,
        PaymentPurpose purpose,
        Guid? subscriptionPlanId,
        string normalizedPlatform)
    {
        if (normalizedPlatform is "Android" or "iOS")
        {
            string apiPublicBase = (_config["Backend:PublicBaseUrl"] ?? _config["Jwt:Issuer"] ?? "http://localhost:5088").TrimEnd('/');
            if (apiPublicBase.Contains("api.ogalandlord.ng", StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(runtime?.PaymentCallbackUrl) &&
                runtime!.PaymentCallbackUrl!.Contains("127.0.0.1", StringComparison.OrdinalIgnoreCase))
            {
                apiPublicBase = "http://localhost:5088";
            }

            return $"{apiPublicBase}/api/v1/payments/mobile-return?provider={Uri.EscapeDataString(normProvider)}&reference={Uri.EscapeDataString(reference)}&purpose={purpose}&platform={normalizedPlatform}";
        }

        string baseCallback = !string.IsNullOrWhiteSpace(runtime?.PaymentCallbackUrl)
            ? runtime!.PaymentCallbackUrl!.Trim()
            : $"{(_config["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/')}/payment-callback";

        return $"{baseCallback}{(baseCallback.Contains('?') ? "&" : "?")}provider={Uri.EscapeDataString(normProvider)}&reference={Uri.EscapeDataString(reference)}&purpose={purpose}" +
               (subscriptionPlanId.HasValue ? $"&subscriptionPlanId={subscriptionPlanId.Value}" : "");
    }

    private async Task<string?> TryInferEnvironmentFromWebhookOrDbAsync(string rawBody, CancellationToken ct)
    {
        try
        {
            using var doc = JsonDocument.Parse(rawBody);
            if (doc.RootElement.TryGetProperty("data", out var dataEl) && dataEl.ValueKind == JsonValueKind.Object)
            {
                if (dataEl.TryGetProperty("domain", out var domEl))
                {
                    string? dom = domEl.GetString()?.Trim().ToLowerInvariant();
                    if (dom == "live") return "LIVE";
                    if (dom == "test") return "TEST";
                }

                string? txRef = dataEl.TryGetProperty("reference", out var rEl)
                    ? rEl.GetString()
                    : (dataEl.TryGetProperty("tx_ref", out var flwRef) ? flwRef.GetString() : null);

                if (!string.IsNullOrWhiteSpace(txRef) && _db is not null)
                {
                    var payment = await _db.Payments.AsNoTracking().FirstOrDefaultAsync(p => p.PaymentReference == txRef, ct);
                    if (payment is not null)
                        return NormalizeModeOrNull(payment.ActualProviderMode);
                }
            }
        }
        catch
        {
            // Ignore malformed JSON during pre-signature environment lookup
        }

        return null;
    }

    private string? TryInferEnvironmentFromWebhookOrDb(string rawBody)
    {
        try
        {
            using var doc = JsonDocument.Parse(rawBody);
            if (doc.RootElement.TryGetProperty("data", out var dataEl) && dataEl.ValueKind == JsonValueKind.Object)
            {
                if (dataEl.TryGetProperty("domain", out var domEl))
                {
                    string? dom = domEl.GetString()?.Trim().ToLowerInvariant();
                    if (dom == "live") return "LIVE";
                    if (dom == "test") return "TEST";
                }

                string? txRef = dataEl.TryGetProperty("reference", out var rEl)
                    ? rEl.GetString()
                    : (dataEl.TryGetProperty("tx_ref", out var flwRef) ? flwRef.GetString() : null);

                if (!string.IsNullOrWhiteSpace(txRef) && _db is not null)
                {
                    var payment = _db.Payments.AsNoTracking().FirstOrDefault(p => p.PaymentReference == txRef);
                    if (payment is not null)
                        return NormalizeModeOrNull(payment.ActualProviderMode);
                }
            }
        }
        catch
        {
            // Ignore malformed JSON during pre-signature environment lookup
        }

        return null;
    }

    private static string? NormalizeModeOrNull(string? mode)
    {
        if (string.Equals(mode?.Trim(), "LIVE", StringComparison.OrdinalIgnoreCase))
            return "LIVE";
        if (string.Equals(mode?.Trim(), "TEST", StringComparison.OrdinalIgnoreCase))
            return "TEST";
        return null;
    }
}
