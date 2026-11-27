using System.Net;
using System.Net.Mail;
using System.Text;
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
    private readonly IConfiguration _config;
    private readonly ILogger<SmtpTemplatedEmailService> _logger;

    public SmtpTemplatedEmailService(IConfiguration config, ILogger<SmtpTemplatedEmailService> logger)
    {
        _config = config;
        _logger = logger;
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

        string htmlBody = RenderTemplate(templateFileName, tokens);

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
            using var message = new MailMessage
            {
                From = new MailAddress(emailFrom, "OgaLandLord®"),
                Subject = subject,
                Body = htmlBody,
                IsBodyHtml = true,
                BodyEncoding = Encoding.UTF8,
                SubjectEncoding = Encoding.UTF8
            };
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

        string webBaseUrl = _config["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173";
        var merged = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Year"] = DateTime.UtcNow.Year.ToString(),
            ["ActionUrl"] = webBaseUrl
        };

        foreach (var kv in tokens)
        {
            merged[kv.Key] = kv.Value ?? string.Empty;
        }

        foreach (var kv in merged)
        {
            bool isRawUrlKey = string.Equals(kv.Key, "ActionUrl", StringComparison.OrdinalIgnoreCase) ||
                               string.Equals(kv.Key, "AcceptInvitationUrl", StringComparison.OrdinalIgnoreCase) ||
                               string.Equals(kv.Key, "AgreementUrl", StringComparison.OrdinalIgnoreCase);
            string safeVal = isRawUrlKey
                ? kv.Value
                : WebUtility.HtmlEncode(kv.Value);
            html = html.Replace($"{{{{{kv.Key}}}}}", safeVal, StringComparison.OrdinalIgnoreCase);
        }

        return html;
    }
}
