using System.Text.Json;

namespace OgaLandLord.Application.Common;

public static class AuditLogHumaniser
{
    public static (string Category, string Summary) Humanise(string? action, string? entityType, string? metadataJson = null)
    {
        string code = (action ?? string.Empty).Trim();
        string? detail = TryExtractDetail(metadataJson);

        return code switch
        {
            "User.Registered" => ("Account", "Created a new OgaLandLord account"),
            "User.LoginSucceeded" => ("Account", "Signed in to the portal"),
            "User.PasswordResetRequested" => ("Account", "Requested a password recovery code"),
            "User.PasswordResetCompleted" => ("Account", "Changed account password"),
            "Organisation.Created" => ("Portfolio", "Set up a new property management portfolio"),
            "Staff.Invited" => ("Team", "Invited a team member / estate manager"),

            "Property.Created" => ("Properties", "Added a new property to the portfolio"),
            "Property.Updated" => ("Properties", "Updated property address, amenities, or details"),
            "Admin.PropertyEnabled" => ("Properties", "Property was enabled on the platform"),
            "Admin.PropertyDisabled" => ("Properties", "Property was temporarily disabled"),

            "Unit.Created" => ("Apartments", "Added a new apartment with rent and charges"),
            "Unit.Updated" => ("Apartments", "Updated apartment rent, charges, or configuration"),
            "Unit.Deleted" => ("Apartments", "Archived an apartment from the property"),
            "Unit.Enabled" => ("Apartments", "Enabled apartment for rental operations"),
            "Unit.Disabled" => ("Apartments", "Paused / disabled apartment"),
            "Unit.VacancyUpdated" => ("Apartments", detail is not null
                ? $"Updated apartment availability ({detail})"
                : "Updated apartment vacancy status and date"),
            "UnitBill.Added" => ("Apartments", detail is not null
                ? $"Added recurring apartment bill ({detail})"
                : "Added a recurring utility or service bill to an apartment"),

            "TenantInvitation.Created" => ("Tenancies", "Sent a tenancy invitation to a prospective tenant"),
            "TenantInvitation.Accepted" => ("Tenancies", "Tenant accepted invitation and joined their apartment"),
            "Tenancy.RentedOut" or "Tenancy.Created" => ("Tenancies", detail is not null
                ? $"Rented out apartment and started tenancy ({detail})"
                : "Rented out an apartment and started a new tenancy"),
            "Tenancy.Renewed" => ("Tenancies", "Renewed tenancy for a new rental term"),
            "Tenancy.Ended" or "Tenancy.Terminated" => ("Tenancies", "Closed / ended a tenancy and freed the apartment"),

            "Agreement.Uploaded" => ("Agreements", detail is not null
                ? $"Uploaded tenancy agreement document ({detail})"
                : "Uploaded a tenancy agreement document"),
            "Agreement.Generated" or "Agreement.Versioned" => ("Agreements", "Prepared a tenancy agreement document"),
            "Agreement.Acknowledged" => ("Agreements", "Tenancy agreement was reviewed and confirmed"),

            "Payment.RecordedManual" => ("Payments", detail is not null
                ? $"Recorded a bank transfer payment and issued receipt ({detail})"
                : "Recorded a bank transfer rent payment and issued an official receipt"),
            "Payment.GatewayVerified" or "Payment.Confirmed" => ("Payments", "Online rent payment was received and confirmed"),
            "Payment.Reversed" => ("Payments", "Reversed a recorded payment and cancelled its receipt"),

            "Maintenance.Submitted" => ("Maintenance", detail is not null
                ? $"Submitted a maintenance request ({detail})"
                : "Submitted a new apartment maintenance request"),
            "Maintenance.Assigned" => ("Maintenance", "Assigned a technician to handle a maintenance request"),
            "Maintenance.InProgress" => ("Maintenance", "Technician started repair work on site"),
            "Maintenance.Resolved" => ("Maintenance", "Marked maintenance repair as completed"),
            "Maintenance.TenantFeedback" => ("Maintenance", "Tenant reviewed and updated maintenance completion status"),

            "Listing.Published" => ("Marketplace", "Published apartment listing to the marketplace"),
            "Listing.Moderated" => ("Marketplace", "Updated marketplace listing visibility"),

            "File.GcsUploaded" or "File.GcsSignedUploadCreated" or "File.SignedUploadCreated" =>
                ("Documents", "Uploaded a document or photo"),

            _ => BuildFallback(code, entityType)
        };
    }

    private static string? TryExtractDetail(string? metadataJson)
    {
        if (string.IsNullOrWhiteSpace(metadataJson)) return null;
        try
        {
            using var doc = JsonDocument.Parse(metadataJson);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return null;

            if (root.TryGetProperty("summary", out var s) && s.ValueKind == JsonValueKind.String)
                return s.GetString();
            if (root.TryGetProperty("title", out var t) && t.ValueKind == JsonValueKind.String)
                return t.GetString();
            if (root.TryGetProperty("billName", out var bn) && bn.ValueKind == JsonValueKind.String)
                return bn.GetString();
            if (root.TryGetProperty("BillName", out var bn2) && bn2.ValueKind == JsonValueKind.String)
                return bn2.GetString();
            if (root.TryGetProperty("fileName", out var fn) && fn.ValueKind == JsonValueKind.String)
                return fn.GetString();
            if (root.TryGetProperty("unitNumber", out var un) && un.ValueKind == JsonValueKind.String)
                return un.GetString();
        }
        catch
        {
            // Ignore malformed metadata
        }
        return null;
    }

    private static (string Category, string Summary) BuildFallback(string code, string? entityType)
    {
        if (string.IsNullOrWhiteSpace(code))
            return ("General", "Updated portfolio record");

        // Convert PascalCase / dotted codes like "Announcement.Published" -> "Announcement published"
        var parts = code.Replace('_', ' ').Split('.', StringSplitOptions.RemoveEmptyEntries);
        string subject = SplitPascalCase(parts[0]);
        string verb = parts.Length > 1 ? SplitPascalCase(parts[1]).ToLowerInvariant() : "updated";
        if (subject.Equals("Unit", StringComparison.OrdinalIgnoreCase))
            subject = "Apartment";
        return (subject, $"{subject} was {verb}");
    }

    private static string SplitPascalCase(string input)
    {
        if (string.IsNullOrWhiteSpace(input)) return string.Empty;
        var chars = new List<char>(input.Length + 4);
        for (int i = 0; i < input.Length; i++)
        {
            char c = input[i];
            if (i > 0 && char.IsUpper(c) && !char.IsUpper(input[i - 1]))
                chars.Add(' ');
            chars.Add(i == 0 ? char.ToUpperInvariant(c) : c);
        }
        return new string(chars.ToArray());
    }
}
