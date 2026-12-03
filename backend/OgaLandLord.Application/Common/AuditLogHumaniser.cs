using System.Text.Json;

namespace OgaLandLord.Application.Common;

public static class AuditLogHumaniser
{
    public static string ResolveModule(string? action, string? entityType)
    {
        string code = (action ?? string.Empty).Trim();
        string entity = (entityType ?? string.Empty).Trim();

        if (code.StartsWith("Property.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Admin.Property", StringComparison.OrdinalIgnoreCase) ||
            entity.Equals("Property", StringComparison.OrdinalIgnoreCase) ||
            entity.Equals("Building", StringComparison.OrdinalIgnoreCase))
            return "Properties";

        if (code.StartsWith("Unit.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("UnitBill.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("UnitPhoto.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Admin.Apartment", StringComparison.OrdinalIgnoreCase) ||
            entity.Equals("Unit", StringComparison.OrdinalIgnoreCase) ||
            entity.Equals("UnitBill", StringComparison.OrdinalIgnoreCase))
            return "Apartments";

        if (code.StartsWith("Tenancy.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Tenant.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("TenantInvitation.", StringComparison.OrdinalIgnoreCase) ||
            code.Contains("PurgedTenanciesAndTenants", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("Tenancy", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("Tenant", StringComparison.OrdinalIgnoreCase))
            return "Tenancies";

        if (code.StartsWith("Agreement.", StringComparison.OrdinalIgnoreCase) ||
            entity.StartsWith("Agreement", StringComparison.OrdinalIgnoreCase))
            return "Agreements";

        if (code.StartsWith("Payment.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Receipt.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Deposit.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Refund.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Expense.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("TenancyBill.", StringComparison.OrdinalIgnoreCase) ||
            entity is "Payment" or "RentObligation" or "RentSchedule" or "Receipt" or "Deposit" or "Refund" or "Expense" or "TenancyBill")
            return "Finance & Payments";

        if (code.StartsWith("Maintenance.", StringComparison.OrdinalIgnoreCase) ||
            entity.StartsWith("Maintenance", StringComparison.OrdinalIgnoreCase))
            return "Maintenance";

        if (code.StartsWith("Listing.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("HouseHunting", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Admin.Connector", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("Listing", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("HouseHunting", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("Connector", StringComparison.OrdinalIgnoreCase))
            return "Marketplace & House-Hunting";

        if (code.StartsWith("Valuation", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("Valuation", StringComparison.OrdinalIgnoreCase))
            return "Valuation";

        if (code.StartsWith("AI", StringComparison.OrdinalIgnoreCase) ||
            code.Contains("Ai", StringComparison.Ordinal) ||
            entity.StartsWith("AI", StringComparison.OrdinalIgnoreCase))
            return "AI & Assistant";

        if (code.Contains("Subscription", StringComparison.OrdinalIgnoreCase) ||
            entity.Contains("Subscription", StringComparison.OrdinalIgnoreCase))
            return "Subscriptions";

        if (code.StartsWith("File.", StringComparison.OrdinalIgnoreCase) ||
            entity is "StoredFile" or "PropertyDocument" or "PropertyImage")
            return "Storage & Documents";

        if (code.StartsWith("Platform.Secrets", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Platform.Environment", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Platform.RuntimeSettings", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Platform.MobileAppLinks", StringComparison.OrdinalIgnoreCase) ||
            entity is "GoogleSecretManager" or "PlatformRuntimeSettings")
            return "Security & Secrets";

        if (code.StartsWith("Organisation.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Staff.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Admin.Landlord", StringComparison.OrdinalIgnoreCase) ||
            entity.StartsWith("Organisation", StringComparison.OrdinalIgnoreCase))
            return "Organisations & Team";

        if (code.StartsWith("User.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Admin.User", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Auth.", StringComparison.OrdinalIgnoreCase) ||
            entity.StartsWith("User", StringComparison.OrdinalIgnoreCase))
            return "Authentication & Users";

        if (code.StartsWith("Announcement.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Conversation.", StringComparison.OrdinalIgnoreCase) ||
            code.StartsWith("Message.", StringComparison.OrdinalIgnoreCase) ||
            entity is "Announcement" or "Conversation" or "Message")
            return "Communications";

        return "System & Governance";
    }

    public static (string Category, string Summary) Humanise(string? action, string? entityType, string? metadataJson = null)
    {
        string code = (action ?? string.Empty).Trim();
        string? detail = TryExtractDetail(metadataJson);

        return code switch
        {
            "User.Registered" => ("Account", "Created a new Oga-Landlord account"),
            "User.LoginSucceeded" => ("Account", "Signed in to the portal"),
            "User.PasswordResetRequested" => ("Account", "Requested a password recovery code"),
            "User.PasswordResetCompleted" => ("Account", "Changed account password"),
            "Organisation.Created" => ("Portfolio", "Set up a new property management portfolio"),
            "Staff.Invited" => ("Team", "Invited a team member / estate manager"),

            "Property.Created" => ("Properties", "Added a new property to the portfolio"),
            "Property.Updated" => ("Properties", "Updated property address, amenities, or details"),
            "Property.Deleted" or "Property.Archived" => ("Properties", detail is not null
                ? detail
                : "Deleted property and removed all cloud pictures and references"),
            "Admin.PropertyEnabled" => ("Properties", "Property was enabled on the platform"),
            "Admin.PropertyDisabled" => ("Properties", "Property was temporarily disabled"),

            "Unit.Created" => ("Apartments", "Added a new apartment with rent and charges"),
            "Unit.Updated" => ("Apartments", "Updated apartment rent, charges, or configuration"),
            "Unit.Deleted" => ("Apartments", detail is not null
                ? detail
                : "Deleted apartment and removed its cloud pictures"),
            "Unit.Enabled" => ("Apartments", "Enabled apartment for rental operations"),
            "Unit.Disabled" => ("Apartments", "Paused / disabled apartment"),
            "Unit.VacancyUpdated" => ("Apartments", detail is not null
                ? $"Updated apartment availability ({detail})"
                : "Updated apartment vacancy status and date"),
            "UnitBill.Added" => ("Apartments", detail is not null
                ? $"Added recurring apartment bill ({detail})"
                : "Added a recurring utility or service bill to an apartment"),
            "UnitPhoto.Uploaded" => ("Apartments", detail is not null
                ? $"Published apartment picture(s) to cloud ({detail})"
                : "Published apartment pictures to cloud storage"),
            "UnitPhoto.Deleted" => ("Apartments", detail is not null
                ? $"Deleted apartment picture from cloud ({detail})"
                : "Deleted an apartment picture from cloud storage"),

            "TenantInvitation.Created" => ("Tenancies", "Sent a tenancy invitation to a prospective tenant"),
            "TenantInvitation.Accepted" => ("Tenancies", "Tenant accepted invitation and joined their apartment"),
            "TenantInvitation.Deactivated" => ("Tenancies", detail is not null
                ? $"Deactivated tenancy invitation code ({detail})"
                : "Landlord deactivated an active tenancy invitation code"),
            "TenantInvitation.Regenerated" => ("Tenancies", detail is not null
                ? $"Deactivated prior code and regenerated tenancy invitation code ({detail})"
                : "Landlord deactivated prior code and regenerated a new tenancy invitation code"),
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

            "TenancyBill.Created" => ("Receivables", detail ?? "Scheduled an upcoming service charge bill"),
            "TenancyBill.TenantMarkedPaid" => ("Receivables", detail ?? "Tenant uploaded payment receipt and marked service bill(s) as paid"),
            "TenancyBill.ConfirmedPaid" => ("Receivables", detail ?? "Confirmed service bill payment as Paid"),
            "TenancyBill.Disputed" => ("Receivables", detail ?? "Added a dispute comment on a tenant bill payment"),

            "Maintenance.Submitted" => ("Maintenance", detail is not null
                ? $"Submitted a maintenance request ({detail})"
                : "Submitted a new apartment maintenance request"),
            "Maintenance.InitiatedByLandlord" => ("Maintenance", detail ?? "Landlord initiated an apartment repair work order"),
            "Maintenance.Assigned" => ("Maintenance", detail ?? "Assigned a technician to handle a maintenance request"),
            "Maintenance.InProgress" => ("Maintenance", detail ?? "Technician started repair work on site"),
            "Maintenance.Resolved" => ("Maintenance", detail ?? "Marked maintenance repair as completed"),
            "Maintenance.CostUpdated" => ("Maintenance", detail ?? "Edited total amount spent on completed repair"),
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
            if (root.TryGetProperty("Detail", out var dt) && dt.ValueKind == JsonValueKind.String)
                return dt.GetString();
            if (root.TryGetProperty("detail", out var dt2) && dt2.ValueKind == JsonValueKind.String)
                return dt2.GetString();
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
