using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;

namespace OgaLandLord.Infrastructure.Services;

public enum OutboundDeliveryStatus
{
    Delivered,
    Failed,
    Skipped,        // no destination (no device token / phone number)
    NotConfigured,  // provider credentials not set
}

public sealed record OutboundDeliveryResult(OutboundDeliveryStatus Status, string ProviderResponse);

public interface IPushNotificationSender
{
    Task<OutboundDeliveryResult> SendAsync(Guid userId, string title, string body, string? actionRoute, Guid notificationId, CancellationToken ct = default);
}

public interface ISmsSender
{
    Task<OutboundDeliveryResult> SendAsync(string phoneNumber, string message, CancellationToken ct = default);
}

/// <summary>
/// Expo Push Service sender (https://exp.host/--/api/v2/push/send), which forwards to FCM (Android) and APNs (iOS).
/// Tokens come from <c>UserDevices.PushToken</c> (registered at login by the mobile app) and active Expo
/// <c>PushSubscriptions</c>. Only the privacy-safe preview text is sent. Tokens Expo reports as
/// <c>DeviceNotRegistered</c> are cleared.
/// </summary>
public sealed class ExpoPushNotificationSender : IPushNotificationSender
{
    private static readonly Regex ExpoTokenPattern = new(@"^Expo(nent)?PushToken\[[A-Za-z0-9_\-]{10,}\]$", RegexOptions.Compiled);

    private readonly HttpClient _http;
    private readonly IAppDbContext _db;
    private readonly IConfiguration _config;
    private readonly ILogger<ExpoPushNotificationSender> _logger;

    public ExpoPushNotificationSender(HttpClient http, IAppDbContext db, IConfiguration config, ILogger<ExpoPushNotificationSender> logger)
    {
        _http = http;
        _db = db;
        _config = config;
        _logger = logger;
    }

    public static bool IsValidExpoToken(string? token) =>
        !string.IsNullOrWhiteSpace(token) &&
        ExpoTokenPattern.IsMatch(token.Trim()) &&
        !token.Contains("[ogl-", StringComparison.OrdinalIgnoreCase); // legacy placeholder tokens

    public async Task<OutboundDeliveryResult> SendAsync(Guid userId, string title, string body, string? actionRoute, Guid notificationId, CancellationToken ct = default)
    {
        if (!_config.GetValue("Notifications:Expo:Enabled", true))
            return new(OutboundDeliveryStatus.NotConfigured, "Expo push disabled by configuration");

        var deviceTokens = await _db.UserDevices.AsNoTracking()
            .Where(d => d.UserId == userId && !d.IsRevoked && d.PushToken != null)
            .Select(d => d.PushToken!)
            .ToListAsync(ct);
        var subscriptionTokens = await _db.PushSubscriptions.AsNoTracking()
            .Where(s => s.UserId == userId && s.IsActive && s.Platform == "expo")
            .Select(s => s.EndpointOrToken)
            .ToListAsync(ct);

        var tokens = deviceTokens.Concat(subscriptionTokens)
            .Where(IsValidExpoToken)
            .Select(t => t.Trim())
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (tokens.Count == 0)
            return new(OutboundDeliveryStatus.Skipped, "No registered Expo push tokens for user");

        int ok = 0, failed = 0;
        var invalid = new List<string>();

        foreach (var batch in tokens.Chunk(100))
        {
            var messages = batch.Select(t => new
            {
                to = t,
                title,
                body,
                sound = "default",
                priority = "high",
                channelId = "default",
                data = new { notificationId, actionRoute },
            }).ToList();

            using var req = new HttpRequestMessage(HttpMethod.Post, _config["Notifications:Expo:PushUrl"] ?? "https://exp.host/--/api/v2/push/send")
            {
                Content = JsonContent.Create(messages),
            };
            req.Headers.Accept.ParseAdd("application/json");
            string? accessToken = _config["Notifications:Expo:AccessToken"];
            if (!string.IsNullOrWhiteSpace(accessToken))
                req.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);

            try
            {
                using var resp = await _http.SendAsync(req, ct);
                string raw = await resp.Content.ReadAsStringAsync(ct);
                if (!resp.IsSuccessStatusCode)
                {
                    failed += batch.Length;
                    _logger.LogWarning("Expo push HTTP {Status}: {Body}", (int)resp.StatusCode, Truncate(raw));
                    continue;
                }

                using var doc = JsonDocument.Parse(raw);
                if (doc.RootElement.TryGetProperty("data", out var data) && data.ValueKind == JsonValueKind.Array)
                {
                    int i = 0;
                    foreach (var ticket in data.EnumerateArray())
                    {
                        string status = ticket.TryGetProperty("status", out var s) ? s.GetString() ?? "" : "";
                        if (status == "ok")
                        {
                            ok++;
                        }
                        else
                        {
                            failed++;
                            string? err = ticket.TryGetProperty("details", out var det) && det.TryGetProperty("error", out var e) ? e.GetString() : null;
                            if (err == "DeviceNotRegistered" && i < batch.Length)
                                invalid.Add(batch[i]);
                        }
                        i++;
                    }
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
            {
                failed += batch.Length;
                _logger.LogWarning(ex, "Expo push request failed for user {UserId}.", userId);
            }
        }

        if (invalid.Count > 0)
            await DeactivateTokensAsync(invalid, ct);

        return ok > 0
            ? new(OutboundDeliveryStatus.Delivered, $"Expo accepted {ok}/{tokens.Count} device(s)")
            : new(OutboundDeliveryStatus.Failed, $"Expo rejected all {tokens.Count} device(s)");
    }

    private async Task DeactivateTokensAsync(List<string> invalid, CancellationToken ct)
    {
        try
        {
            var devices = await _db.UserDevices.Where(d => d.PushToken != null && invalid.Contains(d.PushToken)).ToListAsync(ct);
            foreach (var d in devices) d.PushToken = null;
            var subs = await _db.PushSubscriptions.Where(s => invalid.Contains(s.EndpointOrToken)).ToListAsync(ct);
            foreach (var s in subs) s.IsActive = false;
            // Saved together with the caller's notification transaction.
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not deactivate unregistered Expo push tokens.");
        }
    }

    private static string Truncate(string s) => s.Length <= 300 ? s : s[..300];
}

/// <summary>
/// Termii SMS sender (Nigeria). POST {BaseUrl}/api/sms/send with the API key from Secret Manager
/// (<c>ogl-termii-api-key</c> → <c>Notifications:Termii:ApiKey</c>).
/// </summary>
public sealed class TermiiSmsSender : ISmsSender
{
    private readonly HttpClient _http;
    private readonly IConfiguration _config;
    private readonly ILogger<TermiiSmsSender> _logger;

    public TermiiSmsSender(HttpClient http, IConfiguration config, ILogger<TermiiSmsSender> logger)
    {
        _http = http;
        _config = config;
        _logger = logger;
    }

    /// <summary>Normalises Nigerian numbers to E.164 digits without '+', e.g. 08031234567 → 2348031234567.</summary>
    public static string? NormaliseNigerianNumber(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone)) return null;
        string digits = new(phone.Where(char.IsDigit).ToArray());
        if (digits.StartsWith("234") && digits.Length == 13) return digits;
        if (digits.StartsWith('0') && digits.Length == 11) return "234" + digits[1..];
        if (digits.Length == 10 && (digits[0] is '7' or '8' or '9')) return "234" + digits;
        return digits.Length is >= 10 and <= 15 ? digits : null;
    }

    public async Task<OutboundDeliveryResult> SendAsync(string phoneNumber, string message, CancellationToken ct = default)
    {
        string? apiKey = _config["Notifications:Termii:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
            return new(OutboundDeliveryStatus.NotConfigured, "Termii API key not configured");

        string? to = NormaliseNigerianNumber(phoneNumber);
        if (to is null)
            return new(OutboundDeliveryStatus.Skipped, "No valid phone number");

        string baseUrl = (_config["Notifications:Termii:BaseUrl"] ?? "https://api.ng.termii.com").TrimEnd('/');
        var payload = new
        {
            api_key = apiKey,
            to,
            from = _config["Notifications:Termii:SenderId"] ?? "Oga-Landlord",
            sms = message.Length > 459 ? message[..456] + "..." : message,
            type = "plain",
            channel = _config["Notifications:Termii:Channel"] ?? "generic",
        };

        try
        {
            using var resp = await _http.PostAsJsonAsync($"{baseUrl}/api/sms/send", payload, ct);
            string raw = await resp.Content.ReadAsStringAsync(ct);
            if (resp.IsSuccessStatusCode)
                return new(OutboundDeliveryStatus.Delivered, raw.Length <= 300 ? raw : raw[..300]);

            _logger.LogWarning("Termii SMS HTTP {Status}: {Body}", (int)resp.StatusCode, raw.Length <= 300 ? raw : raw[..300]);
            return new(OutboundDeliveryStatus.Failed, $"HTTP {(int)resp.StatusCode}");
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogWarning(ex, "Termii SMS request failed.");
            return new(OutboundDeliveryStatus.Failed, ex.GetType().Name);
        }
    }
}
