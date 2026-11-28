using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Common;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Domain.Common;

namespace OgaLandLord.Infrastructure.Jobs;

/// <summary>
/// Hangfire Scheduled & Recurring Jobs Coordinator (SRS §11):
/// - Daily house-hunting discovery
/// - House-hunting entitlement expiry
/// - Subscription expiry checks
/// - Overdue rent & reminder checks
/// - Tenancy & agreement expiry notifications
/// - Listing freshness checks
/// </summary>
public class ScheduledPlatformJobs
{
    private readonly IAppDbContext _db;
    private readonly HouseHuntingDiscoveryService _discovery;
    private readonly INotificationService _notifications;
    private readonly ILogger<ScheduledPlatformJobs> _logger;
    private readonly IOandaExchangeRateService? _oandaFx;

    public ScheduledPlatformJobs(
        IAppDbContext db,
        HouseHuntingDiscoveryService discovery,
        INotificationService notifications,
        ILogger<ScheduledPlatformJobs> logger,
        IOandaExchangeRateService? oandaFx = null)
    {
        _db = db;
        _discovery = discovery;
        _notifications = notifications;
        _logger = logger;
        _oandaFx = oandaFx;
    }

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

    /// <summary>
    /// Dispatches email notifications ONLY for chat conversations that have NOT received a response
    /// from another participant for at least 30 minutes (chats never send immediate emails when sent).
    /// </summary>
    public async Task<int> DispatchUnansweredChatEmailsAsync(DateTime? nowOverrideUtc = null, CancellationToken ct = default)
    {
        var now = nowOverrideUtc ?? DateTime.UtcNow;
        var cutoff30m = now.AddMinutes(-30);
        var recentLookbackFloor = now.AddHours(-24);

        var candidateConversations = await _db.Conversations.AsNoTracking()
            .Where(c => !c.IsClosed && c.LastMessageAtUtc >= recentLookbackFloor)
            .ToListAsync(ct);

        if (candidateConversations.Count == 0)
            return 0;

        int dispatchedCount = 0;
        foreach (var conv in candidateConversations)
        {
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

            foreach (var rec in recipients)
            {
                string dedupKey = $"unanswered-chat-30m:{conv.Id}:{firstUnansweredMsg.Id}:{rec.UserId}";
                bool alreadySent =
                    await _db.Notifications.AsNoTracking()
                        .AnyAsync(n => n.UserId == rec.UserId && n.DeduplicationKey == dedupKey, ct) ||
                    await _db.AuditLogs.AsNoTracking()
                        .AnyAsync(a => a.Action == "Chat.UnansweredEmailSent" && a.EntityId == dedupKey, ct);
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

                _db.AuditLogs.Add(new Domain.Modules.Audit.AuditLog
                {
                    ActorUserId = lastMsg.SenderUserId,
                    OrganisationId = conv.OrganisationId,
                    Action = "Chat.UnansweredEmailSent",
                    EntityType = "Conversation",
                    EntityId = dedupKey
                });
                await _db.SaveChangesAsync(ct);

                dispatchedCount++;
            }
        }

        return dispatchedCount;
    }
}
