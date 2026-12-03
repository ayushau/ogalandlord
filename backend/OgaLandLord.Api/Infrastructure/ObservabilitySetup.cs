using System.Diagnostics;
using System.Net.Sockets;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using OgaLandLord.Contracts.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Infrastructure.Messaging;
using OgaLandLord.Infrastructure.Persistence;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using StackExchange.Redis;

namespace OgaLandLord.Api.Infrastructure;

/// <summary>
/// OpenTelemetry tracing and metrics, plus dependency health checks.
/// <list type="bullet">
/// <item>OTLP export (traces + metrics) when <c>OTEL_EXPORTER_OTLP_ENDPOINT</c> is set (Cloud Monitoring via the
/// OTel collector, Grafana Cloud, Honeycomb …).</item>
/// <item>Prometheus scrape endpoint <c>/metrics</c>: open in Development; in other environments only when
/// <c>Observability:MetricsScrapeToken</c> is configured, and then it requires <c>Authorization: Bearer &lt;token&gt;</c>.</item>
/// <item><c>/api/v1/health/live</c> (process up) and <c>/api/v1/health/ready</c> (PostgreSQL required; Redis/RabbitMQ degrade).</item>
/// </list>
/// </summary>
public static class ObservabilitySetup
{
    public const string ServiceName = "ogalandlord-api";

    public static readonly string[] AppMeters =
    [
        "OgaLandLord.Api",
        EventBusMetrics.MeterName,
        "Microsoft.AspNetCore.Hosting",
        "Microsoft.AspNetCore.Server.Kestrel",
        "Microsoft.AspNetCore.RateLimiting",
        "Microsoft.AspNetCore.Http.Connections",
        "Microsoft.AspNetCore.Routing",
        "Npgsql",
    ];

    public static IServiceCollection AddOgaLandLordObservability(this IServiceCollection services, IConfiguration config, IWebHostEnvironment env)
    {
        bool otlp = !string.IsNullOrWhiteSpace(config["OTEL_EXPORTER_OTLP_ENDPOINT"]);
        bool prometheus = config.GetValue("Observability:PrometheusEnabled", true);

        services.AddOpenTelemetry()
            .ConfigureResource(r => r
                .AddService(ServiceName, serviceVersion: "2.0.0", serviceInstanceId: Environment.MachineName)
                .AddAttributes([new KeyValuePair<string, object>("deployment.environment", env.EnvironmentName)]))
            .WithTracing(t =>
            {
                t.AddAspNetCoreInstrumentation(o =>
                    {
                        o.RecordException = true;
                        o.Filter = ctx => !ctx.Request.Path.StartsWithSegments("/api/v1/health") &&
                                          !ctx.Request.Path.StartsWithSegments("/metrics");
                    })
                    .AddHttpClientInstrumentation(o => o.RecordException = true)
                    .AddSource("Npgsql")
                    .AddSource("OgaLandLord.*")
                    .SetSampler(new ParentBasedSampler(new TraceIdRatioBasedSampler(config.GetValue("Observability:TraceSampleRatio", 0.2))));
                if (otlp) t.AddOtlpExporter();
            })
            .WithMetrics(m =>
            {
                m.AddAspNetCoreInstrumentation()
                    .AddHttpClientInstrumentation()
                    .AddRuntimeInstrumentation()
                    .AddMeter(AppMeters);
                if (otlp) m.AddOtlpExporter();
                if (prometheus) m.AddPrometheusExporter();
            });

        services.AddSingleton<RuntimeTelemetryCollector>();
        services.AddHealthChecks()
            .AddCheck<PostgresHealthCheck>("postgres", HealthStatus.Unhealthy, ["ready"])
            .AddCheck<RedisHealthCheck>("redis", HealthStatus.Degraded, ["ready"])
            .AddCheck<RabbitMqHealthCheck>("rabbitmq", HealthStatus.Degraded, ["ready"]);

        return services;
    }

    public static WebApplication MapOgaLandLordObservability(this WebApplication app)
    {
        // Lightweight per-request latency & status recorder for the Admin Health & Metrics UI.
        app.Use(async (ctx, next) =>
        {
            var collector = ctx.RequestServices.GetService<RuntimeTelemetryCollector>();
            long start = Stopwatch.GetTimestamp();
            try
            {
                await next();
            }
            finally
            {
                if (collector is not null &&
                    !ctx.Request.Path.StartsWithSegments("/api/v1/admin/system/telemetry") &&
                    !ctx.Request.Path.StartsWithSegments("/metrics"))
                {
                    double elapsedMs = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
                    collector.Record(ctx.Response.StatusCode, elapsedMs);
                }
            }
        });

        app.MapHealthChecks("/api/v1/health/live", new HealthCheckOptions { Predicate = _ => false });
        app.MapHealthChecks("/api/v1/health/ready", new HealthCheckOptions
        {
            Predicate = c => c.Tags.Contains("ready"),
            ResultStatusCodes =
            {
                [HealthStatus.Healthy] = StatusCodes.Status200OK,
                [HealthStatus.Degraded] = StatusCodes.Status200OK, // keep serving if cache/broker blip
                [HealthStatus.Unhealthy] = StatusCodes.Status503ServiceUnavailable,
            },
            ResponseWriter = WriteHealthJsonAsync,
        });

        if (app.Configuration.GetValue("Observability:PrometheusEnabled", true))
        {
            string? scrapeToken = app.Configuration["Observability:MetricsScrapeToken"];
            if (app.Environment.IsDevelopment() || !string.IsNullOrWhiteSpace(scrapeToken))
            {
                app.UseWhen(ctx => ctx.Request.Path.StartsWithSegments("/metrics") && !string.IsNullOrWhiteSpace(scrapeToken), branch =>
                    branch.Use(async (ctx, next) =>
                    {
                        if (!string.Equals(ctx.Request.Headers.Authorization.ToString(), $"Bearer {scrapeToken}", StringComparison.Ordinal))
                        {
                            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
                            return;
                        }
                        await next();
                    }));
                app.MapPrometheusScrapingEndpoint("/metrics");
            }
        }

        // Admin-only structured telemetry snapshot powering the Admin Console "System Health & Metrics" view.
        app.MapGet("/api/v1/admin/system/telemetry", async (
            HttpContext http,
            HealthCheckService healthChecks,
            RuntimeTelemetryCollector collector,
            OgaLandLordDbContext db,
            IConfiguration cfg,
            IWebHostEnvironment env,
            CancellationToken ct) =>
        {
            if (http.User?.Identity?.IsAuthenticated != true)
                return Results.Unauthorized();

            bool isAdmin = http.User.FindAll(ClaimTypes.Role).Any(r =>
                string.Equals(r.Value, SystemRole.PlatformAdministrator.ToString(), StringComparison.OrdinalIgnoreCase) ||
                string.Equals(r.Value, SystemRole.SupportAdministrator.ToString(), StringComparison.OrdinalIgnoreCase));
            if (!isAdmin)
                return Results.Forbid();

            var report = await healthChecks.CheckHealthAsync(c => c.Tags.Contains("ready"), ct);
            var proc = Process.GetCurrentProcess();
            ThreadPool.GetAvailableThreads(out int availWorker, out int availIo);
            ThreadPool.GetMaxThreads(out int maxWorker, out int maxIo);
            ThreadPool.GetMinThreads(out int minWorker, out int minIo);

            int outboxPending = 0, outboxFailed = 0;
            try
            {
                outboxPending = await db.OutboxMessages.AsNoTracking().CountAsync(o => o.ProcessedAtUtc == null && o.Attempts < 5, ct);
                outboxFailed = await db.OutboxMessages.AsNoTracking().CountAsync(o => o.ProcessedAtUtc == null && o.Attempts >= 5, ct);
            }
            catch { /* DB may be degraded */ }

            var rl = cfg.GetSection(RateLimitingOptions.SectionName).Get<RateLimitingOptions>() ?? new RateLimitingOptions();
            var traffic = collector.Snapshot();

            var data = new
            {
                product = "Oga-Landlord API",
                version = "2.0.0",
                environment = env.EnvironmentName,
                instanceName = Environment.MachineName,
                dotnetVersion = Environment.Version.ToString(),
                overallStatus = report.Status.ToString(),
                uptimeSeconds = Math.Round((DateTime.UtcNow - collector.StartedAtUtc).TotalSeconds, 0),
                timestampUtc = DateTime.UtcNow,
                checks = report.Entries.Select(e => new
                {
                    name = e.Key,
                    status = e.Value.Status.ToString(),
                    description = e.Value.Description ?? "",
                    durationMs = Math.Round(e.Value.Duration.TotalMilliseconds, 1),
                }),
                runtime = new
                {
                    workingSetMb = Math.Round(proc.WorkingSet64 / (1024.0 * 1024.0), 1),
                    managedHeapMb = Math.Round(GC.GetTotalMemory(false) / (1024.0 * 1024.0), 1),
                    gcGen0 = GC.CollectionCount(0),
                    gcGen1 = GC.CollectionCount(1),
                    gcGen2 = GC.CollectionCount(2),
                    processorCount = Environment.ProcessorCount,
                    activeWorkerThreads = Math.Max(0, maxWorker - availWorker),
                    minWorkerThreads = minWorker,
                    maxWorkerThreads = maxWorker,
                    activeIoThreads = Math.Max(0, maxIo - availIo),
                },
                traffic,
                outbox = new
                {
                    pending = outboxPending,
                    deadLetterOrStuck = outboxFailed,
                },
                rateLimiting = new
                {
                    enabled = rl.Enabled,
                    authenticatedPerMinute = rl.AuthenticatedPerMinute,
                    authenticatedBurst = rl.AuthenticatedBurst,
                    anonymousPerMinute = rl.AnonymousPerMinute,
                    anonymousBurst = rl.AnonymousBurst,
                    maxConcurrentRequests = rl.MaxConcurrentRequests,
                    concurrencyQueueLimit = rl.ConcurrencyQueueLimit,
                    authStrictPerMinute = rl.AuthStrictPerMinute,
                    paymentInitiationPerMinute = rl.PaymentInitiationPerMinute,
                    aiPerMinute = rl.AiPerMinute,
                    uploadsPerMinute = rl.UploadsPerMinute,
                    expensivePublicPerMinute = rl.ExpensivePublicPerMinute,
                },
                endpoints = new
                {
                    readiness = "/api/v1/health/ready",
                    liveness = "/api/v1/health/live",
                    prometheus = "/metrics",
                    otlpConfigured = !string.IsNullOrWhiteSpace(cfg["OTEL_EXPORTER_OTLP_ENDPOINT"]),
                },
            };

            return Results.Ok(new ApiEnvelope<object>(true, data));
        });

        return app;
    }

    private static Task WriteHealthJsonAsync(HttpContext ctx, HealthReport report)
    {
        ctx.Response.ContentType = "application/json";
        var payload = new
        {
            Product = "Oga-Landlord API",
            Version = "2.0.0",
            Status = report.Status.ToString(),
            DatabaseConnected = report.Entries.TryGetValue("postgres", out var pg) && pg.Status == HealthStatus.Healthy,
            Checks = report.Entries.ToDictionary(e => e.Key, e => new
            {
                Status = e.Value.Status.ToString(),
                e.Value.Description,
                DurationMs = Math.Round(e.Value.Duration.TotalMilliseconds, 1),
            }),
            TimestampUtc = DateTime.UtcNow,
        };
        return ctx.Response.WriteAsync(JsonSerializer.Serialize(payload));
    }
}

public sealed class PostgresHealthCheck(OgaLandLordDbContext db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            return await db.Database.CanConnectAsync(ct)
                ? HealthCheckResult.Healthy("PostgreSQL reachable")
                : HealthCheckResult.Unhealthy("PostgreSQL unreachable");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("PostgreSQL check failed", ex);
        }
    }
}

public sealed class RedisHealthCheck(IServiceProvider services) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        var mux = services.GetService<IConnectionMultiplexer>();
        if (mux is null)
            return HealthCheckResult.Healthy("Redis not configured (in-memory cache, single instance)");
        try
        {
            var latency = await mux.GetDatabase().PingAsync();
            return HealthCheckResult.Healthy($"Redis ping {latency.TotalMilliseconds:F0} ms");
        }
        catch (Exception ex)
        {
            return new HealthCheckResult(context.Registration.FailureStatus, "Redis unreachable", ex);
        }
    }
}

public sealed class RabbitMqHealthCheck(IConfiguration config) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        if (!config.GetValue("RabbitMq:Enabled", true))
            return HealthCheckResult.Healthy("RabbitMQ disabled");

        string host = string.IsNullOrWhiteSpace(config["RabbitMq:Host"]) ? "localhost" : config["RabbitMq:Host"]!;
        int port = config.GetValue("RabbitMq:Port", 5672);
        try
        {
            using var tcp = new TcpClient();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(2));
            await tcp.ConnectAsync(host, port, timeout.Token);
            return HealthCheckResult.Healthy($"RabbitMQ reachable at {host}:{port}");
        }
        catch (Exception ex)
        {
            // Outbox keeps events in PostgreSQL until the broker returns, so this only degrades readiness.
            return new HealthCheckResult(context.Registration.FailureStatus, $"RabbitMQ unreachable at {host}:{port}", ex);
        }
    }
}

/// <summary>Thread-safe in-memory traffic & latency ring buffer for the Admin Console telemetry view.</summary>
public sealed class RuntimeTelemetryCollector
{
    public DateTime StartedAtUtc { get; } = DateTime.UtcNow;

    private long _totalRequests;
    private long _status2xx;
    private long _status4xx;
    private long _status429;
    private long _status5xx;
    private readonly double[] _recentLatencies = new double[120];
    private long _writeIndex;

    public void Record(int statusCode, double elapsedMs)
    {
        Interlocked.Increment(ref _totalRequests);
        if (statusCode == 429) Interlocked.Increment(ref _status429);
        else if (statusCode >= 500) Interlocked.Increment(ref _status5xx);
        else if (statusCode >= 400) Interlocked.Increment(ref _status4xx);
        else if (statusCode >= 200 && statusCode < 400) Interlocked.Increment(ref _status2xx);

        long idx = Interlocked.Increment(ref _writeIndex) - 1;
        _recentLatencies[idx % _recentLatencies.Length] = elapsedMs;
    }

    public object Snapshot()
    {
        long total = Interlocked.Read(ref _totalRequests);
        int count = (int)Math.Min(total, _recentLatencies.Length);
        var samples = new double[count];
        for (int i = 0; i < count; i++) samples[i] = _recentLatencies[i];

        double avg = 0, p50 = 0, p95 = 0, max = 0;
        if (count > 0)
        {
            var sorted = (double[])samples.Clone();
            Array.Sort(sorted);
            avg = sorted.Average();
            p50 = sorted[(int)Math.Floor((count - 1) * 0.50)];
            p95 = sorted[(int)Math.Floor((count - 1) * 0.95)];
            max = sorted[^1];
        }

        // Last 30 samples in chronological order for the sparkline
        int sparkLen = Math.Min(count, 30);
        var spark = new double[sparkLen];
        long latest = Interlocked.Read(ref _writeIndex);
        for (int i = 0; i < sparkLen; i++)
        {
            long pos = (latest - sparkLen + i) % _recentLatencies.Length;
            if (pos < 0) pos += _recentLatencies.Length;
            spark[i] = Math.Round(_recentLatencies[pos], 1);
        }

        return new
        {
            totalRequests = total,
            status2xx = Interlocked.Read(ref _status2xx),
            status4xx = Interlocked.Read(ref _status4xx),
            status429 = Interlocked.Read(ref _status429),
            status5xx = Interlocked.Read(ref _status5xx),
            avgLatencyMs = Math.Round(avg, 1),
            p50LatencyMs = Math.Round(p50, 1),
            p95LatencyMs = Math.Round(p95, 1),
            maxLatencyMs = Math.Round(max, 1),
            recentLatenciesMs = spark,
        };
    }
}
