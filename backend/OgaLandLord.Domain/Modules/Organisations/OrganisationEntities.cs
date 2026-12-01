using System.Text.Json.Serialization;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Organisations;

public class Organisation : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string OrganisationType { get; set; } = "Landlord"; // Landlord, PropertyManagementCompany, Agency
    public string? RegistrationNumber { get; set; } // CAC RC/BN
    public string? TaxIdentificationNumber { get; set; }
    public string ContactEmail { get; set; } = string.Empty;
    public string ContactPhone { get; set; } = string.Empty;
    public string? Address { get; set; }
    public string State { get; set; } = "Lagos";
    public string City { get; set; } = "Lagos";
    public Guid OwnerUserId { get; set; }
    public bool IsVerified { get; set; }
    public bool IsActive { get; set; } = true;

    public OrganisationSetting? Settings { get; set; }
    public ICollection<UserOrganisationMembership> Memberships { get; set; } = new List<UserOrganisationMembership>();
    public ICollection<OrganisationStaffInvitation> StaffInvitations { get; set; } = new List<OrganisationStaffInvitation>();
}

public class OrganisationSetting : OrgScopedEntity
{
    public string DefaultCurrency { get; set; } = "NGN";
    public int RentReminderDaysBeforeDue { get; set; } = 14;
    public int TenancyExpiryReminderDays { get; set; } = 60;
    public bool RequireTwoStepPaymentApproval { get; set; }
    public bool AllowTenantGroupChat { get; set; } = true;
    public string? ReceiptPrefix { get; set; } = "OGL-RCP";
    public string? BillingEmail { get; set; }
    public string? SupplementarySettingsJson { get; set; } // JSONB
}

public class UserOrganisationMembership : OrgScopedEntity
{
    public Guid UserId { get; set; }
    public SystemRole Role { get; set; }
    public bool IsActive { get; set; } = true;
    public bool CanAccessAllProperties { get; set; } = true;
    public string? AssignedPropertyIdsJson { get; set; } // JSONB array of Guid for PropertyManager/Officer scoping
    public string? CustomPermissionsJson { get; set; } // JSONB fine-grained overrides
    public DateTime JoinedAtUtc { get; set; } = DateTime.UtcNow;
}

public class OrganisationStaffInvitation : OrgScopedEntity
{
    public string Email { get; set; } = string.Empty;
    public string? FullName { get; set; }
    public SystemRole Role { get; set; }
    [JsonIgnore]
    public string TokenHash { get; set; } = string.Empty;
    public bool CanAccessAllProperties { get; set; }
    public string? AssignedPropertyIdsJson { get; set; }
    public Guid InvitedByUserId { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public bool IsAccepted { get; set; }
    public DateTime? AcceptedAtUtc { get; set; }
}
