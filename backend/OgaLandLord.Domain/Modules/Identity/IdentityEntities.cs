using System.Text.Json.Serialization;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Domain.Modules.Identity;

public class User : BaseEntity
{
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    [JsonIgnore]
    public string PasswordHash { get; set; } = string.Empty;
    public bool EmailVerified { get; set; }
    public bool PhoneVerified { get; set; }
    [JsonIgnore]
    public string? EmailVerificationCode { get; set; }
    [JsonIgnore]
    public string? PhoneVerificationCode { get; set; }
    public DateTime? VerificationCodeExpiresAtUtc { get; set; }
    public int VerificationFailedAttempts { get; set; }
    [JsonIgnore]
    public string? PasswordResetToken { get; set; }
    public DateTime? PasswordResetExpiresAtUtc { get; set; }
    public bool MfaEnabled { get; set; }
    [JsonIgnore]
    public string? MfaSecret { get; set; }
    public bool IsSuspended { get; set; }
    public string? SuspensionReason { get; set; }
    public bool DeletionRequested { get; set; }
    public DateTime? DeletionRequestedAtUtc { get; set; }
    public DateTime? LastLoginAtUtc { get; set; }
    public int FailedLoginAttempts { get; set; }
    public DateTime? LockedOutUntilUtc { get; set; }
    public int PasswordResetFailedAttempts { get; set; }

    public UserProfile? Profile { get; set; }
    [JsonIgnore]
    public ICollection<UserSession> Sessions { get; set; } = new List<UserSession>();
    public ICollection<UserDevice> Devices { get; set; } = new List<UserDevice>();
    public ICollection<UserRoleAssignment> RoleAssignments { get; set; } = new List<UserRoleAssignment>();
}

public class UserProfile : BaseEntity
{
    public Guid UserId { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? AvatarUrl { get; set; }
    public string? ResidentialState { get; set; }
    public string? ResidentialCity { get; set; }
    public string? PreferredLanguage { get; set; } = "en-NG";
    public string? NinMasked { get; set; }
    public bool MarketingConsent { get; set; }
    public DateTime? PrivacyAcceptedAtUtc { get; set; }

    public User? User { get; set; }
}

public class UserSession : BaseEntity
{
    public Guid UserId { get; set; }
    [JsonIgnore]
    public string RefreshTokenHash { get; set; } = string.Empty;
    [JsonIgnore]
    public string? ReplacedByTokenHash { get; set; }
    [JsonIgnore]
    public string? PkceCodeChallenge { get; set; }
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public Guid? DeviceId { get; set; }
    public DateTime ExpiresAtUtc { get; set; }
    public bool IsRevoked { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
    public string? RevocationReason { get; set; }

    [JsonIgnore]
    public User? User { get; set; }
}

public class UserDevice : BaseEntity
{
    public Guid UserId { get; set; }
    public string DeviceIdentifier { get; set; } = string.Empty;
    public string DeviceName { get; set; } = string.Empty;
    public string Platform { get; set; } = "web"; // web, android, ios
    public string? AppVersion { get; set; }
    public string? PushToken { get; set; }
    public bool IsRevoked { get; set; }
    public DateTime? RevokedAtUtc { get; set; }
    public DateTime LastActiveAtUtc { get; set; } = DateTime.UtcNow;

    public User? User { get; set; }
}

public class Role : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public SystemRole SystemRole { get; set; }
    public string Description { get; set; } = string.Empty;
    public bool IsPlatformScoped { get; set; }
}

public class Permission : BaseEntity
{
    public string Code { get; set; } = string.Empty; // e.g., properties.write, finance.reconcile
    public string Module { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
}

public class UserRoleAssignment : BaseEntity
{
    public Guid UserId { get; set; }
    public SystemRole Role { get; set; }
    public Guid? OrganisationId { get; set; }
    public Guid? AssignedByUserId { get; set; }

    public User? User { get; set; }
}

public class RegistrationOtpChallenge : BaseEntity
{
    public string Email { get; set; } = string.Empty;
    public string PhoneNumber { get; set; } = string.Empty;
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public SystemRole InitialRole { get; set; } = SystemRole.OrganisationOwner;
    public string? OrganisationName { get; set; }
    [JsonIgnore]
    public string OtpCodeHash { get; set; } = string.Empty;
    public DateTime ExpiresAtUtc { get; set; }
    public int FailedAttempts { get; set; }
    public bool IsVerified { get; set; }
    public DateTime? VerifiedAtUtc { get; set; }
    [JsonIgnore]
    public string? VerificationTokenHash { get; set; }
    public bool IsConsumed { get; set; }
}
