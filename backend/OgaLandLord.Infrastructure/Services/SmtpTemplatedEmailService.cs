using System.Net;
using System.Net.Mail;
using System.Net.Mime;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;

namespace OgaLandLord.Infrastructure.Services;

public class MailCredentialsOptions
{
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
}

public class MailSettingsOptions
{
    public string Host { get; set; } = string.Empty;
    public int Port { get; set; } = 587;
    public bool EnableSsl { get; set; } = true;
    public int DeliveryMethod { get; set; } = 0;
    public bool UseDefaultCredentials { get; set; } = false;
    public MailCredentialsOptions Credentials { get; set; } = new();
    public List<string> CopyAddresses { get; set; } = new();
}

public class SmtpTemplatedEmailService : IEmailService
{
    public const string DefaultGooglePlayStoreUrl = "https://play.google.com/store/apps/details?id=ng.ogalandlord.app";
    public const string DefaultAppleAppStoreUrl = "https://apps.apple.com/app/ogalandlord/id6730000000";

    public const string AndroidMascotContentId = "ogl-android-mascot";
    public const string AppleLogoContentId = "ogl-apple-logo";

    // Crisp 72x72 (3x Retina for 24x24 email badge) transparent PNGs for Android Robot Mascot (#3DDC84) & Apple Logo (#FFFFFF)
    public const string AndroidMascotPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAYAAABV7bNHAAACe0lEQVR42u2bP2rDMBTGfQQXOrSbKYFAoRAKhVAIaO6UqUsX073F0KV0KBpK1xzBB+jgsWOW7u4BCjmCjqBaRS6OkO3EiWTJ+QQfWfwk+Zf3nv46CFBQUHwos5+3sFBSiPTYByL7ELoIKC/EpZIe2k8q7ecuAuIVsUKRxbYj2eZ/H1wElCmQ8p68VyhzNQcxpaPUQrtU473u5SDZ2bnSWaGJwfYmmvbmro9m1kLNi9DaV6jJREukokGFVpdQkyAWGi9Y8z75DPE+tDSQUp37F79xoVUDlDoJm7gmjFNfZ9YrxRvyDmB0XpUr4MIg8HP5MZH/NtsDGK7JOZnJUdIWpNgAnFIx4AwVkm6kufp84pcfD/z6+3VrEMJG2Io6bE5GTQJaG6nO7m/40cn4T8ejCz79et4YjnhW2JT2oi51hPMNDlU9p3y5UqPH+caAxLOqvcaTqE+A1kYtERrqC2q8oFZV7ysl6lRHNa8T8+ls2vaCtVIBi7q8TdiaWe5/kj1/v+Pjl9u6RNsoYSNsRR0NST7zLrwsi7kOJ+oRTqnIZUDEAUAEgDwGFFY2vfqSnyv74EBOT4ncCFvKnb5Ik6Rpz9L1aSH7nBoLwZoJIKsuFF3LQXLBzIxPKFuG76XDgJZWpgNt+zoOA7Kzj6Q5YhkCIApAAARAAARAAARAAARAAARAAARAAARAhwwI+0HYUcSetPlLDhucajh3cGjtVKPrzTLLcv+mWYNbG7/Z4c1dxcrnmVRz415V2nAIuKlt4vNlctL1ssEutgAEQAAEQAAEQAAEQAAEQAA0aEAtnycwk7a+fX3Iuqy+d7H1DVJUWaHTbbY8d7FFQUFxuvwCrnHcyiUa2XkAAAAASUVORK5CYII=";

    public const string AppleLogoPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAYAAABV7bNHAAAB7UlEQVR42u2bfc2EMAzGkYCEk4AEJCABCUjAySRMwiRMAhImoQfJkttLgPHChbXX55f0XxKedP1aV1UAAAAAeAgiamczs/nFoMhHmG62if4yQRiiejZL2zjt4jTxKO1htHtOoGN6zQI5ylNrFac/IY7q4xVOCPSC9+wzavYemxFHfWo/wqsNzEnds4dVLU7SZ61Z2osOzdbHg1w0o0KY+NNtYs3N6nr5xriyVtTxi6n6KBuF6CHtSVH6TE+WBvGBrVg7I4kcU/yp18a3DF0jsKqVMiOJ/+Bj/An0HXzxijuK44kv4U7c+3Vx0mNclxBIgjhlZkcxvUogPF5PLYHvi4H09+LPjfT7NC3XWTEHRs4DreJZi/NAS1/GWgk0cQ/Mpatm7piK2UCLGwME4pbaE4EGCCS/vYAHZegQg7jeugoRyJUU6CWkSa0rplfDOGZCpoihmBcJmgVZjDs4th2CAnW50Yew2wyKYaFGRZ2/G+txzIjJ8ufJPWa9VbawbFbsdnWSFINQEzG9J5vQeuS3yhB7BGe08pv5zLc9mqris8CJZlXQKITfoxdGO4uB86506XgU2MSdzPODcGGn2SbPC8wFb+Qvzuq4uStb9hvfGU4UpF6MOBvtiFuJYq7cgCbPE1zyLav6eTgAAACwyxtksP22P8hwowAAAABJRU5ErkJggg==";

    public static readonly byte[] AndroidMascotPngBytes = Convert.FromBase64String(AndroidMascotPngBase64);
    public static readonly byte[] AppleLogoPngBytes = Convert.FromBase64String(AppleLogoPngBase64);

    private readonly IConfiguration _config;
    private readonly ILogger<SmtpTemplatedEmailService> _logger;
    private readonly IAppDbContext? _db;

    public SmtpTemplatedEmailService(
        IConfiguration config,
        ILogger<SmtpTemplatedEmailService> logger,
        IAppDbContext? db = null)
    {
        _config = config;
        _logger = logger;
        _db = db;
    }

    public async Task<(bool Succeeded, string ProviderResponse)> SendTemplatedEmailAsync(
        string toEmail,
        string subject,
        string templateFileName,
        IDictionary<string, string> tokens,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(toEmail))
            return (false, "Recipient email is empty.");

        var enrichedTokens = new Dictionary<string, string>(tokens, StringComparer.OrdinalIgnoreCase);
        if (_db is not null)
        {
            var rt = await _db.PlatformRuntimeSettings.AsNoTracking()
                .OrderByDescending(x => x.UpdatedAtUtc)
                .FirstOrDefaultAsync(ct);
            if (rt is not null)
            {
                if (!enrichedTokens.ContainsKey("GooglePlayStoreUrl") && !string.IsNullOrWhiteSpace(rt.GooglePlayStoreUrl))
                    enrichedTokens["GooglePlayStoreUrl"] = rt.GooglePlayStoreUrl.Trim();
                if (!enrichedTokens.ContainsKey("AppleAppStoreUrl") && !string.IsNullOrWhiteSpace(rt.AppleAppStoreUrl))
                    enrichedTokens["AppleAppStoreUrl"] = rt.AppleAppStoreUrl.Trim();
            }
        }

        // Use inline CID PNG resources for real SMTP emails so Gmail, Outlook, Yahoo & Apple Mail always render icons
        if (!enrichedTokens.ContainsKey("AndroidMascotSrc"))
            enrichedTokens["AndroidMascotSrc"] = $"cid:{AndroidMascotContentId}";
        if (!enrichedTokens.ContainsKey("AppleLogoSrc"))
            enrichedTokens["AppleLogoSrc"] = $"cid:{AppleLogoContentId}";

        string htmlBody = RenderTemplate(templateFileName, enrichedTokens);

        var mailSettings = new MailSettingsOptions();
        _config.GetSection("MailSettings").Bind(mailSettings);
        string emailFrom = _config["EmailFrom"] ?? "noreply@vatebra.com";

        // Skip network call in isolated unit tests when Host is unconfigured
        if (string.IsNullOrWhiteSpace(mailSettings.Host))
        {
            return (true, $"Simulated local render ({templateFileName})");
        }

        try
        {
            using var androidStream = new MemoryStream(AndroidMascotPngBytes);
            using var appleStream = new MemoryStream(AppleLogoPngBytes);
            using var message = new MailMessage
            {
                From = new MailAddress(emailFrom, "OgaLandLord®"),
                Subject = subject,
                IsBodyHtml = true,
                BodyEncoding = Encoding.UTF8,
                SubjectEncoding = Encoding.UTF8
            };

            var htmlView = AlternateView.CreateAlternateViewFromString(htmlBody, Encoding.UTF8, MediaTypeNames.Text.Html);
            var androidResource = new LinkedResource(androidStream, new ContentType("image/png") { Name = "android-mascot.png" })
            {
                ContentId = AndroidMascotContentId,
                TransferEncoding = TransferEncoding.Base64
            };
            var appleResource = new LinkedResource(appleStream, new ContentType("image/png") { Name = "apple-logo.png" })
            {
                ContentId = AppleLogoContentId,
                TransferEncoding = TransferEncoding.Base64
            };
            htmlView.LinkedResources.Add(androidResource);
            htmlView.LinkedResources.Add(appleResource);
            message.AlternateViews.Add(htmlView);

            message.To.Add(new MailAddress(toEmail.Trim()));

            if (mailSettings.CopyAddresses is not null)
            {
                foreach (var cc in mailSettings.CopyAddresses.Where(x => !string.IsNullOrWhiteSpace(x)))
                {
                    message.CC.Add(new MailAddress(cc.Trim()));
                }
            }

            using var smtp = new SmtpClient(mailSettings.Host, mailSettings.Port)
            {
                EnableSsl = mailSettings.EnableSsl,
                DeliveryMethod = (SmtpDeliveryMethod)mailSettings.DeliveryMethod,
                UseDefaultCredentials = mailSettings.UseDefaultCredentials,
                Timeout = 15000
            };

            if (!mailSettings.UseDefaultCredentials && !string.IsNullOrWhiteSpace(mailSettings.Credentials.Username))
            {
                smtp.Credentials = new NetworkCredential(
                    mailSettings.Credentials.Username,
                    mailSettings.Credentials.Password);
            }

            await smtp.SendMailAsync(message, ct);
            _logger.LogInformation("Dispatched HTML email '{Template}' to {Recipient} via {Host}:{Port}",
                templateFileName, toEmail, mailSettings.Host, mailSettings.Port);

            return (true, $"Sent via {mailSettings.Host}:{mailSettings.Port} (From: {emailFrom})");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "SMTP delivery warning for '{Template}' to {Recipient}", templateFileName, toEmail);
            return (false, $"SMTP Error: {ex.Message}");
        }
    }

    public string RenderTemplate(string templateFileName, IDictionary<string, string> tokens)
    {
        string baseDir = AppContext.BaseDirectory;
        string candidatePath = Path.Combine(baseDir, "EmailTemplates", templateFileName);

        if (!File.Exists(candidatePath))
        {
            // Fallback for dev/test working directory resolution
            candidatePath = Path.Combine(Directory.GetCurrentDirectory(), "..", "OgaLandLord.Infrastructure", "EmailTemplates", templateFileName);
        }

        string html = File.Exists(candidatePath)
            ? File.ReadAllText(candidatePath, Encoding.UTF8)
            : "<html><body><h1>{{Title}}</h1><p>{{Body}}</p></body></html>";

        string webBaseUrl = (_config["Frontend:WebBaseUrl"] ?? "https://app.ogalandlord.ng").TrimEnd('/');
        string dbPlayUrl = string.Empty;
        string dbAppleUrl = string.Empty;
        if (_db is not null && (!tokens.ContainsKey("GooglePlayStoreUrl") || !tokens.ContainsKey("AppleAppStoreUrl")))
        {
            var rt = _db.PlatformRuntimeSettings.AsNoTracking()
                .OrderByDescending(x => x.UpdatedAtUtc)
                .FirstOrDefault();
            if (rt is not null)
            {
                dbPlayUrl = rt.GooglePlayStoreUrl?.Trim() ?? string.Empty;
                dbAppleUrl = rt.AppleAppStoreUrl?.Trim() ?? string.Empty;
            }
        }

        string resolvedPlayUrl = !string.IsNullOrWhiteSpace(dbPlayUrl)
            ? dbPlayUrl
            : (_config["MobileApp:GooglePlayStoreUrl"] ?? DefaultGooglePlayStoreUrl);
        string resolvedAppleUrl = !string.IsNullOrWhiteSpace(dbAppleUrl)
            ? dbAppleUrl
            : (_config["MobileApp:AppleAppStoreUrl"] ?? DefaultAppleAppStoreUrl);

        var merged = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Year"] = DateTime.UtcNow.Year.ToString(),
            ["ActionUrl"] = webBaseUrl,
            ["GooglePlayStoreUrl"] = resolvedPlayUrl,
            ["AppleAppStoreUrl"] = resolvedAppleUrl,
            ["AndroidMascotSrc"] = $"data:image/png;base64,{AndroidMascotPngBase64}",
            ["AppleLogoSrc"] = $"data:image/png;base64,{AppleLogoPngBase64}",
            ["SignUpUrl"] = $"{webBaseUrl}/register?role=Tenant",
            ["SignInUrl"] = $"{webBaseUrl}/login",
            ["ActivateInvitationUrl"] = $"{webBaseUrl}/tenant?tab=activate-invitation"
        };

        foreach (var kv in tokens)
        {
            merged[kv.Key] = kv.Value ?? string.Empty;
        }

        foreach (var kv in merged)
        {
            bool isUrlOrAssetKey = string.Equals(kv.Key, "ActionUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "AcceptInvitationUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "AgreementUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "GooglePlayStoreUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "AppleAppStoreUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "AndroidMascotSrc", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "AppleLogoSrc", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "SignUpUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "SignInUrl", StringComparison.OrdinalIgnoreCase) ||
                                   string.Equals(kv.Key, "ActivateInvitationUrl", StringComparison.OrdinalIgnoreCase);

            string safeVal = isUrlOrAssetKey
                ? SanitiseAndEncodeTemplateUrl(kv.Value, webBaseUrl)
                : WebUtility.HtmlEncode(kv.Value);
            html = html.Replace($"{{{{{kv.Key}}}}}", safeVal, StringComparison.OrdinalIgnoreCase);
        }

        return html;
    }

    private static string SanitiseAndEncodeTemplateUrl(string? rawValue, string fallbackBaseUrl)
    {
        static string EscapeHtmlAttrChars(string s) =>
            s.Replace("\"", "%22")
             .Replace("'", "%27")
             .Replace("<", "%3C")
             .Replace(">", "%3E")
             .Replace("\r", string.Empty)
             .Replace("\n", string.Empty);

        if (string.IsNullOrWhiteSpace(rawValue))
            return EscapeHtmlAttrChars(fallbackBaseUrl);

        string trimmed = rawValue.Trim();
        if (trimmed.StartsWith("cid:", StringComparison.OrdinalIgnoreCase) ||
            trimmed.StartsWith("data:image/png;base64,", StringComparison.OrdinalIgnoreCase))
        {
            return EscapeHtmlAttrChars(trimmed);
        }

        if (Uri.TryCreate(trimmed, UriKind.Absolute, out var parsed) &&
            (parsed.Scheme == Uri.UriSchemeHttp || parsed.Scheme == Uri.UriSchemeHttps))
        {
            return EscapeHtmlAttrChars(trimmed);
        }

        return EscapeHtmlAttrChars(fallbackBaseUrl);
    }
}
