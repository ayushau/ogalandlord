using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Agreements;

public class AgreementTemplate : BaseEntity
{
    public Guid? OrganisationId { get; set; } // Null = platform-wide reviewed template
    public string Title { get; set; } = string.Empty;
    public string ApplicableState { get; set; } = "Lagos"; // e.g., Lagos Tenancy Law, FCT Abuja, Rivers, General Nigeria
    public PropertyType ApplicablePropertyType { get; set; } = PropertyType.FlatApartment;
    public string ContentMarkdown { get; set; } = string.Empty;
    public bool IsReviewedStandard { get; set; } = true;
    public string LegalJurisdictionNote { get; set; } = "Subject to applicable Nigerian State Tenancy Laws. Not a substitute for independent legal counsel.";
    public bool IsActive { get; set; } = true;
}

public class Agreement : OrgScopedEntity
{
    public Guid TenancyId { get; set; }
    public Guid PropertyId { get; set; }
    public Guid UnitId { get; set; }
    public Guid TenantId { get; set; }
    public Guid? TemplateId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string GoverningState { get; set; } = "Lagos";
    public AgreementStatus Status { get; set; } = AgreementStatus.Draft;
    public int CurrentVersion { get; set; } = 1;
    public DateTime EffectiveFromUtc { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public string? ExternalESignEnvelopeId { get; set; }

    public ICollection<AgreementVersion> Versions { get; set; } = new List<AgreementVersion>();
    public ICollection<AgreementAcknowledgement> Acknowledgements { get; set; } = new List<AgreementAcknowledgement>();
}

public class AgreementVersion : OrgScopedEntity
{
    public Guid AgreementId { get; set; }
    public int VersionNumber { get; set; }
    public string ContentBody { get; set; } = string.Empty;
    public Guid? UploadedFileId { get; set; }
    public string? DocumentUrl { get; set; }
    public string? ChangeSummary { get; set; }
    public Guid CreatedByUserId { get; set; }
}

public class AgreementAcknowledgement : OrgScopedEntity
{
    public Guid AgreementId { get; set; }
    public int VersionNumber { get; set; }
    public Guid UserId { get; set; }
    public string SignerRole { get; set; } = "Tenant"; // Tenant, Landlord
    public string SignerFullName { get; set; } = string.Empty;
    public string? IpAddress { get; set; }
    public DateTime AcknowledgedAtUtc { get; set; } = DateTime.UtcNow;
    public string Statement { get; set; } = "I have reviewed and acknowledged the terms of this tenancy agreement version.";
}
