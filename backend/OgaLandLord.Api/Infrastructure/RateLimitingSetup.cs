using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using OgaLandLord.Contracts.Common;

namespace OgaLandLord.Api.Infrastructure;

/// <summary>
/// Tunable limits (section "RateLimiting"). All limits are per API instance;
/// with N instances behind a load balancer the effective ceiling is roughly N x limit.
/// </summary>
public sealed class RateLimitingOptions
{
    public const string SectionName = "RateLimiting";

    public bool Enabled { get; set; } = true;

    /// <summary>Authenticated users: token bucket keyed by user id (survives shared mobile-carrier NAT IPs).</summary>
    public int AuthenticatedPerMinute { get; set; } = 600;
    public int AuthenticatedBurst { get; set; } = 120;

    /// <summary>Anonymous callers: token bucket keyed by client IP. Kept generous because Nigerian
    /// mobile networks place many subscribers behind the same carrier-grade NAT address.</summary>
    public int AnonymousPerMinute { get; set; } = 300;
    public int AnonymousBurst { get; set; } = 60;

    /// <summary>Per-instance in-flight request ceiling (excludes WebSocket/SignalR, health and webhooks).
    /// Protects the database pool from overload; excess requests queue briefly, then get 429 SERVER_BUSY.</summary>
    public int MaxConcurrentRequests { get; set; } = 1500;
    public int ConcurrencyQueueLimit { get; set; } = 500;

    public int AuthStrictPerMinute { get; set; } = 15;
    public int ExpensivePublicPerMinute { get; set; } = 30;
    public int PaymentInitiationPerMinute { get; set; } = 12;
    public int AiPerMinute { get; set; } = 15;
    public int UploadsPerMinute { get; set; } = 30;
}

public static class RateLimitingSetup
{
    public const string AuthStrict = "auth-strict";
    public const string ExpensivePublic = "expensive-public";
    public const string PaymentInitiation = "payment-initiation";
    public const string AiStrict = "ai-strict";
    public const string Uploads = "uploads";

    private const string GlobalConcurrencyKey = "global-inflight";

    public static IServiceCollection AddOgaLandLordRateLimiting(
        this IServiceCollection services,
        IConfiguration configuration,
        IWebHostEnvironment env)
    {
        var o = configuration.GetSection(RateLimitingOptions.SectionName).Get<RateLimitingOptions>() ?? new RateLimitingOptions();
        bool testing = env.IsEnvironment("Testing");
        int Strict(int prod) => testing ? 200 : prod;

        services.AddRateLimiter(opts =>
        {
            opts.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            opts.OnRejected = WriteRejectionAsync;

            if (o.Enabled && !testing)
            {
                opts.GlobalLimiter = PartitionedRateLimiter.CreateChained(
                    // 1) Per-instance in-flight safeguard (shared partition).
                    PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
                        IsExempt(ctx, excludeHubs: true)
                            ? RateLimitPartition.GetNoLimiter("exempt")
                            : RateLimitPartition.GetConcurrencyLimiter(GlobalConcurrencyKey, _ => new ConcurrencyLimiterOptions
                            {
                                PermitLimit = o.MaxConcurrentRequests,
                                QueueLimit = o.ConcurrencyQueueLimit,
                                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                            })),
                    // 2) Per-client fairness: user id when authenticated, otherwise IP.
                    PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
                    {
                        if (IsExempt(ctx, excludeHubs: false))
                            return RateLimitPartition.GetNoLimiter("exempt");

                        string? userId = UserId(ctx);
                        return userId is not null
                            ? RateLimitPartition.GetTokenBucketLimiter($"u:{userId}", _ => Bucket(o.AuthenticatedPerMinute, o.AuthenticatedBurst))
                            : RateLimitPartition.GetTokenBucketLimiter($"ip:{ClientIp(ctx)}", _ => Bucket(o.AnonymousPerMinute, o.AnonymousBurst));
                    }));
            }

            opts.AddPolicy(AuthStrict, ctx => Fixed($"auth:{ClientIp(ctx)}", Strict(o.AuthStrictPerMinute)));
            opts.AddPolicy(ExpensivePublic, ctx => Fixed($"pub:{ClientIp(ctx)}", Strict(o.ExpensivePublicPerMinute), queue: 2));
            opts.AddPolicy(PaymentInitiation, ctx => Fixed($"pay-init:{UserId(ctx) ?? ClientIp(ctx)}", Strict(o.PaymentInitiationPerMinute)));
            opts.AddPolicy(AiStrict, ctx => Fixed($"ai:{UserId(ctx) ?? ClientIp(ctx)}", Strict(o.AiPerMinute)));
            opts.AddPolicy(Uploads, ctx => Fixed($"upl:{UserId(ctx) ?? ClientIp(ctx)}", Strict(o.UploadsPerMinute)));
        });

        return services;
    }

    private static TokenBucketRateLimiterOptions Bucket(int perMinute, int burst)
    {
        // Refill every 6 s so short bursts are absorbed without allowing a full minute's quota at once.
        int perPeriod = Math.Max(1, perMinute / 10);
        return new TokenBucketRateLimiterOptions
        {
            TokenLimit = Math.Max(burst, perPeriod),
            TokensPerPeriod = perPeriod,
            ReplenishmentPeriod = TimeSpan.FromSeconds(6),
            QueueLimit = 0,
            AutoReplenishment = true,
        };
    }

    private static RateLimitPartition<string> Fixed(string key, int permits, int queue = 0) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = queue,
        });

    private static bool IsExempt(HttpContext ctx, bool excludeHubs)
    {
        var path = ctx.Request.Path;
        if (path.StartsWithSegments("/api/v1/health") || path.StartsWithSegments("/.well-known") || path.StartsWithSegments("/metrics"))
            return true;
        // Provider webhooks arrive from a few shared provider IPs and are signature-verified downstream.
        if (path.StartsWithSegments("/api/v1/payments/webhooks"))
            return true;
        // Long-lived WebSocket connections must not hold an in-flight permit for their lifetime.
        if (excludeHubs && path.StartsWithSegments("/hubs"))
            return true;
        return false;
    }

    private static string? UserId(HttpContext ctx) =>
        ctx.User?.Identity?.IsAuthenticated == true
            ? ctx.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? ctx.User.FindFirstValue("sub")
            : null;

    private static string ClientIp(HttpContext ctx) => ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    private static async ValueTask WriteRejectionAsync(OnRejectedContext context, CancellationToken ct)
    {
        var http = context.HttpContext;

        // Token-bucket / fixed-window leases carry RetryAfter metadata. A missing value means the
        // per-instance in-flight ceiling was hit (server busy) — advise a short retry.
        bool hasRetryAfter = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter);
        int retryAfterSeconds = hasRetryAfter ? Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)) : 2;

        http.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        http.Response.Headers.RetryAfter = retryAfterSeconds.ToString();
        http.Response.ContentType = "application/json";
        http.RequestServices.GetService<RuntimeTelemetryCollector>()?.Record(StatusCodes.Status429TooManyRequests, 0);

        var logger = http.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("RateLimiting");
        logger.LogWarning("Request throttled ({Reason}) {Method} {Path} for {Client}; retry after {RetryAfter}s",
            hasRetryAfter ? "client-quota" : "server-busy",
            http.Request.Method, http.Request.Path, UserId(http) ?? ClientIp(http), retryAfterSeconds);

        var envelope = new ApiEnvelope<object>(
            false,
            new { retryAfterSeconds },
            hasRetryAfter
                ? $"Too many requests. Please wait {retryAfterSeconds} second(s) and try again."
                : "The service is busy right now. Please try again in a moment.",
            hasRetryAfter ? "RATE_LIMITED" : "SERVER_BUSY",
            http.Items["CorrelationId"]?.ToString());

        await http.Response.WriteAsJsonAsync(envelope, ct);
    }
}
