using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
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
    private static readonly string DummyTimingBcryptHash = BCrypt.Net.BCrypt.HashPassword("OgaLandLord-Dummy-Timing-Equalizer#2026!", workFactor: 11);

    private static readonly HashSet<string> CommonCompromisedPasswords = new(StringComparer.OrdinalIgnoreCase)
    {
        "password", "password1", "password123", "12345678", "123456789", "1234567890",
        "qwerty123", "qwertyuiop", "welcome123", "admin123", "letmein123", "ogalandlord",
        "iloveyou1", "nigeria123", "lagos1234"
    };

    private static readonly HashSet<SystemRole> AllowedPublicRegistrationRoles = new()
    {
        SystemRole.OrganisationOwner,
        SystemRole.Tenant,
        SystemRole.ProspectiveTenant
    };

    private static readonly HashSet<SystemRole> AllowedDelegatedStaffRoles = new()
    {
        SystemRole.OrganisationAdministrator,
        SystemRole.PropertyManager,
        SystemRole.FinanceOfficer,
        SystemRole.MaintenanceOfficer,
        SystemRole.PropertyAgent
    };

    private readonly IAppDbContext _db;
    private readonly IPasswordHasher _hasher;
    private readonly ITokenService _tokens;
    private readonly ICurrentUserContext _currentUser;
    private readonly IAuditService _audit;
    private readonly IEmailService _email;
    private readonly IFileStorageService _storage;
    private readonly IConfiguration? _config;
    private readonly IHostEnvironment? _env;

    public IdentityAndOrganisationController(
        IAppDbContext db,
        IPasswordHasher hasher,
        ITokenService tokens,
        ICurrentUserContext currentUser,
        IAuditService audit,
        IEmailService email,
        IFileStorageService storage,
        IConfiguration? config = null,
        IHostEnvironment? env = null)
    {
        _db = db;
        _hasher = hasher;
        _tokens = tokens;
        _currentUser = currentUser;
        _audit = audit;
        _email = email;
        _storage = storage;
        _config = config;
        _env = env;
    }

    private string ResolveWebBaseUrl() =>
        (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');

    private bool IsSandboxTestCodeAllowed(bool isLiveMode)
    {
        if (isLiveMode)
            return false;
        if (_env is not null && _env.IsProduction())
            return false;
        bool isDevOrTestHost = _env is null || _env.IsDevelopment() || _env.IsEnvironment("Testing");
        if (!isDevOrTestHost)
            return false;
        return _config?.GetValue("Security:AllowSandboxTestCodesInDev", _env is null || _env.IsDevelopment()) ?? (_env is null);
    }

    private static void ValidatePasswordPolicy(string? password, string? email = null)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length < 8)
            throw new InvalidOperationException("Password must be at least 8 characters long.");
        if (password.Length > 128)
            throw new InvalidOperationException("Password must not exceed 128 characters.");
        if (CommonCompromisedPasswords.Contains(password.Trim()))
            throw new InvalidOperationException("This password appears in known breached-password lists. Please choose a stronger, unique password.");

        if (!string.IsNullOrWhiteSpace(email))
        {
            string localPart = email.Split('@')[0].Trim();
            if (localPart.Length >= 4 && password.Contains(localPart, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Password must not contain your email username.");
        }

        bool hasUpper = false;
        bool hasLower = false;
        bool hasDigitOrSymbol = false;
        foreach (char c in password)
        {
            if (char.IsUpper(c)) hasUpper = true;
            else if (char.IsLower(c)) hasLower = true;
            else if (char.IsDigit(c) || char.IsPunctuation(c) || char.IsSymbol(c)) hasDigitOrSymbol = true;
        }

        if (!hasUpper || !hasLower || !hasDigitOrSymbol)
            throw new InvalidOperationException("Password must include at least one uppercase letter, one lowercase letter, and one number or symbol.");
    }

    private static string GenerateSixDigitOtp() =>
        RandomNumberGenerator.GetInt32(100000, 1000000).ToString();

    private static string GenerateStrongResetCode()
    {
        const string alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        Span<char> chars = stackalloc char[8];
        for (int i = 0; i < chars.Length; i++)
        {
            chars[i] = alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)];
        }
        return new string(chars);
    }

    private static bool VerifyRfc6238Totp(string? rawSecret, string candidateCode)
    {
        if (string.IsNullOrWhiteSpace(rawSecret) || string.IsNullOrWhiteSpace(candidateCode))
            return false;

        string cleanCode = candidateCode.Trim();
        if (cleanCode.Length != 6 || !cleanCode.All(char.IsDigit))
            return false;

        byte[] keyBytes = TryDecodeBase32(rawSecret.Trim()) ?? Encoding.UTF8.GetBytes(rawSecret.Trim());
        if (keyBytes.Length == 0)
            return false;

        long currentStep = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30L;
        Span<byte> stepBytes = stackalloc byte[8];
        for (long offset = -1; offset <= 1; offset++)
        {
            long step = currentStep + offset;
            for (int i = 7; i >= 0; i--)
            {
                stepBytes[i] = (byte)(step & 0xFF);
                step >>= 8;
            }

            byte[] hash = HMACSHA1.HashData(keyBytes, stepBytes);
            int dynOffset = hash[^1] & 0x0F;
            int binaryCode = ((hash[dynOffset] & 0x7F) << 24)
                           | ((hash[dynOffset + 1] & 0xFF) << 16)
                           | ((hash[dynOffset + 2] & 0xFF) << 8)
                           | (hash[dynOffset + 3] & 0xFF);
            string expected = (binaryCode % 1_000_000).ToString("D6");
            if (FixedTimeStringEquals(expected, cleanCode))
                return true;
        }

        return false;
    }

    private static byte[]? TryDecodeBase32(string input)
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        string cleaned = input.TrimEnd('=').Replace(" ", "").Replace("-", "").ToUpperInvariant();
        if (cleaned.Length == 0 || cleaned.Any(c => !alphabet.Contains(c)))
            return null;

        var output = new List<byte>(cleaned.Length * 5 / 8);
        int buffer = 0;
        int bitsLeft = 0;
        foreach (char c in cleaned)
        {
            buffer = (buffer << 5) | alphabet.IndexOf(c);
            bitsLeft += 5;
            if (bitsLeft >= 8)
            {
                output.Add((byte)((buffer >> (bitsLeft - 8)) & 0xFF));
                bitsLeft -= 8;
            }
        }
        return output.ToArray();
    }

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

        var allowedInitialRole = AllowedPublicRegistrationRoles.Contains(req.InitialRole)
            ? req.InitialRole
            : SystemRole.ProspectiveTenant;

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
            InitialRole = allowedInitialRole,
            OrganisationName = req.OrganisationName?.Trim(),
            OtpCodeHash = _tokens.ComputeSha256(otp),
            ExpiresAtUtc = DateTime.UtcNow.AddMinutes(15)
        };
        _db.RegistrationOtpChallenges.Add(challenge);
        await _db.SaveChangesAsync(ct);

        var (sent, _) = await _email.SendTemplatedEmailAsync(
            email,
            "Your Oga-Landlord® Registration Verification Code",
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

        if (string.IsNullOrWhiteSpace(email))
            throw new InvalidOperationException("Valid email address is required.");
        ValidatePasswordPolicy(req.Password, email);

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

        if (!string.IsNullOrWhiteSpace(verifiedChallenge.PhoneNumber) &&
            !string.Equals(verifiedChallenge.PhoneNumber.Trim(), phone, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Submitted phone number does not match the verified registration session.");
        }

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

        // SECURITY: Strictly prevent self-assigned staff/admin roles on public registration
        if (!AllowedPublicRegistrationRoles.Contains(req.InitialRole))
        {
            throw new UnauthorizedAccessException(
                "Delegated organisation staff and platform administrator roles cannot be self-assigned during public registration.");
        }
        var effectiveRole = req.InitialRole;

        _db.UserRoleAssignments.Add(new UserRoleAssignment { UserId = user.Id, Role = effectiveRole });

        Guid? createdOrgId = null;
        string? resolvedOrgName = null;
        if (effectiveRole == SystemRole.OrganisationOwner)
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
                "Welcome to Oga-Landlord® — Your Landlord & Property Management Suite is Ready",
                "registration-welcome-landlord.html",
                "/landlord",
                "Landlord & Property Manager"),

            SystemRole.Tenant => (
                "Welcome to Oga-Landlord® — Your Free Tenant Portal is Ready",
                "registration-welcome-tenant.html",
                "/tenant",
                "Existing Tenant"),

            _ => (
                "Welcome to Oga-Landlord® — Your Tenant Portal & AI House Hunting Are Ready",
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
                ["ActionUrl"] = $"{ResolveWebBaseUrl()}{destPath}"
            }, ct);

        var tokens = await IssueSessionTokensAsync(user, null, null, null, "web", ct);
        return Ok(new ApiEnvelope<AuthTokensDto>(true, ApplyRefreshTransport(tokens), "Registration complete. Welcome to OgaLandLord.", null, _currentUser.CorrelationId));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/send-otp")]
    public async Task<ActionResult<ApiEnvelope<object>>> SendOtp([FromBody] SendOtpRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email, ct);
        if (user is not null)
        {
            var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
            string otp = GenerateSixDigitOtp();
            user.EmailVerificationCode = _tokens.ComputeSha256(otp);
            user.VerificationCodeExpiresAtUtc = DateTime.UtcNow.AddMinutes(15);
            user.VerificationFailedAttempts = 0;
            await _db.SaveChangesAsync(ct);

            await _email.SendTemplatedEmailAsync(
                user.Email,
                "Your Oga-Landlord® Security Verification Code",
                "otp-verification.html",
                new Dictionary<string, string>
                {
                    ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : user.Email,
                    ["Purpose"] = req.Purpose,
                    ["OtpCode"] = otp,
                    ["ExpiryMinutes"] = "15"
                }, ct);
        }

        // Uniform response shape and text to prevent account enumeration
        return Ok(new ApiEnvelope<object>(
            true,
            new { EmailSent = true },
            "If an account exists for that email address, a verification code has been dispatched."));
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
            // Prevent rapid ForgotPassword loop from resetting PasswordResetFailedAttempts brute-force counter
            bool activeRecentCooldown = user.PasswordResetExpiresAtUtc.HasValue &&
                                        user.PasswordResetExpiresAtUtc.Value > DateTime.UtcNow.AddMinutes(15) &&
                                        user.PasswordResetFailedAttempts >= 5;
            if (!activeRecentCooldown)
            {
                var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
                string resetCode = GenerateSixDigitOtp();
                user.PasswordResetToken = _tokens.ComputeSha256(resetCode);
                user.PasswordResetExpiresAtUtc = DateTime.UtcNow.AddMinutes(30);
                user.PasswordResetFailedAttempts = 0;
                _audit.EnqueueAudit("User.PasswordResetRequested", nameof(User), user.Id.ToString(), null, user.Id);
                await _db.SaveChangesAsync(ct);

                string webBase = ResolveWebBaseUrl();
                await _email.SendTemplatedEmailAsync(
                    user.Email,
                    "Reset Your Oga-Landlord® Password",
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
        }

        return Ok(new ApiEnvelope<object>(true, null, "If an account exists for that email, a password reset code has been sent."));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/reset-password")]
    public async Task<ActionResult<ApiEnvelope<object>>> ResetPassword([FromBody] ResetPasswordRequest req, CancellationToken ct)
    {
        var email = req.Email.Trim().ToLowerInvariant();
        ValidatePasswordPolicy(req.NewPassword, email);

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
        AuthSessionSecurityTracker.InvalidateUser(user.Id);

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        string webBase = ResolveWebBaseUrl();
        await _email.SendTemplatedEmailAsync(
            user.Email,
            "Oga-Landlord® Security Confirmation — Password Changed",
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
        var user = await _db.Users.FirstAsync(u => u.Id == _currentUser.UserId!.Value, ct);
        ValidatePasswordPolicy(req.NewPassword, user.Email);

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
        AuthSessionSecurityTracker.InvalidateUser(user.Id);

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.Id, ct);
        string webBase = ResolveWebBaseUrl();
        await _email.SendTemplatedEmailAsync(
            user.Email,
            "Oga-Landlord® Security Confirmation — Password Changed",
            "password-changed.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = profile is not null ? $"{profile.FirstName} {profile.LastName}" : user.Email,
                ["RecipientEmail"] = user.Email,
                ["ChangedAtUtc"] = DateTime.UtcNow.ToString("dd MMM yyyy HH:mm:ss"),
                ["ActionUrl"] = $"{webBase}/login?mode=forgot"
            }, ct);

        return Ok(new ApiEnvelope<object>(true, null, "Password changed successfully and confirmation email dispatched."));
    }

    private static readonly HashSet<string> SeededDemoEmails = new(StringComparer.OrdinalIgnoreCase)
    {
        "abiola.sheikh+1@gmail.com",
        "abiola.sheikh+2@gmail.com",
        "abiola.sheikh+3@gmail.com",
        "abiola.sheikh+4@gmail.com",
        "abiola.sheikh+5@gmail.com",
        "abiola.sheikh+past@gmail.com"
    };

    private static readonly HashSet<string> SeededDemoPhones = new(StringComparer.OrdinalIgnoreCase)
    {
        "+2348010000001",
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
        var key = (req.EmailOrPhone ?? string.Empty).Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(key) || string.IsNullOrEmpty(req.Password) || req.Password.Length > 256)
            return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Invalid credentials.", "INVALID_CREDENTIALS", _currentUser.CorrelationId));

        var runtime = await _db.PlatformRuntimeSettings.AsNoTracking()
            .OrderByDescending(x => x.UpdatedAtUtc)
            .FirstOrDefaultAsync(ct);
        bool isLiveMode = runtime?.IsLiveMode == true;
        bool isProdHost = _env?.IsProduction() == true;

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == key || u.PhoneNumber == req.EmailOrPhone!.Trim(), ct);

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

        bool isSeededAdmin = user is not null &&
            (string.Equals(user.Email, "abiola.sheikh+1@gmail.com", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(user.PhoneNumber, "+2348010000001", StringComparison.OrdinalIgnoreCase));

        if ((isLiveMode || isProdHost) && user is not null && !isSeededAdmin)
        {
            bool isNonAdminDemo = SeededDemoEmails.Contains(user.Email);
            bool isDemoPhone = SeededDemoPhones.Contains(user.PhoneNumber);
            bool usesDefaultSeededPassword = (isNonAdminDemo || isDemoPhone) &&
                                             _hasher.VerifyPassword("password", user.PasswordHash);

            // Only block accounts still using the weak default seeded password ("password").
            // Never expose internal demo/bootstrap/environment details to public users.
            if (usesDefaultSeededPassword)
            {
                _audit.LogSecurityEvent("DemoLoginBlockedInLive", "Warning", $"Blocked default-credential login attempt for {user.Email} in Live/Production mode.", user.Id);
                await _db.SaveChangesAsync(ct);
                return StatusCode(403, new ApiEnvelope<AuthTokensDto>(
                    false,
                    null,
                    "Please reset your password before signing in, or check your login credentials.",
                    "PASSWORD_RESET_REQUIRED",
                    _currentUser.CorrelationId));
            }
        }

        // Equalize BCrypt timing when user does not exist to prevent timing-oracle account enumeration
        bool passwordMatches = user is not null
            ? _hasher.VerifyPassword(req.Password, user.PasswordHash)
            : (_hasher.VerifyPassword(req.Password, DummyTimingBcryptHash) && false);

        if (user is null || !passwordMatches)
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

        // Allow the seeded bootstrap admin to sign in until disabled (suspended) or real TOTP MFA is enrolled
        bool hasSeededPlaceholderMfa = isSeededAdmin &&
            string.Equals(user.MfaSecret, "OGL-MFA-ADMIN", StringComparison.Ordinal);

        if (user.MfaEnabled && !hasSeededPlaceholderMfa)
        {
            string mfaInput = req.MfaCode?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(mfaInput))
            {
                _audit.LogSecurityEvent("MfaMissingBlocked", "Warning", $"MFA code omitted during login for {user.Email}.", user.Id);
                await _db.SaveChangesAsync(ct);
                return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Multi-factor authentication code is required for this account.", "MFA_REQUIRED", _currentUser.CorrelationId));
            }

            bool allowDevSandboxMfa = IsSandboxTestCodeAllowed(isLiveMode);
            bool validDevMfa = allowDevSandboxMfa && FixedTimeStringEquals(mfaInput, "123456");
            bool validTotp = VerifyRfc6238Totp(user.MfaSecret, mfaInput);
            bool validIssuedOtp = user.VerificationCodeExpiresAtUtc.HasValue &&
                                  user.VerificationCodeExpiresAtUtc.Value >= DateTime.UtcNow &&
                                  MatchesStoredOtpCode(user.EmailVerificationCode, mfaInput);

            if (!validDevMfa && !validTotp && !validIssuedOtp)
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
                user.VerificationFailedAttempts = 0;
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
        return Ok(new ApiEnvelope<AuthTokensDto>(true, ApplyRefreshTransport(tokens), "Login successful.", null, _currentUser.CorrelationId));
    }

    [EnableRateLimiting("auth-strict")]
    [HttpPost("auth/refresh")]
    public async Task<ActionResult<ApiEnvelope<AuthTokensDto>>> Refresh([FromBody] RefreshTokenRequest? req, CancellationToken ct)
    {
        req ??= new RefreshTokenRequest();
        // Web SPA: the refresh token arrives in the HttpOnly cookie instead of the body.
        string presentedToken = !string.IsNullOrWhiteSpace(req.RefreshToken)
            ? req.RefreshToken
            : AuthCookieTransport.Read(Request) ?? string.Empty;
        var hash = _tokens.ComputeSha256(presentedToken.Trim());
        var session = await _db.UserSessions.FirstOrDefaultAsync(s => s.RefreshTokenHash == hash, ct);

        if (session is null)
            return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Refresh token is invalid or expired.", "SESSION_EXPIRED", _currentUser.CorrelationId));

        // Refresh Token Reuse Detection (RFC 6819 / OAuth 2.0 Security BCP):
        // If an already-rotated token is replayed, revoke ALL active sessions for this user immediately!
        // Exception: a replay within a short grace window right after rotation is treated as a benign race
        // (e.g. two browser tabs sharing the HttpOnly cookie refresh at the same moment).
        int reuseGraceSeconds = HttpContext?.RequestServices?.GetService<IConfiguration>()
            ?.GetValue("Auth:RefreshReuseGraceSeconds", 20) ?? 20;
        bool withinRotationGrace = AuthCookieTransport.WantsCookie(Request) &&
                                   string.IsNullOrWhiteSpace(session.PkceCodeChallenge) &&
                                   session.IsRevoked &&
                                   string.Equals(session.RevocationReason, "Rotated", StringComparison.OrdinalIgnoreCase) &&
                                   session.RevokedAtUtc.HasValue &&
                                   session.RevokedAtUtc.Value > DateTime.UtcNow.AddSeconds(-reuseGraceSeconds) &&
                                   session.ExpiresAtUtc > DateTime.UtcNow;
        if (withinRotationGrace)
        {
            var graceUser = await _db.Users.FirstAsync(u => u.Id == session.UserId, ct);
            if (graceUser.IsSuspended)
                return StatusCode(403, new ApiEnvelope<AuthTokensDto>(false, null, "Account suspended.", "ACCOUNT_SUSPENDED", _currentUser.CorrelationId));
            var graceTokens = await IssueSessionTokensAsync(graceUser, session.PkceCodeChallenge, session.DeviceId, session.UserAgent, session.UserAgent ?? "web", ct);
            await _db.SaveChangesAsync(ct);
            return Ok(new ApiEnvelope<AuthTokensDto>(true, ApplyRefreshTransport(graceTokens), "Token rotated.", null, _currentUser.CorrelationId));
        }

        if (session.IsRevoked)
        {
            if (string.Equals(session.RevocationReason, "Rotated", StringComparison.OrdinalIgnoreCase))
            {
                var activeFamilySessions = await _db.UserSessions
                    .Where(s => s.UserId == session.UserId && !s.IsRevoked)
                    .ToListAsync(ct);
                var now = DateTime.UtcNow;
                foreach (var active in activeFamilySessions)
                {
                    active.IsRevoked = true;
                    active.RevokedAtUtc = now;
                    active.RevocationReason = "CompromisedTokenReuse";
                }
                _audit.LogSecurityEvent(
                    "RefreshTokenReuseDetected",
                    "Critical",
                    $"Rotated refresh token replay detected for user {session.UserId}. Revoked {activeFamilySessions.Count} active session(s).",
                    session.UserId);
                await _db.SaveChangesAsync(ct);
                AuthSessionSecurityTracker.InvalidateUser(session.UserId);
            }

            return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Refresh token has been revoked.", "SESSION_REVOKED", _currentUser.CorrelationId));
        }

        if (session.ExpiresAtUtc <= DateTime.UtcNow)
            return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Refresh token is invalid or expired.", "SESSION_EXPIRED", _currentUser.CorrelationId));

        if (session.DeviceId.HasValue)
        {
            bool deviceRevoked = await _db.UserDevices.AsNoTracking()
                .AnyAsync(d => d.Id == session.DeviceId.Value && d.IsRevoked, ct);
            if (deviceRevoked)
            {
                session.IsRevoked = true;
                session.RevokedAtUtc = DateTime.UtcNow;
                session.RevocationReason = "DeviceRevoked";
                await _db.SaveChangesAsync(ct);
                AuthSessionSecurityTracker.InvalidateUser(session.UserId);
                return Unauthorized(new ApiEnvelope<AuthTokensDto>(false, null, "Device access has been revoked.", "DEVICE_REVOKED", _currentUser.CorrelationId));
            }
        }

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

        // Preserve PKCE binding & device/platform metadata across rotations
        var tokens = await IssueSessionTokensAsync(user, session.PkceCodeChallenge, session.DeviceId, session.UserAgent, session.UserAgent ?? "web", ct);
        session.ReplacedByTokenHash = _tokens.ComputeSha256(tokens.RefreshToken);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<AuthTokensDto>(true, ApplyRefreshTransport(tokens), "Token rotated.", null, _currentUser.CorrelationId));
    }

    [Authorize]
    [HttpPost("auth/logout")]
    public async Task<ActionResult<ApiEnvelope<object>>> Logout(CancellationToken ct)
    {
        if (_currentUser.UserId.HasValue)
        {
            var uid = _currentUser.UserId.Value;
            var activeSessions = await _db.UserSessions
                .Where(s => s.UserId == uid && !s.IsRevoked)
                .ToListAsync(ct);
            foreach (var s in activeSessions)
            {
                s.IsRevoked = true;
                s.RevokedAtUtc = DateTime.UtcNow;
                s.RevocationReason = "UserLogout";
            }
            await _db.SaveChangesAsync(ct);
            AuthSessionSecurityTracker.InvalidateUser(uid);
        }
        AuthCookieTransport.Clear(HttpContext);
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
        bool allowDevSandboxCode = IsSandboxTestCodeAllowed(isLiveMode);

        var user = await _db.Users.FirstAsync(u => u.Id == _currentUser.UserId!.Value, ct);
        if (user.VerificationFailedAttempts >= 5)
        {
            user.EmailVerificationCode = null;
            user.PhoneVerificationCode = null;
            user.VerificationCodeExpiresAtUtc = null;
            await _db.SaveChangesAsync(ct);
            throw new InvalidOperationException("Too many incorrect verification attempts. Please request a new verification code.");
        }

        bool notExpired = user.VerificationCodeExpiresAtUtc.HasValue && user.VerificationCodeExpiresAtUtc.Value >= DateTime.UtcNow;

        if (string.Equals(req.Channel, "email", StringComparison.OrdinalIgnoreCase))
        {
            bool validDev = allowDevSandboxCode && FixedTimeStringEquals(code, "246810");
            bool validStored = notExpired && MatchesStoredOtpCode(user.EmailVerificationCode, code);
            if (!validDev && !validStored)
            {
                user.VerificationFailedAttempts += 1;
                if (user.VerificationFailedAttempts >= 5)
                {
                    user.EmailVerificationCode = null;
                    user.VerificationCodeExpiresAtUtc = null;
                    _audit.LogSecurityEvent("ContactOtpBruteForceBlocked", "Warning", $"Invalidated email verification code after 5 failed attempts for {user.Email}.", user.Id);
                }
                await _db.SaveChangesAsync(ct);
                throw new InvalidOperationException("Invalid or expired email verification OTP.");
            }

            user.EmailVerified = true;
            user.EmailVerificationCode = null;
            user.VerificationFailedAttempts = 0;
        }
        else if (string.Equals(req.Channel, "phone", StringComparison.OrdinalIgnoreCase))
        {
            bool validDev = allowDevSandboxCode && FixedTimeStringEquals(code, "246810");
            bool validStored = notExpired && MatchesStoredOtpCode(user.PhoneVerificationCode, code);
            if (!validDev && !validStored)
            {
                user.VerificationFailedAttempts += 1;
                if (user.VerificationFailedAttempts >= 5)
                {
                    user.PhoneVerificationCode = null;
                    user.VerificationCodeExpiresAtUtc = null;
                    _audit.LogSecurityEvent("ContactOtpBruteForceBlocked", "Warning", $"Invalidated phone verification code after 5 failed attempts for {user.Email}.", user.Id);
                }
                await _db.SaveChangesAsync(ct);
                throw new InvalidOperationException("Invalid or expired phone verification OTP.");
            }

            user.PhoneVerified = true;
            user.PhoneVerificationCode = null;
            user.VerificationFailedAttempts = 0;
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
        var uid = _currentUser.UserId!.Value;
        var dev = await _db.UserDevices.FirstOrDefaultAsync(d => d.Id == id && d.UserId == uid, ct)
                  ?? throw new KeyNotFoundException("Device not found.");
        dev.IsRevoked = true;
        dev.RevokedAtUtc = DateTime.UtcNow;

        var deviceSessions = await _db.UserSessions
            .Where(s => s.UserId == uid && s.DeviceId == dev.Id && !s.IsRevoked)
            .ToListAsync(ct);
        foreach (var s in deviceSessions)
        {
            s.IsRevoked = true;
            s.RevokedAtUtc = DateTime.UtcNow;
            s.RevocationReason = "DeviceRevoked";
        }

        await _db.SaveChangesAsync(ct);
        AuthSessionSecurityTracker.InvalidateUser(uid);
        return Ok(new ApiEnvelope<object>(true, null, "Device and associated sessions revoked."));
    }

    [Authorize]
    [HttpGet("organisations")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMyOrganisations(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var orgs = await (
            from m in _db.UserOrganisationMemberships.AsNoTracking()
            join o in _db.Organisations.AsNoTracking() on m.OrganisationId equals o.Id
            where m.UserId == uid && m.IsActive && o.IsActive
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
    [EnableRateLimiting("auth-strict")]
    [HttpPost("organisations")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateOrganisation([FromBody] CreateOrganisationRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        if (!_currentUser.IsPlatformAdmin)
        {
            bool isLandlordUser = await _db.UserRoleAssignments.AsNoTracking()
                .AnyAsync(r => r.UserId == uid && r.Role == SystemRole.OrganisationOwner, ct);
            if (!isLandlordUser)
                throw new UnauthorizedAccessException("Only registered landlord accounts may create landlord organisations.");

            int ownedCount = await _db.Organisations.AsNoTracking()
                .CountAsync(o => o.OwnerUserId == uid && o.IsActive, ct);
            if (ownedCount >= 5)
                throw new InvalidOperationException("Maximum active landlord organisations per account (5) reached.");
        }

        if (string.IsNullOrWhiteSpace(req.Name))
            throw new InvalidOperationException("Organisation name is required.");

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
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, id, ct: ct);
        var orgId = access.OrganisationId;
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
            .Select(i => new
            {
                i.Id,
                i.OrganisationId,
                i.Email,
                i.FullName,
                Role = i.Role.ToString(),
                i.CanAccessAllProperties,
                i.ExpiresAtUtc,
                i.CreatedAtUtc
            })
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, new { Staff = staff, PendingInvitations = pendingInvites }));
    }

    [Authorize]
    [HttpPost("organisations/{id:guid}/staff")]
    public async Task<ActionResult<ApiEnvelope<object>>> InviteStaff(Guid id, [FromBody] InviteStaffRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, id, ct: ct);
        var orgId = access.OrganisationId;

        if (!AllowedDelegatedStaffRoles.Contains(req.Role))
        {
            throw new InvalidOperationException(
                "Invalid staff role. Delegated staff invitations must use OrganisationAdministrator, PropertyManager, FinanceOfficer, MaintenanceOfficer, or PropertyAgent.");
        }

        if (!req.CanAccessAllProperties && req.AssignedPropertyIds is { Count: > 0 })
        {
            int ownedMatches = await _db.Properties.AsNoTracking()
                .CountAsync(p => p.OrganisationId == orgId && !p.IsDeleted && req.AssignedPropertyIds.Contains(p.Id), ct);
            if (ownedMatches != req.AssignedPropertyIds.Distinct().Count())
                throw new UnauthorizedAccessException("One or more assigned PropertyIds do not belong to this organisation.");
        }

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
            AssignedPropertyIdsJson = req.AssignedPropertyIds is null ? null : JsonSerializer.Serialize(req.AssignedPropertyIds.Distinct().ToList()),
            InvitedByUserId = _currentUser.UserId!.Value,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(7)
        };
        _db.OrganisationStaffInvitations.Add(inv);
        _audit.EnqueueAudit("Staff.Invited", nameof(OrganisationStaffInvitation), inv.Id.ToString(), orgId);
        await _db.SaveChangesAsync(ct);

        string webBase = ResolveWebBaseUrl();
        await _email.SendTemplatedEmailAsync(
            inv.Email,
            $"You're Invited to Join {org.Name} on Oga-Landlord®",
            "staff-invitation.html",
            new Dictionary<string, string>
            {
                ["RecipientName"] = req.FullName,
                ["OrganisationName"] = org.Name,
                ["RoleName"] = req.Role.ToString(),
                ["InvitationToken"] = rawToken,
                ["ActionUrl"] = $"{webBase}/login"
            }, ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { InvitationId = inv.Id, inv.Email, Role = inv.Role.ToString(), inv.ExpiresAtUtc },
            "Staff invitation created and emailed."));
    }

    public sealed record AcceptStaffInvitationRequest(string InvitationToken);

    [Authorize]
    [EnableRateLimiting("auth-strict")]
    [HttpPost("organisations/staff-invitations/accept")]
    public async Task<ActionResult<ApiEnvelope<object>>> AcceptStaffInvitation([FromBody] AcceptStaffInvitationRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.InvitationToken))
            throw new InvalidOperationException("Invitation token is required.");

        var uid = _currentUser.UserId!.Value;
        var user = await _db.Users.AsNoTracking().FirstAsync(u => u.Id == uid, ct);
        string tokenHash = _tokens.ComputeSha256(req.InvitationToken.Trim());

        var inv = await _db.OrganisationStaffInvitations
            .FirstOrDefaultAsync(i => i.TokenHash == tokenHash && !i.IsAccepted, ct)
            ?? throw new InvalidOperationException("Invalid or already accepted staff invitation token.");

        if (inv.ExpiresAtUtc < DateTime.UtcNow)
            throw new InvalidOperationException("This staff invitation has expired. Please ask the organisation administrator to resend it.");

        if (!string.Equals(inv.Email.Trim(), user.Email.Trim(), StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("This staff invitation was issued to a different email address.");

        if (!AllowedDelegatedStaffRoles.Contains(inv.Role))
            throw new InvalidOperationException("Invitation contains an unsupported staff role.");

        var existingMembership = await _db.UserOrganisationMemberships
            .FirstOrDefaultAsync(m => m.OrganisationId == inv.OrganisationId && m.UserId == uid, ct);

        if (existingMembership is null)
        {
            _db.UserOrganisationMemberships.Add(new UserOrganisationMembership
            {
                OrganisationId = inv.OrganisationId,
                UserId = uid,
                Role = inv.Role,
                IsActive = true,
                CanAccessAllProperties = inv.CanAccessAllProperties,
                AssignedPropertyIdsJson = inv.AssignedPropertyIdsJson
            });
        }
        else
        {
            existingMembership.Role = inv.Role;
            existingMembership.IsActive = true;
            existingMembership.CanAccessAllProperties = inv.CanAccessAllProperties;
            existingMembership.AssignedPropertyIdsJson = inv.AssignedPropertyIdsJson;
        }

        if (!await _db.UserRoleAssignments.AnyAsync(r => r.UserId == uid && r.OrganisationId == inv.OrganisationId && r.Role == inv.Role, ct))
        {
            _db.UserRoleAssignments.Add(new UserRoleAssignment
            {
                UserId = uid,
                OrganisationId = inv.OrganisationId,
                Role = inv.Role,
                AssignedByUserId = inv.InvitedByUserId
            });
        }

        inv.IsAccepted = true;
        inv.AcceptedAtUtc = DateTime.UtcNow;
        _audit.EnqueueAudit("Staff.InvitationAccepted", nameof(OrganisationStaffInvitation), inv.Id.ToString(), inv.OrganisationId, uid);
        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { inv.OrganisationId, Role = inv.Role.ToString(), inv.CanAccessAllProperties },
            "Staff invitation accepted."));
    }

    [Authorize]
    [HttpDelete("organisations/{id:guid}/staff/{membershipId:guid}")]
    public async Task<ActionResult<ApiEnvelope<object>>> RemoveOrganisationStaff(Guid id, Guid membershipId, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.OwnerAndAdmin, id, ct: ct);
        var membership = await _db.UserOrganisationMemberships
            .FirstOrDefaultAsync(m => m.Id == membershipId && m.OrganisationId == access.OrganisationId, ct)
            ?? throw new KeyNotFoundException("Staff membership not found.");

        if (membership.Role == SystemRole.OrganisationOwner)
            throw new InvalidOperationException("The primary OrganisationOwner cannot be removed via staff management.");

        membership.IsActive = false;
        _audit.EnqueueAudit("Staff.Removed", nameof(UserOrganisationMembership), membership.Id.ToString(), access.OrganisationId);
        await _db.SaveChangesAsync(ct);
        AuthSessionSecurityTracker.InvalidateUser(membership.UserId);

        return Ok(new ApiEnvelope<object>(true, null, "Staff member access revoked."));
    }

    /// <summary>For cookie-transport clients, moves the refresh token into an HttpOnly cookie and blanks it in the body.</summary>
    private AuthTokensDto ApplyRefreshTransport(AuthTokensDto tokens)
    {
        if (!AuthCookieTransport.WantsCookie(Request))
            return tokens;
        AuthCookieTransport.Write(HttpContext, tokens.RefreshToken);
        return tokens with { RefreshToken = string.Empty };
    }

    private async Task<AuthTokensDto> IssueSessionTokensAsync(
        User user, string? pkceChallenge, Guid? deviceId, string? userAgent, string platform, CancellationToken ct)
    {
        var summary = await BuildUserSummaryAsync(user, ct);
        string rawRefresh = _tokens.GenerateSecureRandomToken(32);
        var session = new UserSession
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            RefreshTokenHash = _tokens.ComputeSha256(rawRefresh),
            PkceCodeChallenge = pkceChallenge,
            DeviceId = deviceId,
            IpAddress = _currentUser.IpAddress,
            UserAgent = userAgent ?? platform,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(30)
        };
        _db.UserSessions.Add(session);

        var (accessToken, expiresAt) = _tokens.GenerateAccessToken(
            user,
            summary.GlobalRoles,
            summary.Organisations.Select(o => o.OrganisationId),
            sessionId: session.Id);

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
            where m.UserId == user.Id && m.IsActive && o.IsActive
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
            profile?.FirstName ?? "Oga-Landlord",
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
