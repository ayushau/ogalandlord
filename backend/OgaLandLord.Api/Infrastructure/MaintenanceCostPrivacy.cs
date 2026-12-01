using System.Text.RegularExpressions;

namespace OgaLandLord.Api.Infrastructure;

/// <summary>
/// Repair costs are a landlord-only financial record. Tenants may see a repair's status, notes and
/// timeline, but never the amount spent (fields, timeline notes or response payloads).
/// </summary>
public static class MaintenanceCostPrivacy
{
    private static readonly Regex InlineCostSuffix = new(@"\s*\(Total repair cost:\s*₦?[\d,\.]+\)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex CostAdjustmentNote = new(@"^Adjusted total repair cost\b", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex AnyNairaAmount = new(@"₦\s?[\d,]+(\.\d+)?", RegexOptions.Compiled);

    /// <summary>Removes cost details from a maintenance timeline note shown to a tenant.</summary>
    public static string? RedactNoteForTenant(string? note)
    {
        if (string.IsNullOrWhiteSpace(note))
            return note;
        if (CostAdjustmentNote.IsMatch(note))
            return "Repair record updated by your landlord.";

        string cleaned = InlineCostSuffix.Replace(note, string.Empty);
        cleaned = AnyNairaAmount.Replace(cleaned, "[amount hidden]");
        return cleaned.Trim();
    }

    /// <summary>True when the timeline entry is a landlord-only cost adjustment (hidden from tenants entirely).</summary>
    public static bool IsCostOnlyUpdate(string? note) =>
        !string.IsNullOrWhiteSpace(note) && CostAdjustmentNote.IsMatch(note);

    /// <summary>Tenant-safe projection of a maintenance ticket (no cost fields).</summary>
    public static object ToTenantView(Domain.Modules.Maintenance.MaintenanceRequest ticket) => new
    {
        ticket.Id,
        ticket.TicketNumber,
        ticket.OrganisationId,
        ticket.PropertyId,
        ticket.UnitId,
        ticket.TenancyId,
        Category = ticket.Category.ToString(),
        Priority = ticket.Priority.ToString(),
        Status = ticket.Status.ToString(),
        ticket.Title,
        ticket.Description,
        ticket.IsSafetyCriticalEscalated,
        ticket.AssignedContractorOrStaffName,
        ticket.AssignedContractorPhone,
        ResolutionNotes = RedactNoteForTenant(ticket.ResolutionNotes),
        ticket.ResolvedAtUtc,
        ticket.TenantConfirmed,
        ticket.DisputeOrReopenReason,
        ticket.CreatedAtUtc,
    };
}
