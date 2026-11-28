using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Identity;
using OgaLandLord.Domain.Modules.Organisations;
using OgaLandLord.Domain.Modules.Subscriptions;

namespace OgaLandLord.Api.Controllers;

[ApiController]
[Route("api/v1")]
public class IdentityAndOrganisationController : ControllerBase
{
    private readonly IAppDbContext _db;
    private readonly IPasswordHasher _hasher;
    private readonly ITokenService _tokens;
    private readonly ICurrentUserContext _currentUser;
    private readonly IAuditService _audit;
    private readonly IEmailService _email;
    private readonly IFileStorageService _storage;
    private readonly IConfiguration? _config;

    public IdentityAndOrganisationController(
        IAppDbContext db,
        IPasswordHasher hasher,
        ITokenService tokens,
        ICurrentUserContext currentUser,
        IAuditService audit,
        IEmailService email,
        IFileStorageService storage,
        IConfiguration? config = null)
    {
        _db = db;
        _hasher = hasher;
        _tokens = tokens;
        _currentUser = currentUser;
        _audit = audit;
        _email = email;
        _storage = storage;
        _config = config;
    }

    private static string GenerateSixDigitOtp() =>
        RandomNumberGenerator.GetInt32(100000, 1000000).ToString();

    private static bool FixedTimeStringEquals(string left, string right)
    {
        byte[] a = Encoding.UTF8.GetBytes(left);
        byte[] b = Encoding.UTF8.GetBytes(right);
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }

    private bool MatchesStoredOtpCode(string? storedCodeOrHash, string candidateCode)
    {
        if (string.IsNullOrWhiteSpace(storedCodeOrHash) || string.IsNullOrWhiteSpace(candidateCode))
            return false;

        string trimmed = candidateCode.Trim();
        string candidateHash = _tokens.ComputeSha256(trimmed);
        return FixedTimeStringEquals(storedCodeOrHash, candidateHash) ||
               FixedTimeStringEquals(storedCodeOrHash, trimmed);
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/register/send-otp")]
    public async Task<ActionResult<ApiEnvelope<object>>> SendRegistrationOtp([FromBody] SendRegistrationOtpRequest req, CancellationToken ct)
    {
        var email = req.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var phone = req.PhoneNumber?.Trim() ?? string.Empty;
        var firstName = req.FirstName?.Trim() ?? string.Empty;
        var lastName = req.LastName?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(firstName) || string.IsNullOrWhiteSpace(lastName))
            throw new InvalidOperationException("Please enter your first name and last name.");
        if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
            throw new InvalidOperationException("Please enter a valid email address.");
        if (string.IsNullOrWhiteSpace(phone))
            throw new InvalidOperationException("Please enter your phone number.");

        if (await _db.Users.AnyAsync(u => u.Email == email || u.PhoneNumber == phone, ct))
            throw new InvalidOperationException("An account with this email or phone number already exists. Please sign in instead.");

        var priorPending = await _db.RegistrationOtpChallenges
            .Where(c => c.Email == email && !c.IsConsumed)
            .ToListAsync(ct);
        foreach (var old in priorPending)
        {
            old.IsConsumed = true;
        }

        string otp = GenerateSixDigitOtp();
        var challenge = new RegistrationOtpChallenge
        {
            Email = email,
            PhoneNumber = phone,
            FirstName = firstName,
            LastName = lastName,
            InitialRole = req.InitialRole,
            OrganisationName = req.OrganisationName?.Trim(),
            OtpCodeHash = _tokens.ComputeSha256(otp),
            ExpiresAtUtc = DateTime.UtcNow.AddMinutes(15)
        };
        _db.RegistrationOtpChallenges.Add(challenge);
        await _db.SaveChangesAsync(ct);

        var (sent, _) = await _email.SendTemplatedEmailAsync(
            email,
            $"Your OgaLandLord® Registration Code: {otp}",
            "otp-verification.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = $"{firstName} {lastName}",
                ["Purpose"] = "New Account Registration",
                ["OtpCode"] = otp,
                ["ExpiryMinutes"] = "15"
            }, ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { ChallengeId = challenge.Id, Email = email, ExpiresInMinutes = 15, EmailSent = sent },
            $"A 6-digit verification code has been sent to {email}."));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/register/verify-otp")]
    public async Task<ActionResult<ApiEnvelope<object>>> VerifyRegistrationOtp([FromBody] VerifyRegistrationOtpRequest req, CancellationToken ct)
    {
        var email = req.Email?.Trim().ToLowerInvariant() ?? string.Empty;
        var code = req.OtpCode?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(code))
            throw new InvalidOperationException("Please enter the 6-digit verification code sent to your email.");

        var challenge = await _db.RegistrationOtpChallenges
            .Where(c => c.Email == email && !c.IsConsumed)
            .OrderByDescending(c => c.CreatedAtUtc)
            .FirstOrDefaultAsync(ct)
            ?? throw new InvalidOperationException("Verification session not found or expired. Please request a new code.");

        if (challenge.ExpiresAtUtc < DateTime.UtcNow)
            throw new InvalidOperationException("Your verification code has expired. Please click Resend Code.");

        if (challenge.FailedAttempts >= 5)
            throw new InvalidOperationException("Too many incorrect attempts. Please request a new verification code.");

        if (!FixedTimeStringEquals(_tokens.ComputeSha256(code), challenge.OtpCodeHash))
        {
            challenge.FailedAttempts += 1;
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Incorrect verification code. Please check your email and try again.");
        }

        string registrationToken = _tokens.GenerateSecureRandomToken(32);
        challenge.IsVerified = true;
        challenge.VerifiedAtUtc = DateTime.UtcNow;
        challenge.VerificationTokenHash = _tokens.ComputeSha256(registrationToken);
        challenge.ExpiresAtUtc = DateTime.UtcNow.AddMinutes(30);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { Verified = true, Email = email, RegistrationToken = registrationToken },
            "Email verified. Please create your password to finish registering."));
    }

    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/register")]
    public async Task<ActionResult<ApiEnvelope<AuthTokensDto>>> Register([FromBody] RegisterRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var phone = req.PhoneNumber.Trim();

        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 8)
            throw new InvalidOperationException("Valid email and password (minimum 8 characters) are required.");

        if (req.ConfirmPassword is not null && req.Password != req.ConfirmPassword)
            throw new InvalidOperationException("Password and confirm password do not match.");

        if (string.IsNullOrWhiteSpace(req.RegistrationToken))
            throw new InvalidOperationException("Please verify your email address with the 6-digit OTP before creating your password.");

        string incomingTokenHash = _tokens.ComputeSha256(req.RegistrationToken.Trim());
        var verifiedChallenge = await _db.RegistrationOtpChallenges
            .Where(c => c.Email == email && c.IsVerified && !c.IsConsumed && c.VerificationTokenHash == incomingTokenHash)
            .OrderByDescending(c => c.VerifiedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (verifiedChallenge is null || verifiedChallenge.ExpiresAtUtc < DateTime.UtcNow)
            throw new InvalidOperationException("Your email verification session has expired. Please verify your email again.");

        if (await _db.Users.AnyAsync(u => u.Email == email || u.PhoneNumber == phone, ct))
            throw new InvalidOperationException("An account with this email or phone number already exists.");

        verifiedChallenge.IsConsumed = true;

        string phoneOtp = GenerateSixDigitOtp();

        var user = new User
        {
            Email = email,
            PhoneNumber = phone,
            PasswordHash = _hasher.HashPassword(req.Password),
            EmailVerified = true,
            EmailVerificationCode = null,
            PhoneVerificationCode = _tokens.ComputeSha256(phoneOtp),
            VerificationCodeExpiresAtUtc = DateTime.UtcNow.AddMinutes(30),
            LastLoginAtUtc = DateTime.UtcNow
        };
        _db.Users.Add(user);

        _db.UserProfiles.Add(new UserProfile
        {
            UserId = user.Id,
            FirstName = req.FirstName.Trim(),
            LastName = req.LastName.Trim(),
            ResidentialState = req.State ?? "Lagos",
            ResidentialCity = req.City ?? "Lagos",
            MarketingConsent = req.MarketingConsent,
            PrivacyAcceptedAtUtc = DateTime.UtcNow
        });

        var effectiveRole = req.InitialRole is SystemRole.PlatformAdministrator or SystemRole.SupportAdministrator
            ? SystemRole.ProspectiveTenant
            : req.InitialRole;

        _db.UserRoleAssignments.Add(new UserRoleAssignment { UserId = user.Id, Role = effectiveRole });

        Guid? createdOrgId = null;
        string? resolvedOrgName = null;
        if (effectiveRole == SystemRole.OrganisationOwner || !string.IsNullOrWhiteSpace(req.OrganisationName))
        {
            var orgName = string.IsNullOrWhiteSpace(req.OrganisationName)
                ? $"{req.FirstName.Trim()} {req.LastName.Trim()} Properties"
                : req.OrganisationName.Trim();
            resolvedOrgName = orgName;

            var org = new Organisation
            {
                Name = orgName,
                Slug = $"{orgName.ToLowerInvariant().Replace(" ", "-")}-{Guid.NewGuid().ToString("N")[..5]}",
                OrganisationType = "Landlord",
                ContactEmail = email,
                ContactPhone = phone,
                State = req.State ?? "Lagos",
                City = req.City ?? "Lagos",
                OwnerUserId = user.Id
            };
            createdOrgId = org.Id;
            _db.Organisations.Add(org);
            _db.OrganisationSettings.Add(new OrganisationSetting { OrganisationId = org.Id });
            _db.UserOrganisationMemberships.Add(new UserOrganisationMembership
            {
                OrganisationId = org.Id,
                UserId = user.Id,
                Role = SystemRole.OrganisationOwner,
                CanAccessAllProperties = true
            });

            var defaultLandlordPlan = await _db.SubscriptionPlans
                .FirstOrDefaultAsync(p => p.IsActive && p.Audience == "Landlord" && p.IsFreemium, ct)
                ?? await _db.SubscriptionPlans.FirstOrDefaultAsync(p => p.Code == "STARTER", ct);
            if (defaultLandlordPlan is not null)
            {
                _db.OrganisationSubscriptions.Add(new OrganisationSubscription
                {
                    OrganisationId = org.Id,
                    SubscriptionPlanId = defaultLandlordPlan.Id,
                    BillingCycle = defaultLandlordPlan.IsFreemium ? "Free Forever" : "Annual",
                    Status = "Active",
                    StartsAtUtc = DateTime.UtcNow,
                    ExpiresAtUtc = defaultLandlordPlan.IsFreemium ? DateTime.UtcNow.AddYears(25) : DateTime.UtcNow.AddDays(14)
                });
            }
        }

        _audit.EnqueueAudit("User.Registered", nameof(User), user.Id.ToString(), null, user.Id);
        await _db.SaveChangesAsync(ct);

        await _storage.EnsureEntityFoldersAsync(user.Id, createdOrgId, ct);

        var (welcomeSubject, welcomeTemplate, destPath, roleDisplayName) = effectiveRole switch
        {
            SystemRole.OrganisationOwner or
            SystemRole.OrganisationAdministrator or
            SystemRole.PropertyManager or
            SystemRole.FinanceOfficer or
            SystemRole.MaintenanceOfficer or
            SystemRole.PropertyAgent => (
                "Welcome to OgaLandLord® — Your Landlord & Property Management Suite is Ready",
                "registration-welcome-landlord.html",
                "/landlord",
                "Landlord & Property Manager"),

            SystemRole.Tenant => (
                "Welcome to OgaLandLord® — Your Free Tenant Portal is Ready",
                "registration-welcome-tenant.html",
                "/tenant",
                "Existing Tenant"),

            _ => (
                "Welcome to OgaLandLord® — Your Tenant Portal & AI House Hunting Are Ready",
                "registration-welcome-prospective-tenant.html",
                "/tenant",
                "Tenant")
        };

        await _email.SendTemplatedEmailAsync(
            user.Email,
            welcomeSubject,
            welcomeTemplate,
            new Dictionary<string, string>
            {
                ["RecipientName"] = $"{req.FirstName.Trim()} {req.LastName.Trim()}",
                ["RecipientEmail"] = user.Email,
                ["RoleDisplayName"] = roleDisplayName,
                ["OrganisationName"] = resolvedOrgName ?? $"{req.FirstName.Trim()} {req.LastName.Trim()} Portfolio",
                ["ActionUrl"] = $"http://127.0.0.1:5173{destPath}"
            }, ct);

        var tokens = await IssueSessionTokensAsync(user, null, null, null, "web", ct);
        return Ok(new ApiEnvelope<AuthTokensDto>(true, tokens, "Registration complete. Welcome to OgaLandLord.", null, _currentUser.CorrelationId));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/send-otp")]
    public async Task<ActionResult<ApiEnvelope<object>>> SendOtp([FromBody] SendOtpRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
        if (user is null)
        {
            // Avoid account enumeration while keeping consistent client contract
            return Ok(new ApiEnvelope<object>(true, new { EmailSent = true, SmtpStatus = "DispatchedIfRegistered" }, "If an account exists for that email, an OTP has been dispatched."));
        }

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        string otp = GenerateSixDigitOtp();
        user.EmailVerificationCode = _tokens.ComputeSha256(otp);
        user.VerificationCodeExpiresAtUtc = DateTime.UtcNow.AddMinutes(15);
        await _db.SaveChangesAsync(ct);

        var (sent, resp) = await _email.SendTemplatedEmailAsync(
            user.Email,
            $"Your OgaLandLord® OTP Code: {otp}",
            "otp-verification.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : user.Email,
                ["Purpose"] = req.Purpose,
                ["OtpCode"] = otp,
                ["ExpiryMinutes"] = "15"
            }, ct);

        return Ok(new ApiEnvelope<object>(true, new { EmailSent = sent, SmtpStatus = resp }, "OTP dispatched to your email address."));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/forgot-password")]
    public async Task<ActionResult<ApiEnvelope<object>>> ForgotPassword([FromBody] ForgotPasswordRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);

        // Return consistent response to prevent email enumeration while sending reset token if user exists
        if (user is not null)
        {
            var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
            string resetCode = GenerateSixDigitOtp();
            user.PasswordResetToken = _tokens.ComputeSha256(resetCode);
            user.PasswordResetExpiresAtUtc = DateTime.UtcNow.AddMinutes(30);
            user.PasswordResetFailedAttempts = 0;
            _audit.EnqueueAudit("User.PasswordResetRequested", nameof(User), user.Id.ToString(), null, user.Id);
            await _db.SaveChangesAsync(ct);

            string webBase = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');
            await _email.SendTemplatedEmailAsync(
                user.Email,
                "Reset Your OgaLandLord® Password",
                "forgot-password.html",
                new Dictionary<string, string>
                {
                    ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : user.Email,
                    ["RecipientEmail"] = user.Email,
                    ["ResetToken"] = resetCode,
                    ["ExpiryMinutes"] = "30",
                    ["ActionUrl"] = $"{webBase}/login?mode=reset&email={Uri.EscapeDataString(user.Email)}"
                }, ct);
        }

        return Ok(new ApiEnvelope<object>(true, null, "If an account exists for that email, a password reset code has been sent."));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/reset-password")]
    public async Task<ActionResult<ApiEnvelope<object>>> ResetPassword([FromBody] ResetPasswordRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword.Length < 8)
            throw new InvalidOperationException("New password must be at least 8 characters.");

        var email = req.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email, ct)
                   ?? throw new InvalidOperationException("Invalid or expired password reset code.");

        if (user.PasswordResetFailedAttempts >= 5 ||
            string.IsNullOrWhiteSpace(user.PasswordResetToken) ||
            !user.PasswordResetExpiresAtUtc.HasValue ||
            user.PasswordResetExpiresAtUtc.Value < DateTime.UtcNow)
        {
            user.PasswordResetToken = null;
            user.PasswordResetExpiresAtUtc = null;
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Invalid or expired password reset code.");
        }

        string incomingHash = _tokens.ComputeSha256((req.ResetToken ?? string.Empty).Trim());
        if (!FixedTimeStringEquals(incomingHash, user.PasswordResetToken))
        {
            user.PasswordResetFailedAttempts += 1;
            if (user.PasswordResetFailedAttempts >= 5)
            {
                user.PasswordResetToken = null;
                user.PasswordResetExpiresAtUtc = null;
                _audit.LogSecurityEvent("PasswordResetBruteForceBlocked", "Warning", $"Invalidated password reset token after 5 failed attempts for {user.Email}.", user.Id);
            }
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Invalid or expired password reset code.");
        }

        user.PasswordHash = _hasher.HashPassword(req.NewPassword);
        user.PasswordResetToken = null;
        user.PasswordResetExpiresAtUtc = null;
        user.PasswordResetFailedAttempts = 0;
        user.FailedLoginAttempts = 0;
        user.LockedOutUntilUtc = null;

        // Revoke all prior refresh sessions on password change
        var sessions = await _db.UserSessions.Where(s => s.UserId == user.Id && !s.IsRevoked).ToListAsync(ct);
        foreach (var s in sessions)
        {
            s.IsRevoked = true;
            s.RevokedAtUtc = DateTime.UtcNow;
            s.RevocationReason = "PasswordReset";
        }

        _audit.EnqueueAudit("User.PasswordResetCompleted", nameof(User), user.Id.ToString(), null, user.Id);
        await _db.SaveChangesAsync(ct);

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        string webBase = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');
        await _email.SendTemplatedEmailAsync(
            user.Email,
            "OgaLandLord® Security Confirmation — Password Changed",
            "password-changed.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : user.Email,
                ["RecipientEmail"] = user.Email,
                ["ChangedAtUtc"] = DateTime.UtcNow.ToString("dd MMM yyyy HH:mm:ss"),
                ["ActionUrl"] = $"{webBase}/login?mode=forgot"
            }, ct);

        return Ok(new ApiEnvelope<object>(true, null, "Password successfully reset. Confirmation email sent."));
    }

    [Authorize]
    [HttpPost("auth/change-password")]
    public async Task<ActionResult<ApiEnvelope<object>>> ChangePassword([FromBody] ChangePasswordRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.NewPassword) || req.NewPassword.Length < 8)
            throw new InvalidOperationException("New password must be at least 8 characters.");

        var user = await _db.Users.FirstAsync(u => u.Id == _currentUser.UserId!.Value, ct);
        if (!_hasher.VerifyPassword(req.CurrentPassword, user.PasswordHash))
            throw new InvalidOperationException("Current password is incorrect.");

        user.PasswordHash = _hasher.HashPassword(req.NewPassword);

        var sessions = await _db.UserSessions.Where(s => s.UserId == user.Id && !s.IsRevoked).ToListAsync(ct);
        foreach (var s in sessions)
        {
            s.IsRevoked = true;
            s.RevokedAtUtc = DateTime.UtcNow;
            s.RevocationReason = "PasswordChanged";
        }

        _audit.EnqueueAudit("User.PasswordChanged", nameof(User), user.Id.ToString(), null, user.Id);
        await _db.SaveChangesAsync(ct);

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        await _email.SendTemplatedEmailAsync(
            user.Email,
            "OgaLandLord® Security Confirmation — Password Changed",
            "password-changed.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : user.Email,
                ["RecipientEmail"] = user.Email,
                ["ChangedAtUtc"] = DateTime.UtcNow.ToString("dd MMM yyyy HH:mm:ss"),
                ["ActionUrl"] = "http://127.0.0.1:5173/login?mode=forgot"
            }, ct);

        return Ok(new ApiEnvelope<object>(true, null, "Password changed successfully and confirmation email dispatched."));
    }

    private static readonly HashSet<string> SeededNonAdminDemoEmails = new(StringComparer.OrdinalIgnoreCase)
    {
        "abiola.sheikh+2@gmail.com",
        "abiola.sheikh+3@gmail.com",
        "abiola.sheikh+4@gmail.com",
        "abiola.sheikh+5@gmail.com",
        "abiola.sheikh+past@gmail.com"
    };

    private static readonly HashSet<string> SeededNonAdminDemoPhones = new(StringComparer.OrdinalIgnoreCase)
    {
        "+2348020000002",
        "+2348030000003",
        "+2348040000004",
        "+2348050000005",
        "+2348091112233"
    };

    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/login")]
    public async Task<ActionResult<ApiEnvelope<AuthTokensDto>>> Login([FromBody] LoginRequest req, CancellationToken ct)
    {
        var key = req.EmailOrPhone.Trim().ToLowerInvariant();
        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == key || u.PhoneNumber == req.EmailOrPhone.Trim(), ct);

        if (user is not null && user.LockedOutUntilUtc.HasValue && user.LockedOutUntilUtc.Value > DateTime.UtcNow)
        {
            _audit.LogSecurityEvent("LockedAccountLoginBlocked", "Warning", $"Blocked login attempt during active lockout for {user.Email}.", user.Id);
            await _db.SaveChangesAsync(ct);
            return StatusCode(423, new ApiEnvelope<AuthTokensDto>(
                false,
                null,
                "Account temporarily locked due to multiple failed sign-in attempts. Please wait 15 minutes or reset your password.",
                "ACCOUNT_LOCKED",
                _currentUser.CorrelationId));
        }

        if (isLiveMode && user is not null)
        {
            bool isPlatformAdmin = await _db.UserRoleAssignments.AsNoTracking()
                .AnyAsync(r => r.UserId == user.Id && r.Role == SystemRole.PlatformAdministrator, ct);

            if (!isPlatformAdmin &&
                (SeededNonAdminDemoEmails.Contains(user.Email) || SeededNonAdminDemoPhones.Contains(user.PhoneNumber)))
            {
                _audit.LogSecurityEvent("DemoLoginBlockedInLive", "Warning", $"Blocked demo persona login attempt for {user.Email} in Live mode.", user.Id);
                await _db.SaveChangesAsync(ct);
                return StatusCode(403, new ApiEnvelope<AuthTokensDto>(
                    false,
                    null,
                    "Demo accounts are disabled while OgaLandLord is in Live mode. Please sign in with your registered account or create a new account.",
                    "DEMO_DISABLED_IN_LIVE",
                    _currentUser.CorrelationId));
            }
        }

        if (user is null || !_hasher.VerifyPassword(req.Password, user.PasswordHash))
        {
            if (user is not null)
            {
                user.FailedLoginAttempts += 1;
                if (user.FailedLoginAttempts >= 5)
                {
                    user.LockedOutUntilUtc = DateTime.UtcNow.AddMinutes(15);
                    _audit.LogSecurityEvent("AccountLockedOut", "Warning", $"Locked account {user.Email} for 15 minutes after {user.FailedLoginAttempts} failed login attempts.", user.Id);
                }
            }
            _audit.LogSecurityEvent("FailedLogin", "Warning", $"Failed login attempt for {key}", user?.Id);
            await _db.SaveChangesAsync(ct);
            return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Invalid credentials.", "INVALID_CREDENTIALS", _currentUser.CorrelationId));
        }

        if (user.IsSuspended)
            return StatusCode(403, new ApiEnvelope<AuthTokensDto>(false, null, $"Account suspended: {user.SuspensionReason}", "ACCOUNT_SUSPENDED", _currentUser.CorrelationId));

        if (user.MfaEnabled)
        {
            string mfaInput = req.MfaCode?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(mfaInput))
            {
                _audit.LogSecurityEvent("MfaMissingBlocked", "Warning", $"MFA code omitted during login for {user.Email}.", user.Id);
                await _db.SaveChangesAsync(ct);
                return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Multi-factor authentication code is required for this account.", "MFA_REQUIRED", _currentUser.CorrelationId));
            }

            bool allowDevSandboxMfa = !isLiveMode && (_config?.GetValue("Security:AllowSandboxTestCodesInDev", true) ?? true);
            bool validDevMfa = allowDevSandboxMfa && FixedTimeStringEquals(mfaInput, "123456");
            bool validIssuedOtp = (!user.VerificationCodeExpiresAtUtc.HasValue || user.VerificationCodeExpiresAtUtc.Value >= DateTime.UtcNow) &&
                                  MatchesStoredOtpCode(user.EmailVerificationCode, mfaInput);

            if (!validDevMfa && !validIssuedOtp)
            {
                user.FailedLoginAttempts += 1;
                if (user.FailedLoginAttempts >= 5)
                    user.LockedOutUntilUtc = DateTime.UtcNow.AddMinutes(15);
                _audit.LogSecurityEvent("MfaFailed", "Warning", $"Invalid MFA code submitted for {user.Email}.", user.Id);
                await _db.SaveChangesAsync(ct);
                return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Invalid or expired multi-factor authentication code.", "INVALID_MFA", _currentUser.CorrelationId));
            }

            if (validIssuedOtp)
            {
                user.EmailVerificationCode = null;
                user.VerificationCodeExpiresAtUtc = null;
            }
        }

        user.FailedLoginAttempts = 0;
        user.LockedOutUntilUtc = null;
        user.LastLoginAtUtc = DateTime.UtcNow;

        Guid? deviceId = null;
        if (!string.IsNullOrWhiteSpace(req.DeviceIdentifier))
        {
            var dev = await _db.UserDevices.FirstOrDefaultAsync(d => d.UserId == user.Id && d.DeviceIdentifier == req.DeviceIdentifier, ct);
            if (dev is null)
            {
                dev = new UserDevice
                {
                    UserId = user.Id,
                    DeviceIdentifier = req.DeviceIdentifier,
                    DeviceName = req.DeviceName ?? "Client Device",
                    Platform = req.Platform
                };
                _db.UserDevices.Add(dev);
            }
            else if (dev.IsRevoked)
            {
                throw new UnauthorizedAccessException("This device has been revoked.");
            }
            else
            {
                dev.LastActiveAtUtc = DateTime.UtcNow;
            }
            deviceId = dev.Id;
        }

        var tokens = await IssueSessionTokensAsync(user, req.PkceCodeChallenge, deviceId, req.DeviceName, req.Platform, ct);
        return Ok(new ApiEnvelope<AuthTokensDto>(true, tokens, "Login successful.", null, _currentUser.CorrelationId));
    }

    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/refresh")]
    public async Task<ActionResult<ApiEnvelope<AuthTokensDto>>> Refresh([FromBody] RefreshTokenRequest req, CancellationToken ct)
    {
        var hash = _tokens.ComputeSha256(req.RefreshToken.Trim());
        var session = await _db.UserSessions.FirstOrDefaultAsync(s => s.RefreshTokenHash == hash, ct);

        if (session is null || session.IsRevoked || session.ExpiresAtUtc <= DateTime.UtcNow)
            return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Refresh token is invalid or expired.", "SESSION_EXPIRED", _currentUser.CorrelationId));

        if (!string.IsNullOrWhiteSpace(session.PkceCodeChallenge))
        {
            if (string.IsNullOrWhiteSpace(req.PkceCodeVerifier) || !_tokens.VerifyPkceS256(req.PkceCodeVerifier, session.PkceCodeChallenge))
                return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "PKCE verifier mismatch.", "PKCE_FAILED", _currentUser.CorrelationId));
        }

        var user = await _db.Users.FirstAsync(u => u.Id == session.UserId, ct);
        if (user.IsSuspended)
            return StatusCode(403, new ApiEnvelope<AuthTokensDto>(false, null, "Account suspended.", "ACCOUNT_SUSPENDED", _currentUser.CorrelationId));

        session.IsRevoked = true;
        session.RevokedAtUtc = DateTime.UtcNow;
        session.RevocationReason = "Rotated";

        var tokens = await IssueSessionTokensAsync(user, null, session.DeviceId, null, "web", ct);
        session.ReplacedByTokenHash = _tokens.ComputeSha256(tokens.RefreshToken);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<AuthTokensDto>(true, tokens, "Token rotated.", null, _currentUser.CorrelationId));
    }

    [Authorize]
    [HttpPost("auth/logout")]
    public async Task<ActionResult<ApiEnvelope<object>>> Logout(CancellationToken ct)
    {
        if (_currentUser.UserId.HasValue)
        {
            var activeSessions = await _db.UserSessions
                .Where(s => s.UserId == _currentUser.UserId.Value && !s.IsRevoked)
                .ToListAsync(ct);
            foreach (var s in activeSessions)
            {
                s.IsRevoked = true;
                s.RevokedAtUtc = DateTime.UtcNow;
                s.RevocationReason = "UserLogout";
            }
            await _db.SaveChangesAsync(ct);
        }
        return Ok(new ApiEnvelope<object>(true, null, "Logged out and sessions revoked."));
    }

    [Authorize]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/verify")]
    public async Task<ActionResult<ApiEnvelope<object>>> VerifyContact([FromBody] VerifyContactRequest req, CancellationToken ct)
    {
        string code = req.Code?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(code))
            throw new InvalidOperationException("Verification code is required.");

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;
        bool allowDevSandboxCode = !isLiveMode && (_config?.GetValue("Security:AllowSandboxTestCodesInDev", true) ?? true);

        var user = await _db.Users.FirstAsync(u => u.Id == _currentUser.UserId!.Value, ct);
        bool notExpired = !user.VerificationCodeExpiresAtUtc.HasValue || user.VerificationCodeExpiresAtUtc.Value >= DateTime.UtcNow;

        if (string.Equals(req.Channel, "email", StringComparison.OrdinalIgnoreCase))
        {
            bool validDev = allowDevSandboxCode && FixedTimeStringEquals(code, "246810");
            bool validStored = notExpired && MatchesStoredOtpCode(user.EmailVerificationCode, code);
            if (!validDev && !validStored)
                throw new InvalidOperationException("Invalid or expired email verification OTP.");

            user.EmailVerified = true;
            user.EmailVerificationCode = null;
        }
        else if (string.Equals(req.Channel, "phone", StringComparison.OrdinalIgnoreCase))
        {
            bool validDev = allowDevSandboxCode && FixedTimeStringEquals(code, "246810");
            bool validStored = notExpired && MatchesStoredOtpCode(user.PhoneVerificationCode, code);
            if (!validDev && !validStored)
                throw new InvalidOperationException("Invalid or expired phone verification OTP.");

            user.PhoneVerified = true;
            user.PhoneVerificationCode = null;
        }
        else
        {
            throw new InvalidOperationException("Unsupported verification channel. Use 'email' or 'phone'.");
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, null, $"{req.Channel} verified."));
    }

    [Authorize]
    [HttpGet("auth/me")]
    public async Task<ActionResult<ApiEnvelope<UserSummaryDto>>> Me(CancellationToken ct)
    {
        var user = await _db.Users.AsNoTracking().FirstAsync(u => u.Id == _currentUser.UserId!.Value, ct);
        var summary = await BuildUserSummaryAsync(user, ct);
        return Ok(new ApiEnvelope<UserSummaryDto>(true, summary));
    }

    [Authorize]
    [HttpGet("devices")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetDevices(CancellationToken ct)
    {
        var list = await _db.UserDevices.AsNoTracking()
            .Where(d => d.UserId == _currentUser.UserId!.Value)
            .OrderByDescending(d => d.LastActiveAtUtc)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [Authorize]
    [HttpPost("devices")]
    public async Task<ActionResult<ApiEnvelope<object>>> RegisterDevice([FromBody] RegisterDeviceRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var existing = await _db.UserDevices.FirstOrDefaultAsync(d => d.UserId == uid && d.DeviceIdentifier == req.DeviceIdentifier, ct);
        if (existing is null)
        {
            existing = new UserDevice
            {
                UserId = uid,
                DeviceIdentifier = req.DeviceIdentifier,
                DeviceName = req.DeviceName,
                Platform = req.Platform,
                AppVersion = req.AppVersion,
                PushToken = req.PushToken
            };
            _db.UserDevices.Add(existing);
        }
        else
        {
            existing.DeviceName = req.DeviceName;
            existing.AppVersion = req.AppVersion;
            existing.PushToken = req.PushToken;
            existing.LastActiveAtUtc = DateTime.UtcNow;
        }
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, existing, "Device registered."));
    }

    [Authorize]
    [HttpDelete("devices/{id:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> RevokeDevice(Guid id, CancellationToken ct)
    {
        var dev = await _db.UserDevices.FirstOrDefaultAsync(d => d.Id == id && d.UserId == _currentUser.UserId!.Value, ct)
                  ?? throw new KeyNotFoundException("Device not found.");
        dev.IsRevoked = true;
        dev.RevokedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, null, "Device revoked."));
    }

    [Authorize]
    [HttpGet("organisations")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyOrganisations(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var orgs = await (
            from m in _db.UserOrganisationMemberships.AsNoTracking()
            join o in _db.Organisations.AsNoTracking() on m.OrganisationId equals o.Id
            where m.UserId == uid && m.IsActive
            select new
            {
                o.Id,
                o.Name,
                o.Slug,
                o.OrganisationType,
                o.ContactEmail,
                o.ContactPhone,
                o.State,
                o.City,
                o.Address,
                o.RegistrationNumber,
                o.IsVerified,
                MemberRole = m.Role.ToString(),
                m.CanAccessAllProperties
            }).ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, orgs));
    }

    [Authorize]
    [HttpPost("organisations")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateOrganisation([FromBody] CreateOrganisationRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var org = new Organisation
        {
            Name = req.Name.Trim(),
            Slug = $"{req.Name.Trim().ToLowerInvariant().Replace(" ", "-")}-{Guid.NewGuid().ToString("N")[..5]}",
            OrganisationType = req.OrganisationType,
            ContactEmail = req.ContactEmail,
            ContactPhone = req.ContactPhone,
            State = req.State,
            City = req.City,
            Address = req.Address,
            RegistrationNumber = req.RegistrationNumber,
            OwnerUserId = uid
        };
        _db.Organisations.Add(org);
        _db.OrganisationSettings.Add(new OrganisationSetting { OrganisationId = org.Id });
        _db.UserOrganisationMemberships.Add(new UserOrganisationMembership
        {
            OrganisationId = org.Id,
            UserId = uid,
            Role = SystemRole.OrganisationOwner,
            CanAccessAllProperties = true
        });
        _db.UserRoleAssignments.Add(new UserRoleAssignment { UserId = uid, Role = SystemRole.OrganisationOwner, OrganisationId = org.Id });
        _audit.EnqueueAudit("Organisation.Created", nameof(Organisation), org.Id.ToString(), org.Id, uid);
        await _db.SaveChangesAsync(ct);
        await _storage.EnsureEntityFoldersAsync(null, org.Id, ct);
        return Ok(new ApiEnvelope<object>(true, org, "Organisation created and GCS storage folders provisioned."));
    }

    [Authorize]
    [HttpGet("organisations/{id:guid}/staff")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetOrganisationStaff(Guid id, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, id, ct);
        var staff = await (
            from m in _db.UserOrganisationMemberships.AsNoTracking()
            join u in _db.Users.AsNoTracking() on m.UserId equals u.Id
            join p in _db.UserProfiles.AsNoTracking() on u.Id equals p.UserId into profs
            from prof in profs.DefaultIfEmpty()
            where m.OrganisationId == orgId
            select new
            {
                m.Id,
                m.UserId,
                u.Email,
                u.PhoneNumber,
                FullName = prof != null ? $"{prof.FirstName} {prof.LastName}" : u.Email,
                Role = m.Role.ToString(),
                m.CanAccessAllProperties,
                m.IsActive,
                m.JoinedAtUtc
            }).ToListAsync(ct);

        var pendingInvites = await _db.OrganisationStaffInvitations.AsNoTracking()
            .Where(i => i.OrganisationId == orgId && !i.IsAccepted)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { Staff = staff, PendingInvitations = pendingInvites }));
    }

    [Authorize]
    [HttpPost("organisations/{id:guid}/staff")]
    public async Task<ActionResult<ApiEnvelope<object>>> InviteStaff(Guid id, [FromBody] InviteStaffRequest req, CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, id, ct);
        var ent = await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
            _db, _currentUser, orgId, SubscriptionFeatureCatalog.TeamStaffAccounts, ct);
        if (!_currentUser.IsPlatformAdmin && ent.Usage.UsedStaffAccounts >= ent.Limits.MaxStaffAccounts)
        {
            throw new InvalidOperationException(
                $"Staff seat limit reached ({ent.Usage.UsedStaffAccounts}/{ent.Limits.MaxStaffAccounts}) on your '{ent.PlanName}' package. Upgrade your package to invite team members.");
        }
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);
        string rawToken = $"OGL-STF-{_tokens.GenerateSecureRandomToken(16)}";

        var inv = new OrganisationStaffInvitation
        {
            OrganisationId = orgId,
            Email = req.Email.Trim().ToLowerInvariant(),
            FullName = req.FullName,
            Role = req.Role,
            TokenHash = _tokens.ComputeSha256(rawToken),
            CanAccessAllProperties = req.CanAccessAllProperties,
            AssignedPropertyIdsJson = req.AssignedPropertyIds is null ? null : JsonSerializer.Serialize(req.AssignedPropertyIds),
            InvitedByUserId = _currentUser.UserId!.Value,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(7)
        };
        _db.OrganisationStaffInvitations.Add(inv);
        _audit.EnqueueAudit("Staff.Invited", nameof(OrganisationStaffInvitation), inv.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);

        await _email.SendTemplatedEmailAsync(
            inv.Email,
            $"You're Invited to Join {org.Name} on OgaLandLord®",
            "staff-invitation.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = req.FullName,
                ["OrganisationName"] = org.Name,
                ["RoleName"] = req.Role.ToString(),
                ["InvitationToken"] = rawToken,
                ["ActionUrl"] = "http://127.0.0.1:5173/login"
            }, ct);

        return Ok(new ApiEnvelope<object>(true, new { Invitation = inv, OneTimeInviteToken = rawToken }, "Staff invitation created and emailed."));
    }

    private async Task<AuthTokensDto> IssueSessionTokensAsync(
        User user, string? pkceChallenge, Guid? deviceId, string? userAgent, string platform, CancellationToken ct)
    {
        var summary = await BuildUserSummaryAsync(user, ct);
        var (accessToken, expiresAt) = _tokens.GenerateAccessToken(
            user,
            summary.GlobalRoles,
            summary.Organisations.Select(o => o.OrganisationId));

        string rawRefresh = _tokens.GenerateSecureRandomToken(32);
        _db.UserSessions.Add(new UserSession
        {
            UserId = user.Id,
            RefreshTokenHash = _tokens.ComputeSha256(rawRefresh),
            PkceCodeChallenge = pkceChallenge,
            DeviceId = deviceId,
            IpAddress = _currentUser.IpAddress,
            UserAgent = userAgent ?? platform,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(30)
        });
        await _db.SaveChangesAsync(ct);

        return new AuthTokensDto(accessToken, rawRefresh, expiresAt, summary);
    }

    private async Task<UserSummaryDto> BuildUserSummaryAsync(User user, CancellationToken ct)
    {
        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        var roles = await _db.UserRoleAssignments.AsNoTracking()
            .Where(r => r.UserId == user.Id)
            .Select(r => r.Role)
            .Distinct()
            .ToListAsync(ct);

        var orgMemberships = await (
            from m in _db.UserOrganisationMemberships.AsNoTracking()
            join o in _db.Organisations.AsNoTracking() on m.OrganisationId equals o.Id
            where m.UserId == user.Id && m.IsActive
            select new OrganisationMembershipDto(o.Id, o.Name, m.Role, m.CanAccessAllProperties)
        ).ToListAsync(ct);

        foreach (var om in orgMemberships)
        {
            if (!roles.Contains(om.Role)) roles.Add(om.Role);
        }

        bool hasTenancy = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .UserHasActiveActivatedTenancyAsync(_db, user.Id, ct);
        if (hasTenancy && !roles.Contains(SystemRole.Tenant))
            roles.Add(SystemRole.Tenant);

        bool hasHhEntitlement = await _db.HouseHuntingEntitlements.AsNoTracking()
            .AnyAsync(e => e.UserId == user.Id && e.IsActive && e.ExpiresAtUtc > DateTime.UtcNow, ct);

        return new UserSummaryDto(
            user.Id,
            user.Email,
            user.PhoneNumber,
            profile?.FirstName ?? "OgaLandLord",
            profile?.LastName ?? "User",
            user.EmailVerified,
            user.PhoneVerified,
            user.MfaEnabled,
            roles,
            orgMemberships,
            hasTenancy,
            hasHhEntitlement);
    }
}
