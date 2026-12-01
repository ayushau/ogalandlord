using System.Net.Sockets;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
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

        services.AddHealthChecks()
            .AddCheck<PostgresHealthCheck>("postgres", HealthStatus.Unhealthy, ["ready"])
            .AddCheck<RedisHealthCheck>("redis", HealthStatus.Degraded, ["ready"])
            .AddCheck<RabbitMqHealthCheck>("rabbitmq", HealthStatus.Degraded, ["ready"]);

        return services;
    }

    public static WebApplication MapOgaLandLordObservability(this WebApplication app)
    {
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

        return app;
    }

    private static Task WriteHealthJsonAsync(HttpContext ctx, HealthReport report)
    {
        ctx.Response.ContentType = "application/json";
        var payload = new
        {
            Product = "OgaLandLord API",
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
