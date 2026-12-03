using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OgaLandLord.Api.Infrastructure;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.AI;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Contracts.Modules;
using OgaLandLord.Domain.Common;
using OgaLandLord.Domain.Modules.Communications;
using OgaLandLord.Domain.Modules.Maintenance;
using OgaLandLord.Domain.Modules.Notifications;
using OgaLandLord.Domain.Modules.Subscriptions;

namespace OgaLandLord.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1")]
public class OperationsAndCommsController : ControllerBase
{
    private readonly IAppDbContext _db;
    private readonly ICurrentUserContext _currentUser;
    private readonly GroundedAIOrchestrator _ai;
    private readonly IRealtimeMessenger _realtime;
    private readonly INotificationService _notifications;
    private readonly IFileStorageService _storage;
    private readonly IAuditService _audit;

    public OperationsAndCommsController(
        IAppDbContext db,
        ICurrentUserContext currentUser,
        GroundedAIOrchestrator ai,
        IRealtimeMessenger realtime,
        INotificationService notifications,
        IFileStorageService storage,
        IAuditService audit)
    {
        _db = db;
        _currentUser = currentUser;
        _ai = ai;
        _realtime = realtime;
        _notifications = notifications;
        _storage = storage;
        _audit = audit;
    }

    [HttpGet("maintenance")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMaintenanceRequests(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;

        // Supports both Landlord Org Staff AND Existing Tenant with an activated ongoing tenancy
        var myTenantIds = await _db.Tenants.AsNoTracking()
            .Where(t => t.UserId == uid && t.PortalConsentAccepted && t.IsEnabled)
            .Select(t => t.Id)
            .ToListAsync(ct);

        var myOrgIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.UserId == uid && m.IsActive)
            .Select(m => m.OrganisationId)
            .ToListAsync(ct);

        var now = DateTime.UtcNow;
        var activeTenantStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var rawList = await (
            from m in _db.MaintenanceRequests.AsNoTracking()
            join p in _db.Properties.AsNoTracking() on m.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on m.UnitId equals u.Id
            join t in _db.Tenants.AsNoTracking() on m.TenantId equals t.Id
            join tnc in _db.Tenancies.AsNoTracking() on m.TenancyId equals tnc.Id
            where myOrgIds.Contains(m.OrganisationId) ||
                  (myTenantIds.Contains(m.TenantId) && activeTenantStatuses.Contains(tnc.Status) && tnc.EndDateUtc >= now)
            orderby m.CreatedAtUtc descending
            select new
            {
                m.Id,
                m.TicketNumber,
                m.OrganisationId,
                m.TenancyId,
                TenancyStartUtc = tnc.StartDateUtc,
                TenancyEndUtc = tnc.EndDateUtc,
                TenancyStatus = tnc.Status.ToString(),
                PropertyName = p.Name,
                u.UnitNumber,
                TenantName = t.FullName,
                TenantUserId = t.UserId,
                m.SubmittedByUserId,
                Category = m.Category.ToString(),
                Priority = m.Priority.ToString(),
                Status = m.Status.ToString(),
                m.Title,
                m.Description,
                m.IsSafetyCriticalEscalated,
                m.AiSuggestedCategory,
                m.AiSuggestedTrade,
                m.AiUrgencyRationale,
                m.AssignedContractorOrStaffName,
                m.AssignedContractorPhone,
                m.ResolutionNotes,
                m.ResolvedAtUtc,
                m.TotalRecordedCost,
                m.TenantConfirmed,
                m.DisputeOrReopenReason,
                m.CreatedAtUtc
            }).ToListAsync(ct);

        var reqIds = rawList.Select(x => x.Id).ToList();
        var attachmentsLookup = (await _db.MaintenanceAttachments.AsNoTracking()
            .Where(a => reqIds.Contains(a.MaintenanceRequestId))
            .ToListAsync(ct))
            .ToLookup(a => a.MaintenanceRequestId);
        var updatesLookup = (await _db.MaintenanceUpdates.AsNoTracking()
            .Where(u => reqIds.Contains(u.MaintenanceRequestId))
            .OrderBy(u => u.CreatedAtUtc)
            .ToListAsync(ct))
            .ToLookup(u => u.MaintenanceRequestId);

        var list = new List<object>(rawList.Count);
        foreach (var m in rawList)
        {
            var mAtts = attachmentsLookup[m.Id];
            var photos = new List<object>();
            foreach (var att in mAtts)
            {
                string signedUrl = await _storage.SignObjectReadUrlAsync(att.FileUrl, 120, ct);
                photos.Add(new { att.Id, Url = signedUrl, att.Caption });
            }

            // Repair costs are landlord-only: tenants (non-members of the owning organisation) never see them.
            bool viewerIsOrgStaff = myOrgIds.Contains(m.OrganisationId);

            var updates = updatesLookup[m.Id]
                .Where(u => viewerIsOrgStaff || !MaintenanceCostPrivacy.IsCostOnlyUpdate(u.Note))
                .Select(u => (object)new
                {
                    u.Id,
                    FromStatus = u.FromStatus.ToString(),
                    ToStatus = u.ToStatus.ToString(),
                    Note = viewerIsOrgStaff ? u.Note : MaintenanceCostPrivacy.RedactNoteForTenant(u.Note),
                    u.CreatedAtUtc
                })
                .ToList();

            string initiatedBy = (m.SubmittedByUserId != Guid.Empty && m.TenantUserId != m.SubmittedByUserId)
                ? "Landlord"
                : "Tenant";

            list.Add(new
            {
                m.Id,
                m.TicketNumber,
                m.OrganisationId,
                m.TenancyId,
                m.TenancyStartUtc,
                m.TenancyEndUtc,
                m.TenancyStatus,
                m.PropertyName,
                m.UnitNumber,
                m.TenantName,
                InitiatedBy = initiatedBy,
                m.Category,
                m.Priority,
                m.Status,
                m.Title,
                m.Description,
                m.IsSafetyCriticalEscalated,
                m.AiSuggestedCategory,
                m.AiSuggestedTrade,
                m.AiUrgencyRationale,
                m.AssignedContractorOrStaffName,
                m.AssignedContractorPhone,
                ResolutionNotes = viewerIsOrgStaff ? m.ResolutionNotes : MaintenanceCostPrivacy.RedactNoteForTenant(m.ResolutionNotes),
                m.ResolvedAtUtc,
                TotalRecordedCost = viewerIsOrgStaff ? m.TotalRecordedCost : (decimal?)null,
                m.TenantConfirmed,
                m.DisputeOrReopenReason,
                Photos = photos,
                Updates = updates,
                m.CreatedAtUtc
            });
        }

        return Ok(new ApiEnvelope<object>(true, list));
    }

    private async Task ValidateAttachmentReferencesAsync(
        Guid callerUserId,
        Guid? targetOrganisationId,
        IEnumerable<string>? attachmentUrls,
        CancellationToken ct)
    {
        if (attachmentUrls is null || _currentUser.IsPlatformAdmin)
            return;

        var candidates = attachmentUrls
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (candidates.Count == 0)
            return;

        string callerPersonalPrefix = $"personal/{callerUserId:N}/";
        string? orgPrefix = targetOrganisationId.HasValue ? $"organisations/{targetOrganisationId.Value:N}/" : null;

        var keysNeedingDbCheck = new List<string>();
        foreach (var raw in candidates)
        {
            if (raw.Contains("..", StringComparison.Ordinal))
                throw new UnauthorizedAccessException("Invalid attachment object path.");

            string normalizedKey = raw;
            const string gcsHostPrefix = "https://storage.googleapis.com/";
            if (raw.StartsWith(gcsHostPrefix, StringComparison.OrdinalIgnoreCase))
            {
                string rem = raw[gcsHostPrefix.Length..];
                int slash = rem.IndexOf('/');
                normalizedKey = slash > 0 ? rem[(slash + 1)..] : rem;
                int qIdx = normalizedKey.IndexOf('?');
                if (qIdx >= 0) normalizedKey = normalizedKey[..qIdx];
            }
            else if (raw.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                     raw.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
            {
                // External public HTTPS media URL (not an internal GCS object key)
                continue;
            }

            if (normalizedKey.StartsWith("public/", StringComparison.OrdinalIgnoreCase) ||
                normalizedKey.StartsWith(callerPersonalPrefix, StringComparison.OrdinalIgnoreCase) ||
                (orgPrefix is not null && normalizedKey.StartsWith(orgPrefix, StringComparison.OrdinalIgnoreCase)))
            {
                continue;
            }

            keysNeedingDbCheck.Add(normalizedKey);
        }

        if (keysNeedingDbCheck.Count > 0)
        {
            var authorisedKeys = (await _db.StoredFiles.AsNoTracking()
                .Where(f => keysNeedingDbCheck.Contains(f.ObjectKey) &&
                            (f.IsPublic ||
                             f.UploadedByUserId == callerUserId ||
                             (targetOrganisationId.HasValue && f.OrganisationId == targetOrganisationId.Value)))
                .Select(f => f.ObjectKey)
                .ToListAsync(ct))
                .ToHashSet(StringComparer.Ordinal);

            if (keysNeedingDbCheck.Any(k => !authorisedKeys.Contains(k)))
            {
                _audit.LogSecurityEvent(
                    "AttachmentKeyIdorBlocked",
                    "Critical",
                    $"Blocked unauthorised private storage object key attachment attempt by user {callerUserId}.",
                    callerUserId);
                await _db.SaveChangesAsync(ct);
                throw new UnauthorizedAccessException("Not authorised to attach one or more referenced private storage objects.");
            }
        }
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("maintenance/upload-photo")]
    [RequestSizeLimit(20_971_520)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadMaintenancePhoto(
        IFormFile file,
        [FromQuery] Guid? tenancyId = null,
        CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("Please select an image to upload.");

        var uid = _currentUser.UserId!.Value;
        Guid? orgId = null;
        if (tenancyId.HasValue)
        {
            var tenancy = await _db.Tenancies.AsNoTracking()
                .FirstOrDefaultAsync(t => t.Id == tenancyId.Value, ct)
                ?? throw new KeyNotFoundException("Tenancy not found.");

            bool isStaff = await _db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.OrganisationId == tenancy.OrganisationId && m.UserId == uid && m.IsActive, ct);
            bool isActiveTenant = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
                .IsTenancyActivatedForTenantUserAsync(_db, tenancy.Id, uid, ct);

            if (!isActiveTenant && !isStaff && !_currentUser.IsPlatformAdmin)
                throw new UnauthorizedAccessException("Maintenance photo upload is locked until an active tenancy is activated on your account.");

            orgId = tenancy.OrganisationId;
        }
        else if (!_currentUser.IsPlatformAdmin)
        {
            bool isAnyStaff = await _db.UserOrganisationMemberships.AsNoTracking()
                .AnyAsync(m => m.UserId == uid && m.IsActive, ct);
            if (!isAnyStaff && !await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService.UserHasActiveActivatedTenancyAsync(_db, uid, ct))
            {
                throw new UnauthorizedAccessException("Maintenance features are locked until you activate a tenancy.");
            }
        }

        await using var stream = file.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            uid,
            orgId,
            file.FileName,
            file.ContentType ?? "image/jpeg",
            stream,
            isPublic: false,
            scope: orgId.HasValue ? "organisation" : "personal",
            category: orgId.HasValue ? "maintenance/work-orders" : "maintenance-evidence",
            ct);

        string previewUrl = await _storage.SignObjectReadUrlAsync(stored.ObjectKey, 120, ct);
        return Ok(new ApiEnvelope<object>(true, new
        {
            StorageFileId = stored.Id,
            ObjectKey = stored.ObjectKey,
            PreviewUrl = previewUrl,
            FileName = stored.OriginalFileName
        }, "Photo uploaded."));
    }

    private static bool IsMaintenanceCompleted(MaintenanceStatus status) =>
        status == MaintenanceStatus.Resolved || status == MaintenanceStatus.TenantConfirmation;

    [HttpPost("maintenance")]
    public async Task<ActionResult<ApiEnvelope<object>>> SubmitMaintenanceRequest([FromBody] CreateMaintenanceRequestDto req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var tenancy = await _db.Tenancies.AsNoTracking().FirstOrDefaultAsync(t => t.Id == req.TenancyId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        var tenant = await _db.Tenants.AsNoTracking().FirstAsync(t => t.Id == tenancy.TenantId, ct);

        bool isStaff = await _db.UserOrganisationMemberships.AnyAsync(m => m.OrganisationId == tenancy.OrganisationId && m.UserId == uid && m.IsActive, ct)
                       || await _db.Organisations.AnyAsync(o => o.Id == tenancy.OrganisationId && o.OwnerUserId == uid, ct);
        bool isTenant = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .IsTenancyActivatedForTenantUserAsync(_db, tenancy.Id, uid, ct);
        if (!isTenant && !isStaff && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Maintenance requests are locked until you activate an active tenancy.");

        bool initiatedByLandlord = isStaff && !isTenant;

        if (isTenant)
            await SubscriptionAccessGuard.RequireTenantFeatureAsync(_db, _currentUser, uid, SubscriptionFeatureCatalog.TenantMaintenanceRequests, ct);
        else
            await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, tenancy.OrganisationId, SubscriptionFeatureCatalog.MaintenanceManagement, ct);

        var (aiCat, aiPri, aiTrade, safetyCritical, rationale) = _ai.ClassifyMaintenanceDefect(req.Title, req.Description);
        await _ai.RecordAiInteractionAsync(
            uid,
            isStaff ? tenancy.OrganisationId : null,
            "MaintenanceTriage",
            "classify_maintenance_defect",
            $"{req.Title}: {req.Description}",
            $"{aiCat} ({aiPri}) — {rationale}",
            false,
            2,
            "ogl-maintenance-triage-v2",
            ct: ct);

        var ticket = new MaintenanceRequest
        {
            OrganisationId = tenancy.OrganisationId,
            TicketNumber = $"MNT-{DateTime.UtcNow:yyyy}-{Guid.NewGuid().ToString("N")[..5].ToUpperInvariant()}",
            PropertyId = tenancy.PropertyId,
            UnitId = tenancy.UnitId,
            TenancyId = tenancy.Id,
            TenantId = tenant.Id,
            SubmittedByUserId = uid,
            Category = safetyCritical ? aiCat : req.Category,
            Priority = safetyCritical ? MaintenancePriority.SafetyCritical : req.Priority,
            Status = MaintenanceStatus.Submitted,
            Title = req.Title.Trim(),
            Description = req.Description.Trim(),
            IsSafetyCriticalEscalated = safetyCritical,
            AiSuggestedCategory = aiCat.ToString(),
            AiSuggestedTrade = aiTrade,
            AiUrgencyRationale = rationale
        };
        _db.MaintenanceRequests.Add(ticket);

        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = tenancy.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = MaintenanceStatus.Submitted,
            ToStatus = MaintenanceStatus.Submitted,
            Note = initiatedByLandlord
                ? "Repair work order initiated by Landlord / Management."
                : "Repair request reported by Tenant.",
            ActorUserId = uid
        });

        if (req.PhotoUrls is not null)
        {
            await ValidateAttachmentReferencesAsync(uid, tenancy.OrganisationId, req.PhotoUrls, ct);
            foreach (var url in req.PhotoUrls.Where(x => !string.IsNullOrWhiteSpace(x)))
            {
                _db.MaintenanceAttachments.Add(new MaintenanceAttachment
                {
                    OrganisationId = tenancy.OrganisationId,
                    MaintenanceRequestId = ticket.Id,
                    MediaType = "photo",
                    FileUrl = url.Trim()
                });
            }
        }

        var prop = await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstOrDefaultAsync(u => u.Id == tenancy.UnitId, ct);
        string unitLabel = unit?.UnitNumber ?? "Apartment";
        string propLabel = prop?.Name ?? "Property";

        _audit.EnqueueAudit(
            initiatedByLandlord ? "Maintenance.InitiatedByLandlord" : "Maintenance.Submitted",
            nameof(MaintenanceRequest),
            ticket.Id.ToString(),
            tenancy.OrganisationId,
            uid,
            new { Detail = $"{ticket.TicketNumber}: {ticket.Title} ({propLabel} — {unitLabel})" });
        _audit.EnqueueOutboxEvent(EventRoutingKeys.MaintenanceRequestCreated, ticket.Id, tenancy.OrganisationId, uid);
        await _db.SaveChangesAsync(ct);

        if (initiatedByLandlord)
        {
            if (tenant.UserId.HasValue)
            {
                await _notifications.NotifyUserAsync(
                    tenant.UserId.Value,
                    tenancy.OrganisationId,
                    "MaintenanceInitiatedByLandlord",
                    $"Repair Initiated by Landlord — {ticket.TicketNumber}",
                    $"Your landlord scheduled a repair ('{ticket.Title}') for {propLabel} ({unitLabel}): {ticket.Description}. You can track live repair progress in your Tenant Portal.",
                    $"Your landlord initiated repair #{ticket.TicketNumber}: {ticket.Title}.",
                    "/tenant?tab=maintenance",
                    $"mnt-ll-init-{ticket.Id}",
                    ct,
                    sendEmail: true);
            }
        }
        else
        {
            var orgOwnerId = await _db.Organisations.AsNoTracking()
                .Where(o => o.Id == tenancy.OrganisationId)
                .Select(o => (Guid?)o.OwnerUserId)
                .FirstOrDefaultAsync(ct);
            if (orgOwnerId.HasValue)
            {
                await _notifications.NotifyUserAsync(
                    orgOwnerId.Value, tenancy.OrganisationId,
                    "MaintenanceSubmitted",
                    $"Maintenance Ticket {ticket.TicketNumber}: {ticket.Title}",
                    $"{tenant.FullName} submitted maintenance request {ticket.TicketNumber} ({ticket.Priority}): {ticket.Description}",
                    "A new maintenance request was submitted.",
                    "/landlord?tab=maintenance", $"mnt-sub-{ticket.Id}", ct);
            }
        }

        return Ok(new ApiEnvelope<object>(true, initiatedByLandlord ? ticket : MaintenanceCostPrivacy.ToTenantView(ticket),
            safetyCritical
                ? "SAFETY-CRITICAL HAZARD DETECTED: Request escalated immediately for qualified professional attention!"
                : initiatedByLandlord
                    ? $"Repair #{ticket.TicketNumber} initiated and tenant notified."
                    : "Maintenance request submitted."));
    }

    [HttpPost("maintenance/{id:guid}/assign")]
    public async Task<ActionResult<ApiEnvelope<object>>> AssignMaintenance(Guid id, [FromBody] AssignMaintenanceRequestDto req, CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.MaintenanceStaff, ticket.OrganisationId, ticket.PropertyId, ct);

        if (IsMaintenanceCompleted(ticket.Status))
            throw new InvalidOperationException("This repair request is already marked as Completed. Only viewing details and editing the repair cost are permitted.");

        var prev = ticket.Status;
        ticket.Status = MaintenanceStatus.Assigned;
        ticket.AssignedContractorOrStaffName = req.AssigneeName;
        ticket.AssignedContractorPhone = req.ContactPhone;
        ticket.AssignedToUserId = req.AssignedStaffUserId;

        _db.MaintenanceAssignments.Add(new MaintenanceAssignment
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            AssignedStaffUserId = req.AssignedStaffUserId,
            AssigneeName = req.AssigneeName,
            TradeSpecialty = req.TradeSpecialty,
            ContactPhone = req.ContactPhone,
            AssignedByUserId = _currentUser.UserId!.Value
        });

        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = prev,
            ToStatus = MaintenanceStatus.Assigned,
            Note = $"Assigned to {req.AssigneeName} ({req.TradeSpecialty})",
            ActorUserId = _currentUser.UserId!.Value
        });

        _audit.EnqueueAudit(
            "Maintenance.Assigned",
            nameof(MaintenanceRequest),
            ticket.Id.ToString(),
            ticket.OrganisationId,
            _currentUser.UserId,
            new { Detail = $"Assigned {req.AssigneeName} ({req.TradeSpecialty}) to #{ticket.TicketNumber}" });

        await _db.SaveChangesAsync(ct);

        var tenantUserId = await _db.Tenants.AsNoTracking()
            .Where(t => t.Id == ticket.TenantId)
            .Select(t => t.UserId)
            .FirstOrDefaultAsync(ct);
        if (tenantUserId.HasValue)
        {
            await _notifications.NotifyUserAsync(
                tenantUserId.Value,
                ticket.OrganisationId,
                "MaintenanceAssigned",
                $"Technician Assigned — {ticket.TicketNumber}",
                $"Technician {req.AssigneeName} ({req.TradeSpecialty}{(string.IsNullOrWhiteSpace(req.ContactPhone) ? "" : $" · {req.ContactPhone}")}) has been assigned to repair '{ticket.Title}'.",
                $"Technician {req.AssigneeName} assigned to #{ticket.TicketNumber}.",
                "/tenant?tab=maintenance",
                $"mnt-asg-{ticket.Id}-{DateTime.UtcNow.Ticks}",
                ct,
                sendEmail: true);
        }

        return Ok(new ApiEnvelope<object>(true, ticket, "Technician assigned and tenant notified."));
    }

    [HttpPost("maintenance/{id:guid}/in-progress")]
    public async Task<ActionResult<ApiEnvelope<object>>> MarkInProgress(Guid id, CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.MaintenanceStaff, ticket.OrganisationId, ticket.PropertyId, ct);

        if (IsMaintenanceCompleted(ticket.Status))
            throw new InvalidOperationException("This repair request is already marked as Completed. Only viewing details and editing the repair cost are permitted.");

        var prev = ticket.Status;
        ticket.Status = MaintenanceStatus.InProgress;
        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = prev,
            ToStatus = MaintenanceStatus.InProgress,
            Note = "Repair work is now in progress.",
            ActorUserId = _currentUser.UserId!.Value
        });

        _audit.EnqueueAudit(
            "Maintenance.InProgress",
            nameof(MaintenanceRequest),
            ticket.Id.ToString(),
            ticket.OrganisationId,
            _currentUser.UserId,
            new { Detail = $"Marked #{ticket.TicketNumber} ({ticket.Title}) as In Progress" });

        await _db.SaveChangesAsync(ct);

        var tenantUserId = await _db.Tenants.AsNoTracking()
            .Where(t => t.Id == ticket.TenantId)
            .Select(t => t.UserId)
            .FirstOrDefaultAsync(ct);
        if (tenantUserId.HasValue)
        {
            await _notifications.NotifyUserAsync(
                tenantUserId.Value,
                ticket.OrganisationId,
                "MaintenanceInProgress",
                $"Repair Work In Progress — {ticket.TicketNumber}",
                $"Repair work is now in progress on '{ticket.Title}' ({ticket.TicketNumber}).",
                $"Repair #{ticket.TicketNumber} is now in progress.",
                "/tenant?tab=maintenance",
                $"mnt-ip-{ticket.Id}-{DateTime.UtcNow.Ticks}",
                ct,
                sendEmail: true);
        }

        return Ok(new ApiEnvelope<object>(true, ticket, "Marked In Progress and tenant notified."));
    }

    [HttpPost("maintenance/{id:guid}/resolve")]
    public async Task<ActionResult<ApiEnvelope<object>>> ResolveMaintenance(Guid id, [FromBody] ResolveMaintenanceRequestDto req, CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.MaintenanceStaff, ticket.OrganisationId, ticket.PropertyId, ct);

        if (IsMaintenanceCompleted(ticket.Status))
            throw new InvalidOperationException("This repair request is already marked as Completed. Use Edit Cost if you need to adjust the total amount spent.");

        if (string.IsNullOrWhiteSpace(req.ResolutionNotes))
            throw new InvalidOperationException("Please enter a completion note describing the repair work completed.");

        decimal cost = decimal.Round(req.RepairCost ?? 0m, 2);
        if (cost < 0m)
            throw new InvalidOperationException("Total amount spent on repair cannot be negative.");

        var prev = ticket.Status;
        ticket.Status = MaintenanceStatus.Resolved;
        ticket.ResolutionNotes = req.ResolutionNotes.Trim();
        ticket.ResolvedAtUtc = DateTime.UtcNow;
        ticket.TotalRecordedCost = cost;

        var existingCosts = await _db.MaintenanceCosts
            .Where(c => c.MaintenanceRequestId == ticket.Id)
            .ToListAsync(ct);
        if (existingCosts.Count > 0)
            _db.MaintenanceCosts.RemoveRange(existingCosts);

        if (cost > 0m)
        {
            _db.MaintenanceCosts.Add(new MaintenanceCost
            {
                OrganisationId = ticket.OrganisationId,
                MaintenanceRequestId = ticket.Id,
                Description = ticket.ResolutionNotes,
                Amount = cost,
                VendorName = req.VendorName ?? ticket.AssignedContractorOrStaffName,
                RecordedByUserId = _currentUser.UserId!.Value
            });
        }

        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = prev,
            ToStatus = MaintenanceStatus.Resolved,
            Note = $"{ticket.ResolutionNotes} (Total repair cost: ₦{cost:N0})",
            ActorUserId = _currentUser.UserId!.Value
        });

        _audit.EnqueueAudit(
            "Maintenance.Resolved",
            nameof(MaintenanceRequest),
            ticket.Id.ToString(),
            ticket.OrganisationId,
            _currentUser.UserId,
            new { Detail = $"Completed #{ticket.TicketNumber} ({ticket.Title}) — Total spent: ₦{cost:N0}" });

        await _db.SaveChangesAsync(ct);

        var tenantUserId = await _db.Tenants.AsNoTracking()
            .Where(t => t.Id == ticket.TenantId)
            .Select(t => t.UserId)
            .FirstOrDefaultAsync(ct);
        if (tenantUserId.HasValue)
        {
            await _notifications.NotifyUserAsync(
                tenantUserId.Value, ticket.OrganisationId,
                "MaintenanceCompleted",
                $"Repair Completed — {ticket.TicketNumber}",
                $"Repair '{ticket.Title}' ({ticket.TicketNumber}) has been completed: {ticket.ResolutionNotes}.",
                "Your apartment repair has been marked completed.",
                "/tenant?tab=maintenance", $"mnt-res-{ticket.Id}-{DateTime.UtcNow.Ticks}", ct);
        }

        return Ok(new ApiEnvelope<object>(true, ticket, "Repair marked as Completed."));
    }

    [HttpPut("maintenance/{id:guid}/cost")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateMaintenanceRepairCost(
        Guid id,
        [FromBody] UpdateMaintenanceCostRequestDto req,
        CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.MaintenanceStaff, ticket.OrganisationId, ticket.PropertyId, ct);

        if (!IsMaintenanceCompleted(ticket.Status))
            throw new InvalidOperationException("Total repair cost can only be edited after the repair has been marked as Completed.");

        decimal updatedCost = decimal.Round(req.RepairCost, 2);
        if (updatedCost < 0m)
            throw new InvalidOperationException("Total amount spent on repair cannot be negative.");

        decimal previousCost = ticket.TotalRecordedCost;
        ticket.TotalRecordedCost = updatedCost;

        var existingCosts = await _db.MaintenanceCosts
            .Where(c => c.MaintenanceRequestId == ticket.Id)
            .ToListAsync(ct);
        if (existingCosts.Count > 0)
            _db.MaintenanceCosts.RemoveRange(existingCosts);

        if (updatedCost > 0m)
        {
            _db.MaintenanceCosts.Add(new MaintenanceCost
            {
                OrganisationId = ticket.OrganisationId,
                MaintenanceRequestId = ticket.Id,
                Description = string.IsNullOrWhiteSpace(req.Note)
                    ? (ticket.ResolutionNotes ?? "Completed repair cost adjustment")
                    : req.Note.Trim(),
                Amount = updatedCost,
                VendorName = ticket.AssignedContractorOrStaffName,
                RecordedByUserId = _currentUser.UserId!.Value
            });
        }

        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = ticket.Status,
            ToStatus = ticket.Status,
            Note = $"Adjusted total repair cost from ₦{previousCost:N0} to ₦{updatedCost:N0}{(string.IsNullOrWhiteSpace(req.Note) ? "" : $" ({req.Note.Trim()})")}.",
            ActorUserId = _currentUser.UserId!.Value
        });

        _audit.EnqueueAudit(
            "Maintenance.CostUpdated",
            nameof(MaintenanceRequest),
            ticket.Id.ToString(),
            ticket.OrganisationId,
            _currentUser.UserId,
            new { Detail = $"Adjusted repair cost on #{ticket.TicketNumber} from ₦{previousCost:N0} to ₦{updatedCost:N0}" });

        await _db.SaveChangesAsync(ct);

        return Ok(new ApiEnvelope<object>(
            true,
            new { ticket.Id, ticket.TicketNumber, ticket.TotalRecordedCost },
            $"Updated total repair cost on #{ticket.TicketNumber} to ₦{updatedCost:N0}."));
    }

    [HttpPost("maintenance/{id:guid}/tenant-feedback")]
    public async Task<ActionResult<ApiEnvelope<object>>> TenantConfirmOrReopen(Guid id, [FromBody] TenantMaintenanceFeedbackDto req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");

        bool isTenant = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .IsTenancyActivatedForTenantUserAsync(_db, ticket.TenancyId, uid, ct);
        if (!isTenant && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Maintenance feedback is locked unless you have an active tenancy on this unit.");

        var prev = ticket.Status;
        if (req.Confirmed)
        {
            ticket.Status = MaintenanceStatus.TenantConfirmation;
            ticket.TenantConfirmed = true;
            ticket.TenantConfirmedAtUtc = DateTime.UtcNow;
        }
        else
        {
            ticket.Status = MaintenanceStatus.Reopened;
            ticket.TenantConfirmed = false;
            ticket.DisputeOrReopenReason = req.DisputeOrReopenReason ?? "Tenant requested follow-up inspection.";
        }

        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = prev,
            ToStatus = ticket.Status,
            Note = req.Confirmed ? "Tenant confirmed resolution." : $"Reopened: {ticket.DisputeOrReopenReason}",
            ActorUserId = uid
        });

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, MaintenanceCostPrivacy.ToTenantView(ticket), req.Confirmed ? "Resolution confirmed." : "Ticket reopened."));
    }

    // --- Real-Time SignalR Conversations & Messages ---
    [HttpGet("conversations")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetConversations(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var myConvIds = await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.UserId == uid && !m.IsBlocked)
            .Select(m => m.ConversationId)
            .ToListAsync(ct);

        bool isOrgStaff = _currentUser.IsPlatformAdmin ||
                          await _db.UserOrganisationMemberships.AsNoTracking()
                              .AnyAsync(m => m.UserId == uid && m.IsActive, ct) ||
                          await _db.Organisations.AsNoTracking()
                              .AnyAsync(o => o.OwnerUserId == uid, ct);

        bool hasActiveTenancy = isOrgStaff ||
                                await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
                                    .UserHasActiveActivatedTenancyAsync(_db, uid, ct);

        var query = _db.Conversations.AsNoTracking()
            .Where(c => myConvIds.Contains(c.Id));

        if (isOrgStaff && _currentUser.ActiveOrganisationId.HasValue)
        {
            var activeOrgId = _currentUser.ActiveOrganisationId.Value;
            query = query.Where(c => c.OrganisationId == activeOrgId || c.OrganisationId == null);
        }

        if (!hasActiveTenancy)
        {
            query = query.Where(c =>
                c.ConversationType != ConversationType.PrivateLandlordTenant &&
                c.ConversationType != ConversationType.GroupChatroom &&
                c.ConversationType != ConversationType.PeerTenantChat);
        }

        var convs = await query
            .OrderByDescending(c => c.LastMessageAtUtc)
            .ToListAsync(ct);

        if (convs.Count == 0)
            return Ok(new ApiEnvelope<object>(true, Array.Empty<object>()));

        var convIds = convs.Select(c => c.Id).ToList();
        var members = await _db.ConversationMembers.AsNoTracking()
            .Where(m => convIds.Contains(m.ConversationId) && !m.IsBlocked)
            .ToListAsync(ct);

        var otherUserIds = members
            .Where(m => m.UserId != uid)
            .Select(m => m.UserId)
            .Distinct()
            .ToList();

        var profilesByUserId = otherUserIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.UserProfiles.AsNoTracking()
                .Where(p => otherUserIds.Contains(p.UserId))
                .ToDictionaryAsync(p => p.UserId, p => $"{p.FirstName} {p.LastName}".Trim(), ct);

        var tenantNamesByUserId = otherUserIds.Count == 0
            ? new Dictionary<Guid, string>()
            : (await _db.Tenants.AsNoTracking()
                .Where(t => t.UserId.HasValue && otherUserIds.Contains(t.UserId.Value))
                .Select(t => new { UserId = t.UserId!.Value, t.FullName })
                .ToListAsync(ct))
                .GroupBy(x => x.UserId)
                .ToDictionary(g => g.Key, g => g.First().FullName);

        var propIds = convs.Where(c => c.PropertyId.HasValue).Select(c => c.PropertyId!.Value).Distinct().ToList();
        var propNamesById = propIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.Properties.AsNoTracking()
                .Where(p => propIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, p => p.Name, ct);

        var orgIds = convs.Where(c => c.OrganisationId.HasValue).Select(c => c.OrganisationId!.Value).Distinct().ToList();
        var orgNamesById = orgIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.Organisations.AsNoTracking()
                .Where(o => orgIds.Contains(o.Id))
                .ToDictionaryAsync(o => o.Id, o => o.Name, ct);

        // Fetch ONLY the latest message summary per conversation in SQL rather than materialising the entire Messages history
        var latestMsgPreviews = await _db.Conversations.AsNoTracking()
            .Where(c => convIds.Contains(c.Id))
            .Select(c => _db.Messages.AsNoTracking()
                .Where(m => m.ConversationId == c.Id)
                .OrderByDescending(m => m.CreatedAtUtc)
                .Select(m => new
                {
                    m.ConversationId,
                    m.SenderUserId,
                    m.SenderName,
                    m.Body,
                    AttachmentCount = m.Attachments.Count,
                    m.CreatedAtUtc
                })
                .FirstOrDefault())
            .ToListAsync(ct);

        var latestMsgByConv = latestMsgPreviews
            .Where(x => x is not null)
            .ToDictionary(x => x!.ConversationId, x => x!);

        var enriched = convs.Select(c =>
        {
            var convMembers = members.Where(m => m.ConversationId == c.Id).ToList();
            var otherMembers = convMembers.Where(m => m.UserId != uid).ToList();
            string? propName = c.PropertyId.HasValue ? propNamesById.GetValueOrDefault(c.PropertyId.Value) : null;
            string? orgName = c.OrganisationId.HasValue ? orgNamesById.GetValueOrDefault(c.OrganisationId.Value) : null;

            string participantSummary = c.Subject;
            if (c.ConversationType == ConversationType.PeerTenantChat && otherMembers.Count > 0)
            {
                var peerUid = otherMembers[0].UserId;
                participantSummary = tenantNamesByUserId.GetValueOrDefault(peerUid)
                                     ?? profilesByUserId.GetValueOrDefault(peerUid)
                                     ?? c.Subject;
            }
            else if (c.ConversationType == ConversationType.PrivateLandlordTenant)
            {
                if (isOrgStaff)
                {
                    var tenantMember = otherMembers.FirstOrDefault(m => m.DisplayRole == "Tenant") ?? otherMembers.FirstOrDefault();
                    if (tenantMember is not null)
                    {
                        string tName = tenantNamesByUserId.GetValueOrDefault(tenantMember.UserId)
                                       ?? profilesByUserId.GetValueOrDefault(tenantMember.UserId)
                                       ?? "Tenant";
                        participantSummary = !string.IsNullOrWhiteSpace(propName)
                            ? $"{tName} · {propName}"
                            : tName;
                    }
                }
                else
                {
                    participantSummary = !string.IsNullOrWhiteSpace(orgName)
                        ? $"{orgName} (Landlord / Management)"
                        : c.Subject;
                }
            }
            else if (c.ConversationType == ConversationType.GroupChatroom)
            {
                participantSummary = c.PropertyId.HasValue && !string.IsNullOrWhiteSpace(propName)
                    ? $"{propName} — Building Tenants Room"
                    : $"{orgName ?? "Landlord Portfolio"} — All Properties Tenants Room";
            }

            var myMember = convMembers.FirstOrDefault(m => m.UserId == uid);
            var lastMsg = latestMsgByConv.GetValueOrDefault(c.Id);
            string? previewText = null;
            bool hasUnread = false;
            if (lastMsg is not null)
            {
                string snippet = !string.IsNullOrWhiteSpace(lastMsg.Body)
                    ? lastMsg.Body
                    : $"Shared {Math.Max(1, lastMsg.AttachmentCount)} file(s)";
                previewText = $"{lastMsg.SenderName}: {snippet}";
                hasUnread = lastMsg.SenderUserId != uid &&
                            (!myMember?.LastReadAtUtc.HasValue == true ||
                             myMember!.LastReadAtUtc!.Value < lastMsg.CreatedAtUtc);
            }
            return (object)new
            {
                c.Id,
                c.OrganisationId,
                OrganisationName = orgName,
                c.PropertyId,
                PropertyName = propName,
                c.ListingId,
                ConversationType = c.ConversationType.ToString(),
                c.Subject,
                ParticipantSummary = participantSummary,
                MemberCount = convMembers.Count,
                LastMessagePreview = previewText,
                HasUnread = hasUnread,
                c.LastMessageAtUtc,
                c.IsClosed
            };
        }).ToList();

        return Ok(new ApiEnvelope<object>(true, enriched));
    }

    [HttpPost("conversations")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateConversation([FromBody] CreateConversationRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Subject))
            throw new InvalidOperationException("Conversation subject is required.");

        var uid = _currentUser.UserId!.Value;
        Guid? resolvedOrgId = req.OrganisationId;

        if (req.ListingId.HasValue)
        {
            var listingMeta = await _db.PropertyListings.AsNoTracking()
                .Where(l => l.Id == req.ListingId.Value)
                .Select(l => new { l.OrganisationId, l.Status })
                .FirstOrDefaultAsync(ct)
                ?? throw new KeyNotFoundException("Referenced marketplace listing was not found.");

            resolvedOrgId ??= listingMeta.OrganisationId;
            if (resolvedOrgId != listingMeta.OrganisationId)
                throw new UnauthorizedAccessException("Listing does not belong to the specified organisation.");
            if (req.ConversationType == ConversationType.MarketplaceEnquiry && listingMeta.Status != ListingStatus.Published && !_currentUser.IsPlatformAdmin)
                throw new UnauthorizedAccessException("Marketplace enquiries are only permitted on published listings.");
        }

        if (req.PropertyId.HasValue)
        {
            var propOrg = await _db.Properties.AsNoTracking()
                .Where(p => p.Id == req.PropertyId.Value && !p.IsDeleted)
                .Select(p => (Guid?)p.OrganisationId)
                .FirstOrDefaultAsync(ct)
                ?? throw new KeyNotFoundException("Referenced property was not found.");
            resolvedOrgId ??= propOrg;
            if (resolvedOrgId != propOrg)
                throw new UnauthorizedAccessException("Property does not belong to the specified organisation.");
        }

        bool callerIsOrgStaff = false;
        bool callerIsActiveOrgTenant = false;
        if (resolvedOrgId.HasValue && !_currentUser.IsPlatformAdmin)
        {
            callerIsOrgStaff = await (
                from m in _db.UserOrganisationMemberships.AsNoTracking()
                join o in _db.Organisations.AsNoTracking() on m.OrganisationId equals o.Id
                where m.OrganisationId == resolvedOrgId.Value && m.UserId == uid && m.IsActive && o.IsActive
                select m.Id
            ).AnyAsync(ct);

            callerIsActiveOrgTenant = await (
                from t in _db.Tenancies.AsNoTracking()
                join tn in _db.Tenants.AsNoTracking() on t.TenantId equals tn.Id
                where t.OrganisationId == resolvedOrgId.Value &&
                      tn.UserId == uid && tn.IsEnabled && tn.PortalConsentAccepted &&
                      (t.Status == TenancyStatus.Active || t.Status == TenancyStatus.ExpiringSoon || t.Status == TenancyStatus.PendingInvitation)
                select t.Id
            ).AnyAsync(ct);

            bool isListingEnquiry = req.ListingId.HasValue && req.ConversationType == ConversationType.MarketplaceEnquiry;

            if (!callerIsOrgStaff && !callerIsActiveOrgTenant && !isListingEnquiry)
                throw new UnauthorizedAccessException("Not authorised to start a conversation in this organisation.");
        }

        var requestedOthers = ((IEnumerable<Guid>?)req.MemberUserIds ?? Array.Empty<Guid>())
            .Where(x => x != Guid.Empty && x != uid)
            .Distinct()
            .ToList();
        if (requestedOthers.Count > 0 && !_currentUser.IsPlatformAdmin)
        {
            if (!resolvedOrgId.HasValue)
                throw new UnauthorizedAccessException("Organisation or listing context is required when inviting participants.");

            var allowedStaffIds = await _db.UserOrganisationMemberships.AsNoTracking()
                .Where(m => m.OrganisationId == resolvedOrgId.Value && m.IsActive)
                .Select(m => m.UserId)
                .ToListAsync(ct);
            var orgOwnerId = await _db.Organisations.AsNoTracking()
                .Where(o => o.Id == resolvedOrgId.Value)
                .Select(o => (Guid?)o.OwnerUserId)
                .FirstOrDefaultAsync(ct);

            var permittedSet = allowedStaffIds.ToHashSet();
            if (orgOwnerId.HasValue) permittedSet.Add(orgOwnerId.Value);

            // External marketplace enquirers may ONLY message landlord/staff, never other private tenants!
            if (callerIsOrgStaff || (callerIsActiveOrgTenant && req.ConversationType == ConversationType.PeerTenantChat))
            {
                var allowedTenantUserIds = await _db.Tenants.AsNoTracking()
                    .Where(t => t.OrganisationId == resolvedOrgId.Value && t.UserId.HasValue && t.IsEnabled && t.PortalConsentAccepted)
                    .Select(t => t.UserId!.Value)
                    .ToListAsync(ct);
                foreach (var tid in allowedTenantUserIds)
                    permittedSet.Add(tid);
            }

            if (requestedOthers.Any(mId => !permittedSet.Contains(mId)))
                throw new UnauthorizedAccessException("One or more requested participants are not authorised for this conversation.");
        }

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        string senderName = profile is not null ? $"{profile.FirstName} {profile.LastName}" : (_currentUser.Email ?? "User");

        var conv = new Conversation
        {
            OrganisationId = resolvedOrgId,
            PropertyId = req.PropertyId,
            ListingId = req.ListingId,
            ConversationType = req.ConversationType,
            Subject = req.Subject.Trim()
        };
        _db.Conversations.Add(conv);

        var allMemberIds = requestedOthers.Append(uid).Distinct().ToList();
        foreach (var mid in allMemberIds)
        {
            _db.ConversationMembers.Add(new ConversationMember
            {
                ConversationId = conv.Id,
                UserId = mid,
                DisplayRole = mid == uid ? "Initiator" : "Participant"
            });
        }

        if (!string.IsNullOrWhiteSpace(req.InitialMessage))
        {
            _db.Messages.Add(new Message
            {
                ConversationId = conv.Id,
                SenderUserId = uid,
                SenderName = senderName,
                Body = req.InitialMessage.Trim()
            });
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, conv, "Conversation created."));
    }

    [HttpPost("tenant-portal/message-landlord")]
    public async Task<ActionResult<ApiEnvelope<object>>> StartOrGetLandlordConversation(
        [FromBody] TenantStartLandlordChatRequest req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var tenancy = await _db.Tenancies.AsNoTracking().FirstOrDefaultAsync(t => t.Id == req.TenancyId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        bool isActivatedTenant = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .IsTenancyActivatedForTenantUserAsync(_db, tenancy.Id, uid, ct);
        if (!isActivatedTenant)
            throw new UnauthorizedAccessException("Direct landlord messaging is locked until an active tenancy is activated on your account.");
        var tenant = await _db.Tenants.AsNoTracking().FirstAsync(t => t.Id == tenancy.TenantId, ct);

        var prop = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == tenancy.UnitId, ct);
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == tenancy.OrganisationId, ct);

        string targetSubject = string.IsNullOrWhiteSpace(req.Subject)
            ? $"Direct Landlord Chat — {prop.Name} ({unit.UnitNumber})"
            : req.Subject.Trim();

        // Reuse existing DirectLandlord thread if no custom subject was specified
        Conversation? conv = null;
        if (string.IsNullOrWhiteSpace(req.Subject))
        {
            var myConvIds = await _db.ConversationMembers.AsNoTracking()
                .Where(m => m.UserId == uid && !m.IsBlocked)
                .Select(m => m.ConversationId)
                .ToListAsync(ct);

            conv = await _db.Conversations.FirstOrDefaultAsync(
                c => myConvIds.Contains(c.Id) &&
                     c.OrganisationId == tenancy.OrganisationId &&
                     c.PropertyId == tenancy.PropertyId &&
                     c.ConversationType == ConversationType.PrivateLandlordTenant, ct);
        }

        var staffIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.OrganisationId == tenancy.OrganisationId && m.IsActive)
            .Select(m => m.UserId)
            .ToListAsync(ct);
        if (!staffIds.Contains(org.OwnerUserId))
            staffIds.Add(org.OwnerUserId);

        if (conv is null)
        {
            conv = new Conversation
            {
                OrganisationId = tenancy.OrganisationId,
                PropertyId = tenancy.PropertyId,
                ConversationType = ConversationType.PrivateLandlordTenant,
                Subject = targetSubject,
                LastMessageAtUtc = DateTime.UtcNow
            };
            _db.Conversations.Add(conv);

            var allMembers = staffIds.Append(uid).Distinct().ToList();
            foreach (var mid in allMembers)
            {
                _db.ConversationMembers.Add(new ConversationMember
                {
                    ConversationId = conv.Id,
                    UserId = mid,
                    DisplayRole = mid == uid ? "Tenant" : "Landlord/Manager"
                });
            }
        }
        else
        {
            var existingMemberIds = (await _db.ConversationMembers.AsNoTracking()
                .Where(m => m.ConversationId == conv.Id)
                .Select(m => m.UserId)
                .ToListAsync(ct)).ToHashSet();

            foreach (var mid in staffIds.Append(uid).Distinct())
            {
                if (existingMemberIds.Add(mid))
                {
                    _db.ConversationMembers.Add(new ConversationMember
                    {
                        ConversationId = conv.Id,
                        UserId = mid,
                        DisplayRole = mid == uid ? "Tenant" : "Landlord/Manager"
                    });
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(req.InitialMessage))
        {
            var msg = new Message
            {
                ConversationId = conv.Id,
                SenderUserId = uid,
                SenderName = tenant.FullName,
                Body = req.InitialMessage.Trim()
            };
            _db.Messages.Add(msg);
            conv.LastMessageAtUtc = DateTime.UtcNow;

            await _db.SaveChangesAsync(ct);

            foreach (var sUid in staffIds.Where(x => x != uid))
            {
                await UpsertUnreadChatNotificationAsync(
                    sUid,
                    conv.OrganisationId,
                    conv.Id,
                    msg.Id,
                    $"Message from {tenant.FullName} ({prop.Name} — {unit.UnitNumber})",
                    msg.Body,
                    "New message from your tenant.",
                    "/landlord",
                    ct);
            }

            await _realtime.BroadcastConversationMessageAsync(conv.Id, new
            {
                msg.Id,
                msg.ConversationId,
                msg.SenderUserId,
                msg.SenderName,
                msg.Body,
                msg.CreatedAtUtc
            }, ct);
        }
        else
        {
            await _db.SaveChangesAsync(ct);
        }

        return Ok(new ApiEnvelope<object>(true, conv, "Direct landlord conversation ready."));
    }

    [HttpPost("landlord/message-tenant")]
    public async Task<ActionResult<ApiEnvelope<object>>> LandlordStartOrGetTenantConversation(
        [FromBody] LandlordStartTenantChatRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
            _db, _currentUser, orgId, SubscriptionFeatureCatalog.TenantMessaging, ct);

        var uid = _currentUser.UserId!.Value;
        var tenancy = await _db.Tenancies.AsNoTracking()
            .FirstOrDefaultAsync(t => t.Id == req.TenancyId && t.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenancy not found in your organisation.");

        var tenant = await _db.Tenants.AsNoTracking()
            .FirstOrDefaultAsync(tn => tn.Id == tenancy.TenantId && tn.OrganisationId == orgId, ct)
            ?? throw new KeyNotFoundException("Tenant record not found.");

        if (!tenant.UserId.HasValue || !tenant.PortalConsentAccepted)
        {
            throw new InvalidOperationException(
                $"{tenant.FullName} has not activated their tenancy invitation code yet. Direct portal chat unlocks automatically as soon as the tenant activates their invitation code.");
        }

        var tenantUserId = tenant.UserId.Value;
        var prop = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == tenancy.PropertyId, ct);
        var unit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == tenancy.UnitId, ct);
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);

        string targetSubject = string.IsNullOrWhiteSpace(req.Subject)
            ? $"Direct Landlord Chat — {prop.Name} ({unit.UnitNumber})"
            : req.Subject.Trim();

        Conversation? conv = null;
        if (string.IsNullOrWhiteSpace(req.Subject))
        {
            var tenantConvIds = await _db.ConversationMembers.AsNoTracking()
                .Where(m => m.UserId == tenantUserId && !m.IsBlocked)
                .Select(m => m.ConversationId)
                .ToListAsync(ct);

            conv = await _db.Conversations.FirstOrDefaultAsync(
                c => tenantConvIds.Contains(c.Id) &&
                     c.OrganisationId == orgId &&
                     c.PropertyId == tenancy.PropertyId &&
                     c.ConversationType == ConversationType.PrivateLandlordTenant, ct);
        }

        var staffIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.OrganisationId == orgId && m.IsActive)
            .Select(m => m.UserId)
            .ToListAsync(ct);
        if (!staffIds.Contains(org.OwnerUserId))
            staffIds.Add(org.OwnerUserId);
        if (!staffIds.Contains(uid))
            staffIds.Add(uid);

        if (conv is null)
        {
            conv = new Conversation
            {
                OrganisationId = orgId,
                PropertyId = tenancy.PropertyId,
                ConversationType = ConversationType.PrivateLandlordTenant,
                Subject = targetSubject,
                LastMessageAtUtc = DateTime.UtcNow
            };
            _db.Conversations.Add(conv);

            foreach (var mid in staffIds.Append(tenantUserId).Distinct())
            {
                _db.ConversationMembers.Add(new ConversationMember
                {
                    ConversationId = conv.Id,
                    UserId = mid,
                    DisplayRole = mid == tenantUserId ? "Tenant" : "Landlord/Manager"
                });
            }
        }
        else
        {
            var existingMemberIds = (await _db.ConversationMembers.AsNoTracking()
                .Where(m => m.ConversationId == conv.Id)
                .Select(m => m.UserId)
                .ToListAsync(ct)).ToHashSet();

            foreach (var mid in staffIds.Append(tenantUserId).Distinct())
            {
                if (existingMemberIds.Add(mid))
                {
                    _db.ConversationMembers.Add(new ConversationMember
                    {
                        ConversationId = conv.Id,
                        UserId = mid,
                        DisplayRole = mid == tenantUserId ? "Tenant" : "Landlord/Manager"
                    });
                }
            }
        }

        if (!string.IsNullOrWhiteSpace(req.InitialMessage))
        {
            var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
            string senderName = profile is not null
                ? $"{profile.FirstName} {profile.LastName}".Trim()
                : org.Name;

            var msg = new Message
            {
                ConversationId = conv.Id,
                SenderUserId = uid,
                SenderName = senderName,
                Body = req.InitialMessage.Trim()
            };
            _db.Messages.Add(msg);
            conv.LastMessageAtUtc = DateTime.UtcNow;

            await _db.SaveChangesAsync(ct);

            await UpsertUnreadChatNotificationAsync(
                tenantUserId,
                orgId,
                conv.Id,
                msg.Id,
                $"Message from {org.Name} ({prop.Name} — {unit.UnitNumber})",
                msg.Body,
                "New message from your landlord.",
                "/tenant?tab=messages",
                ct);

            await _realtime.BroadcastConversationMessageAsync(conv.Id, new
            {
                msg.Id,
                msg.ConversationId,
                msg.SenderUserId,
                msg.SenderName,
                msg.Body,
                msg.CreatedAtUtc
            }, ct);
        }
        else
        {
            await _db.SaveChangesAsync(ct);
        }

        return Ok(new ApiEnvelope<object>(true, conv, $"Direct conversation with {tenant.FullName} ready."));
    }

    [HttpGet("tenant-portal/fellow-tenants")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetFellowTenantsUnderSameLandlord(
        [FromQuery] Guid tenancyId,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        bool isActivated = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .IsTenancyActivatedForTenantUserAsync(_db, tenancyId, uid, ct);
        if (!isActivated)
            throw new UnauthorizedAccessException("Fellow tenant directory is locked until you activate an active tenancy.");

        var myTenancy = await _db.Tenancies.AsNoTracking().FirstAsync(t => t.Id == tenancyId, ct);
        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var peersRaw = await (
            from t in _db.Tenancies.AsNoTracking()
            join tn in _db.Tenants.AsNoTracking() on t.TenantId equals tn.Id
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            where t.OrganisationId == myTenancy.OrganisationId &&
                  activeStatuses.Contains(t.Status) &&
                  t.EndDateUtc >= now &&
                  tn.UserId.HasValue &&
                  tn.UserId.Value != uid &&
                  tn.PortalConsentAccepted &&
                  tn.IsEnabled
            orderby p.Name, u.UnitNumber
            select new
            {
                TenancyId = t.Id,
                UserId = tn.UserId!.Value,
                TenantId = tn.Id,
                tn.FullName,
                PropertyId = p.Id,
                PropertyName = p.Name,
                u.UnitNumber,
                IsSameBuilding = p.Id == myTenancy.PropertyId
            }).ToListAsync(ct);

        var peerTenancyIds = peersRaw.Select(x => x.TenancyId).ToList();
        var peerInvs = peerTenancyIds.Count == 0
            ? new List<Domain.Modules.Tenancies.TenantInvitation>()
            : await _db.TenantInvitations.AsNoTracking()
                .Where(i => i.DraftTenancyId != null && peerTenancyIds.Contains(i.DraftTenancyId.Value))
                .OrderByDescending(i => i.CreatedAtUtc)
                .ToListAsync(ct);

        var activePeers = peersRaw
            .Where(x =>
            {
                var latest = peerInvs.FirstOrDefault(i => i.DraftTenancyId == x.TenancyId);
                return latest is null || (latest.IsUsed && !latest.IsDeactivated);
            })
            .GroupBy(x => x.UserId)
            .Select(g => g.First())
            .ToList();

        return Ok(new ApiEnvelope<object>(true, activePeers));
    }

    [HttpPost("tenant-portal/message-peer-tenant")]
    public async Task<ActionResult<ApiEnvelope<object>>> StartOrGetPeerTenantConversation(
        [FromBody] TenantStartPeerChatRequest req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        if (req.TargetTenantUserId == uid)
            throw new InvalidOperationException("Please select a fellow tenant other than yourself.");

        bool isMyActivatedTenancy = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .IsTenancyActivatedForTenantUserAsync(_db, req.TenancyId, uid, ct);
        if (!isMyActivatedTenancy)
            throw new UnauthorizedAccessException("Tenant community messaging is locked until you activate an active tenancy.");

        var myTenancy = await _db.Tenancies.AsNoTracking().FirstAsync(t => t.Id == req.TenancyId, ct);
        var myTenant = await _db.Tenants.AsNoTracking().FirstAsync(tn => tn.Id == myTenancy.TenantId, ct);
        var myProp = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == myTenancy.PropertyId, ct);
        var myUnit = await _db.Units.AsNoTracking().FirstAsync(u => u.Id == myTenancy.UnitId, ct);

        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };

        var peerTenancyInfo = await (
            from t in _db.Tenancies.AsNoTracking()
            join tn in _db.Tenants.AsNoTracking() on t.TenantId equals tn.Id
            join p in _db.Properties.AsNoTracking() on t.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on t.UnitId equals u.Id
            where t.OrganisationId == myTenancy.OrganisationId &&
                  activeStatuses.Contains(t.Status) &&
                  t.EndDateUtc >= now &&
                  tn.UserId == req.TargetTenantUserId &&
                  tn.PortalConsentAccepted &&
                  tn.IsEnabled
            orderby t.CreatedAtUtc descending
            select new
            {
                TenancyId = t.Id,
                TenantName = tn.FullName,
                PropertyId = p.Id,
                PropertyName = p.Name,
                u.UnitNumber
            }).FirstOrDefaultAsync(ct)
            ?? throw new InvalidOperationException("The selected tenant does not currently have an active tenancy under your landlord's properties.");

        if (!await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
                .IsTenancyActivatedForTenantUserAsync(_db, peerTenancyInfo.TenancyId, req.TargetTenantUserId, ct))
        {
            throw new InvalidOperationException("The selected fellow tenant does not have an active tenancy under your landlord.");
        }

        // Reuse existing 1-on-1 PeerTenantChat between these two tenants in the same landlord organisation
        var myPeerConvIds = await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.UserId == uid && !m.IsBlocked)
            .Select(m => m.ConversationId)
            .ToListAsync(ct);
        var targetPeerConvIds = (await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.UserId == req.TargetTenantUserId && !m.IsBlocked)
            .Select(m => m.ConversationId)
            .ToListAsync(ct)).ToHashSet();

        var sharedIds = myPeerConvIds.Where(id => targetPeerConvIds.Contains(id)).ToList();
        Conversation? conv = sharedIds.Count == 0
            ? null
            : await _db.Conversations.FirstOrDefaultAsync(
                c => sharedIds.Contains(c.Id) &&
                     c.OrganisationId == myTenancy.OrganisationId &&
                     c.ConversationType == ConversationType.PeerTenantChat,
                ct);

        if (conv is null)
        {
            conv = new Conversation
            {
                OrganisationId = myTenancy.OrganisationId,
                PropertyId = myTenancy.PropertyId == peerTenancyInfo.PropertyId ? myTenancy.PropertyId : null,
                ConversationType = ConversationType.PeerTenantChat,
                Subject = $"{myTenant.FullName} ({myProp.Name} · {myUnit.UnitNumber}) & {peerTenancyInfo.TenantName} ({peerTenancyInfo.PropertyName} · {peerTenancyInfo.UnitNumber})",
                LastMessageAtUtc = DateTime.UtcNow
            };
            _db.Conversations.Add(conv);
            _db.ConversationMembers.Add(new ConversationMember
            {
                ConversationId = conv.Id,
                UserId = uid,
                DisplayRole = "Resident"
            });
            _db.ConversationMembers.Add(new ConversationMember
            {
                ConversationId = conv.Id,
                UserId = req.TargetTenantUserId,
                DisplayRole = "Resident"
            });
        }

        if (!string.IsNullOrWhiteSpace(req.InitialMessage))
        {
            var msg = new Message
            {
                ConversationId = conv.Id,
                SenderUserId = uid,
                SenderName = myTenant.FullName,
                Body = req.InitialMessage.Trim()
            };
            _db.Messages.Add(msg);
            conv.LastMessageAtUtc = DateTime.UtcNow;

            await _db.SaveChangesAsync(ct);

            await UpsertUnreadChatNotificationAsync(
                req.TargetTenantUserId,
                conv.OrganisationId,
                conv.Id,
                msg.Id,
                $"Message from neighbour {myTenant.FullName} ({myProp.Name})",
                msg.Body,
                "New message from a fellow tenant under your landlord.",
                "/tenant?tab=messages",
                ct);

            await _realtime.BroadcastConversationMessageAsync(conv.Id, new
            {
                msg.Id,
                msg.ConversationId,
                msg.SenderUserId,
                msg.SenderName,
                msg.Body,
                msg.CreatedAtUtc
            }, ct);
        }
        else
        {
            await _db.SaveChangesAsync(ct);
        }

        return Ok(new ApiEnvelope<object>(true, conv, $"Conversation with {peerTenancyInfo.TenantName} ready."));
    }

    private async Task<Conversation> EnsureAndSyncCommunityRoomInternalAsync(
        Guid orgId,
        Guid? propertyId,
        Guid callerUserId,
        bool callerIsStaff,
        CancellationToken ct)
    {
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == orgId, ct);
        Domain.Modules.Properties.Property? prop = propertyId.HasValue
            ? await _db.Properties.AsNoTracking().FirstOrDefaultAsync(p => p.Id == propertyId.Value && p.OrganisationId == orgId, ct)
              ?? throw new KeyNotFoundException("Property not found.")
            : null;

        var room = await _db.Conversations.FirstOrDefaultAsync(
            c => c.OrganisationId == orgId &&
                 c.PropertyId == propertyId &&
                 c.ConversationType == ConversationType.GroupChatroom,
            ct);

        string expectedSubject = prop is not null
            ? $"{prop.Name} — Building Tenants & Management Room"
            : $"{org.Name} — All Properties Tenants Community";

        if (room is null)
        {
            room = new Conversation
            {
                OrganisationId = orgId,
                PropertyId = propertyId,
                ConversationType = ConversationType.GroupChatroom,
                Subject = expectedSubject,
                LastMessageAtUtc = DateTime.UtcNow
            };
            _db.Conversations.Add(room);
            await _db.SaveChangesAsync(ct);
        }

        var existingMembers = (await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.ConversationId == room.Id)
            .Select(m => m.UserId)
            .ToListAsync(ct)).ToHashSet();

        var staffIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.OrganisationId == orgId && m.IsActive)
            .Select(m => m.UserId)
            .ToListAsync(ct);
        if (!staffIds.Contains(org.OwnerUserId))
            staffIds.Add(org.OwnerUserId);
        if (callerIsStaff && !staffIds.Contains(callerUserId))
            staffIds.Add(callerUserId);

        var now = DateTime.UtcNow;
        var activeStatuses = new[] { TenancyStatus.Active, TenancyStatus.ExpiringSoon };
        var tenanciesQuery = _db.Tenancies.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && activeStatuses.Contains(t.Status) && t.EndDateUtc >= now);
        if (propertyId.HasValue)
            tenanciesQuery = tenanciesQuery.Where(t => t.PropertyId == propertyId.Value);

        var scopedTenantIds = await tenanciesQuery
            .Select(t => t.TenantId)
            .Distinct()
            .ToListAsync(ct);

        var residentUserIds = scopedTenantIds.Count == 0
            ? new List<Guid>()
            : await _db.Tenants.AsNoTracking()
                .Where(t => scopedTenantIds.Contains(t.Id) && t.UserId.HasValue && t.PortalConsentAccepted && t.IsEnabled)
                .Select(t => t.UserId!.Value)
                .Distinct()
                .ToListAsync(ct);

        if (!callerIsStaff && !residentUserIds.Contains(callerUserId))
            residentUserIds.Add(callerUserId);

        bool addedAny = false;
        foreach (var sUid in staffIds.Distinct())
        {
            if (existingMembers.Add(sUid))
            {
                _db.ConversationMembers.Add(new ConversationMember
                {
                    ConversationId = room.Id,
                    UserId = sUid,
                    DisplayRole = "Management"
                });
                addedAny = true;
            }
        }

        foreach (var rUid in residentUserIds.Distinct())
        {
            if (existingMembers.Add(rUid))
            {
                _db.ConversationMembers.Add(new ConversationMember
                {
                    ConversationId = room.Id,
                    UserId = rUid,
                    DisplayRole = "Resident"
                });
                addedAny = true;
            }
        }

        if (addedAny)
            await _db.SaveChangesAsync(ct);

        return room;
    }

    [HttpPost("landlord/join-community-chatroom")]
    public async Task<ActionResult<ApiEnvelope<object>>> LandlordJoinOrCreateCommunityChatRoom(
        [FromBody] LandlordJoinCommunityChatRoomRequest req,
        CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(
            _db, _currentUser, orgId, SubscriptionFeatureCatalog.TenantMessaging, ct);

        var room = await EnsureAndSyncCommunityRoomInternalAsync(
            orgId,
            req.PropertyId,
            _currentUser.UserId!.Value,
            callerIsStaff: true,
            ct);

        return Ok(new ApiEnvelope<object>(true, room, "Community chat room ready."));
    }

    [HttpPost("tenant-portal/join-property-chatroom")]
    public async Task<ActionResult<ApiEnvelope<object>>> JoinOrCreatePropertyChatRoom(
        [FromBody] TenantJoinPropertyChatRoomRequest req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var tenancy = await _db.Tenancies.AsNoTracking().FirstOrDefaultAsync(t => t.Id == req.TenancyId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        bool isMyActivatedTenancy = await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService
            .IsTenancyActivatedForTenantUserAsync(_db, tenancy.Id, uid, ct);
        if (!isMyActivatedTenancy)
            throw new UnauthorizedAccessException("Property residents chat room is locked until an active tenancy is activated on your account.");

        bool buildingScope = string.Equals(req.Scope, "Property", StringComparison.OrdinalIgnoreCase);
        var room = await EnsureAndSyncCommunityRoomInternalAsync(
            tenancy.OrganisationId,
            buildingScope ? tenancy.PropertyId : null,
            uid,
            callerIsStaff: false,
            ct);

        return Ok(new ApiEnvelope<object>(
            true,
            room,
            buildingScope
                ? "Joined building tenants & management chat room."
                : "Joined all-properties landlord tenants community chat room."));
    }

    private static readonly HashSet<string> AllowedChatAttachmentExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".jpg", ".jpeg", ".png", ".webp", ".gif"
    };

    private static readonly HashSet<string> AllowedChatAttachmentMimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    };

    private static string ResolveAllowedChatContentType(string? rawContentType, string fileName)
    {
        string ext = Path.GetExtension(fileName ?? string.Empty).Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(ext) || !AllowedChatAttachmentExtensions.Contains(ext))
        {
            throw new InvalidOperationException(
                "Only PDF documents and image files (JPG, PNG, WebP, GIF) can be shared in chat.");
        }

        string inferred = ext switch
        {
            ".pdf" => "application/pdf",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".png" => "image/png",
            ".webp" => "image/webp",
            ".gif" => "image/gif",
            _ => throw new InvalidOperationException("Only PDF documents and image files (JPG, PNG, WebP, GIF) can be shared in chat.")
        };

        string provided = (rawContentType ?? string.Empty).Trim().ToLowerInvariant();
        if (!string.IsNullOrWhiteSpace(provided) &&
            provided != "application/octet-stream" &&
            !AllowedChatAttachmentMimeTypes.Contains(provided))
        {
            throw new InvalidOperationException(
                "Only PDF documents and image files (JPG, PNG, WebP, GIF) can be shared in chat.");
        }

        bool providedIsPdf = provided == "application/pdf";
        bool extIsPdf = ext == ".pdf";
        if (!string.IsNullOrWhiteSpace(provided) && provided != "application/octet-stream" && providedIsPdf != extIsPdf)
        {
            throw new InvalidOperationException("Chat attachment file extension does not match its content type.");
        }

        return inferred;
    }

    private static void ValidateChatFileSignatureBytes(ReadOnlySpan<byte> header, string resolvedContentType)
    {
        if (resolvedContentType == "application/pdf")
        {
            if (header.Length < 5 || header[0] != (byte)'%' || header[1] != (byte)'P' || header[2] != (byte)'D' || header[3] != (byte)'F' || header[4] != (byte)'-')
                throw new InvalidOperationException("Uploaded file is not a valid PDF document.");
            return;
        }
        if (resolvedContentType == "image/png")
        {
            if (header.Length < 8 || header[0] != 0x89 || header[1] != (byte)'P' || header[2] != (byte)'N' || header[3] != (byte)'G')
                throw new InvalidOperationException("Uploaded file is not a valid PNG image.");
            return;
        }
        if (resolvedContentType == "image/jpeg")
        {
            if (header.Length < 3 || header[0] != 0xFF || header[1] != 0xD8 || header[2] != 0xFF)
                throw new InvalidOperationException("Uploaded file is not a valid JPEG image.");
            return;
        }
        if (resolvedContentType == "image/gif")
        {
            if (header.Length < 6 || header[0] != (byte)'G' || header[1] != (byte)'I' || header[2] != (byte)'F' || header[3] != (byte)'8')
                throw new InvalidOperationException("Uploaded file is not a valid GIF image.");
            return;
        }
        if (resolvedContentType == "image/webp")
        {
            if (header.Length < 12 ||
                header[0] != (byte)'R' || header[1] != (byte)'I' || header[2] != (byte)'F' || header[3] != (byte)'F' ||
                header[8] != (byte)'W' || header[9] != (byte)'E' || header[10] != (byte)'B' || header[11] != (byte)'P')
                throw new InvalidOperationException("Uploaded file is not a valid WebP image.");
        }
    }

    private async Task EnsureActiveMemberAndTenancyForConversationAsync(Conversation conv, Guid uid, CancellationToken ct)
    {
        bool isMember = await _db.ConversationMembers.AsNoTracking()
            .AnyAsync(m => m.ConversationId == conv.Id && m.UserId == uid && !m.IsBlocked, ct);
        if (!isMember)
            throw new UnauthorizedAccessException("Not authorised to access this conversation.");

        if (!_currentUser.IsPlatformAdmin &&
            (conv.ConversationType == ConversationType.PrivateLandlordTenant ||
             conv.ConversationType == ConversationType.GroupChatroom ||
             conv.ConversationType == ConversationType.PeerTenantChat))
        {
            bool isStaff = conv.OrganisationId.HasValue &&
                           (await _db.UserOrganisationMemberships.AsNoTracking()
                                .AnyAsync(m => m.OrganisationId == conv.OrganisationId.Value && m.UserId == uid && m.IsActive, ct) ||
                            await _db.Organisations.AsNoTracking()
                                .AnyAsync(o => o.Id == conv.OrganisationId.Value && o.OwnerUserId == uid, ct));

            if (!isStaff &&
                !await OgaLandLord.Application.Modules.Tenancies.TenancyDomainService.UserHasActiveActivatedTenancyAsync(_db, uid, ct))
            {
                throw new UnauthorizedAccessException("Tenancy messaging is locked until an active tenancy is activated on your account.");
            }
        }
    }

    private async Task<object> MapMessageWithSignedAttachmentsAsync(Message m, CancellationToken ct)
    {
        var attDtos = new List<object>();
        foreach (var att in m.Attachments.OrderBy(a => a.CreatedAtUtc))
        {
            string viewUrl = att.FileUrl;
            if (!string.IsNullOrWhiteSpace(att.FileUrl) &&
                !att.FileUrl.StartsWith("http://", StringComparison.OrdinalIgnoreCase) &&
                !att.FileUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    viewUrl = await _storage.SignObjectReadUrlAsync(att.FileUrl, 180, ct);
                }
                catch
                {
                    viewUrl = att.FileUrl;
                }
            }

            string ctype = !string.IsNullOrWhiteSpace(att.ContentType) && att.ContentType != "application/octet-stream"
                ? att.ContentType
                : (Path.GetExtension(att.FileName).Equals(".pdf", StringComparison.OrdinalIgnoreCase)
                    ? "application/pdf"
                    : "image/jpeg");

            attDtos.Add(new
            {
                att.Id,
                att.MessageId,
                att.StorageFileId,
                att.FileName,
                ObjectKey = att.FileUrl,
                ViewUrl = viewUrl,
                ContentType = ctype,
                IsImage = ctype.StartsWith("image/", StringComparison.OrdinalIgnoreCase),
                IsPdf = ctype.Equals("application/pdf", StringComparison.OrdinalIgnoreCase)
            });
        }

        return new
        {
            m.Id,
            m.ConversationId,
            m.SenderUserId,
            m.SenderName,
            m.Body,
            m.CreatedAtUtc,
            Attachments = attDtos
        };
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("conversations/{id:guid}/upload-attachment")]
    [RequestSizeLimit(15_728_640)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadChatAttachment(
        Guid id,
        IFormFile file,
        CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("Please select a PDF or image file to share.");
        if (file.Length > 15 * 1024 * 1024)
            throw new InvalidOperationException("Chat attachment size cannot exceed 15 MB.");

        var uid = _currentUser.UserId!.Value;
        var conv = await _db.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id, ct)
                   ?? throw new KeyNotFoundException("Conversation not found.");

        await EnsureActiveMemberAndTenancyForConversationAsync(conv, uid, ct);

        string resolvedContentType = ResolveAllowedChatContentType(file.ContentType, file.FileName);

        await using var rawStream = file.OpenReadStream();
        using var ms = new MemoryStream();
        await rawStream.CopyToAsync(ms, ct);
        var bytes = ms.ToArray();
        ValidateChatFileSignatureBytes(bytes.AsSpan(0, Math.Min(bytes.Length, 32)), resolvedContentType);

        ms.Position = 0;
        var stored = await _storage.UploadDirectAsync(
            uid,
            conv.OrganisationId,
            file.FileName,
            resolvedContentType,
            ms,
            isPublic: false,
            scope: conv.OrganisationId.HasValue ? "organisation" : "personal",
            category: "chat",
            ct);

        string previewUrl = await _storage.SignObjectReadUrlAsync(stored.ObjectKey, 180, ct);
        return Ok(new ApiEnvelope<object>(true, new
        {
            StorageFileId = stored.Id,
            ObjectKey = stored.ObjectKey,
            FileName = stored.OriginalFileName,
            ContentType = resolvedContentType,
            PreviewUrl = previewUrl,
            IsImage = resolvedContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase),
            IsPdf = resolvedContentType.Equals("application/pdf", StringComparison.OrdinalIgnoreCase)
        }, "Chat attachment uploaded."));
    }

    [HttpGet("conversations/{id:guid}/attachments/{attachmentId:guid}/url")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetChatAttachmentSignedUrl(
        Guid id,
        Guid attachmentId,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var conv = await _db.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id, ct)
                   ?? throw new KeyNotFoundException("Conversation not found.");

        await EnsureActiveMemberAndTenancyForConversationAsync(conv, uid, ct);

        var att = await (
            from a in _db.MessageAttachments.AsNoTracking()
            join m in _db.Messages.AsNoTracking() on a.MessageId equals m.Id
            where a.Id == attachmentId && m.ConversationId == id
            select a).FirstOrDefaultAsync(ct)
            ?? throw new KeyNotFoundException("Chat attachment not found.");

        string url = att.FileUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? att.FileUrl
            : await _storage.SignObjectReadUrlAsync(att.FileUrl, 120, ct);

        return Ok(new ApiEnvelope<object>(true, new
        {
            Url = url,
            att.FileName,
            att.ContentType
        }));
    }

    [HttpPost("conversations/{id:guid}/typing")]
    public async Task<ActionResult<ApiEnvelope<object>>> SendTypingIndicator(
        Guid id,
        [FromBody] TypingStatusRequest req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var conv = await _db.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id, ct)
                   ?? throw new KeyNotFoundException("Conversation not found.");

        await EnsureActiveMemberAndTenancyForConversationAsync(conv, uid, ct);

        string senderName = !string.IsNullOrWhiteSpace(req.SenderName)
            ? req.SenderName.Trim()
            : (_currentUser.Email ?? "Participant");

        await _realtime.BroadcastTypingStatusAsync(id, uid, senderName, req.IsTyping, ct);
        return Ok(new ApiEnvelope<object>(true, new { Sent = true }));
    }

    private static bool IsChatNotificationEvent(string? eventType) =>
        string.Equals(eventType, "NewMessage", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(eventType, "UnansweredChatMessage", StringComparison.OrdinalIgnoreCase);

    private static Guid? TryExtractConversationIdFromNotificationKey(string? deduplicationKey)
    {
        if (string.IsNullOrWhiteSpace(deduplicationKey))
            return null;

        const string chatPrefix = "chat-conv:";
        const string unansweredPrefix = "unanswered-chat-30m:";
        string? remainder = null;

        if (deduplicationKey.StartsWith(chatPrefix, StringComparison.OrdinalIgnoreCase))
            remainder = deduplicationKey[chatPrefix.Length..];
        else if (deduplicationKey.StartsWith(unansweredPrefix, StringComparison.OrdinalIgnoreCase))
            remainder = deduplicationKey[unansweredPrefix.Length..];

        if (string.IsNullOrWhiteSpace(remainder))
            return null;

        int colonIdx = remainder.IndexOf(':');
        string guidPart = colonIdx > 0 ? remainder[..colonIdx] : remainder;
        return Guid.TryParse(guidPart, out var parsed) ? parsed : null;
    }

    /// <summary>
    /// Logs a single unread chat notification per conversation for the recipient (updating in-place if already unread)
    /// without sending immediate emails. Once the chat is read, the notification is purged from the notification log.
    /// </summary>
    private async Task UpsertUnreadChatNotificationAsync(
        Guid recipientUserId,
        Guid? orgId,
        Guid conversationId,
        Guid messageId,
        string title,
        string body,
        string safePreview,
        string actionRoute,
        CancellationToken ct)
    {
        string convKeyPrefix = $"chat-conv:{conversationId}:";
        string newDedupKey = $"{convKeyPrefix}{messageId}";

        var existingUnread = await _db.Notifications
            .Where(n => n.UserId == recipientUserId &&
                        !n.IsRead &&
                        n.EventType == "NewMessage" &&
                        n.DeduplicationKey != null &&
                        n.DeduplicationKey.StartsWith(convKeyPrefix))
            .OrderByDescending(n => n.CreatedAtUtc)
            .FirstOrDefaultAsync(ct);

        if (existingUnread is not null)
        {
            existingUnread.Title = title;
            existingUnread.Body = body;
            existingUnread.SafePushPreviewText = safePreview;
            existingUnread.ActionRoute = actionRoute;
            existingUnread.DeduplicationKey = newDedupKey;
            existingUnread.CreatedAtUtc = DateTime.UtcNow;
            await _db.SaveChangesAsync(ct);

            await _realtime.SendUserNotificationAsync(recipientUserId, new
            {
                existingUnread.Id,
                existingUnread.EventType,
                existingUnread.Title,
                existingUnread.SafePushPreviewText,
                existingUnread.ActionRoute,
                existingUnread.CreatedAtUtc
            }, ct);
            return;
        }

        await _notifications.NotifyUserAsync(
            recipientUserId,
            orgId,
            "NewMessage",
            title,
            body,
            safePreview,
            actionRoute,
            deduplicationKey: newDedupKey,
            sendEmail: false,
            ct: ct);
    }

    /// <summary>
    /// Removes read chat notifications for a user so the notification log ONLY contains unread chats
    /// (non-chat platform notifications remain preserved in the notification log).
    /// </summary>
    private async Task<int> PurgeReadChatNotificationsForUserAsync(
        Guid uid,
        Guid? specificReadConversationId,
        CancellationToken ct)
    {
        var userChatNotifs = await _db.Notifications
            .Where(n => n.UserId == uid &&
                        (n.EventType == "NewMessage" || n.EventType == "UnansweredChatMessage"))
            .ToListAsync(ct);

        if (userChatNotifs.Count == 0)
            return 0;

        var memberReadByConv = await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.UserId == uid)
            .ToDictionaryAsync(m => m.ConversationId, m => m.LastReadAtUtc, ct);

        var toRemove = userChatNotifs.Where(n =>
        {
            if (n.IsRead)
                return true;

            var convId = TryExtractConversationIdFromNotificationKey(n.DeduplicationKey);
            if (specificReadConversationId.HasValue)
            {
                if (convId == specificReadConversationId.Value)
                    return true;
                // Legacy chat notification without conversation key created before or at read time
                if (!convId.HasValue && n.CreatedAtUtc <= DateTime.UtcNow)
                    return true;
            }

            if (convId.HasValue &&
                memberReadByConv.TryGetValue(convId.Value, out var lastRead) &&
                lastRead.HasValue &&
                lastRead.Value >= n.CreatedAtUtc)
            {
                return true;
            }

            return false;
        }).ToList();

        if (toRemove.Count == 0)
            return 0;

        var removeIds = toRemove.Select(x => x.Id).ToList();
        var deliveries = await _db.NotificationDeliveries
            .Where(d => removeIds.Contains(d.NotificationId))
            .ToListAsync(ct);
        if (deliveries.Count > 0)
            _db.NotificationDeliveries.RemoveRange(deliveries);

        _db.Notifications.RemoveRange(toRemove);
        await _db.SaveChangesAsync(ct);
        return toRemove.Count;
    }

    [HttpGet("conversations/{id:guid}/messages")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMessages(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var conv = await _db.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id, ct)
                   ?? throw new KeyNotFoundException("Conversation not found.");

        await EnsureActiveMemberAndTenancyForConversationAsync(conv, uid, ct);

        var member = await _db.ConversationMembers.FirstOrDefaultAsync(m => m.ConversationId == id && m.UserId == uid && !m.IsBlocked, ct)
                     ?? throw new UnauthorizedAccessException("Not a member of this conversation.");

        member.LastReadAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);

        int purgedCount = await PurgeReadChatNotificationsForUserAsync(uid, id, ct);
        if (purgedCount > 0)
        {
            await _realtime.SendUserNotificationAsync(uid, new { EventType = "ChatReadSync", ConversationId = id }, ct);
        }

        var latestMessagesDesc = await _db.Messages.AsNoTracking()
            .Include(m => m.Attachments)
            .Where(m => m.ConversationId == id)
            .OrderByDescending(m => m.CreatedAtUtc)
            .Take(500)
            .ToListAsync(ct);
        latestMessagesDesc.Reverse();
        var messages = latestMessagesDesc;

        var mapped = new List<object>(messages.Count);
        foreach (var m in messages)
        {
            mapped.Add(await MapMessageWithSignedAttachmentsAsync(m, ct));
        }

        return Ok(new ApiEnvelope<object>(true, mapped));
    }

    [HttpPost("conversations/{id:guid}/messages")]
    public async Task<ActionResult<ApiEnvelope<object>>> SendMessage(Guid id, [FromBody] SendMessageRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var conv = await _db.Conversations.FirstOrDefaultAsync(c => c.Id == id, ct)
                   ?? throw new KeyNotFoundException("Conversation not found.");

        await EnsureActiveMemberAndTenancyForConversationAsync(conv, uid, ct);

        bool hasTypedAttachments = req.Attachments is { Count: > 0 };
        bool hasLegacyUrls = req.AttachmentUrls is not null && req.AttachmentUrls.Any(x => !string.IsNullOrWhiteSpace(x));
        string trimmedBody = req.Body?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(trimmedBody) && !hasTypedAttachments && !hasLegacyUrls)
            throw new InvalidOperationException("Please enter a message or attach a PDF or image file.");

        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        var tenantSender = conv.OrganisationId.HasValue
            ? await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.OrganisationId == conv.OrganisationId.Value && t.UserId == uid, ct)
            : null;
        string senderName = tenantSender is not null && !string.IsNullOrWhiteSpace(tenantSender.FullName)
            ? tenantSender.FullName
            : (profile is not null ? $"{profile.FirstName} {profile.LastName}".Trim() : (_currentUser.Email ?? "User"));

        var msg = new Message
        {
            ConversationId = id,
            SenderUserId = uid,
            SenderName = senderName,
            Body = trimmedBody
        };
        _db.Messages.Add(msg);

        if (hasTypedAttachments)
        {
            var objectKeys = req.Attachments!.Select(a => a.ObjectKey).Where(k => !string.IsNullOrWhiteSpace(k)).ToList();
            await ValidateAttachmentReferencesAsync(uid, conv.OrganisationId, objectKeys, ct);

            foreach (var att in req.Attachments!.Where(a => !string.IsNullOrWhiteSpace(a.ObjectKey)))
            {
                string safeContentType = ResolveAllowedChatContentType(att.ContentType, att.FileName);
                var entity = new MessageAttachment
                {
                    MessageId = msg.Id,
                    StorageFileId = att.StorageFileId,
                    FileName = Path.GetFileName(att.FileName),
                    FileUrl = att.ObjectKey.Trim(),
                    ContentType = safeContentType
                };
                msg.Attachments.Add(entity);
                _db.MessageAttachments.Add(entity);
            }
        }

        if (hasLegacyUrls)
        {
            await ValidateAttachmentReferencesAsync(uid, conv.OrganisationId, req.AttachmentUrls!, ct);
            foreach (var u in req.AttachmentUrls!.Where(x => !string.IsNullOrWhiteSpace(x)))
            {
                string fileName = Path.GetFileName(u.Split('?')[0]);
                string safeContentType = ResolveAllowedChatContentType(null, fileName);
                var entity = new MessageAttachment
                {
                    MessageId = msg.Id,
                    FileName = fileName,
                    FileUrl = u.Trim(),
                    ContentType = safeContentType
                };
                msg.Attachments.Add(entity);
                _db.MessageAttachments.Add(entity);
            }
        }

        conv.LastMessageAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);

        string notifTitle = $"New Message in '{conv.Subject}'";
        if (notifTitle.Length > 160) notifTitle = notifTitle[..157] + "...";
        string notifPreview = !string.IsNullOrWhiteSpace(msg.Body)
            ? $"{senderName}: {msg.Body}"
            : $"{senderName} shared {msg.Attachments.Count} file(s)";
        if (notifPreview.Length > 1000) notifPreview = notifPreview[..997] + "...";

        var recipientMembers = await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.ConversationId == id && m.UserId != uid && !m.IsBlocked && !m.IsMuted)
            .Select(m => new { m.UserId, m.DisplayRole })
            .ToListAsync(ct);

        var mappedPayload = await MapMessageWithSignedAttachmentsAsync(msg, ct);

        // Broadcast realtime & queue unread notifications in background so SendMessage returns immediately (<50ms)
        try
        {
            await _realtime.BroadcastConversationMessageAsync(id, mappedPayload, ct);
            await _realtime.BroadcastTypingStatusAsync(id, uid, senderName, false, ct);
        }
        catch { }

        var scopeFactory = HttpContext?.RequestServices.GetService<IServiceScopeFactory>();
        if (scopeFactory is not null && recipientMembers.Count > 0)
        {
            var orgIdSnap = conv.OrganisationId;
            var convTypeSnap = conv.ConversationType;
            var msgIdSnap = msg.Id;
            var recipientsSnap = recipientMembers.Select(r => (r.UserId, r.DisplayRole)).ToList();

            _ = Task.Run(async () =>
            {
                try
                {
                    using var bgCts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                    using var scope = scopeFactory.CreateScope();
                    var bgDb = scope.ServiceProvider.GetRequiredService<IAppDbContext>();
                    var bgNotif = scope.ServiceProvider.GetRequiredService<INotificationService>();
                    var bgRealtime = scope.ServiceProvider.GetRequiredService<IRealtimeMessenger>();

                    foreach (var (recUserId, recRole) in recipientsSnap)
                    {
                        try
                        {
                            bool isRecipientTenant = recRole == "Tenant" || recRole == "Resident";
                            string targetRoute = isRecipientTenant
                                ? (convTypeSnap == ConversationType.GroupChatroom ? "/tenant?tab=chat-room" : "/tenant?tab=messages")
                                : "/landlord";
                            string convKeyPrefix = $"chat-conv:{id}:";
                            string newDedupKey = $"{convKeyPrefix}{msgIdSnap}";

                            var existingUnread = await bgDb.Notifications
                                .Where(n => n.UserId == recUserId &&
                                            !n.IsRead &&
                                            n.EventType == "NewMessage" &&
                                            n.DeduplicationKey != null &&
                                            n.DeduplicationKey.StartsWith(convKeyPrefix))
                                .OrderByDescending(n => n.CreatedAtUtc)
                                .FirstOrDefaultAsync(bgCts.Token);

                            if (existingUnread is not null)
                            {
                                existingUnread.Title = notifTitle;
                                existingUnread.Body = notifPreview;
                                existingUnread.SafePushPreviewText = "You have a new message on OgaLandLord.";
                                existingUnread.ActionRoute = targetRoute;
                                existingUnread.DeduplicationKey = newDedupKey;
                                existingUnread.CreatedAtUtc = DateTime.UtcNow;
                                await bgDb.SaveChangesAsync(bgCts.Token);
                                await bgRealtime.SendUserNotificationAsync(recUserId, new
                                {
                                    existingUnread.Id,
                                    existingUnread.EventType,
                                    existingUnread.Title,
                                    existingUnread.SafePushPreviewText,
                                    existingUnread.ActionRoute,
                                    existingUnread.CreatedAtUtc
                                }, bgCts.Token);
                            }
                            else
                            {
                                await bgNotif.NotifyUserAsync(
                                    recUserId,
                                    orgIdSnap,
                                    "NewMessage",
                                    notifTitle,
                                    notifPreview,
                                    "You have a new message on OgaLandLord.",
                                    targetRoute,
                                    deduplicationKey: newDedupKey,
                                    sendEmail: false,
                                    ct: bgCts.Token);
                            }
                        }
                        catch { }
                    }
                }
                catch { }
            });
        }
        else
        {
            // Unit-test fallback when HttpContext/IServiceScopeFactory is null
            foreach (var rec in recipientMembers)
            {
                bool isRecipientTenant = rec.DisplayRole == "Tenant" || rec.DisplayRole == "Resident";
                string targetRoute = isRecipientTenant
                    ? (conv.ConversationType == ConversationType.GroupChatroom ? "/tenant?tab=chat-room" : "/tenant?tab=messages")
                    : "/landlord";
                try
                {
                    await UpsertUnreadChatNotificationAsync(
                        rec.UserId,
                        conv.OrganisationId,
                        id,
                        msg.Id,
                        notifTitle,
                        notifPreview,
                        "You have a new message on OgaLandLord.",
                        targetRoute,
                        ct);
                }
                catch { }
            }
        }

        return Ok(new ApiEnvelope<object>(true, mappedPayload));
    }

    // --- Announcements & Notifications & Signed Files ---
    [HttpGet("announcements")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAnnouncements(CancellationToken ct)
    {
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        var list = await _db.Announcements.AsNoTracking()
            .Where(a => a.OrganisationId == orgId)
            .OrderByDescending(a => a.PublishAtUtc)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [HttpPost("announcements")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateAnnouncement([FromBody] CreateAnnouncementRequest req, CancellationToken ct)
    {
        var access = await OrgAccessGuard.RequireOrgRolesAsync(_db, _currentUser, OrgRoleSets.PortfolioManagers, null, null, ct);
        var orgId = access.OrganisationId;
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.EstateAnnouncements, ct);

        var targetSet = (req.TargetIds ?? new List<Guid>()).Where(id => id != Guid.Empty).ToHashSet();
        if (!access.CanAccessAllProperties)
        {
            if (req.TargetType == AnnouncementTargetType.AllTenants)
                throw new UnauthorizedAccessException("Property-scoped staff must target specific assigned properties rather than all organisation tenants.");
            if (req.TargetType == AnnouncementTargetType.SelectedProperties && targetSet.Any(pid => !access.CanAccessProperty(pid)))
                throw new UnauthorizedAccessException("One or more target properties are outside your assigned property scope.");
        }

        var ann = new Announcement
        {
            OrganisationId = orgId,
            Title = req.Title.Trim(),
            Body = req.Body.Trim(),
            TargetType = req.TargetType,
            TargetIdsJson = req.TargetIds is null ? null : JsonSerializer.Serialize(req.TargetIds),
            ExpiresAtUtc = req.ExpiresAtUtc,
            IsUrgent = req.IsUrgent,
            CreatedByUserId = _currentUser.UserId!.Value
        };
        _db.Announcements.Add(ann);
        await _db.SaveChangesAsync(ct);

        var activeTenancyRows = await (
            from tnc in _db.Tenancies.AsNoTracking()
            join tn in _db.Tenants.AsNoTracking() on tnc.TenantId equals tn.Id
            where tnc.OrganisationId == orgId &&
                  tn.UserId != null && tn.IsEnabled && tn.PortalConsentAccepted &&
                  (tnc.Status == TenancyStatus.Active || tnc.Status == TenancyStatus.ExpiringSoon)
            select new { UserId = tn.UserId!.Value, tnc.TenantId, tnc.PropertyId, tnc.UnitId }
        ).ToListAsync(ct);

        var tenantRecipientIds = activeTenancyRows
            .Where(row => req.TargetType switch
            {
                AnnouncementTargetType.AllTenants => true,
                AnnouncementTargetType.SelectedProperties => targetSet.Contains(row.PropertyId),
                AnnouncementTargetType.SelectedUnits => targetSet.Contains(row.UnitId),
                AnnouncementTargetType.IndividualTenants => targetSet.Contains(row.TenantId) || targetSet.Contains(row.UserId),
                _ => false
            })
            .Select(row => row.UserId)
            .Distinct()
            .ToList();

        foreach (var tUid in tenantRecipientIds)
        {
            await _notifications.NotifyUserAsync(
                tUid, orgId,
                "NewAnnouncement",
                $"Announcement: {ann.Title}",
                ann.Body,
                "New property announcement from your landlord.",
                "/tenant", $"ann-{ann.Id}-{tUid}", ct);
        }

        return Ok(new ApiEnvelope<object>(true, ann, "Announcement published."));
    }

    [HttpGet("notifications")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetNotifications(
        [FromQuery] bool includeRead = false,
        CancellationToken ct = default)
    {
        var uid = _currentUser.UserId!.Value;
        await PurgeReadChatNotificationsForUserAsync(uid, null, ct);

        var query = _db.Notifications.AsNoTracking()
            .Where(n => n.UserId == uid &&
                        !((n.EventType == "NewMessage" || n.EventType == "UnansweredChatMessage") && n.IsRead));

        if (!includeRead)
        {
            query = query.Where(n => !n.IsRead);
        }

        var list = await query
            .OrderByDescending(n => n.CreatedAtUtc)
            .Take(50)
            .ToListAsync(ct);
        return Ok(new ApiEnvelope<object>(true, list));
    }

    [HttpPost("notifications/{id:guid}/read")]
    public async Task<ActionResult<ApiEnvelope<object>>> MarkNotificationRead(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var n = await _db.Notifications.FirstOrDefaultAsync(x => x.Id == id && x.UserId == uid, ct)
                ?? throw new KeyNotFoundException("Notification not found.");

        if (IsChatNotificationEvent(n.EventType))
        {
            var convId = TryExtractConversationIdFromNotificationKey(n.DeduplicationKey);
            if (convId.HasValue)
            {
                var member = await _db.ConversationMembers
                    .FirstOrDefaultAsync(m => m.ConversationId == convId.Value && m.UserId == uid, ct);
                if (member is not null)
                    member.LastReadAtUtc = DateTime.UtcNow;
            }

            var deliveries = await _db.NotificationDeliveries.Where(d => d.NotificationId == n.Id).ToListAsync(ct);
            if (deliveries.Count > 0)
                _db.NotificationDeliveries.RemoveRange(deliveries);

            _db.Notifications.Remove(n);
            await _db.SaveChangesAsync(ct);

            if (convId.HasValue)
                await PurgeReadChatNotificationsForUserAsync(uid, convId.Value, ct);

            return Ok(new ApiEnvelope<object>(true, new { Id = id, RemovedReadChat = true }));
        }

        n.IsRead = true;
        n.ReadAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, n));
    }

    [HttpPost("notifications/read-all")]
    public async Task<ActionResult<ApiEnvelope<object>>> MarkAllNotificationsRead(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var unread = await _db.Notifications
            .Where(x => x.UserId == uid && !x.IsRead)
            .ToListAsync(ct);

        var now = DateTime.UtcNow;
        var chatNotifIds = new List<Guid>();
        foreach (var n in unread)
        {
            if (IsChatNotificationEvent(n.EventType))
            {
                chatNotifIds.Add(n.Id);
            }
            else
            {
                n.IsRead = true;
                n.ReadAtUtc = now;
            }
        }

        var myMemberships = await _db.ConversationMembers.Where(m => m.UserId == uid).ToListAsync(ct);
        foreach (var m in myMemberships)
        {
            m.LastReadAtUtc = now;
        }

        if (chatNotifIds.Count > 0)
        {
            var deliveries = await _db.NotificationDeliveries
                .Where(d => chatNotifIds.Contains(d.NotificationId))
                .ToListAsync(ct);
            if (deliveries.Count > 0)
                _db.NotificationDeliveries.RemoveRange(deliveries);

            var chatRows = unread.Where(x => chatNotifIds.Contains(x.Id)).ToList();
            _db.Notifications.RemoveRange(chatRows);
        }

        await _db.SaveChangesAsync(ct);
        await PurgeReadChatNotificationsForUserAsync(uid, null, ct);

        return Ok(new ApiEnvelope<object>(true, new { MarkedReadCount = unread.Count }));
    }

    [HttpGet("notifications/preferences")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetNotificationPreferences(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var pref = await _db.NotificationPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct)
                   ?? new NotificationPreference { UserId = uid };
        return Ok(new ApiEnvelope<object>(true, pref));
    }

    [HttpPut("notifications/preferences")]
    public async Task<ActionResult<ApiEnvelope<object>>> UpdateNotificationPreferences([FromBody] NotificationPreference input, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var pref = await _db.NotificationPreferences.FirstOrDefaultAsync(p => p.UserId == uid, ct);
        if (pref is null)
        {
            pref = new NotificationPreference
            {
                UserId = uid,
                InAppEnabled = input.InAppEnabled,
                EmailEnabled = input.EmailEnabled,
                PushEnabled = input.PushEnabled,
                SmsEnabled = input.SmsEnabled,
                WhatsAppEnabled = input.WhatsAppEnabled
            };
            _db.NotificationPreferences.Add(pref);
        }
        else
        {
            pref.InAppEnabled = input.InAppEnabled;
            pref.EmailEnabled = input.EmailEnabled;
            pref.PushEnabled = input.PushEnabled;
            pref.SmsEnabled = input.SmsEnabled;
            pref.WhatsAppEnabled = input.WhatsAppEnabled;
        }
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, pref, "Notification preferences saved."));
    }

    private async Task<(Guid? VerifiedOrgId, bool SafeIsPublic)> AuthoriseUploadContextAsync(
        Guid userId,
        string? scope,
        string? category,
        bool requestedPublic,
        long sizeBytes,
        CancellationToken ct)
    {
        if (sizeBytes < 0 || sizeBytes > 50L * 1024 * 1024)
            throw new InvalidOperationException("Upload file size must not exceed 50 MB.");

        string normScope = (scope ?? string.Empty).Trim().ToLowerInvariant();
        string normCategory = (category ?? string.Empty).Trim().ToLowerInvariant();

        if (normScope == "system" || normCategory == "branding" || normCategory.StartsWith("branding/", StringComparison.Ordinal))
        {
            if (!_currentUser.IsPlatformAdmin)
                throw new UnauthorizedAccessException("Access denied: System and platform branding uploads require Platform Administrator permissions.");
            return (null, requestedPublic);
        }

        if (normScope == "personal")
        {
            return (null, false);
        }

        bool explicitOrgHeader = HttpContext?.Request?.Headers.ContainsKey("X-Organisation-Id") == true &&
                                 Guid.TryParse(HttpContext.Request.Headers["X-Organisation-Id"].FirstOrDefault(), out _);

        Guid? candidateOrgId = _currentUser.ActiveOrganisationId;
        if (normScope == "organisation")
        {
            var verifiedOrg = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, candidateOrgId, ct);
            await EnforceOrganisationStorageQuotaAsync(verifiedOrg, sizeBytes, ct);
            return (verifiedOrg, false);
        }

        if (candidateOrgId.HasValue)
        {
            bool isMember = await (
                from m in _db.UserOrganisationMemberships.AsNoTracking()
                join o in _db.Organisations.AsNoTracking() on m.OrganisationId equals o.Id
                where m.OrganisationId == candidateOrgId.Value && m.UserId == userId && m.IsActive && o.IsActive
                select m.Id
            ).AnyAsync(ct);

            if (isMember)
            {
                _currentUser.SetVerifiedOrganisationId(candidateOrgId.Value);
                await EnforceOrganisationStorageQuotaAsync(candidateOrgId.Value, sizeBytes, ct);
                bool allowPublicListingMedia = requestedPublic && normCategory.Contains("listing", StringComparison.Ordinal);
                return (candidateOrgId.Value, allowPublicListingMedia);
            }

            if (explicitOrgHeader && !_currentUser.IsPlatformAdmin)
            {
                throw new UnauthorizedAccessException("Access denied: You cannot upload files into an organisation you are not an active member of.");
            }
        }

        return (null, false);
    }

    private async Task EnforceOrganisationStorageQuotaAsync(Guid orgId, long incomingBytes, CancellationToken ct)
    {
        if (_currentUser.IsPlatformAdmin)
            return;

        var ent = await SubscriptionAccessGuard.ResolveLandlordEntitlementAsync(_db, orgId, ct);
        long quotaMb = ent?.Limits.StorageQuotaMb ?? 256;
        string planName = ent?.PlanName ?? "Landlord Freemium";
        long quotaBytes = Math.Max(50L, quotaMb) * 1024L * 1024L;
        long currentUsedBytes = await _db.StoredFiles.AsNoTracking()
            .Where(f => f.OrganisationId == orgId && f.Status != "Deleted" && f.Status != "ExpiredPendingUpload")
            .SumAsync(f => (long?)f.SizeBytes, ct) ?? 0L;

        if (currentUsedBytes + incomingBytes > quotaBytes)
        {
            throw new InvalidOperationException(
                $"Organisation cloud storage quota ({quotaMb} MB on '{planName}') exceeded. Delete unused documents or upgrade your subscription package.");
        }
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("files/signed-upload")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateSignedUpload(
        [FromQuery] string fileName,
        [FromQuery] string contentType,
        [FromQuery] long sizeBytes,
        [FromQuery] bool isPublic = false,
        [FromQuery] string? scope = null,
        [FromQuery] string? category = null,
        CancellationToken ct = default)
    {
        var uid = _currentUser.UserId!.Value;
        var (verifiedOrgId, safeIsPublic) = await AuthoriseUploadContextAsync(uid, scope, category, isPublic, sizeBytes, ct);

        var (record, url) = await _storage.CreateSignedUploadAsync(
            uid,
            verifiedOrgId,
            fileName,
            contentType,
            sizeBytes,
            safeIsPublic,
            verifiedOrgId.HasValue ? scope : "personal",
            category,
            ct);
        return Ok(new ApiEnvelope<object>(true, new { File = record, SignedUploadUrl = url }));
    }

    [Microsoft.AspNetCore.RateLimiting.EnableRateLimiting(OgaLandLord.Api.Infrastructure.RateLimitingSetup.Uploads)]
    [HttpPost("files/upload")]
    [RequestSizeLimit(52_428_800)]
    public async Task<ActionResult<ApiEnvelope<object>>> UploadFileDirect(
        IFormFile file,
        [FromQuery] bool isPublic = false,
        [FromQuery] string? scope = null,
        [FromQuery] string? category = null,
        CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            throw new InvalidOperationException("No file content provided.");

        var uid = _currentUser.UserId!.Value;
        var (verifiedOrgId, safeIsPublic) = await AuthoriseUploadContextAsync(uid, scope, category, isPublic, file.Length, ct);

        await using var stream = file.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            uid,
            verifiedOrgId,
            file.FileName,
            file.ContentType ?? "application/octet-stream",
            stream,
            safeIsPublic,
            verifiedOrgId.HasValue ? scope : "personal",
            category,
            ct);

        string readUrl = await _storage.GenerateAuthorisedReadUrlAsync(stored, uid, ct);
        return Ok(new ApiEnvelope<object>(true, new { File = stored, ReadUrl = readUrl }, "File uploaded to Google Cloud Storage."));
    }

    [HttpPost("files/{id:guid}/complete")]
    public async Task<ActionResult<ApiEnvelope<object>>> CompleteSignedUpload(Guid id, [FromQuery] string? sha256, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var file = await _db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == id, ct)
                   ?? throw new KeyNotFoundException("Pending file record not found.");

        if (!_currentUser.IsPlatformAdmin && file.UploadedByUserId != uid)
            throw new UnauthorizedAccessException("Not authorised to complete this upload.");

        var completed = await _storage.CompleteAndVerifyUploadAsync(id, sha256, ct);
        return Ok(new ApiEnvelope<object>(true, completed, "File scanned and activated."));
    }

    [HttpGet("files/{id:guid}/read-url")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetAuthorisedFileReadUrl(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var file = await _db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == id, ct)
                   ?? throw new KeyNotFoundException("Stored file not found.");

        if (!file.IsPublic && !_currentUser.IsPlatformAdmin && file.UploadedByUserId != uid)
        {
            bool hasOrgAccess = file.OrganisationId.HasValue &&
                                await _db.UserOrganisationMemberships.AnyAsync(
                                    m => m.OrganisationId == file.OrganisationId.Value && m.UserId == uid && m.IsActive, ct);
            if (!hasOrgAccess)
                throw new UnauthorizedAccessException("Not authorised to access this private file.");
        }

        string signedUrl = await _storage.GenerateAuthorisedReadUrlAsync(file, uid, ct);
        return Ok(new ApiEnvelope<object>(true, new { FileId = file.Id, file.ObjectKey, SignedReadUrl = signedUrl }));
    }

    [HttpGet("storage/overview")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetGcsStorageOverview(CancellationToken ct)
    {
        if (!_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Platform Administrator permissions required.");

        var overview = await _storage.GetStorageOverviewAsync(ct);
        return Ok(new ApiEnvelope<object>(true, overview));
    }

    [HttpPost("storage/provision-folders")]
    public async Task<ActionResult<ApiEnvelope<object>>> ProvisionGcsBucketFolders(CancellationToken ct)
    {
        if (!_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Platform Administrator permissions required.");

        var folders = await _storage.EnsureBucketFoldersProvisionedAsync(ct);
        return Ok(new ApiEnvelope<object>(true, new { TotalFolders = folders.Count, Folders = folders },
            "Google Cloud Storage folder hierarchy verified and provisioned."));
    }
}
