using System.Diagnostics.Metrics;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using OgaLandLord.Application.Modules.HouseHunting;
using OgaLandLord.Contracts.Common;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace OgaLandLord.Infrastructure.Messaging;

/// <summary>Handles one or more integration-event routing keys. Handlers must be idempotent (at-least-once delivery).</summary>
public interface IIntegrationEventHandler
{
    /// <summary>Routing keys handled; "#" means every event.</summary>
    IReadOnlyCollection<string> RoutingKeys { get; }
    Task HandleAsync(IntegrationEventEnvelope evt, CancellationToken ct);
}

/// <summary>Shared metrics for the event bus (exported through OpenTelemetry).</summary>
public static class EventBusMetrics
{
    public const string MeterName = "OgaLandLord.EventBus";
    private static readonly Meter Meter = new(MeterName);

    public static readonly Counter<long> Consumed = Meter.CreateCounter<long>("ogl.events.consumed", description: "Integration events processed successfully");
    public static readonly Counter<long> Failed = Meter.CreateCounter<long>("ogl.events.failed", description: "Integration events dead-lettered after failing");
    public static readonly Counter<long> Duplicates = Meter.CreateCounter<long>("ogl.events.duplicates", description: "Redelivered events skipped by idempotency check");
}

/// <summary>
/// Runs a house-hunting discovery immediately when a request is activated (instead of waiting for the
/// 06:00 batch), so the house hunter sees first matches within seconds of paying.
/// </summary>
public sealed class HouseHuntingActivatedHandler : IIntegrationEventHandler
{
    private readonly HouseHuntingDiscoveryService _discovery;
    private readonly ILogger<HouseHuntingActivatedHandler> _logger;

    public HouseHuntingActivatedHandler(HouseHuntingDiscoveryService discovery, ILogger<HouseHuntingActivatedHandler> logger)
    {
        _discovery = discovery;
        _logger = logger;
    }

    public IReadOnlyCollection<string> RoutingKeys { get; } = [EventRoutingKeys.HouseHuntingRequestActivated];

    public async Task HandleAsync(IntegrationEventEnvelope evt, CancellationToken ct)
    {
        var run = await _discovery.ExecuteDiscoveryForRequestAsync(evt.ResourceId, "OnActivation", ct);
        _logger.LogInformation("Immediate discovery run {RunId} completed for house-hunting request {RequestId}.", run.Id, evt.ResourceId);
    }
}

/// <summary>Structured event ledger: every integration event is logged once with its business context.</summary>
public sealed class EventLedgerHandler : IIntegrationEventHandler
{
    private readonly ILogger<EventLedgerHandler> _logger;
    public EventLedgerHandler(ILogger<EventLedgerHandler> logger) => _logger = logger;

    public IReadOnlyCollection<string> RoutingKeys { get; } = ["#"];

    public Task HandleAsync(IntegrationEventEnvelope evt, CancellationToken ct)
    {
        _logger.LogInformation(
            "IntegrationEvent {RoutingKey} {EventId} resource={ResourceId} org={OrganisationId} actor={ActorUserId} at={OccurredAtUtc:o}",
            evt.RoutingKey, evt.EventId, evt.ResourceId, evt.OrganisationId, evt.ActorUserId, evt.OccurredAtUtc);
        return Task.CompletedTask;
    }
}

/// <summary>
/// Consumes <c>ogalandlord.events</c> into the durable queue <c>ogalandlord.workers.events</c> (prefetch 20,
/// manual acks). Each event is processed once per <see cref="IntegrationEventEnvelope.EventId"/> (idempotency
/// marker in the distributed cache for 7 days). Failures are retried up to 3 times with back-off, then
/// rejected to the dead-letter exchange for inspection.
/// </summary>
public sealed class IntegrationEventConsumerBackgroundService : BackgroundService
{
    public const string QueueName = "ogalandlord.workers.events";
    private const int MaxHandlerAttempts = 3;

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly IConfiguration _config;
    private readonly ILogger<IntegrationEventConsumerBackgroundService> _logger;

    public IntegrationEventConsumerBackgroundService(
        IServiceScopeFactory scopeFactory,
        IConfiguration config,
        ILogger<IntegrationEventConsumerBackgroundService> logger)
    {
        _scopeFactory = scopeFactory;
        _config = config;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!_config.GetValue("RabbitMq:Enabled", true) || !_config.GetValue("RabbitMq:ConsumersEnabled", true))
        {
            _logger.LogInformation("Integration event consumers disabled by configuration.");
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            IConnection? connection = null;
            IChannel? channel = null;
            try
            {
                var factory = new ConnectionFactory
                {
                    HostName = string.IsNullOrWhiteSpace(_config["RabbitMq:Host"]) ? "localhost" : _config["RabbitMq:Host"]!.Trim(),
                    UserName = string.IsNullOrWhiteSpace(_config["RabbitMq:Username"]) ? "guest" : _config["RabbitMq:Username"]!.Trim(),
                    Password = string.IsNullOrWhiteSpace(_config["RabbitMq:Password"]) ? "guest" : _config["RabbitMq:Password"]!.Trim(),
                    AutomaticRecoveryEnabled = true,
                    TopologyRecoveryEnabled = true,
                    ClientProvidedName = "ogalandlord-workers-consumer",
                };
                connection = await factory.CreateConnectionAsync(stoppingToken);
                channel = await connection.CreateChannelAsync(cancellationToken: stoppingToken);

                await channel.ExchangeDeclareAsync("ogalandlord.events", ExchangeType.Topic, durable: true, autoDelete: false, cancellationToken: stoppingToken);
                await channel.ExchangeDeclareAsync("ogalandlord.deadletter", ExchangeType.Direct, durable: true, autoDelete: false, cancellationToken: stoppingToken);
                await channel.QueueDeclareAsync(QueueName, durable: true, exclusive: false, autoDelete: false,
                    arguments: new Dictionary<string, object?>
                    {
                        ["x-dead-letter-exchange"] = "ogalandlord.deadletter",
                        ["x-dead-letter-routing-key"] = "deadletter",
                    },
                    cancellationToken: stoppingToken);
                await channel.QueueBindAsync(QueueName, "ogalandlord.events", "#", cancellationToken: stoppingToken);
                await channel.BasicQosAsync(prefetchSize: 0, prefetchCount: 20, global: false, cancellationToken: stoppingToken);

                var consumer = new AsyncEventingBasicConsumer(channel);
                var activeChannel = channel;
                consumer.ReceivedAsync += async (_, ea) => await OnMessageAsync(activeChannel, ea, stoppingToken);
                await channel.BasicConsumeAsync(QueueName, autoAck: false, consumer: consumer, cancellationToken: stoppingToken);

                _logger.LogInformation("Integration event consumer listening on {Queue}.", QueueName);
                while (!stoppingToken.IsCancellationRequested && channel.IsOpen)
                    await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "RabbitMQ consumer unavailable; retrying in 30s.");
                await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken).ContinueWith(_ => { }, CancellationToken.None);
            }
            finally
            {
                try { if (channel is not null) await channel.CloseAsync(CancellationToken.None); } catch { /* ignore */ }
                try { if (connection is not null) await connection.CloseAsync(CancellationToken.None); } catch { /* ignore */ }
            }
        }
    }

    private async Task OnMessageAsync(IChannel channel, BasicDeliverEventArgs ea, CancellationToken ct)
    {
        IntegrationEventEnvelope? evt = null;
        try
        {
            evt = JsonSerializer.Deserialize<IntegrationEventEnvelope>(Encoding.UTF8.GetString(ea.Body.Span));
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "Dead-lettering malformed integration event (delivery {Tag}).", ea.DeliveryTag);
        }

        if (evt is null)
        {
            EventBusMetrics.Failed.Add(1, new KeyValuePair<string, object?>("routing_key", ea.RoutingKey));
            await channel.BasicRejectAsync(ea.DeliveryTag, requeue: false, ct);
            return;
        }

        using var scope = _scopeFactory.CreateScope();
        var cache = scope.ServiceProvider.GetRequiredService<IDistributedCache>();
        string doneKey = $"events:processed:{evt.EventId:N}";

        if (await cache.GetStringAsync(doneKey, ct) is not null)
        {
            EventBusMetrics.Duplicates.Add(1, new KeyValuePair<string, object?>("routing_key", evt.RoutingKey));
            await channel.BasicAckAsync(ea.DeliveryTag, multiple: false, ct);
            return;
        }

        var handlers = scope.ServiceProvider.GetServices<IIntegrationEventHandler>()
            .Where(h => h.RoutingKeys.Contains("#") || h.RoutingKeys.Contains(evt.RoutingKey, StringComparer.OrdinalIgnoreCase))
            .ToList();

        for (int attempt = 1; attempt <= MaxHandlerAttempts; attempt++)
        {
            try
            {
                foreach (var handler in handlers)
                    await handler.HandleAsync(evt, ct);

                await cache.SetStringAsync(doneKey, "1", new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromDays(7) }, ct);
                await channel.BasicAckAsync(ea.DeliveryTag, multiple: false, ct);
                EventBusMetrics.Consumed.Add(1, new KeyValuePair<string, object?>("routing_key", evt.RoutingKey));
                return;
            }
            catch (Exception ex) when (attempt < MaxHandlerAttempts && !ct.IsCancellationRequested)
            {
                _logger.LogWarning(ex, "Handler failure for {RoutingKey} {EventId} (attempt {Attempt}/{Max}); retrying.",
                    evt.RoutingKey, evt.EventId, attempt, MaxHandlerAttempts);
                await Task.Delay(TimeSpan.FromSeconds(Math.Pow(2, attempt)), ct);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Dead-lettering {RoutingKey} {EventId} after {Max} attempts.", evt.RoutingKey, evt.EventId, MaxHandlerAttempts);
                EventBusMetrics.Failed.Add(1, new KeyValuePair<string, object?>("routing_key", evt.RoutingKey));
                await channel.BasicRejectAsync(ea.DeliveryTag, requeue: false, CancellationToken.None);
                return;
            }
        }
    }
}
