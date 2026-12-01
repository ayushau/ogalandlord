using System.Net;
using System.Net.Sockets;
using System.Text;
using Hangfire;
using OgaLandLord.Application.Common;
using OgaLandLord.Domain.Common;
using OgaLandLord.Infrastructure;
using OgaLandLord.Infrastructure.Jobs;
using OgaLandLord.Infrastructure.Secrets;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

var builder = Host.CreateApplicationBuilder(args);
builder.Configuration.AddGoogleSecretManager(builder.Environment.EnvironmentName);

builder.Services.AddSingleton<ICurrentUserContext>(new WorkerSystemUserContext());
// Workers have no SignalR hub: realtime events are published to Redis and relayed by every API instance.
builder.Services.AddSingleton<IRealtimeMessenger, OgaLandLord.Infrastructure.Messaging.RedisRealtimeRelayPublisher>();
builder.Services.AddOgaLandLordInfrastructure(builder.Configuration, includeHangfireAndBus: true);
builder.Services.AddScoped<ScheduledPlatformJobs>();
builder.Services.AddHangfireServer();

// RabbitMQ integration-event consumers (Workers only; the API publishes via the outbox).
builder.Services.AddScoped<OgaLandLord.Infrastructure.Messaging.IIntegrationEventHandler, OgaLandLord.Infrastructure.Messaging.EventLedgerHandler>();
builder.Services.AddScoped<OgaLandLord.Infrastructure.Messaging.IIntegrationEventHandler, OgaLandLord.Infrastructure.Messaging.HouseHuntingActivatedHandler>();
builder.Services.AddHostedService<OgaLandLord.Infrastructure.Messaging.IntegrationEventConsumerBackgroundService>();

// Minimal TCP/HTTP health listener on $PORT (default 8080) so Cloud Run's startup probe succeeds.
builder.Services.AddHostedService<WorkerHealthProbeService>();

// OpenTelemetry: export traces + metrics (event bus, HTTP clients, runtime) when an OTLP endpoint is configured.
if (!string.IsNullOrWhiteSpace(builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"]))
{
    builder.Services.AddOpenTelemetry()
        .ConfigureResource(r => r.AddService("ogalandlord-workers", serviceVersion: "2.0.0", serviceInstanceId: Environment.MachineName))
        .WithTracing(t => t
            .AddHttpClientInstrumentation()
            .AddSource("Npgsql")
            .AddSource("OgaLandLord.*")
            .AddOtlpExporter())
        .WithMetrics(m => m
            .AddHttpClientInstrumentation()
            .AddRuntimeInstrumentation()
            .AddMeter(OgaLandLord.Infrastructure.Messaging.EventBusMetrics.MeterName, "Npgsql")
            .AddOtlpExporter());
}

var host = builder.Build();
host.Run();

internal sealed class WorkerSystemUserContext : ICurrentUserContext
{
    public Guid? UserId => Guid.Empty;
    public string? Email => "worker@system.ogalandlord.ng";
    public Guid? ActiveOrganisationId => null;
    public string CorrelationId => Guid.NewGuid().ToString("N");
    public string? IpAddress => "127.0.0.1";
    public IReadOnlyList<SystemRole> Roles => new[] { SystemRole.PlatformAdministrator };
    public bool IsAuthenticated => true;
    public bool IsPlatformAdmin => true;
}

/// <summary>
/// Answers HTTP/TCP probes on $PORT (default 8080) so Cloud Run keeps the worker service healthy
/// without adding ASP.NET Core to the worker host.
/// </summary>
internal sealed class WorkerHealthProbeService(IConfiguration config, ILogger<WorkerHealthProbeService> logger) : BackgroundService
{
    private static readonly byte[] OkResponse = Encoding.ASCII.GetBytes(
        "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!config.GetValue("Workers:EnableHealthProbe", true))
            return;

        int port = int.TryParse(Environment.GetEnvironmentVariable("PORT"), out int envPort) ? envPort : 8080;
        var listener = new TcpListener(IPAddress.Any, port);
        try
        {
            listener.Start();
            logger.LogInformation("Worker health probe listening on port {Port}.", port);
            while (!stoppingToken.IsCancellationRequested)
            {
                using var client = await listener.AcceptTcpClientAsync(stoppingToken);
                await using var stream = client.GetStream();
                await stream.WriteAsync(OkResponse, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // shutting down
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Worker health probe failed to bind port {Port}.", port);
        }
        finally
        {
            listener.Stop();
        }
    }
}
