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

    public (string AccessToken, DateTime ExpiresAtUtc) GenerateAccessToken(
        User user,
        IEnumerable<SystemRole> roles,
        IEnumerable<Guid> orgIds)
    {
        var secret = !string.IsNullOrWhiteSpace(_config["Jwt:SecretKey"])
            ? _config["Jwt:SecretKey"]!
            : "OgaLandLord-Super-Secure-JWT-Signing-Key-2026-Nigeria-PropTech!";
        var issuer = !string.IsNullOrWhiteSpace(_config["Jwt:Issuer"])
            ? _config["Jwt:Issuer"]!
            : "https://api.ogalandlord.ng";
        var audience = !string.IsNullOrWhiteSpace(_config["Jwt:Audience"])
            ? _config["Jwt:Audience"]!
            : "ogalandlord-clients";
        int expiryMinutes = int.TryParse(_config["Jwt:AccessTokenMinutes"], out int m) ? m : 30;

        var expiresAt = DateTime.UtcNow.AddMinutes(expiryMinutes);
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new(JwtRegisteredClaimNames.Email, user.Email),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
            new("phone", user.PhoneNumber)
        };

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
            OrganisationId = orgId ?? _currentUser.ActiveOrganisationId,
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
            orgId ?? _currentUser.ActiveOrganisationId,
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

    public NotificationDispatchService(IAppDbContext db, IRealtimeMessenger realtime, IEmailService? email = null)
    {
        _db = db;
        _realtime = realtime;
        _email = email;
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
                    string actionUrl = string.IsNullOrWhiteSpace(actionRoute)
                        ? "http://127.0.0.1:5173"
                        : $"http://127.0.0.1:5173{actionRoute}";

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
            _db.NotificationDeliveries.Add(new NotificationDelivery
            {
                NotificationId = notification.Id,
                Channel = NotificationChannel.Push,
                Status = "Delivered",
                ProviderResponse = "Dispatched privacy-safe push preview",
                DeliveredAtUtc = DateTime.UtcNow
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
    private readonly HttpClient _http;

    public PaystackFlutterwaveGatewayService(IConfiguration config)
    {
        _config = config;
        _http = SharedFallbackHttpClient;
    }

    public PaystackFlutterwaveGatewayService(
        HttpClient httpClient,
        IConfiguration config,
        IAppDbContext db,
        ISecretVaultService? secretVault = null)
    {
        _http = httpClient;
        _config = config;
        _db = db;
        _secretVault = secretVault;
    }

    private async Task<PlatformRuntimeSettings?> GetRuntimeSettingsAsync(CancellationToken ct = default)
    {
        if (_db is null) return null;
        return await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(s => s.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
    }

    private string? ResolveLivePaystackSecret(PlatformRuntimeSettings? settings)
    {
        if (!string.IsNullOrWhiteSpace(settings?.PaystackLiveSecretKey))
        {
            if (GoogleSecretManagerVaultService.IsVaultReference(settings.PaystackLiveSecretKey))
            {
                string secretId = GoogleSecretManagerVaultService.ExtractSecretIdFromReference(settings.PaystackLiveSecretKey)
                                  ?? GoogleSecretCatalog.PaystackLiveSecretKey;
                var vaulted = _secretVault?.GetCachedOrConfiguredSecret(secretId, "Payments:PaystackLiveSecretKey");
                if (!string.IsNullOrWhiteSpace(vaulted))
                    return vaulted.Trim();
            }
            else
            {
                return settings.PaystackLiveSecretKey.Trim();
            }
        }

        var vaultLive = _secretVault?.GetCachedOrConfiguredSecret(GoogleSecretCatalog.PaystackLiveSecretKey, "Payments:PaystackLiveSecretKey");
        if (!string.IsNullOrWhiteSpace(vaultLive))
            return vaultLive.Trim();

        var cfgLive = _config["Payments:PaystackLiveSecretKey"];
        if (!string.IsNullOrWhiteSpace(cfgLive) && !GoogleSecretManagerVaultService.IsVaultReference(cfgLive))
            return cfgLive.Trim();

        var cfgKey = _secretVault?.GetCachedOrConfiguredSecret(GoogleSecretCatalog.PaystackSecretKey, "Payments:PaystackSecretKey")
                     ?? _config["Payments:PaystackSecretKey"];
        if (!string.IsNullOrWhiteSpace(cfgKey) && cfgKey.StartsWith("sk_live_", StringComparison.OrdinalIgnoreCase))
            return cfgKey.Trim();

        return null;
    }

    private string? ResolveLiveFlutterwaveSecret(PlatformRuntimeSettings? settings)
    {
        if (!string.IsNullOrWhiteSpace(settings?.FlutterwaveLiveSecretKey))
        {
            if (GoogleSecretManagerVaultService.IsVaultReference(settings.FlutterwaveLiveSecretKey))
            {
                string secretId = GoogleSecretManagerVaultService.ExtractSecretIdFromReference(settings.FlutterwaveLiveSecretKey)
                                  ?? GoogleSecretCatalog.FlutterwaveLiveSecretKey;
                var vaulted = _secretVault?.GetCachedOrConfiguredSecret(secretId, "Payments:FlutterwaveLiveSecretKey");
                if (!string.IsNullOrWhiteSpace(vaulted))
                    return vaulted.Trim();
            }
            else
            {
                return settings.FlutterwaveLiveSecretKey.Trim();
            }
        }

        var vaultLive = _secretVault?.GetCachedOrConfiguredSecret(GoogleSecretCatalog.FlutterwaveLiveSecretKey, "Payments:FlutterwaveLiveSecretKey");
        if (!string.IsNullOrWhiteSpace(vaultLive))
            return vaultLive.Trim();

        var cfgLive = _config["Payments:FlutterwaveLiveSecretKey"];
        if (!string.IsNullOrWhiteSpace(cfgLive) && !GoogleSecretManagerVaultService.IsVaultReference(cfgLive))
            return cfgLive.Trim();

        return null;
    }

    public async Task<GatewayCheckoutSession> InitiateCheckoutAsync(
        string provider,
        string email,
        decimal amountNgn,
        string reference,
        PaymentPurpose purpose,
        CancellationToken ct = default,
        Guid? subscriptionPlanId = null)
    {
        var runtime = await GetRuntimeSettingsAsync(ct);
        bool isLive = runtime?.IsLiveMode == true;

        string effectiveProvider = string.IsNullOrWhiteSpace(provider)
            ? (runtime?.ActivePaymentProvider ?? "Paystack")
            : provider;
        string normProvider = string.Equals(effectiveProvider, "Flutterwave", StringComparison.OrdinalIgnoreCase)
            ? "Flutterwave"
            : "Paystack";

        if (!isLive)
        {
            string checkoutUrl = $"/checkout/gateway-simulator?provider={normProvider.ToLowerInvariant()}&ref={Uri.EscapeDataString(reference)}&amount={amountNgn:0.00}&purpose={purpose}";
            return new GatewayCheckoutSession(
                normProvider,
                reference,
                checkoutUrl,
                decimal.Round(amountNgn, 2),
                "NGN",
                IsLiveMode: false);
        }

        // LIVE MODE: Real HTTPS Gateway Initialization — simulator is strictly disabled!
        string baseCallback = !string.IsNullOrWhiteSpace(runtime?.PaymentCallbackUrl)
            ? runtime!.PaymentCallbackUrl!.Trim()
            : $"{(_config["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/')}/payment-callback";

        string callbackWithMeta =
            $"{baseCallback}{(baseCallback.Contains('?') ? "&" : "?")}provider={normProvider}&reference={Uri.EscapeDataString(reference)}&purpose={purpose}" +
            (subscriptionPlanId.HasValue ? $"&subscriptionPlanId={subscriptionPlanId.Value}" : "");

        if (normProvider == "Flutterwave")
        {
            string? flwSecret = ResolveLiveFlutterwaveSecret(runtime);
            if (string.IsNullOrWhiteSpace(flwSecret))
            {
                throw new InvalidOperationException(
                    "Live mode is active: Live Flutterwave Secret Key has not been configured yet. Please add your Live Flutterwave API keys in Super Admin → Environment & Live Payments.");
            }

            using var reqMsg = new HttpRequestMessage(HttpMethod.Post, "https://api.flutterwave.com/v3/payments");
            reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", flwSecret);
            reqMsg.Content = new StringContent(JsonSerializer.Serialize(new
            {
                tx_ref = reference,
                amount = decimal.Round(amountNgn, 2),
                currency = "NGN",
                redirect_url = callbackWithMeta,
                customer = new { email }
            }), Encoding.UTF8, "application/json");

            using var resp = await _http.SendAsync(reqMsg, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
                throw new InvalidOperationException($"Live Flutterwave checkout initialization failed ({(int)resp.StatusCode}). Verify your Live API keys.");

            using var doc = JsonDocument.Parse(body);
            string link = doc.RootElement.GetProperty("data").GetProperty("link").GetString()
                          ?? throw new InvalidOperationException("Flutterwave did not return a hosted payment URL.");

            return new GatewayCheckoutSession(
                "Flutterwave",
                reference,
                link,
                decimal.Round(amountNgn, 2),
                "NGN",
                IsLiveMode: true,
                PublicKey: runtime?.FlutterwaveLivePublicKey);
        }
        else
        {
            string? pskSecret = ResolveLivePaystackSecret(runtime);
            if (string.IsNullOrWhiteSpace(pskSecret))
            {
                throw new InvalidOperationException(
                    "Live mode is active: Live Paystack Secret Key has not been configured yet. Please add your Live Paystack API keys in Super Admin → Environment & Live Payments.");
            }

            long amountKobo = (long)decimal.Round(amountNgn * 100m, 0);
            using var reqMsg = new HttpRequestMessage(HttpMethod.Post, "https://api.paystack.co/transaction/initialize");
            reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", pskSecret);
            reqMsg.Content = new StringContent(JsonSerializer.Serialize(new
            {
                email,
                amount = amountKobo,
                currency = "NGN",
                reference,
                callback_url = callbackWithMeta
            }), Encoding.UTF8, "application/json");

            using var resp = await _http.SendAsync(reqMsg, ct);
            var body = await resp.Content.ReadAsStringAsync(ct);
            if (!resp.IsSuccessStatusCode)
                throw new InvalidOperationException($"Live Paystack checkout initialization failed ({(int)resp.StatusCode}). Verify your Live API keys.");

            using var doc = JsonDocument.Parse(body);
            var dataEl = doc.RootElement.GetProperty("data");
            string authUrl = dataEl.GetProperty("authorization_url").GetString()
                             ?? throw new InvalidOperationException("Paystack did not return an authorization URL.");
            string? accessCode = dataEl.TryGetProperty("access_code", out var ac) ? ac.GetString() : null;

            return new GatewayCheckoutSession(
                "Paystack",
                reference,
                authUrl,
                decimal.Round(amountNgn, 2),
                "NGN",
                IsLiveMode: true,
                PublicKey: runtime?.PaystackLivePublicKey,
                AccessCode: accessCode);
        }
    }

    public bool VerifyWebhookSignature(string provider, string rawBody, string? signatureHeader)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader))
            return false;

        var runtime = _db?.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(s => s.UpdatedAtUtc)
            .FirstOrDefault();
        bool isLive = runtime?.IsLiveMode == true;

        if (string.Equals(provider, "Flutterwave", StringComparison.OrdinalIgnoreCase))
        {
            string? liveHash = null;
            if (isLive && !string.IsNullOrWhiteSpace(runtime?.FlutterwaveLiveWebhookHash))
            {
                liveHash = GoogleSecretManagerVaultService.IsVaultReference(runtime.FlutterwaveLiveWebhookHash)
                    ? _secretVault?.GetCachedOrConfiguredSecret(
                        GoogleSecretManagerVaultService.ExtractSecretIdFromReference(runtime.FlutterwaveLiveWebhookHash) ?? GoogleSecretCatalog.FlutterwaveLiveWebhookHash,
                        "Payments:FlutterwaveLiveWebhookHash")
                    : runtime.FlutterwaveLiveWebhookHash.Trim();
            }

            string? defaultFlwHash = _secretVault?.GetCachedOrConfiguredSecret(GoogleSecretCatalog.FlutterwaveWebhookHash, "Payments:FlutterwaveWebhookSecretHash")
                                     ?? _config["Payments:FlutterwaveWebhookSecretHash"];
            string flwSecretHash = !string.IsNullOrWhiteSpace(liveHash)
                ? liveHash
                : (!string.IsNullOrWhiteSpace(defaultFlwHash) ? defaultFlwHash : "ogl_flw_webhook_secret_2026");

            return CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(signatureHeader),
                Encoding.UTF8.GetBytes(flwSecretHash));
        }

        // Paystack uses HMAC-SHA512 over raw request body with secret key
        string? defaultPskKey = _secretVault?.GetCachedOrConfiguredSecret(GoogleSecretCatalog.PaystackSecretKey, "Payments:PaystackSecretKey")
                                ?? _config["Payments:PaystackSecretKey"];
        string paystackSecret = (isLive ? ResolveLivePaystackSecret(runtime) : null)
                                ?? (!string.IsNullOrWhiteSpace(defaultPskKey) ? defaultPskKey : "ogl_paystack_secret_2026");
        using var hmac = new HMACSHA512(Encoding.UTF8.GetBytes(paystackSecret));
        var computed = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(rawBody))).ToLowerInvariant();
        return CryptographicOperations.FixedTimeEquals(
            Encoding.ASCII.GetBytes(computed),
            Encoding.ASCII.GetBytes(signatureHeader.Trim().ToLowerInvariant()));
    }

    public async Task<(bool Verified, decimal AmountNgn, string Currency, string ProviderTxId)> VerifyTransactionServerSideAsync(
        string provider, string reference, CancellationToken ct = default)
    {
        var runtime = await GetRuntimeSettingsAsync(ct);
        bool isLive = runtime?.IsLiveMode == true;

        if (!isLive)
        {
            // Development / Sandbox verification mode
            string txId = $"{provider.ToUpperInvariant()}-SANDBOX-{Guid.NewGuid().ToString("N")[..10].ToUpperInvariant()}";
            return (true, 0m, "NGN", txId);
        }

        // LIVE MODE: Strictly verify transaction against live gateway API — simulated approval is disabled!
        if (string.Equals(provider, "Flutterwave", StringComparison.OrdinalIgnoreCase))
        {
            string? flwSecret = ResolveLiveFlutterwaveSecret(runtime);
            if (string.IsNullOrWhiteSpace(flwSecret))
                throw new InvalidOperationException("Live Flutterwave Secret Key is not configured.");

            using var reqMsg = new HttpRequestMessage(
                HttpMethod.Get,
                $"https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref={Uri.EscapeDataString(reference)}");
            reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", flwSecret);

            using var resp = await _http.SendAsync(reqMsg, ct);
            if (!resp.IsSuccessStatusCode)
                return (false, 0m, "NGN", string.Empty);

            var body = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            bool ok = root.TryGetProperty("status", out var st) && st.GetString() == "success" &&
                      root.TryGetProperty("data", out var data) &&
                      data.TryGetProperty("status", out var txSt) && txSt.GetString() == "successful";
            if (!ok)
                return (false, 0m, "NGN", string.Empty);

            var d = root.GetProperty("data");
            decimal amt = d.GetProperty("amount").GetDecimal();
            string cur = d.TryGetProperty("currency", out var cEl) ? cEl.GetString() ?? "NGN" : "NGN";
            string pTxId = d.TryGetProperty("id", out var idEl) ? idEl.ToString() : reference;
            return (true, decimal.Round(amt, 2), cur, pTxId);
        }
        else
        {
            string? pskSecret = ResolveLivePaystackSecret(runtime);
            if (string.IsNullOrWhiteSpace(pskSecret))
                throw new InvalidOperationException("Live Paystack Secret Key is not configured.");

            using var reqMsg = new HttpRequestMessage(
                HttpMethod.Get,
                $"https://api.paystack.co/transaction/verify/{Uri.EscapeDataString(reference)}");
            reqMsg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", pskSecret);

            using var resp = await _http.SendAsync(reqMsg, ct);
            if (!resp.IsSuccessStatusCode)
                return (false, 0m, "NGN", string.Empty);

            var body = await resp.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            bool ok = root.TryGetProperty("status", out var st) && st.GetBoolean() &&
                      root.TryGetProperty("data", out var data) &&
                      data.TryGetProperty("status", out var txSt) && txSt.GetString() == "success";
            if (!ok)
                return (false, 0m, "NGN", string.Empty);

            var d = root.GetProperty("data");
            decimal amt = decimal.Round(d.GetProperty("amount").GetDecimal() / 100m, 2);
            string cur = d.TryGetProperty("currency", out var cEl) ? cEl.GetString() ?? "NGN" : "NGN";
            string pTxId = d.TryGetProperty("id", out var idEl) ? idEl.ToString() : reference;
            return (true, amt, cur, pTxId);
        }
    }
}
