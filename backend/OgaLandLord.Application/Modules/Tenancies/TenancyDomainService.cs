using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using OgaLandLord.Application.Common;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Agreements;
using OgaLandLord.Domain.Modules.Finance;
using OgaLandLord.Domain.Modules.Identity;
using OgaLandLord.Domain.Modules.Tenancies;

namespace OgaLandLord.Application.Modules.Tenancies;

public sealed record RentOutApartmentResult(
    Tenant Tenant,
    Tenancy Tenancy,
    TenantInvitation Invitation,
    string InvitationCode,
    Agreement Agreement,
    string AgreementShareUrl,
    bool EmailDispatched);

public sealed record RegeneratedTenancyInvitationResult(
    Guid TenancyId,
    Guid PropertyId,
    string PropertyName,
    string UnitNumber,
    string TenantEmail,
    string InvitationCode,
    DateTime ExpiresAtUtc,
    bool EmailDispatched);

public sealed record UpdatedTenantResult(
    Guid Id,
    Guid? UserId,
    string FullName,
    string Email,
    string PhoneNumber,
    string? EmployerOrOccupation,
    string? EmergencyContactName,
    string? EmergencyContactPhone,
    bool PortalConsentAccepted,
    int UpdatedOpenInvitations);

public class TenancyDomainService
{
    private readonly IAppDbContext _db;
    private readonly ITokenService _tokens;
    private readonly IAuditService _audit;
    private readonly INotificationService _notifications;
    private readonly IEmailService? _email;
    private readonly IPasswordHasher? _hasher;
    private readonly IConfiguration? _config;

    public TenancyDomainService(
        IAppDbContext db,
        ITokenService tokens,
        IAuditService audit,
        INotificationService notifications,
        IEmailService? email = null,
        IPasswordHasher? hasher = null,
        IConfiguration? config = null)
    {
        _db = db;
        _tokens = tokens;
        _audit = audit;
        _notifications = notifications;
        _email = email;
        _hasher = hasher;
        _config = config;
    }

    private static byte[] _shareSigningKeyBytes = SHA256.HashData(
        Encoding.UTF8.GetBytes(
            Environment.GetEnvironmentVariable("OGL_SHARE_SIGNING_KEY")
            ?? "OgaLandLord-Super-Secure-JWT-Signing-Key-2026-Nigeria-PropTech!"));

    public static void ConfigureShareSigningKey(string? secretKey)
    {
        if (!string.IsNullOrWhiteSpace(secretKey))
        {
            _shareSigningKeyBytes = SHA256.HashData(Encoding.UTF8.GetBytes($"ogl-share-hmac-v3:{secretKey.Trim()}"));
        }
    }

    public static string ComputeAgreementShareSignature(Guid agreementId, Guid tenancyId)
    {
        byte[] payload = Encoding.UTF8.GetBytes($"ogl-agr-share-v3:{agreementId:N}:{tenancyId:N}");
        byte[] mac = HMACSHA256.HashData(_shareSigningKeyBytes, payload);
        return Convert.ToHexString(mac).ToLowerInvariant()[..32];
    }

    /// <summary>
    /// Enforces SRS FR-UNIT-008 & FR-LEASE-009: prevents overlapping active/pending tenancy periods on a unit
    /// unless AllowSharedOccupancy is explicitly enabled on the unit.
    /// </summary>
    public async Task EnsureNoOverlappingTenancyAsync(
        Guid unitId,
        DateTime startUtc,
        DateTime endUtc,
        Guid? excludeTenancyId = null,
        CancellationToken ct = default)
    {
        if (endUtc <= startUtc)
            throw new InvalidOperationException("Tenancy expiry date must be strictly after commencement date.");

        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == unitId && !u.IsDeleted, ct)
                   ?? throw new InvalidOperationException("Target unit does not exist.");

        if (unit.AllowSharedOccupancy)
            return;

        var activeStatuses = new[] { TenancyStatus.PendingInvitation, TenancyStatus.Active, TenancyStatus.ExpiringSoon };
        bool overlaps = await _db.Tenancies.AsNoTracking().AnyAsync(t =>
            t.UnitId == unitId &&
            (excludeTenancyId == null || t.Id != excludeTenancyId.Value) &&
            activeStatuses.Contains(t.Status) &&
            t.StartDateUtc < endUtc &&
            startUtc < t.EndDateUtc, ct);

        if (overlaps)
            throw new InvalidOperationException("Conflicting tenancy period detected on this unit. Overlapping tenancies are prohibited unless shared occupancy is enabled.");
    }

    /// <summary>
    /// Derives unit occupancy strictly from active tenancy records rather than relying on a manual flag (PRD §6.4).
    /// </summary>
    public async Task<bool> IsUnitCurrentlyOccupiedAsync(Guid unitId, DateTime? asOfUtc = null, CancellationToken ct = default)
    {
        var now = asOfUtc ?? DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };
        return await _db.Tenancies.AsNoTracking().AnyAsync(t =>
            t.UnitId == unitId &&
            activeStatuses.Contains(t.Status) &&
            t.StartDateUtc <= now &&
            t.EndDateUtc >= now, ct);
    }

    /// <summary>
    /// Returns true only if the user currently has at least one consented, non-deactivated, active/ongoing tenancy.
    /// </summary>
    public static async Task<bool> UserHasActiveActivatedTenancyAsync(
        IAppDbContext db,
        Guid userId,
        CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var tenantIds = await db.Tenants.AsNoTracking()
            .Where(t => t.UserId == userId && t.PortalConsentAccepted && t.IsEnabled)
            .Select(t => t.Id)
            .ToListAsync(ct);

        if (tenantIds.Count == 0)
            return false;

        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };
        var candidateTenancyIds = await db.Tenancies.AsNoTracking()
            .Where(t => tenantIds.Contains(t.TenantId) && activeStatuses.Contains(t.Status) && t.EndDateUtc >= now)
            .Select(t => t.Id)
            .ToListAsync(ct);

        if (candidateTenancyIds.Count == 0)
            return false;

        var invitations = await db.TenantInvitations.AsNoTracking()
            .Where(i => i.DraftTenancyId != null && candidateTenancyIds.Contains(i.DraftTenancyId.Value))
            .OrderByDescending(i => i.CreatedAtUtc)
            .ToListAsync(ct);

        foreach (var tid in candidateTenancyIds)
        {
            var latest = invitations.FirstOrDefault(i => i.DraftTenancyId == tid);
            if (latest is null)
                return true;
            if (latest.IsUsed && !latest.IsDeactivated && (latest.AcceptedByUserId == null || latest.AcceptedByUserId == userId))
                return true;
        }

        return false;
    }

    /// <summary>
    /// Returns true only if the specified tenancy is currently active, consented, and linked to the given tenant user.
    /// </summary>
    public static async Task<bool> IsTenancyActivatedForTenantUserAsync(
        IAppDbContext db,
        Guid tenancyId,
        Guid userId,
        CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var tenancy = await db.Tenancies.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == tenancyId, ct);

        if (tenancy is null)
            return false;

        if ((tenancy.Status != TenancyStatus.Active && tenancy.Status != TenancyStatus.ExpiringSoon) ||
            tenancy.EndDateUtc < now)
        {
            return false;
        }

        bool isConsentedTenant = await db.Tenants.AsNoTracking().AnyAsync(
            tn => tn.Id == tenancy.TenantId && tn.UserId == userId && tn.PortalConsentAccepted && tn.IsEnabled,
            ct);
        if (!isConsentedTenant)
            return false;

        var latestInv = await db.TenantInvitations.AsNoTracking()
            .Where(i => i.DraftTenancyId == tenancy.Id)
            .OrderByDescending(i => i.CreatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (latestInv is null)
            return true;

        return latestInv.IsUsed &&
               !latestInv.IsDeactivated &&
               (latestInv.AcceptedByUserId == null || latestInv.AcceptedByUserId == userId);
    }

    public async Task<(Tenant Tenant, Tenancy Tenancy, TenantInvitation Invitation, string RawOneTimeToken)> InviteTenantAndCreatePendingTenancyAsync(
        Guid orgId,
        Guid actorUserId,
        CreateTenantInvitationRequest req,
        CancellationToken ct = default)
    {
        // SECURITY (BOLA/Multi-Tenancy): Verify PropertyId and UnitId strictly belong to orgId BEFORE checking overlaps or inserting!
        bool validProperty = await _db.Properties.AsNoTracking()
            .AnyAsync(p => p.Id == req.PropertyId && p.OrganisationId == orgId && !p.IsDeleted, ct);
        if (!validProperty)
            throw new UnauthorizedAccessException("Access denied: The specified property does not belong to your organisation.");

        bool validUnit = await _db.Units.AsNoTracking()
            .AnyAsync(u => u.Id == req.UnitId && u.PropertyId == req.PropertyId && u.OrganisationId == orgId && !u.IsDeleted, ct);
        if (!validUnit)
            throw new UnauthorizedAccessException("Access denied: The specified apartment unit does not belong to the selected property in your organisation.");

        await EnsureNoOverlappingTenancyAsync(req.UnitId, req.StartDateUtc, req.EndDateUtc, null, ct);

        var tenant = await _db.Tenants.FirstOrDefaultAsync(
            t => t.OrganisationId == orgId && t.Email.ToLower() == req.Email.Trim().ToLower(), ct);

        if (tenant is null)
        {
            tenant = new Tenant
            {
                OrganisationId = orgId,
                FullName = req.FullName.Trim(),
                Email = req.Email.Trim().ToLowerInvariant(),
                PhoneNumber = req.PhoneNumber.Trim(),
                PortalConsentAccepted = false
            };
            _db.Tenants.Add(tenant);
        }

        var tenancy = new Tenancy
        {
            OrganisationId = orgId,
            PropertyId = req.PropertyId,
            UnitId = req.UnitId,
            TenantId = tenant.Id,
            StartDateUtc = DateTime.SpecifyKind(req.StartDateUtc, DateTimeKind.Utc),
            EndDateUtc = DateTime.SpecifyKind(req.EndDateUtc, DateTimeKind.Utc),
            RentAmount = decimal.Round(req.RentAmount, 2),
            RentFrequency = req.RentFrequency,
            SecurityDepositAmount = decimal.Round(req.SecurityDepositAmount, 2),
            ServiceChargeAmount = decimal.Round(req.ServiceChargeAmount, 2),
            SpecialConditions = req.SpecialConditions,
            Status = TenancyStatus.PendingInvitation,
            CurrentTermVersion = 1
        };
        _db.Tenancies.Add(tenancy);

        _db.TenancyTerms.Add(new TenancyTerm
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            VersionNumber = 1,
            StartDateUtc = tenancy.StartDateUtc,
            EndDateUtc = tenancy.EndDateUtc,
            RentAmount = tenancy.RentAmount,
            RentFrequency = tenancy.RentFrequency,
            SecurityDepositAmount = tenancy.SecurityDepositAmount,
            ServiceChargeAmount = tenancy.ServiceChargeAmount,
            SpecialConditions = req.SpecialConditions,
            RecordedByUserId = actorUserId
        });

        // Persist parent Tenant & Tenancy first so PostgreSQL FK constraints on dependent tables are always satisfied
        await _db.SaveChangesAsync(ct);

        // Create secure one-time-use expiring token (PRD §6.5: entering phone/email does NOT constitute consent!)
        string rawToken = $"OGL-INV-{_tokens.GenerateSecureRandomToken(18)}";
        string tokenHash = _tokens.ComputeSha256(rawToken);

        var invitation = new TenantInvitation
        {
            OrganisationId = orgId,
            TenantId = tenant.Id,
            PropertyId = req.PropertyId,
            UnitId = req.UnitId,
            DraftTenancyId = tenancy.Id,
            Email = tenant.Email,
            PhoneNumber = tenant.PhoneNumber,
            TokenHash = tokenHash,
            InvitationCodePreview = rawToken,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(7),
            InvitedByUserId = actorUserId
        };
        _db.TenantInvitations.Add(invitation);

        _audit.EnqueueAudit("TenantInvitation.Created", nameof(TenantInvitation), invitation.Id.ToString(), orgId, actorUserId);
        _audit.EnqueueOutboxEvent(EventRoutingKeys.TenantInvitationCreated, invitation.Id, orgId, actorUserId);

        await _db.SaveChangesAsync(ct);

        if (_email is not null)
        {
            try
            {
                var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orgId, ct);
                var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == req.PropertyId, ct);
                var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == req.UnitId, ct);
                string webBase = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');

                await _email.SendTemplatedEmailAsync(
                    tenant.Email,
                    $"Oga-Landlord Tenancy Invitation — {prop?.Name} ({unit?.UnitNumber})",
                    "tenant-invitation.html",
                    new Dictionary<string, string>
                    {
                        ["RecipientName"] = tenant.FullName,
                        ["OrganisationName"] = org?.Name ?? "Your Landlord",
                        ["PropertyAndUnit"] = $"{prop?.Name} — {unit?.UnitNumber}",
                        ["FormattedRent"] = $"₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})",
                        ["InvitationToken"] = rawToken,
                        ["ExpiresAt"] = invitation.ExpiresAtUtc.ToString("dd MMM yyyy"),
                        ["SignUpUrl"] = $"{webBase}/register?role=Tenant",
                        ["SignInUrl"] = $"{webBase}/login",
                        ["ActivateInvitationUrl"] = $"{webBase}/tenant?tab=activate-invitation",
                        ["ActionUrl"] = $"{webBase}/accept-invitation?code={Uri.EscapeDataString(rawToken)}"
                    }, ct);
            }
            catch
            {
                // Email delivery failures do not roll back persisted invitation records
            }
        }

        return (tenant, tenancy, invitation, rawToken);
    }

    public async Task<object> PreviewInvitationAsync(
        string rawInvitationToken,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(rawInvitationToken))
            throw new InvalidOperationException("Please enter your invitation code.");

        var tokenHash = _tokens.ComputeSha256(rawInvitationToken.Trim());
        var invitation = await _db.TenantInvitations.AsNoTracking()
                             .FirstOrDefaultAsync(i => i.TokenHash == tokenHash, ct)
                         ?? throw new InvalidOperationException("Invalid tenancy invitation code. Please check the code from your landlord and try again.");

        if (invitation.IsDeactivated)
            throw new InvalidOperationException("This tenancy invitation code has been deactivated by the landlord. Ask your landlord for the regenerated code.");

        if (invitation.IsUsed)
            throw new InvalidOperationException("This one-time tenancy invitation code has already been used.");

        if (invitation.ExpiresAtUtc < DateTime.UtcNow)
            throw new InvalidOperationException("This tenancy invitation code has expired. Ask your landlord to regenerate a fresh code.");

        var tenancy = await _db.Tenancies.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == invitation.DraftTenancyId, ct)
            ?? throw new InvalidOperationException("Linked tenancy record was not found.");

        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == tenancy.UnitId, ct);
        var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == tenancy.OrganisationId, ct);
        var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenancy.TenantId, ct);

        return new
        {
            InvitationId = invitation.Id,
            TenancyId = tenancy.Id,
            LandlordName = org?.Name ?? "Landlord",
            PropertyName = prop?.Name ?? "Property",
            PropertyAddress = prop is null ? "" : $"{prop.StreetAddress}, {prop.Neighbourhood}, {prop.CityOrLga}, {prop.State}",
            UnitNumber = unit?.UnitNumber ?? "",
            Bedrooms = unit?.Bedrooms ?? 0,
            TenantFullName = tenant?.FullName ?? "",
            StartDateUtc = tenancy.StartDateUtc,
            EndDateUtc = tenancy.EndDateUtc,
            RentAmount = tenancy.RentAmount,
            RentFrequency = tenancy.RentFrequency.ToString(),
            ServiceChargeAmount = tenancy.ServiceChargeAmount,
            SecurityDepositAmount = tenancy.SecurityDepositAmount,
            ExpiresAtUtc = invitation.ExpiresAtUtc
        };
    }

    public async Task<Tenancy> AcceptInvitationExplicitConsentAsync(
        Guid acceptingUserId,
        string rawInvitationToken,
        CancellationToken ct = default,
        string? logonUserEmail = null)
    {
        var tokenHash = _tokens.ComputeSha256(rawInvitationToken.Trim());
        var invitation = await _db.TenantInvitations.FirstOrDefaultAsync(i => i.TokenHash == tokenHash, ct)
                         ?? throw new InvalidOperationException("Invalid tenant invitation token.");

        if (invitation.IsDeactivated)
            throw new InvalidOperationException("This tenancy invitation code has been deactivated by the landlord. Ask your landlord for the regenerated invitation code.");

        if (invitation.IsUsed)
            throw new InvalidOperationException("This one-time tenant invitation has already been activated. Once activated, only the landlord can deactivate and regenerate an invitation code for the property.");

        if (invitation.ExpiresAtUtc < DateTime.UtcNow)
            throw new InvalidOperationException("This tenant invitation has expired. Ask your landlord to send a fresh invitation.");

        var acceptingUser = await _db.Users.AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == acceptingUserId, ct);
        string? resolvedLogonEmail = !string.IsNullOrWhiteSpace(acceptingUser?.Email)
            ? acceptingUser.Email.Trim().ToLowerInvariant()
            : (!string.IsNullOrWhiteSpace(logonUserEmail) ? logonUserEmail.Trim().ToLowerInvariant() : null);

        var tenant = await _db.Tenants.FirstAsync(t => t.Id == invitation.TenantId, ct);
        if (tenant.UserId.HasValue && tenant.UserId.Value != acceptingUserId)
        {
            bool sharedWithOtherTenancies = await _db.Tenancies.AsNoTracking()
                .AnyAsync(t => t.TenantId == tenant.Id && t.Id != invitation.DraftTenancyId, ct);
            if (sharedWithOtherTenancies)
            {
                var isolatedTenant = new Tenant
                {
                    OrganisationId = tenant.OrganisationId,
                    UserId = acceptingUserId,
                    FullName = tenant.FullName,
                    Email = !string.IsNullOrWhiteSpace(resolvedLogonEmail) ? resolvedLogonEmail : tenant.Email,
                    PhoneNumber = tenant.PhoneNumber,
                    IsEnabled = true,
                    PortalConsentAccepted = true,
                    PortalConsentAcceptedAtUtc = DateTime.UtcNow,
                    ContactVerified = true
                };
                _db.Tenants.Add(isolatedTenant);
                var linkedDraftTenancy = await _db.Tenancies.FirstAsync(t => t.Id == invitation.DraftTenancyId, ct);
                linkedDraftTenancy.TenantId = isolatedTenant.Id;
                invitation.TenantId = isolatedTenant.Id;
                tenant = isolatedTenant;
            }
        }
        string previousTenantEmail = tenant.Email;
        tenant.UserId = acceptingUserId;
        if (!string.IsNullOrWhiteSpace(resolvedLogonEmail))
        {
            // Sync the landlord-created tenant email to the logged-in tenant's actual account email upon activation
            tenant.Email = resolvedLogonEmail;
            invitation.Email = resolvedLogonEmail;
        }
        tenant.PortalConsentAccepted = true;
        tenant.PortalConsentAcceptedAtUtc = DateTime.UtcNow;
        tenant.ContactVerified = true;

        var now = DateTime.UtcNow;
        var tenancy = await _db.Tenancies.FirstAsync(t => t.Id == invitation.DraftTenancyId, ct);
        tenancy.Status = tenancy.EndDateUtc < now
            ? TenancyStatus.Expired
            : (tenancy.EndDateUtc <= now.AddDays(60) ? TenancyStatus.ExpiringSoon : TenancyStatus.Active);
        tenancy.UpdatedAtUtc = now;

        invitation.IsUsed = true;
        invitation.AcceptedAtUtc = now;
        invitation.AcceptedByUserId = acceptingUserId;
        invitation.InvitationCodePreview = "[ACCEPTED-REDACTED]";

        // Ensure user has Tenant role assignment
        bool hasTenantRole = await _db.UserRoleAssignments.AnyAsync(
            r => r.UserId == acceptingUserId && r.Role == SystemRole.Tenant, ct);
        if (!hasTenantRole)
        {
            _db.UserRoleAssignments.Add(new UserRoleAssignment
            {
                UserId = acceptingUserId,
                Role = SystemRole.Tenant,
                OrganisationId = invitation.OrganisationId
            });
        }

        // Create initial Rent Schedule & Rent Obligation only if none exists yet (e.g. PendingInvitation flow)
        bool alreadyHasSchedule = await _db.RentSchedules.AnyAsync(s => s.TenancyId == tenancy.Id, ct);
        if (!alreadyHasSchedule)
        {
            var schedule = new RentSchedule
            {
                OrganisationId = tenancy.OrganisationId,
                TenancyId = tenancy.Id,
                PropertyId = tenancy.PropertyId,
                UnitId = tenancy.UnitId,
                TenantId = tenant.Id,
                Frequency = tenancy.RentFrequency,
                BaseAmount = tenancy.RentAmount,
                StartDateUtc = tenancy.StartDateUtc,
                NextDueDateUtc = tenancy.StartDateUtc
            };
            _db.RentSchedules.Add(schedule);

            var rentObligation = new RentObligation
            {
                OrganisationId = tenancy.OrganisationId,
                TenancyId = tenancy.Id,
                RentScheduleId = schedule.Id,
                PropertyId = tenancy.PropertyId,
                UnitId = tenancy.UnitId,
                TenantId = tenant.Id,
                ObligationType = ObligationType.Rent,
                Title = $"Initial {tenancy.RentFrequency} Rent ({tenancy.StartDateUtc:MMM yyyy} – {tenancy.EndDateUtc:MMM yyyy})",
                PeriodStartUtc = tenancy.StartDateUtc,
                PeriodEndUtc = tenancy.EndDateUtc,
                DueDateUtc = tenancy.StartDateUtc.AddDays(7),
                TotalAmount = tenancy.RentAmount,
                AmountPaid = 0m,
                BalanceAmount = tenancy.RentAmount,
                Status = ObligationStatus.Pending
            };
            _db.RentObligations.Add(rentObligation);

            _db.FinancialTransactions.Add(new FinancialTransaction
            {
                OrganisationId = tenancy.OrganisationId,
                PropertyId = tenancy.PropertyId,
                TenancyId = tenancy.Id,
                LedgerType = TransactionLedgerType.ObligationCreated,
                Purpose = PaymentPurpose.RentalPayment,
                Amount = tenancy.RentAmount,
                IsCredit = false,
                Description = rentObligation.Title,
                ActorUserId = acceptingUserId
            });
        }

        _audit.EnqueueAudit(
            "Tenancy.ActivatedByConsent",
            nameof(Tenancy),
            tenancy.Id.ToString(),
            tenancy.OrganisationId,
            acceptingUserId,
            new
            {
                summary = !string.Equals(previousTenantEmail, tenant.Email, StringComparison.OrdinalIgnoreCase)
                    ? $"Activated tenancy for {tenant.FullName} and updated tenant email from '{previousTenantEmail}' to '{tenant.Email}'"
                    : $"Activated tenancy for {tenant.FullName} ({tenant.Email})",
                previousTenantEmail,
                updatedTenantEmail = tenant.Email
            });
        _audit.EnqueueOutboxEvent(EventRoutingKeys.TenancyActivated, tenancy.Id, tenancy.OrganisationId, acceptingUserId);

        // Automatically enrol the newly activated tenant into any existing Landlord Portfolio or Building community chat rooms
        var communityRooms = await _db.Conversations.AsNoTracking()
            .Where(c => c.OrganisationId == tenancy.OrganisationId &&
                        c.ConversationType == ConversationType.GroupChatroom &&
                        (c.PropertyId == null || c.PropertyId == tenancy.PropertyId))
            .Select(c => c.Id)
            .ToListAsync(ct);

        if (communityRooms.Count > 0)
        {
            var alreadyInRooms = (await _db.ConversationMembers.AsNoTracking()
                .Where(m => communityRooms.Contains(m.ConversationId) && m.UserId == acceptingUserId)
                .Select(m => m.ConversationId)
                .ToListAsync(ct)).ToHashSet();

            foreach (var roomId in communityRooms)
            {
                if (!alreadyInRooms.Contains(roomId))
                {
                    _db.ConversationMembers.Add(new Domain.Modules.Communications.ConversationMember
                    {
                        ConversationId = roomId,
                        UserId = acceptingUserId,
                        DisplayRole = "Resident"
                    });
                }
            }
        }

        await _db.SaveChangesAsync(ct);

        await _notifications.NotifyUserAsync(
            acceptingUserId, tenancy.OrganisationId,
            "TenancyActivated",
            "Tenancy Portal Activated",
            $"Your tenancy portal is now active. Essential tenancy records, agreements, receipts, and maintenance services remain free.",
            "Your Oga-Landlord tenancy portal is now active.",
            "/tenant", $"tenancy-active-{tenancy.Id}", ct);

        return tenancy;
    }

    /// <summary>
    /// Rents out an apartment after landlord confirms rent &amp; all applicable charges were paid off-platform:
    /// - Creates/updates Tenant &amp; active Tenancy, marks apartment occupied, attaches uploaded Tenancy Agreement,
    /// - Generates a Tenancy Invitation Code, and emails the Tenant both the Invitation Code and Agreement Link.
    /// </summary>
    public async Task<RentOutApartmentResult> RentOutApartmentAsync(
        Guid orgId,
        Guid actorUserId,
        RentOutApartmentRequest req,
        CancellationToken ct = default)
    {
        if (!req.ConfirmRentAndChargesPaidOffPlatform)
        {
            throw new InvalidOperationException(
                "Please ensure and confirm that rent, service charge, and all other applicable charges have been paid off-platform before creating this tenancy.");
        }

        if (string.IsNullOrWhiteSpace(req.TenantFullName))
            throw new InvalidOperationException("Tenant full name is required before creating a tenancy.");

        if (string.IsNullOrWhiteSpace(req.TenantEmail) || !req.TenantEmail.Contains('@'))
            throw new InvalidOperationException("Please enter a valid tenant email address so the invitation code and tenancy agreement link can be sent.");

        if (string.IsNullOrWhiteSpace(req.TenantPhone) || req.TenantPhone.Trim().Length < 7)
            throw new InvalidOperationException("Please enter a valid tenant phone number (for example, +2348012345678).");

        if (req.RentAmount <= 0m)
            throw new InvalidOperationException("Agreed rent amount must be greater than ₦0.");

        if (req.SecurityDepositAmount < 0m || req.ServiceChargeAmount < 0m)
            throw new InvalidOperationException("Service charge and caution deposit amounts cannot be negative.");

        var startUtc = DateTime.SpecifyKind(req.StartDateUtc, DateTimeKind.Utc);
        var endUtc = DateTime.SpecifyKind(req.EndDateUtc, DateTimeKind.Utc);

        var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orgId, ct)
                  ?? throw new InvalidOperationException("Active landlord organisation could not be found.");
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == req.PropertyId && p.OrganisationId == orgId && !p.IsDeleted, ct)
                   ?? throw new InvalidOperationException("Selected property could not be found in your organisation.");
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == req.UnitId && u.PropertyId == prop.Id && u.OrganisationId == orgId && !u.IsDeleted, ct)
                   ?? throw new InvalidOperationException("Selected apartment could not be found under the chosen property.");

        if (endUtc > DateTime.UtcNow)
        {
            await EnsureNoOverlappingTenancyAsync(unit.Id, startUtc, endUtc, null, ct);
        }
        else if (endUtc <= startUtc)
        {
            throw new InvalidOperationException("Tenancy end date must be after the start date.");
        }

        string cleanEmail = req.TenantEmail.Trim().ToLowerInvariant();
        string cleanPhone = req.TenantPhone.Trim();
        string cleanName = req.TenantFullName.Trim();

        // Check if tenant already has a User identity on Oga-Landlord
        var existingUser = await _db.Users.FirstOrDefaultAsync(
            u => u.Email == cleanEmail || u.PhoneNumber == cleanPhone, ct);

        if (existingUser is not null)
        {
            bool hasTenantRole = await _db.UserRoleAssignments.AnyAsync(
                r => r.UserId == existingUser.Id && r.Role == SystemRole.Tenant, ct);
            if (!hasTenantRole)
            {
                _db.UserRoleAssignments.Add(new UserRoleAssignment
                {
                    UserId = existingUser.Id,
                    Role = SystemRole.Tenant,
                    OrganisationId = orgId
                });
            }
        }

        var tenant = await _db.Tenants.FirstOrDefaultAsync(
            t => t.OrganisationId == orgId &&
                 ((existingUser != null && t.UserId == existingUser.Id) || t.Email.ToLower() == cleanEmail), ct);

        if (tenant is null)
        {
            tenant = new Tenant
            {
                OrganisationId = orgId,
                UserId = existingUser?.Id,
                FullName = cleanName,
                Email = cleanEmail,
                PhoneNumber = cleanPhone,
                PortalConsentAccepted = false,
                ContactVerified = false
            };
            _db.Tenants.Add(tenant);
        }
        else
        {
            tenant.FullName = cleanName;
            tenant.Email = cleanEmail;
            tenant.PhoneNumber = cleanPhone;
            tenant.UserId ??= existingUser?.Id;
        }

        var now = DateTime.UtcNow;
        var computedStatus = endUtc < now
            ? TenancyStatus.Expired
            : (endUtc <= now.AddDays(60) ? TenancyStatus.ExpiringSoon : TenancyStatus.Active);

        var tenancy = new Tenancy
        {
            OrganisationId = orgId,
            PropertyId = prop.Id,
            UnitId = unit.Id,
            TenantId = tenant.Id,
            StartDateUtc = startUtc,
            EndDateUtc = endUtc,
            RentAmount = decimal.Round(req.RentAmount, 2),
            RentFrequency = req.RentFrequency,
            SecurityDepositAmount = decimal.Round(req.SecurityDepositAmount, 2),
            ServiceChargeAmount = decimal.Round(req.ServiceChargeAmount, 2),
            PaymentTerms = "Settled directly off-platform prior to tenancy creation",
            SpecialConditions = req.SpecialConditions,
            Status = computedStatus,
            CurrentTermVersion = 1
        };
        _db.Tenancies.Add(tenancy);

        _db.TenancyTerms.Add(new TenancyTerm
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            VersionNumber = 1,
            StartDateUtc = startUtc,
            EndDateUtc = endUtc,
            RentAmount = tenancy.RentAmount,
            RentFrequency = tenancy.RentFrequency,
            SecurityDepositAmount = tenancy.SecurityDepositAmount,
            ServiceChargeAmount = tenancy.ServiceChargeAmount,
            SpecialConditions = req.SpecialConditions,
            RecordedByUserId = actorUserId
        });

        // Update apartment availability if tenancy is ongoing
        if (endUtc >= now)
        {
            unit.IsMarkedVacant = false;
            unit.VacantDateUtc = null;
            unit.IsAvailableForListing = false;

            var activeListings = await _db.PropertyListings
                .Where(l => l.UnitId == unit.Id && l.Status == ListingStatus.Published)
                .ToListAsync(ct);
            foreach (var l in activeListings)
                l.Status = ListingStatus.Paused;
        }

        // Persist parent Tenant & Tenancy before inserting dependent Agreement / Finance / Invitation records
        // so PostgreSQL FK constraints (e.g. FK_Agreements_Tenancies_TenancyId) are strictly honoured.
        await _db.SaveChangesAsync(ct);

        // Record off-platform settled RentSchedule (zero portal payment balance)
        var schedule = new RentSchedule
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            PropertyId = prop.Id,
            UnitId = unit.Id,
            TenantId = tenant.Id,
            Frequency = tenancy.RentFrequency,
            BaseAmount = tenancy.RentAmount,
            StartDateUtc = startUtc,
            NextDueDateUtc = endUtc
        };
        _db.RentSchedules.Add(schedule);

        if (tenancy.SecurityDepositAmount > 0m)
        {
            _db.Deposits.Add(new Deposit
            {
                OrganisationId = orgId,
                TenancyId = tenancy.Id,
                TenantId = tenant.Id,
                PropertyId = prop.Id,
                UnitId = unit.Id,
                AmountHeld = tenancy.SecurityDepositAmount,
                AmountRefunded = 0m,
                Status = "Held (Off-Platform)"
            });
        }

        // Attach Uploaded Tenancy Agreement (strictly enforce cross-org & cross-user StoredFile ownership!)
        Domain.Modules.Storage.StoredFile? uploadedFile = null;
        if (req.UploadedAgreementFileId.HasValue)
        {
            uploadedFile = await _db.StoredFiles.AsNoTracking()
                .FirstOrDefaultAsync(f => f.Id == req.UploadedAgreementFileId.Value && f.Status != "Deleted", ct);
            if (uploadedFile is null)
                throw new KeyNotFoundException("Uploaded agreement file could not be found.");

            bool belongsToOrgOrActor = uploadedFile.OrganisationId == orgId ||
                                       (uploadedFile.OrganisationId == null && uploadedFile.UploadedByUserId == actorUserId);
            if (!belongsToOrgOrActor)
                throw new UnauthorizedAccessException("Access denied: You cannot attach a document belonging to another organisation or user.");
        }

        string resolvedAgreementTitle = !string.IsNullOrWhiteSpace(req.AgreementTitle)
            ? req.AgreementTitle.Trim()
            : $"Tenancy Agreement — {prop.Name} ({unit.UnitNumber})";

        var agreement = new Agreement
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            PropertyId = prop.Id,
            UnitId = unit.Id,
            TenantId = tenant.Id,
            Title = resolvedAgreementTitle,
            GoverningState = prop.State,
            Status = AgreementStatus.UnderReview,
            CurrentVersion = 1,
            EffectiveFromUtc = startUtc,
            ExpiresAtUtc = endUtc
        };
        _db.Agreements.Add(agreement);

        string agreementBody = uploadedFile is not null
            ? $"Uploaded tenancy agreement document: {uploadedFile.OriginalFileName}"
            : BuildReviewedAgreementText(org?.Name ?? "Landlord", tenant.FullName, prop, unit, tenancy, prop.State, req.SpecialConditions, null);

        _db.AgreementVersions.Add(new AgreementVersion
        {
            OrganisationId = orgId,
            AgreementId = agreement.Id,
            VersionNumber = 1,
            ContentBody = agreementBody,
            UploadedFileId = uploadedFile?.Id,
            DocumentUrl = uploadedFile?.ObjectKey,
            ChangeSummary = uploadedFile is not null
                ? $"Uploaded {uploadedFile.OriginalFileName} at tenancy creation"
                : "Generated standard tenancy agreement at tenancy creation",
            CreatedByUserId = actorUserId
        });

        // Generate Tenancy Invitation Code for Tenant
        string rawSuffix = _tokens.GenerateSecureRandomToken(10)
            .Replace("-", "")
            .Replace("_", "")
            .ToUpperInvariant();
        if (rawSuffix.Length > 10) rawSuffix = rawSuffix[..10];
        string invitationCode = $"OGL-INV-{rawSuffix}";
        string tokenHash = _tokens.ComputeSha256(invitationCode);

        var invitation = new TenantInvitation
        {
            OrganisationId = orgId,
            TenantId = tenant.Id,
            PropertyId = prop.Id,
            UnitId = unit.Id,
            DraftTenancyId = tenancy.Id,
            Email = tenant.Email,
            PhoneNumber = tenant.PhoneNumber,
            TokenHash = tokenHash,
            InvitationCodePreview = invitationCode,
            ExpiresAtUtc = now.AddDays(30),
            InvitedByUserId = actorUserId
        };
        _db.TenantInvitations.Add(invitation);

        _audit.EnqueueAudit(
            "Tenancy.RentedOut",
            nameof(Tenancy),
            tenancy.Id.ToString(),
            orgId,
            actorUserId,
            new { summary = $"{tenant.FullName} — {prop.Name} ({unit.UnitNumber})", invitationCode });

        await _db.SaveChangesAsync(ct);

        string webBase = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');
        string apiBase = (_config?["Backend:ApiBaseUrl"] ?? "http://localhost:5088/api/v1").TrimEnd('/');
        string sig = ComputeAgreementShareSignature(agreement.Id, tenancy.Id);
        string agreementShareUrl = $"{apiBase}/agreements/{agreement.Id}/shared?sig={sig}";
        string acceptInvitationUrl = $"{webBase}/accept-invitation?code={Uri.EscapeDataString(invitationCode)}";

        bool emailSent = false;
        if (_email is not null)
        {
            var (ok, _) = await _email.SendTemplatedEmailAsync(
                tenant.Email,
                $"Your Tenancy Invitation & Agreement — {prop.Name} ({unit.UnitNumber})",
                "tenancy-rented-invitation.html",
                new Dictionary<string, string>
                {
                    ["RecipientName"] = tenant.FullName,
                    ["OrganisationName"] = org?.Name ?? "Your Landlord",
                    ["PropertyAndUnit"] = $"{prop.Name} — {unit.UnitNumber}",
                    ["PropertyAddress"] = $"{prop.StreetAddress}, {prop.Neighbourhood}, {prop.CityOrLga}, {prop.State}",
                    ["LeasePeriod"] = $"{startUtc:dd MMM yyyy} – {endUtc:dd MMM yyyy}",
                    ["FormattedRent"] = $"₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})",
                    ["InvitationToken"] = invitationCode,
                    ["ExpiresAt"] = invitation.ExpiresAtUtc.ToString("dd MMM yyyy"),
                    ["AgreementFileName"] = uploadedFile?.OriginalFileName ?? $"{resolvedAgreementTitle}.html",
                    ["AgreementUrl"] = agreementShareUrl,
                    ["AcceptInvitationUrl"] = acceptInvitationUrl,
                    ["SignUpUrl"] = $"{webBase}/register?role=Tenant",
                    ["SignInUrl"] = $"{webBase}/login",
                    ["ActivateInvitationUrl"] = $"{webBase}/tenant?tab=activate-invitation",
                    ["ActionUrl"] = acceptInvitationUrl
                },
                ct);
            emailSent = ok;
        }

        if (existingUser is not null)
        {
            await _notifications.NotifyUserAsync(
                existingUser.Id, orgId,
                "TenancyInvitationSent",
                $"Tenancy Invitation — {prop.Name} ({unit.UnitNumber})",
                $"Your landlord created a tenancy for {prop.Name} ({unit.UnitNumber}). Invitation Code: {invitationCode}. Sign in to your Tenant Portal and open Activate Invitation Code to link your tenancy.",
                "New tenancy invitation & agreement available.",
                $"/tenant?tab=activate-invitation",
                $"tenancy-rentout-{tenancy.Id}", ct);
        }

        return new RentOutApartmentResult(
            tenant,
            tenancy,
            invitation,
            invitationCode,
            agreement,
            agreementShareUrl,
            emailSent);
    }

    private async Task EnsureLandlordAuthorityForPropertyAsync(Guid orgId, Guid actorUserId, CancellationToken ct, Guid? propertyId = null)
    {
        var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orgId, ct)
                  ?? throw new InvalidOperationException("Landlord organisation not found.");
        if (!org.IsActive)
            throw new UnauthorizedAccessException("This landlord organisation has been disabled.");

        if (org.OwnerUserId == actorUserId)
            return;

        var membership = await _db.UserOrganisationMemberships.AsNoTracking()
            .FirstOrDefaultAsync(m => m.OrganisationId == orgId && m.UserId == actorUserId && m.IsActive, ct);

        if (membership is null ||
            membership.Role is not (SystemRole.OrganisationOwner or SystemRole.OrganisationAdministrator or SystemRole.PropertyManager))
        {
            throw new UnauthorizedAccessException("Only an Organisation Owner, Administrator, or Property Manager can manage tenancy invitations for this property.");
        }

        if (propertyId.HasValue && !membership.CanAccessAllProperties && membership.Role == SystemRole.PropertyManager)
        {
            var assigned = string.IsNullOrWhiteSpace(membership.AssignedPropertyIdsJson)
                ? new List<Guid>()
                : (System.Text.Json.JsonSerializer.Deserialize<List<Guid>>(membership.AssignedPropertyIdsJson) ?? new List<Guid>());
            if (!assigned.Contains(propertyId.Value))
                throw new UnauthorizedAccessException("Your staff account is not assigned to this property.");
        }
    }

    private async Task RevokeEndedTenantConversationMembershipAsync(Guid orgId, Guid tenancyId, Guid propertyId, Guid? tenantUserId, CancellationToken ct)
    {
        if (!tenantUserId.HasValue)
            return;

        Guid uid = tenantUserId.Value;
        bool stillActiveInProperty = await (
            from t in _db.Tenancies.AsNoTracking()
            join tn in _db.Tenants.AsNoTracking() on t.TenantId equals tn.Id
            where t.OrganisationId == orgId && t.Id != tenancyId && t.PropertyId == propertyId &&
                  tn.UserId == uid && tn.IsEnabled && tn.PortalConsentAccepted &&
                  (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon || t.Status == TenancyStatus.PendingInvitation)
            select t.Id
        ).AnyAsync(ct);

        bool stillActiveInOrg = stillActiveInProperty || await (
            from t in _db.Tenancies.AsNoTracking()
            join tn in _db.Tenants.AsNoTracking() on t.TenantId equals tn.Id
            where t.OrganisationId == orgId && t.Id != tenancyId &&
                  tn.UserId == uid && tn.IsEnabled && tn.PortalConsentAccepted &&
                  (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon || t.Status == TenancyStatus.PendingInvitation)
            select t.Id
        ).AnyAsync(ct);

        var affectedConvIds = await _db.Conversations.AsNoTracking()
            .Where(c => c.OrganisationId == orgId &&
                        (!stillActiveInOrg ||
                         (!stillActiveInProperty && c.PropertyId == propertyId)))
            .Select(c => c.Id)
            .ToListAsync(ct);

        if (affectedConvIds.Count > 0)
        {
            var memberRows = await _db.ConversationMembers
                .Where(m => m.UserId == uid && affectedConvIds.Contains(m.ConversationId) && !m.IsBlocked)
                .ToListAsync(ct);
            foreach (var row in memberRows)
            {
                row.IsBlocked = true;
            }
        }
    }

    /// <summary>
    /// Landlord-only: Deactivates an active or pending invitation code on a property tenancy and unlinks portal consent
    /// for that tenancy until the landlord regenerates a new code.
    /// </summary>
    public async Task<int> DeactivateTenancyInvitationAsync(
        Guid orgId,
        Guid tenancyId,
        Guid actorUserId,
        string? reason = null,
        CancellationToken ct = default)
    {
        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == tenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        await EnsureLandlordAuthorityForPropertyAsync(orgId, actorUserId, ct, tenancy.PropertyId);
        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId && p.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Property not found.");
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == tenancy.UnitId && u.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Apartment unit not found.");
        var tenant = await _db.Tenants.FirstOrDefaultAsync(tn => tn.Id == tenancy.TenantId && tn.OrganisationId == orgId, ct)
                     ?? throw new KeyNotFoundException("Tenant record not found.");
        Guid? previousTenantUserId = tenant.UserId;

        var now = DateTime.UtcNow;
        var invitations = await _db.TenantInvitations
            .Where(i => i.OrganisationId == orgId && i.DraftTenancyId == tenancy.Id && !i.IsDeactivated)
            .ToListAsync(ct);

        foreach (var inv in invitations)
        {
            inv.IsDeactivated = true;
            inv.DeactivatedAtUtc = now;
            inv.DeactivatedByUserId = actorUserId;
            inv.InvitationCodePreview = "[DEACTIVATED]";
        }

        bool hasOtherActiveTenancyInvitation = await _db.TenantInvitations.AsNoTracking()
            .AnyAsync(i =>
                i.OrganisationId == orgId &&
                i.TenantId == tenant.Id &&
                i.DraftTenancyId != tenancy.Id &&
                i.IsUsed &&
                !i.IsDeactivated, ct);

        if (!hasOtherActiveTenancyInvitation)
        {
            tenant.PortalConsentAccepted = false;
            tenant.PortalConsentAcceptedAtUtc = null;
            tenant.UserId = null;
        }

        await RevokeEndedTenantConversationMembershipAsync(orgId, tenancy.Id, tenancy.PropertyId, previousTenantUserId, ct);

        _audit.EnqueueAudit(
            "TenantInvitation.Deactivated",
            nameof(TenantInvitation),
            tenancy.Id.ToString(),
            orgId,
            actorUserId,
            new { summary = $"{tenant.FullName} — {prop.Name} ({unit.UnitNumber})", reason });

        await _db.SaveChangesAsync(ct);
        return invitations.Count;
    }

    /// <summary>
    /// Landlord-only: Deactivates any existing (pending or already-activated) invitation code for the property tenancy,
    /// generates a brand-new OGL-INV-... invitation code, and emails the tenant with Play Store + App Store links and
    /// Sign-Up / Sign-In activation instructions.
    /// </summary>
    public async Task<RegeneratedTenancyInvitationResult> RegenerateTenancyInvitationAsync(
        Guid orgId,
        Guid tenancyId,
        Guid actorUserId,
        string? reason = null,
        CancellationToken ct = default)
    {
        var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orgId, ct);
        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == tenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        await EnsureLandlordAuthorityForPropertyAsync(orgId, actorUserId, ct, tenancy.PropertyId);
        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId && p.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Property not found.");
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == tenancy.UnitId && u.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Apartment unit not found.");
        var tenant = await _db.Tenants.FirstOrDefaultAsync(tn => tn.Id == tenancy.TenantId && tn.OrganisationId == orgId, ct)
                     ?? throw new KeyNotFoundException("Tenant record not found.");
        Guid? previousTenantUserId = tenant.UserId;

        var now = DateTime.UtcNow;
        var priorInvitations = await _db.TenantInvitations
            .Where(i => i.OrganisationId == orgId && i.DraftTenancyId == tenancy.Id && !i.IsDeactivated)
            .ToListAsync(ct);

        foreach (var prev in priorInvitations)
        {
            prev.IsDeactivated = true;
            prev.DeactivatedAtUtc = now;
            prev.DeactivatedByUserId = actorUserId;
            prev.InvitationCodePreview = "[REPLACED]";
        }

        bool hasOtherActiveTenancyInvitation = await _db.TenantInvitations.AsNoTracking()
            .AnyAsync(i =>
                i.OrganisationId == orgId &&
                i.TenantId == tenant.Id &&
                i.DraftTenancyId != tenancy.Id &&
                i.IsUsed &&
                !i.IsDeactivated, ct);

        if (!hasOtherActiveTenancyInvitation)
        {
            tenant.PortalConsentAccepted = false;
            tenant.PortalConsentAcceptedAtUtc = null;
            tenant.UserId = null;
        }

        await RevokeEndedTenantConversationMembershipAsync(orgId, tenancy.Id, tenancy.PropertyId, previousTenantUserId, ct);

        string rawSuffix = _tokens.GenerateSecureRandomToken(10)
            .Replace("-", "")
            .Replace("_", "")
            .ToUpperInvariant();
        if (rawSuffix.Length > 10) rawSuffix = rawSuffix[..10];
        string newCode = $"OGL-INV-{rawSuffix}";
        string tokenHash = _tokens.ComputeSha256(newCode);

        var newInvitation = new TenantInvitation
        {
            OrganisationId = orgId,
            TenantId = tenant.Id,
            PropertyId = prop.Id,
            UnitId = unit.Id,
            DraftTenancyId = tenancy.Id,
            Email = tenant.Email,
            PhoneNumber = tenant.PhoneNumber,
            TokenHash = tokenHash,
            InvitationCodePreview = newCode,
            ExpiresAtUtc = now.AddDays(30),
            InvitedByUserId = actorUserId
        };
        _db.TenantInvitations.Add(newInvitation);

        _audit.EnqueueAudit(
            "TenantInvitation.Regenerated",
            nameof(TenantInvitation),
            newInvitation.Id.ToString(),
            orgId,
            actorUserId,
            new { summary = $"{tenant.FullName} — {prop.Name} ({unit.UnitNumber}) -> {newCode}", reason });

        await _db.SaveChangesAsync(ct);

        string webBase = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');
        string apiBase = (_config?["Backend:ApiBaseUrl"] ?? "http://localhost:5088/api/v1").TrimEnd('/');
        string acceptInvitationUrl = $"{webBase}/accept-invitation?code={Uri.EscapeDataString(newCode)}";

        var agreement = await _db.Agreements.AsNoTracking()
            .OrderByDescending(a => a.UpdatedAtUtc)
            .FirstOrDefaultAsync(a => a.TenancyId == tenancy.Id && a.OrganisationId == orgId, ct);

        bool emailSent = false;
        if (_email is not null)
        {
            if (agreement is not null)
            {
                string sig = ComputeAgreementShareSignature(agreement.Id, tenancy.Id);
                string agreementShareUrl = $"{apiBase}/agreements/{agreement.Id}/shared?sig={sig}";
                var (ok, _) = await _email.SendTemplatedEmailAsync(
                    tenant.Email,
                    $"Updated Tenancy Invitation Code — {prop.Name} ({unit.UnitNumber})",
                    "tenancy-rented-invitation.html",
                    new Dictionary<string, string>
                    {
                        ["RecipientName"] = tenant.FullName,
                        ["OrganisationName"] = org?.Name ?? "Your Landlord",
                        ["PropertyAndUnit"] = $"{prop.Name} — {unit.UnitNumber}",
                        ["PropertyAddress"] = $"{prop.StreetAddress}, {prop.Neighbourhood}, {prop.CityOrLga}, {prop.State}",
                        ["LeasePeriod"] = $"{tenancy.StartDateUtc:dd MMM yyyy} – {tenancy.EndDateUtc:dd MMM yyyy}",
                        ["FormattedRent"] = $"₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})",
                        ["InvitationToken"] = newCode,
                        ["ExpiresAt"] = newInvitation.ExpiresAtUtc.ToString("dd MMM yyyy"),
                        ["AgreementFileName"] = agreement.Title,
                        ["AgreementUrl"] = agreementShareUrl,
                        ["AcceptInvitationUrl"] = acceptInvitationUrl,
                        ["SignUpUrl"] = $"{webBase}/register?role=Tenant",
                        ["SignInUrl"] = $"{webBase}/login",
                        ["ActivateInvitationUrl"] = $"{webBase}/tenant?tab=activate-invitation",
                        ["ActionUrl"] = acceptInvitationUrl
                    },
                    ct);
                emailSent = ok;
            }
            else
            {
                var (ok, _) = await _email.SendTemplatedEmailAsync(
                    tenant.Email,
                    $"Updated Tenancy Invitation Code — {prop.Name} ({unit.UnitNumber})",
                    "tenant-invitation.html",
                    new Dictionary<string, string>
                    {
                        ["RecipientName"] = tenant.FullName,
                        ["OrganisationName"] = org?.Name ?? "Your Landlord",
                        ["PropertyAndUnit"] = $"{prop.Name} — {unit.UnitNumber}",
                        ["FormattedRent"] = $"₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})",
                        ["InvitationToken"] = newCode,
                        ["ExpiresAt"] = newInvitation.ExpiresAtUtc.ToString("dd MMM yyyy"),
                        ["SignUpUrl"] = $"{webBase}/register?role=Tenant",
                        ["SignInUrl"] = $"{webBase}/login",
                        ["ActivateInvitationUrl"] = $"{webBase}/tenant?tab=activate-invitation",
                        ["ActionUrl"] = acceptInvitationUrl
                    },
                    ct);
                emailSent = ok;
            }
        }

        return new RegeneratedTenancyInvitationResult(
            tenancy.Id,
            prop.Id,
            prop.Name,
            unit.UnitNumber,
            tenant.Email,
            newCode,
            newInvitation.ExpiresAtUtc,
            emailSent);
    }

    /// <summary>
    /// Landlord-only: Updates a tenant's profile/contact details (FullName, Email, PhoneNumber,
    /// EmployerOrOccupation, EmergencyContactName, EmergencyContactPhone). Any open/unlinked
    /// invitation records for this tenant are automatically synced with the updated email &amp; phone.
    /// </summary>
    public async Task<UpdatedTenantResult> UpdateTenantAsync(
        Guid orgId,
        Guid tenantId,
        Guid actorUserId,
        UpdateTenantRequest req,
        CancellationToken ct = default)
    {
        string fullName = (req.FullName ?? string.Empty).Trim();
        string email = (req.Email ?? string.Empty).Trim().ToLowerInvariant();
        string phone = (req.PhoneNumber ?? string.Empty).Trim();

        if (string.IsNullOrWhiteSpace(fullName))
            throw new InvalidOperationException("Tenant full name is required.");
        if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
            throw new InvalidOperationException("A valid tenant email address is required.");
        if (string.IsNullOrWhiteSpace(phone))
            throw new InvalidOperationException("Tenant phone number is required.");

        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId && t.OrganisationId == orgId, ct)
                     ?? throw new KeyNotFoundException("Tenant record not found.");

        var primaryPropId = await _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && t.TenantId == tenant.Id)
            .OrderByDescending(t => t.EndDateUtc)
            .Select(t => (Guid?)t.PropertyId)
            .FirstOrDefaultAsync(ct);

        if (primaryPropId.HasValue)
            await EnsureLandlordAuthorityForPropertyAsync(orgId, actorUserId, ct, primaryPropId.Value);

        string prevSummary = $"{tenant.FullName} ({tenant.Email} · {tenant.PhoneNumber})";

        tenant.FullName = fullName;
        tenant.Email = email;
        tenant.PhoneNumber = phone;
        tenant.EmployerOrOccupation = string.IsNullOrWhiteSpace(req.EmployerOrOccupation)
            ? null
            : req.EmployerOrOccupation.Trim();
        tenant.EmergencyContactName = string.IsNullOrWhiteSpace(req.EmergencyContactName)
            ? null
            : req.EmergencyContactName.Trim();
        tenant.EmergencyContactPhone = string.IsNullOrWhiteSpace(req.EmergencyContactPhone)
            ? null
            : req.EmergencyContactPhone.Trim();
        tenant.UpdatedAtUtc = DateTime.UtcNow;

        var openInvitations = await _db.TenantInvitations
            .Where(i => i.OrganisationId == orgId && i.TenantId == tenant.Id && !i.IsUsed && !i.IsDeactivated)
            .ToListAsync(ct);

        foreach (var inv in openInvitations)
        {
            inv.Email = email;
            inv.PhoneNumber = phone;
        }

        _audit.EnqueueAudit(
            "Tenant.Updated",
            nameof(Tenant),
            tenant.Id.ToString(),
            orgId,
            actorUserId,
            new
            {
                summary = $"Updated tenant {tenant.FullName} ({tenant.Email})",
                previous = prevSummary,
                updatedOpenInvitations = openInvitations.Count
            });

        await _db.SaveChangesAsync(ct);

        return new UpdatedTenantResult(
            tenant.Id,
            tenant.UserId,
            tenant.FullName,
            tenant.Email,
            tenant.PhoneNumber,
            tenant.EmployerOrOccupation,
            tenant.EmergencyContactName,
            tenant.EmergencyContactPhone,
            tenant.PortalConsentAccepted,
            openInvitations.Count);
    }

    /// <summary>
    /// Landlord-only: Resends the invitation code email ONLY when the tenancy has not yet been linked
    /// to a tenant account. Reuses the current active invitation code if still valid, or generates a fresh
    /// code if expired/deactivated.
    /// </summary>
    public async Task<RegeneratedTenancyInvitationResult> ResendTenancyInvitationAsync(
        Guid orgId,
        Guid tenancyId,
        Guid actorUserId,
        string? reason = null,
        CancellationToken ct = default)
    {
        var org = await _db.Organisations.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orgId, ct);
        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == tenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        await EnsureLandlordAuthorityForPropertyAsync(orgId, actorUserId, ct, tenancy.PropertyId);
        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId && p.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Property not found.");
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == tenancy.UnitId && u.OrganisationId == orgId, ct)
                   ?? throw new KeyNotFoundException("Apartment unit not found.");
        var tenant = await _db.Tenants.FirstOrDefaultAsync(tn => tn.Id == tenancy.TenantId && tn.OrganisationId == orgId, ct)
                     ?? throw new KeyNotFoundException("Tenant record not found.");

        var latestInv = await _db.TenantInvitations
            .Where(i => i.OrganisationId == orgId && i.DraftTenancyId == tenancy.Id)
            .OrderByDescending(i => i.CreatedAtUtc)
            .FirstOrDefaultAsync(ct);

        bool alreadyLinked = latestInv is { IsUsed: true, IsDeactivated: false } ||
                             (latestInv is null && tenant.PortalConsentAccepted && tenant.UserId.HasValue);

        if (alreadyLinked)
        {
            throw new InvalidOperationException(
                "This tenancy has already been linked to a tenant account. Use Deactivate & Regenerate if you need to revoke access and issue a new code.");
        }

        var now = DateTime.UtcNow;
        bool hasValidReusableCode = latestInv is not null &&
                                    !latestInv.IsUsed &&
                                    !latestInv.IsDeactivated &&
                                    latestInv.ExpiresAtUtc > now &&
                                    !string.IsNullOrWhiteSpace(latestInv.InvitationCodePreview) &&
                                    latestInv.InvitationCodePreview.StartsWith("OGL-INV-", StringComparison.OrdinalIgnoreCase);

        if (!hasValidReusableCode)
        {
            return await RegenerateTenancyInvitationAsync(
                orgId,
                tenancyId,
                actorUserId,
                reason ?? "Resent fresh invitation code because previous code was expired or unavailable",
                ct);
        }

        latestInv!.Email = tenant.Email;
        latestInv.PhoneNumber = tenant.PhoneNumber;
        if (latestInv.ExpiresAtUtc < now.AddDays(7))
            latestInv.ExpiresAtUtc = now.AddDays(30);

        string codeToSend = latestInv.InvitationCodePreview;

        _audit.EnqueueAudit(
            "TenantInvitation.Resent",
            nameof(TenantInvitation),
            latestInv.Id.ToString(),
            orgId,
            actorUserId,
            new { summary = $"Resent {codeToSend} to {tenant.FullName} ({tenant.Email}) — {prop.Name} ({unit.UnitNumber})", reason });

        await _db.SaveChangesAsync(ct);

        string webBase = (_config?["Frontend:WebBaseUrl"] ?? "http://127.0.0.1:5173").TrimEnd('/');
        string apiBase = (_config?["Backend:ApiBaseUrl"] ?? "http://localhost:5088/api/v1").TrimEnd('/');
        string acceptInvitationUrl = $"{webBase}/accept-invitation?code={Uri.EscapeDataString(codeToSend)}";

        var agreement = await _db.Agreements.AsNoTracking()
            .OrderByDescending(a => a.UpdatedAtUtc)
            .FirstOrDefaultAsync(a => a.TenancyId == tenancy.Id && a.OrganisationId == orgId, ct);

        bool emailSent = false;
        if (_email is not null)
        {
            if (agreement is not null)
            {
                string sig = ComputeAgreementShareSignature(agreement.Id, tenancy.Id);
                string agreementShareUrl = $"{apiBase}/agreements/{agreement.Id}/shared?sig={sig}";
                var (ok, _) = await _email.SendTemplatedEmailAsync(
                    tenant.Email,
                    $"Reminder: Your Tenancy Invitation Code — {prop.Name} ({unit.UnitNumber})",
                    "tenancy-rented-invitation.html",
                    new Dictionary<string, string>
                    {
                        ["RecipientName"] = tenant.FullName,
                        ["OrganisationName"] = org?.Name ?? "Your Landlord",
                        ["PropertyAndUnit"] = $"{prop.Name} — {unit.UnitNumber}",
                        ["PropertyAddress"] = $"{prop.StreetAddress}, {prop.Neighbourhood}, {prop.CityOrLga}, {prop.State}",
                        ["LeasePeriod"] = $"{tenancy.StartDateUtc:dd MMM yyyy} – {tenancy.EndDateUtc:dd MMM yyyy}",
                        ["FormattedRent"] = $"₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})",
                        ["InvitationToken"] = codeToSend,
                        ["ExpiresAt"] = latestInv.ExpiresAtUtc.ToString("dd MMM yyyy"),
                        ["AgreementFileName"] = agreement.Title,
                        ["AgreementUrl"] = agreementShareUrl,
                        ["AcceptInvitationUrl"] = acceptInvitationUrl,
                        ["SignUpUrl"] = $"{webBase}/register?role=Tenant",
                        ["SignInUrl"] = $"{webBase}/login",
                        ["ActivateInvitationUrl"] = $"{webBase}/tenant?tab=activate-invitation",
                        ["ActionUrl"] = acceptInvitationUrl
                    },
                    ct);
                emailSent = ok;
            }
            else
            {
                var (ok, _) = await _email.SendTemplatedEmailAsync(
                    tenant.Email,
                    $"Reminder: Your Tenancy Invitation Code — {prop.Name} ({unit.UnitNumber})",
                    "tenant-invitation.html",
                    new Dictionary<string, string>
                    {
                        ["RecipientName"] = tenant.FullName,
                        ["OrganisationName"] = org?.Name ?? "Your Landlord",
                        ["PropertyAndUnit"] = $"{prop.Name} — {unit.UnitNumber}",
                        ["FormattedRent"] = $"₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})",
                        ["InvitationToken"] = codeToSend,
                        ["ExpiresAt"] = latestInv.ExpiresAtUtc.ToString("dd MMM yyyy"),
                        ["SignUpUrl"] = $"{webBase}/register?role=Tenant",
                        ["SignInUrl"] = $"{webBase}/login",
                        ["ActivateInvitationUrl"] = $"{webBase}/tenant?tab=activate-invitation",
                        ["ActionUrl"] = acceptInvitationUrl
                    },
                    ct);
                emailSent = ok;
            }
        }

        return new RegeneratedTenancyInvitationResult(
            tenancy.Id,
            prop.Id,
            prop.Name,
            unit.UnitNumber,
            tenant.Email,
            codeToSend,
            latestInv.ExpiresAtUtc,
            emailSent);
    }

    public async Task<Tenancy> EndTenancyAsync(
        Guid orgId,
        Guid tenancyId,
        Guid actorUserId,
        EndTenancyRequest req,
        CancellationToken ct = default)
    {
        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == tenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new InvalidOperationException("Tenancy not found.");
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == tenancy.UnitId && u.OrganisationId == orgId, ct);
        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId && p.OrganisationId == orgId, ct);
        var tenantUserId = await _db.Tenants.AsNoTracking()
            .Where(tn => tn.Id == tenancy.TenantId && tn.OrganisationId == orgId)
            .Select(tn => tn.UserId)
            .FirstOrDefaultAsync(ct);

        var endedAt = req.EndedAtUtc.HasValue
            ? DateTime.SpecifyKind(req.EndedAtUtc.Value, DateTimeKind.Utc)
            : DateTime.UtcNow;

        tenancy.Status = endedAt < tenancy.EndDateUtc ? TenancyStatus.Terminated : TenancyStatus.Expired;
        tenancy.TerminatedAtUtc = endedAt;
        tenancy.TerminationReason = string.IsNullOrWhiteSpace(req.Reason) ? "Tenancy ended" : req.Reason.Trim();
        if (tenancy.EndDateUtc > endedAt)
            tenancy.EndDateUtc = endedAt;

        if (unit is not null)
        {
            unit.IsMarkedVacant = true;
            unit.VacantDateUtc = endedAt.Date;
            unit.IsAvailableForListing = true;
        }

        await RevokeEndedTenantConversationMembershipAsync(orgId, tenancy.Id, tenancy.PropertyId, tenantUserId, ct);

        _audit.EnqueueAudit(
            "Tenancy.Ended",
            nameof(Tenancy),
            tenancy.Id.ToString(),
            orgId,
            actorUserId,
            new { summary = $"{prop?.Name} ({unit?.UnitNumber})" });

        await _db.SaveChangesAsync(ct);
        return tenancy;
    }

    /// <summary>
    /// Renews a tenancy by creating a new versioned TenancyTerm + TenancyRenewal record without overwriting historical terms (SRS FR-LEASE-005 & FR-LEASE-006).
    /// </summary>
    public async Task<Tenancy> RenewTenancyAsync(
        Guid orgId,
        Guid tenancyId,
        Guid actorUserId,
        RenewTenancyRequest req,
        CancellationToken ct = default)
    {
        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == tenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new InvalidOperationException("Tenancy not found.");

        await EnsureNoOverlappingTenancyAsync(tenancy.UnitId, req.NewStartDateUtc, req.NewEndDateUtc, tenancy.Id, ct);

        int prevVersion = tenancy.CurrentTermVersion;
        int nextVersion = prevVersion + 1;
        DateTime prevEnd = tenancy.EndDateUtc;
        decimal prevRent = tenancy.RentAmount;

        _db.TenancyRenewals.Add(new TenancyRenewal
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            PreviousVersion = prevVersion,
            NewVersion = nextVersion,
            PreviousEndDateUtc = prevEnd,
            NewStartDateUtc = DateTime.SpecifyKind(req.NewStartDateUtc, DateTimeKind.Utc),
            NewEndDateUtc = DateTime.SpecifyKind(req.NewEndDateUtc, DateTimeKind.Utc),
            PreviousRentAmount = prevRent,
            NewRentAmount = decimal.Round(req.NewRentAmount, 2),
            Notes = req.Notes,
            RenewedByUserId = actorUserId
        });

        _db.TenancyTerms.Add(new TenancyTerm
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            VersionNumber = nextVersion,
            StartDateUtc = DateTime.SpecifyKind(req.NewStartDateUtc, DateTimeKind.Utc),
            EndDateUtc = DateTime.SpecifyKind(req.NewEndDateUtc, DateTimeKind.Utc),
            RentAmount = decimal.Round(req.NewRentAmount, 2),
            RentFrequency = tenancy.RentFrequency,
            SecurityDepositAmount = tenancy.SecurityDepositAmount,
            ServiceChargeAmount = decimal.Round(req.NewServiceChargeAmount, 2),
            SpecialConditions = req.Notes,
            RecordedByUserId = actorUserId
        });

        tenancy.CurrentTermVersion = nextVersion;
        tenancy.StartDateUtc = DateTime.SpecifyKind(req.NewStartDateUtc, DateTimeKind.Utc);
        tenancy.EndDateUtc = DateTime.SpecifyKind(req.NewEndDateUtc, DateTimeKind.Utc);
        tenancy.RentAmount = decimal.Round(req.NewRentAmount, 2);
        tenancy.ServiceChargeAmount = decimal.Round(req.NewServiceChargeAmount, 2);
        tenancy.Status = TenancyStatus.Active;
        tenancy.UpdatedAtUtc = DateTime.UtcNow;

        _db.RentObligations.Add(new RentObligation
        {
            OrganisationId = orgId,
            TenancyId = tenancy.Id,
            PropertyId = tenancy.PropertyId,
            UnitId = tenancy.UnitId,
            TenantId = tenancy.TenantId,
            ObligationType = ObligationType.Rent,
            Title = $"Term v{nextVersion} Renewal Rent ({tenancy.StartDateUtc:MMM yyyy} – {tenancy.EndDateUtc:MMM yyyy})",
            PeriodStartUtc = tenancy.StartDateUtc,
            PeriodEndUtc = tenancy.EndDateUtc,
            DueDateUtc = tenancy.StartDateUtc,
            TotalAmount = tenancy.RentAmount,
            AmountPaid = 0m,
            BalanceAmount = tenancy.RentAmount,
            Status = ObligationStatus.Pending
        });

        _audit.EnqueueAudit("Tenancy.Renewed", nameof(Tenancy), tenancy.Id.ToString(), orgId, actorUserId, new { prevVersion, nextVersion, req.NewRentAmount });
        await _db.SaveChangesAsync(ct);
        return tenancy;
    }

    public async Task<Agreement> GenerateOrVersionAgreementAsync(
        Guid orgId,
        Guid actorUserId,
        GenerateAgreementRequest req,
        CancellationToken ct = default)
    {
        var tenancy = await _db.Tenancies.FirstOrDefaultAsync(t => t.Id == req.TenancyId && t.OrganisationId == orgId, ct)
                      ?? throw new InvalidOperationException("Tenancy not found.");
        var tenant = await _db.Tenants.FirstAsync(t => t.Id == tenancy.TenantId, ct);
        var property = await _db.Properties.FirstAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.FirstAsync(u => u.Id == tenancy.UnitId, ct);
        var org = await _db.Organisations.FirstAsync(o => o.Id == orgId, ct);

        var template = req.TemplateId.HasValue
            ? await _db.AgreementTemplates.FirstOrDefaultAsync(t => t.Id == req.TemplateId.Value, ct)
            : await _db.AgreementTemplates.FirstOrDefaultAsync(t => t.ApplicableState.ToLower() == req.GoverningState.ToLower() && t.IsActive, ct);

        string content = BuildReviewedAgreementText(org.Name, tenant.FullName, property, unit, tenancy, req.GoverningState, req.CustomClauses, template?.ContentMarkdown);

        var existing = await _db.Agreements
            .Include(a => a.Versions)
            .FirstOrDefaultAsync(a => a.TenancyId == tenancy.Id && a.OrganisationId == orgId, ct);

        if (existing is null)
        {
            var agreement = new Agreement
            {
                OrganisationId = orgId,
                TenancyId = tenancy.Id,
                PropertyId = property.Id,
                UnitId = unit.Id,
                TenantId = tenant.Id,
                TemplateId = template?.Id,
                Title = $"Residential Tenancy Agreement — {property.Name} ({unit.UnitNumber})",
                GoverningState = req.GoverningState,
                Status = AgreementStatus.UnderReview,
                CurrentVersion = 1,
                EffectiveFromUtc = tenancy.StartDateUtc,
                ExpiresAtUtc = tenancy.EndDateUtc
            };
            _db.Agreements.Add(agreement);
            _db.AgreementVersions.Add(new AgreementVersion
            {
                OrganisationId = orgId,
                AgreementId = agreement.Id,
                VersionNumber = 1,
                ContentBody = content,
                ChangeSummary = "Initial generated agreement from reviewed state-aligned template.",
                CreatedByUserId = actorUserId
            });
            await _db.SaveChangesAsync(ct);
            return agreement;
        }
        else
        {
            existing.CurrentVersion += 1;
            existing.Status = AgreementStatus.UnderReview;
            existing.UpdatedAtUtc = DateTime.UtcNow;
            _db.AgreementVersions.Add(new AgreementVersion
            {
                OrganisationId = orgId,
                AgreementId = existing.Id,
                VersionNumber = existing.CurrentVersion,
                ContentBody = content,
                ChangeSummary = $"Updated version v{existing.CurrentVersion}",
                CreatedByUserId = actorUserId
            });
            await _db.SaveChangesAsync(ct);
            return existing;
        }
    }

    private static string BuildReviewedAgreementText(
        string landlordName,
        string tenantName,
        Domain.Modules.Properties.Property property,
        Domain.Modules.Properties.Unit unit,
        Tenancy tenancy,
        string governingState,
        string? customClauses,
        string? baseTemplate)
    {
        return $@"# TENANCY AGREEMENT ({governingState.ToUpperInvariant()} STATE JURISDICTION)

**IMPORTANT NOTICE**: Generated from an Oga-Landlord reviewed template aligned with {governingState} State tenancy principles. This document is provided for operational administration and does not substitute independent legal advice.

1. **PARTIES**
   - **Landlord / Managing Organisation**: {landlordName}
   - **Tenant**: {tenantName}

2. **DEMISED PREMISES**
   - **Property**: {property.Name}, {property.StreetAddress}, {property.Neighbourhood}, {property.CityOrLga}, {property.State} State, Nigeria
   - **Unit**: {unit.UnitNumber} ({unit.Bedrooms} Bedroom(s), {unit.Bathrooms} Bathroom(s), {unit.UnitType})

3. **TERM & RENT**
   - **Commencement Date**: {tenancy.StartDateUtc:dd MMMM yyyy}
   - **Expiry Date**: {tenancy.EndDateUtc:dd MMMM yyyy}
   - **Rent Payable**: ₦{tenancy.RentAmount:N2} ({tenancy.RentFrequency})
   - **Annual Service Charge**: ₦{tenancy.ServiceChargeAmount:N2}
   - **Refundable Caution / Security Deposit**: ₦{tenancy.SecurityDepositAmount:N2}

4. **TENANT COVENANTS**
   - Pay rent and agreed service charges promptly through verified channels and retain official Oga-Landlord receipts.
   - Use the premises strictly for lawful residential/agreed purposes and report structural, electrical, or plumbing defects promptly through the Oga-Landlord Maintenance Portal.
   - Not sublet or assign the demised unit without prior written consent of the Landlord.

5. **LANDLORD COVENANTS**
   - Ensure quiet enjoyment of the premises throughout the lawful tenancy period.
   - Maintain structural integrity, roof, external walls, and common estate infrastructure covered by the service charge.
   - Account transparently for the refundable caution deposit at tenancy determination subject only to documented physical damage beyond fair wear and tear.

6. **STATUTORY NOTICES & RENEWAL**
   - Notice of renewal intention shall be communicated at least 60 days prior to expiry. Statutory quit/recovery notices remain governed by applicable {governingState} State Tenancy Laws.

{(string.IsNullOrWhiteSpace(customClauses) ? "" : $"7. **SPECIAL CONDITIONS**\n   {customClauses}\n")}
{(string.IsNullOrWhiteSpace(baseTemplate) ? "" : $"\n---\n{baseTemplate}")}";
    }
}
