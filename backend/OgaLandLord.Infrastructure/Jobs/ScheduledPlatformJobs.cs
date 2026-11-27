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
}
