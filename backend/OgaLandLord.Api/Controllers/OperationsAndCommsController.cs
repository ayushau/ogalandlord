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

        // Supports both Landlord Org Staff AND Existing Tenant viewing their own tickets
        var myTenantIds = await _db.Tenants.AsNoTracking()
            .Where(t => t.UserId == uid)
            .Select(t => t.Id)
            .ToListAsync(ct);

        var myOrgIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.UserId == uid && m.IsActive)
            .Select(m => m.OrganisationId)
            .ToListAsync(ct);

        var rawList = await (
            from m in _db.MaintenanceRequests.AsNoTracking()
            join p in _db.Properties.AsNoTracking() on m.PropertyId equals p.Id
            join u in _db.Units.AsNoTracking() on m.UnitId equals u.Id
            join t in _db.Tenants.AsNoTracking() on m.TenantId equals t.Id
            join tnc in _db.Tenancies.AsNoTracking() on m.TenancyId equals tnc.Id
            where myOrgIds.Contains(m.OrganisationId) || myTenantIds.Contains(m.TenantId)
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
                m.TotalRecordedCost,
                m.TenantConfirmed,
                m.DisputeOrReopenReason,
                m.CreatedAtUtc
            }).ToListAsync(ct);

        var reqIds = rawList.Select(x => x.Id).ToList();
        var attachments = await _db.MaintenanceAttachments.AsNoTracking()
            .Where(a => reqIds.Contains(a.MaintenanceRequestId))
            .ToListAsync(ct);

        var list = new List<object>(rawList.Count);
        foreach (var m in rawList)
        {
            var mAtts = attachments.Where(a => a.MaintenanceRequestId == m.Id).ToList();
            var photos = new List<object>(mAtts.Count);
            foreach (var att in mAtts)
            {
                string signedUrl = await _storage.SignObjectReadUrlAsync(att.FileUrl, 120, ct);
                photos.Add(new { att.Id, Url = signedUrl, att.Caption });
            }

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
                m.ResolutionNotes,
                m.TotalRecordedCost,
                m.TenantConfirmed,
                m.DisputeOrReopenReason,
                Photos = photos,
                m.CreatedAtUtc
            });
        }

        return Ok(new ApiEnvelope<object>(true, list));
    }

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
            orgId = await _db.Tenancies.AsNoTracking()
                .Where(t => t.Id == tenancyId.Value)
                .Select(t => (Guid?)t.OrganisationId)
                .FirstOrDefaultAsync(ct);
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

    [HttpPost("maintenance")]
    public async Task<ActionResult<ApiEnvelope<object>>> SubmitMaintenanceRequest([FromBody] CreateMaintenanceRequestDto req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var tenancy = await _db.Tenancies.AsNoTracking().FirstOrDefaultAsync(t => t.Id == req.TenancyId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        var tenant = await _db.Tenants.AsNoTracking().FirstAsync(t => t.Id == tenancy.TenantId, ct);

        bool isTenant = tenant.UserId == uid;
        bool isStaff = await _db.UserOrganisationMemberships.AnyAsync(m => m.OrganisationId == tenancy.OrganisationId && m.UserId == uid && m.IsActive, ct);
        if (!isTenant && !isStaff)
            throw new UnauthorizedAccessException("Not authorised to log maintenance for this tenancy.");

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

        if (req.PhotoUrls is not null)
        {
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

        _audit.EnqueueAudit("Maintenance.Submitted", nameof(MaintenanceRequest), ticket.Id.ToString(), tenancy.OrganisationId, uid);
        _audit.EnqueueOutboxEvent(EventRoutingKeys.MaintenanceRequestCreated, ticket.Id, tenancy.OrganisationId, uid);
        await _db.SaveChangesAsync(ct);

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
                "/landlord", $"mnt-sub-{ticket.Id}", ct);
        }

        return Ok(new ApiEnvelope<object>(true, ticket,
            safetyCritical
                ? "SAFETY-CRITICAL HAZARD DETECTED: Request escalated immediately for qualified professional attention!"
                : "Maintenance request submitted."));
    }

    [HttpPost("maintenance/{id:guid}/assign")]
    public async Task<ActionResult<ApiEnvelope<object>>> AssignMaintenance(Guid id, [FromBody] AssignMaintenanceRequestDto req, CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, ticket.OrganisationId, ct);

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

        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, ticket, "Contractor/staff assigned."));
    }

    [HttpPost("maintenance/{id:guid}/in-progress")]
    public async Task<ActionResult<ApiEnvelope<object>>> MarkInProgress(Guid id, CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, ticket.OrganisationId, ct);
        var prev = ticket.Status;
        ticket.Status = MaintenanceStatus.InProgress;
        _db.MaintenanceUpdates.Add(new MaintenanceUpdate
        {
            OrganisationId = ticket.OrganisationId,
            MaintenanceRequestId = ticket.Id,
            FromStatus = prev,
            ToStatus = MaintenanceStatus.InProgress,
            Note = "Work commenced on site.",
            ActorUserId = _currentUser.UserId!.Value
        });
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, ticket, "Marked In Progress."));
    }

    [HttpPost("maintenance/{id:guid}/resolve")]
    public async Task<ActionResult<ApiEnvelope<object>>> ResolveMaintenance(Guid id, [FromBody] ResolveMaintenanceRequestDto req, CancellationToken ct)
    {
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");
        await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, ticket.OrganisationId, ct);

        var prev = ticket.Status;
        ticket.Status = MaintenanceStatus.Resolved;
        ticket.ResolutionNotes = req.ResolutionNotes;
        ticket.ResolvedAtUtc = DateTime.UtcNow;

        if (req.RepairCost is > 0)
        {
            var cost = decimal.Round(req.RepairCost.Value, 2);
            ticket.TotalRecordedCost = decimal.Round(ticket.TotalRecordedCost + cost, 2);
            _db.MaintenanceCosts.Add(new MaintenanceCost
            {
                OrganisationId = ticket.OrganisationId,
                MaintenanceRequestId = ticket.Id,
                Description = req.ResolutionNotes,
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
            Note = req.ResolutionNotes,
            ActorUserId = _currentUser.UserId!.Value
        });

        await _db.SaveChangesAsync(ct);

        var tenantUserId = await _db.Tenants.AsNoTracking()
            .Where(t => t.Id == ticket.TenantId)
            .Select(t => t.UserId)
            .FirstOrDefaultAsync(ct);
        if (tenantUserId.HasValue)
        {
            await _notifications.NotifyUserAsync(
                tenantUserId.Value, ticket.OrganisationId,
                "MaintenanceResolved",
                $"Maintenance Ticket {ticket.TicketNumber} Resolved",
                $"Your maintenance request '{ticket.Title}' has been marked Resolved: {req.ResolutionNotes}. Please confirm resolution in your Tenant Portal.",
                "A maintenance ticket has been marked resolved.",
                "/tenant", $"mnt-res-{ticket.Id}-{DateTime.UtcNow.Ticks}", ct);
        }

        return Ok(new ApiEnvelope<object>(true, ticket, "Maintenance marked resolved — awaiting tenant confirmation."));
    }

    [HttpPost("maintenance/{id:guid}/tenant-feedback")]
    public async Task<ActionResult<ApiEnvelope<object>>> TenantConfirmOrReopen(Guid id, [FromBody] TenantMaintenanceFeedbackDto req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var ticket = await _db.MaintenanceRequests.FirstOrDefaultAsync(m => m.Id == id, ct)
                     ?? throw new KeyNotFoundException("Maintenance ticket not found.");

        bool isTenant = await _db.Tenants.AnyAsync(t => t.Id == ticket.TenantId && t.UserId == uid, ct);
        if (!isTenant && !_currentUser.IsPlatformAdmin)
            throw new UnauthorizedAccessException("Only the tenant on this unit can confirm or dispute resolution.");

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
        return Ok(new ApiEnvelope<object>(true, ticket, req.Confirmed ? "Resolution confirmed." : "Ticket reopened."));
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

        var convs = await _db.Conversations.AsNoTracking()
            .Where(c => myConvIds.Contains(c.Id))
            .OrderByDescending(c => c.LastMessageAtUtc)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, convs));
    }

    [HttpPost("conversations")]
    public async Task<ActionResult<ApiEnvelope<object>>> CreateConversation([FromBody] CreateConversationRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        string senderName = profile is not null ? $"{profile.FirstName} {profile.LastName}" : (_currentUser.Email ?? "User");

        var conv = new Conversation
        {
            OrganisationId = req.OrganisationId,
            PropertyId = req.PropertyId,
            ListingId = req.ListingId,
            ConversationType = req.ConversationType,
            Subject = req.Subject.Trim()
        };
        _db.Conversations.Add(conv);

        var allMemberIds = req.MemberUserIds.Append(uid).Distinct().ToList();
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
        var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenancy.TenantId && t.UserId == uid, ct)
                     ?? throw new UnauthorizedAccessException("You are not the registered tenant on this tenancy.");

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
                await _notifications.NotifyUserAsync(
                    sUid, conv.OrganisationId,
                    "NewMessage",
                    $"Message from {tenant.FullName} ({prop.Name} — {unit.UnitNumber})",
                    msg.Body,
                    "New message from your tenant.",
                    "/landlord", null, ct);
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

    [HttpPost("tenant-portal/join-property-chatroom")]
    public async Task<ActionResult<ApiEnvelope<object>>> JoinOrCreatePropertyChatRoom(
        [FromBody] TenantJoinPropertyChatRoomRequest req,
        CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var tenancy = await _db.Tenancies.AsNoTracking().FirstOrDefaultAsync(t => t.Id == req.TenancyId, ct)
                      ?? throw new KeyNotFoundException("Tenancy not found.");
        var isMyTenancy = await _db.Tenants.AsNoTracking().AnyAsync(t => t.Id == tenancy.TenantId && t.UserId == uid, ct);
        if (!isMyTenancy)
            throw new UnauthorizedAccessException("You are not registered on this property.");

        var prop = await _db.Properties.AsNoTracking().FirstAsync(p => p.Id == tenancy.PropertyId, ct);
        var org = await _db.Organisations.AsNoTracking().FirstAsync(o => o.Id == tenancy.OrganisationId, ct);

        var room = await _db.Conversations.FirstOrDefaultAsync(
            c => c.OrganisationId == tenancy.OrganisationId &&
                 c.PropertyId == tenancy.PropertyId &&
                 c.ConversationType == ConversationType.GroupChatroom, ct);

        if (room is null)
        {
            room = new Conversation
            {
                OrganisationId = tenancy.OrganisationId,
                PropertyId = tenancy.PropertyId,
                ConversationType = ConversationType.GroupChatroom,
                Subject = $"{prop.Name} — Residents & Management Chat Room",
                LastMessageAtUtc = DateTime.UtcNow
            };
            _db.Conversations.Add(room);
            await _db.SaveChangesAsync(ct);
        }

        var existingMembers = (await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.ConversationId == room.Id)
            .Select(m => m.UserId)
            .ToListAsync(ct)).ToHashSet();

        // Ensure landlord/managers and all consented property tenants are members of the chat room
        var staffIds = await _db.UserOrganisationMemberships.AsNoTracking()
            .Where(m => m.OrganisationId == tenancy.OrganisationId && m.IsActive)
            .Select(m => m.UserId)
            .ToListAsync(ct);
        if (!staffIds.Contains(org.OwnerUserId))
            staffIds.Add(org.OwnerUserId);

        var propTenantIds = await _db.Tenancies.AsNoTracking()
            .Where(t => t.PropertyId == tenancy.PropertyId)
            .Select(t => t.TenantId)
            .Distinct()
            .ToListAsync(ct);

        var residentUserIds = await _db.Tenants.AsNoTracking()
            .Where(t => propTenantIds.Contains(t.Id) && t.UserId.HasValue && t.PortalConsentAccepted)
            .Select(t => t.UserId!.Value)
            .Distinct()
            .ToListAsync(ct);
        if (!residentUserIds.Contains(uid))
            residentUserIds.Add(uid);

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
        foreach (var rUid in residentUserIds)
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
        {
            await _db.SaveChangesAsync(ct);
        }

        return Ok(new ApiEnvelope<object>(true, room, "Joined property residents chat room."));
    }

    [HttpGet("conversations/{id:guid}/messages")]
    public async Task<ActionResult<ApiEnvelope<object>>> GetMessages(Guid id, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var member = await _db.ConversationMembers.FirstOrDefaultAsync(m => m.ConversationId == id && m.UserId == uid && !m.IsBlocked, ct)
                     ?? throw new UnauthorizedAccessException("Not a member of this conversation.");

        member.LastReadAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);

        var messages = await _db.Messages.AsNoTracking()
            .Include(m => m.Attachments)
            .Where(m => m.ConversationId == id)
            .OrderBy(m => m.CreatedAtUtc)
            .ToListAsync(ct);

        return Ok(new ApiEnvelope<object>(true, messages));
    }

    [HttpPost("conversations/{id:guid}/messages")]
    public async Task<ActionResult<ApiEnvelope<object>>> SendMessage(Guid id, [FromBody] SendMessageRequest req, CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        bool isMember = await _db.ConversationMembers.AsNoTracking()
            .AnyAsync(m => m.ConversationId == id && m.UserId == uid && !m.IsBlocked, ct);
        if (!isMember)
            throw new UnauthorizedAccessException("Not authorised to post to this conversation.");

        var conv = await _db.Conversations.FirstAsync(c => c.Id == id, ct);
        var profile = await _db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == uid, ct);
        string senderName = profile is not null ? $"{profile.FirstName} {profile.LastName}" : (_currentUser.Email ?? "User");

        var msg = new Message
        {
            ConversationId = id,
            SenderUserId = uid,
            SenderName = senderName,
            Body = req.Body.Trim()
        };
        _db.Messages.Add(msg);

        if (req.AttachmentUrls is not null)
        {
            foreach (var u in req.AttachmentUrls.Where(x => !string.IsNullOrWhiteSpace(x)))
            {
                _db.MessageAttachments.Add(new MessageAttachment
                {
                    MessageId = msg.Id,
                    FileName = Path.GetFileName(u),
                    FileUrl = u.Trim()
                });
            }
        }

        conv.LastMessageAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);

        var recipientUserIds = await _db.ConversationMembers.AsNoTracking()
            .Where(m => m.ConversationId == id && m.UserId != uid && !m.IsBlocked && !m.IsMuted)
            .Select(m => m.UserId)
            .ToListAsync(ct);
        foreach (var rUid in recipientUserIds)
        {
            await _notifications.NotifyUserAsync(
                rUid, conv.OrganisationId,
                "NewMessage",
                $"New Message in '{conv.Subject}'",
                $"{senderName}: {msg.Body}",
                "You have a new message on OgaLandLord.",
                "/landlord", null, ct);
        }

        await _realtime.BroadcastConversationMessageAsync(id, new
        {
            msg.Id,
            msg.ConversationId,
            msg.SenderUserId,
            msg.SenderName,
            msg.Body,
            msg.CreatedAtUtc
        }, ct);

        return Ok(new ApiEnvelope<object>(true, msg));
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
        var orgId = await OrgAccessGuard.RequireOrgMembershipAsync(_db, _currentUser, null, ct);
        await SubscriptionAccessGuard.RequireLandlordFeatureAsync(_db, _currentUser, orgId, SubscriptionFeatureCatalog.EstateAnnouncements, ct);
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

        var tenantRecipientIds = await _db.Tenants.AsNoTracking()
            .Where(t => t.OrganisationId == orgId && t.UserId != null && t.PortalConsentAccepted)
            .Select(t => t.UserId!.Value)
            .Distinct()
            .ToListAsync(ct);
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
    public async Task<ActionResult<ApiEnvelope<object>>> GetNotifications(CancellationToken ct)
    {
        var uid = _currentUser.UserId!.Value;
        var list = await _db.Notifications.AsNoTracking()
            .Where(n => n.UserId == uid)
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
        n.IsRead = true;
        n.ReadAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return Ok(new ApiEnvelope<object>(true, n));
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
        var (record, url) = await _storage.CreateSignedUploadAsync(
            _currentUser.UserId!.Value,
            _currentUser.ActiveOrganisationId,
            fileName,
            contentType,
            sizeBytes,
            isPublic,
            scope,
            category,
            ct);
        return Ok(new ApiEnvelope<object>(true, new { File = record, SignedUploadUrl = url }));
    }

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

        await using var stream = file.OpenReadStream();
        var stored = await _storage.UploadDirectAsync(
            _currentUser.UserId!.Value,
            _currentUser.ActiveOrganisationId,
            file.FileName,
            file.ContentType ?? "application/octet-stream",
            stream,
            isPublic,
            scope,
            category,
            ct);

        string readUrl = await _storage.GenerateAuthorisedReadUrlAsync(stored, _currentUser.UserId.Value, ct);
        return Ok(new ApiEnvelope<object>(true, new { File = stored, ReadUrl = readUrl }, "File uploaded to Google Cloud Storage."));
    }

    [HttpPost("files/{id:guid}/complete")]
    public async Task<ActionResult<ApiEnvelope<object>>> CompleteSignedUpload(Guid id, [FromQuery] string? sha256, CancellationToken ct)
    {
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
