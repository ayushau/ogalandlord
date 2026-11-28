using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Tenancies;

public class Tenant : OrgScopedEntity
{
    public Guid? UserId { get; set; } // Linked global User identity once invitation is accepted
    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string? EmergencyContactName { get; set; }
    public string? EmergencyContactPhone { get; set; }
    public string? EmployerOrOccupation { get; set; }
    public bool PortalConsentAccepted { get; set; }
    public DateTime? PortalConsentAcceptedAtUtc { get; set; }
    public bool ContactVerified { get; set; }
    public bool IsEnabled { get; set; } = true;

    public ICollection<Tenancy> Tenancies { get; set; } = new List<Tenancy>();
}

public class TenantInvitation : OrgScopedEntity
{
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid? DraftTenancyId { get; set; }
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string TokenHash { get; set; } = string.Empty;
    public string InvitationCodePreview { get; set; } = string.Empty; // For UI/dev demo visibility only when created by landlord
    public DateTime ExpiresAtUtc { get; set; }
    public bool IsUsed { get; set; }
    public DateTime? AcceptedAtUtc { get; set; }
    public Guid? AcceptedByUserId { get; set; }
    public bool IsDeactivated { get; set; }
    public DateTime? DeactivatedAtUtc { get; set; }
    public Guid? DeactivatedByUserId { get; set; }
    public Guid InvitedByUserId { get; set; }
}

public class Tenancy : OrgScopedEntity
{
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenantId { get; set; }
    public DateTime StartDateUtc { get; set; }
    public DateTime EndDateUtc { get; set; }
    public decimal RentAmount { get; set; } // NUMERIC(18,2)
    public RentFrequency RentFrequency { get; set; } = RentFrequency.Annual;
    public decimal SecurityDepositAmount { get; set; } // NUMERIC(18,2)
    public decimal ServiceChargeAmount { get; set; } // NUMERIC(18,2)
    public string Currency { get; set; } = "NGN";
    public string? PaymentTerms { get; set; }
    public string? RenewalTerms { get; set; }
    public string? SpecialConditions { get; set; }
    public TenancyStatus Status { get; set; } = TenancyStatus.PendingInvitation;
    public int CurrentTermVersion { get; set; } = 1;
    public DateTime? TerminatedAtUtc { get; set; }
    public string? TerminationReason { get; set; }

    public Tenant? Tenant { get; set; }
    public ICollection<TenancyTerm> Terms { get; set; } = new List<TenancyTerm>();
    public ICollection<TenancyRenewal> Renewals { get; set; } = new List<TenancyRenewal>();
    public ICollection<TenancyDocument> Documents { get; set; } = new List<TenancyDocument>();
}

public class TenancyDocument : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenantId { get; set; }
    public Guid StoredFileId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string DocumentCategory { get; set; } = "OtherTenancyDocument"; // MoveInInspection, GuarantorForm, TenantKycId, PaymentEvidence, HouseRules, AddendumNotice, MoveOutChecklist, OtherTenancyDocument
    public string OriginalFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public string ObjectKey { get; set; } = string.Empty;
    public string? Notes { get; set; }
    public bool IsSharedWithTenant { get; set; } = true;
    public Guid UploadedByUserId { get; set; }
}

public class TenancyTerm : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public int VersionNumber { get; set; }
    public DateTime StartDateUtc { get; set; }
    public DateTime EndDateUtc { get; set; }
    public decimal RentAmount { get; set; }
    public RentFrequency RentFrequency { get; set; }
    public decimal SecurityDepositAmount { get; set; }
    public decimal ServiceChargeAmount { get; set; }
    public string? SpecialConditions { get; set; }
    public Guid RecordedByUserId { get; set; }
}

public class TenancyRenewal : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public int PreviousVersion { get; set; }
    public int NewVersion { get; set; }
    public DateTime PreviousEndDateUtc { get; set; }
    public DateTime NewStartDateUtc { get; set; }
    public DateTime NewEndDateUtc { get; set; }
    public decimal PreviousRentAmount { get; set; }
    public decimal NewRentAmount { get; set; }
    public string? Notes { get; set; }
    public Guid RenewedByUserId { get; set; }
}
