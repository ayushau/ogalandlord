using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Maintenance;

public class MaintenanceRequest : OrgScopedEntity
{
    public string TicketNumber { get; set; } = string.Empty; // e.g., MNT-2026-0042
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenancyId { get; set; }
    public Guid TenantId { get; set; }
    public Guid SubmittedByUserId { get; set; }
    public MaintenanceCategory Category { get; set; } = MaintenanceCategory.General;
    public MaintenancePriority Priority { get; set; } = MaintenancePriority.Medium;
    public MaintenanceStatus Status { get; set; } = MaintenanceStatus.Submitted;
    public string Title { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsSafetyCriticalEscalated { get; set; }
    public string? AiSuggestedCategory { get; set; }
    public string? AiSuggestedTrade { get; set; }
    public string? AiUrgencyRationale { get; set; }
    public string? AssignedContractorOrStaffName { get; set; }
    public string? AssignedContractorPhone { get; set; }
    public Guid? AssignedToUserId { get; set; }
    public string? ResolutionNotes { get; set; }
    public DateTime? ResolvedAtUtc { get; set; }
    public bool TenantConfirmed { get; set; }
    public DateTime? TenantConfirmedAtUtc { get; set; }
    public string? DisputeOrReopenReason { get; set; }
    public decimal TotalRecordedCost { get; set; } // NUMERIC(18,2)

    public ICollection<MaintenanceAttachment> Attachments { get; set; } = new List<MaintenanceAttachment>();
    public ICollection<MaintenanceAssignment> Assignments { get; set; } = new List<MaintenanceAssignment>();
    public ICollection<MaintenanceUpdate> Updates { get; set; } = new List<MaintenanceUpdate>();
    public ICollection<MaintenanceCost> Costs { get; set; } = new List<MaintenanceCost>();
}

public class MaintenanceAttachment : OrgScopedEntity
{
    public Guid MaintenanceRequestId { get; set; }
    public Guid? StorageFileId { get; set; }
    public string MediaType { get; set; } = "photo"; // photo, video
    public string FileUrl { get; set; } = string.Empty;
    public string? Caption { get; set; }
}

public class MaintenanceAssignment : OrgScopedEntity
{
    public Guid MaintenanceRequestId { get; set; }
    public Guid? AssignedStaffUserId { get; set; }
    public string AssigneeName { get; set; } = string.Empty;
    public string TradeSpecialty { get; set; } = string.Empty;
    public string? ContactPhone { get; set; }
    public Guid AssignedByUserId { get; set; }
    public DateTime AssignedAtUtc { get; set; } = DateTime.UtcNow;
}

public class MaintenanceUpdate : OrgScopedEntity
{
    public Guid MaintenanceRequestId { get; set; }
    public MaintenanceStatus FromStatus { get; set; }
    public MaintenanceStatus ToStatus { get; set; }
    public string Note { get; set; } = string.Empty;
    public Guid ActorUserId { get; set; }
}

public class MaintenanceCost : OrgScopedEntity
{
    public Guid MaintenanceRequestId { get; set; }
    public string Description { get; set; } = string.Empty;
    public decimal Amount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public string? VendorName { get; set; }
    public Guid RecordedByUserId { get; set; }
}
