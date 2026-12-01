using Hangfire;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Infrastructure.Jobs;

/// <summary>
/// Hangfire Scheduled &amp; Recurring Jobs Coordinator (SRS §11):
/// - Daily house-hunting discovery
/// - House-hunting entitlement expiry
/// - Subscription expiry checks
/// - Overdue rent &amp; reminder checks
/// - Tenancy &amp; agreement expiry notifications
/// -Abandoned PendingUpload cleanup
/// </summary>
public class ScheduledPlatformJobs
{
    private readonly IAppDbContext _db;
    private readonly HouseHuntingDiscoveryService _discovery;
    private readonly INotificationService _notifications;
    private readonly ILogger<ScheduledPlatformJobs> _logger;
    private readonly IOandaExchangeRateService? _oandaFx;
    private readonly IFileStorageService? _storage;

    public ScheduledPlatformJobs(
        IAppDbContext db,
        HouseHuntingDiscoveryService discovery,
        INotificationService notifications,
        ILogger<ScheduledPlatformJobs> logger,
        IOandaExchangeRateService? oandaFx = null,
        IFileStorageService? storage = null)
    {
        _db = db;
        _discovery = discovery;
        _notifications = notifications;
        _logger = logger;
        _oandaFx = oandaFx;
        _storage = storage;
    }

    [DisableConcurrentExecution(timeoutInSeconds: 180)]
    [AutomaticRetry(Attempts = 2)]
    public async Task SyncDailyOandaExchangeRateAsync()
    {
        if (_oandaFx is null)
            return;

        var result = await _oandaFx.SyncDailyUsdToNgnRateAsync(force: true);
        if (result is null)
        {
            _logger.LogWarning("Scheduled OANDA daily USD→NGN rate sync returned no quote; keeping last persisted exchange rate.");
        }
    }

    [DisableConcurrentExecution(timeoutInSeconds: 600)]
    [AutomaticRetry(Attempts = 1)]
    public async Task RunDailyHouseHuntingDiscoveryAsync()
    {
        await _discovery.ExpireElapsedEntitlementsJobAsync();

        var now = DateTime.UtcNow;
        var dueRequestIds = await _db.HouseHuntingRequests.AsNoTracking()
            .Where(r => r.Status == HouseHuntingRequestStatus.Active
                        && (r.NextScheduledDiscoveryAtUtc == null || r.NextScheduledDiscoveryAtUtc <= now))
            .Select(r => r.Id)
            .ToListAsync();

        foreach (var reqId in dueRequestIds)
        {
            try
            {
                await _discovery.ExecuteDiscoveryForRequestAsync(reqId, "ScheduledDaily");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Daily discovery skipped or failed for request {RequestId}", reqId);
            }
        }
    }

    [DisableConcurrentExecution(timeoutInSeconds: 300)]
    [AutomaticRetry(Attempts = 2)]
    public async Task RunRentAndExpiryChecksAsync()
    {
        var now = DateTime.UtcNow;

        // 1. Mark overdue rent obligations
        var newlyOverdue = await _db.RentObligations
            .Where(o => o.BalanceAmount > 0m && o.DueDateUtc < now &&
                        (o.Status == ObligationStatus.Pending || o.Status == ObligationStatus.PartiallyPaid))
            .ToListAsync();

        foreach (var ob in newlyOverdue)
        {
            ob.Status = ObligationStatus.Overdue;
        }

        // 2. Mark expiring tenancies (within 60 days)
        var expiringTenancies = await _db.Tenancies
            .Where(t => t.Status == TenancyStatus.Active && t.EndDateUtc <= now.AddDays(60) && t.EndDateUtc > now)
            .ToListAsync();

        foreach (var ten in expiringTenancies)
        {
            ten.Status = TenancyStatus.ExpiringSoon;
        }

        // 3. Expire elapsed landlord subscriptions (Note: Tenant essential services remain unaffected per PRD §3.4!)
        var expiredSubs = await _db.OrganisationSubscriptions
            .Where(s => s.Status == "Active" && s.ExpiresAtUtc <= now)
            .ToListAsync();

        foreach (var sub in expiredSubs)
        {
            sub.Status = "Expired";
        }

        if (newlyOverdue.Count > 0 || expiringTenancies.Count > 0 || expiredSubs.Count > 0)
        {
            await _db.SaveChangesAsync();
        }
    }

    [DisableConcurrentExecution(timeoutInSeconds: 300)]
    [AutomaticRetry(Attempts = 2)]
    public async Task<int> CleanupAbandonedPendingUploadsAsync(CancellationToken ct = default)
    {
        var cutoff = DateTime.UtcNow.AddHours(-24);
        var staleUploads = await _db.StoredFiles
            .Where(f => f.Status == "PendingUpload" && f.CreatedAtUtc < cutoff)
            .Take(200)
            .ToListAsync(ct);

        if (staleUploads.Count == 0)
            return 0;

        if (_storage is not null)
        {
            try
            {
                await _storage.DeleteObjectsAsync(
                    staleUploads.Select(f => f.ObjectKey),
                    null,
                    ct);
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Best-effort cleanup of stale PendingUpload objects in storage.");
            }
        }

        foreach (var stale in staleUploads)
        {
            stale.Status = "ExpiredPendingUpload";
        }

        await _db.SaveChangesAsync(ct);
        return staleUploads.Count;
    }

    /// <summary>
    /// Dispatches an email notification AT MOST ONCE per chat conversation when a message has gone
    /// unanswered by another participant for at least 30 minutes. Once sent once for a conversation,
    /// it is permanently marked and never resent again for that conversation.
    /// </summary>
    [DisableConcurrentExecution(timeoutInSeconds: 120)]
    [AutomaticRetry(Attempts = 1)]
    public async Task<int> DispatchUnansweredChatEmailsAsync(DateTime? nowOverrideUtc = null, CancellationToken ct = default)
    {
        var now = nowOverrideUtc ?? DateTime.UtcNow;
        var cutoff30m = now.AddMinutes(-30);
        var recentLookbackFloor = now.AddHours(-24);

        var candidateConversations = await _db.Conversations
            .Where(c => !c.IsClosed && !c.UnansweredEmailSent && c.LastMessageAtUtc >= recentLookbackFloor)
            .ToListAsync(ct);

        if (candidateConversations.Count == 0)
            return 0;

        int dispatchedCount = 0;
        foreach (var conv in candidateConversations)
        {
            string convAuditKey = $"unanswered-chat-conv:{conv.Id}";
            string legacyConvPrefix = $"unanswered-chat-30m:{conv.Id}:";

            // Belt-and-braces conversation-level guard: if an unanswered email was EVER sent for this conversation, mark & skip
            bool convAlreadyEmailed = await _db.AuditLogs.AsNoTracking()
                .AnyAsync(a => a.Action == "Chat.UnansweredEmailSent" &&
                               (a.EntityId == convAuditKey || a.EntityId.StartsWith(legacyConvPrefix)), ct);
            if (convAlreadyEmailed)
            {
                conv.UnansweredEmailSent = true;
                conv.UnansweredEmailSentAtUtc ??= now;
                await _db.SaveChangesAsync(ct);
                continue;
            }

            var convMsgs = await _db.Messages.AsNoTracking()
                .Include(m => m.Attachments)
                .Where(m => m.ConversationId == conv.Id)
                .OrderByDescending(m => m.CreatedAtUtc)
                .Take(40)
                .ToListAsync(ct);

            if (convMsgs.Count == 0)
                continue;

            var lastMsg = convMsgs[0];
            var lastReplyFromOther = convMsgs
                .FirstOrDefault(m => m.SenderUserId != lastMsg.SenderUserId);

            // Earliest message in the sender's current unanswered streak after the last reply from anyone else
            var firstUnansweredMsg = convMsgs
                .Where(m => m.SenderUserId == lastMsg.SenderUserId &&
                            (lastReplyFromOther == null || m.CreatedAtUtc > lastReplyFromOther.CreatedAtUtc))
                .OrderBy(m => m.CreatedAtUtc)
                .First();

            if (firstUnansweredMsg.CreatedAtUtc > cutoff30m || firstUnansweredMsg.CreatedAtUtc < recentLookbackFloor)
                continue;

            var recipients = await _db.ConversationMembers.AsNoTracking()
                .Where(m => m.ConversationId == conv.Id &&
                            m.UserId != lastMsg.SenderUserId &&
                            !m.IsBlocked &&
                            !m.IsMuted)
                .Select(m => new { m.UserId, m.DisplayRole })
                .ToListAsync(ct);

            if (recipients.Count == 0)
                continue;

            string previewSnippet = !string.IsNullOrWhiteSpace(lastMsg.Body)
                ? lastMsg.Body
                : $"Shared {lastMsg.Attachments.Count} attachment(s)";

            bool sentForThisConversation = false;
            foreach (var rec in recipients)
            {
                string dedupKey = $"unanswered-chat-conv:{conv.Id}:{rec.UserId}";
                bool alreadySent = await _db.Notifications.AsNoTracking()
                    .AnyAsync(n => n.UserId == rec.UserId && n.DeduplicationKey == dedupKey, ct);
                if (alreadySent)
                    continue;

                bool isRecipientTenant = rec.DisplayRole == "Tenant" || rec.DisplayRole == "Resident";
                string targetRoute = isRecipientTenant
                    ? (conv.ConversationType == ConversationType.GroupChatroom ? "/tenant?tab=chat-room" : "/tenant?tab=messages")
                    : "/landlord";

                await _notifications.NotifyUserAsync(
                    rec.UserId,
                    conv.OrganisationId,
                    eventType: "UnansweredChatMessage",
                    title: $"Unanswered Chat Message in '{conv.Subject}'",
                    fullBody: $"{lastMsg.SenderName} sent a chat message over 30 minutes ago and is awaiting your response: \"{previewSnippet}\"",
                    safePushPreviewText: $"{lastMsg.SenderName} is awaiting your reply on OgaLandLord.",
                    actionRoute: targetRoute,
                    deduplicationKey: dedupKey,
                    sendEmail: true,
                    ct: ct);

                sentForThisConversation = true;
                dispatchedCount++;
            }

            if (sentForThisConversation)
            {
                conv.UnansweredEmailSent = true;
                conv.UnansweredEmailSentAtUtc = now;

                _db.AuditLogs.Add(new Domain.Modules.Audit.AuditLog
                {
                    ActorUserId = lastMsg.SenderUserId,
                    OrganisationId = conv.OrganisationId,
                    Action = "Chat.UnansweredEmailSent",
                    EntityType = "Conversation",
                    EntityId = convAuditKey
                });
                await _db.SaveChangesAsync(ct);
            }
        }

        return dispatchedCount;
    }
}
